import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { currencySign, money as moneyText } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import SearchSelect from "./SearchSelect";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type ItemType = "work" | "material";
type BreakdownItem = {
    id: number;
    parent_id: number | null;
    type: ItemType;
    name: string;
    material_id: number | null;
    material_name: string | null;
    quantity: number | null;
    unit: string | null;
    planned_amount: number;
    planned_total: number;
    notes: string | null;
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
    spent_amount: number;
    pending_amount: number;
    items: BreakdownItem[];
};
type Breakdown = {
    currency_code: string;
    contract_amount: number;
    sections: Section[];
    unassigned_expenses: { spent_amount: number; pending_amount: number };
    other_currency_expense_count: number;
};
type Material = { id: number; code?: string; name: string; unit?: string | null };
type ItemForm = { type: ItemType; name: string; material_id: string; quantity: string; unit: string; planned_amount: string; notes: string };
type ItemModal = { item: BreakdownItem | null; parent: BreakdownItem | null };

const EMPTY_ITEM: ItemForm = { type: "work", name: "", material_id: "", quantity: "", unit: "", planned_amount: "", notes: "" };

const messageOf = (error: unknown): string => {
    const data = error as { message?: string; errors?: Record<string, string[]> } | null;
    return Object.values(data?.errors ?? {})[0]?.[0] ?? data?.message ?? "Request could not be completed.";
};
const numberOrNull = (value: string): number | null => value === "" ? null : Number(value);

export default function ProjectBreakdown({ projectId }: { projectId: string }) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit projects");
    const canViewMaterials = hasPermission("view materials");
    const [data, setData] = useState<Breakdown | null>(null);
    const [materials, setMaterials] = useState<Material[]>([]);
    const [activeCode, setActiveCode] = useState("structural");
    const [loadError, setLoadError] = useState("");
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [itemModal, setItemModal] = useState<ItemModal | null>(null);
    const [form, setForm] = useState<ItemForm>(EMPTY_ITEM);
    const [split, setSplit] = useState<Record<number, string> | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<BreakdownItem | null>(null);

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
    useEffect(() => {
        if (!canEdit || !canViewMaterials) return;
        axiosInstance.get("/construction/materials", { params: { per_page: 100 } })
            .then(response => setMaterials(response.data?.data ?? []))
            .catch((error: unknown) => toast.error(messageOf(error)));
    }, [canEdit, canViewMaterials]);

    if (loadError) return <div role="alert" className="alert alert-danger">{loadError}</div>;
    if (!data) return <div className="construction-record-detail__state">Loading breakdown…</div>;

    const money = (amount: number) => moneyText(amount, data.currency_code);
    const section = data.sections.find(entry => entry.code === activeCode) ?? data.sections[0];
    const splitTotal = split ? Math.round(Object.values(split).reduce((sum, value) => sum + Number(value || 0), 0) * 100) / 100 : 0;
    const unassigned = data.unassigned_expenses.spent_amount + data.unassigned_expenses.pending_amount;

    const save = async (request: () => Promise<unknown>, success: string, close: () => void) => {
        setSaving(true);
        setFormError("");
        try {
            await request();
            toast.success(success);
            close();
            await load();
        } catch (error) {
            setFormError(messageOf(error));
            toast.error(messageOf(error));
        } finally {
            setSaving(false);
        }
    };

    const openItem = (item: BreakdownItem | null, parent: BreakdownItem | null) => {
        setForm(item ? {
            type: item.type,
            name: item.name,
            material_id: item.material_id == null ? "" : String(item.material_id),
            quantity: item.quantity == null ? "" : String(item.quantity),
            unit: item.unit ?? "",
            planned_amount: String(item.planned_amount),
            notes: item.notes ?? "",
        } : EMPTY_ITEM);
        setFormError("");
        setItemModal({ item, parent });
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
            notes: form.notes.trim() || null,
        };
        const { item, parent } = itemModal;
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
            <td>{item.type === "material" ? "Material" : "Work"}</td>
            <td>{item.quantity == null ? "—" : `${item.quantity.toLocaleString()} ${item.unit ?? ""}`}</td>
            <td className="project-breakdown__amount">{money(item.planned_total)}</td>
            <td><WhoCell who={item.who} who_action={item.who_action}/></td>
            {canEdit && <td>
                <div className="row-actions construction-row-actions">
                    <button type="button" title="Add item inside" aria-label={`Add item inside ${item.name}`} onClick={() => openItem(null, item)}><Icon name="plus" size={15}/></button>
                    <button type="button" title="Edit item" aria-label={`Edit ${item.name}`} onClick={() => openItem(item, null)}><Icon name="edit" size={15}/></button>
                    <button type="button" className="danger" title="Delete item" aria-label={`Delete ${item.name}`} onClick={() => setDeleteTarget(item)}><Icon name="delete" size={15}/></button>
                </div>
            </td>}
        </tr>,
        ...renderItems(item.children, depth + 1),
    ]);

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p>Contract amount <b>{money(data.contract_amount)}</b></p>
            {canEdit && <button type="button" className="btn btn-light" onClick={() => {
                setFormError("");
                setSplit(Object.fromEntries(data.sections.map(entry => [entry.id, String(entry.budget_percent)])));
            }}><Icon name="edit" size={15}/> Edit budget split</button>}
        </div>

        <div className="project-breakdown__sections">
            {data.sections.map(entry => {
                const over = entry.spent_amount > entry.allocated_amount;
                const used = entry.allocated_amount > 0 ? Math.min(100, entry.spent_amount / entry.allocated_amount * 100) : over ? 100 : 0;
                return <button key={entry.id} type="button" aria-pressed={entry.id === section.id} className={`project-breakdown__section${entry.id === section.id ? " active" : ""}`} onClick={() => setActiveCode(entry.code)}>
                    <span className="project-breakdown__section-head"><b>{entry.name}</b><em>{entry.budget_percent}%</em></span>
                    <strong>{money(entry.allocated_amount)}</strong>
                    <span className="progress"><i className={over ? "low" : ""} style={{ width: `${used}%` }}/></span>
                    <span className="project-breakdown__figure"><span>Spent</span><b className={over ? "text-danger" : ""}>{money(entry.spent_amount)}</b></span>
                    <span className="project-breakdown__figure"><span>Awaiting approval</span><b>{money(entry.pending_amount)}</b></span>
                    <span className="project-breakdown__figure"><span>Planned</span><b className={entry.planned_amount > entry.allocated_amount ? "text-danger" : ""}>{money(entry.planned_amount)}</b></span>
                </button>;
            })}
        </div>

        {unassigned > 0 && <p className="project-breakdown__note">{money(unassigned)} of this project's expenses have no section yet. Edit them in Project Expenses to choose one.</p>}
        {data.other_currency_expense_count > 0 && <p className="project-breakdown__note">{data.other_currency_expense_count} expense(s) in another currency are not included in these totals.</p>}

        <div className="project-breakdown__items">
            <div className="project-breakdown__bar">
                <h4>{section.name} items</h4>
                {canEdit && <button type="button" className="btn btn-primary" onClick={() => openItem(null, null)}><Icon name="plus" size={15}/> Add item</button>}
            </div>
            {section.items.length
                ? <div className="construction-record-detail__table-wrap"><table>
                    <thead><tr><th>Item</th><th>Type</th><th>Quantity</th><th className="project-breakdown__amount">Planned cost</th><th>Who</th>{canEdit && <th>Actions</th>}</tr></thead>
                    <tbody>{renderItems(section.items)}</tbody>
                </table></div>
                : <p className="construction-record-detail__empty">No {section.name.toLowerCase()} items yet.</p>}
        </div>

        <Modal
            open={!!itemModal}
            size="wide"
            title={itemModal?.item ? "Edit Item" : "Add Item"}
            subtitle={itemModal?.parent ? `${section.name} › ${itemModal.parent.name}` : section.name}
            onClose={() => setItemModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setItemModal(null)}>Cancel</button>
                <button type="submit" form="project-item-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Item"}</button>
            </>}
        >
            <form id="project-item-form" className="form-grid" onSubmit={submitItem}>
                <label className="field"><span>Type</span>
                    <select value={form.type} onChange={event => setForm({ ...form, type: event.target.value as ItemType, material_id: "" })}>
                        <option value="work">Work</option>
                        <option value="material">Material</option>
                    </select>
                </label>
                {form.type === "material" && canViewMaterials && <label className="field"><span>From materials list (optional)</span>
                    <SearchSelect value={form.material_id} onChange={pickMaterial} placeholder="Select material"
                        choices={[{ value: "", label: "Not in the list" }, ...materials.map(entry => ({ value: String(entry.id), label: entry.name, hint: entry.code }))]}/>
                </label>}
                <label className="field"><span>Name *</span>
                    <input required maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="e.g. 1st Floor"/>
                </label>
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
                <label className="field full"><span>Notes</span>
                    <textarea rows={2} maxLength={2000} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })}/>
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
            title="Delete Item"
            message={`Are you sure you want to delete ${deleteTarget?.name ?? "this item"}?`}
            blocked={deleteTarget?.children.length ? "Delete the items inside this one first." : null}
            pending={saving}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void save(() => axiosInstance.delete(`/construction/project-items/${deleteTarget?.id}`, { data: { reason } }), "Item deleted.", () => setDeleteTarget(null))}
        />
    </div>;
}
