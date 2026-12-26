import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { currencySign, money as moneyText } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import SearchSelect from "./SearchSelect";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";

type Expense = {
    id: number;
    expense_no: string;
    description: string;
    expense_category_id: number | null;
    amount: string | number;
    currency_code: string;
    expense_date: string;
    status: string;
    created_at: string | null;
    updated_at: string | null;
    who: string;
    who_action: string | null;
};
type Category = { id: number; name: string; is_active?: boolean | number };
type ExpenseForm = { description: string; expense_category_id: string; new_category: string; amount: string; expense_date: string };

/** Picking this adds a new type (expense category) by the name typed next to it. */
const NEW_TYPE = "__new__";
const today = () => new Date().toLocaleDateString("en-CA");
const EMPTY: ExpenseForm = { description: "", expense_category_id: "", new_category: "", amount: "", expense_date: "" };
const dateTimeText = (value: string | null) => {
    const date = value ? new Date(value.replace(" ", "T")) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
        : "—";
};

/**
 * The Other Expenses section of a project: plain expenses (government fees, transport, …) instead of parts.
 * They are the project's construction expenses in this section, so they also show in Project Expenses and the Expenses tab,
 * and go through the same approval.
 */
export default function OtherExpenses({ projectId, sectionId, currencyCode, onChange }: { projectId: string; sectionId: number; currencyCode: string; onChange: () => void }) {
    const { hasPermission } = usePermission();
    const canAdd = hasPermission("create construction expenses");
    const canEdit = hasPermission("edit construction expenses");
    const canDelete = hasPermission("delete construction expenses");
    const canAddType = hasPermission("create expense categories");
    const [rows, setRows] = useState<Expense[] | null>(null);
    const [categories, setCategories] = useState<Category[]>([]);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [modal, setModal] = useState<{ expense: Expense | null } | null>(null);
    const [form, setForm] = useState<ExpenseForm>(EMPTY);
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

    const load = useCallback(async () => {
        try {
            const [expenses, types] = await Promise.all([
                axiosInstance.get("/construction/construction-expenses", { params: { project_id: projectId, project_section_id: sectionId, per_page: 100 } }),
                axiosInstance.get("/construction/expense-categories", { params: { per_page: 100 } }),
            ]);
            setRows(expenses.data?.data ?? []);
            setCategories(types.data?.data ?? []);
            setLoadError("");
        } catch (error) {
            setLoadError(apiError(error));
        }
    }, [projectId, sectionId]);

    useEffect(() => { void load(); }, [load]);

    if (loadError) return <div role="alert" className="alert alert-danger">{loadError}</div>;
    if (!rows) return <AppLoader size="table"/>;

    const money = (amount: number, currency = currencyCode) => moneyText(amount, currency);
    const typeName = (id: number | null) => categories.find(category => category.id === id)?.name ?? "—";
    const shown = rows.filter(row => `${row.expense_no} ${row.description} ${typeName(row.expense_category_id)} ${row.status}`.toLowerCase().includes(search.trim().toLowerCase()));
    const total = Math.round(rows.filter(row => row.currency_code === currencyCode && row.status !== "rejected").reduce((sum, row) => sum + Number(row.amount), 0) * 100) / 100;
    const typeChoices = [
        ...categories.filter(category => category.is_active !== false && category.is_active !== 0).map(category => ({ value: String(category.id), label: category.name })),
        ...(canAddType ? [{ value: NEW_TYPE, label: "Other (add new type)" }] : []),
    ];

    const open = (expense: Expense | null) => {
        setForm(expense ? {
            description: expense.description,
            expense_category_id: expense.expense_category_id ? String(expense.expense_category_id) : "",
            new_category: "",
            amount: String(Number(expense.amount)),
            expense_date: expense.expense_date?.slice(0, 10) ?? "",
        } : { ...EMPTY, expense_date: today() });
        setFormError("");
        setModal({ expense });
    };

    const fail = (error: unknown) => {
        const message = apiError(error);
        setFormError(message);
        toast.error(message);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!modal) return;
        if (!form.expense_category_id) return setFormError("Choose the type.");
        setSaving(true);
        setFormError("");
        try {
            let categoryId = form.expense_category_id;
            if (categoryId === NEW_TYPE) {
                const name = form.new_category.trim().replace(/\s+/g, " ");
                if (!name) throw { message: "Type a name for the new type." };
                // A type with the same name is reused, so saving again after an error does not add it twice.
                const existing = categories.find(category => category.name.trim().toLowerCase() === name.toLowerCase());
                const created = existing ?? (await axiosInstance.post("/construction/expense-categories", { name, is_active: true })).data?.data;
                categoryId = String(created.id);
                if (!existing) setCategories(current => [...current, created]);
                setForm(current => ({ ...current, expense_category_id: categoryId, new_category: "" }));
            }
            const payload = {
                description: form.description.trim(),
                expense_category_id: Number(categoryId),
                amount: Number(form.amount),
                expense_date: form.expense_date,
            };
            if (modal.expense) await axiosInstance.patch(`/construction/construction-expenses/${modal.expense.id}`, payload);
            else await axiosInstance.post("/construction/construction-expenses", { ...payload, project_id: Number(projectId), project_section_id: sectionId });
            toast.success(modal.expense ? "Expense updated." : "Expense added. It now waits for approval.");
            setModal(null);
            onChange();
            await load();
        } catch (error) {
            fail(error);
        } finally {
            setSaving(false);
        }
    };

    const remove = async (reason: string) => {
        if (!deleteTarget) return;
        setSaving(true);
        try {
            await axiosInstance.delete(`/construction/construction-expenses/${deleteTarget.id}`, { data: { reason } });
            toast.success("Expense deleted.");
            setDeleteTarget(null);
            onChange();
            await load();
        } catch (error) {
            toast.error(apiError(error));
        } finally {
            setSaving(false);
        }
    };

    return <div className="project-breakdown__items">
        <div className="project-breakdown__bar">
            <h4>Expenses<small>{rows.length ? `Total ${money(total)} · rejected expenses are not counted` : "Government fees, transport and other costs of this project."}</small></h4>
            <div className="project-breakdown__tools">
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, type or status" aria-label="Search expenses"/>
                {canAdd && <button type="button" className="btn btn-primary" onClick={() => open(null)}><Icon name="plus" size={15}/> Add expense</button>}
            </div>
        </div>

        <div className="construction-record-detail__table-wrap"><table>
            <thead><tr>
                <th>Expense</th><th>Name</th><th>Type</th><th className="project-breakdown__amount">Amount</th><th>Date</th><th>Status</th><th>Who</th><th>Date &amp; Time</th>
                {(canEdit || canDelete) && <th className="project-breakdown__actions">Actions</th>}
            </tr></thead>
            <tbody>
                {shown.map(row => <tr key={row.id}>
                    <td><span className="record-id">{row.expense_no}</span></td>
                    <td><b>{row.description}</b></td>
                    <td>{typeName(row.expense_category_id)}</td>
                    <td className="project-breakdown__amount"><b>{money(Number(row.amount), row.currency_code)}</b></td>
                    <td>{row.expense_date?.slice(0, 10)}</td>
                    <td><StatusBadge value={row.status}/></td>
                    <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                    <td>{dateTimeText(row.updated_at ?? row.created_at)}</td>
                    {(canEdit || canDelete) && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        {canEdit && <button type="button" title="Edit expense" aria-label={`Edit ${row.description}`} onClick={() => open(row)}><Icon name="edit" size={15}/></button>}
                        {canDelete && <button type="button" className="danger" title="Delete expense" aria-label={`Delete ${row.description}`} onClick={() => setDeleteTarget(row)}><Icon name="delete" size={15}/></button>}
                    </div></td>}
                </tr>)}
                {!shown.length && <tr><td colSpan={9} className="construction-record-detail__empty">{search ? "No expenses match your search." : "No expenses entered yet."}</td></tr>}
            </tbody>
        </table></div>

        <Modal
            open={!!modal}
            title={modal?.expense ? "Edit Expense" : "Add Expense"}
            subtitle="Other Expenses"
            onClose={() => setModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" form="project-other-expense-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            <form id="project-other-expense-form" className="form-grid" onSubmit={event => void submit(event)}>
                <label className="field full"><span>Expense name *</span>
                    <input required maxLength={255} value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} placeholder="e.g. Building permit fee"/>
                </label>
                <label className={`field${form.expense_category_id === NEW_TYPE ? "" : " full"}`}><span>Type *</span>
                    <SearchSelect value={form.expense_category_id} onChange={value => setForm({ ...form, expense_category_id: value })} placeholder="Select type" choices={typeChoices}/>
                </label>
                {form.expense_category_id === NEW_TYPE && <label className="field"><span>New type name *</span>
                    <input required maxLength={150} value={form.new_category} onChange={event => setForm({ ...form, new_category: event.target.value })} placeholder="e.g. Government"/>
                </label>}
                <label className="field"><span>Amount ({currencySign(currencyCode)}) *</span>
                    <input type="number" required min="0.01" step="0.01" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} placeholder="0.00"/>
                </label>
                <label className="field"><span>Date *</span>
                    <input type="date" required value={form.expense_date} onChange={event => setForm({ ...form, expense_date: event.target.value })}/>
                </label>
                {modal?.expense && modal.expense.status !== "pending" && <p className="project-breakdown__note field full">This expense is {modal.expense.status.replace(/_/g, " ")}: its amount can no longer be changed.</p>}
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <DeleteDialog
            open={!!deleteTarget}
            title="Delete Expense"
            message={`Are you sure you want to delete ${deleteTarget?.description ?? "this expense"}?`}
            pending={saving}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void remove(reason)}
        />
    </div>;
}
