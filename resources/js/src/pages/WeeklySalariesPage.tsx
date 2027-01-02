import AppLoader from "../components/AppLoader";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import DatePicker, { isoDate } from "../components/DatePicker";
import Icon from "../components/Icon";
import ModuleTabs, { ATTENDANCE_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import PayModal, { type PaymentFields } from "../components/PayModal";
import TableFilters, { type FilterValues } from "../components/TableFilters";
import { usePermission } from "../hooks/usePermission";
import { counted, money } from "../lib/constructionFigures";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { matchesSearch } from "../lib/search";
import axiosInstance from "../utils/axios";
import "./attendance.css";

type Row = {
    worker_id: number;
    project_id: number;
    engineer_id: number;
    name: string;
    phone: string | null;
    department: string | null;
    project: string;
    engineer: string;
    day_pay: string | null;
    days: Record<string, "present" | "absent" | null>;
    present: number;
    absent: number;
    /** Present days that could not be charged because the worker has no daily pay yet. */
    without_pay: number;
    total: number;
    paid: number;
    balance: number;
    /** Left unpaid in the weeks before this one. */
    earlier_balance: number;
};
type Week = { week_start: string; week_end: string; days: string[]; workers: Row[]; engineers: { project_id: number; engineer_id: number; left: number }[] };

const usd = (value: number) => money(value, "USD");
const local = (day: string) => new Date(`${day}T00:00:00`);
const dayName = (day: string) => local(day).toLocaleDateString("en-GB", { weekday: "short" });
const dayDate = (day: string) => local(day).toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
const shift = (day: string, days: number) => { const date = local(day); date.setDate(date.getDate() + days); return isoDate(date); };
const sum = (rows: Row[], key: "total" | "paid" | "balance") => rows.reduce((total, row) => total + row[key], 0);
const PAY_STATUS = [{ value: "unpaid", label: "Balance left" }, { value: "paid", label: "Fully paid" }, { value: "none", label: "Nothing earned" }];
const payStatus = (row: Row) => row.balance > 0 ? "unpaid" : row.total > 0 ? "paid" : "none";

/** One row is a worker on a project. */
const keyOf = (row: Row) => `${row.worker_id}-${row.project_id}`;
/** Salaries come out of the money of one engineer on one project. */
const moneyOf = (row: { engineer_id: number; project_id: number }) => `${row.engineer_id}-${row.project_id}`;

/** People → Weekly Salaries: the days each site worker was present, what that earned, and paying the balance out of the engineer's money. */
export default function WeeklySalariesPage() {
    const { hasPermission } = usePermission();
    const canPay = hasPermission("pay payroll");
    const today = isoDate(new Date());
    const [date, setDate] = useState(today);
    const [week, setWeek] = useState<Week | null>(null);
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [selected, setSelected] = useState<Set<string>>(new Set());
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

    const rows = week?.workers ?? [];
    const options = useMemo(() => {
        const of = (key: "project" | "engineer" | "department") => [...new Set((week?.workers ?? []).map((row) => row[key]).filter((name): name is string => !!name))].sort().map((name) => ({ value: name, label: name }));
        return { project: of("project"), engineer: of("engineer"), department: of("department") };
    }, [week]);
    const visible = rows.filter((row) => matchesSearch(search, [row.name, row.phone, row.department, row.engineer, row.project, row.day_pay, row.total, row.paid, row.balance])
        && (["project", "engineer", "department"] as const).every((key) => !filters[key] || row[key] === filters[key])
        && (!filters.pay || payStatus(row) === filters.pay));
    const payable = visible.filter((row) => row.balance > 0);
    const ticked = payable.filter((row) => selected.has(keyOf(row)));
    const toPay = ticked.length ? ticked : payable;
    const withoutPay = rows.filter((row) => row.without_pay > 0);
    const earlier = rows.filter((row) => row.earlier_balance > 0);

    // What is taken from each engineer's money, and what is left of it.
    const paidFrom = [...new Map(paying.map((row) => [moneyOf(row), row])).values()].map((row) => {
        const own = paying.filter((other) => moneyOf(other) === moneyOf(row));
        const total = paying.length === 1 ? Number(amount) || 0 : sum(own, "balance");
        return { row, total, left: week?.engineers.find((entry) => moneyOf(entry) === moneyOf(row))?.left ?? 0 };
    });

    const startPaying = (list: Row[]) => {
        setPaying(list);
        setAmount(list.length === 1 ? list[0].balance.toFixed(2) : "");
    };
    const pay = async (payment: PaymentFields) => {
        const { data } = await axiosInstance.post("/construction/weekly-salaries/payments", {
            ...payment,
            week_start: week?.week_start,
            workers: paying.map((row) => ({ worker_id: row.worker_id, project_id: row.project_id, amount: paying.length === 1 ? Number(amount) : row.balance })),
        });
        toast.success(data.message);
        setPaying([]);
        await load();
    };
    const exportTable = (format: ExportFormat) => {
        const figure = (value: number) => format === "xlsx" ? value : usd(value);
        return exportSheet(format, `Weekly Salaries ${week?.week_start} to ${week?.week_end}`, {
            headers: ["Worker", "Phone", "Department", "Engineer", "Project", "Daily pay", ...(week?.days ?? []).map((day) => `${dayName(day)} ${dayDate(day)}`), "Present", "Absent", "Total", "Paid", "Balance"],
            rows: visible.map((row) => [row.name, row.phone ?? "", row.department ?? "", row.engineer, row.project, row.day_pay ? figure(Number(row.day_pay)) : "",
                ...(week?.days ?? []).map((day) => row.days[day] === "present" ? "P" : row.days[day] === "absent" ? "A" : "-"), row.present, row.absent, figure(row.total), figure(row.paid), figure(row.balance)]),
        });
    };

    return <section className="construction-page construction-page--flat attendance-page">
        <PageHead title="Weekly Salaries" description="Every present day of a site worker earns the daily pay. Pay it at the end of the week, out of the engineer's money." onExport={(format) => void exportTable(format)} onRefresh={() => void load()}>
            {canPay && <button type="button" className="btn btn-primary" disabled={!toPay.length} onClick={() => startPaying(toPay)}><Icon name="wallet" size={16}/> {ticked.length ? `Pay Selected (${ticked.length})` : "Pay All"}</button>}
        </PageHead>
        <ModuleTabs tabs={ATTENDANCE_TABS}/>
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
        {withoutPay.length > 0 && <p className="attendance-note"><span>No daily pay is set for:</span> <b>{[...new Set(withoutPay.map((row) => row.name))].join(", ")}</b>. <Link to="/construction/site-workers">Set it in Site Workers</Link></p>}
        {earlier.length > 0 && <p className="attendance-note"><span>Still unpaid from earlier weeks:</span> <b>{earlier.map((row) => `${row.name} (${usd(row.earlier_balance)})`).join(", ")}</b>. <span>Open that week to pay it.</span></p>}
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" aria-label="Search workers"/></div>
                <div className="table-tools"><TableFilters selects={[
                    { key: "project", all: "All projects", options: options.project },
                    { key: "engineer", all: "All engineers", options: options.engineer },
                    { key: "department", all: "All departments", options: options.department },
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
                    {canPay && <th className="attendance-tick"><input type="checkbox" aria-label="Select everyone with a balance" disabled={!payable.length} checked={payable.length > 0 && ticked.length === payable.length} onChange={() => setSelected(ticked.length === payable.length ? new Set() : new Set(payable.map(keyOf)))}/></th>}
                    <th className="week-name">Worker</th><th>Engineer</th><th>Daily pay</th>
                    {(week?.days ?? []).map((day) => <th key={day} className="week-day">{dayName(day)}<small>{dayDate(day)}</small></th>)}
                    <th className="week-count">Present</th><th className="week-count">Absent</th><th className="week-money">Total</th><th className="week-money">Paid</th><th className="week-money">Balance</th>{canPay && <th className="week-action">Actions</th>}
                </tr></thead>
                <tbody>
                    {visible.map((row) => <tr key={keyOf(row)}>
                        {canPay && <td className="attendance-tick"><input type="checkbox" aria-label={`Select ${row.name}`} disabled={row.balance <= 0} checked={selected.has(keyOf(row))} onChange={() => setSelected((current) => { const next = new Set(current); if (!next.delete(keyOf(row))) next.add(keyOf(row)); return next; })}/></td>}
                        <td className="week-name"><b>{row.name}</b><small>{[row.department, row.phone].filter(Boolean).join(" · ")}</small></td>
                        <td>{row.engineer}<small>{row.project}</small></td>
                        <td>{row.day_pay ? usd(Number(row.day_pay)) : <span className="is-due">Not set</span>}</td>
                        {(week?.days ?? []).map((day) => <td key={day} className="week-day">{row.days[day]
                            ? <span className={`week-mark is-${row.days[day]}`} role="img" aria-label={row.days[day] === "present" ? "Present" : "Absent"} title={row.days[day] === "present" ? "Present" : "Absent"}><Icon name={row.days[day] === "present" ? "check" : "close"} size={13}/></span>
                            : <span className="week-none" title="Not taken">–</span>}</td>)}
                        <td className="week-count">{row.present}</td><td className="week-count">{row.absent}</td>
                        <td className="week-money">{usd(row.total)}</td><td className="week-money">{usd(row.paid)}</td>
                        <td className="week-money"><b className={row.balance > 0 ? "is-due" : ""}>{usd(row.balance)}</b></td>
                        {canPay && <td className="week-action">{row.balance > 0 ? <button type="button" className="btn btn-primary week-pay" onClick={() => startPaying([row])}>Pay</button> : row.total > 0 ? <span className="attendance-status is-present">Paid</span> : "—"}</td>}
                    </tr>)}
                    {!visible.length && <tr><td colSpan={18} className="attendance-empty">{loading ? <AppLoader size="table"/> : "No site workers have attendance in this week."}</td></tr>}
                </tbody>
                {visible.length > 0 && <tfoot><tr>
                    <td colSpan={(canPay ? 4 : 3) + (week?.days.length ?? 0)}>{`Total for ${counted(visible.length, "worker")}`}</td>
                    <td className="week-count">{visible.reduce((total, row) => total + row.present, 0)}</td><td className="week-count">{visible.reduce((total, row) => total + row.absent, 0)}</td>
                    <td className="week-money">{usd(sum(visible, "total"))}</td><td className="week-money">{usd(sum(visible, "paid"))}</td><td className="week-money">{usd(sum(visible, "balance"))}</td>{canPay && <td className="week-action"/>}
                </tr></tfoot>}
            </table></div>
        </div>
        <PayModal open={paying.length > 0} title={paying.length === 1 ? `Pay ${paying[0].name}` : `Pay ${paying.length} Workers`}
            subtitle={week ? `Week ${dayDate(week.week_start)} – ${dayDate(week.week_end)}` : undefined} submitLabel={paying.length === 1 ? "Pay Salary" : `Pay ${usd(sum(paying, "balance"))}`} onPay={pay} onClose={() => setPaying([])}>
            {paying.length === 1
                ? <label className="field full"><span>Amount (balance {usd(paying[0].balance)})<i>*</i></span><input type="number" required min="0.01" max={paying[0].balance} step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)}/></label>
                : <ul className="field full pay-list">{paying.map((row) => <li key={keyOf(row)}><span>{row.name}</span><b>{usd(row.balance)}</b></li>)}</ul>}
            <div className="field full pay-from">{paidFrom.map(({ row, total, left }) => <p key={moneyOf(row)} className={total > left ? "is-due" : undefined}><span>{`From the money of ${row.engineer} on ${row.project}`}</span><b>{`${usd(total)} of ${usd(left)}`}</b></p>)}
                {paidFrom.some(({ total, left }) => total > left) && <small>The engineer does not have enough left. Add the engineer's work in the project first, or pay less.</small>}</div>
        </PayModal>
    </section>;
}
