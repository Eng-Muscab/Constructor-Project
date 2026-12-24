import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { currencySign, money as moneyText } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import { ProgressBar, progressLabel } from "./ProgressBar";
import SearchSelect from "./SearchSelect";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type ItemType = "work" | "material";
type BreakdownItem = {
    id: number;
    parent_id: number | null;
    /** Set on the parts and floors the system adds itself; those keep their name and cannot be deleted. */
    code: string | null;
    floor_no: number | null;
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

const messageOf = (error: unknown): string => {
    const data = error as { message?: string; errors?: Record<string, string[]> } | null;
    return Object.values(data?.errors ?? {})[0]?.[0] ?? data?.message ?? "Request could not be completed.";
};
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

    /** Every material of the company, with what this project plans to use of it; then the ones typed by hand. */
    const materialRows = (list: BreakdownItem) => {
        const search = materialSearch.trim().toLowerCase();
        return [
            ...materials.map(material => ({ key: `m${material.id}`, material, item: list.children.find(entry => entry.material_id === material.id) })),
            ...list.children.filter(entry => !materials.some(material => material.id === entry.material_id)).map(item => ({ key: `i${item.id}`, material: undefined, item })),
        ].filter(({ material, item }) => `${material?.name ?? ""} ${material?.category ?? ""} ${material?.code ?? ""} ${item?.name ?? ""} ${item?.notes ?? ""}`.toLowerCase().includes(search));
    };

    const renderMaterials = (list: BreakdownItem) => {
        const rows = materialRows(list);
        return <div className="construction-record-detail__table-wrap"><table>
            <thead><tr><th>Material</th><th className="project-breakdown__minor">Category</th><th>Quantity</th><th className="project-breakdown__amount">Planned cost</th><th>Who</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
            <tbody>
                {rows.map(({ key, material, item }) => <tr key={key} className={item ? "" : "is-unplanned"}>
                    <td><div className="project-breakdown__item"><Icon name="store" size={15}/><span><b>{material?.name ?? item?.name}</b>{item?.notes && <small>{item.notes}</small>}</span></div></td>
                    <td className="project-breakdown__minor">{material?.category || "—"}</td>
                    <td>{item?.quantity == null ? "—" : `${item.quantity.toLocaleString()} ${item.unit ?? ""}`}</td>
                    <td className="project-breakdown__amount">{item ? money(item.planned_total) : "—"}</td>
                    <td>{item ? <WhoCell who={item.who} who_action={item.who_action}/> : "—"}</td>
                    {canEdit && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        {item
                            ? <>
                                <button type="button" title="Edit" aria-label={`Edit ${item.name}`} onClick={() => openItem(item, null)}><Icon name="edit" size={15}/></button>
                                <button type="button" className="danger" title="Delete" aria-label={`Delete ${item.name}`} onClick={() => setDeleteTarget(item)}><Icon name="delete" size={15}/></button>
                            </>
                            : <button type="button" title="Add quantity and cost" aria-label={`Add ${material?.name}`} onClick={() => openItem(null, list, material)}><Icon name="plus" size={15}/></button>}
                    </div></td>}
                </tr>)}
                {!rows.length && <tr><td colSpan={6}>No materials found.</td></tr>}
            </tbody>
        </table></div>;
    };

    const hasFloors = !!part?.code && !isMaterialPart(part);
    const editingFixed = isFixed(itemModal?.item);
    const inMaterialPart = isMaterialPart(itemModal?.parent) || (!!itemModal?.item && section.items.some(entry => isMaterialPart(entry) && entry.children.some(child => child.id === itemModal.item?.id)));
    const newPart = !!itemModal && !itemModal.item && !itemModal.parent;
    const editingPart = !!itemModal?.item && itemModal.item.parent_id === null;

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
                    <span className="project-breakdown__section-head"><b>{index + 1}. {entry.name}</b><em>{entry.budget_percent}%</em></span>
                    <strong>{money(entry.allocated_amount)}</strong>
                    <span className="progress"><i className={over ? "low" : ""} style={{ width: `${used}%` }}/></span>
                    <span className="project-breakdown__figure"><span>Work done</span><b>{entry.progress === null ? "—" : `${entry.progress}%`}</b></span>
                    <span className="project-breakdown__figure"><span>Spent</span><b className={over ? "text-danger" : ""}>{money(entry.spent_amount)}</b></span>
                    <span className="project-breakdown__figure"><span>Awaiting approval</span><b>{money(entry.pending_amount)}</b></span>
                    <span className="project-breakdown__figure"><span>Planned</span><b className={entry.planned_amount > entry.allocated_amount ? "text-danger" : ""}>{money(entry.planned_amount)}</b></span>
                </button>;
            })}
        </div>

        {unassigned > 0 && <p className="project-breakdown__note">{money(unassigned)} of this project's expenses have no section yet. Edit them in Project Expenses to choose one.</p>}
        {data.other_currency_expense_count > 0 && <p className="project-breakdown__note">{data.other_currency_expense_count} expense(s) in another currency are not included in these totals.</p>}

        <div className="project-breakdown__items">
            <div className="project-breakdown__parts" role="tablist" aria-label={`${section.name} parts`}>
                {section.items.map((entry, index) => <button key={entry.id} type="button" role="tab" aria-selected={entry.id === part?.id} className={entry.id === part?.id ? "active" : ""} onClick={() => { setActivePart(entry.id); setMaterialSearch(""); }}>
                    <Icon name={entry.type === "material" ? "store" : "building"} size={15}/>
                    <span>{index + 1}. {entry.name}</span>
                    <b>{entry.progress === null ? money(entry.planned_total) : `${entry.progress}%`}</b>
                </button>)}
                {canEdit && <button type="button" className="project-breakdown__add-part" onClick={() => openItem(null, null)}><Icon name="plus" size={15}/> Add part</button>}
            </div>

            {!part ? <p className="construction-record-detail__empty">No {section.name.toLowerCase()} parts yet.</p> : <>
                <div className="project-breakdown__bar">
                    <h4>{part.name}{part.notes && <small>{part.notes}</small>}</h4>
                    <div className="project-breakdown__tools">
                        {isMaterialPart(part) && <input type="search" value={materialSearch} onChange={event => setMaterialSearch(event.target.value)} placeholder="Search material" aria-label="Search material"/>}
                        {canEdit && !isFixed(part) && <>
                            <button type="button" className="btn btn-light" onClick={() => openItem(part, null)}><Icon name="edit" size={15}/> Edit part</button>
                            <button type="button" className="btn btn-light" onClick={() => setDeleteTarget(part)}><Icon name="delete" size={15}/> Delete part</button>
                        </>}
                        {canEdit && <button type="button" className="btn btn-primary" onClick={() => openItem(null, part)}><Icon name="plus" size={15}/> {isMaterialPart(part) ? "Add other material" : "Add item"}</button>}
                    </div>
                </div>
                {hasFloors && !data.floors && <p className="project-breakdown__note">This project has no number of floors yet. Edit the project and enter its floors to see them here.</p>}
                {isMaterialPart(part) ? renderMaterials(part) : part.children.length
                    ? <div className="construction-record-detail__table-wrap"><table>
                        <thead><tr><th>Item</th><th className="project-breakdown__minor">Type</th><th>Quantity</th><th>Progress</th><th className="project-breakdown__amount">Planned cost</th><th>Who</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
                        <tbody>{renderItems(part.children)}</tbody>
                    </table></div>
                    : <p className="construction-record-detail__empty">Nothing inside {part.name} yet.</p>}
            </>}
        </div>

        <Modal
            open={!!itemModal}
            size="wide"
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
