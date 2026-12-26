import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { currencySign, money as moneyText } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon, { type IconName } from "./Icon";
import Modal from "./Modal";
import OtherExpenses from "./OtherExpenses";
import { ProgressBar, progressLabel } from "./ProgressBar";
import SearchSelect from "./SearchSelect";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type ItemType = "work" | "material" | "labour";
type PaymentStatus = "unpaid" | "partially_paid" | "paid";
type BreakdownItem = {
    id: number;
    parent_id: number | null;
    /** Set on the parts and floors the system adds itself; those keep their name and cannot be deleted. */
    code: string | null;
    floor_no: number | null;
    /** Faryamo, Feyrole, the Finishing trades and every part added by name: one line per floor, with workers paid per m². */
    has_floors: boolean;
    type: ItemType;
    name: string;
    material_id: number | null;
    material_name: string | null;
    quantity: number | null;
    unit: string | null;
    planned_amount: number;
    planned_total: number;
    /** Percent of the work done; null for materials. The average of the work inside, when there is any. */
    progress: number | null;
    progress_is_average: boolean;
    notes: string | null;
    /** Worker lines (type "labour") under a Faryamo or Feyrole floor: who did the work, at what price per m², and whether they were paid. */
    worker_name: string | null;
    worker_phone: string | null;
    unit_price: number | null;
    payment_status: PaymentStatus | null;
    /** Material rows come from supplier invoices; many rows can share an invoice number and its uploaded file. */
    invoice_no: string | null;
    category: string | null;
    invoice_file: string | null;
    /** On a Material part: the discount and tax of each invoice its rows come from (already in planned_total). */
    invoices?: InvoiceCharges[];
    updated_at: string | null;
    who: string;
    who_action: string | null;
    children: BreakdownItem[];
};
type Section = {
    id: number;
    code: string;
    name: string;
    budget_percent: number;
    allocated_amount: number;
    planned_amount: number;
    progress: number | null;
    spent_amount: number;
    pending_amount: number;
    items: BreakdownItem[];
};
type Breakdown = {
    currency_code: string;
    contract_amount: number;
    floors: number | null;
    materials: Material[];
    sections: Section[];
    unassigned_expenses: { spent_amount: number; pending_amount: number };
    other_currency_expense_count: number;
};
type Material = { id: number; code?: string; name: string; unit?: string | null; category?: string | null };
type ItemForm = { type: ItemType; name: string; material_id: string; quantity: string; unit: string; planned_amount: string; progress: string; notes: string };
/** `material` is the row of the materials list being planned. */
type ItemModal = { item: BreakdownItem | null; parent: BreakdownItem | null; material?: Material };

const EMPTY_ITEM: ItemForm = { type: "work", name: "", material_id: "", quantity: "", unit: "", planned_amount: "", progress: "0", notes: "" };

type WorkerForm = { parent_id: string; worker_name: string; worker_phone: string; quantity: string; unit_price: string; payment_status: PaymentStatus };
const EMPTY_WORKER: WorkerForm = { parent_id: "", worker_name: "", worker_phone: "", quantity: "", unit_price: "", payment_status: "unpaid" };
const PAYMENT_STATUSES: { value: PaymentStatus; label: string }[] = [
    { value: "unpaid", label: "Unpaid" },
    { value: "partially_paid", label: "Partly paid" },
    { value: "paid", label: "Paid" },
];
type InvoiceCharges = { invoice_no: string; discount: number; tax: number };
type InvoiceRow = { name: string; category: string; quantity: string; unit_price: string };
const EMPTY_ROW: InvoiceRow = { name: "", category: "", quantity: "", unit_price: "" };
type InvoiceForm = { invoice_no: string; file: File | null; rows: InvoiceRow[]; discount: string; tax: string };
/** Editing one row of an invoice, and the discount and tax of that invoice. */
type RowForm = InvoiceRow & { invoice_no: string; file: File | null; discount: string; tax: string };
const cents = (amount: number) => Math.round(amount * 100) / 100;
const rowTotal = (row: { quantity: string; unit_price: string }) => Math.round(Number(row.quantity || 0) * Number(row.unit_price || 0) * 100) / 100;
const MULTIPART = { headers: { "Content-Type": "multipart/form-data" } };

const paymentLabel =(status: PaymentStatus | null) => PAYMENT_STATUSES.find(entry => entry.value === status)?.label ?? "—";
/** The server sends "2026-12-25 10:30:00"; shown as the date and time it was last changed. */
const dateTimeText = (value: string | null) => {
    const date = value ? new Date(value.replace(" ", "T")) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
        : "—";
};

const messageOf = (error: unknown): string => {
    const data = error as { message?: string; errors?: Record<string, string[]> } | null;
    return Object.values(data?.errors ?? {})[0]?.[0] ?? data?.message ?? "Request could not be completed.";
};
/** Structural is the building itself, Finishing the painting and fitting out, Other Expenses everything else. */
const SECTION_ICONS: Record<string, IconName> = { structural: "building", finishing: "brush", other: "receipt" };
const isFixed = (item: BreakdownItem | null | undefined) => !!item && (item.code !== null || item.floor_no !== null);
const isMaterialPart = (item: BreakdownItem | null | undefined) => item?.code === "material";
const numberOrNull = (value: string): number | null => value === "" ? null : Number(value);

export default function ProjectBreakdown({ projectId, onChange }: { projectId: string; onChange?: () => void }) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit projects");
    const [data, setData] = useState<Breakdown | null>(null);
    const [activeCode, setActiveCode] = useState("structural");
    const [activePart, setActivePart] = useState<number | null>(null);
    const [materialSearch, setMaterialSearch] = useState("");
    const [loadError, setLoadError] = useState("");
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [itemModal, setItemModal] = useState<ItemModal | null>(null);
    const [form, setForm] = useState<ItemForm>(EMPTY_ITEM);
    const [split, setSplit] = useState<Record<number, string> | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<BreakdownItem | null>(null);
    /** The worker line being added (line null) or edited. */
    const [workerModal, setWorkerModal] = useState<{ line: BreakdownItem | null } | null>(null);
    const [workerForm, setWorkerForm] = useState<WorkerForm>(EMPTY_WORKER);
    /** Adding an invoice to the open Material part, and editing one of its rows. */
    const [invoiceForm, setInvoiceForm] = useState<InvoiceForm | null>(null);
    const [rowEdit, setRowEdit] = useState<{ row: BreakdownItem; form: RowForm } | null>(null);

    const load = useCallback(async () => {
        try {
            const response = await axiosInstance.get(`/construction/projects/${projectId}/breakdown`);
            setData(response.data.data);
            setLoadError("");
        } catch (error) {
            setLoadError(messageOf(error));
        }
    }, [projectId]);

    useEffect(() => { void load(); }, [load]);

    if (loadError) return <div role="alert" className="alert alert-danger">{loadError}</div>;
    if (!data) return <AppLoader size="table"/>;

    const money = (amount: number) => moneyText(amount, data.currency_code);
    const section = data.sections.find(entry => entry.code === activeCode) ?? data.sections[0];
    const part = section.items.find(entry => entry.id === activePart) ?? section.items[0];
    const { materials } = data;
    const splitTotal = split ? Math.round(Object.values(split).reduce((sum, value) => sum + Number(value || 0), 0) * 100) / 100 : 0;
    const unassigned = data.unassigned_expenses.spent_amount + data.unassigned_expenses.pending_amount;

    const save = async (request: () => Promise<unknown>, success: string, close: () => void) => {
        setSaving(true);
        setFormError("");
        try {
            await request();
            toast.success(success);
            close();
            onChange?.();
            await load();
        } catch (error) {
            setFormError(messageOf(error));
            toast.error(messageOf(error));
        } finally {
            setSaving(false);
        }
    };

    const openItem = (item: BreakdownItem | null, parent: BreakdownItem | null, material?: Material) => {
        setForm(item ? {
            type: item.type,
            name: item.name,
            material_id: item.material_id == null ? "" : String(item.material_id),
            quantity: item.quantity == null ? "" : String(item.quantity),
            unit: item.unit ?? "",
            planned_amount: String(item.planned_amount),
            progress: String(item.progress ?? 0),
            notes: item.notes ?? "",
        } : {
            ...EMPTY_ITEM,
            type: isMaterialPart(parent) ? "material" : "work",
            ...(material ? { material_id: String(material.id), name: material.name, unit: material.unit ?? "" } : {}),
        });
        setFormError("");
        setItemModal({ item, parent, material });
    };

    const submitItem = (event: FormEvent) => {
        event.preventDefault();
        if (!itemModal) return;
        const payload = {
            type: form.type,
            name: form.name.trim(),
            material_id: numberOrNull(form.material_id),
            quantity: numberOrNull(form.quantity),
            unit: form.unit.trim() || null,
            planned_amount: numberOrNull(form.planned_amount),
            ...(form.type === "work" && !itemModal.item?.progress_is_average ? { progress: Number(form.progress || 0) } : {}),
            notes: form.notes.trim() || null,
        };
        const { item, parent } = itemModal;
        // A part has only its name; it gets the project's floors by itself.
        if (!parent && (!item || item.parent_id === null)) {
            const name = form.name.trim();
            void save(
                () => item
                    ? axiosInstance.patch(`/construction/project-items/${item.id}`, { name })
                    : axiosInstance.post(`/construction/projects/${projectId}/items`, { project_section_id: section.id, name }),
                item ? "Part updated." : "Part added.",
                () => setItemModal(null),
            );
            return;
        }
        void save(
            () => item
                ? axiosInstance.patch(`/construction/project-items/${item.id}`, payload)
                : axiosInstance.post(`/construction/projects/${projectId}/items`, { ...payload, project_section_id: section.id, parent_id: parent?.id ?? null }),
            item ? "Item updated." : "Item added.",
            () => setItemModal(null),
        );
    };

    const submitSplit = (event: FormEvent) => {
        event.preventDefault();
        if (!split) return;
        const sections = data.sections.map(entry => ({ id: entry.id, budget_percent: Number(split[entry.id] || 0) }));
        void save(() => axiosInstance.put(`/construction/projects/${projectId}/sections`, { sections }), "Budget split updated.", () => setSplit(null));
    };

    const pickMaterial = (value: string) => {
        const material = materials.find(entry => String(entry.id) === value);
        setForm(current => ({ ...current, material_id: value, name: material?.name ?? current.name, unit: material?.unit ?? current.unit }));
    };

    const renderItems = (items: BreakdownItem[], depth = 0): JSX.Element[] => items.flatMap(item => [
        <tr key={item.id}>
            <td>
                <div className="project-breakdown__item" style={{ paddingLeft: depth * 24 }}>
                    <Icon name={item.type === "material" ? "store" : "building"} size={15}/>
                    <span>
                        <b>{item.name}</b>
                        {item.notes && <small>{item.notes}</small>}
                    </span>
                </div>
            </td>
            <td className="project-breakdown__minor">{item.type === "material" ? "Material" : "Work"}</td>
            <td>{item.quantity == null ? "—" : `${item.quantity.toLocaleString()} ${item.unit ?? ""}`}</td>
            <td>{item.progress === null ? "—" : <div className="project-breakdown__progress"><span><b>{item.progress}%</b> {progressLabel(item.progress)}</span><ProgressBar value={item.progress} label={`${item.name} progress`}/></div>}</td>
            <td className="project-breakdown__amount">{money(item.planned_total)}</td>
            <td><WhoCell who={item.who} who_action={item.who_action}/></td>
            {canEdit && <td className="project-breakdown__actions">
                <div className="row-actions construction-row-actions">
                    {item.progress !== null && !item.progress_is_average && item.progress < 100 && <button type="button" title="Mark as done" aria-label={`Mark ${item.name} as done`} disabled={saving} onClick={() => void save(() => axiosInstance.patch(`/construction/project-items/${item.id}`, { progress: 100 }), `${item.name} is done.`, () => undefined)}><Icon name="check" size={15}/></button>}
                    <button type="button" title="Add item inside" aria-label={`Add item inside ${item.name}`} onClick={() => openItem(null, item)}><Icon name="plus" size={15}/></button>
                    <button type="button" title="Edit item" aria-label={`Edit ${item.name}`} onClick={() => openItem(item, null)}><Icon name="edit" size={15}/></button>
                    {!isFixed(item) && <button type="button" className="danger" title="Delete item" aria-label={`Delete ${item.name}`} onClick={() => setDeleteTarget(item)}><Icon name="delete" size={15}/></button>}
                </div>
            </td>}
        </tr>,
        ...renderItems(item.children, depth + 1),
    ]);

    /** Categories already used on this project's invoices, offered while typing a new one. */
    const usedCategories = [...new Set(data.sections.flatMap(entry => entry.items.filter(isMaterialPart).flatMap(list => list.children.map(row => row.category ?? ""))).filter(Boolean))].sort();

    /** The rows of a Material part, newest invoice first; the search matches invoice number, item and category. */
    const invoiceRows = (list: BreakdownItem) => {
        const search = materialSearch.trim().toLowerCase();
        return list.children
            .filter(row => `${row.invoice_no ?? ""} ${row.name} ${row.category ?? ""}`.toLowerCase().includes(search))
            .sort((a, b) => b.id - a.id);
    };

    const renderMaterials = (list: BreakdownItem) => {
        const rows = invoiceRows(list);
        const subtotal = cents(list.children.reduce((sum, row) => sum + row.planned_total, 0));
        const discount = cents((list.invoices ?? []).reduce((sum, invoice) => sum + invoice.discount, 0));
        const tax = cents((list.invoices ?? []).reduce((sum, invoice) => sum + invoice.tax, 0));
        const totals: [string, number, boolean][] = [["Subtotal", subtotal, false], ["Discount", -discount, false], ["Tax", tax, false], ["Total", list.planned_total, true]];
        return <div className="construction-record-detail__table-wrap"><table>
            <thead><tr>
                <th>Invoice No</th><th>Item</th><th>Category</th><th>Quantity</th>
                <th className="project-breakdown__amount">Price</th><th className="project-breakdown__amount">Total</th>
                <th>Who</th><th>Date &amp; Time</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}
            </tr></thead>
            <tbody>
                {rows.map(row => <tr key={row.id}>
                    <td>{row.invoice_no
                        ? <span className="project-breakdown__invoice"><span className="record-id">{row.invoice_no}</span>{row.invoice_file && <a href={row.invoice_file} target="_blank" rel="noreferrer" title="Open the invoice" aria-label={`Open invoice ${row.invoice_no}`}><Icon name="file" size={14}/></a>}</span>
                        : "—"}</td>
                    <td><b>{row.material_name ?? row.name}</b></td>
                    <td>{row.category || "—"}</td>
                    <td>{row.quantity == null ? "—" : `${row.quantity.toLocaleString()}${row.unit ? ` ${row.unit}` : ""}`}</td>
                    <td className="project-breakdown__amount">{row.unit_price == null ? "—" : money(row.unit_price)}</td>
                    <td className="project-breakdown__amount"><b>{money(row.planned_total)}</b></td>
                    <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                    <td>{dateTimeText(row.updated_at)}</td>
                    {canEdit && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        <button type="button" title="Edit row" aria-label={`Edit ${row.name}`} onClick={() => openRowEdit(row)}><Icon name="edit" size={15}/></button>
                        <button type="button" className="danger" title="Delete row" aria-label={`Delete ${row.name}`} onClick={() => setDeleteTarget(row)}><Icon name="delete" size={15}/></button>
                    </div></td>}
                </tr>)}
                {!rows.length && <tr><td colSpan={canEdit ? 9 : 8} className="construction-record-detail__empty">{materialSearch ? "No rows match your search." : "No invoices entered yet."}</td></tr>}
            </tbody>
            {!!list.children.length && !materialSearch && <tfoot className="project-breakdown__totals">
                {totals.map(([label, amount, strong]) => <tr key={label} className={strong ? "is-total" : ""}>
                    <td colSpan={5} className="project-breakdown__amount">{label}</td>
                    <td className="project-breakdown__amount">{strong ? <b>{money(amount)}</b> : money(amount)}</td>
                    <td colSpan={canEdit ? 3 : 2}/>
                </tr>)}
            </tfoot>}
        </table></div>;
    };

    /** An invoice already entered in the open Material part, so more rows of it keep its discount and tax. */
    const chargesOf = (invoiceNo: string) => part?.invoices?.find(invoice => invoice.invoice_no === invoiceNo.trim());
    const openInvoice = () => {
        setInvoiceForm({ invoice_no: "", file: null, rows: [{ ...EMPTY_ROW }], discount: "", tax: "" });
        setFormError("");
    };
    const setRow = (index: number, change: Partial<InvoiceRow>) => setInvoiceForm(current => current && ({ ...current, rows: current.rows.map((row, at) => at === index ? { ...row, ...change } : row) }));

    const submitInvoice = (event: FormEvent) => {
        event.preventDefault();
        if (!invoiceForm || !part) return;
        const body = new FormData();
        body.append("parent_id", String(part.id));
        body.append("invoice_no", invoiceForm.invoice_no.trim());
        if (invoiceForm.file) body.append("invoice_file", invoiceForm.file);
        invoiceForm.rows.forEach((row, index) => {
            body.append(`rows[${index}][name]`, row.name.trim());
            body.append(`rows[${index}][category]`, row.category.trim());
            body.append(`rows[${index}][quantity]`, row.quantity);
            body.append(`rows[${index}][unit_price]`, row.unit_price);
        });
        body.append("discount", invoiceForm.discount || "0");
        body.append("tax", invoiceForm.tax || "0");
        void save(() => axiosInstance.post(`/construction/projects/${projectId}/material-invoices`, body, MULTIPART), "Invoice added.", () => setInvoiceForm(null));
    };

    const openRowEdit = (row: BreakdownItem) => {
        setRowEdit({ row, form: {
            invoice_no: row.invoice_no ?? "",
            name: row.material_name ?? row.name,
            category: row.category ?? "",
            quantity: row.quantity == null ? "" : String(row.quantity),
            unit_price: row.unit_price == null ? "" : String(row.unit_price),
            file: null,
            discount: String(chargesOf(row.invoice_no ?? "")?.discount ?? 0),
            tax: String(chargesOf(row.invoice_no ?? "")?.tax ?? 0),
        } });
        setFormError("");
    };

    const submitRowEdit = (event: FormEvent) => {
        event.preventDefault();
        if (!rowEdit) return;
        const { form: values, row } = rowEdit;
        // POST with _method=PATCH, because a file can only be sent that way.
        const body = new FormData();
        body.append("_method", "PATCH");
        body.append("invoice_no", values.invoice_no.trim());
        body.append("name", values.name.trim());
        body.append("category", values.category.trim());
        body.append("quantity", values.quantity);
        body.append("unit_price", values.unit_price);
        body.append("discount", values.discount || "0");
        body.append("tax", values.tax || "0");
        if (values.file) body.append("invoice_file", values.file);
        void save(() => axiosInstance.post(`/construction/project-items/${row.id}`, body, MULTIPART), "Row updated.", () => setRowEdit(null));
    };

    const hasFloors = !!part?.has_floors;
    const editingFixed = isFixed(itemModal?.item);
    const inMaterialPart = isMaterialPart(itemModal?.parent) || (!!itemModal?.item && section.items.some(entry => isMaterialPart(entry) && entry.children.some(child => child.id === itemModal.item?.id)));
    const newPart = !!itemModal && !itemModal.item && !itemModal.parent;
    const editingPart = !!itemModal?.item && itemModal.item.parent_id === null;

    /** Faryamo and Feyrole: the work is paid per m² to whoever does each floor, so the table lists those worker lines. */
    const floors = hasFloors && part ? part.children.filter(entry => entry.floor_no !== null) : [];
    const workerLines = floors.flatMap(floor => floor.children.filter(entry => entry.type === "labour").map(line => ({ line, floor })));
    const workerTotal = Math.round(Number(workerForm.quantity || 0) * Number(workerForm.unit_price || 0) * 100) / 100;

    const openWorker = (line: BreakdownItem | null) => {
        setWorkerForm(line ? {
            parent_id: String(line.parent_id ?? ""),
            worker_name: line.worker_name ?? line.name,
            worker_phone: line.worker_phone ?? "",
            quantity: line.quantity == null ? "" : String(line.quantity),
            unit_price: line.unit_price == null ? "" : String(line.unit_price),
            payment_status: line.payment_status ?? "unpaid",
        } : { ...EMPTY_WORKER, parent_id: floors.length === 1 ? String(floors[0].id) : "" });
        setFormError("");
        setWorkerModal({ line });
    };

    const submitWorker = (event: FormEvent) => {
        event.preventDefault();
        if (!workerModal) return;
        if (!workerForm.parent_id) {
            setFormError("Choose the item or floor.");
            return;
        }
        const payload = {
            type: "labour",
            parent_id: Number(workerForm.parent_id),
            worker_name: workerForm.worker_name.trim(),
            worker_phone: workerForm.worker_phone.trim(),
            quantity: Number(workerForm.quantity),
            unit_price: Number(workerForm.unit_price),
            payment_status: workerForm.payment_status,
        };
        const { line } = workerModal;
        void save(
            () => line
                ? axiosInstance.patch(`/construction/project-items/${line.id}`, payload)
                : axiosInstance.post(`/construction/projects/${projectId}/items`, payload),
            line ? "Line updated." : "Line added.",
            () => setWorkerModal(null),
        );
    };

    const renderWorkers = () => <div className="construction-record-detail__table-wrap"><table>
        <thead><tr>
            <th>Name</th><th>Phone</th><th>Item/Floor</th><th>M²</th>
            <th className="project-breakdown__amount">Price</th><th className="project-breakdown__amount">Total</th>
            <th>Status</th><th>Who</th><th>Date &amp; Time</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}
        </tr></thead>
        <tbody>
            {workerLines.map(({ line, floor }) => <tr key={line.id}>
                <td><b>{line.worker_name ?? line.name}</b></td>
                <td>{line.worker_phone || "—"}</td>
                <td>{floor.name}</td>
                <td>{line.quantity == null ? "—" : line.quantity.toLocaleString()}</td>
                <td className="project-breakdown__amount">{line.unit_price == null ? "—" : money(line.unit_price)}</td>
                <td className="project-breakdown__amount"><b>{money(line.planned_total)}</b></td>
                <td><span className={`status-pill ${line.payment_status === "paid" ? "" : line.payment_status === "partially_paid" ? "pending" : "inactive"}`}><i/> {paymentLabel(line.payment_status)}</span></td>
                <td><WhoCell who={line.who} who_action={line.who_action}/></td>
                <td>{dateTimeText(line.updated_at)}</td>
                {canEdit && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                    <button type="button" title="Edit line" aria-label={`Edit ${line.name}`} onClick={() => openWorker(line)}><Icon name="edit" size={15}/></button>
                    <button type="button" className="danger" title="Delete line" aria-label={`Delete ${line.name}`} onClick={() => setDeleteTarget(line)}><Icon name="delete" size={15}/></button>
                </div></td>}
            </tr>)}
            {!workerLines.length && <tr><td colSpan={canEdit ? 10 : 9} className="construction-record-detail__empty">{`Nothing entered for ${part?.name} yet.`}</td></tr>}
        </tbody>
    </table></div>;

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p>Contract amount <b>{money(data.contract_amount)}</b></p>
            {canEdit && <button type="button" className="btn btn-light" onClick={() => {
                setFormError("");
                setSplit(Object.fromEntries(data.sections.map(entry => [entry.id, String(entry.budget_percent)])));
            }}><Icon name="edit" size={15}/> Edit budget split</button>}
        </div>

        <div className="project-breakdown__sections">
            {data.sections.map((entry, index) => {
                const over = entry.spent_amount > entry.allocated_amount;
                const used = entry.allocated_amount > 0 ? Math.min(100, entry.spent_amount / entry.allocated_amount * 100) : over ? 100 : 0;
                return <button key={entry.id} type="button" aria-pressed={entry.id === section.id} className={`project-breakdown__section${entry.id === section.id ? " active" : ""}`} onClick={() => setActiveCode(entry.code)}>
                    <span className="project-breakdown__section-head"><b><span className="project-breakdown__section-icon"><Icon name={SECTION_ICONS[entry.code] ?? "layers"} size={15}/></span>{index + 1}. {entry.name}</b><em>{entry.budget_percent}%</em></span>
                    <strong>{money(entry.allocated_amount)}</strong>
                    <span className="progress"><i className={over ? "low" : ""} style={{ width: `${used}%` }}/></span>
                </button>;
            })}
        </div>

        {unassigned > 0 && <p className="project-breakdown__note">{money(unassigned)} of this project's expenses have no section yet. Edit them in Project Expenses to choose one.</p>}
        {data.other_currency_expense_count > 0 && <p className="project-breakdown__note">{data.other_currency_expense_count} expense(s) in another currency are not included in these totals.</p>}

        {/* Other Expenses has no parts: just the project's expenses in that section. */}
        {section.code === "other" ? <OtherExpenses key={section.id} projectId={projectId} sectionId={section.id} currencyCode={data.currency_code} onChange={() => { onChange?.(); void load(); }}/> : <div className="project-breakdown__items">
            <div className="project-breakdown__parts" role="tablist" aria-label={`${section.name} parts`}>
                {section.items.map((entry, index) => <button key={entry.id} type="button" role="tab" aria-selected={entry.id === part?.id} className={entry.id === part?.id ? "active" : ""} onClick={() => { setActivePart(entry.id); setMaterialSearch(""); }}>
                    <Icon name={entry.type === "material" ? "store" : "building"} size={15}/>
                    <span>{index + 1}. {entry.name}</span>
                    <b>{entry.progress === null ? money(entry.planned_total) : `${entry.progress}%`}</b>
                </button>)}
                {canEdit && <button type="button" className="project-breakdown__add-part" onClick={() => openItem(null, null)}><Icon name="plus" size={15}/> Add part</button>}
            </div>

            {!part ? <p className="construction-record-detail__empty">{`No ${section.name.toLowerCase()} parts yet.`}</p> : <>
                <div className="project-breakdown__bar">
                    <h4>{part.name}{part.notes && <small>{part.notes}</small>}</h4>
                    <div className="project-breakdown__tools">
                        {isMaterialPart(part) && <input type="search" value={materialSearch} onChange={event => setMaterialSearch(event.target.value)} placeholder="Search invoice, item or category" aria-label="Search invoice, item or category"/>}
                        {canEdit && !isFixed(part) && <>
                            <button type="button" className="btn btn-light" onClick={() => openItem(part, null)}><Icon name="edit" size={15}/> Edit part</button>
                            <button type="button" className="btn btn-light" onClick={() => setDeleteTarget(part)}><Icon name="delete" size={15}/> Delete part</button>
                        </>}
                        {canEdit && (hasFloors
                            ? <button type="button" className="btn btn-primary" onClick={() => floors.length
                                ? openWorker(null)
                                : toast.error("This project has no floors yet. Edit the project and enter its number of floors, then add lines here.")}><Icon name="plus" size={15}/> Add {part.name}</button>
                            : isMaterialPart(part)
                                ? <button type="button" className="btn btn-primary" onClick={openInvoice}><Icon name="plus" size={15}/> Add invoice</button>
                                : <button type="button" className="btn btn-primary" onClick={() => openItem(null, part)}><Icon name="plus" size={15}/> Add item</button>)}
                    </div>
                </div>
                {hasFloors && !data.floors && <p className="project-breakdown__note">This project has no number of floors yet. Edit the project and enter its floors to see them here.</p>}
                {isMaterialPart(part) ? renderMaterials(part) : hasFloors ? renderWorkers() : part.children.length
                    ? <div className="construction-record-detail__table-wrap"><table>
                        <thead><tr><th>Item</th><th className="project-breakdown__minor">Type</th><th>Quantity</th><th>Progress</th><th className="project-breakdown__amount">Planned cost</th><th>Who</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
                        <tbody>{renderItems(part.children)}</tbody>
                    </table></div>
                    : <p className="construction-record-detail__empty">{`Nothing inside ${part.name} yet.`}</p>}
            </>}
        </div>}

        <Modal
            open={!!itemModal}
            size={newPart || editingPart ? "normal" : "wide"}
            title={editingFixed || itemModal?.material ? form.name : `${itemModal?.item ? "Edit" : "Add"} ${newPart || editingPart ? "Part" : inMaterialPart ? "Material" : "Item"}`}
            subtitle={itemModal?.parent ? `${section.name} › ${itemModal.parent.name}` : section.name}
            onClose={() => setItemModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setItemModal(null)}>Cancel</button>
                <button type="submit" form="project-item-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            <form id="project-item-form" className="form-grid" onSubmit={submitItem}>
                {!editingFixed && !inMaterialPart && !newPart && !editingPart && <label className="field"><span>Type</span>
                    <select value={form.type} onChange={event => setForm({ ...form, type: event.target.value as ItemType, material_id: "" })}>
                        <option value="work">Work</option>
                        <option value="material">Material</option>
                    </select>
                </label>}
                {form.type === "material" && !inMaterialPart && materials.length > 0 && <label className="field"><span>From materials list (optional)</span>
                    <SearchSelect value={form.material_id} onChange={pickMaterial} placeholder="Select material"
                        choices={[{ value: "", label: "Not in the list" }, ...materials.map(entry => ({ value: String(entry.id), label: entry.name, hint: entry.code }))]}/>
                </label>}
                {!editingFixed && !itemModal?.material && <label className={`field${newPart || editingPart || inMaterialPart ? " full" : ""}`}><span>Name *</span>
                    <input required maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder={newPart || editingPart ? "e.g. Painting" : inMaterialPart ? "e.g. Bir 16 mm" : "e.g. Columns"}/>
                </label>}
                {!newPart && !editingPart && <>
                <label className="field"><span>Quantity</span>
                    <input type="number" min="0" step="any" value={form.quantity} onChange={event => setForm({ ...form, quantity: event.target.value })} placeholder="0"/>
                </label>
                <label className="field"><span>Unit</span>
                    <input maxLength={30} value={form.unit} onChange={event => setForm({ ...form, unit: event.target.value })} placeholder="e.g. bag, ton, m²"/>
                </label>
                <label className="field"><span>Planned cost ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0" step="0.01" disabled={!!itemModal?.item?.children.length} value={form.planned_amount} onChange={event => setForm({ ...form, planned_amount: event.target.value })} placeholder="0.00"/>
                    {!!itemModal?.item?.children.length && <small>Calculated from the items inside.</small>}
                    {!!itemModal?.parent && !itemModal.parent.children.length && itemModal.parent.planned_amount > 0
                        && <small>{itemModal.parent.name} will now show the total of the items inside it instead of {money(itemModal.parent.planned_amount)}.</small>}
                </label>
                {form.type === "work" && <label className="field"><span>Progress (%)</span>
                    <input type="number" min="0" max="100" step="1" disabled={!!itemModal?.item?.progress_is_average} value={form.progress} onChange={event => setForm({ ...form, progress: event.target.value })} placeholder="0"/>
                    <small>{itemModal?.item?.progress_is_average ? "The average of the work inside." : "0 is not started, 100 is done."}</small>
                </label>}
                <label className="field full"><span>Notes</span>
                    <textarea rows={2} maxLength={2000} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })}/>
                </label>
                </>}
                {newPart && <p className="project-breakdown__note field full">Like Faryamo and Feyrole, it gets one line per floor of the project, and you add the workers paid per m² on each floor.</p>}
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <datalist id="project-material-categories">{usedCategories.map(category => <option key={category} value={category}/>)}</datalist>

        <Modal
            open={!!invoiceForm}
            size="extraWide"
            title="Add Invoice"
            subtitle={part ? `${section.name} › ${part.name}` : section.name}
            onClose={() => setInvoiceForm(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setInvoiceForm(null)}>Cancel</button>
                <button type="submit" form="project-invoice-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Invoice"}</button>
            </>}
        >
            {invoiceForm && <form id="project-invoice-form" className="form-grid" onSubmit={submitInvoice}>
                <label className="field"><span>Invoice number *</span>
                    <input required maxLength={80} value={invoiceForm.invoice_no} placeholder="e.g. INV-2041" onChange={event => {
                        const existing = chargesOf(event.target.value);
                        setInvoiceForm({ ...invoiceForm, invoice_no: event.target.value, ...(existing ? { discount: String(existing.discount), tax: String(existing.tax) } : {}) });
                    }}/>
                    {chargesOf(invoiceForm.invoice_no) && <small>This invoice is already entered: these rows are added to it.</small>}
                </label>
                <label className="field"><span>Upload invoice</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => setInvoiceForm({ ...invoiceForm, file: event.target.files?.[0] ?? null })}/>
                    <small>Photo or PDF, up to 10 MB. Optional.</small>
                </label>
                <div className="field full">
                    <div className="table-wrap project-breakdown__rows"><table>
                        <thead><tr><th>Item *</th><th>Category</th><th>Quantity *</th><th>Price *</th><th className="project-breakdown__amount">Total</th><th aria-label="Remove row"/></tr></thead>
                        <tbody>{invoiceForm.rows.map((row, index) => <tr key={index}>
                            <td><input required maxLength={180} aria-label={`Item, row ${index + 1}`} value={row.name} onChange={event => setRow(index, { name: event.target.value })} placeholder="e.g. Cement"/></td>
                            <td><input maxLength={120} list="project-material-categories" aria-label={`Category, row ${index + 1}`} value={row.category} onChange={event => setRow(index, { category: event.target.value })} placeholder="e.g. Concrete"/></td>
                            <td><input type="number" required min="0.01" step="any" aria-label={`Quantity, row ${index + 1}`} value={row.quantity} onChange={event => setRow(index, { quantity: event.target.value })} placeholder="0"/></td>
                            <td><input type="number" required min="0" step="0.01" aria-label={`Price, row ${index + 1}`} value={row.unit_price} onChange={event => setRow(index, { unit_price: event.target.value })} placeholder="0.00"/></td>
                            <td className="project-breakdown__amount"><b>{money(rowTotal(row))}</b></td>
                            <td><button type="button" className="project-breakdown__remove-row" title="Remove row" aria-label={`Remove row ${index + 1}`} disabled={invoiceForm.rows.length === 1}
                                onClick={() => setInvoiceForm({ ...invoiceForm, rows: invoiceForm.rows.filter((_, at) => at !== index) })}><Icon name="delete" size={15}/></button></td>
                        </tr>)}</tbody>
                    </table></div>
                    <button type="button" className="btn btn-light project-breakdown__add-row" onClick={() => setInvoiceForm({ ...invoiceForm, rows: [...invoiceForm.rows, { ...EMPTY_ROW }] })}><Icon name="plus" size={15}/> Add row</button>
                </div>
                {(() => {
                    const subtotal = cents(invoiceForm.rows.reduce((sum, row) => sum + rowTotal(row), 0));
                    const total = cents(subtotal - Number(invoiceForm.discount || 0) + Number(invoiceForm.tax || 0));
                    return <div className="field full project-breakdown__summary">
                        <div><span>Subtotal</span><b>{money(subtotal)}</b></div>
                        <label><span>Discount ({currencySign(data.currency_code)})</span>
                            <input type="number" min="0" max={subtotal || undefined} step="0.01" value={invoiceForm.discount} placeholder="0.00" onChange={event => setInvoiceForm({ ...invoiceForm, discount: event.target.value })}/>
                        </label>
                        <label><span>Tax ({currencySign(data.currency_code)})</span>
                            <input type="number" min="0" step="0.01" value={invoiceForm.tax} placeholder="0.00" onChange={event => setInvoiceForm({ ...invoiceForm, tax: event.target.value })}/>
                        </label>
                        <div className="is-total"><span>Total</span><b>{money(total)}</b></div>
                    </div>;
                })()}
            </form>}
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <Modal
            open={!!rowEdit}
            title="Edit Row"
            subtitle={rowEdit?.row.invoice_no ? `Invoice ${rowEdit.row.invoice_no}` : part?.name}
            onClose={() => setRowEdit(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setRowEdit(null)}>Cancel</button>
                <button type="submit" form="project-row-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            {rowEdit && <form id="project-row-form" className="form-grid" onSubmit={submitRowEdit}>
                <label className="field"><span>Invoice number *</span>
                    <input required maxLength={80} value={rowEdit.form.invoice_no} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, invoice_no: event.target.value } })}/>
                </label>
                <label className="field"><span>{rowEdit.row.invoice_file ? "Replace invoice" : "Upload invoice"}</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, file: event.target.files?.[0] ?? null } })}/>
                    {rowEdit.row.invoice_file && <small><a href={rowEdit.row.invoice_file} target="_blank" rel="noreferrer">Open the current invoice</a></small>}
                </label>
                <label className="field"><span>Item *</span>
                    <input required maxLength={180} value={rowEdit.form.name} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, name: event.target.value } })}/>
                </label>
                <label className="field"><span>Category</span>
                    <input maxLength={120} list="project-material-categories" value={rowEdit.form.category} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, category: event.target.value } })}/>
                </label>
                <label className="field"><span>Quantity *</span>
                    <input type="number" required min="0.01" step="any" value={rowEdit.form.quantity} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, quantity: event.target.value } })}/>
                </label>
                <label className="field"><span>Price ({currencySign(data.currency_code)}) *</span>
                    <input type="number" required min="0" step="0.01" value={rowEdit.form.unit_price} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, unit_price: event.target.value } })}/>
                </label>
                <label className="field full"><span>Total</span>
                    <input readOnly value={money(rowTotal(rowEdit.form))} aria-label="Total, quantity times price"/>
                </label>
                <label className="field"><span>Invoice discount ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0" step="0.01" value={rowEdit.form.discount} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, discount: event.target.value } })}/>
                    <small>For the whole invoice, not only this row.</small>
                </label>
                <label className="field"><span>Invoice tax ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0" step="0.01" value={rowEdit.form.tax} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, tax: event.target.value } })}/>
                </label>
            </form>}
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <Modal
            open={!!workerModal}
            title={`${workerModal?.line ? "Edit" : "Add"} ${part?.name ?? "Line"}`}
            subtitle={part ? `${section.name} › ${part.name}` : section.name}
            onClose={() => setWorkerModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setWorkerModal(null)}>Cancel</button>
                <button type="submit" form="project-worker-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            <form id="project-worker-form" className="form-grid" onSubmit={submitWorker}>
                <label className="field"><span>Name *</span>
                    <input required maxLength={180} value={workerForm.worker_name} onChange={event => setWorkerForm({ ...workerForm, worker_name: event.target.value })} placeholder="e.g. Ahmed Hassan Ali"/>
                </label>
                <label className="field"><span>Phone *</span>
                    <input required maxLength={40} value={workerForm.worker_phone} onChange={event => setWorkerForm({ ...workerForm, worker_phone: event.target.value })} placeholder="e.g. +252 61 234 5678"/>
                </label>
                <label className="field full"><span>Item/Floor *</span>
                    <SearchSelect value={workerForm.parent_id} onChange={value => setWorkerForm({ ...workerForm, parent_id: value })} placeholder="Select floor"
                        choices={floors.map(floor => ({ value: String(floor.id), label: floor.name }))}/>
                </label>
                <label className="field"><span>M² *</span>
                    <input type="number" required min="0.01" step="any" value={workerForm.quantity} onChange={event => setWorkerForm({ ...workerForm, quantity: event.target.value })} placeholder="e.g. 120"/>
                </label>
                <label className="field"><span>Price per m² ({currencySign(data.currency_code)}) *</span>
                    <input type="number" required min="0" step="0.01" value={workerForm.unit_price} onChange={event => setWorkerForm({ ...workerForm, unit_price: event.target.value })} placeholder="e.g. 2.50"/>
                </label>
                <label className="field"><span>Total</span>
                    <input readOnly value={money(workerTotal)} aria-label="Total, M² times price"/>
                    <small>M² × price</small>
                </label>
                <label className="field"><span>Status *</span>
                    <SearchSelect value={workerForm.payment_status} onChange={value => setWorkerForm({ ...workerForm, payment_status: (value || "unpaid") as PaymentStatus })} choices={PAYMENT_STATUSES}/>
                </label>
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <Modal
            open={!!split}
            title="Edit Budget Split"
            subtitle="Share of the contract amount for each section. The total must be 100%."
            onClose={() => setSplit(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setSplit(null)}>Cancel</button>
                <button type="submit" form="project-split-form" className="btn btn-primary" disabled={saving || splitTotal !== 100}>{saving ? "Saving…" : "Save Split"}</button>
            </>}
        >
            <form id="project-split-form" className="form-grid" onSubmit={submitSplit}>
                {split && data.sections.map(entry => <label className="field full" key={entry.id}><span>{entry.name} (%)</span>
                    <input type="number" min="0" max="100" step="0.01" value={split[entry.id]} onChange={event => setSplit({ ...split, [entry.id]: event.target.value })}/>
                </label>)}
            </form>
            <p className={splitTotal === 100 ? "" : "text-danger"} aria-live="polite">Total: <b>{splitTotal}%</b></p>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <DeleteDialog
            open={!!deleteTarget}
            title={deleteTarget?.parent_id === null ? "Delete Part" : "Delete Item"}
            message={`Are you sure you want to delete ${deleteTarget?.name ?? "this item"}?`}
            blocked={deleteTarget?.children.length ? "Delete the items inside this one first." : null}
            pending={saving}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void save(() => axiosInstance.delete(`/construction/project-items/${deleteTarget?.id}`, { data: { reason } }), "Item deleted.", () => setDeleteTarget(null))}
        />
    </div>;
}
