import { dateText } from "../lib/dates";
import React, { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import DataTable, { Column } from "../components/DataTable";
import DatePicker from "../components/DatePicker";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
import PageHead from "../components/PageHead";
import SearchSelect, { type Choice } from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { usePermission } from "../hooks/usePermission";
import axiosInstance from "../utils/axios";
import { methodTypeLabel } from "../utils/paymentMethods";
import "./construction-resource-people.css";

type PayrollPeriod = {
    id: string;
    name: string;
    start_date: string;
    end_date: string;
    payment_date?: string | null;
    status: string;
};

type PayrollRecord = {
    id: string;
    payroll_period_id: number;
    period_name: string;
    employee_id: number;
    employee_no: string;
    employee_name: string;
    basic_amount: number | string;
    allowances: number | string;
    deductions: number | string;
    net_amount: number | string;
    status: string;
    created_at?: string | null;
};

const PERIOD_FILTERS = {
    selects: [{ key: "status", all: "All statuses", value: (row: PayrollPeriod) => row.status }],
    dateLabel: "Start date",
    date: (row: PayrollPeriod) => row.start_date,
};
const RECORD_FILTERS = {
    selects: [
        { key: "period", all: "All periods", value: (row: PayrollRecord) => row.payroll_period_id, label: (row: PayrollRecord) => row.period_name },
        { key: "employee", all: "All employees", value: (row: PayrollRecord) => row.employee_id, label: (row: PayrollRecord) => row.employee_name },
        { key: "status", all: "All statuses", value: (row: PayrollRecord) => row.status },
    ],
    dateLabel: "Date added",
    date: (row: PayrollRecord) => row.created_at,
};

type EmployeeOption = {
    id: number;
    employee_no: string;
    first_name: string;
    last_name: string;
    status: string;
};

type ProjectOption = { id: number; reference?: string; name: string };

type BulkItem = {
    employee_id: number;
    label: string;
    basic_amount: string;
    allowances: string;
    deductions: string;
};

const extractList = (payload: any): any[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};

const errorMsg = (err: unknown): string => {
    if (err && typeof err === "object" && "message" in err && typeof (err as any).message === "string") {
        return (err as any).message;
    }
    return "Request could not be completed.";
};

const money = (value: number | string) => {
    const num = Number(value);
    return Number.isFinite(num) ? num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00";
};

const PayrollPage: React.FC = () => {
    const { hasPermission } = usePermission();
    const [activeTab, setActiveTab] = useState<"periods" | "records">("periods");
    const [periods, setPeriods] = useState<PayrollPeriod[]>([]);
    const [records, setRecords] = useState<PayrollRecord[]>([]);
    const [employees, setEmployees] = useState<EmployeeOption[]>([]);
    const [projects, setProjects] = useState<ProjectOption[]>([]);
    const [methodChoices, setMethodChoices] = useState<Choice[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    // Period Add/Edit Modal
    const [periodModalOpen, setPeriodModalOpen] = useState(false);
    const [editingPeriodId, setEditingPeriodId] = useState<string | null>(null);
    const [periodForm, setPeriodForm] = useState({ name: "", start_date: "", end_date: "", payment_date: "" });

    // Record Salary Modal (Single vs All tabs inside modal)
    const [salaryModalOpen, setSalaryModalOpen] = useState(false);
    const [salaryTab, setSalaryTab] = useState<"single" | "all">("single");
    const [selectedPeriodId, setSelectedPeriodId] = useState("");
    const [singleForm, setSingleForm] = useState({
        employee_id: "",
        project_id: "",
        basic_amount: "",
        allowances: "0",
        deductions: "0",
    });
    const [bulkBasicDefault, setBulkBasicDefault] = useState("");
    const [bulkItems, setBulkItems] = useState<BulkItem[]>([]);

    // Pay Salaries Modal (Single vs All tabs inside modal)
    const [payModalOpen, setPayModalOpen] = useState(false);
    const [payTab, setPayTab] = useState<"single" | "all">("single");
    const [payPeriodId, setPayPeriodId] = useState("");
    const [payRecordId, setPayRecordId] = useState("");
    const [payForm, setPayForm] = useState({
        payment_date: new Date().toISOString().slice(0, 10),
        payment_method_id: "",
        reference: "",
    });

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            const [perRes, recRes, empRes, projRes, methodRes] = await Promise.allSettled([
                axiosInstance.get("/construction/payroll-periods", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/payroll-records", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/employees", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/projects", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/payment-method-options"),
            ]);

            if (perRes.status === "fulfilled") {
                setPeriods(extractList(perRes.value).map((p) => ({ ...p, id: String(p.id) })));
            }
            if (recRes.status === "fulfilled") {
                setRecords(extractList(recRes.value).map((r) => ({ ...r, id: String(r.id) })));
            }
            if (empRes.status === "fulfilled") {
                const emps: EmployeeOption[] = extractList(empRes.value);
                setEmployees(emps);
                setBulkItems(
                    emps
                        .filter((e) => e.status === "active")
                        .map((e) => ({
                            employee_id: e.id,
                            label: `${e.employee_no} — ${e.first_name} ${e.last_name}`.trim(),
                            basic_amount: "",
                            allowances: "0",
                            deductions: "0",
                        }))
                );
            }
            if (projRes.status === "fulfilled") setProjects(extractList(projRes.value));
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

    useEffect(() => {
        void loadAll();
    }, [loadAll]);

    const activeEmployees = useMemo(() => employees.filter((e) => e.status === "active"), [employees]);
    const periodChoices = useMemo(
        () => periods.filter((p) => p.status !== "paid").map((p) => ({ value: p.id, label: `${p.name} (${p.status})` })),
        [periods]
    );
    const employeeChoices = useMemo(
        () => [{ value: "", label: "Select employee" }, ...activeEmployees.map((e) => ({ value: String(e.id), label: `${e.employee_no} — ${e.first_name} ${e.last_name}` }))],
        [activeEmployees]
    );
    const projectChoices = useMemo(
        () => [{ value: "", label: "No specific project" }, ...projects.map((p) => ({ value: String(p.id), label: `${p.reference ? `${p.reference} — ` : ""}${p.name}` }))],
        [projects]
    );
    const unpaidRecordChoices = useMemo(
        () => [
            { value: "", label: "Select salary record" },
            ...records
                .filter((r) => r.status !== "paid")
                .map((r) => ({ value: r.id, label: `${r.employee_name} — ${r.period_name} (${money(r.net_amount)})` })),
        ],
        [records]
    );
    const shownPeriods = useRowFilters(periods, PERIOD_FILTERS);
    const shownRecords = useRowFilters(records, RECORD_FILTERS);

    const payrollStats = useMemo(() => {
        const totalNet = records.reduce((s, r) => s + Number(r.net_amount || 0), 0);
        const paidNet = records.filter((r) => r.status === "paid").reduce((s, r) => s + Number(r.net_amount || 0), 0);
        return {
            periods: periods.length,
            records: records.length,
            totalNet,
            paidNet,
        };
    }, [periods, records]);

    const openPeriodCreate = () => {
        setEditingPeriodId(null);
        setPeriodForm({ name: "", start_date: "", end_date: "", payment_date: "" });
        setPeriodModalOpen(true);
    };

    const openPeriodEdit = (row: PayrollPeriod) => {
        setEditingPeriodId(row.id);
        setPeriodForm({
            name: row.name || "",
            start_date: String(row.start_date || "").slice(0, 10),
            end_date: String(row.end_date || "").slice(0, 10),
            payment_date: row.payment_date ? String(row.payment_date).slice(0, 10) : "",
        });
        setPeriodModalOpen(true);
    };

    const savePeriod = async (e: FormEvent) => {
        e.preventDefault();
        if (!periodForm.name.trim() || !periodForm.start_date || !periodForm.end_date) {
            return void toast.error("Name, start date, and end date are required.");
        }
        setSaving(true);
        try {
            const payload = {
                name: periodForm.name.trim(),
                start_date: periodForm.start_date,
                end_date: periodForm.end_date,
                payment_date: periodForm.payment_date || null,
            };
            if (editingPeriodId) {
                await axiosInstance.patch(`/construction/payroll-periods/${editingPeriodId}`, payload);
                toast.success("Payroll period updated.");
            } else {
                await axiosInstance.post("/construction/payroll-periods", payload);
                toast.success("Payroll period created.");
            }
            setPeriodModalOpen(false);
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const openSalaryModal = (periodId?: string) => {
        const targetId = periodId || periodChoices[0]?.value || "";
        setSelectedPeriodId(targetId);
        setSalaryTab("single");
        setSingleForm({ employee_id: "", project_id: "", basic_amount: "", allowances: "0", deductions: "0" });
        setBulkBasicDefault("");
        setSalaryModalOpen(true);
    };

    const applyBulkDefault = (value: string) => {
        setBulkBasicDefault(value);
        setBulkItems((prev) => prev.map((item) => ({ ...item, basic_amount: value })));
    };

    const submitSalary = async (e: FormEvent) => {
        e.preventDefault();
        if (!selectedPeriodId) return void toast.error("Create or select a payroll period first.");
        setSaving(true);
        try {
            if (salaryTab === "single") {
                if (!singleForm.employee_id) {
                    setSaving(false);
                    return void toast.error("Select an employee.");
                }
                const res = await axiosInstance.post(`/construction/payroll-periods/${selectedPeriodId}/records`, {
                    mode: "single",
                    employee_id: Number(singleForm.employee_id),
                    project_id: singleForm.project_id ? Number(singleForm.project_id) : null,
                    basic_amount: Number(singleForm.basic_amount || 0),
                    allowances: Number(singleForm.allowances || 0),
                    deductions: Number(singleForm.deductions || 0),
                });
                toast.success(res?.data?.message || "Employee salary recorded.");
            } else {
                const items = bulkItems
                    .filter((item) => Number(item.basic_amount || 0) > 0)
                    .map((item) => ({
                        employee_id: item.employee_id,
                        basic_amount: Number(item.basic_amount || 0),
                        allowances: Number(item.allowances || 0),
                        deductions: Number(item.deductions || 0),
                    }));
                if (!items.length) {
                    setSaving(false);
                    return void toast.error("Enter basic salary for at least one employee.");
                }
                const res = await axiosInstance.post(`/construction/payroll-periods/${selectedPeriodId}/records`, {
                    mode: "all",
                    items,
                });
                toast.success(res?.data?.message || "Salaries recorded for all selected employees.");
            }
            setSalaryModalOpen(false);
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const openPayModal = (opts?: { tab?: "single" | "all"; periodId?: string; recordId?: string }) => {
        // With a single method there is nothing to choose.
        if (methodChoices.length === 1) setPayForm((current) => ({ ...current, payment_method_id: methodChoices[0].value }));
        setPayTab(opts?.tab || "single");
        setPayPeriodId(opts?.periodId || periodChoices[0]?.value || "");
        setPayRecordId(opts?.recordId || "");
        setPayModalOpen(true);
    };

    const submitPayment = async (e: FormEvent) => {
        e.preventDefault();
        if (!payForm.payment_method_id) return void toast.error("Select a payment method.");
        setSaving(true);
        try {
            const payload = {
                payment_date: payForm.payment_date,
                payment_method_id: Number(payForm.payment_method_id),
                reference: payForm.reference.trim() || null,
            };

            if (payTab === "single") {
                if (!payRecordId) {
                    setSaving(false);
                    return void toast.error("Select a salary record to pay.");
                }
                const targetRecord = records.find((r) => r.id === payRecordId);
                if (targetRecord && targetRecord.status === "draft") {
                    await axiosInstance.post(`/construction/payroll-periods/${targetRecord.payroll_period_id}/approve`).catch(() => undefined);
                }
                await axiosInstance.post(`/construction/payroll-records/${payRecordId}/payments`, payload);
                toast.success("Single employee salary paid.");
            } else {
                if (!payPeriodId) {
                    setSaving(false);
                    return void toast.error("Select a payroll period to pay all employees.");
                }
                const res = await axiosInstance.post(`/construction/payroll-periods/${payPeriodId}/pay-all`, payload);
                toast.success(res?.data?.message || "All employee salaries paid.");
            }
            setPayModalOpen(false);
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        } finally {
            setSaving(false);
        }
    };

    const approvePeriod = async (periodId: string) => {
        try {
            await axiosInstance.post(`/construction/payroll-periods/${periodId}/approve`);
            toast.success("Payroll period approved.");
            await loadAll();
        } catch (err) {
            toast.error(errorMsg(err));
        }
    };

    const periodColumns: Column<PayrollPeriod>[] = useMemo(
        () => [
            { key: "name", header: "Period Name", sortable: true, render: (row) => <strong>{row.name}</strong> },
            { key: "start_date", header: "Start Date", sortable: true, value: (row) => String(row.start_date || "").slice(0, 10), render: (row) => dateText(row.start_date) || "—" },
            { key: "end_date", header: "End Date", sortable: true, value: (row) => String(row.end_date || "").slice(0, 10), render: (row) => dateText(row.end_date) || "—" },
            { key: "payment_date", header: "Payment Date", sortable: true, value: (row) => (row.payment_date ? String(row.payment_date).slice(0, 10) : "—"), render: (row) => dateText(row.payment_date) || "—" },
            { key: "status", header: "Status", sortable: true, render: (row) => <StatusBadge value={row.status} /> },
            whoColumn(),
        ],
        []
    );

    const recordColumns: Column<PayrollRecord>[] = useMemo(
        () => [
            { key: "employee_no", header: "Emp ID", sortable: true, render: (row) => <span className="record-id">{row.employee_no}</span> },
            { key: "employee_name", header: "Employee", sortable: true, render: (row) => <strong>{row.employee_name}</strong> },
            { key: "period_name", header: "Payroll Period", sortable: true },
            { key: "basic_amount", header: "Basic", align: "right", sortable: true, render: (row) => money(row.basic_amount) },
            { key: "allowances", header: "Allowances", align: "right", sortable: true, render: (row) => money(row.allowances) },
            { key: "deductions", header: "Deductions", align: "right", sortable: true, render: (row) => money(row.deductions) },
            { key: "net_amount", header: "Net Salary", align: "right", sortable: true, render: (row) => <strong>{money(row.net_amount)}</strong> },
            { key: "status", header: "Status", sortable: true, render: (row) => <StatusBadge value={row.status} /> },
            whoColumn(),
        ],
        []
    );

    const singleNet = Math.max(
        0,
        Number(singleForm.basic_amount || 0) + Number(singleForm.allowances || 0) - Number(singleForm.deductions || 0)
    );

    const bulkTotalNet = bulkItems.reduce(
        (sum, item) => sum + Math.max(0, Number(item.basic_amount || 0) + Number(item.allowances || 0) - Number(item.deductions || 0)),
        0
    );

    return (
        <section className="construction-page construction-page--flat">
            <PageHead
                title="Payroll & Salaries"
                description="Manage payroll periods, record single or all employee salaries, and post salary payments."
                onRefresh={() => void loadAll()}
            >
                <button type="button" className="btn btn-light" onClick={() => openSalaryModal()}>
                    <Icon name="users" size={15} /> Record Salary
                </button>
                <button type="button" className="btn btn-light" onClick={() => openPayModal({ tab: "all" })}>
                    <Icon name="wallet" size={15} /> Pay Salaries
                </button>
                <button type="button" className="btn btn-primary" onClick={openPeriodCreate}>
                    <Icon name="plus" size={16} /> Add Payroll Period
                </button>
            </PageHead>

            <nav className="module-tabs" role="tablist" aria-label="Payroll sections">
                <button type="button" role="tab" aria-selected={activeTab === "periods"} className={activeTab === "periods" ? "active" : ""} onClick={() => setActiveTab("periods")}>
                    <Icon name="calendar" size={15} />
                    <span>Payroll Periods ({periods.length})</span>
                </button>
                <button type="button" role="tab" aria-selected={activeTab === "records"} className={activeTab === "records" ? "active" : ""} onClick={() => setActiveTab("records")}>
                    <Icon name="money" size={15} />
                    <span>Salary Records ({records.length})</span>
                </button>
            </nav>

            <div className="payroll-summary-grid">
                <article className="employee-summary-card employee-summary-card--total">
                    <span>Payroll Periods</span>
                    <strong>{payrollStats.periods}</strong>
                    <Icon name="calendar" size={22} />
                </article>
                <article className="employee-summary-card employee-summary-card--new">
                    <span>Salary Records</span>
                    <strong>{payrollStats.records}</strong>
                    <Icon name="users" size={22} />
                </article>
                <article className="employee-summary-card employee-summary-card--inactive">
                    <span>Total Net Payroll</span>
                    <strong>{money(payrollStats.totalNet)}</strong>
                    <Icon name="money" size={22} />
                </article>
                <article className="employee-summary-card employee-summary-card--active">
                    <span>Paid Salaries</span>
                    <strong>{money(payrollStats.paidNet)}</strong>
                    <Icon name="wallet" size={22} />
                </article>
            </div>

            {activeTab === "periods" ? (
                <DataTable
                    title="Payroll Periods"
                    key="periods"
                    rows={shownPeriods.rows}
                    filters={shownPeriods.filters}
                    columns={periodColumns}
                    loading={loading}
                    emptyText="No payroll periods found."
                    actions={(row) => (
                        <>
                            <button type="button" title="Record Salary (Single / All)" aria-label="Record Salary" onClick={() => openSalaryModal(row.id)}>
                                <Icon name="users" size={15} />
                            </button>
                            {row.status === "draft" && (
                                <button type="button" title="Approve Period" aria-label="Approve Period" onClick={() => void approvePeriod(row.id)}>
                                    <Icon name="check" size={15} />
                                </button>
                            )}
                            {row.status !== "paid" && (
                                <button type="button" title="Pay Salaries (Single / All)" aria-label="Pay Salaries" onClick={() => openPayModal({ tab: "all", periodId: row.id })}>
                                    <Icon name="wallet" size={15} />
                                </button>
                            )}
                            <button type="button" title="Edit Period" aria-label="Edit Period" onClick={() => openPeriodEdit(row)}>
                                <Icon name="edit" size={15} />
                            </button>
                        </>
                    )}
                />
            ) : (
                <DataTable
                    title="Salary Records"
                    key="records"
                    rows={shownRecords.rows}
                    filters={shownRecords.filters}
                    columns={recordColumns}
                    loading={loading}
                    emptyText="No salary records found."
                    actions={(row) =>
                        row.status !== "paid" ? (
                            <button
                                type="button"
                                title="Pay Employee"
                                aria-label={`Pay ${row.employee_name}`}
                                onClick={() => openPayModal({ tab: "single", recordId: row.id, periodId: String(row.payroll_period_id) })}
                            >
                                <Icon name="wallet" size={15} />
                            </button>
                        ) : null
                    }
                />
            )}

            {/* Add/Edit Payroll Period Modal */}
            <Modal
                open={periodModalOpen}
                title={editingPeriodId ? "Edit Payroll Period" : "Add Payroll Period"}
                onClose={() => setPeriodModalOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setPeriodModalOpen(false)}>Cancel</button>
                        <button type="submit" form="payroll-period-form" className="btn btn-primary" disabled={saving}>
                            {saving ? "Saving…" : editingPeriodId ? "Save Changes" : "Add Payroll Period"}
                        </button>
                    </>
                }
            >
                <form id="payroll-period-form" className="clean-form form-grid" onSubmit={savePeriod}>
                    <label className="field">
                        <span>Name *</span>
                        <input required value={periodForm.name} onChange={(e) => setPeriodForm({ ...periodForm, name: e.target.value })} placeholder="e.g. December 2026" />
                    </label>
                    <label className="field">
                        <span>Start date *</span>
                        <DatePicker value={periodForm.start_date} onChange={(val) => setPeriodForm({ ...periodForm, start_date: val })} placeholder="Select start date" ariaLabel="Start date" />
                    </label>
                    <label className="field">
                        <span>End date *</span>
                        <DatePicker value={periodForm.end_date} min={periodForm.start_date || undefined} onChange={(val) => setPeriodForm({ ...periodForm, end_date: val })} placeholder="Select end date" ariaLabel="End date" />
                    </label>
                    <label className="field">
                        <span>Payment date</span>
                        <DatePicker value={periodForm.payment_date} onChange={(val) => setPeriodForm({ ...periodForm, payment_date: val })} placeholder="Select payment date" ariaLabel="Payment date" />
                    </label>
                </form>
            </Modal>

            {/* Record Salary Modal: Single vs All tabs inside the modal */}
            <Modal
                open={salaryModalOpen}
                size="wide"
                title="Record Employee Salaries"
                subtitle="Choose whether to record salary for a single employee or all active employees."
                onClose={() => setSalaryModalOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setSalaryModalOpen(false)}>Cancel</button>
                        <button type="submit" form="payroll-salary-form" className="btn btn-primary" disabled={saving}>
                            {saving ? "Saving…" : salaryTab === "single" ? "Save Single Salary" : "Save All Salaries"}
                        </button>
                    </>
                }
            >
                <form id="payroll-salary-form" className="clean-form" onSubmit={submitSalary}>
                    <div className="activity-tabs" role="tablist" aria-label="Salary recording mode" style={{ marginBottom: "16px" }}>
                        <button type="button" role="tab" aria-selected={salaryTab === "single"} className={salaryTab === "single" ? "active" : ""} onClick={() => setSalaryTab("single")}>
                            <Icon name="user" size={15} />
                            <span>Single Employee</span>
                        </button>
                        <button type="button" role="tab" aria-selected={salaryTab === "all"} className={salaryTab === "all" ? "active" : ""} onClick={() => setSalaryTab("all")}>
                            <Icon name="users" size={15} />
                            <span>All Employees ({activeEmployees.length})</span>
                        </button>
                    </div>

                    <div className="form-grid" style={{ marginBottom: "14px" }}>
                        <label className="field full">
                            <span>Payroll Period *</span>
                            <SearchSelect value={selectedPeriodId} choices={periodChoices} onChange={setSelectedPeriodId} placeholder="Select payroll period" />
                        </label>
                    </div>

                    {salaryTab === "single" ? (
                        <div className="form-grid">
                            <label className="field">
                                <span>Employee *</span>
                                <SearchSelect value={singleForm.employee_id} choices={employeeChoices} onChange={(val) => setSingleForm({ ...singleForm, employee_id: val })} placeholder="Select employee" />
                            </label>
                            <label className="field">
                                <span>Project (Optional)</span>
                                <SearchSelect value={singleForm.project_id} choices={projectChoices} onChange={(val) => setSingleForm({ ...singleForm, project_id: val })} placeholder="Select project" />
                            </label>
                            <label className="field">
                                <span>Basic Salary *</span>
                                <input type="number" step="0.01" min="0" required value={singleForm.basic_amount} onChange={(e) => setSingleForm({ ...singleForm, basic_amount: e.target.value })} placeholder="0.00" />
                            </label>
                            <label className="field">
                                <span>Allowances</span>
                                <input type="number" step="0.01" min="0" value={singleForm.allowances} onChange={(e) => setSingleForm({ ...singleForm, allowances: e.target.value })} placeholder="0.00" />
                            </label>
                            <label className="field">
                                <span>Deductions</span>
                                <input type="number" step="0.01" min="0" value={singleForm.deductions} onChange={(e) => setSingleForm({ ...singleForm, deductions: e.target.value })} placeholder="0.00" />
                            </label>
                            <div className="field">
                                <span>Net Salary</span>
                                <input readOnly value={money(singleNet)} aria-label="Net Salary" />
                            </div>
                        </div>
                    ) : (
                        <div style={{ display: "grid", gap: "12px" }}>
                            <div className="form-grid">
                                <label className="field">
                                    <span>Apply Basic Salary to All Employees</span>
                                    <input type="number" step="0.01" min="0" value={bulkBasicDefault} onChange={(e) => applyBulkDefault(e.target.value)} placeholder="e.g. 500.00" />
                                </label>
                                <div className="field">
                                    <span>Total Net Payroll</span>
                                    <input readOnly value={money(bulkTotalNet)} aria-label="Total Net Payroll" />
                                </div>
                            </div>

                            <div className="activity-kv-table-wrap">
                                <table className="activity-kv-table payroll-bulk-table">
                                    <thead>
                                        <tr>
                                            <th>Employee</th>
                                            <th>Basic</th>
                                            <th>Allowances</th>
                                            <th>Deductions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {bulkItems.map((item, idx) => (
                                            <tr key={item.employee_id}>
                                                <td>{item.label}</td>
                                                <td>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={item.basic_amount}
                                                        placeholder="0.00"
                                                        onChange={(e) =>
                                                            setBulkItems((prev) => prev.map((row, i) => (i === idx ? { ...row, basic_amount: e.target.value } : row)))
                                                        }
                                                    />
                                                </td>
                                                <td>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={item.allowances}
                                                        onChange={(e) =>
                                                            setBulkItems((prev) => prev.map((row, i) => (i === idx ? { ...row, allowances: e.target.value } : row)))
                                                        }
                                                    />
                                                </td>
                                                <td>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        min="0"
                                                        value={item.deductions}
                                                        onChange={(e) =>
                                                            setBulkItems((prev) => prev.map((row, i) => (i === idx ? { ...row, deductions: e.target.value } : row)))
                                                        }
                                                    />
                                                </td>
                                            </tr>
                                        ))}
                                        {!bulkItems.length && (
                                            <tr>
                                                <td colSpan={4} style={{ textAlign: "center" }}>No active employees found.</td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </form>
            </Modal>

            {/* Pay Salaries Modal: Single vs All tabs inside the modal */}
            <Modal
                open={payModalOpen}
                size="wide"
                title="Pay Employee Salaries"
                subtitle="Pay a single employee's salary record or pay all unpaid salaries in a period."
                onClose={() => setPayModalOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setPayModalOpen(false)}>Cancel</button>
                        <button type="submit" form="payroll-pay-form" className="btn btn-primary" disabled={saving}>
                            {saving ? "Posting…" : payTab === "single" ? "Pay Single Employee" : "Pay All Employees"}
                        </button>
                    </>
                }
            >
                <form id="payroll-pay-form" className="clean-form" onSubmit={submitPayment}>
                    <div className="activity-tabs" role="tablist" aria-label="Payment mode" style={{ marginBottom: "16px" }}>
                        <button type="button" role="tab" aria-selected={payTab === "single"} className={payTab === "single" ? "active" : ""} onClick={() => setPayTab("single")}>
                            <Icon name="user" size={15} />
                            <span>Single Employee</span>
                        </button>
                        <button type="button" role="tab" aria-selected={payTab === "all"} className={payTab === "all" ? "active" : ""} onClick={() => setPayTab("all")}>
                            <Icon name="users" size={15} />
                            <span>All Employees</span>
                        </button>
                    </div>

                    <div className="form-grid">
                        {payTab === "single" ? (
                            <label className="field full">
                                <span>Employee Salary Record *</span>
                                <SearchSelect value={payRecordId} choices={unpaidRecordChoices} onChange={setPayRecordId} placeholder="Select salary record" />
                            </label>
                        ) : (
                            <label className="field full">
                                <span>Payroll Period (Pays all unpaid employees) *</span>
                                <SearchSelect value={payPeriodId} choices={periodChoices} onChange={setPayPeriodId} placeholder="Select payroll period" />
                            </label>
                        )}
                        <label className="field">
                            <span>Payment Date *</span>
                            <DatePicker value={payForm.payment_date} onChange={(val) => setPayForm({ ...payForm, payment_date: val })} placeholder="Select payment date" ariaLabel="Payment Date" />
                        </label>
                        <label className="field">
                            <span>Payment Method *</span>
                            <SearchSelect value={payForm.payment_method_id} choices={methodChoices} onChange={(val) => setPayForm({ ...payForm, payment_method_id: val })} placeholder={methodChoices.length ? "Select payment method" : "No payment methods yet"} />
                        </label>
                        {!methodChoices.length && <p className="field full">Salaries are paid through your payment methods. {hasPermission("create payment methods") ? <Link to="/construction/payment-methods">Add a payment method</Link> : "Ask your administrator to add one."}</p>}
                        <label className="field full">
                            <span>Reference / Notes</span>
                            <input value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} placeholder="Optional payment reference" />
                        </label>
                    </div>
                </form>
            </Modal>
        </section>
    );
};

export default PayrollPage;
