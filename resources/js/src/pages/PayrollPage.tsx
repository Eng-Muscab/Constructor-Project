import React, { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import DataTable, { Column } from "../components/DataTable";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
import PageHead from "../components/PageHead";
import SearchSelect, { type Choice } from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { usePermission } from "../hooks/usePermission";
import { dateText } from "../lib/dates";
import axiosInstance from "../utils/axios";
import { methodTypeLabel } from "../utils/paymentMethods";
import { salaryTypeLabel } from "../utils/salaries";
import "./construction-resource-people.css";

/** A salary charge: what an employee is owed for a month. Draft and approved charges are still unpaid. */
type Charge = {
    id: string;
    payroll_period_id: number;
    period_name: string;
    /** First day of the month charged. */
    period_start?: string | null;
    phone?: string | null;
    paid_amount?: number | string;
    employee_id: number;
    employee_no: string;
    employee_name: string;
    basic_amount: number | string;
    allowances: number | string;
    deductions: number | string;
    net_amount: number | string;
    status: string;
    charged_at?: string | null;
    created_at?: string | null;
    who?: string;
    who_action?: string | null;
};

type Payment = {
    id: string;
    record_id?: number;
    payment_no: string | null;
    employee_no: string;
    employee_name: string;
    period_name: string;
    amount: number | string;
    paid_at: string;
    payment_method: string | null;
    reference: string | null;
    created_at: string | null;
    who: string;
    who_action: string | null;
};

type EmployeeOption = { id: number; employee_no: string; first_name: string; last_name: string; status: string; salary_type?: string | null; salary_amount?: number | string | null };
/** One row of the "All employees" table; salary is the employee's saved salary, if any. */
type BulkItem = { employee_id: number; label: string; salary_type: string; salary: string; basic_amount: string; allowances: string; deductions: string };
const savedSalary = (employee?: EmployeeOption) => (employee && Number(employee.salary_amount) > 0 ? String(Number(employee.salary_amount)) : "");
const CHARGE_MODES: Choice[] = [{ value: "single", label: "Single Employee" }, { value: "all", label: "All Employees" }];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_CHOICES: Choice[] = MONTHS.map((name, index) => ({ value: String(index + 1), label: name }));
const yearChoices = (): Choice[] => {
    const year = new Date().getFullYear();
    return [year - 2, year - 1, year, year + 1].map(value => ({ value: String(value), label: String(value) }));
};
/** Now, as the value of a datetime-local input. */
const nowLocal = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const dateTimeText = (value?: string | null) => {
    const date = value ? new Date(value.replace(" ", "T")) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
        : "—";
};
const isPaid = (charge: Charge) => charge.status === "paid";
/** What is still owed; a charge can be paid in parts. */
const balanceOf = (charge: Charge) => (isPaid(charge) ? 0 : Math.max(0, Math.round((Number(charge.net_amount || 0) - Number(charge.paid_amount || 0)) * 100) / 100));
const paymentState = (charge: Charge) => (isPaid(charge) ? "paid" : Number(charge.paid_amount || 0) > 0 ? "partially paid" : "unpaid");
/** "Dec, 2026" */
const monthText = (charge: Charge) => {
    const date = charge.period_start ? new Date(`${String(charge.period_start).slice(0, 10)}T00:00:00`) : null;
    return date && !Number.isNaN(date.getTime()) ? `${date.toLocaleString("en", { month: "short" })}, ${date.getFullYear()}` : charge.period_name;
};
const todayIso = () => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const extractList = (payload: any): any[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};
const errorMsg = (err: unknown): string =>
    err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string" ? (err as { message: string }).message : "Request could not be completed.";
const money = (value: number | string) => {
    const num = Number(value);
    return Number.isFinite(num) ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00";
};

const CHARGE_FILTERS = {
    selects: [
        { key: "month", all: "All months", value: (row: Charge) => row.payroll_period_id, label: (row: Charge) => monthText(row) },
        { key: "employee", all: "All employees", value: (row: Charge) => row.employee_id, label: (row: Charge) => row.employee_name },
        { key: "status", all: "All statuses", value: (row: Charge) => paymentState(row) },
    ],
    dateLabel: "Charge date",
    date: (row: Charge) => row.charged_at ?? row.created_at,
};
const PAYMENT_FILTERS = {
    selects: [{ key: "month", all: "All months", value: (row: Payment) => row.period_name }],
    dateLabel: "Paid on",
    date: (row: Payment) => row.paid_at,
};

/** Payroll: charge salaries for a month, then pay each charge (or every unpaid charge of a month). */
const PayrollPage: React.FC = () => {
    const { hasPermission } = usePermission();
    const canCharge = hasPermission("create payroll");
    const canPay = hasPermission("pay payroll");
    const [activeTab, setActiveTab] = useState<"charges" | "payments">("charges");
    const [charges, setCharges] = useState<Charge[]>([]);
    const [payments, setPayments] = useState<Payment[]>([]);
    const [employees, setEmployees] = useState<EmployeeOption[]>([]);
    const [methodChoices, setMethodChoices] = useState<Choice[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    // Charge modal: month, year and charge date, for one employee or all of them.
    const [chargeOpen, setChargeOpen] = useState(false);
    const [chargeMode, setChargeMode] = useState<"single" | "all">("single");
    const [chargeWhen, setChargeWhen] = useState({ month: "", year: "", charged_at: "" });
    const [singleForm, setSingleForm] = useState({ employee_id: "", basic_amount: "", allowances: "", deductions: "" });
    const [allBulkItems, setAllBulkItems] = useState<BulkItem[]>([]);
    const [bulkItems, setBulkItems] = useState<BulkItem[]>([]);

    // Pay modal: one charge (from its row) or every unpaid charge of a month.
    const [payOpen, setPayOpen] = useState(false);
    const [payCharge, setPayCharge] = useState<Charge | null>(null);
    const [payMode, setPayMode] = useState<"single" | "all">("single");
    const [payChargeId, setPayChargeId] = useState("");
    const [payPeriodId, setPayPeriodId] = useState("");
    const [payForm, setPayForm] = useState({ payment_date: todayIso(), paid_at: "", amount: "", payment_method_id: "", reference: "" });

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [chargeRes, paymentRes, empRes, methodRes] = await Promise.allSettled([
                axiosInstance.get("/construction/payroll-records", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/payroll-payments"),
                axiosInstance.get("/construction/employees", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/payment-method-options"),
            ]);
            if (chargeRes.status === "fulfilled") setCharges(extractList(chargeRes.value).map(row => ({ ...row, id: String(row.id) })));
            if (paymentRes.status === "fulfilled") setPayments(extractList(paymentRes.value).map(row => ({ ...row, id: String(row.id) })));
            if (empRes.status === "fulfilled") {
                const list: EmployeeOption[] = extractList(empRes.value);
                setEmployees(list);
                setAllBulkItems(list.filter(e => e.status === "active").map(e => ({
                    employee_id: e.id, label: `${e.employee_no} — ${e.first_name} ${e.last_name}`.trim(), salary_type: salaryTypeLabel(e.salary_type),
                    salary: savedSalary(e), basic_amount: savedSalary(e), allowances: "", deductions: "",
                })));
            }
            if (methodRes.status === "fulfilled") {
                setMethodChoices(extractList(methodRes.value).map((m: { id: number; name: string; account_number: string | null; method_type: string }) => ({
                    value: String(m.id),
                    label: `${[m.name, m.account_number].filter(Boolean).join(" — ")} (${methodTypeLabel(m.method_type)})`,
                })));
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void loadAll(); }, [loadAll]);

    const activeEmployees = useMemo(() => employees.filter(e => e.status === "active"), [employees]);
    const employeeChoices = useMemo(() => [{ value: "", label: "Select employee" }, ...activeEmployees.map(e => ({ value: String(e.id), label: `${e.employee_no} — ${e.first_name} ${e.last_name}` }))], [activeEmployees]);
    /** Months that still have unpaid charges, for "Pay all". */
    const unpaidMonths = useMemo(() => {
        const months = new Map<number, { name: string; total: number; count: number }>();
        charges.filter(charge => !isPaid(charge)).forEach(charge => {
            const month = months.get(charge.payroll_period_id) ?? { name: monthText(charge), total: 0, count: 0 };
            months.set(charge.payroll_period_id, { ...month, total: month.total + balanceOf(charge), count: month.count + 1 });
        });
        return [...months.entries()].map(([id, month]) => ({ value: String(id), label: `${month.name} — ${month.count} unpaid (${money(month.total)})` }));
    }, [charges]);
    const unpaidChoices = useMemo(() => charges.filter(charge => !isPaid(charge)).map(charge => ({
        value: charge.id, label: `${charge.employee_no} — ${charge.employee_name} — ${monthText(charge)} (${money(balanceOf(charge))})`,
    })), [charges]);
    const shownCharges = useRowFilters(charges, CHARGE_FILTERS);
    const shownPayments = useRowFilters(payments, PAYMENT_FILTERS);

    const stats = useMemo(() => {
        const total = charges.reduce((sum, row) => sum + Number(row.net_amount || 0), 0);
        const paid = charges.reduce((sum, row) => sum + Number(row.net_amount || 0) - balanceOf(row), 0);
        return { count: charges.length, total, paid, unpaid: total - paid };
    }, [charges]);

    const openCharge = () => {
        const today = new Date();
        setChargeWhen({ month: String(today.getMonth() + 1), year: String(today.getFullYear()), charged_at: nowLocal() });
        setChargeMode("single");
        setSingleForm({ employee_id: "", basic_amount: "", allowances: "", deductions: "" });
        setBulkItems(allBulkItems.map(item => ({ ...item, basic_amount: item.salary, allowances: "", deductions: "" })));
        setChargeOpen(true);
    };

    const submitCharge = async (event: FormEvent) => {
        event.preventDefault();
        if (!chargeWhen.month || !chargeWhen.year) return void toast.error("Choose the month and year.");
        const when = { month: Number(chargeWhen.month), year: Number(chargeWhen.year) };
        let body: Record<string, unknown>;
        if (chargeMode === "single") {
            if (!singleForm.employee_id) return void toast.error("Select an employee.");
            body = {
                ...when, mode: "single",
                employee_id: Number(singleForm.employee_id),
                basic_amount: Number(singleForm.basic_amount || 0),
                allowances: Number(singleForm.allowances || 0),
                deductions: Number(singleForm.deductions || 0),
            };
        } else {
            const items = bulkItems.filter(item => Number(item.basic_amount || 0) > 0).map(item => ({
                employee_id: item.employee_id, basic_amount: Number(item.basic_amount || 0), allowances: Number(item.allowances || 0), deductions: Number(item.deductions || 0),
            }));
            if (!items.length) return void toast.error("Enter basic salary for at least one employee.");
            body = { ...when, mode: "all", items };
        }
        setSaving(true);
        try {
            const response = await axiosInstance.post("/construction/payroll-charges", body);
            toast.success(response?.data?.message || "Salary charged.");
            setChargeOpen(false);
            setActiveTab("charges");
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        } finally {
            setSaving(false);
        }
    };

    /** From a row the charge is fixed; from "Add Payment" one unpaid charge or a whole month is chosen. */
    const openPay = (charge: Charge | null) => {
        // With a single method there is nothing to choose.
        setPayForm(current => ({
            ...current, payment_date: todayIso(), paid_at: nowLocal(), reference: "", amount: charge ? String(balanceOf(charge)) : "",
            payment_method_id: methodChoices.length === 1 ? methodChoices[0].value : current.payment_method_id,
        }));
        setPayCharge(charge);
        setPayMode("single");
        setPayChargeId("");
        setPayPeriodId(unpaidMonths[0]?.value ?? "");
        setPayOpen(true);
    };

    const submitPay = async (event: FormEvent) => {
        event.preventDefault();
        if (!payForm.payment_method_id) return void toast.error("Select a payment method.");
        const target = payCharge ?? (payMode === "single" ? charges.find(charge => charge.id === payChargeId) ?? null : null);
        if (!payCharge && payMode === "single" && !target) return void toast.error("Choose an unpaid charge to pay.");
        if (!target && !payPeriodId) return void toast.error("Choose a month with unpaid salaries.");
        if (target?.status === "draft" && !hasPermission("approve payroll")) return void toast.error("This salary must be approved first. Ask someone who can approve payroll.");
        const payload: Record<string, unknown> = { payment_date: nowLocal(), payment_method_id: Number(payForm.payment_method_id), reference: payForm.reference.trim() || null };
        if (target) {
            const amount = Number(payForm.amount);
            if (!(amount > 0)) return void toast.error("Enter the amount to pay.");
            if (amount > balanceOf(target)) return void toast.error(`The amount is more than the balance of ${money(balanceOf(target))}.`);
            payload.amount = amount;
        }
        setSaving(true);
        try {
            if (target) {
                // Charges from before months opened for payment by themselves are approved first.
                if (target.status === "draft") await axiosInstance.post(`/construction/payroll-periods/${target.payroll_period_id}/approve`).catch(() => undefined);
                await axiosInstance.post(`/construction/payroll-records/${target.id}/payments`, payload);
                toast.success(Number(payload.amount) < balanceOf(target) ? `${money(Number(payload.amount))} paid to ${target.employee_name}.` : `${target.employee_name} is paid.`);
            } else {
                const response = await axiosInstance.post(`/construction/payroll-periods/${payPeriodId}/pay-all`, payload);
                toast.success(response?.data?.message || "Salaries paid.");
            }
            setPayOpen(false);
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const chargeColumns: Column<Charge>[] = useMemo(() => [
        { key: "employee_no", header: "Emp ID", sortable: true, render: row => <span className="record-id">{row.employee_no}</span> },
        { key: "employee_name", header: "Name", sortable: true, render: row => <strong>{row.employee_name}</strong> },
        { key: "phone", header: "Phone", sortable: true, value: row => row.phone ?? "" },
        { key: "period_start", header: "Month", sortable: true, value: row => String(row.period_start ?? ""), render: row => monthText(row) },
        { key: "basic_amount", header: "Basic", align: "right", sortable: true, render: row => money(row.basic_amount) },
        { key: "allowances", header: "Allowances", align: "right", sortable: true, render: row => money(row.allowances) },
        { key: "deductions", header: "Deductions", align: "right", sortable: true, render: row => money(row.deductions) },
        { key: "net_amount", header: "Net Salary", align: "right", sortable: true, value: row => Number(row.net_amount), render: row => <strong>{money(row.net_amount)}</strong> },
        { key: "balance", header: "Balance", align: "right", sortable: true, value: row => balanceOf(row), render: row => money(balanceOf(row)) },
        { key: "charged_at", header: "Charge Date", sortable: true, value: row => String(row.charged_at ?? row.created_at ?? ""), render: row => dateTimeText(row.charged_at ?? row.created_at) },
        { key: "status", header: "Status", sortable: true, value: row => paymentState(row), render: row => <StatusBadge value={paymentState(row)}/> },
        whoColumn(),
    ], []);

    const paymentColumns: Column<Payment>[] = useMemo(() => [
        { key: "payment_no", header: "Payment", sortable: true, render: row => <span className="record-id">{row.payment_no ?? "—"}</span> },
        { key: "employee_name", header: "Employee", sortable: true, render: row => <strong>{row.employee_name}</strong> },
        { key: "period_name", header: "Month", sortable: true },
        { key: "amount", header: "Amount", align: "right", sortable: true, value: row => Number(row.amount), render: row => <strong>{money(row.amount)}</strong> },
        { key: "paid_at", header: "Paid On", sortable: true, render: row => dateText(row.paid_at) || "—" },
        { key: "payment_method", header: "Payment Method", sortable: true, value: row => row.payment_method ?? "" },
        { key: "reference", header: "Reference", value: row => row.reference ?? "" },
        { key: "status", header: "Status", render: () => <StatusBadge value="paid"/> },
        whoColumn(),
    ], []);

    const payTarget = payCharge ?? (payMode === "single" ? charges.find(charge => charge.id === payChargeId) ?? null : null);
    const singleEmployee = activeEmployees.find(e => String(e.id) === singleForm.employee_id);
    const singleSalary = savedSalary(singleEmployee);
    const singleNet = Math.max(0, Number(singleForm.basic_amount || 0) + Number(singleForm.allowances || 0) - Number(singleForm.deductions || 0));
    const bulkTotalNet = bulkItems.reduce((sum, item) => sum + Math.max(0, Number(item.basic_amount || 0) + Number(item.allowances || 0) - Number(item.deductions || 0)), 0);
    const setBulk = (index: number, change: Partial<BulkItem>) => setBulkItems(prev => prev.map((row, at) => (at === index ? { ...row, ...change } : row)));

    return (
        <section className="construction-page construction-page--flat">
            <PageHead title="Payroll" description="Charge salaries for a month, then pay each charge." onRefresh={() => void loadAll()}>
                {activeTab === "charges"
                    ? canCharge && <button type="button" className="btn btn-primary" onClick={openCharge}><Icon name="plus" size={16}/> Charge Salary</button>
                    : canPay && <button type="button" className="btn btn-primary" onClick={() => openPay(null)}><Icon name="plus" size={16}/> Add Payment</button>}
            </PageHead>

            <nav className="module-tabs" role="tablist" aria-label="Payroll sections">
                <button type="button" role="tab" aria-selected={activeTab === "charges"} className={activeTab === "charges" ? "active" : ""} onClick={() => setActiveTab("charges")}>
                    <Icon name="receipt" size={15}/><span>Salary Charges</span><span>({charges.length})</span>
                </button>
                <button type="button" role="tab" aria-selected={activeTab === "payments"} className={activeTab === "payments" ? "active" : ""} onClick={() => setActiveTab("payments")}>
                    <Icon name="wallet" size={15}/><span>Salary Payments</span><span>({payments.length})</span>
                </button>
            </nav>

            <div className="payroll-summary-grid">
                <article className="employee-summary-card employee-summary-card--total"><span>Charges</span><strong>{stats.count}</strong><Icon name="receipt" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--new"><span>Total Charged</span><strong>{money(stats.total)}</strong><Icon name="money" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--active"><span>Paid</span><strong>{money(stats.paid)}</strong><Icon name="wallet" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--inactive"><span>Unpaid</span><strong>{money(stats.unpaid)}</strong><Icon name="clock" size={22}/></article>
            </div>

            {activeTab === "charges" ? (
                <DataTable
                    title="Salary Charges"
                    key="charges"
                    rows={shownCharges.rows}
                    filters={shownCharges.filters}
                    columns={chargeColumns}
                    loading={loading}
                    emptyText="No salaries charged yet."
                    actions={row => (canPay && !isPaid(row)
                        ? <button type="button" title="Pay" aria-label={`Pay ${row.employee_name}`} onClick={() => openPay(row)}><Icon name="wallet" size={15}/></button>
                        : <button type="button" title="Paid" aria-label={`${row.employee_name} is paid`} disabled><Icon name="check" size={15}/></button>)}
                />
            ) : (
                <DataTable title="Salary Payments" key="payments" rows={shownPayments.rows} filters={shownPayments.filters} columns={paymentColumns} loading={loading} emptyText="No salary payments yet."/>
            )}

            <Modal
                open={chargeOpen}
                size="wide"
                title="Charge Salary"
                subtitle="Choose the month and year. Each employee's saved salary is filled in."
                onClose={() => setChargeOpen(false)}
                footer={<>
                    <button type="button" className="btn btn-light" onClick={() => setChargeOpen(false)}>Cancel</button>
                    <button type="submit" form="payroll-charge-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Charge"}</button>
                </>}
            >
                <form id="payroll-charge-form" className="clean-form" onSubmit={submitCharge}>
                    <div className="form-grid" style={{ marginBottom: "14px", gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                        <label className="field"><span>Month *</span>
                            <SearchSelect value={chargeWhen.month} choices={MONTH_CHOICES} onChange={value => setChargeWhen({ ...chargeWhen, month: value })} placeholder="Select month"/>
                        </label>
                        <label className="field"><span>Year *</span>
                            <SearchSelect value={chargeWhen.year} choices={yearChoices()} onChange={value => setChargeWhen({ ...chargeWhen, year: value })} placeholder="Select year"/>
                        </label>
                        <label className="field"><span>Charge date</span>
                            <input readOnly value={dateTimeText(chargeWhen.charged_at)} aria-label="Charge date" title="Filled in automatically"/>
                        </label>
                        <label className="field"><span>Employees *</span>
                            <SearchSelect value={chargeMode} choices={CHARGE_MODES} onChange={value => setChargeMode(value === "all" ? "all" : "single")} placeholder="Single Employee"/>
                        </label>
                    </div>

                    {chargeMode === "single" ? (
                        <div className="form-grid">
                            <label className="field"><span>Employee *</span>
                                <SearchSelect value={singleForm.employee_id} choices={employeeChoices} placeholder="Select employee" onChange={value => {
                                    const employee = activeEmployees.find(e => String(e.id) === value);
                                    setSingleForm({ ...singleForm, employee_id: value, basic_amount: savedSalary(employee) });
                                }}/>
                            </label>
                            <label className="field"><span>Basic Salary *</span>
                                <input type="number" step="0.01" min="0.01" required value={singleForm.basic_amount} placeholder={singleEmployee && !singleSalary ? "No salary saved — enter it" : "0.00"}
                                    readOnly={Boolean(singleSalary)} title={singleSalary ? "The employee's saved salary" : undefined}
                                    onChange={e => setSingleForm({ ...singleForm, basic_amount: e.target.value })}/>
                            </label>
                            <label className="field"><span>Allowances</span>
                                <input type="number" step="0.01" min="0.01" value={singleForm.allowances} onChange={e => setSingleForm({ ...singleForm, allowances: e.target.value })} placeholder="0.00"/>
                            </label>
                            <label className="field"><span>Deductions</span>
                                <input type="number" step="0.01" min="0.01" value={singleForm.deductions} onChange={e => setSingleForm({ ...singleForm, deductions: e.target.value })} placeholder="0.00"/>
                            </label>
                            <div className="field"><span>Net Salary</span><input readOnly value={money(singleNet)} aria-label="Net Salary"/></div>
                        </div>
                    ) : (
                        <div style={{ display: "grid", gap: "12px" }}>
                            <div className="activity-kv-table-wrap">
                                <table className="activity-kv-table payroll-bulk-table">
                                    <thead><tr><th>Employee</th><th>Salary Type</th><th>Basic Salary</th><th>Allowances</th><th>Deductions</th><th>Net Salary</th><th aria-label="Remove"/></tr></thead>
                                    <tbody>
                                        {bulkItems.map((item, index) => <tr key={item.employee_id}>
                                            <td>{item.label}</td>
                                            <td>{item.salary_type || "—"}</td>
                                            <td><input type="number" step="0.01" min="0.01" value={item.basic_amount} placeholder={item.salary ? "0.00" : "No salary saved"} readOnly={Boolean(item.salary)} aria-label={`Basic, ${item.label}`} onChange={e => setBulk(index, { basic_amount: e.target.value })}/></td>
                                            <td><input type="number" step="0.01" min="0.01" value={item.allowances} placeholder="0.00" aria-label={`Allowances, ${item.label}`} onChange={e => setBulk(index, { allowances: e.target.value })}/></td>
                                            <td><input type="number" step="0.01" min="0.01" value={item.deductions} placeholder="0.00" aria-label={`Deductions, ${item.label}`} onChange={e => setBulk(index, { deductions: e.target.value })}/></td>
                                            <td><strong>{money(Math.max(0, Number(item.basic_amount || 0) + Number(item.allowances || 0) - Number(item.deductions || 0)))}</strong></td>
                                            <td><button type="button" className="payroll-bulk-remove" title="Remove from this charge" aria-label={`Remove ${item.label} from this charge`}
                                                onClick={() => setBulkItems(prev => prev.filter(row => row.employee_id !== item.employee_id))}><Icon name="trash" size={15}/></button></td>
                                        </tr>)}
                                        {!bulkItems.length && <tr><td colSpan={7} style={{ textAlign: "center" }}>No employees in this charge.</td></tr>}
                                    </tbody>
                                    {bulkItems.length > 0 && <tfoot><tr><td colSpan={5}><strong>Total Net Payroll</strong></td><td><strong>{money(bulkTotalNet)}</strong></td><td/></tr></tfoot>}
                                </table>
                            </div>
                        </div>
                    )}
                </form>
            </Modal>

            <Modal
                open={payOpen}
                title={payCharge || payMode === "single" ? "Pay Salary" : "Pay All Unpaid Salaries"}
                subtitle={payCharge ? `${payCharge.employee_name} — ${monthText(payCharge)}` : payMode === "single" ? "Choose an unpaid charge to pay." : "Pays the balance of every unpaid charge of the month you choose."}
                onClose={() => setPayOpen(false)}
                footer={<>
                    <button type="button" className="btn btn-light" onClick={() => setPayOpen(false)}>Cancel</button>
                    <button type="submit" form="payroll-pay-form" className="btn btn-primary" disabled={saving}>{saving ? "Posting…" : "Pay"}</button>
                </>}
            >
                <form id="payroll-pay-form" className="clean-form form-grid" onSubmit={submitPay}>
                    {!payCharge && <div className="activity-tabs field full" role="tablist" aria-label="Payment mode">
                        <button type="button" role="tab" aria-selected={payMode === "single"} className={payMode === "single" ? "active" : ""} onClick={() => setPayMode("single")}>
                            <Icon name="user" size={15}/><span>Single Charge</span>
                        </button>
                        <button type="button" role="tab" aria-selected={payMode === "all"} className={payMode === "all" ? "active" : ""} onClick={() => setPayMode("all")}>
                            <Icon name="users" size={15}/><span>Pay All</span>
                        </button>
                    </div>}
                    {!payCharge && payMode === "single" && <label className="field full"><span>Charge *</span>
                        <SearchSelect value={payChargeId} choices={unpaidChoices} placeholder={unpaidChoices.length ? "Select charge" : "No unpaid charges."} onChange={value => {
                            setPayChargeId(value);
                            const charge = charges.find(row => row.id === value);
                            setPayForm(current => ({ ...current, amount: charge ? String(balanceOf(charge)) : "" }));
                        }}/>
                    </label>}
                    {!payCharge && payMode === "all" && <label className="field full"><span>Month *</span>
                        <SearchSelect value={payPeriodId} choices={unpaidMonths} onChange={setPayPeriodId} placeholder={unpaidMonths.length ? "Select month" : "No unpaid charges."}/>
                    </label>}
                    {payTarget && <>
                        <label className="field"><span>Employee</span><input readOnly value={`${payTarget.employee_no} — ${payTarget.employee_name}`} aria-label="Employee"/></label>
                        <label className="field"><span>Balance</span><input readOnly value={money(balanceOf(payTarget))} aria-label="Balance"/></label>
                        <label className="field"><span>Amount *</span>
                            <input type="number" step="0.01" min="0.01" max={balanceOf(payTarget)} required value={payForm.amount} onChange={e => setPayForm({ ...payForm, amount: e.target.value })} placeholder="0.00"/>
                        </label>
                    </>}
                    <label className="field"><span>Payment Date & Time</span>
                        <input readOnly value={dateTimeText(payForm.paid_at)} aria-label="Payment Date & Time" title="Filled in automatically"/>
                    </label>
                    <label className="field"><span>Payment Method *</span>
                        <SearchSelect value={payForm.payment_method_id} choices={methodChoices} onChange={value => setPayForm({ ...payForm, payment_method_id: value })} placeholder={methodChoices.length ? "Select payment method" : "No payment methods yet"}/>
                    </label>
                    {!methodChoices.length && <p className="field full">Salaries are paid through your payment methods. {hasPermission("create payment methods") ? <Link to="/construction/payment-methods">Add a payment method</Link> : "Ask your administrator to add one."}</p>}
                    <label className="field full"><span>Reference / Notes</span>
                        <input value={payForm.reference} onChange={e => setPayForm({ ...payForm, reference: e.target.value })} placeholder="Optional payment reference"/>
                    </label>
                </form>
            </Modal>
        </section>
    );
};

export default PayrollPage;
