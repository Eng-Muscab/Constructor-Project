import DatePicker, { isoDateTime } from "./DatePicker";
import { dateText } from "../lib/dates";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePaymentMethods } from "../hooks/usePaymentMethods";
import { usePermission } from "../hooks/usePermission";
import { currencySign, dateTimeText, money as moneyText } from "../lib/constructionFigures";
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
    paid_to: string | null;
    notes: string | null;
    amount: string | number;
    currency_code: string;
    expense_date: string;
    status: string;
    created_at: string | null;
    updated_at: string | null;
    who: string;
    who_action: string | null;
};
type ExpenseForm = { description: string; paid_to: string; notes: string; amount: string; expense_date: string; payment_method_id: string };

const EMPTY: ExpenseForm = { description: "", paid_to: "", notes: "", amount: "", expense_date: "", payment_method_id: "" };

/**
 * The Other Expenses section of a project: plain expenses (government fees, transport, …) instead of parts.
 * They are the project's construction expenses in this section, so they also show in Expense Charges and the Expenses tab,
 * and are paid as soon as they are added: the payment shows in Transactions.
 */
export default function OtherExpenses({ projectId, sectionId, currencyCode, onChange }: { projectId: string; sectionId: number; currencyCode: string; onChange: () => void }) {
    const { hasPermission } = usePermission();
    const canAdd = hasPermission("create construction expenses");
    const canEdit = hasPermission("edit construction expenses");
    // Deleting one also cancels its payment.
    const canDelete = hasPermission("delete construction expenses") && hasPermission("manage cancelled payments");
    const [rows, setRows] = useState<Expense[] | null>(null);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [modal, setModal] = useState<{ expense: Expense | null } | null>(null);
    const [form, setForm] = useState<ExpenseForm>(EMPTY);
    const [formError, setFormError] = useState("");
    const methods = usePaymentMethods(canAdd);
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

    const load = useCallback(async () => {
        try {
            const expenses = await axiosInstance.get("/construction/construction-expenses", { params: { project_id: projectId, project_section_id: sectionId, per_page: 100 } });
            setRows(expenses.data?.data ?? []);
            setLoadError("");
        } catch (error) {
            setLoadError(apiError(error));
        }
    }, [projectId, sectionId]);

    useEffect(() => { void load(); }, [load]);

    if (loadError) return <div role="alert" className="alert alert-danger">{loadError}</div>;
    if (!rows) return <AppLoader size="table"/>;

    const money = (amount: number, currency = currencyCode) => moneyText(amount, currency);
    const shown = rows.filter(row => `${row.expense_no} ${row.description} ${row.paid_to ?? ""} ${row.notes ?? ""} ${row.status}`.toLowerCase().includes(search.trim().toLowerCase()));
    const total = Math.round(rows.filter(row => row.currency_code === currencyCode).reduce((sum, row) => sum + Number(row.amount), 0) * 100) / 100;

    const open = (expense: Expense | null) => {
        setForm(expense ? {
            description: expense.description,
            paid_to: expense.paid_to ?? "",
            notes: expense.notes ?? "",
            amount: String(Number(expense.amount)),
            expense_date: expense.expense_date ?? "",
            payment_method_id: "",
        } : { ...EMPTY, expense_date: isoDateTime(), payment_method_id: methods.length === 1 ? methods[0].value : "" });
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
        if (!modal.expense && !form.payment_method_id) {
            setFormError("Select a payment method.");
            return;
        }
        setSaving(true);
        setFormError("");
        try {
            const payload = {
                description: form.description.trim(),
                paid_to: form.paid_to.trim(),
                notes: form.notes.trim() || null,
                amount: Number(form.amount),
                expense_date: form.expense_date,
            };
            if (modal.expense) await axiosInstance.patch(`/construction/construction-expenses/${modal.expense.id}`, payload);
            else await axiosInstance.post("/construction/construction-expenses", { ...payload, project_id: Number(projectId), project_section_id: sectionId, payment_method_id: Number(form.payment_method_id) });
            toast.success(modal.expense ? "Expense updated." : "Expense saved as paid.");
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
            <h4>Expenses<small>{rows.length ? `Total ${money(total)}` : "Government fees, transport and other costs of this project."}</small></h4>
            <div className="project-breakdown__tools">
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search name, person or status" aria-label="Search expenses"/>
                {canAdd && <button type="button" className="btn btn-primary" onClick={() => open(null)}><Icon name="plus" size={15}/> Add expense</button>}
            </div>
        </div>

        <div className="construction-record-detail__table-wrap"><table>
            <thead><tr>
                <th>Expense</th><th>Name</th><th>Money given to</th><th className="project-breakdown__amount">Amount</th><th>Date</th><th>Status</th><th>Who</th><th>Register date</th>
                {(canEdit || canDelete) && <th className="project-breakdown__actions">Actions</th>}
            </tr></thead>
            <tbody>
                {shown.map(row => <tr key={row.id}>
                    <td><span className="record-id">{row.expense_no}</span></td>
                    <td><b>{row.description}</b>{row.notes && <small className="other-expense__notes">{row.notes}</small>}</td>
                    <td>{row.paid_to || "—"}</td>
                    <td className="project-breakdown__amount"><b>{money(Number(row.amount), row.currency_code)}</b></td>
                    <td>{dateText(row.expense_date)}</td>
                    <td><StatusBadge value={row.status}/></td>
                    <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                    <td>{dateTimeText(row.created_at)}</td>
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
                <label className="field full"><span>Money given to *</span>
                    <input required maxLength={180} value={form.paid_to} onChange={event => setForm({ ...form, paid_to: event.target.value })} placeholder="e.g. Ahmed Ali or Hodan District office"/>
                </label>
                <label className="field"><span>Amount ({currencySign(currencyCode)}) *</span>
                    <input type="number" required min="0.01" step="0.01" disabled={!!modal?.expense && modal.expense.status !== "unpaid"} value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} placeholder="0.00"/>
                </label>
                <label className="field"><span>Date & Time *</span>
                    <DatePicker withTime value={form.expense_date} onChange={expense_date => setForm({ ...form, expense_date })} ariaLabel="Date & Time"/>
                </label>
                {!modal?.expense && <div className="field full"><span>Payment method *</span>
                    <SearchSelect value={form.payment_method_id} choices={methods} onChange={payment_method_id => setForm({ ...form, payment_method_id })} placeholder="Select payment method"/>
                    <small>The expense is saved as paid, and the payment shows in Transactions.</small>
                </div>}
                <label className="field full"><span>Description</span>
                    <textarea rows={3} maxLength={2000} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })} placeholder="What the money was for"/>
                </label>
                <label className="field full"><span>Register date</span>
                    <input disabled value={dateTimeText(modal?.expense ? modal.expense.created_at : new Date().toISOString())}/>
                </label>
                {modal?.expense && modal.expense.status !== "unpaid" && <p className="project-breakdown__note field full">This expense is {modal.expense.status.replace(/_/g, " ")}: its amount can no longer be changed. If it is wrong, delete the expense and add it again.</p>}
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <DeleteDialog
            open={!!deleteTarget}
            title="Delete Expense"
            message={`Are you sure you want to delete ${deleteTarget?.description ?? "this expense"}?${deleteTarget && deleteTarget.status !== "unpaid" ? " Its payment will be cancelled." : ""}`}
            pending={saving}
            onClose={() => setDeleteTarget(null)}
            onDelete={reason => void remove(reason)}
        />
    </div>;
}
