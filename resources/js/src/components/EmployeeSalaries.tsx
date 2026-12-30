import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { money } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import axiosInstance from "../utils/axios";
import Icon from "./Icon";
import Modal from "./Modal";
import PayModal, { type PaymentFields } from "./PayModal";
import { Table, type Payment, type RecordAbout, type Salary } from "./RecordAbout";
import SearchSelect from "./SearchSelect";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"].map((label, index) => ({ value: String(index + 1), label }));
const usd = (value: number | string | null | undefined) => money(Number(value ?? 0), "USD");
const periodOf = (charge: Salary) => charge.period ?? `${dateText(charge.start_date)} – ${dateText(charge.end_date)}`;
const messageOf = (error: unknown) => (error as { message?: string })?.message || "Request could not be completed.";

type Props = {
    list: "salaries" | "payments";
    employee: { id: string; name: string; status: string; salary_type?: string | null; salary_amount?: number | string | null };
    about: RecordAbout;
    /** Reads the figures and lists again after a charge or a payment. */
    onChange: () => void;
};

/** The payroll of one employee: the salary charged for each month, and what was paid of it. */
export default function EmployeeSalaries({ list, employee, about, onChange }: Props) {
    const { hasPermission } = usePermission();
    const canCharge = hasPermission("create payroll") && employee.status === "active";
    const canPay = hasPermission("pay payroll");
    const charges = about.salaries ?? [];
    // Weeks of attendance are paid on their own page.
    const unpaid = charges.filter(charge => charge.record_id && charge.balance > 0);

    // Only a monthly salary is the amount of a month.
    const saved = employee.salary_type === "monthly" && Number(employee.salary_amount) > 0 ? String(Number(employee.salary_amount)) : "";
    const [charging, setCharging] = useState(false);
    const [form, setForm] = useState({ month: "", year: "", basic: "", allowances: "", deductions: "" });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const net = Math.max(0, Number(form.basic || 0) + Number(form.allowances || 0) - Number(form.deductions || 0));
    const same = charges.find(charge => charge.record_id && charge.start_date.slice(0, 7) === `${form.year}-${form.month.padStart(2, "0")}`);
    const locked = !!same && same.paid > 0;
    const thisYear = new Date().getFullYear();
    const years = [thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map(year => ({ value: String(year), label: String(year) }));

    const openCharge = () => {
        setForm({ month: String(new Date().getMonth() + 1), year: String(thisYear), basic: saved, allowances: "", deductions: "" });
        setError("");
        setCharging(true);
    };
    const charge = async (event: FormEvent) => {
        event.preventDefault();
        if (saving || locked) return;
        setSaving(true);
        setError("");
        try {
            const response = await axiosInstance.post("/construction/payroll-charges", {
                mode: "single", employee_id: Number(employee.id), month: Number(form.month), year: Number(form.year),
                basic_amount: Number(form.basic), allowances: Number(form.allowances || 0), deductions: Number(form.deductions || 0),
            });
            // A salary with a payment stays as it is.
            if (!response.data?.data?.recorded) throw new Error("This month already has a payment, so its salary cannot be changed.");
            toast.success("Salary charged.");
            setCharging(false);
            onChange();
        } catch (failure) {
            setError(messageOf(failure));
        } finally {
            setSaving(false);
        }
    };

    const [paying, setPaying] = useState(false);
    const [target, setTarget] = useState("");
    const [amount, setAmount] = useState("");
    const chosen = unpaid.find(row => row.key === target);
    const pickCharge = (key: string) => {
        setTarget(key);
        setAmount(unpaid.find(row => row.key === key)?.balance.toFixed(2) ?? "");
    };
    const openPay = (key: string) => {
        pickCharge(key);
        setPaying(true);
    };
    const pay = async (payment: PaymentFields) => {
        if (!chosen) throw new Error("Choose the salary to pay.");
        await axiosInstance.post(`/construction/payroll-records/${chosen.record_id}/payments`, { ...payment, amount: Number(amount) });
        toast.success("Salary paid.");
        setPaying(false);
        onChange();
    };

    return <>
        <div className="record-toolbar">
            {list === "salaries"
                ? canCharge && <button type="button" className="btn btn-primary" onClick={openCharge}><Icon name="plus" size={15}/> Charge Salary</button>
                : canPay && <button type="button" className="btn btn-primary" disabled={!unpaid.length} title={unpaid.length ? undefined : "No unpaid salary"} onClick={() => openPay(unpaid[unpaid.length - 1].key)}><Icon name="plus" size={15}/> Add Payment</button>}
        </div>
        {list === "salaries" ? <Table heads={[["Month"], ["Basic", true], ["Allowances", true], ["Deductions", true], ["Net Salary", true], ["Paid", true], ["Balance", true], ["Status"], ["Charge Date"], ...(canPay ? [["Actions"]] as [string][] : [])]} empty="No salary is charged to this employee yet.">
            {charges.map(row => <tr key={row.key}>
                <td><b>{periodOf(row)}</b>{!row.record_id && <small className="record-sub">{`${row.days} days worked`}</small>}</td>
                <td className="record-num">{usd(row.basic_amount ?? row.earned)}</td><td className="record-num">{usd(row.allowances)}</td><td className="record-num">{usd(row.deductions)}</td>
                <td className="record-num"><b>{usd(row.earned)}</b></td><td className="record-num">{usd(row.paid)}</td><td className="record-num">{usd(row.balance)}</td>
                <td><StatusBadge value={row.status.replace(/_/g, " ")}/></td><td>{dateText(row.charged_at) || "—"}</td>
                {canPay && <td>{row.balance <= 0 ? "—" : row.record_id
                    ? <button type="button" className="btn btn-light" onClick={() => openPay(row.key)}><Icon name="wallet" size={14}/> Pay</button>
                    : <Link to="/construction/weekly-salaries">Weekly salaries</Link>}</td>}
            </tr>)}
        </Table> : <Table heads={[["Payment"], ["Month"], ["Payment method"], ["Reference"], ["Paid On"], ["Who"], ["Amount", true]]} empty="No salary is paid to this employee yet.">
            {about.payments.map((row: Payment) => <tr key={row.id}><td>{row.payment_no ?? "—"}</td><td>{row.period_name ?? "Week"}</td><td>{row.payment_method ?? "—"}</td><td>{row.reference || "—"}</td><td>{dateText(row.payment_date)}</td><td><WhoCell who={row.who ?? undefined} who_action={row.who_action ?? undefined}/></td><td className="record-num"><b>{usd(row.amount)}</b></td></tr>)}
        </Table>}

        <Modal open={charging} title="Charge Salary" subtitle={employee.name} onClose={() => { if (!saving) setCharging(false); }} footer={<>
            <button type="button" className="btn btn-cancel" onClick={() => setCharging(false)} disabled={saving}>Cancel</button>
            <button type="submit" form="employee-charge-form" className="btn btn-primary" disabled={saving || locked}>{saving ? "Saving…" : "Save Charge"}</button>
        </>}>
            <form id="employee-charge-form" className="clean-form form-grid" onSubmit={charge}>
                <label className="field"><span>Month<i>*</i></span><SearchSelect value={form.month} choices={MONTHS} onChange={month => setForm({ ...form, month })} placeholder="Select month"/></label>
                <label className="field"><span>Year<i>*</i></span><SearchSelect value={form.year} choices={years} onChange={year => setForm({ ...form, year })} placeholder="Select year"/></label>
                <label className="field"><span>Basic Salary<i>*</i></span><input type="number" required min="0.01" step="0.01" value={form.basic} readOnly={!!saved} title={saved ? "The employee's saved salary" : undefined} placeholder="Salary of the month" onChange={event => setForm({ ...form, basic: event.target.value })}/></label>
                <label className="field"><span>Allowances</span><input type="number" min="0.01" step="0.01" value={form.allowances} placeholder="0.00" onChange={event => setForm({ ...form, allowances: event.target.value })}/></label>
                <label className="field"><span>Deductions</span><input type="number" min="0.01" step="0.01" value={form.deductions} placeholder="0.00" onChange={event => setForm({ ...form, deductions: event.target.value })}/></label>
                <label className="field"><span>Net Salary</span><input readOnly value={usd(net)}/></label>
                {same && <p className="field full">{locked ? "This month already has a payment, so its salary cannot be changed." : "This month is already charged. Saving changes that charge."}</p>}
                {error && <div role="alert" className="alert alert-danger">{error}</div>}
            </form>
        </Modal>

        <PayModal open={paying} title="Pay Salary" subtitle={employee.name} submitLabel="Pay Salary" onPay={pay} onClose={() => setPaying(false)}>
            <label className="field"><span>Month<i>*</i></span><SearchSelect value={target} choices={unpaid.map(row => ({ value: row.key, label: `${periodOf(row)} (${usd(row.balance)})` }))} onChange={pickCharge} placeholder="Select month"/></label>
            <label className="field"><span>Amount<i>*</i></span><input type="number" required min="0.01" step="0.01" max={chosen?.balance} value={amount} onChange={event => setAmount(event.target.value)}/></label>
        </PayModal>
    </>;
}
