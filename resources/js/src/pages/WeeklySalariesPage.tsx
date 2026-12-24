import AppLoader from "../components/AppLoader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import DatePicker, { isoDate } from "../components/DatePicker";
import Icon from "../components/Icon";
import ModuleTabs, { ATTENDANCE_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import PayModal, { type PaymentFields } from "../components/PayModal";
import TableFilters, { type FilterValues } from "../components/TableFilters";
import { usePermission } from "../hooks/usePermission";
import { money } from "../lib/constructionFigures";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { matchesSearch } from "../lib/search";
import axiosInstance from "../utils/axios";
import { SALARY_TYPES, salaryTypeLabel } from "../utils/salaries";
import "./attendance.css";

type Row = {
    employee_id: number;
    name: string;
    phone: string | null;
    department: string | null;
    salary_type: string | null;
    salary_amount: string | null;
    day_rate: number | null;
    days: Record<string, "present" | "absent" | null>;
    present: number;
    absent: number;
    /** Present days that could not be charged because the employee has no salary yet. */
    without_salary: number;
    total: number;
    paid: number;
    balance: number;
    /** Left unpaid in the weeks before this one. */
    earlier_balance: number;
};
type Week = { week_start: string; week_end: string; days: string[]; employees: Row[] };

const usd = (value: number) => money(value, "USD");
const local = (day: string) => new Date(`${day}T00:00:00`);
const dayName = (day: string) => local(day).toLocaleDateString("en-GB", { weekday: "short" });
const dayDate = (day: string) => local(day).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
const shift = (day: string, days: number) => { const date = local(day); date.setDate(date.getDate() + days); return isoDate(date); };
const sum = (rows: Row[], key: "total" | "paid" | "balance") => rows.reduce((total, row) => total + row[key], 0);
const PAY_STATUS = [{ value: "unpaid", label: "Balance left" }, { value: "paid", label: "Fully paid" }, { value: "none", label: "Nothing earned" }];
const payStatus = (row: Row) => row.balance > 0 ? "unpaid" : row.total > 0 ? "paid" : "none";

/** People → Weekly Salaries: the days each employee was present, what that earned, and paying the balance. */
export default function WeeklySalariesPage() {
    const { hasPermission } = usePermission();
    const canPay = hasPermission("pay payroll");
    const today = isoDate(new Date());
    const [date, setDate] = useState(today);
    const [week, setWeek] = useState<Week | null>(null);
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [paying, setPaying] = useState<Row[]>([]);
    const [amount, setAmount] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const latest = useRef(0);

    const load = useCallback(async () => {
        const request = ++latest.current;
        setLoading(true);
        setError("");
        try {
            const { data } = await axiosInstance.get("/construction/weekly-salaries", { params: { date } });
            if (request !== latest.current) return;
            setWeek(data.data);
            setSelected(new Set());
        } catch (reason) {
            if (request !== latest.current) return;
            setWeek(null);
            setError((reason as { message?: string })?.message || "The week could not be loaded.");
        } finally {
            if (request === latest.current) setLoading(false);
        }
    }, [date]);
    useEffect(() => { void load(); }, [load]);

    const rows = week?.employees ?? [];
    const departments = useMemo(() => [...new Set((week?.employees ?? []).map((row) => row.department).filter((name): name is string => !!name))].sort().map((name) => ({ value: name, label: name })), [week]);
    const visible = rows.filter((row) => matchesSearch(search, [row.name, row.phone, row.department, salaryTypeLabel(row.salary_type), row.salary_amount, row.total, row.paid, row.balance])
        && (!filters.department || row.department === filters.department)
        && (!filters.salary_type || row.salary_type === filters.salary_type)
        && (!filters.pay || payStatus(row) === filters.pay));
    const payable = visible.filter((row) => row.balance > 0);
    const ticked = payable.filter((row) => selected.has(row.employee_id));
    const toPay = ticked.length ? ticked : payable;
    const withoutSalary = rows.filter((row) => row.without_salary > 0);
    const earlier = rows.filter((row) => row.earlier_balance > 0);

    const startPaying = (list: Row[]) => {
        setPaying(list);
        setAmount(list.length === 1 ? list[0].balance.toFixed(2) : "");
    };
    const pay = async (payment: PaymentFields) => {
        const { data } = await axiosInstance.post("/construction/weekly-salaries/payments", {
            ...payment,
            week_start: week?.week_start,
            employees: paying.map((row) => ({ employee_id: row.employee_id, amount: paying.length === 1 ? Number(amount) : row.balance })),
        });
        toast.success(data.message);
        setPaying([]);
        await load();
    };
    const exportTable = (format: ExportFormat) => {
        const figure = (value: number) => format === "xlsx" ? value : usd(value);
        return exportSheet(format, `Weekly Salaries ${week?.week_start} to ${week?.week_end}`, {
            headers: ["Employee", "Phone", "Salary type", "Salary", ...(week?.days ?? []).map((day) => `${dayName(day)} ${dayDate(day)}`), "Present", "Absent", "Total", "Paid", "Balance"],
            rows: visible.map((row) => [row.name, row.phone ?? "", salaryTypeLabel(row.salary_type), row.salary_amount ? figure(Number(row.salary_amount)) : "",
                ...(week?.days ?? []).map((day) => row.days[day] === "present" ? "P" : row.days[day] === "absent" ? "A" : "-"), row.present, row.absent, figure(row.total), figure(row.paid), figure(row.balance)]),
        });
    };

    return <section className="construction-page construction-page--flat attendance-page">
        <PageHead title="Weekly Salaries" description="Every present day is charged. Pay the balance at the end of the week." onExport={(format) => void exportTable(format)} onRefresh={() => void load()}>
            {canPay && <button type="button" className="btn btn-primary" disabled={!toPay.length} onClick={() => startPaying(toPay)}><Icon name="wallet" size={16}/> {ticked.length ? `Pay Selected (${ticked.length})` : "Pay All"}</button>}
        </PageHead>
        <ModuleTabs tabs={ATTENDANCE_TABS}/>
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
        {withoutSalary.length > 0 && <p className="attendance-note">No salary entered for {withoutSalary.map((row) => row.name).join(", ")}. Add it on the employee form and the days they were present will be charged.</p>}
        {earlier.length > 0 && <p className="attendance-note">Still unpaid from earlier weeks: {earlier.map((row) => `${row.name} (${usd(row.earlier_balance)})`).join(", ")}. Open that week to pay it.</p>}
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" aria-label="Search employees"/></div>
                <div className="table-tools"><TableFilters selects={[
                    { key: "department", all: "All departments", options: departments },
                    { key: "salary_type", all: "All salary types", options: SALARY_TYPES },
                    { key: "pay", all: "All balances", options: PAY_STATUS },
                ]} values={filters} onChange={setFilters}>
                    <div className="week-pick" role="group" aria-label="Week">
                        <button type="button" aria-label="Previous week" onClick={() => setDate(shift(week?.week_start ?? date, -7))}>‹</button>
                        <b>{week ? `${dayDate(week.week_start)} – ${dayDate(week.week_end)} ${week.week_end.slice(0, 4)}` : "—"}</b>
                        <button type="button" aria-label="Next week" disabled={!week || week.week_end >= today} onClick={() => setDate(shift(week?.week_start ?? date, 7))}>›</button>
                    </div>
                    <div className="table-filter-dates"><DatePicker value={date} max={today} onChange={(value) => setDate(value || today)} placeholder="Go to the week of" ariaLabel="Go to the week of"/></div>
                </TableFilters></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table week-table">
                <thead><tr>
                    {canPay && <th className="attendance-tick"><input type="checkbox" aria-label="Select everyone with a balance" disabled={!payable.length} checked={payable.length > 0 && ticked.length === payable.length} onChange={() => setSelected(ticked.length === payable.length ? new Set() : new Set(payable.map((row) => row.employee_id)))}/></th>}
                    <th className="week-name">Employee</th><th>Phone</th><th>Salary</th>
                    {(week?.days ?? []).map((day) => <th key={day} className="week-day">{dayName(day)}<small>{dayDate(day)}</small></th>)}
                    <th className="week-count">Present</th><th className="week-count">Absent</th><th className="week-money">Total</th><th className="week-money">Paid</th><th className="week-money">Balance</th>{canPay && <th className="week-action">Actions</th>}
                </tr></thead>
                <tbody>
                    {visible.map((row) => <tr key={row.employee_id}>
                        {canPay && <td className="attendance-tick"><input type="checkbox" aria-label={`Select ${row.name}`} disabled={row.balance <= 0} checked={selected.has(row.employee_id)} onChange={() => setSelected((current) => { const next = new Set(current); if (!next.delete(row.employee_id)) next.add(row.employee_id); return next; })}/></td>}
                        <td className="week-name"><b>{row.name}</b></td>
                        <td>{row.phone || "—"}</td>
                        <td>{row.salary_amount ? <>{usd(Number(row.salary_amount))}<small className="week-sub">{salaryTypeLabel(row.salary_type)}</small></> : "Not set"}</td>
                        {(week?.days ?? []).map((day) => <td key={day} className="week-day">{row.days[day]
                            ? <span className={`week-mark is-${row.days[day]}`} role="img" aria-label={row.days[day] === "present" ? "Present" : "Absent"} title={row.days[day] === "present" ? "Present" : "Absent"}><Icon name={row.days[day] === "present" ? "check" : "close"} size={13}/></span>
                            : <span className="week-none" title="Not taken">–</span>}</td>)}
                        <td className="week-count">{row.present}</td><td className="week-count">{row.absent}</td>
                        <td className="week-money">{usd(row.total)}</td><td className="week-money">{usd(row.paid)}</td>
                        <td className="week-money"><b className={row.balance > 0 ? "is-due" : ""}>{usd(row.balance)}</b></td>
                        {canPay && <td className="week-action">{row.balance > 0 ? <button type="button" className="btn btn-primary week-pay" onClick={() => startPaying([row])}>Pay</button> : row.total > 0 ? <span className="attendance-status is-present">Paid</span> : "—"}</td>}
                    </tr>)}
                    {!visible.length && <tr><td colSpan={18} className="attendance-empty">{loading ? <AppLoader size="table"/> : "No employees found."}</td></tr>}
                </tbody>
                {visible.length > 0 && <tfoot><tr>
                    <td colSpan={(canPay ? 4 : 3) + (week?.days.length ?? 0)}>Total for {visible.length} employee{visible.length === 1 ? "" : "s"}</td>
                    <td className="week-count">{visible.reduce((total, row) => total + row.present, 0)}</td><td className="week-count">{visible.reduce((total, row) => total + row.absent, 0)}</td>
                    <td className="week-money">{usd(sum(visible, "total"))}</td><td className="week-money">{usd(sum(visible, "paid"))}</td><td className="week-money">{usd(sum(visible, "balance"))}</td>{canPay && <td className="week-action"/>}
                </tr></tfoot>}
            </table></div>
        </div>
        <PayModal open={paying.length > 0} title={paying.length === 1 ? `Pay ${paying[0].name}` : `Pay ${paying.length} Employees`}
            subtitle={week ? `Week ${dayDate(week.week_start)} – ${dayDate(week.week_end)}` : undefined} submitLabel={paying.length === 1 ? "Pay Salary" : `Pay ${usd(sum(paying, "balance"))}`} onPay={pay} onClose={() => setPaying([])}>
            {paying.length === 1
                ? <label className="field full"><span>Amount (balance {usd(paying[0].balance)})<i>*</i></span><input type="number" required min="0.01" max={paying[0].balance} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)}/></label>
                : <ul className="field full pay-list">{paying.map((row) => <li key={row.employee_id}><span>{row.name}</span><b>{usd(row.balance)}</b></li>)}</ul>}
        </PayModal>
    </section>;
}
