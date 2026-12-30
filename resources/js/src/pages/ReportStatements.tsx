import { Fragment, useState, type ReactNode } from "react";
import Icon from "../components/Icon";
import { money } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import type { Cell, Sheet } from "../lib/spreadsheet";

export type StatementKind = "project" | "customers" | "expenses" | "employees";
export type AccountKind = "customers" | "employees";
type Party = { id: number; name: string; hint: string };
type AccountLine = { id: string; date: string | null; number: string | null; name: string; details: string | null; charge: number; paid: number; balance: number };
/** What one customer or employee was charged and paid in one currency. */
export type Account = { currency_code: string; opening: number; lines: AccountLine[]; charges: { name: string; amount: number }[]; charged_amount: number; paid_amount: number; balance: number };
export type AccountData = { choices: Party[]; selected: Party | null; accounts: Account[] };
/** What was charged, what was paid of it until today, and what is still to pay. */
type Owed = { amount: number; paid: number; balance: number };
type ExpenseLine = { id: number | string; date: string | null; number: string | null; name: string; details: string | null } & Owed;
export type ExpenseStatement = { currency_code: string; groups: ({ name: string; lines: ExpenseLine[] } & Owed)[] } & Owed;
export type ExpenseData = { categories: { id: number; name: string; code: string | null }[]; statements: ExpenseStatement[] };
export type SummaryLine = { label: string; amount: number; kind?: "total" | "balance" | "part" };

export const STATEMENT_KINDS: { key: StatementKind; label: string }[] = [
    { key: "project", label: "Project" },
    { key: "customers", label: "Customer" },
    { key: "expenses", label: "Expenses" },
    { key: "employees", label: "Employee" },
];

export const ACCOUNT_WORDS = {
    customers: { title: "Customer Statement", charged: "Total charged", paid: "Total paid", balance: "Balance (still to pay)", charge: "Charged", none: "Nothing is charged or paid in these dates." },
    employees: { title: "Employee Statement", charged: "Total charged", paid: "Total paid", balance: "Balance (still owed)", charge: "Charged", none: "Nothing is charged or paid in these dates." },
};
const OPENING = "Balance before these dates";

const accountSummary = (account: Account, kind: AccountKind): SummaryLine[] => [
    ...(account.opening ? [{ label: OPENING, amount: account.opening }] : []),
    ...account.charges.map(charge => ({ label: charge.name, amount: charge.amount })),
    { label: ACCOUNT_WORDS[kind].charged, amount: account.charged_amount, kind: "total" },
    { label: ACCOUNT_WORDS[kind].paid, amount: account.paid_amount, kind: "total" },
    { label: ACCOUNT_WORDS[kind].balance, amount: account.balance, kind: "balance" },
];
/** Names and totals only. The parts of a name are closed until it is clicked. */
export function SummaryTable({ lines, currency, tone }: { lines: SummaryLine[]; currency: string; tone?: (amount: number) => string }) {
    const [opened, setOpened] = useState<Set<string>>(new Set());
    const toggle = (name: string) => setOpened(current => { const next = new Set(current); if (!next.delete(name)) next.add(name); return next; });
    const rows: (SummaryLine & { parts: SummaryLine[] })[] = [];
    lines.forEach(line => { if (line.kind === "part") rows[rows.length - 1]?.parts.push(line); else rows.push({ ...line, parts: [] }); });
    return <div className="table-wrap"><table className="table cr-brief">
        <thead><tr><th>Name</th><th className="cr-num">Total</th></tr></thead>
        <tbody>{rows.map((line, index) => { const open = opened.has(line.label); return <Fragment key={index}>
            <tr className={`${line.kind ? `is-${line.kind}` : ""} ${line.parts.length ? "has-parts" : ""}`} onClick={line.parts.length ? () => toggle(line.label) : undefined}>
                <td>{line.parts.length ? <button type="button" className="cr-part-toggle" aria-expanded={open}><Icon name="chevron" size={14}/><span>{line.label}</span></button> : line.label}</td>
                <td className={`cr-num ${line.kind === "balance" && tone ? tone(line.amount) : ""}`}>{money(line.amount, currency)}</td>
            </tr>
            {open && line.parts.map((part, place) => <tr key={place} className="is-part"><td><span className="cr-part">{part.label}</span></td><td className="cr-num">{money(part.amount, currency)}</td></tr>)}
        </Fragment>; })}</tbody>
    </table></div>;
}

export function StatementHead({ title, name, hint, days }: { title: string; name: ReactNode; hint: string; days: string }) {
    return <div className="cr-statement-head">
        <h2>{title}</h2>
        <b>{name}</b>
        {hint && <small>{hint}</small>}
        <small>{days || "All dates"}</small>
    </div>;
}

export function AccountSheet({ party, accounts, kind, days, brief }: { party: Party; accounts: Account[]; kind: AccountKind; days: string; brief: boolean }) {
    const words = ACCOUNT_WORDS[kind];
    return <>{accounts.map(account => {
        const amount = (value: number) => money(value, account.currency_code);
        return <div key={account.currency_code} className="cr-table-card cr-statement">
            <StatementHead title={words.title} name={party.name} hint={party.hint} days={days}/>
            {brief ? <SummaryTable lines={accountSummary(account, kind)} currency={account.currency_code}/> : <div className="table-wrap"><table className="table">
                <thead><tr><th>Date</th><th>No</th><th>Name</th><th>Details</th><th className="cr-num">{words.charge}</th><th className="cr-num">Paid</th><th className="cr-num">Balance</th></tr></thead>
                <tbody>
                    {!!account.opening && <tr><td colSpan={6}>{OPENING}</td><td className="cr-num">{amount(account.opening)}</td></tr>}
                    {account.lines.map(line => <tr key={line.id}><td>{line.date ? dateText(line.date) : "—"}</td><td>{line.number ?? "—"}</td><td>{line.name}</td><td>{line.details ?? "—"}</td><td className="cr-num">{line.charge ? amount(line.charge) : "—"}</td><td className="cr-num">{line.paid ? amount(line.paid) : "—"}</td><td className="cr-num">{amount(line.balance)}</td></tr>)}
                    {!account.lines.length && <tr><td colSpan={7} className="construction-muted">{words.none}</td></tr>}
                </tbody>
                <tfoot className="cr-tfoot"><tr><td colSpan={4}>Total</td><td className="cr-num">{amount(account.charged_amount)}</td><td className="cr-num">{amount(account.paid_amount)}</td><td className="cr-num">{amount(account.balance)}</td></tr></tfoot>
            </table></div>}
        </div>;
    })}</>;
}

/** One section of a statement: its name and total, closed until it is clicked. */
export function Fold({ name, total, children }: { name: string; total: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    return <div className="cr-table-card cr-statement">
        <button type="button" className={`cr-table-head cr-fold ${open ? "" : "is-closed"}`} aria-expanded={open} onClick={() => setOpen(!open)}>
            <Icon name="chevron" size={16}/><h2>{name}</h2><b>{total}</b>
        </button>
        {open && children}
    </div>;
}

export function ExpenseSheet({ statements, name, days, brief }: { statements: ExpenseStatement[]; name: string; days: string; brief: boolean }) {
    return <>{statements.map(statement => {
        const amount = (value: number) => money(value, statement.currency_code);
        const owed = (row: Owed) => <><td className="cr-num">{amount(row.amount)}</td><td className="cr-num">{amount(row.paid)}</td><td className="cr-num">{amount(row.balance)}</td></>;
        const heads = <><th className="cr-num">Charged</th><th className="cr-num">Paid</th><th className="cr-num">Balance</th></>;
        const used = statement.groups.filter(group => group.lines.length);
        const totals = <div className="cr-table-card cr-statement">
            <StatementHead title="Expense Statement" name={name} hint="" days={days}/>
            <div className="table-wrap"><table className="table cr-brief cr-owed">
                <thead><tr><th>Expense category</th>{heads}</tr></thead>
                <tbody>
                    {statement.groups.map((group, index) => <tr key={index}><td>{group.name}</td>{owed(group)}</tr>)}
                    <tr className="is-balance"><td>Total expenses</td>{owed(statement)}</tr>
                </tbody>
            </table></div>
        </div>;
        if (brief || !used.length) return <Fragment key={statement.currency_code}>{totals}</Fragment>;
        return <div key={statement.currency_code} className="cr-stack">
            <div className="cr-table-card cr-statement"><StatementHead title="Expense Statement" name={name} hint="" days={days}/></div>
            {used.map((group, place) => <Fold key={`${name}-${place}`} name={group.name} total={amount(group.amount)}>
                <div className="table-wrap"><table className="table cr-expense-table">
                    <thead><tr><th>Date</th><th>No</th><th>Name</th><th>Paid to</th>{heads}</tr></thead>
                    <tbody>{group.lines.map(line => <tr key={line.id}><td>{line.date ? dateText(line.date) : "—"}</td><td>{line.number ?? "—"}</td><td>{line.name}</td><td>{line.details ?? "—"}</td>{owed(line)}</tr>)}</tbody>
                    <tfoot className="cr-tfoot"><tr><td colSpan={4}>Total {group.name}</td>{owed(group)}</tr></tfoot>
                </table></div>
            </Fold>)}
            <div className="cr-table-card cr-result"><dl>
                <div><dt>Total charged</dt><dd>{amount(statement.amount)}</dd></div>
                <div><dt>Total paid</dt><dd>{amount(statement.paid)}</dd></div>
                <div><dt>Balance (still to pay)</dt><dd>{amount(statement.balance)}</dd></div>
            </dl></div>
        </div>;
    })}</>;
}

type Amount = (value: Cell, currency?: string) => Cell;
/** With more than one currency each part starts with its own code. */
const parts = <T extends { currency_code: string }>(rows: T[], width: number, lines: (row: T) => Cell[][]): Cell[][] => rows.flatMap(row => [...(rows.length > 1 ? [[row.currency_code, ...Array(width - 1).fill("")] as Cell[]] : []), ...lines(row)]);
export const summarySheet = <T extends { currency_code: string }>(rows: T[], summary: (row: T) => SummaryLine[], amount: Amount): Sheet => {
    // A part is set in under its name, which also keeps it apart from a total with the same name.
    const label = (line: SummaryLine) => line.kind === "part" ? `${"\u00a0".repeat(6)}${line.label}` : line.label;
    const bold = new Set(rows.flatMap(row => summary(row).filter(line => line.kind && line.kind !== "part").map(label)));
    return { headers: ["Name", "Total"], isBold: row => bold.has(String(row[0])), rows: parts(rows, 2, row => summary(row).map(line => [label(line), amount(line.amount, row.currency_code)])) };
};

export const accountExport = (accounts: Account[], kind: AccountKind, brief: boolean, amount: Amount): Sheet => brief ? summarySheet(accounts, account => accountSummary(account, kind), amount) : {
    headers: ["Date", "No", "Name", "Details", ACCOUNT_WORDS[kind].charge, "Paid", "Balance"],
    isBold: row => row[0] === "" && row[1] === "",
    landscape: true,
    rows: parts(accounts, 7, account => {
        const text = (value: number) => amount(value, account.currency_code);
        return [
            ...(account.opening ? [["", "", OPENING, "", "", "", text(account.opening)]] : []),
            ...account.lines.map((line): Cell[] => [line.date ? dateText(line.date) : "—", line.number ?? "", line.name, line.details ?? "", line.charge ? text(line.charge) : "", line.paid ? text(line.paid) : "", text(line.balance)]),
            ["", "", "Total", "", text(account.charged_amount), text(account.paid_amount), text(account.balance)],
        ];
    }),
};

export const expenseExport = (statements: ExpenseStatement[], brief: boolean, amount: Amount): Sheet => {
    const owed = (row: Owed, currency: string) => [row.amount, row.paid, row.balance].map(value => amount(value, currency));
    if (brief) return {
        headers: ["Expense category", "Charged", "Paid", "Balance"],
        isBold: row => row[0] === "Total expenses",
        rows: parts(statements, 4, statement => [...statement.groups, { ...statement, name: "Total expenses" }].map(row => [row.name, ...owed(row, statement.currency_code)])),
    };
    return {
        headers: ["Date", "No", "Name", "Paid to", "Charged", "Paid", "Balance"],
        isBold: row => row[0] === "" && row[1] === "",
        landscape: true,
        rows: parts(statements, 7, statement => [
            ...statement.groups.filter(group => group.lines.length).flatMap((group): Cell[][] => [
                ["", "", group.name.toUpperCase(), "", "", "", ""],
                ...group.lines.map((line): Cell[] => [line.date ? dateText(line.date) : "—", line.number ?? "", line.name, line.details ?? "", ...owed(line, statement.currency_code)]),
                ["", "", `Total ${group.name}`, "", ...owed(group, statement.currency_code)],
            ]),
            ["", "", "Total expenses", "", ...owed(statement, statement.currency_code)],
        ]),
    };
};
