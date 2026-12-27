import { useEffect, useMemo, useState } from "react";
import AppLoader from "../components/AppLoader";
import DatePicker from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import PageHead from "../components/PageHead";
import StatusBadge from "../components/StatusBadge";
import { counted, currencySign, money, statusLabel } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import { matchesSearch } from "../lib/search";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { loadAllRecords } from "../services/constructionOverview";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import "./construction-reports.css";

type Cost = { label: string; amount: number };
type ProjectProfit = {
    id: number;
    reference: string | null;
    name: string;
    status: string;
    currency_code: string;
    contract_amount: number;
    received_amount: number;
    spent_amount: number;
    costs: Cost[];
    left_of_contract: number;
    profit_amount: number;
    pending_expenses_amount: number;
    other_currency_count: number;
};
type ProfitReport = { projects: ProjectProfit[]; company_costs: (Cost & { currency_code: string })[] };
type Expense = {
    id: number;
    expense_no: string;
    description: string;
    paid_to?: string | null;
    project: string;
    amount: number;
    currency_code: string;
    expense_date: string;
    status: string;
    who: string;
};
type Report = "profit" | "expenses";

const REPORTS: { key: Report; label: string; icon: IconName }[] = [
    { key: "profit", label: "Project Profit", icon: "chart" },
    { key: "expenses", label: "Expenses", icon: "receipt" },
];

const costOf = (project: ProjectProfit, ...labels: string[]) =>
    Math.round(project.costs.filter(cost => labels.includes(cost.label)).reduce((sum, cost) => sum + cost.amount, 0) * 100) / 100;

const PROFIT_COLUMNS: { header: string; value: (project: ProjectProfit) => number; signed?: boolean }[] = [
    { header: "Contract", value: project => project.contract_amount },
    { header: "Received", value: project => project.received_amount },
    { header: "Engineers' work", value: project => costOf(project, "Workers") },
    { header: "Materials", value: project => costOf(project, "Materials", "Supplier invoices") },
    { header: "Expenses", value: project => costOf(project, "Expenses") },
    { header: "Salaries", value: project => costOf(project, "Wages", "Payroll") },
    { header: "Total cost", value: project => project.spent_amount },
    { header: "Contract left", value: project => project.left_of_contract, signed: true },
    { header: "Profit now", value: project => project.profit_amount, signed: true },
];

const APPROVED = ["approved", "partially_paid", "paid"];
const tone = (amount: number) => amount < 0 ? "cr-loss" : amount > 0 ? "cr-gain" : "";

/** Amounts added up per currency; different currencies are never added together. */
const totalsOf = <T extends { currency_code: string }>(rows: T[], value: (row: T) => number): [string, number][] => {
    const totals = new Map<string, number>();
    rows.forEach(row => totals.set(row.currency_code, Math.round(((totals.get(row.currency_code) ?? 0) + value(row)) * 100) / 100));
    return [...totals];
};
const totalText = (totals: [string, number][]) => totals.length ? totals.map(([currency, amount]) => money(amount, currency)).join(" · ") : money(0, "USD");

export default function ConstructionReports() {
    const [report, setReport] = useState<Report>("profit");
    const [profit, setProfit] = useState<ProfitReport | null>(null);
    const [expenses, setExpenses] = useState<Expense[] | null>(null);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");

    useEffect(() => {
        let active = true;
        setError("");
        const load = async () => {
            if (report === "profit") {
                const { data } = (await axiosInstance.get("/construction/reports/project-profit")).data;
                if (active) setProfit(data);
                return;
            }
            const [records, projects] = await Promise.all([
                loadAllRecords("/construction/construction-expenses"),
                // Without access to projects the report still opens, with the project's number.
                loadAllRecords("/construction/projects").catch(() => []),
            ]);
            const names = new Map(projects.map(project => [Number(project.id), String(project.name)]));
            if (active) setExpenses(records.map(row => ({
                ...row,
                amount: Number(row.amount),
                project: row.project_id ? names.get(Number(row.project_id)) ?? `#${row.project_id}` : "",
            }) as unknown as Expense));
        };
        load().catch(requestError => { if (active) setError(apiError(requestError)); });
        return () => { active = false; };
    }, [report]);

    const open = (next: Report) => {
        setReport(next);
        setSearch("");
        setStatus("");
        setFrom("");
        setTo("");
    };

    const projectRows = useMemo(() => (profit?.projects ?? []).filter(row => (!status || row.status === status) && matchesSearch(search, [row.reference, row.name, row.status])), [profit, search, status]);
    const expenseRows = useMemo(() => (expenses ?? []).filter(row => (!status || row.status === status)
        && (!from || row.expense_date.slice(0, 10) >= from) && (!to || row.expense_date.slice(0, 10) <= to)
        && matchesSearch(search, [row.expense_no, row.description, row.paid_to, row.project, String(row.amount), row.status, row.who])), [expenses, search, status, from, to]);

    const isProfit = report === "profit";
    const loading = !error && !(isProfit ? profit : expenses);
    const label = REPORTS.find(entry => entry.key === report)!.label;
    const statuses = [...new Set((isProfit ? profit?.projects ?? [] : expenses ?? []).map(row => row.status))];
    const pending = totalsOf(projectRows, row => row.pending_expenses_amount).filter(([, amount]) => amount > 0);
    const approvedRows = expenseRows.filter(row => APPROVED.includes(row.status));
    const waitingRows = expenseRows.filter(row => row.status === "pending");
    const mixed = projectRows.reduce((sum, row) => sum + row.other_currency_count, 0);
    // Office costs belong to the whole company, so they are only added up when every project is shown.
    const companyCosts = profit && !search.trim() && !status ? profit.company_costs : [];

    const figures = isProfit ? [
        ["Contract", totalsOf(projectRows, row => row.contract_amount)],
        ["Received", totalsOf(projectRows, row => row.received_amount)],
        ["Total cost", totalsOf([...projectRows.map(row => ({ currency_code: row.currency_code, amount: row.spent_amount })), ...companyCosts], row => row.amount)],
        ["Profit now", totalsOf([...projectRows.map(row => ({ currency_code: row.currency_code, amount: row.profit_amount })), ...companyCosts.map(row => ({ currency_code: row.currency_code, amount: -row.amount }))], row => row.amount)],
    ] as [string, [string, number][]][] : [
        ["Approved expenses", totalsOf(approvedRows, row => row.amount)],
        ["Waiting for approval", totalsOf(waitingRows, row => row.amount)],
    ] as [string, [string, number][]][];

    const handleExport = (format: ExportFormat) => {
        const amount = (value: number, currency: string) => format === "xlsx" ? value : money(value, currency);
        void exportSheet(format, label, isProfit ? {
            headers: ["Reference", "Project", "Status", "Currency", ...PROFIT_COLUMNS.map(column => column.header)],
            rows: [
                ...projectRows.map(row => [row.reference ?? "", row.name, statusLabel(row.status), currencySign(row.currency_code), ...PROFIT_COLUMNS.map(column => amount(column.value(row), row.currency_code))]),
                ...companyCosts.map(cost => ["", "Company costs (no project)", "", currencySign(cost.currency_code), ...PROFIT_COLUMNS.map(column => {
                    if (column.header === "Total cost" || column.header === (cost.label === "Payroll" ? "Salaries" : "Expenses")) return amount(cost.amount, cost.currency_code);
                    return column.header === "Profit now" ? amount(-cost.amount, cost.currency_code) : "";
                })]),
            ],
        } : {
            headers: ["Expense", "Description", "Money given to", "Project", "Date", "Status", "Who", "Currency", "Amount"],
            rows: expenseRows.map(row => [row.expense_no, row.description, row.paid_to ?? "", row.project, dateText(row.expense_date), statusLabel(row.status), row.who, currencySign(row.currency_code), amount(row.amount, row.currency_code)]),
        });
    };

    return <section className="construction-page construction-page--flat cr-page">
        <PageHead title="Reports" description="What each project earned and cost, from the records you saved." onExport={loading || error ? undefined : handleExport}/>

        <nav className="cr-tabs" aria-label="Report types">
            {REPORTS.map(entry => <button key={entry.key} type="button" className={`cr-tab ${entry.key === report ? "is-active" : ""}`} aria-pressed={entry.key === report} onClick={() => open(entry.key)}>
                <Icon name={entry.icon} size={15}/><span>{entry.label}</span>
            </button>)}
        </nav>

        {error ? <div role="alert" className="alert alert-danger">{error}</div> : loading ? <AppLoader size="table"/> : <>
            <div className="cr-kpis">
                {figures.map(([name, totals]) => <div className="cr-kpi" key={name}>
                    <small>{name}</small>
                    <strong className={name === "Profit now" && totals.length === 1 ? tone(totals[0][1]) : undefined}>{totalText(totals)}</strong>
                </div>)}
            </div>

            <div className="cr-toolbar">
                <div className="cr-field cr-search"><span>Search</span>
                    <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search reports"/>
                </div>
                <label className="cr-field"><span>Status</span>
                    <select value={status} onChange={event => setStatus(event.target.value)}>
                        <option value="">All statuses</option>
                        {statuses.map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}
                    </select>
                </label>
                {!isProfit && <>
                    <div className="cr-field"><span>From Date</span><DatePicker value={from} onChange={setFrom} max={to || undefined} placeholder="Start date" ariaLabel="From Date"/></div>
                    <div className="cr-field"><span>To Date</span><DatePicker value={to} onChange={setTo} min={from || undefined} placeholder="End date" ariaLabel="To Date"/></div>
                </>}
            </div>

            <div className="cr-table-card">
                <div className="cr-table-head">
                    <h2>{label}</h2>
                    <span className="construction-muted">{isProfit ? counted(projectRows.length, "project") : counted(expenseRows.length, "expense")}</span>
                </div>
                {!(isProfit ? projectRows.length : expenseRows.length)
                    ? <p className="construction-muted" style={{ padding: "1.5rem" }}>No data for the selected filters.</p>
                    : <div className="table-wrap"><table className="table">
                        {isProfit ? <>
                            <thead><tr><th>Project</th>{PROFIT_COLUMNS.map(column => <th key={column.header} className="cr-num">{column.header}</th>)}</tr></thead>
                            <tbody>
                                {projectRows.map(row => <tr key={row.id}>
                                    <td className="cr-project"><b>{row.name}</b><small>{row.reference} · {statusLabel(row.status)}</small></td>
                                    {PROFIT_COLUMNS.map(column => <td key={column.header} className={`cr-num ${column.signed ? tone(column.value(row)) : ""}`}>{money(column.value(row), row.currency_code)}</td>)}
                                </tr>)}
                                {companyCosts.map(cost => <tr key={`${cost.label}-${cost.currency_code}`}>
                                    <td className="cr-project"><b>Company costs (no project)</b><small>Office expenses and salaries</small></td>
                                    {PROFIT_COLUMNS.map(({ header }) => <td key={header} className={`cr-num ${header === "Profit now" ? "cr-loss" : ""}`}>
                                        {header === "Total cost" || header === (cost.label === "Payroll" ? "Salaries" : "Expenses") ? money(cost.amount, cost.currency_code) : header === "Profit now" ? money(-cost.amount, cost.currency_code) : "—"}
                                    </td>)}
                                </tr>)}
                            </tbody>
                        </> : <>
                            <thead><tr><th>Expense</th><th>Description</th><th>Money given to</th><th>Project</th><th>Date</th><th>Status</th><th>Who</th><th className="cr-num">Amount</th></tr></thead>
                            <tbody>{expenseRows.map(row => <tr key={row.id}>
                                <td><span className="record-id">{row.expense_no}</span></td>
                                <td>{row.description}</td>
                                <td>{row.paid_to || "—"}</td>
                                <td>{row.project || "—"}</td>
                                <td>{dateText(row.expense_date)}</td>
                                <td><StatusBadge value={row.status.replace(/_/g, " ")}/></td>
                                <td>{row.who}</td>
                                <td className="cr-num">{money(row.amount, row.currency_code)}</td>
                            </tr>)}</tbody>
                        </>}
                    </table></div>}
                {isProfit && <p className="cr-note">Profit now = money received − costs. Contract left = contract − costs so far; it goes down while the work continues.</p>}
                {isProfit && pending.length > 0 && <p className="cr-note">{`${totalText(pending)} of expenses is waiting for approval and is not counted yet.`}</p>}
                {isProfit && mixed > 0 && <p className="cr-note">{`${counted(mixed, "record")} in another currency are not included in these figures.`}</p>}
            </div>
        </>}
    </section>;
}
