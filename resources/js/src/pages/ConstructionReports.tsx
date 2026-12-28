import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import AppLoader from "../components/AppLoader";
import DatePicker from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import PageHead from "../components/PageHead";
import StatusBadge from "../components/StatusBadge";
import TableEntries from "../components/TableEntries";
import TablePages from "../components/TablePages";
import { usePermission } from "../hooks/usePermission";
import { counted, currencySign, money, percent, statusLabel } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import { matchesSearch } from "../lib/search";
import { exportSheet, type Cell, type ExportFormat } from "../lib/spreadsheet";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import "./construction-reports.css";

type Report = "profit-loss" | "projects" | "employees" | "payroll";
type Sum = { amount: number; periods: Record<string, number> };
type Statement = { currency_code: string; lines: ({ kind: string; label: string } & Sum)[]; income: Sum; costs: Sum; profit: Sum };
type ProfitLoss = { periods: string[]; statements: Statement[]; projects: { id: number; name: string }[] };
type Figures = { received_amount: number; workers: number; materials: number; rentals: number; expenses: number; salaries: number; spent_amount: number; profit_amount: number };
type ProjectRow = Figures & { id: number; reference: string | null; name: string; status: string; client_name: string | null; manager: string | null; currency_code: string; contract_amount: number; to_receive_amount: number; spent_ever_amount: number; other_currency: boolean };
type EmployeeRow = { id: number; employee_no: string; name: string; department: string | null; title: string | null; status: string; salary_type?: string | null; salary_amount?: number | string | null; days_worked: number; days_absent: number; projects: string[]; earned: number | null; paid: number | null; owed_now: number | null };
type SalaryRow = { key: string; type: "weekly" | "monthly"; employee_no: string | null; name: string; department: string | null; period: string | null; start_date: string; end_date: string; days: number | null; earned: number; paid: number; balance: number; status: string; paid_on: string | null };

/** One column describes the table, its total and the exported file. */
type Column<T> = {
    header: string;
    value: (row: T) => Cell;
    render?: (row: T) => ReactNode;
    /** Money in this currency. */
    currency?: (row: T) => string;
    total?: boolean;
    signed?: boolean;
};

const REPORTS: { key: Report; label: string; icon: IconName }[] = [
    { key: "profit-loss", label: "Profit & Loss", icon: "chart" },
    { key: "projects", label: "Projects", icon: "building" },
    { key: "employees", label: "Employees", icon: "users" },
    { key: "payroll", label: "Payroll", icon: "wallet" },
];

const DATES = [["", "All dates"], ["today", "Today"], ["week", "This week"], ["month", "This month"], ["last_month", "Last month"], ["year", "This year"], ["day", "One date"], ["range", "Between dates"]];

const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
/** First and last day of a choice in the date list. */
const datesOf = (choice: string): [string, string] => {
    const now = new Date();
    const day = (year: number, month: number, date: number) => iso(new Date(year, month, date));
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
    // The work week starts on Saturday.
    const saturday = d - (now.getDay() + 1) % 7;
    switch (choice) {
        case "today": case "day": return [iso(now), iso(now)];
        case "week": return [day(y, m, saturday), day(y, m, saturday + 6)];
        case "month": return [day(y, m, 1), day(y, m + 1, 0)];
        case "last_month": return [day(y, m - 1, 1), day(y, m, 0)];
        case "year": return [day(y, 0, 1), day(y, 11, 31)];
        case "range": return [day(y, m, 1), iso(now)];
        default: return ["", ""];
    }
};

const tone = (amount: number) => amount < 0 ? "cr-loss" : amount > 0 ? "cr-gain" : "";
const round = (value: number) => Math.round(value * 100) / 100;
const periodText = (period: string) => !period ? "No date" : period.length === 4 ? period : new Date(`${period}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });

/** Amounts added up per currency; different currencies are never added together. */
const totalsOf = <T,>(rows: T[], column: Column<T>): [string, number][] => {
    const totals = new Map<string, number>();
    rows.forEach(row => {
        const key = column.currency?.(row) ?? "";
        totals.set(key, round((totals.get(key) ?? 0) + Number(column.value(row) || 0)));
    });
    return [...totals];
};
const amountText = (value: Cell, currency?: string) => currency ? money(Number(value), currency) : String(value);

const COSTS: [string, keyof Figures][] = [["Engineers' work", "workers"], ["Materials", "materials"], ["Rentals", "rentals"], ["Expenses", "expenses"], ["Salaries", "salaries"]];
const usedOf = (row: ProjectRow) => row.contract_amount > 0 ? row.spent_ever_amount / row.contract_amount * 100 : null;

/** A bar as long as its share, with the figure beside it. */
const Share = ({ value, text, over }: { value: number; text: string; over?: boolean }) => <span className="cr-share"><i><b className={over ? "is-over" : undefined} style={{ width: `${Math.min(100, Math.max(value > 0 ? 2 : 0, value))}%` }}/></i><span>{text}</span></span>;

const projectCurrency = (row: ProjectRow) => row.currency_code;
const PROJECT_COLUMNS: Column<ProjectRow>[] = [
    { header: "Project", value: row => row.name, render: row => <div className="cr-project"><b>{row.id ? <Link to={`/construction/projects/${row.id}`}>{row.name}</Link> : row.name}</b><small>{row.id ? [row.client_name, statusLabel(row.status)].filter(Boolean).join(" · ") : "Office expenses and salaries"}</small></div> },
    { header: "Contract", value: row => row.id ? row.contract_amount : "", currency: projectCurrency, total: true },
    { header: "Received", value: row => row.received_amount, currency: projectCurrency, total: true },
    { header: "Still to receive", value: row => row.id ? row.to_receive_amount : "", currency: projectCurrency, total: true },
    { header: "Spent", value: row => row.spent_amount, currency: projectCurrency, total: true },
    { header: "Profit now", value: row => row.profit_amount, currency: projectCurrency, total: true, signed: true },
    { header: "Contract used", value: row => percent(usedOf(row)), render: row => usedOf(row) === null ? "—" : <Share value={usedOf(row)!} text={percent(usedOf(row))} over={usedOf(row)! > 100}/> },
];
/** Only in the exported file; on the page they open under the project. */
const PROJECT_COST_COLUMNS: Column<ProjectRow>[] = COSTS.map(([header, key]) => ({ header, value: row => row[key], currency: projectCurrency }));

const usd = () => "USD";
const person = (row: { name: string; employee_no: string | null; department: string | null }) => <div className="cr-project"><b>{row.name}</b><small>{[row.employee_no, row.department].filter(Boolean).join(" · ")}</small></div>;
const salaryOf = (row: EmployeeRow) => row.salary_type && Number(row.salary_amount) > 0 ? `${money(Number(row.salary_amount), "USD")} / ${{ daily: "day", weekly: "week", monthly: "month" }[row.salary_type] ?? row.salary_type}` : "";
const EMPLOYEE_COLUMNS: Column<EmployeeRow>[] = [
    { header: "Employee", value: row => row.name, render: person },
    { header: "Title", value: row => row.title ?? "" },
    { header: "Worked on", value: row => row.projects.join(", ") },
    { header: "Days worked", value: row => row.days_worked, total: true },
    { header: "Days absent", value: row => row.days_absent, total: true },
];
const EMPLOYEE_MONEY: Column<EmployeeRow>[] = [
    { header: "Salary", value: row => salaryOf(row) || "Not set", render: row => salaryOf(row) || <span className="cr-missing">Not set</span> },
    { header: "Earned", value: row => row.earned ?? 0, currency: usd, total: true },
    { header: "Paid", value: row => row.paid ?? 0, currency: usd, total: true },
    { header: "Owed now", value: row => row.owed_now ?? 0, currency: usd, total: true },
];

const SALARY_COLUMNS: Column<SalaryRow>[] = [
    { header: "Employee", value: row => row.name, render: person },
    { header: "Period", value: row => `${row.period ?? "Week"}: ${dateText(row.start_date)} – ${dateText(row.end_date)}`, render: row => <div className="cr-project"><b>{row.period ?? "Week"}</b><small>{dateText(row.start_date)} – {dateText(row.end_date)}</small></div> },
    { header: "Days worked", value: row => row.days ?? "", total: true },
    { header: "Earned", value: row => row.earned, currency: usd, total: true },
    { header: "Paid", value: row => row.paid, currency: usd, total: true },
    { header: "Still owed", value: row => row.balance, currency: usd, total: true },
    { header: "Last payment", value: row => dateText(row.paid_on) },
    { header: "Status", value: row => statusLabel(row.status), render: row => <StatusBadge value={row.status.replace(/_/g, " ")}/> },
];

type Figure = { label: string; totals: [string, number][]; signed?: boolean; note?: string; plain?: boolean };

/** The answer of the report in a few figures, above its details. */
function Figures({ figures }: { figures: Figure[] }) {
    return <div className="cr-figures">{figures.map(({ label, totals, signed, note, plain }) => <div key={label}>
        <span>{label}</span>
        {(totals.length ? totals : [["USD", 0] as [string, number]]).map(([currency, amount]) => <strong key={currency} className={signed ? tone(amount) : undefined}>{plain ? amount.toLocaleString("en-US") : money(amount, currency || "USD")}</strong>)}
        {note && <small>{note}</small>}
    </div>)}</div>;
}
const figureOf = <T,>(label: string, rows: T[], column: Column<T>, extra: Partial<Figure> = {}): Figure => ({ label, totals: totalsOf(rows, column), signed: column.signed, ...extra });

const optionsOf = (values: (string | null)[]) => [...new Set(values.filter((value): value is string => !!value))].sort().map(value => ({ value, label: value }));
const statusOptions = (values: string[]) => [...new Set(values)].map(value => ({ value, label: statusLabel(value) }));

/** The table of one report, with a total under every figure. */
function ReportTable<T>({ rows, columns, rowKey, detail }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string | number; /** Opens under the row; null when a row has nothing more to show. */ detail?: (row: T) => ReactNode }) {
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(25);
    const [opened, setOpened] = useState<Set<string | number>>(new Set());
    const toggle = (key: string | number) => setOpened(current => { const next = new Set(current); if (!next.delete(key)) next.add(key); return next; });
    useEffect(() => { setPage(1); }, [rows, perPage]);
    const numeric = (column: Column<T>) => column.total ? "cr-num" : undefined;
    return <>
        <div className="table-wrap"><table className="table">
            <thead><tr>{columns.map(column => <th key={column.header} className={numeric(column)}>{column.header}</th>)}</tr></thead>
            <tbody>{rows.slice((page - 1) * perPage, page * perPage).map(row => { const key = rowKey(row); const more = detail?.(row); return <Fragment key={key}><tr>
                {columns.map((column, index) => {
                    const value = column.value(row);
                    return <td key={column.header} className={`${numeric(column) ?? ""} ${column.signed ? tone(Number(value)) : ""}`}>
                        {index === 0 && detail && <button type="button" className={`cr-open ${opened.has(key) ? "is-open" : ""}`} disabled={!more} aria-expanded={opened.has(key)} aria-label={`Costs of ${value}`} onClick={() => toggle(key)}><Icon name="chevron" size={14}/></button>}
                        {column.render ? column.render(row) : value === "" || value === null ? "—" : amountText(value, column.currency?.(row))}
                    </td>;
                })}
            </tr>{more && opened.has(key) && <tr className="cr-detail"><td colSpan={columns.length}>{more}</td></tr>}</Fragment>; })}</tbody>
            <tfoot className="cr-tfoot"><tr>{columns.map((column, index) => {
                const totals = column.total ? totalsOf(rows, column) : [];
                return <td key={column.header} className={`${numeric(column) ?? ""} ${column.signed && totals.length === 1 ? tone(totals[0][1]) : ""}`}>
                    {index === 0 ? "Total" : totals.map(([currency, amount]) => <div key={currency}>{amountText(amount, currency)}</div>)}
                </td>;
            })}</tr></tfoot>
        </table></div>
        <div className="cr-pages">
            <TableEntries page={page} perPage={perPage} total={rows.length} onPerPage={setPerPage}/>
            <TablePages page={page} pages={Math.ceil(rows.length / perPage)} onPage={setPage}/>
        </div>
    </>;
}

const costLines = (statement: Statement) => statement.lines.filter(line => line.kind !== "revenue").sort((a, b) => b.amount - a.amount);
const costShare = (statement: Statement, amount: number) => statement.costs.amount > 0 ? amount / statement.costs.amount * 100 : 0;

/** What the money went to, the biggest first. */
function CostTable({ statement }: { statement: Statement }) {
    const lines = costLines(statement);
    return <div className="cr-table-card">
        <div className="cr-table-head"><h2>Where the money went</h2>{statement.currency_code !== "USD" && <span className="construction-muted">{statement.currency_code}</span>}</div>
        {!lines.length ? <p className="construction-muted cr-empty">No costs in these dates.</p> : <div className="table-wrap"><table className="table">
            <thead><tr><th>Cost</th><th>Share of all costs</th><th className="cr-num">Amount</th></tr></thead>
            <tbody>{lines.map(line => <tr key={`${line.kind}-${line.label}`}>
                <td>{line.label}</td>
                <td><Share value={costShare(statement, line.amount)} text={percent(costShare(statement, line.amount))}/></td>
                <td className="cr-num">{money(line.amount, statement.currency_code)}</td>
            </tr>)}</tbody>
            <tfoot className="cr-tfoot"><tr><td>Total costs</td><td/><td className="cr-num">{money(statement.costs.amount, statement.currency_code)}</td></tr></tfoot>
        </table></div>}
    </div>;
}

/** Money received, costs and what was left, month after month (year after year for long periods). */
function MonthTable({ statement, periods }: { statement: Statement; periods: string[] }) {
    const cells = (income: number, costs: number, profit: number) => <>
        <td className="cr-num">{money(income, statement.currency_code)}</td>
        <td className="cr-num">{money(costs, statement.currency_code)}</td>
        <td className={`cr-num ${tone(profit)}`}>{money(profit, statement.currency_code)}</td>
    </>;
    return <div className="cr-table-card">
        <div className="cr-table-head"><h2>{periods[0]?.length === 4 ? "Year by year" : "Month by month"}</h2></div>
        <div className="table-wrap"><table className="table">
            <thead><tr><th>{periods[0]?.length === 4 ? "Year" : "Month"}</th><th className="cr-num">Received</th><th className="cr-num">Costs</th><th className="cr-num">Profit or loss</th></tr></thead>
            <tbody>{[...periods].reverse().map(period => <tr key={period}><td>{periodText(period)}</td>{cells(statement.income.periods[period] ?? 0, statement.costs.periods[period] ?? 0, statement.profit.periods[period] ?? 0)}</tr>)}</tbody>
            <tfoot className="cr-tfoot"><tr><td>Total</td>{cells(statement.income.amount, statement.costs.amount, statement.profit.amount)}</tr></tfoot>
        </table></div>
    </div>;
}

export default function ConstructionReports() {
    const { hasPermission } = usePermission();
    const seesSalaries = hasPermission("edit employees") || hasPermission("view payroll periods");
    const seesMoney = seesSalaries && hasPermission("view revenues") && hasPermission("view construction expenses");
    const allowed: Record<Report, boolean> = { "profit-loss": seesMoney, projects: seesMoney, employees: hasPermission("view employees"), payroll: seesSalaries };
    const reports = REPORTS.filter(entry => allowed[entry.key]);

    const [chosen, setChosen] = useState<Report | null>(null);
    const report = chosen ?? reports[0]?.key;
    const [loaded, setLoaded] = useState<{ url: string; data: unknown } | null>(null);
    const [error, setError] = useState("");
    // The dates stay when another report is opened; the other filters belong to one report.
    const [dateChoice, setDateChoice] = useState("");
    const [[from, to], setDates] = useState<[string, string]>(["", ""]);
    const [search, setSearch] = useState("");
    const [picked, setPicked] = useState<Record<string, string>>({});

    const query = new URLSearchParams();
    if (from) query.set("date_from", from);
    if (to) query.set("date_to", to);
    if (report === "profit-loss" && picked.project) query.set("project_id", picked.project);
    const url = report ? `/construction/reports/${report}?${query}` : "";

    useEffect(() => {
        if (!url) return;
        let active = true;
        setError("");
        axiosInstance.get(url)
            .then(response => { if (active) setLoaded({ url, data: response.data.data }); })
            .catch(requestError => { if (active) setError(apiError(requestError)); });
        return () => { active = false; };
    }, [url]);

    const data = loaded?.url === url ? loaded.data : null;
    // The filter lists keep their choices while the next dates load.
    const latest = loaded?.url.startsWith(`/construction/reports/${report}?`) ? loaded.data : null;
    const profitLoss = report === "profit-loss" ? data as ProfitLoss | null : null;
    const projectData = report === "projects" ? latest as { projects: ProjectRow[]; company_costs: (Figures & { currency_code: string })[] } | null : null;
    const employeeData = report === "employees" ? latest as { salaries_visible: boolean; employees: EmployeeRow[] } | null : null;
    const salaryData = report === "payroll" ? latest as { salaries: SalaryRow[] } | null : null;

    const projectRows = useMemo(() => {
        const rows = (projectData?.projects ?? []).filter(row => (!picked.status || row.status === picked.status) && (!picked.client || row.client_name === picked.client)
            && matchesSearch(search, [row.reference, row.name, row.client_name, row.manager, row.status]));
        // Company costs belong to no project, so they are only added when every project is shown.
        const company = search.trim() || picked.status || picked.client ? [] : projectData?.company_costs ?? [];
        return [...rows, ...company.map((cost): ProjectRow => ({ ...cost, id: 0, reference: null, name: "Company costs (no project)", status: "", client_name: null, manager: null, contract_amount: 0, to_receive_amount: 0, spent_ever_amount: 0, other_currency: false }))]
            .sort((a, b) => b.spent_amount + b.received_amount - a.spent_amount - a.received_amount);
    }, [projectData, picked, search]);
    const active = (row: EmployeeRow) => row.days_worked + row.days_absent > 0 || !!row.earned || !!row.paid || !!row.owed_now;
    const employeeRows = useMemo(() => (employeeData?.employees ?? []).filter(row => (picked.show === "all" || active(row)) && (!picked.department || row.department === picked.department)
        && (!picked.project || row.projects.includes(picked.project)) && matchesSearch(search, [row.employee_no, row.name, row.department, row.title, ...row.projects])), [employeeData, picked, search]);
    const salaryRows = useMemo(() => (salaryData?.salaries ?? []).filter(row => (!picked.status || row.status === picked.status) && (!picked.department || row.department === picked.department)
        && (!picked.type || row.type === picked.type) && matchesSearch(search, [row.employee_no, row.name, row.department, row.period])), [salaryData, picked, search]);
    const employeeColumns = employeeData?.salaries_visible ? [...EMPLOYEE_COLUMNS, ...EMPLOYEE_MONEY] : EMPLOYEE_COLUMNS;

    if (!report) return <section className="construction-page construction-page--flat cr-page"><PageHead title="Reports"/><p className="construction-muted">You do not have permission to open any report.</p></section>;

    const projectChoices = (report === "profit-loss" ? latest as ProfitLoss | null : null)?.projects ?? [];
    const selects: { key: string; all: string; options: { value: string; label: string }[] }[] = {
        "profit-loss": [{ key: "project", all: "All projects", options: [...projectChoices.map(project => ({ value: String(project.id), label: project.name })), { value: "none", label: "No project (company costs)" }] }],
        projects: [
            { key: "client", all: "All clients", options: optionsOf((projectData?.projects ?? []).map(row => row.client_name)) },
            { key: "status", all: "All statuses", options: statusOptions((projectData?.projects ?? []).map(row => row.status)) },
        ],
        employees: [
            { key: "department", all: "All departments", options: optionsOf((employeeData?.employees ?? []).map(row => row.department)) },
            { key: "project", all: "All projects", options: optionsOf((employeeData?.employees ?? []).flatMap(row => row.projects)) },
            { key: "show", all: "With attendance", options: [{ value: "all", label: "All employees" }] },
        ],
        payroll: [
            { key: "department", all: "All departments", options: optionsOf((salaryData?.salaries ?? []).map(row => row.department)) },
            { key: "type", all: "Weekly and monthly", options: [{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }] },
            { key: "status", all: "All statuses", options: [{ value: "paid", label: "Paid" }, { value: "partially_paid", label: "Partially Paid" }, { value: "unpaid", label: "Unpaid" }] },
        ],
    }[report];

    const label = REPORTS.find(entry => entry.key === report)!.label;
    const days = !from && !to ? "" : from === to ? dateText(from) : `${from ? dateText(from) : "…"} – ${to ? dateText(to) : "…"}`;
    const filtered = !!(search || dateChoice || Object.values(picked).some(Boolean));

    const open = (next: Report) => {
        setChosen(next);
        setSearch("");
        setPicked({});
    };
    const clear = () => {
        setSearch("");
        setPicked({});
        setDateChoice("");
        setDates(["", ""]);
    };

    const handleExport = (format: ExportFormat) => {
        const amount = (value: Cell, currency?: string): Cell => value === "" || value === null ? "" : currency && format !== "xlsx" ? money(Number(value), currency) : value;
        const sheet = <T,>(rows: T[], columns: Column<T>[], currencyOf?: (row: T) => string) => ({
            headers: [...(currencyOf ? ["Currency"] : []), ...columns.map(column => column.header)],
            rows: rows.map(row => [...(currencyOf ? [currencySign(currencyOf(row))] : []), ...columns.map(column => amount(column.value(row), column.currency?.(row)))]),
        });
        const months = profitLoss && profitLoss.periods.length > 1 ? profitLoss.periods : [];
        void exportSheet(format, `${label} report`, report === "projects" ? sheet(projectRows, [...PROJECT_COLUMNS, ...PROJECT_COST_COLUMNS], row => row.currency_code)
            : report === "employees" ? sheet(employeeRows, employeeColumns)
            : report === "payroll" ? sheet(salaryRows, SALARY_COLUMNS)
            : {
                headers: ["Currency", "Profit & Loss", ...months.map(periodText), "Total"],
                rows: (profitLoss?.statements ?? []).flatMap(statement => ([
                    ["Money received", statement.income], ...costLines(statement).map(line => [line.label, line] as const), ["Costs", statement.costs], [statement.profit.amount < 0 ? "Loss" : "Profit", statement.profit],
                ] as [string, Sum][]).map(([name, sum]) => [currencySign(statement.currency_code), name, ...[...months.map(period => sum.periods[period] ?? 0), sum.amount].map(value => amount(value, statement.currency_code))])),
            }, days || "All dates");
    };

    const column = <T,>(columns: Column<T>[], header: string) => columns.find(entry => entry.header === header)!;
    const statements = profitLoss?.statements ?? [];
    const owing = (rows: { balance: number; employee_no: string | null; name: string }[]) => new Set(rows.filter(row => row.balance > 0).map(row => row.employee_no ?? row.name)).size;
    const unpriced = employeeData?.salaries_visible ? employeeRows.filter(row => row.days_worked > 0 && !row.earned && !salaryOf(row)).length : 0;
    const hidden = report === "employees" && picked.show !== "all" ? (employeeData?.employees ?? []).filter(row => !active(row)).length : 0;
    const figures: Figure[] = report === "profit-loss" ? [
        { label: "Money received", totals: statements.map(row => [row.currency_code, row.income.amount]), note: "Received from customers" },
        { label: "Costs", totals: statements.map(row => [row.currency_code, row.costs.amount]), note: "Also what is not paid yet" },
        { label: statements.length === 1 && statements[0].profit.amount < 0 ? "Loss" : "Profit", totals: statements.map(row => [row.currency_code, row.profit.amount]), signed: true, note: "Received − costs" },
    ] : report === "projects" ? [
        figureOf("Contracts", projectRows, column(PROJECT_COLUMNS, "Contract"), { note: counted(projectRows.filter(row => row.id).length, "project") }),
        figureOf("Received", projectRows, column(PROJECT_COLUMNS, "Received")),
        figureOf("Spent", projectRows, column(PROJECT_COLUMNS, "Spent")),
        figureOf("Profit now", projectRows, column(PROJECT_COLUMNS, "Profit now"), { note: "Received − spent" }),
    ] : report === "employees" ? [
        { label: "Employees", totals: [["", employeeRows.length]], plain: true },
        figureOf("Days worked", employeeRows, column(EMPLOYEE_COLUMNS, "Days worked"), { plain: true, note: `${employeeRows.reduce((sum, row) => sum + row.days_absent, 0)} days absent` }),
        ...(employeeData?.salaries_visible ? [
            figureOf("Earned", employeeRows, EMPLOYEE_MONEY[1]),
            figureOf("Owed now", employeeRows, EMPLOYEE_MONEY[3], { note: "Unpaid until today, in all dates" }),
        ] : []),
    ] : [
        figureOf("Earned", salaryRows, column(SALARY_COLUMNS, "Earned")),
        figureOf("Paid", salaryRows, column(SALARY_COLUMNS, "Paid")),
        figureOf("Still owed", salaryRows, column(SALARY_COLUMNS, "Still owed"), { note: `to ${counted(owing(salaryRows), "employee")}` }),
    ];
    const costsOf = (row: ProjectRow) => {
        const costs = COSTS.filter(([, key]) => row[key]);
        return costs.length ? <ul className="cr-costs">{costs.map(([name, key]) => <li key={key}><span>{name}</span><b>{money(row[key], row.currency_code)}</b></li>)}</ul> : null;
    };
    const empty = report === "profit-loss" ? !statements.length : report === "projects" ? !projectRows.length : report === "employees" ? !employeeRows.length : !salaryRows.length;
    const emptyText = report === "payroll" ? "No salaries in these dates. A salary shows here after attendance is marked for an employee who has a salary, or after a monthly salary is charged."
        : report === "employees" ? "No attendance in these dates. Mark attendance, or choose All employees."
        : "Nothing is recorded for these filters.";

    return <section className="construction-page construction-page--flat cr-page">
        <PageHead title="Reports" description="Choose a report, then the dates." onExport={data && !error ? handleExport : undefined}/>

        <nav className="cr-tabs" aria-label="Report types">
            {reports.map(entry => <button key={entry.key} type="button" className={`cr-tab ${entry.key === report ? "is-active" : ""}`} aria-pressed={entry.key === report} onClick={() => open(entry.key)}>
                <Icon name={entry.icon} size={15}/><span>{entry.label}</span>
            </button>)}
        </nav>

        <div className="cr-toolbar">
            {report !== "profit-loss" && <input type="search" className="cr-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search reports"/>}
            {selects.map(({ key, all, options }) => <select key={key} aria-label={all} value={picked[key] ?? ""} onChange={event => setPicked({ ...picked, [key]: event.target.value })}>
                <option value="">{all}</option>
                {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>)}
            <select aria-label="Date" value={dateChoice} onChange={event => { setDateChoice(event.target.value); setDates(datesOf(event.target.value)); }}>
                {DATES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
            {dateChoice === "day" && <DatePicker value={from} onChange={value => setDates([value, value])} placeholder="Date" ariaLabel="Date"/>}
            {dateChoice === "range" && <>
                <DatePicker value={from} max={to || undefined} onChange={value => setDates([value, to])} placeholder="From" ariaLabel="From Date"/>
                <DatePicker value={to} min={from || undefined} onChange={value => setDates([from, value])} placeholder="To" ariaLabel="To Date"/>
            </>}
            {filtered && <button type="button" className="cr-clear" onClick={clear} title="Clear" aria-label="Clear"><Icon name="close" size={14}/></button>}
        </div>

        {error ? <div role="alert" className="alert alert-danger">{error}</div> : !data ? <AppLoader size="table"/> : empty ? <div className="cr-table-card"><p className="construction-muted cr-empty">{emptyText}</p></div> : <>
            <Figures figures={figures}/>
            {report === "profit-loss" && statements.every(row => !row.income.amount) && <p className="cr-hint">No money received is registered in these dates, so only costs show. <Link to="/construction/revenues">Register money received</Link></p>}
            {report === "profit-loss" ? statements.map(statement => <div key={statement.currency_code} className={profitLoss!.periods.length > 1 ? "cr-pair" : "cr-stack"}>
                <CostTable statement={statement}/>
                {profitLoss!.periods.length > 1 && <MonthTable statement={statement} periods={profitLoss!.periods}/>}
            </div>) : <div className="cr-table-card">
                {report === "projects" && <ReportTable rows={projectRows} columns={PROJECT_COLUMNS} rowKey={row => `${row.id}-${row.currency_code}`} detail={costsOf}/>}
                {report === "employees" && <ReportTable rows={employeeRows} columns={employeeColumns} rowKey={row => row.id}/>}
                {report === "payroll" && <ReportTable rows={salaryRows} columns={SALARY_COLUMNS} rowKey={row => row.key}/>}
                {report === "projects" && days && <p className="cr-note">Received, spent and profit are for the chosen dates. Still to receive and contract used are until today.</p>}
                {report === "projects" && projectRows.some(row => row.other_currency) && <p className="cr-note">Some records in another currency are not included in these figures.</p>}
                {unpriced > 0 && <p className="cr-note">{`${counted(unpriced, "employee")} worked but have no salary set, so their days cost $0.`} <Link to="/construction/employees">Set salaries</Link></p>}
                {hidden > 0 && <p className="cr-note">{`${counted(hidden, "employee")} without attendance in these dates not shown.`}</p>}
                {report === "payroll" && days && <p className="cr-note">A week or month is shown whole when any of its days is inside the chosen dates.</p>}
            </div>}
        </>}
    </section>;
}
