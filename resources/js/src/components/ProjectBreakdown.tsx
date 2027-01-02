import AddMaterialModal, { type Material } from "./AddMaterialModal";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { currencySign, dateTimeText, money as moneyText } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DatePicker, { isoDate } from "./DatePicker";
import DeleteDialog, { CANCEL_PAYMENT_WORDS } from "./DeleteDialog";
import Icon, { type IconName } from "./Icon";
import Modal from "./Modal";
import OtherExpenses from "./OtherExpenses";
import PayModal, { type PaymentFields } from "./PayModal";
import { ProgressBar, ProgressRing, progressLabel } from "./ProgressBar";
import { SectionLimit, type ProjectContract, type SectionBudget } from "./ProjectBudget";
import SearchSelect, { namePhone } from "./SearchSelect";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type ItemType = "work" | "material" | "labour" | "rental";
type PaymentStatus = "unpaid" | "partially_paid" | "paid";
type Payment = { id: number; payment_no: string; payment_date: string; amount: number; payment_method: string | null; reference: string | null; who: string | null; for_workers?: boolean };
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
    engineer_id: number | null;
    worker_name: string | null;
    worker_phone: string | null;
    unit_price: number | null;
    payment_status: PaymentStatus | null;
    paid_amount: number;
    payments: Payment[];
    /** Material rows come from supplier invoices; many rows can share an invoice number and its uploaded file. */
    invoice_no: string | null;
    category: string | null;
    invoice_file: string | null;
    /** On a Material part: the discount and tax of each invoice its rows come from (already in planned_total). */
    invoices?: InvoiceCharges[];
    /** Rentals: the day it was rented from. The days are its quantity, the price per day its unit_price. */
    start_date: string | null;
    created_at: string | null;
    updated_at: string | null;
    who: string;
    who_action: string | null;
    children: BreakdownItem[];
};
type Section = SectionBudget & {
    planned_amount: number;
    progress: number | null;
    spent_amount: number;
    items: BreakdownItem[];
};
type Breakdown = Omit<ProjectContract, "sections"> & {
    materials: Material[];
    /** Registered in the project's Engineers tab; the work on a floor is given to one of them. */
    engineers: { engineer_id: number; name: string; phone: string | null }[];
    sections: Section[];
    unassigned_expenses: { spent_amount: number };
    other_currency_expense_count: number;
};
type ItemForm = { type: ItemType; name: string; material_id: string; quantity: string; unit: string; planned_amount: string; progress: string; notes: string; order_no: string };
/** `material` is the row of the materials list being planned. */
type ItemModal = { item: BreakdownItem | null; parent: BreakdownItem | null; material?: Material };

const EMPTY_ITEM: ItemForm = { type: "work", name: "", material_id: "", quantity: "", unit: "", planned_amount: "", progress: "0", notes: "", order_no: "" };

type RentalForm = { name: string; days: string; price_per_day: string; start_date: string };

type WorkerForm = { parent_id: string; engineer_id: string; quantity: string; unit_price: string };
const EMPTY_WORKER: WorkerForm = { parent_id: "", engineer_id: "", quantity: "", unit_price: "" };
const PAYMENT_STATUSES: { value: PaymentStatus; label: string }[] = [
    { value: "unpaid", label: "Unpaid" },
    { value: "partially_paid", label: "Partly paid" },
    { value: "paid", label: "Paid" },
];
type InvoiceCharges = { id: number; invoice_no: string; invoice_date: string | null; discount: number; tax: number; total: number; paid_amount: number; payment_status: PaymentStatus; payments: Payment[] };
/** What the Pay window is open for: an engineer's work or a whole invoice. */
type PayTarget = { url: string; name: string; total: number; paid: number; payments: Payment[] };
/** The item is chosen from the materials list, which gives its category and unit. */
type InvoiceRow = { material_id: string; quantity: string; unit_price: string };
const EMPTY_ROW: InvoiceRow = { material_id: "", quantity: "", unit_price: "" };
type InvoiceForm = { invoice_no: string; invoice_date: string; file: File | null; rows: InvoiceRow[]; discount: string; tax: string };
/** Editing one row of an invoice, and the date, discount and tax of that invoice. */
type RowForm = InvoiceRow & { invoice_no: string; invoice_date: string; file: File | null; discount: string; tax: string };
/** An amount of nothing shows as an empty box, because amount boxes do not take 0. */
const amountText = (amount?: number | null) => amount ? String(amount) : "";
const cents = (amount: number) => Math.round(amount * 100) / 100;
const rowTotal = (row: { quantity: string; unit_price: string }) => Math.round(Number(row.quantity || 0) * Number(row.unit_price || 0) * 100) / 100;
const MULTIPART = { headers: { "Content-Type": "multipart/form-data" } };

const paymentLabel = (status: PaymentStatus | null) => PAYMENT_STATUSES.find(entry => entry.value === status)?.label ?? "—";
const PaymentPill = ({ status }: { status: PaymentStatus | null }) => <span className={`status-pill ${status === "paid" ? "" : status === "partially_paid" ? "pending" : "inactive"}`}><i/> {paymentLabel(status)}</span>;

const messageOf = (error: unknown): string => {
    const data = error as { message?: string; errors?: Record<string, string[]> } | null;
    return Object.values(data?.errors ?? {})[0]?.[0] ?? data?.message ?? "Request could not be completed.";
};
/** Structural is the building itself, Finishing the painting and fitting out, Other Expenses everything else. */
const SECTION_ICONS: Record<string, IconName> = { structural: "building", sub_structure: "layers", super_structure: "building", finishing: "brush", other: "receipt" };
const isFixed = (item: BreakdownItem | null | undefined) => !!item && (item.code !== null || item.floor_no !== null);
const isRentalPart = (item: BreakdownItem | null | undefined) => item?.code === "rental";
const partIcon = (item: BreakdownItem): IconName => isRentalPart(item) ? "clock" : item.type === "material" ? "store" : "building";
const isMaterialPart = (item: BreakdownItem | null | undefined) => item?.code === "material";
const numberOrNull = (value: string): number | null => value === "" ? null : Number(value);

/** Total, paid and left, with every payment made so far. */
function PaymentsList({ target, money, onCancel }: { target: PayTarget | null; money: (amount: number) => string; onCancel?: (payment: Payment) => void }) {
    if (!target) return null;
    return <div className="field full project-payments">
        <div className="project-payments__totals">
            <div><span>Total</span><b>{money(target.total)}</b></div>
            <div><span>Paid</span><b>{money(target.paid)}</b></div>
            <div><span>Left to pay</span><b>{money(cents(Math.max(0, target.total - target.paid)))}</b></div>
        </div>
        {target.payments.length > 0 && <ul>{target.payments.map(payment => <li key={payment.id}>
            <span><b>{payment.payment_no}</b><small>{[payment.for_workers && "Salaries of the workers", dateText(payment.payment_date), payment.payment_method, payment.reference, payment.who].filter(Boolean).join(" · ")}</small></span>
            <span className="project-payments__amount"><b>{money(payment.amount)}</b>
                {onCancel && <button type="button" className="text-button" aria-label={`Cancel payment ${payment.payment_no}`} onClick={() => onCancel(payment)}>Cancel payment</button>}</span>
        </li>)}</ul>}
    </div>;
}

export default function ProjectBreakdown({ projectId, onChange }: { projectId: string; onChange?: () => void }) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit projects");
    const canPay = hasPermission("pay construction expenses");
    const canCancel = hasPermission("manage cancelled payments");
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
    /** Sub-structure's share while Structural is being divided; Super-structure gets the rest. */
    const [divide, setDivide] = useState<string | null>(null);
    const [joining, setJoining] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<BreakdownItem | null>(null);
    /** The worker line being added (line null) or edited. */
    const [workerModal, setWorkerModal] = useState<{ line: BreakdownItem | null } | null>(null);
    const [workerForm, setWorkerForm] = useState<WorkerForm>(EMPTY_WORKER);
    /** The rental being added (row null) or edited. */
    const [rentalModal, setRentalModal] = useState<{ row: BreakdownItem | null; form: RentalForm } | null>(null);
    /** Adding an invoice to the open Material part, and editing one of its rows. */
    const [invoiceForm, setInvoiceForm] = useState<InvoiceForm | null>(null);
    /** Materials registered from an invoice since the page was loaded, and the one being registered. */
    const [addedMaterials, setAddedMaterials] = useState<Material[]>([]);
    const [newMaterial, setNewMaterial] = useState<{ name: string; choose: (id: string) => void } | null>(null);
    const [rowEdit, setRowEdit] = useState<{ row: BreakdownItem; form: RowForm } | null>(null);

    const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
    const [payAmount, setPayAmount] = useState("");
    const [cancelTarget, setCancelTarget] = useState<Payment | null>(null);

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
    const materials = [...data.materials, ...addedMaterials.filter(added => !data.materials.some(entry => entry.id === added.id))];
    const splitTotal = split ? Math.round(Object.values(split).reduce((sum, value) => sum + Number(value || 0), 0) * 100) / 100 : 0;
    const unassigned = data.unassigned_expenses.spent_amount;
    const structural = data.sections.find(entry => entry.code === "structural");
    const structuralPieces = data.sections.filter(entry => entry.part_of === "Structural");
    const structuralPercent = structural?.budget_percent ?? cents(structuralPieces.reduce((sum, entry) => sum + entry.budget_percent, 0));
    const superPercent = cents(structuralPercent - Number(divide || 0));

    const reload = () => { onChange?.(); void load(); };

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

    const openPay = (target: PayTarget) => {
        const left = cents(target.total - target.paid);
        setPayAmount(left > 0 ? String(left) : "");
        setPayTarget(target);
    };
    const pay = async (payment: PaymentFields) => {
        if (!payTarget) return;
        try {
            await axiosInstance.post(payTarget.url, { ...payment, amount: Number(payAmount) });
        } catch (error) {
            throw new Error(messageOf(error));
        }
        toast.success("Payment saved.");
        setPayTarget(null);
        reload();
    };
    const openCancel = canCancel ? (payment: Payment) => { setPayTarget(null); setFormError(""); setCancelTarget(payment); } : undefined;
    const workPay = (line: BreakdownItem): PayTarget => ({ url: `/construction/project-items/${line.id}/payments`, name: line.worker_name ?? line.name, total: line.planned_total, paid: line.paid_amount, payments: line.payments });
    const invoicePay = (invoice: InvoiceCharges): PayTarget => ({ url: `/construction/project-material-invoices/${invoice.id}/payments`, name: invoice.invoice_no, total: invoice.total, paid: invoice.paid_amount, payments: invoice.payments });
    /** Pay while something is left; afterwards the same button shows what was paid. */
    const payButton = (target: PayTarget) => {
        const owed = canPay && target.total > target.paid;
        if (!owed && !target.payments.length) return null;
        const label = owed ? "Pay" : "See payments";
        return <button type="button" title={label} aria-label={`${label} ${target.name}`} onClick={() => openPay(target)}><Icon name={owed ? "money" : "eye"} size={15}/></button>;
    };
    /** Paid so far, and what is left under it. */
    const paidCell = (total: number, paid: number) => <>{money(paid)}{total > paid && <small className="project-breakdown__left">{`${money(cents(total - paid))} left`}</small>}</>;

    const openItem = (item: BreakdownItem | null, parent: BreakdownItem | null, material?: Material) => {
        setForm(item ? {
            type: item.type,
            name: item.name,
            material_id: item.material_id == null ? "" : String(item.material_id),
            quantity: item.quantity == null ? "" : String(item.quantity),
            unit: item.unit ?? "",
            planned_amount: amountText(item.planned_amount),
            progress: String(item.progress ?? 0),
            notes: item.notes ?? "",
            order_no: item.parent_id === null ? String(section.items.findIndex(entry => entry.id === item.id) + 1) : "",
        } : {
            ...EMPTY_ITEM,
            // After the last work part, so before Material and Rentals.
            order_no: String(section.items.reduce((last, entry, index) => isMaterialPart(entry) || isRentalPart(entry) ? last : index + 1, 0) + 1),
            type: isMaterialPart(parent) ? "material" : "work",
            ...(material ? { material_id: String(material.id), name: material.name, unit: material.unit ?? "" } : {}),
        });
        setFormError("");
        setItemModal({ item, parent, material });
    };

    const submitItem = (event: FormEvent) => {
        event.preventDefault();
        if (!itemModal) return;
        // A floor only has how far it is; its costs are the workers entered on it.
        const payload = itemModal.item?.floor_no != null ? { progress: Number(form.progress || 0), notes: form.notes.trim() || null } : {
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
        // A part has only its name and its place; it gets the project's floors by itself.
        if (!parent && (!item || item.parent_id === null)) {
            const name = form.name.trim();
            const order_no = Number(form.order_no);
            void save(
                () => item
                    ? axiosInstance.patch(`/construction/project-items/${item.id}`, isFixed(item) ? { order_no } : { name, order_no })
                    : axiosInstance.post(`/construction/projects/${projectId}/items`, { project_section_id: section.id, name, order_no }),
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

    const submitDivide = (event: FormEvent) => {
        event.preventDefault();
        void save(() => axiosInstance.put(`/construction/projects/${projectId}/structure`, { divided: true, sub_percent: Number(divide) }), "Structural divided.", () => { setDivide(null); setActiveCode("sub_structure"); });
    };
    const join = () => void save(() => axiosInstance.put(`/construction/projects/${projectId}/structure`, { divided: false }), "Structural joined again.", () => { setJoining(false); setActiveCode("structural"); });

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

    const materialCategories = [...new Set(materials.map(entry => entry.category ?? "").filter(Boolean))].sort();
    const materialOf = (id: string) => materials.find(entry => String(entry.id) === id);
    /** The item of an invoice row. `kept` is the material already on the row, which may be inactive by now. */
    const materialSelect = (value: string, choose: (id: string) => void, kept?: BreakdownItem) => <SearchSelect
        value={value}
        onChange={choose}
        placeholder="Select material"
        choices={[
            ...materials.map(entry => ({ value: String(entry.id), label: entry.name, hint: `${entry.code ?? ""} ${entry.category ?? ""}` })),
            ...(kept?.material_id != null && !materialOf(String(kept.material_id)) ? [{ value: String(kept.material_id), label: kept.material_name ?? kept.name }] : []),
        ]}
        onAdd={hasPermission("create materials") ? name => setNewMaterial({ name, choose }) : undefined}
        addLabel="Add new material"
    />;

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
        const shown = (list.invoices ?? []).filter(invoice => !materialSearch || rows.some(row => row.invoice_no?.toLowerCase() === invoice.invoice_no.toLowerCase()));
        return <>{shown.length > 0 && <div className="construction-record-detail__table-wrap"><table>
            <thead><tr>
                <th>Invoice No</th><th>Invoice Date</th><th className="project-breakdown__amount">Total</th><th className="project-breakdown__amount">Paid</th><th>Status</th><th className="project-breakdown__actions">Payment</th>
            </tr></thead>
            <tbody>{shown.map(invoice => <tr key={invoice.id}>
                <td><span className="record-id">{invoice.invoice_no}</span></td>
                <td>{invoice.invoice_date ? dateText(invoice.invoice_date) : "—"}</td>
                <td className="project-breakdown__amount"><b>{money(invoice.total)}</b></td>
                <td className="project-breakdown__amount">{paidCell(invoice.total, invoice.paid_amount)}</td>
                <td><PaymentPill status={invoice.payment_status}/></td>
                <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">{payButton(invoicePay(invoice)) ?? "—"}</div></td>
            </tr>)}</tbody>
        </table></div>}
        <div className="construction-record-detail__table-wrap"><table>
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
        </table></div></>;
    };

    /** An invoice already entered in the open Material part, so more rows of it keep its discount and tax. */
    const chargesOf = (invoiceNo: string) => part?.invoices?.find(invoice => invoice.invoice_no === invoiceNo.trim());
    const openInvoice = () => {
        setInvoiceForm({ invoice_no: "", invoice_date: isoDate(new Date()), file: null, rows: [{ ...EMPTY_ROW }], discount: "", tax: "" });
        setFormError("");
    };
    const setRow = (index: number, change: Partial<InvoiceRow>) => setInvoiceForm(current => current && ({ ...current, rows: current.rows.map((row, at) => at === index ? { ...row, ...change } : row) }));

    const submitInvoice = (event: FormEvent) => {
        event.preventDefault();
        if (!invoiceForm || !part) return;
        if (!invoiceForm.invoice_date) {
            setFormError("Choose the invoice date.");
            return;
        }
        if (invoiceForm.rows.some(row => !row.material_id)) {
            setFormError("Choose the item of every row from the materials list.");
            return;
        }
        const body = new FormData();
        body.append("parent_id", String(part.id));
        body.append("invoice_no", invoiceForm.invoice_no.trim());
        body.append("invoice_date", invoiceForm.invoice_date);
        if (invoiceForm.file) body.append("invoice_file", invoiceForm.file);
        invoiceForm.rows.forEach((row, index) => {
            body.append(`rows[${index}][material_id]`, row.material_id);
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
            invoice_date: chargesOf(row.invoice_no ?? "")?.invoice_date?.slice(0, 10) ?? "",
            material_id: row.material_id == null ? "" : String(row.material_id),
            quantity: row.quantity == null ? "" : String(row.quantity),
            unit_price: row.unit_price == null ? "" : String(row.unit_price),
            file: null,
            discount: amountText(chargesOf(row.invoice_no ?? "")?.discount),
            tax: amountText(chargesOf(row.invoice_no ?? "")?.tax),
        } });
        setFormError("");
    };

    const submitRowEdit = (event: FormEvent) => {
        event.preventDefault();
        if (!rowEdit) return;
        const { form: values, row } = rowEdit;
        if (!values.material_id) {
            setFormError("Choose the item from the materials list.");
            return;
        }
        // POST with _method=PATCH, because a file can only be sent that way.
        const body = new FormData();
        body.append("_method", "PATCH");
        body.append("invoice_no", values.invoice_no.trim());
        if (values.invoice_date) body.append("invoice_date", values.invoice_date);
        body.append("material_id", values.material_id);
        body.append("quantity", values.quantity);
        body.append("unit_price", values.unit_price);
        body.append("discount", values.discount || "0");
        body.append("tax", values.tax || "0");
        if (values.file) body.append("invoice_file", values.file);
        void save(() => axiosInstance.post(`/construction/project-items/${row.id}`, body, MULTIPART), "Row updated.", () => setRowEdit(null));
    };

    const openRental = (row: BreakdownItem | null) => {
        setRentalModal({ row, form: {
            name: row?.name ?? "",
            days: row?.quantity == null ? "" : String(row.quantity),
            price_per_day: row?.unit_price == null ? "" : String(row.unit_price),
            start_date: row ? row.start_date?.slice(0, 10) ?? "" : isoDate(new Date()),
        } });
        setFormError("");
    };
    const setRental = (change: Partial<RentalForm>) => setRentalModal(current => current && { ...current, form: { ...current.form, ...change } });
    const submitRental = (event: FormEvent) => {
        event.preventDefault();
        if (!rentalModal || !part) return;
        const { row, form: values } = rentalModal;
        if (!values.start_date) {
            setFormError("Choose the start date.");
            return;
        }
        const payload = { name: values.name.trim(), days: Number(values.days), price_per_day: Number(values.price_per_day), start_date: values.start_date };
        void save(
            () => row
                ? axiosInstance.patch(`/construction/project-items/${row.id}`, payload)
                : axiosInstance.post(`/construction/projects/${projectId}/items`, { ...payload, type: "rental", parent_id: part.id }),
            row ? "Rental updated." : "Rental added.",
            () => setRentalModal(null),
        );
    };

    /** Things rented from someone else, newest first: days × price per day, and what is still owed. */
    const renderRentals = (list: BreakdownItem) => {
        const rows = [...list.children].sort((a, b) => b.id - a.id);
        const paid = cents(rows.reduce((sum, row) => sum + row.paid_amount, 0));
        const actions = canEdit || canPay || rows.some(row => row.payments.length > 0);
        return <div className="construction-record-detail__table-wrap project-breakdown__rentals"><table>
            <thead><tr>
                <th>Item Name</th><th>Days</th><th className="project-breakdown__amount">Price per Day</th><th>Start Date</th>
                <th className="project-breakdown__amount">Total</th><th className="project-breakdown__amount">Balance</th>
                <th>Status</th><th>Who</th><th>Registered</th>{actions && <th className="project-breakdown__actions">Actions</th>}
            </tr></thead>
            <tbody>
                {rows.map(row => <tr key={row.id}>
                    <td><b>{row.name}</b></td>
                    <td>{(row.quantity ?? 0).toLocaleString()}</td>
                    <td className="project-breakdown__amount">{money(row.unit_price ?? 0)}</td>
                    <td>{dateText(row.start_date) || "—"}</td>
                    <td className="project-breakdown__amount"><b>{money(row.planned_total)}</b></td>
                    <td className="project-breakdown__amount">{money(cents(row.planned_total - row.paid_amount))}</td>
                    <td><PaymentPill status={row.payment_status}/></td>
                    <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                    <td>{dateTimeText(row.created_at)}</td>
                    {actions && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        {payButton(workPay(row))}
                        {canEdit && <button type="button" title="Edit rental" aria-label={`Edit ${row.name}`} onClick={() => openRental(row)}><Icon name="edit" size={15}/></button>}
                        {canEdit && <button type="button" className="danger" title="Delete rental" aria-label={`Delete ${row.name}`} onClick={() => setDeleteTarget(row)}><Icon name="delete" size={15}/></button>}
                    </div></td>}
                </tr>)}
                {!rows.length && <tr><td colSpan={actions ? 10 : 9} className="construction-record-detail__empty">Nothing rented yet.</td></tr>}
            </tbody>
            {rows.length > 0 && <tfoot className="project-breakdown__totals"><tr className="is-total">
                <td colSpan={4} className="project-breakdown__amount">Total</td>
                <td className="project-breakdown__amount"><b>{money(list.planned_total)}</b></td>
                <td className="project-breakdown__amount"><b>{money(cents(list.planned_total - paid))}</b></td>
                <td colSpan={actions ? 4 : 3}/>
            </tr></tfoot>}
        </table></div>;
    };

    const hasFloors = !!part?.has_floors;
    const editingFixed = isFixed(itemModal?.item);
    const inMaterialPart = isMaterialPart(itemModal?.parent) || (!!itemModal?.item && section.items.some(entry => isMaterialPart(entry) && entry.children.some(child => child.id === itemModal.item?.id)));
    const newPart = !!itemModal && !itemModal.item && !itemModal.parent;
    const editingFloor = itemModal?.item?.floor_no != null;
    const editingPart = !!itemModal?.item && itemModal.item.parent_id === null;

    /** Faryamo and Feyrole: the work is paid per m² to whoever does each floor, so the table lists those worker lines. */
    const floors = hasFloors && part ? part.children.filter(entry => entry.floor_no !== null) : [];
    const workerLines = floors.flatMap(floor => floor.children.filter(entry => entry.type === "labour").map(line => ({ line, floor })));
    const workerTotal = Math.round(Number(workerForm.quantity || 0) * Number(workerForm.unit_price || 0) * 100) / 100;

    const openWorker = (line: BreakdownItem | null) => {
        setWorkerForm(line ? {
            parent_id: String(line.parent_id ?? ""),
            engineer_id: line.engineer_id == null ? "" : String(line.engineer_id),
            quantity: line.quantity == null ? "" : String(line.quantity),
            unit_price: line.unit_price == null ? "" : String(line.unit_price),
        } : { ...EMPTY_WORKER, parent_id: floors.length === 1 ? String(floors[0].id) : "" });
        setFormError("");
        setWorkerModal({ line });
    };

    /** The project's engineers, plus the one already on the line when they have left the project since. */
    const engineerChoices = [
        ...data.engineers.map(person => ({ value: String(person.engineer_id), label: person.name, pick: namePhone(person.name, person.phone) })),
        ...(workerModal?.line?.engineer_id && !data.engineers.some(person => person.engineer_id === workerModal.line?.engineer_id)
            ? [{ value: String(workerModal.line.engineer_id), label: workerModal.line.name, pick: namePhone(workerModal.line.name, workerModal.line.worker_phone) }] : []),
    ];

    const submitWorker = (event: FormEvent) => {
        event.preventDefault();
        if (!workerModal) return;
        if (!workerForm.parent_id) {
            setFormError("Choose the item or floor.");
            return;
        }
        if (!workerForm.engineer_id) {
            setFormError("Select an engineer.");
            return;
        }
        const payload = {
            type: "labour",
            parent_id: Number(workerForm.parent_id),
            engineer_id: Number(workerForm.engineer_id),
            quantity: Number(workerForm.quantity),
            unit_price: Number(workerForm.unit_price),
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

    /** Only floors given to an engineer are worked on, so only those are shown. */
    const startedFloors = floors.filter(floor => floor.children.length > 0);
    /** How far each floor is. Its percent counts in the part, the section and the whole project. */
    const renderFloors = () => startedFloors.length > 0 && <ul className="project-floors" aria-label={`${part?.name} progress`}>
        {startedFloors.map(floor => <li key={floor.id} className={floor.progress === 100 ? "is-done" : floor.progress ? "is-started" : ""}>
            <ProgressRing value={floor.progress ?? 0} label={`${floor.name} progress`}/>
            <div className="project-floors__name"><b>{floor.name}</b><span>{progressLabel(floor.progress ?? 0)}</span>{floor.notes && <small title={floor.notes}>{floor.notes}</small>}</div>
            {canEdit && <div className="row-actions construction-row-actions">
                {(floor.progress ?? 0) < 100 && <button type="button" title="Mark as done" aria-label={`Mark ${floor.name} as done`} disabled={saving} onClick={() => void save(() => axiosInstance.patch(`/construction/project-items/${floor.id}`, { progress: 100 }), `${floor.name} is done.`, () => undefined)}><Icon name="check" size={15}/></button>}
                <button type="button" title="Edit progress" aria-label={`Edit ${floor.name}`} onClick={() => openItem(floor, null)}><Icon name="edit" size={15}/></button>
            </div>}
        </li>)}
    </ul>;

    const workActions = canEdit || canPay || workerLines.some(({ line }) => line.payments.length > 0);
    const renderWorkers = () => <div className="construction-record-detail__table-wrap"><table>
        <thead><tr>
            <th>Name</th><th>Phone</th><th>Item/Floor</th><th>M²</th>
            <th className="project-breakdown__amount">Price</th><th className="project-breakdown__amount">Total</th>
            <th className="project-breakdown__amount">Paid</th><th>Status</th><th>Who</th><th>Date &amp; Time</th>{workActions && <th className="project-breakdown__actions">Actions</th>}
        </tr></thead>
        <tbody>
            {workerLines.map(({ line, floor }) => <tr key={line.id}>
                <td><b>{line.worker_name ?? line.name}</b></td>
                <td>{line.worker_phone || "—"}</td>
                <td>{floor.name}</td>
                <td>{line.quantity == null ? "—" : line.quantity.toLocaleString()}</td>
                <td className="project-breakdown__amount">{line.unit_price == null ? "—" : money(line.unit_price)}</td>
                <td className="project-breakdown__amount"><b>{money(line.planned_total)}</b></td>
                <td className="project-breakdown__amount">{paidCell(line.planned_total, line.paid_amount)}</td>
                <td><PaymentPill status={line.payment_status}/></td>
                <td><WhoCell who={line.who} who_action={line.who_action}/></td>
                <td>{dateTimeText(line.updated_at)}</td>
                {workActions && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                    {payButton(workPay(line))}
                    {canEdit && <button type="button" title="Edit line" aria-label={`Edit ${line.name}`} onClick={() => openWorker(line)}><Icon name="edit" size={15}/></button>}
                    {canEdit && <button type="button" className="danger" title="Delete line" aria-label={`Delete ${line.name}`} onClick={() => setDeleteTarget(line)}><Icon name="delete" size={15}/></button>}
                </div></td>}
            </tr>)}
            {!workerLines.length && <tr><td colSpan={workActions ? 11 : 10} className="construction-record-detail__empty">{`Nothing entered for ${part?.name} yet.`}</td></tr>}
        </tbody>
    </table></div>;

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p className="project-contract__total">
                <span>Contract amount <b>{money(data.contract_amount)}</b></span>
                {!!data.floors && <span>Floors <b>{data.floors}</b></span>}
                {structuralPieces.length > 0 && <span>Structural <b>{`${structuralPercent}% · ${money(cents(structuralPieces.reduce((sum, entry) => sum + entry.allocated_amount, 0)))}`}</b></span>}
            </p>
            {hasPermission("manage extra money") && <div className="project-breakdown__tools">
            {structural
                ? <button type="button" className="btn btn-light" onClick={() => { setFormError(""); setDivide(String(cents(structuralPercent * 0.375))); }}><Icon name="layers" size={15}/> Divide Structural</button>
                : structuralPieces.length > 0 && <button type="button" className="btn btn-light" onClick={() => { setFormError(""); setJoining(true); }}><Icon name="layers" size={15}/> Join Structural</button>}
            <button type="button" className="btn btn-light" onClick={() => {
                setFormError("");
                setSplit(Object.fromEntries(data.sections.map(entry => [entry.id, String(entry.budget_percent)])));
            }}><Icon name="edit" size={15}/> Edit budget split</button></div>}
        </div>

        <div className={`project-breakdown__sections${data.sections.length > 3 ? " is-four" : ""}`}>
            {data.sections.map((entry, index) => {
                const { limit_amount: limit } = entry;
                const over = limit !== null && entry.used_amount > limit;
                const used = limit ? Math.min(100, entry.used_amount / limit * 100) : over ? 100 : 0;
                return <button key={entry.id} type="button" aria-pressed={entry.id === section.id} className={`project-breakdown__section${entry.id === section.id ? " active" : ""}`} onClick={() => setActiveCode(entry.code)}>
                    <span className="project-breakdown__section-head"><b><span className="project-breakdown__section-icon"><Icon name={SECTION_ICONS[entry.code] ?? "layers"} size={15}/></span>{index + 1}. {entry.name}</b><em>{limit === null ? "No limit" : `${entry.budget_percent}%`}</em></span>
                    {entry.part_of && <small className="project-breakdown__part-of">{`Part of ${entry.part_of}`}</small>}
                    <strong>{money(limit ?? entry.used_amount)}</strong>
                    {limit !== null && <span className="progress"><i className={over ? "low" : ""} style={{ width: `${used}%` }}/></span>}
                    <span className="project-breakdown__figure"><span>{limit === null ? "Used so far" : `${money(entry.used_amount)} used`}</span>{!!entry.extra_amount && <b>{`Includes ${money(entry.extra_amount)} extra`}</b>}</span>
                </button>;
            })}
        </div>

        {unassigned > 0 && <p className="project-breakdown__note">{money(unassigned)} of this project's expenses have no section.</p>}
        {data.other_currency_expense_count > 0 && <p className="project-breakdown__note">{data.other_currency_expense_count} expense(s) in another currency are not included in these totals.</p>}

        <SectionLimit key={section.code} projectId={projectId} section={section} contractAmount={data.contract_amount} currencyCode={data.currency_code} onSaved={reload}/>

        {/* Other Expenses has no parts: just the project's expenses in that section. */}
        {section.code === "other" ? <OtherExpenses key={section.id} projectId={projectId} sectionId={section.id} currencyCode={data.currency_code} onChange={reload}/> : <div className="project-breakdown__items">
            <div className="project-breakdown__parts" role="tablist" aria-label={`${section.name} parts`}>
                {section.items.map((entry, index) => <button key={entry.id} type="button" role="tab" aria-selected={entry.id === part?.id} className={entry.id === part?.id ? "active" : ""} onClick={() => { setActivePart(entry.id); setMaterialSearch(""); }}>
                    <Icon name={partIcon(entry)} size={15}/>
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
                        {canEdit && <button type="button" className="btn btn-light" onClick={() => openItem(part, null)}><Icon name="edit" size={15}/> Edit part</button>}
                        {canEdit && !isFixed(part) && <button type="button" className="btn btn-light" onClick={() => setDeleteTarget(part)}><Icon name="delete" size={15}/> Delete part</button>}
                        {canEdit && (hasFloors
                            ? <button type="button" className="btn btn-primary" onClick={() => floors.length
                                ? data.engineers.length ? openWorker(null) : toast.error("This project has no engineers yet. Add them in the Engineers tab first.")
                                : toast.error("This project has no floors yet. Edit the project and enter its number of floors, then add lines here.")}><Icon name="plus" size={15}/> Add {part.name}</button>
                            : isRentalPart(part)
                                ? <button type="button" className="btn btn-primary" onClick={() => openRental(null)}><Icon name="plus" size={15}/> Add rental</button>
                            : isMaterialPart(part)
                                ? <button type="button" className="btn btn-primary" onClick={openInvoice}><Icon name="plus" size={15}/> Add invoice</button>
                                : <button type="button" className="btn btn-primary" onClick={() => openItem(null, part)}><Icon name="plus" size={15}/> Add item</button>)}
                    </div>
                </div>
                {hasFloors && !data.floors && !floors.length && <p className="project-breakdown__note">This project has no number of floors yet. Edit the project and enter its floors to see them here.</p>}
                {isRentalPart(part) ? renderRentals(part) : isMaterialPart(part) ? renderMaterials(part) : hasFloors ? <>{renderFloors()}{renderWorkers()}</> : part.children.length
                    ? <div className="construction-record-detail__table-wrap"><table>
                        <thead><tr><th>Item</th><th className="project-breakdown__minor">Type</th><th>Quantity</th><th>Progress</th><th className="project-breakdown__amount">Planned cost</th><th>Who</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
                        <tbody>{renderItems(part.children)}</tbody>
                    </table></div>
                    : <p className="construction-record-detail__empty">{`Nothing inside ${part.name} yet.`}</p>}
            </>}
        </div>}

        <Modal
            open={!!itemModal}
            size={newPart || editingPart || editingFloor ? "normal" : "wide"}
            title={(editingFixed && !editingPart) || itemModal?.material ? form.name : `${itemModal?.item ? "Edit" : "Add"} ${newPart || editingPart ? "Part" : inMaterialPart ? "Material" : "Item"}`}
            subtitle={editingFloor ? `${section.name} › ${part?.name}` : itemModal?.parent ? `${section.name} › ${itemModal.parent.name}` : section.name}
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
                {(!editingFixed || editingPart) && !itemModal?.material && <label className={`field${newPart || editingPart || inMaterialPart ? " full" : ""}`}><span>Name *</span>
                    <input required disabled={editingFixed} maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder={newPart || editingPart ? "e.g. Painting" : inMaterialPart ? "e.g. Bir 16 mm" : "e.g. Columns"}/>
                </label>}
                {(newPart || editingPart) && <label className="field full"><span>Order number *</span>
                    <input type="number" required min="1" max="999" step="1" value={form.order_no} onChange={event => setForm({ ...form, order_no: event.target.value })}/>
                    <small>1 is shown first. The other parts move by themselves.</small>
                </label>}
                {!newPart && !editingPart && <>
                {!editingFloor && <><label className="field"><span>Quantity</span>
                    <input type="number" min="0.01" step="any" value={form.quantity} onChange={event => setForm({ ...form, quantity: event.target.value })} placeholder="0"/>
                </label>
                <label className="field"><span>Unit</span>
                    <input maxLength={30} value={form.unit} onChange={event => setForm({ ...form, unit: event.target.value })} placeholder="e.g. bag, ton, m²"/>
                </label>
                <label className="field"><span>Planned cost ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0.01" step="0.01" disabled={!!itemModal?.item?.children.length} value={form.planned_amount} onChange={event => setForm({ ...form, planned_amount: event.target.value })} placeholder="0.00"/>
                    {!!itemModal?.item?.children.length && <small>Calculated from the items inside.</small>}
                    {!!itemModal?.parent && !itemModal.parent.children.length && itemModal.parent.planned_amount > 0
                        && <small>{itemModal.parent.name} will now show the total of the items inside it instead of {money(itemModal.parent.planned_amount)}.</small>}
                </label></>}
                {form.type === "work" && <label className={`field${editingFloor ? " full" : ""}`}><span>Progress (%)</span>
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
                <div className="project-breakdown__invoice-head">
                <label className="field"><span>Invoice number *</span>
                    <input required maxLength={80} value={invoiceForm.invoice_no} placeholder="e.g. INV-2041" onChange={event => {
                        const existing = chargesOf(event.target.value);
                        setInvoiceForm({ ...invoiceForm, invoice_no: event.target.value, ...(existing ? { invoice_date: existing.invoice_date?.slice(0, 10) ?? invoiceForm.invoice_date, discount: amountText(existing.discount), tax: amountText(existing.tax) } : {}) });
                    }}/>
                    {chargesOf(invoiceForm.invoice_no) && <small>This invoice is already entered: these rows are added to it.</small>}
                </label>
                <div className="field"><span>Invoice date *</span>
                    <DatePicker value={invoiceForm.invoice_date} onChange={invoice_date => setInvoiceForm({ ...invoiceForm, invoice_date })} placeholder="Select invoice date" ariaLabel="Invoice date"/>
                </div>
                <label className="field"><span>Upload invoice</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => setInvoiceForm({ ...invoiceForm, file: event.target.files?.[0] ?? null })}/>
                    <small>Photo or PDF, up to 10 MB. Optional.</small>
                </label>
                </div>
                <div className="field full">
                    <div className="table-wrap project-breakdown__rows"><table>
                        <thead><tr><th>Item *</th><th>Category</th><th>Unit</th><th>Quantity *</th><th>Price *</th><th className="project-breakdown__amount">Total</th><th aria-label="Remove row"/></tr></thead>
                        <tbody>{invoiceForm.rows.map((row, index) => <tr key={index}>
                            <td className="project-breakdown__item">{materialSelect(row.material_id, material_id => setRow(index, { material_id }))}</td>
                            <td>{materialOf(row.material_id)?.category || "—"}</td>
                            <td>{materialOf(row.material_id)?.unit || "—"}</td>
                            <td><input type="number" required min="0.01" step="any" aria-label={`Quantity, row ${index + 1}`} value={row.quantity} onChange={event => setRow(index, { quantity: event.target.value })} placeholder="0"/></td>
                            <td><input type="number" required min="0.01" step="0.01" aria-label={`Price, row ${index + 1}`} value={row.unit_price} onChange={event => setRow(index, { unit_price: event.target.value })} placeholder="0.00"/></td>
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
                            <input type="number" min="0.01" max={subtotal || undefined} step="0.01" value={invoiceForm.discount} placeholder="0.00" onChange={event => setInvoiceForm({ ...invoiceForm, discount: event.target.value })}/>
                        </label>
                        <label><span>Tax ({currencySign(data.currency_code)})</span>
                            <input type="number" min="0.01" step="0.01" value={invoiceForm.tax} placeholder="0.00" onChange={event => setInvoiceForm({ ...invoiceForm, tax: event.target.value })}/>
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
                <div className="field"><span>Invoice date</span>
                    <DatePicker value={rowEdit.form.invoice_date} onChange={invoice_date => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, invoice_date } })} placeholder="Select invoice date" ariaLabel="Invoice date"/>
                    <small>For the whole invoice, not only this row.</small>
                </div>
                <label className="field full"><span>{rowEdit.row.invoice_file ? "Replace invoice" : "Upload invoice"}</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, file: event.target.files?.[0] ?? null } })}/>
                    {rowEdit.row.invoice_file && <small><a href={rowEdit.row.invoice_file} target="_blank" rel="noreferrer">Open the current invoice</a></small>}
                </label>
                <label className="field"><span>Item *</span>
                    {materialSelect(rowEdit.form.material_id, material_id => setRowEdit(current => current && { ...current, form: { ...current.form, material_id } }), rowEdit.row)}
                </label>
                <label className="field"><span>Category and unit</span>
                    <input disabled value={(entry => [entry?.category, entry?.unit].filter(Boolean).join(" · ") || "—")(materialOf(rowEdit.form.material_id) ?? rowEdit.row)}/>
                </label>
                <label className="field"><span>Quantity *</span>
                    <input type="number" required min="0.01" step="any" value={rowEdit.form.quantity} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, quantity: event.target.value } })}/>
                </label>
                <label className="field"><span>Price ({currencySign(data.currency_code)}) *</span>
                    <input type="number" required min="0.01" step="0.01" value={rowEdit.form.unit_price} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, unit_price: event.target.value } })}/>
                </label>
                <label className="field full"><span>Total</span>
                    <input readOnly value={money(rowTotal(rowEdit.form))} aria-label="Total, quantity times price"/>
                </label>
                <label className="field"><span>Invoice discount ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0.01" step="0.01" value={rowEdit.form.discount} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, discount: event.target.value } })}/>
                    <small>For the whole invoice, not only this row.</small>
                </label>
                <label className="field"><span>Invoice tax ({currencySign(data.currency_code)})</span>
                    <input type="number" min="0.01" step="0.01" value={rowEdit.form.tax} onChange={event => setRowEdit({ ...rowEdit, form: { ...rowEdit.form, tax: event.target.value } })}/>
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
                <label className="field full"><span>Engineer *</span>
                    <SearchSelect value={workerForm.engineer_id} onChange={value => setWorkerForm({ ...workerForm, engineer_id: value })} placeholder="Select engineer" choices={engineerChoices}/>
                </label>
                <label className="field full"><span>Item/Floor *</span>
                    <SearchSelect value={workerForm.parent_id} onChange={value => setWorkerForm({ ...workerForm, parent_id: value })} placeholder="Select floor"
                        choices={floors.map(floor => ({ value: String(floor.id), label: floor.name }))}/>
                </label>
                <label className="field"><span>M² *</span>
                    <input type="number" required min="0.01" step="any" value={workerForm.quantity} onChange={event => setWorkerForm({ ...workerForm, quantity: event.target.value })} placeholder="e.g. 120"/>
                </label>
                <label className="field"><span>Price per m² ({currencySign(data.currency_code)}) *</span>
                    <input type="number" required min="0.01" step="0.01" value={workerForm.unit_price} onChange={event => setWorkerForm({ ...workerForm, unit_price: event.target.value })} placeholder="e.g. 2.50"/>
                </label>
                <label className="field full"><span>Total</span>
                    <input readOnly value={money(workerTotal)} aria-label="Total, M² times price"/>
                    <small>M² × price</small>
                </label>
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <Modal
            open={!!rentalModal}
            title={rentalModal?.row ? "Edit Rental" : "Add Rental"}
            subtitle={part ? `${section.name} › ${part.name}` : section.name}
            onClose={() => setRentalModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setRentalModal(null)}>Cancel</button>
                <button type="submit" form="project-rental-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            {rentalModal && <form id="project-rental-form" className="form-grid" onSubmit={submitRental}>
                <label className="field full"><span>Item name *</span>
                    <input required maxLength={180} value={rentalModal.form.name} onChange={event => setRental({ name: event.target.value })} placeholder="e.g. Concrete mixer"/>
                </label>
                <label className="field"><span>How many days *</span>
                    <input type="number" required min="1" max="3650" step="1" value={rentalModal.form.days} onChange={event => setRental({ days: event.target.value })} placeholder="e.g. 10"/>
                </label>
                <label className="field"><span>Price per day ({currencySign(data.currency_code)}) *</span>
                    <input type="number" required min="0.01" step="0.01" value={rentalModal.form.price_per_day} onChange={event => setRental({ price_per_day: event.target.value })} placeholder="0.00"/>
                </label>
                <div className="field"><span>Start date *</span>
                    <DatePicker value={rentalModal.form.start_date} onChange={start_date => setRental({ start_date })} placeholder="Select start date" ariaLabel="Start date"/>
                </div>
                <label className="field"><span>Total</span>
                    <input readOnly value={money(rowTotal({ quantity: rentalModal.form.days, unit_price: rentalModal.form.price_per_day }))} aria-label="Total, days times price"/>
                    <small>Days × price</small>
                </label>
            </form>}
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <PayModal open={!!payTarget && canPay && payTarget.total > payTarget.paid} title="Pay" subtitle={payTarget?.name} submitLabel="Save Payment" onPay={pay} onClose={() => setPayTarget(null)}>
            <PaymentsList target={payTarget} money={money} onCancel={openCancel}/>
            <label className="field full"><span>Amount ({currencySign(data.currency_code)})<i>*</i></span>
                <input type="number" required min="0.01" max={payTarget ? cents(payTarget.total - payTarget.paid) : undefined} step="0.01" value={payAmount} onChange={event => setPayAmount(event.target.value)}/>
                <small>Pay all of it, or type less to pay a part.</small>
            </label>
        </PayModal>
        <Modal open={!!payTarget && !(canPay && payTarget.total > payTarget.paid)} title="Payments" subtitle={payTarget?.name} onClose={() => setPayTarget(null)}
            footer={<button type="button" className="btn btn-primary" onClick={() => setPayTarget(null)}>Close</button>}>
            <PaymentsList target={payTarget} money={money} onCancel={openCancel}/>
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

        <Modal
            open={divide !== null}
            title="Divide Structural"
            subtitle={`Sub-structure and Super-structure share the ${structuralPercent}% of Structural.`}
            onClose={() => setDivide(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setDivide(null)}>Cancel</button>
                <button type="submit" form="project-divide-form" className="btn btn-primary" disabled={saving || !(Number(divide) > 0) || superPercent <= 0}>{saving ? "Saving…" : "Divide"}</button>
            </>}
        >
            <form id="project-divide-form" className="form-grid" onSubmit={submitDivide}>
                <label className="field"><span>Sub-structure (%) *</span>
                    <input type="number" required min="0.01" max={cents(structuralPercent - 0.01)} step="0.01" value={divide ?? ""} onChange={event => setDivide(event.target.value)}/>
                    <small>{money(cents(data.contract_amount * Number(divide || 0) / 100))}</small>
                </label>
                <label className="field"><span>Super-structure (%)</span>
                    <input disabled value={superPercent}/>
                    <small>{money(cents(data.contract_amount * superPercent / 100))}</small>
                </label>
            </form>
            <p>Sub-structure is the foundation, Super-structure the floors above it. What is already entered in Structural goes to Super-structure.</p>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>
        <Modal
            variant="confirm"
            open={joining}
            title="Join Structural"
            subtitle="Sub-structure and Super-structure become one Structural section again."
            onClose={() => setJoining(false)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setJoining(false)}>Cancel</button>
                <button type="button" className="btn btn-primary" disabled={saving} onClick={join}>{saving ? "Saving…" : "Join"}</button>
            </>}
        >{formError && <div role="alert" className="alert alert-danger">{formError}</div>}</Modal>

        <DeleteDialog
            open={!!cancelTarget}
            title="Cancel Payment"
            message={`Cancel payment ${cancelTarget?.payment_no ?? ""} of ${money(cancelTarget?.amount ?? 0)}? The money will be owed again.`}
            words={CANCEL_PAYMENT_WORDS}
            pending={saving}
            error={formError}
            onClose={() => setCancelTarget(null)}
            onDelete={reason => void save(() => axiosInstance.delete(`/construction/payments/${cancelTarget?.id}`, { data: { reason } }), "Payment cancelled.", () => setCancelTarget(null))}
        />
        <DeleteDialog
            open={!!deleteTarget}
            title={deleteTarget?.parent_id === null ? "Delete Part" : "Delete Item"}
            message={`Are you sure you want to delete ${deleteTarget?.name ?? "this item"}?`}
            blocked={deleteTarget?.children.length ? "Delete the items inside this one first." : null}
            pending={saving}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void save(() => axiosInstance.delete(`/construction/project-items/${deleteTarget?.id}`, { data: { reason } }), "Item deleted.", () => setDeleteTarget(null))}
        />
        {/* Last, so it opens on top of the invoice. */}
        <AddMaterialModal
            open={!!newMaterial}
            name={newMaterial?.name ?? ""}
            categories={materialCategories}
            onClose={() => setNewMaterial(null)}
            onAdded={material => {
                setAddedMaterials(current => [...current, material]);
                newMaterial?.choose(String(material.id));
                setNewMaterial(null);
                toast.success("Material added.");
            }}
        />
    </div>;
}
