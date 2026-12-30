import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import AppLoader from "../components/AppLoader";
import DatePicker from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import PageHead, { ExportTools } from "../components/PageHead";
import SearchSelect from "../components/SearchSelect";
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
import {
    ACCOUNT_WORDS, AccountSheet, ExpenseSheet, Fold, STATEMENT_KINDS, StatementHead, SummaryTable, accountExport, expenseExport, summarySheet,
    type Account, type AccountData, type ExpenseData, type StatementKind, type SummaryLine,
} from "./ReportStatements";
import "./construction-reports.css";

type Report = "profit-loss" | "income-statement" | "projects" | "customers" | "employees" | "payroll";
type Sum = { amount: number; periods: Record<string, number> };
type Statement = { currency_code: string; lines: ({ kind: string; label: string } & Sum)[]; income: Sum; costs: Sum; profit: Sum };
type Contract = { currency_code: string; contract_amount: number; received_amount: number; left_amount: number; result_amount: number };
type ProfitLoss = { periods: string[]; statements: Statement[]; contracts: Contract[]; projects: { id: number; name: string }[] };
type CostLine = { id: number | string; group: string; name: string; details: string | null; number: string | null; date: string | null; status: string | null; amount: number };
type IncomeStatement = {
    project: { id: number; name: string; reference: string | null; client_name: string | null; status: string };
    currency_code: string;
    receipts: { id: number; number: string; date: string; notes: string | null; method: string | null; amount: number }[];
    received_amount: number;
    /** Structural, Finishing and Other Expenses. */
    costs: { code: string; name: string; amount: number; parts: { name: string; amount: number }[]; lines: CostLine[] }[];
    spent_amount: number;
    balance: number;
    contract: Omit<Contract, "currency_code">;
    other_currency: boolean;
};
type Figures = { received_amount: number; workers: number; materials: number; rentals: number; expenses: number; salaries: number; spent_amount: number; profit_amount: number };
type ProjectRow = Figures & { id: number; reference: string | null; name: string; status: string; client_name: string | null; manager: string | null; currency_code: string; contract_amount: number; to_receive_amount: number; spent_ever_amount: number; other_currency: boolean };
type CustomerRow = { key: string; customer_id: number | null; customer: string; customer_code: string | null; phone: string | null; currency_code: string; projects: string[]; project_rows: { id: number; name: string; contract_amount: number; paid_amount: number; balance: number }[]; contract_amount: number; paid_amount: number; balance: number; last_payment: string | null; other_currency: boolean; payments: { id: number; revenue_no: string; project: string; date: string; method: string | null; amount: number }[] };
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
    { key: "projects", label: "Projects", icon: "building" },
    { key: "customers", label: "Customers", icon: "user" },
    { key: "employees", label: "Employees", icon: "users" },
    { key: "payroll", label: "Payroll", icon: "wallet" },
    { key: "income-statement", label: "Statements", icon: "receipt" },
    { key: "profit-loss", label: "Profit & Loss", icon: "chart" },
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

const COSTS: [string, keyof Figures][] = [["Engineers' work", "workers"], ["Materials", "materials"], ["Rentals", "rentals"], ["Other Expenses", "expenses"], ["Salaries", "salaries"]];
const usedOf = (row: ProjectRow) => row.contract_amount > 0 ? row.spent_ever_amount / row.contract_amount * 100 : null;

/** A bar as long as its share, with the figure beside it. */
const Share = ({ value, text, over }: { value: number; text: string; over?: boolean }) => <span className="cr-share"><i><b className={over ? "is-over" : undefined} style={{ width: `${Math.min(100, Math.max(value > 0 ? 2 : 0, value))}%` }}/></i><span>{text}</span></span>;

const projectCurrency = (row: ProjectRow) => row.currency_code;
const PROJECT_COLUMNS: Column<ProjectRow>[] = [
    { header: "Project", value: row => row.name, render: row => <div className="cr-project"><b>{row.id ? <Link to={`/construction/projects/${row.id}`}>{row.name}</Link> : row.name}</b><small>{row.id ? [row.client_name, statusLabel(row.status)].filter(Boolean).join(" · ") : "Office expenses and salaries"}</small></div> },
    { header: "Contract", value: row => row.id ? row.contract_amount : "", currency: projectCurrency, total: true },
    { header: "Received", value: row => row.received_amount, currency: projectCurrency, total: true },
    { header: "Left from the contract", value: row => row.id ? row.to_receive_amount : "", currency: projectCurrency, total: true },
    { header: "Expenses", value: row => row.spent_amount, currency: projectCurrency, total: true },
    { header: "Balance", value: row => row.profit_amount, currency: projectCurrency, total: true, signed: true },
    { header: "Contract used", value: row => percent(usedOf(row)), render: row => usedOf(row) === null ? "—" : <Share value={usedOf(row)!} text={percent(usedOf(row))} over={usedOf(row)! > 100}/> },
];
/** Only in the exported file; on the page they open under the project. */
const PROJECT_COST_COLUMNS: Column<ProjectRow>[] = COSTS.map(([header, key]) => ({ header, value: row => row[key], currency: projectCurrency }));

const customerCurrency = (row: CustomerRow) => row.currency_code;
const paidShare = (contract: number, left: number) => contract > 0 ? (contract - left) / contract * 100 : null;
const CUSTOMER_COLUMNS: Column<CustomerRow>[] = [
    { header: "Customer", value: row => row.customer, render: row => <div className="cr-project"><b>{row.customer}</b><small>{[row.customer_code, row.phone].filter(Boolean).join(" · ")}</small></div> },
    { header: "Projects", value: row => row.projects.join(", "), render: row => counted(row.projects.length, "project") },
    { header: "Contract", value: row => row.contract_amount, currency: customerCurrency, total: true },
    { header: "Paid", value: row => row.paid_amount, currency: customerCurrency, total: true },
    { header: "Balance", value: row => row.balance, currency: customerCurrency, total: true },
    { header: "Last payment", value: row => dateText(row.last_payment) },
    { header: "Paid of the contract", value: row => percent(paidShare(row.contract_amount, row.balance)), render: row => { const share = paidShare(row.contract_amount, row.balance); return share === null ? "—" : <Share value={share} text={percent(share)}/>; } },
];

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
    { header: "Charged", value: row => row.earned ?? 0, currency: usd, total: true },
    { header: "Paid", value: row => row.paid ?? 0, currency: usd, total: true },
    { header: "Balance", value: row => row.owed_now ?? 0, currency: usd, total: true },
];

const SALARY_COLUMNS: Column<SalaryRow>[] = [
    { header: "Employee", value: row => row.name, render: person },
    { header: "Period", value: row => `${row.period ?? "Week"}: ${dateText(row.start_date)} – ${dateText(row.end_date)}`, render: row => <div className="cr-project"><b>{row.period ?? "Week"}</b><small>{dateText(row.start_date)} – {dateText(row.end_date)}</small></div> },
    { header: "Days worked", value: row => row.days ?? "", total: true },
    { header: "Charged", value: row => row.earned, currency: usd, total: true },
    { header: "Paid", value: row => row.paid, currency: usd, total: true },
    { header: "Still owed", value: row => row.balance, currency: usd, total: true },
    { header: "Last payment", value: row => dateText(row.paid_on) },
    { header: "Status", value: row => statusLabel(row.status), render: row => <StatusBadge value={row.status.replace(/_/g, " ")}/> },
];

type Figure = { label: string; totals: [string, number][]; signed?: boolean; note?: string; plain?: boolean };

/** The answer of the report in a few figures, above its details. */
function Figures({ figures }: { figures: Figure[] }) {
    return <div className={`cr-figures ${figures.length % 3 === 0 ? "cr-figures--three" : ""}`}>{figures.map(({ label, totals, signed, note, plain }) => <div key={label}>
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
                        {index === 0 && detail && <button type="button" className={`cr-open ${opened.has(key) ? "is-open" : ""}`} disabled={!more} aria-expanded={opened.has(key)} aria-label={`Details of ${value}`} onClick={() => toggle(key)}><Icon name="chevron" size={14}/></button>}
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

/** One card per project: the contract, what came in, what is left and what it cost. */
function ProjectCards({ rows, onStatement }: { rows: ProjectRow[]; onStatement: (projectId: number) => void }) {
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(12);
    useEffect(() => { setPage(1); }, [rows, perPage]);
    return <>
        <div className="cr-cards">{rows.slice((page - 1) * perPage, page * perPage).map(row => {
            const amount = (value: number) => money(value, row.currency_code);
            const paid = paidShare(row.contract_amount, row.to_receive_amount);
            const used = usedOf(row);
            const costs = COSTS.filter(([, key]) => row[key]);
            return <article key={`${row.id}-${row.currency_code}`} className="cr-card">
                <header className="cr-project">
                    <div><b>{row.id ? <Link to={`/construction/projects/${row.id}`}>{row.name}</Link> : row.name}</b><small>{row.id ? [row.reference, row.client_name].filter(Boolean).join(" · ") : "Office expenses and salaries"}</small></div>
                    {row.status && <StatusBadge value={row.status.replace(/_/g, " ")}/>}
                </header>
                <dl>
                    {!!row.id && <div><dt>Contract</dt><dd>{amount(row.contract_amount)}</dd></div>}
                    <div><dt>Received</dt><dd>{amount(row.received_amount)}</dd></div>
                    {!!row.id && <div><dt>Left from the contract</dt><dd>{amount(row.to_receive_amount)}</dd></div>}
                    <div><dt>Expenses</dt><dd>{amount(row.spent_amount)}</dd></div>
                    {costs.map(([name, key]) => <div key={key} className="is-part"><dt>{name}</dt><dd>{amount(row[key])}</dd></div>)}
                    <div className="is-balance"><dt>Balance</dt><dd className={tone(row.profit_amount)}>{amount(row.profit_amount)}</dd></div>
                </dl>
                {(paid !== null || used !== null) && <footer>
                    {paid !== null && <div><small>Paid of the contract</small><Share value={paid} text={percent(paid)}/></div>}
                    {used !== null && <div><small>Contract used by expenses</small><Share value={used} text={percent(used)} over={used > 100}/></div>}
                </footer>}
                {!!row.id && <button type="button" className="cr-card-link" onClick={() => onStatement(row.id)}><Icon name="receipt" size={14}/> Income Statement</button>}
            </article>;
        })}</div>
        <div className="cr-table-card"><div className="cr-pages">
            <TableEntries page={page} perPage={perPage} total={rows.length} onPerPage={setPerPage} sizes={[12, 24, 48]}/>
            <TablePages page={page} pages={Math.ceil(rows.length / perPage)} onPage={setPage}/>
        </div></div>
    </>;
}

/** The short statement: names and totals only. */
const summaryLines = (statement: IncomeStatement): SummaryLine[] => [
    { label: "Receipts", amount: statement.received_amount, kind: "total" },
    ...statement.costs.flatMap((section): SummaryLine[] => [{ label: section.name, amount: section.amount, kind: "total" }, ...section.parts.map((part): SummaryLine => ({ label: part.name, amount: part.amount, kind: "part" }))]),
    { label: "Total expenses", amount: statement.spent_amount, kind: "total" },
    { label: "Balance (receipts − expenses)", amount: statement.balance, kind: "balance" },
];

/** One project on one page: its receipts, a table with the costs of each section, and the balance. */
function StatementSheet({ statement, days, brief }: { statement: IncomeStatement; days: string; brief: boolean }) {
    const { project, currency_code: currency } = statement;
    const amount = (value: number) => money(value, currency);
    const head = <StatementHead title="Project Income Statement" name={<Link to={`/construction/projects/${project.id}`}>{project.name}</Link>} hint={[project.reference, project.client_name].filter(Boolean).join(" · ")} days={days}/>;
    const otherCurrency = statement.other_currency && <p className="cr-hint">Some records in another currency are not included in these figures.</p>;
    if (brief) return <>
        <div className="cr-table-card cr-statement">
            {head}
            <SummaryTable key={project.id} lines={summaryLines(statement)} currency={currency} tone={tone}/>
        </div>
        {otherCurrency}
    </>;
    return <>
        <div className="cr-table-card cr-statement">{head}</div>
        <Fold key={`${project.id}-receipts`} name="Receipts" total={amount(statement.received_amount)}>
            <div className="table-wrap"><table className="table">
                <thead><tr><th>Date</th><th>Receipt No</th><th>Details</th><th>Payment method</th><th className="cr-num">Amount</th></tr></thead>
                <tbody>
                    {statement.receipts.map(line => <tr key={line.id}><td>{dateText(line.date)}</td><td>{line.number}</td><td>{line.notes || "Received from customer"}</td><td>{line.method ?? "—"}</td><td className="cr-num">{amount(line.amount)}</td></tr>)}
                    {!statement.receipts.length && <tr><td colSpan={5} className="construction-muted">No receipts in these dates.</td></tr>}
                </tbody>
                <tfoot className="cr-tfoot"><tr><td colSpan={4}>Total receipts</td><td className="cr-num">{amount(statement.received_amount)}</td></tr></tfoot>
            </table></div>
        </Fold>
        {statement.costs.map(section => <Fold key={`${project.id}-${section.code}`} name={section.name} total={amount(section.amount)}>
            <div className="table-wrap"><table className="table cr-cost-table">
                <thead><tr><th>Date</th><th>No</th><th>Name</th><th>Type</th><th>Details</th><th>Status</th><th className="cr-num">Amount</th></tr></thead>
                <tbody>
                    {section.lines.map(line => <tr key={line.id}><td>{line.date ? dateText(line.date) : "—"}</td><td>{line.number ?? "—"}</td><td>{line.name}</td><td>{line.group}</td><td>{line.details ?? "—"}</td><td>{line.status ? <StatusBadge value={line.status.replace(/_/g, " ")}/> : "—"}</td><td className="cr-num">{amount(line.amount)}</td></tr>)}
                    {!section.lines.length && <tr><td colSpan={7} className="construction-muted">No expenses in these dates.</td></tr>}
                </tbody>
                <tfoot className="cr-tfoot"><tr><td colSpan={6}>Total {section.name}</td><td className="cr-num">{amount(section.amount)}</td></tr></tfoot>
            </table></div>
        </Fold>)}
        <div className="cr-table-card cr-result"><dl>
            <div><dt>Total receipts</dt><dd>{amount(statement.received_amount)}</dd></div>
            <div><dt>Total expenses</dt><dd>{amount(statement.spent_amount)}</dd></div>
            <div><dt>Balance (receipts − expenses)</dt><dd className={tone(statement.balance)}>{amount(statement.balance)}</dd></div>
        </dl></div>
        {otherCurrency}
    </>;
}

const NOTHING: Sum = { amount: 0, periods: {} };
/** Shown when nothing is recorded, so the report still answers with zeros. */
const EMPTY_STATEMENT: Statement = { currency_code: "USD", lines: [], income: NOTHING, costs: NOTHING, profit: NOTHING };

const costLines = (statement: Statement) => statement.lines.filter(line => line.kind !== "revenue").sort((a, b) => b.amount - a.amount);
const costShare = (statement: Statement, amount: number) => statement.costs.amount > 0 ? amount / statement.costs.amount * 100 : 0;

/** What the money went to, the biggest first. */
function CostTable({ statement }: { statement: Statement }) {
    const lines = costLines(statement);
    return <div className="cr-table-card">
        <div className="cr-table-head"><h2>Where the money went</h2>{statement.currency_code !== "USD" && <span className="construction-muted">{statement.currency_code}</span>}</div>
        {!lines.length ? <p className="construction-muted cr-empty">No expenses in these dates.</p> : <div className="table-wrap"><table className="table">
            <thead><tr><th>Expense</th><th>Share of all expenses</th><th className="cr-num">Amount</th></tr></thead>
            <tbody>{lines.map(line => <tr key={`${line.kind}-${line.label}`}>
                <td>{line.label}</td>
                <td><Share value={costShare(statement, line.amount)} text={percent(costShare(statement, line.amount))}/></td>
                <td className="cr-num">{money(line.amount, statement.currency_code)}</td>
            </tr>)}</tbody>
            <tfoot className="cr-tfoot"><tr><td>Total expenses</td><td/><td className="cr-num">{money(statement.costs.amount, statement.currency_code)}</td></tr></tfoot>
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
            <thead><tr><th>{periods[0]?.length === 4 ? "Year" : "Month"}</th><th className="cr-num">Received</th><th className="cr-num">Expenses</th><th className="cr-num">Balance</th></tr></thead>
            <tbody>{[...periods].reverse().map(period => <tr key={period}><td>{periodText(period)}</td>{cells(statement.income.periods[period] ?? 0, statement.costs.periods[period] ?? 0, statement.profit.periods[period] ?? 0)}</tr>)}</tbody>
            <tfoot className="cr-tfoot"><tr><td>Total</td>{cells(statement.income.amount, statement.costs.amount, statement.profit.amount)}</tr></tfoot>
        </table></div>
    </div>;
}

export default function ConstructionReports() {
    const { hasPermission } = usePermission();
    const seesSalaries = hasPermission("edit employees") || hasPermission("view payroll periods");
    const seesMoney = seesSalaries && hasPermission("view revenues") && hasPermission("view construction expenses");
    const statementAllowed: Record<StatementKind, boolean> = { project: seesMoney, customers: hasPermission("view customers") && hasPermission("view revenues"), expenses: seesSalaries && hasPermission("view construction expenses"), employees: seesSalaries && hasPermission("view employees") };
    const statementKinds = STATEMENT_KINDS.filter(entry => statementAllowed[entry.key]);
    const allowed: Record<Report, boolean> = { "profit-loss": seesMoney, "income-statement": statementKinds.length > 0, projects: seesMoney, customers: hasPermission("view customers") && hasPermission("view revenues"), employees: hasPermission("view employees"), payroll: seesSalaries };
    const reports = REPORTS.filter(entry => allowed[entry.key]);

    // A details page can open one statement: ?statement=customers&party=5
    const [link] = useSearchParams();
    const linked = statementKinds.find(entry => entry.key === link.get("statement"))?.key ?? null;
    const [chosen, setChosen] = useState<Report | null>(linked && "income-statement");
    const report = chosen ?? reports[0]?.key;
    const [loaded, setLoaded] = useState<{ url: string; data: unknown } | null>(null);
    const [error, setError] = useState("");
    // The dates stay when another report is opened; the other filters belong to one report.
    const [dateChoice, setDateChoice] = useState("");
    const [[from, to], setDates] = useState<[string, string]>(["", ""]);
    const [search, setSearch] = useState("");
    const [brief, setBrief] = useState(true);
    const [chosenKind, setKind] = useState<StatementKind | null>(linked);
    const kind = report === "income-statement" ? chosenKind ?? statementKinds[0]?.key : undefined;
    const [picked, setPicked] = useState<Record<string, string>>(linked && link.get("party") ? { party: String(link.get("party")) } : {});

    const query = new URLSearchParams();
    if (from) query.set("date_from", from);
    if (to) query.set("date_to", to);
    if ((report === "profit-loss" || kind === "project") && picked.project) query.set("project_id", picked.project);
    if ((kind === "customers" || kind === "employees") && picked.party) query.set("id", picked.party);
    if (kind === "expenses" && picked.expense) query.set("expense", picked.expense);
    const path = `/construction/reports/${kind && kind !== "project" ? `statements/${kind}` : report}?`;
    const url = report ? `${path}${query}` : "";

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
    const latest = loaded?.url.startsWith(path) ? loaded.data : null;
    const profitLoss = report === "profit-loss" ? data as ProfitLoss | null : null;
    const incomeData = kind === "project" ? data as { statement: IncomeStatement | null } | null : null;
    const incomeLists = kind === "project" ? latest as { projects: { id: number; name: string; reference: string | null; client_name: string | null }[]; statement: IncomeStatement | null } | null : null;
    const income = incomeData?.statement ?? null;
    const accountKind = kind === "customers" || kind === "employees" ? kind : null;
    const accountData = accountKind ? data as AccountData | null : null;
    const accountLists = accountKind ? latest as AccountData | null : null;
    const expenseData = kind === "expenses" ? data as ExpenseData | null : null;
    const expenseLists = kind === "expenses" ? latest as ExpenseData | null : null;
    const projectData = report === "projects" ? latest as { projects: ProjectRow[]; company_costs: (Figures & { currency_code: string })[] } | null : null;
    const customerData = report === "customers" ? latest as { customers: CustomerRow[] } | null : null;
    const employeeData = report === "employees" ? latest as { salaries_visible: boolean; employees: EmployeeRow[] } | null : null;
    const salaryData = report === "payroll" ? latest as { salaries: SalaryRow[] } | null : null;

    const projectRows = useMemo(() => {
        const rows = (projectData?.projects ?? []).filter(row => (!picked.project || String(row.id) === picked.project) && (!picked.status || row.status === picked.status) && (!picked.client || row.client_name === picked.client));
        // Company costs belong to no project, so they are only added when every project is shown.
        const company = picked.project || picked.status || picked.client ? [] : projectData?.company_costs ?? [];
        return [...rows, ...company.map((cost): ProjectRow => ({ ...cost, id: 0, reference: null, name: "Company costs (no project)", status: "", client_name: null, manager: null, contract_amount: 0, to_receive_amount: 0, spent_ever_amount: 0, other_currency: false }))]
            .sort((a, b) => b.spent_amount + b.received_amount - a.spent_amount - a.received_amount);
    }, [projectData, picked]);
    const customerRows = useMemo(() => (customerData?.customers ?? []).filter(row => (!picked.customer || row.customer === picked.customer) && (!picked.project || row.projects.includes(picked.project))
        && (!picked.balance || (picked.balance === "owing" ? row.balance > 0 : row.balance === 0))), [customerData, picked]);
    const active = (row: EmployeeRow) => row.days_worked + row.days_absent > 0 || !!row.earned || !!row.paid || !!row.owed_now;
    const employeeRows = useMemo(() => (employeeData?.employees ?? []).filter(row => (picked.show === "all" || active(row)) && (!picked.department || row.department === picked.department)
        && (!picked.project || row.projects.includes(picked.project)) && matchesSearch(search, [row.employee_no, row.name, row.department, row.title, ...row.projects])), [employeeData, picked, search]);
    const salaryRows = useMemo(() => (salaryData?.salaries ?? []).filter(row => (!picked.status || row.status === picked.status) && (!picked.department || row.department === picked.department)
        && (!picked.type || row.type === picked.type) && matchesSearch(search, [row.employee_no, row.name, row.department, row.period])), [salaryData, picked, search]);
    // Company staff are paid through payroll and have no attendance on projects.
    const workColumns = employeeRows.some(row => row.days_worked + row.days_absent > 0) ? EMPLOYEE_COLUMNS.slice(2) : [];
    const employeeColumns = employeeData?.salaries_visible ? [...EMPLOYEE_COLUMNS.slice(0, 2), ...EMPLOYEE_MONEY, ...workColumns] : [...EMPLOYEE_COLUMNS.slice(0, 2), ...workColumns];

    if (!report) return <section className="construction-page construction-page--flat cr-page"><PageHead title="Reports"/><p className="construction-muted">You do not have permission to open any report.</p></section>;

    const projectChoices = (report === "profit-loss" ? latest as ProfitLoss | null : null)?.projects ?? [];
    const selects: { key: string; all: string; options: { value: string; label: string }[] }[] = {
        "profit-loss": [],
        "income-statement": [],
        customers: [{ key: "balance", all: "All balances", options: [{ value: "owing", label: "Still has to pay" }, { value: "paid", label: "Fully paid" }] }],
        projects: [
            { key: "client", all: "All clients", options: optionsOf((projectData?.projects ?? []).map(row => row.client_name)) },
            { key: "status", all: "All statuses", options: statusOptions((projectData?.projects ?? []).map(row => row.status)) },
        ],
        employees: [
            { key: "department", all: "All departments", options: optionsOf((employeeData?.employees ?? []).map(row => row.department)) },
            { key: "project", all: "All projects", options: optionsOf((employeeData?.employees ?? []).flatMap(row => row.projects)) },
            { key: "show", all: "With salary or attendance", options: [{ value: "all", label: "All employees" }] },
        ],
        payroll: [
            { key: "department", all: "All departments", options: optionsOf((salaryData?.salaries ?? []).map(row => row.department)) },
            { key: "type", all: "Weekly and monthly", options: [{ value: "weekly", label: "Weekly" }, { value: "monthly", label: "Monthly" }] },
            { key: "status", all: "All statuses", options: [{ value: "paid", label: "Paid" }, { value: "partially_paid", label: "Partially Paid" }, { value: "unpaid", label: "Unpaid" }] },
        ],
    }[report];

    // Long lists are dropdowns with a search inside.
    const searchLists: { key: string; all: string; options: { value: string; label: string; hint?: string }[] }[] = report === "profit-loss"
        ? [{ key: "project", all: "All projects", options: [...projectChoices.map(project => ({ value: String(project.id), label: project.name })), { value: "none", label: "No project (company costs)" }] }]
        : accountKind ? [{ key: "party", all: "", options: (accountLists?.choices ?? []).map(row => ({ value: String(row.id), label: row.name, hint: row.hint })) }]
        : kind === "expenses" ? [{ key: "expense", all: "", options: [{ value: "all", label: "All expenses" }, ...(expenseLists?.categories ?? []).map(row => ({ value: String(row.id), label: row.name, hint: row.code ?? "" })), { value: "salaries", label: "Salaries" }] }]
        : kind === "project" ? [{ key: "project", all: "", options: (incomeLists?.projects ?? []).map(row => ({ value: String(row.id), label: row.name, hint: [row.reference, row.client_name].filter(Boolean).join(" ") })) }]
        : report === "projects" ? [{ key: "project", all: "All projects", options: (projectData?.projects ?? []).map(row => ({ value: String(row.id), label: row.name, hint: [row.reference, row.client_name].filter(Boolean).join(" ") })) }]
        : report === "customers" ? [
            { key: "customer", all: "All customers", options: optionsOf((customerData?.customers ?? []).map(row => row.customer)) },
            { key: "project", all: "All projects", options: optionsOf((customerData?.customers ?? []).flatMap(row => row.projects)) },
        ] : [];

    const label = REPORTS.find(entry => entry.key === report)!.label;
    const days = !from && !to ? "" : from === to ? dateText(from) : `${from ? dateText(from) : "…"} – ${to ? dateText(to) : "…"}`;
    const selectText = accountKind === "customers" ? "Select customer" : accountKind === "employees" ? "Select employee" : kind === "expenses" ? "Select expense" : "Select project";
    // A statement shows nothing until someone or something is chosen.
    const waiting = !!kind && !picked[accountKind ? "party" : kind === "expenses" ? "expense" : "project"];
    const filtered = !!(search || dateChoice || Object.values(picked).some(Boolean));

    const open = (next: Report) => {
        setChosen(next);
        setSearch("");
        setPicked({});
    };
    const openStatement = (next: StatementKind, choice: Record<string, string> = {}) => {
        setChosen("income-statement");
        setKind(next);
        setSearch("");
        setPicked(choice);
    };
    const expenseName = picked.expense === "salaries" ? "Salaries" : expenseData?.categories.find(row => String(row.id) === picked.expense)?.name ?? "All expenses";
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
        const statementName = income ? `${income.project.name} income statement` : accountKind ? `${accountData?.selected?.name ?? ""} ${ACCOUNT_WORDS[accountKind].title.toLowerCase()}`.trim() : kind === "expenses" ? `${expenseName} expense statement` : "";
        void exportSheet(format, statementName ? `${statementName}${brief ? " summary" : ""}` : `${label} report`, accountKind ? accountExport(accountData?.accounts ?? [], accountKind, brief, amount)
            : kind === "expenses" ? expenseExport(expenseData?.statements ?? [], brief, amount)
            : report === "projects" ? sheet(projectRows, [...PROJECT_COLUMNS, ...PROJECT_COST_COLUMNS], row => row.currency_code)
            : report === "income-statement" && brief ? summarySheet(income ? [income] : [], summaryLines, amount)
            : report === "income-statement" ? {
                headers: ["Date", "No", "Name", "Details", "Status", "Amount"],
                // Headings and totals have no date.
                isBold: (row: Cell[]) => row[0] === "" && row[1] === "",
                landscape: true,
                rows: income ? [
                    ["", "", "RECEIPTS", "", "", ""],
                    ...income.receipts.map(line => [dateText(line.date), line.number, line.notes || "Received from customer", line.method ?? "", "", amount(line.amount, income.currency_code)]),
                    ["", "", "Total receipts", "", "", amount(income.received_amount, income.currency_code)],
                    ...income.costs.flatMap(section => [
                        ["", "", section.name.toUpperCase(), "", "", ""],
                        ...section.lines.map(line => [line.date ? dateText(line.date) : "—", line.number ?? "", line.name, [line.group, line.details].filter(Boolean).join(" · "), line.status ? statusLabel(line.status) : "", amount(line.amount, income.currency_code)]),
                        ["", "", `Total ${section.name}`, "", "", amount(section.amount, income.currency_code)],
                    ]),
                    ["", "", "Total expenses", "", "", amount(income.spent_amount, income.currency_code)],
                    ["", "", "Balance (receipts − expenses)", "", "", amount(income.balance, income.currency_code)],
                    ["", "", "Contract", "", "", amount(income.contract.contract_amount, income.currency_code)],
                    ["", "", "Left from the contract", "", "", amount(income.contract.left_amount, income.currency_code)],
                    ["", "", "Profit or loss when the contract is fully paid", "", "", amount(income.contract.result_amount, income.currency_code)],
                ] : [],
            }
            : report === "customers" ? sheet(customerRows, CUSTOMER_COLUMNS, row => row.currency_code)
            : report === "employees" ? sheet(employeeRows, employeeColumns)
            : report === "payroll" ? sheet(salaryRows, SALARY_COLUMNS)
            : {
                headers: ["Currency", "Profit & Loss", ...months.map(periodText), "Total"],
                rows: statements.flatMap(statement => ([
                    ["Money received", statement.income], ...costLines(statement).map(line => [line.label, line] as const), ["Expenses", statement.costs], ["Balance", statement.profit],
                ] as [string, Sum][]).map(([name, sum]) => [currencySign(statement.currency_code), name, ...[...months.map(period => sum.periods[period] ?? 0), sum.amount].map(value => amount(value, statement.currency_code))])).concat(contracts.flatMap(row => ([
                    ["Contract", row.contract_amount], ["Left from the contract", row.left_amount], ["Profit or loss when the contract is fully paid", row.result_amount],
                ] as [string, number][]).map(([name, value]) => [currencySign(row.currency_code), name, ...months.map(() => ""), amount(value, row.currency_code)]))),
            }, days || "All dates");
    };

    const column = <T,>(columns: Column<T>[], header: string) => columns.find(entry => entry.header === header)!;
    const statements = profitLoss?.statements.length ? profitLoss.statements : [EMPTY_STATEMENT];
    const contracts = profitLoss?.contracts ?? [];
    const contractTotals = (key: "contract_amount" | "left_amount" | "result_amount") => contracts.map((row): [string, number] => [row.currency_code, row[key]]);
    // Every currency with a contract or a record, so a contract shows before any money comes in.
    const currencies = [...new Set([...contracts.map(row => row.currency_code), ...(profitLoss?.statements ?? []).map(row => row.currency_code)])];
    const moneyTotals = (key: "income" | "costs" | "profit") => currencies.map((currency): [string, number] => [currency, statements.find(row => row.currency_code === currency)?.[key].amount ?? 0]);
    const shareOfContract = (key: "received_amount" | "left_amount") => {
        const own = contracts.length === 1 && contracts[0].contract_amount > 0 ? contracts[0] : null;
        if (!own) return "";
        const tenths = (value: number) => Math.round(value / own.contract_amount * 1000) / 10;
        // What is left is the rest of 100%, so the two never add up to 101%. A customer who paid too much breaks that sum.
        const whole = Math.abs(own.received_amount + own.left_amount - own.contract_amount) < 0.01;
        const share = key === "left_amount" && whole ? Math.round((100 - tenths(own.received_amount)) * 10) / 10 : tenths(own[key]);
        return `${share}% of the contract`;
    };
    const owing = (rows: { balance: number; employee_no: string | null; name: string }[]) => new Set(rows.filter(row => row.balance > 0).map(row => row.employee_no ?? row.name)).size;
    const unpriced = employeeData?.salaries_visible ? employeeRows.filter(row => row.days_worked > 0 && !row.earned && !salaryOf(row)).length : 0;
    const hidden = report === "employees" && picked.show !== "all" ? (employeeData?.employees ?? []).filter(row => !active(row)).length : 0;
    const only = (value: number): [string, number][] => [[income?.currency_code ?? "USD", value]];
    const accountTotals = (key: "charged_amount" | "paid_amount" | "balance"): [string, number][] => (accountData?.accounts ?? []).map((account: Account) => [account.currency_code, account[key]]);
    const expenseTotals = (key: "amount" | "paid" | "balance"): [string, number][] => (expenseData?.statements ?? []).map(row => [row.currency_code, row[key]]);
    const inDates = days ? "In the chosen dates" : "In all dates";
    const figures: Figure[] = accountKind ? accountData?.selected ? [
        { label: ACCOUNT_WORDS[accountKind].charged, totals: accountTotals("charged_amount"), note: accountKind === "customers" ? "Contracts of the projects" : inDates },
        { label: ACCOUNT_WORDS[accountKind].paid, totals: accountTotals("paid_amount"), note: inDates },
        { label: ACCOUNT_WORDS[accountKind].balance, totals: accountTotals("balance"), note: to ? "On the last chosen date" : "Until today" },
    ] : [] : waiting ? [] : kind === "expenses" ? [
        { label: "Total charged", totals: expenseTotals("amount"), note: inDates },
        { label: "Total paid", totals: expenseTotals("paid"), note: "Paid of these expenses until today" },
        { label: "Balance (still to pay)", totals: expenseTotals("balance"), note: "Charged − paid" },
    ] : report === "income-statement" ? income ? [
        { label: "Contract", totals: only(income.contract.contract_amount), note: "Agreed with the customer" },
        { label: "Received", totals: only(income.received_amount), note: days ? "In the chosen dates" : "Received from customers" },
        { label: "Left from the contract", totals: only(income.contract.left_amount), note: "Not received yet" },
        { label: "Expenses", totals: only(income.spent_amount), note: "Also what is not paid yet" },
        { label: "Balance", totals: only(income.balance), signed: true, note: "Received − expenses" },
        { label: "Profit or loss when the contract is fully paid", totals: only(income.contract.result_amount), signed: true, note: "After all expenses until today" },
    ] : [] : report === "profit-loss" ? [
        ...(picked.project === "none" ? [] : [{ label: "Contract", totals: contractTotals("contract_amount"), note: picked.project ? "Agreed with the customer" : "All contracts together" }]),
        { label: "Received", totals: moneyTotals("income"), note: (!days && shareOfContract("received_amount")) || (days ? "In the chosen dates" : "Received from customers") },
        ...(picked.project === "none" ? [] : [{ label: "Left from the contract", totals: contractTotals("left_amount"), note: shareOfContract("left_amount") || "Not received yet" }]),
        { label: "Expenses", totals: moneyTotals("costs"), note: "Also what is not paid yet" },
        { label: "Balance", totals: moneyTotals("profit"), signed: true, note: "Received − expenses" },
        ...(picked.project === "none" ? [] : [{ label: "Profit or loss when the contract is fully paid", totals: contractTotals("result_amount"), signed: true, note: "After all expenses until today" }]),
    ] : report === "projects" ? [
        figureOf("Contracts", projectRows, column(PROJECT_COLUMNS, "Contract"), { note: counted(projectRows.filter(row => row.id).length, "project") }),
        figureOf("Received", projectRows, column(PROJECT_COLUMNS, "Received")),
        figureOf("Left from the contract", projectRows, column(PROJECT_COLUMNS, "Left from the contract"), { note: "Not received yet" }),
        figureOf("Expenses", projectRows, column(PROJECT_COLUMNS, "Expenses")),
        figureOf("Balance", projectRows, column(PROJECT_COLUMNS, "Balance"), { note: "Received − expenses" }),
    ] : report === "customers" ? [
        { label: "Customers", totals: [["", new Set(customerRows.map(row => row.customer)).size]], plain: true },
        figureOf("Contracts", customerRows, column(CUSTOMER_COLUMNS, "Contract")),
        figureOf("Paid", customerRows, column(CUSTOMER_COLUMNS, "Paid"), { note: days ? "In the chosen dates" : "Received from customers" }),
        figureOf("Balance", customerRows, column(CUSTOMER_COLUMNS, "Balance"), { note: "Still has to be paid" }),
    ] : report === "employees" ? [
        { label: "Employees", totals: [["", employeeRows.length]], plain: true },
        ...(!workColumns.length ? [] : [figureOf("Days worked", employeeRows, column(EMPLOYEE_COLUMNS, "Days worked"), { plain: true, note: `${employeeRows.reduce((sum, row) => sum + row.days_absent, 0)} days absent` })]),
        ...(employeeData?.salaries_visible ? [
            figureOf("Charged", employeeRows, EMPLOYEE_MONEY[1]),
            figureOf("Balance", employeeRows, EMPLOYEE_MONEY[3], { note: "Unpaid until today, in all dates" }),
        ] : []),
    ] : [
        figureOf("Charged", salaryRows, column(SALARY_COLUMNS, "Charged")),
        figureOf("Paid", salaryRows, column(SALARY_COLUMNS, "Paid")),
        figureOf("Still owed", salaryRows, column(SALARY_COLUMNS, "Still owed"), { note: `to ${counted(owing(salaryRows), "employee")}` }),
    ];
    const customerDetail = (row: CustomerRow) => {
        const amount = (value: number) => money(value, row.currency_code);
        return <div className="cr-customer">
            <h3>Projects</h3>
            <div className="table-wrap"><table className="cr-payments">
                <thead><tr><th>Project</th><th className="cr-num">Contract</th><th className="cr-num">Paid</th><th className="cr-num">Balance</th></tr></thead>
                <tbody>{row.project_rows.map(project => <tr key={project.id}><td><Link to={`/construction/projects/${project.id}`}>{project.name}</Link></td><td className="cr-num">{amount(project.contract_amount)}</td><td className="cr-num">{amount(project.paid_amount)}</td><td className="cr-num">{amount(project.balance)}</td></tr>)}</tbody>
            </table></div>
            <h3>Payments</h3>
            {row.payments.length ? <div className="table-wrap"><table className="cr-payments">
                <thead><tr><th>Date</th><th>Receipt No</th><th>Project</th><th>Payment method</th><th className="cr-num">Amount</th></tr></thead>
                <tbody>{row.payments.map(payment => <tr key={payment.id}><td>{dateText(payment.date)}</td><td>{payment.revenue_no}</td><td>{payment.project}</td><td>{payment.method ?? "—"}</td><td className="cr-num">{amount(payment.amount)}</td></tr>)}</tbody>
            </table></div> : <p>{days ? "No payments in these dates." : "This customer has not paid anything yet."}</p>}
            {row.customer_id && <div className="cr-customer-links">
                <button type="button" className="cr-card-link cr-row-link" onClick={() => openStatement("customers", { party: String(row.customer_id) })}><Icon name="receipt" size={14}/> Customer Statement</button>
                <Link className="cr-card-link cr-row-link" to={`/construction/customers/${row.customer_id}`}><Icon name="user" size={14}/> View details</Link>
            </div>}
        </div>;
    };
    const empty = report === "profit-loss" ? false : kind ? waiting : report === "projects" ? !projectRows.length : report === "customers" ? !customerRows.length : report === "employees" ? !employeeRows.length : !salaryRows.length;
    const emptyText = report === "payroll" ? "No salaries in these dates. A salary shows here after attendance is marked for an employee who has a salary, or after a monthly salary is charged."
        : report === "employees" ? "No salary or attendance in these dates. Charge a salary, or choose All employees."
        : kind ? accountKind === "customers" ? accountLists?.choices.length ? "Select a customer to see the statement." : "Add a customer first."
            : accountKind === "employees" ? accountLists?.choices.length ? "Select an employee to see the statement." : "Add an employee first."
            : kind === "expenses" ? "Select an expense to see the statement." : incomeLists?.projects.length ? "Select a project to see the statement." : "Add a project first."
        : report === "customers" ? "No customers with a project for these filters."
        : "Nothing is recorded for these filters.";

    return <section className="construction-page construction-page--flat cr-page">
        <PageHead title="Reports" description="Choose a report, then the dates." onExport={data && !error && !kind ? handleExport : undefined}/>

        <nav className="cr-tabs" aria-label="Report types">
            {reports.map(entry => <button key={entry.key} type="button" className={`cr-tab ${entry.key === report ? "is-active" : ""}`} aria-pressed={entry.key === report} onClick={() => open(entry.key)}>
                <Icon name={entry.icon} size={15}/><span>{entry.label}</span>
            </button>)}
        </nav>

        {kind && statementKinds.length > 1 && <div className="cr-dates cr-view" role="group" aria-label="Statement of">{statementKinds.map(entry => <button key={entry.key} type="button" className={entry.key === kind ? "is-active" : undefined} aria-pressed={entry.key === kind} onClick={() => openStatement(entry.key)}>{entry.label}</button>)}</div>}

        <div className="cr-toolbar">
            {(report === "employees" || report === "payroll") && <input type="search" className="cr-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search reports"/>}
            {searchLists.map(({ key, all, options }) => <div key={key} className="cr-list"><SearchSelect value={picked[key] ?? ""} onChange={value => setPicked({ ...picked, [key]: value })} choices={all ? [{ value: "", label: all }, ...options] : options} placeholder={all || (selectText)}/></div>)}
            {selects.map(({ key, all, options }) => <select key={key} aria-label={all} value={picked[key] ?? ""} onChange={event => setPicked({ ...picked, [key]: event.target.value })}>
                <option value="">{all}</option>
                {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>)}
            <div className="cr-dates" role="group" aria-label="Date">
                {DATES.map(([value, text]) => <button key={value} type="button" className={value === dateChoice ? "is-active" : undefined} aria-pressed={value === dateChoice} onClick={() => { setDateChoice(value); setDates(datesOf(value)); }}>{text}</button>)}
            </div>
            {dateChoice === "day" && <DatePicker value={from} onChange={value => setDates([value, value])} placeholder="Date" ariaLabel="Date"/>}
            {dateChoice === "range" && <>
                <DatePicker value={from} max={to || undefined} onChange={value => setDates([value, to])} placeholder="From" ariaLabel="From Date"/>
                <DatePicker value={to} min={from || undefined} onChange={value => setDates([from, value])} placeholder="To" ariaLabel="To Date"/>
            </>}
            {filtered && <button type="button" className="cr-clear" onClick={clear} title="Clear" aria-label="Clear"><Icon name="close" size={14}/></button>}
        </div>

        {error ? <div role="alert" className="alert alert-danger">{error}</div> : !data ? <AppLoader size="table"/> : <div className={kind ? "cr-paper" : "cr-plain"}>
            {figures.length > 0 && <Figures figures={figures}/>}
            {report === "profit-loss" && statements.every(row => !row.income.amount) && statements.some(row => row.costs.amount > 0) && <p className="cr-hint">No money received is registered in these dates, so only expenses show. <Link to="/construction/revenues">Register money received</Link></p>}
            {kind === "expenses" && !waiting && <p className="cr-hint">Only expenses of the company itself. The expenses of a project are in its Project statement.</p>}
            {expenseData && !waiting && expenseData.statements.every(row => !row.amount) && <p className="alert alert-info cr-none">{days ? "The company has no expenses here in these dates, so everything is $0." : "The company has no expenses here yet, so everything is $0."} <Link to="/construction/construction-expenses">Add an expense</Link></p>}
            {(report === "profit-loss" || (kind === "project" && !waiting)) && days && picked.project !== "none" && <p className="cr-hint">Received, expenses and balance are for the chosen dates. The contract, what is left and the profit or loss are until today.</p>}
            {report === "projects" && days && <p className="cr-hint">Received, expenses and balance are for the chosen dates. Left from the contract and contract used are until today.</p>}
            {report === "projects" && projectRows.some(row => row.other_currency) && <p className="cr-hint">Some records in another currency are not included in these figures.</p>}
            {report === "profit-loss" ? statements.map(statement => <div key={statement.currency_code} className={profitLoss!.periods.length > 1 ? "cr-pair" : "cr-stack"}>
                <CostTable statement={statement}/>
                {profitLoss!.periods.length > 1 && <MonthTable statement={statement} periods={profitLoss!.periods}/>}
            </div>) : empty ? <div className="cr-table-card"><p className="construction-muted cr-empty">{emptyText}</p></div> : report === "projects" ? <ProjectCards rows={projectRows} onStatement={id => openStatement("project", { project: String(id) })}/> : kind ? <>
                <div className="cr-statement-bar">
                    <div className="cr-dates cr-view" role="group" aria-label="Statement type">{([[true, "Summary"], [false, "Details"]] as const).map(([value, text]) => <button key={text} type="button" className={value === brief ? "is-active" : undefined} aria-pressed={value === brief} onClick={() => setBrief(value)}>{text}</button>)}</div>
                    <ul className="table-top-head"><ExportTools onExport={handleExport}/></ul>
                </div>
                {income && <StatementSheet statement={income} days={days} brief={brief}/>}
                {accountKind && accountData?.selected && <AccountSheet party={accountData.selected} accounts={accountData.accounts} kind={accountKind} days={days} brief={brief}/>}
                {expenseData && <ExpenseSheet statements={expenseData.statements} name={expenseName} days={days} brief={brief}/>}
            </> : <div className="cr-table-card">
                {report === "customers" && <ReportTable rows={customerRows} columns={CUSTOMER_COLUMNS} rowKey={row => row.key} detail={customerDetail}/>}
                {report === "customers" && <p className="cr-note">{days ? "Paid is for the chosen dates. The balance is until today. Open a customer to see the projects and payments." : "Open a customer to see the projects and payments."}</p>}
                {report === "customers" && customerRows.some(row => row.other_currency) && <p className="cr-note">Some records in another currency are not included in these figures.</p>}
                {report === "employees" && <ReportTable rows={employeeRows} columns={employeeColumns} rowKey={row => row.id}/>}
                {report === "payroll" && <ReportTable rows={salaryRows} columns={SALARY_COLUMNS} rowKey={row => row.key}/>}
                {unpriced > 0 && <p className="cr-note">{`${counted(unpriced, "employee")} worked but have no salary set, so their days cost $0.`} <Link to="/construction/employees">Set salaries</Link></p>}
                {hidden > 0 && <p className="cr-note">{`${counted(hidden, "employee")} without salary or attendance in these dates not shown.`}</p>}
                {report === "payroll" && days && <p className="cr-note">A week or month is shown whole when any of its days is inside the chosen dates.</p>}
            </div>}
        </div>}
    </section>;
}
