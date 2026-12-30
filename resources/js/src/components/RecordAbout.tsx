import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePermission } from "../hooks/usePermission";
import { counted, money, percent } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";

export type RecordKind = "projects" | "payments" | "attendance" | "salaries";
type Total = { currency_code: string; contract_amount?: number; earned?: number; paid_amount: number; balance: number };
type Project = { id: number; reference?: string | null; name: string; status?: string; currency_code?: string; contract_amount?: number; paid_amount?: number; balance?: number; days?: number; first_day?: string; last_day?: string; earned?: number };
export type Payment = { id: number | string; payment_no: string | null; payment_date: string | null; amount: number | string; currency_code?: string; payment_method: string | null; project_name?: string; notes?: string | null; reference?: string | null; period_name?: string | null; who?: string | null; who_action?: string | null };
type Day = { id: number; attendance_date: string; status: string; project_name: string; amount?: number | string; who: string | null; who_action?: string | null };
export type Salary = { key: string; record_id?: number; basic_amount?: number | string; allowances?: number | string; deductions?: number | string; charged_at?: string | null; type: string; period: string | null; start_date: string; end_date: string; days: number | null; earned: number; paid: number; balance: number; status: string };
/** What belongs to a customer or an employee: projects, money and, for employees, days and salaries. */
export type RecordAbout = {
    money_visible?: boolean; totals?: Total[]; projects?: Project[]; payments: Payment[]; attendance: Day[]; salaries?: Salary[];
    department?: string | null; title?: string | null; last_day?: string | null; days_worked?: number; days_absent?: number;
};

/** One amount per currency; nothing yet is $0. */
const sums = (about: RecordAbout, key: "contract_amount" | "earned" | "paid_amount" | "balance") =>
    about.totals?.length ? about.totals.map(total => money(total[key] ?? 0, total.currency_code)).join(" + ") : money(0, "USD");

/** The figures that matter most, above the tabs. */
export function RecordFigures({ about, resource, salary }: { about: RecordAbout; resource: string; salary?: string }) {
    const one = about.totals?.length === 1 ? about.totals[0] : null;
    const share = one?.contract_amount ? `${percent((one.contract_amount - one.balance) / one.contract_amount * 100)} of the contract` : "Received from customers";
    const figures: [string, string, string][] = resource === "customers" ? [
        ["Projects", String(about.projects?.length ?? 0), "Of this customer"],
        ...(about.money_visible ? [["Contracts", sums(about, "contract_amount"), "Agreed with the customer"], ["Paid", sums(about, "paid_amount"), share], ["Balance", sums(about, "balance"), "Still has to be paid"]] as [string, string, string][] : []),
    ] : [
        ...(about.money_visible ? [["Salary", salary || "Not set", "Saved salary"], ["Charged", sums(about, "earned"), "Salary charges"], ["Paid", sums(about, "paid_amount"), "Salaries paid"], ["Balance", sums(about, "balance"), "Unpaid until today"]] as [string, string, string][] : []),
        // Company staff have no attendance on projects.
        ...(about.attendance.length ? [["Days worked", String(about.days_worked ?? 0), `${about.days_absent ?? 0} days absent`]] as [string, string, string][] : []),
    ];
    if (!figures.length) return null;
    return <div className="record-figures">{figures.map(([label, value, note]) => <div key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>;
}

export const Table = ({ heads, empty, children }: { heads: [string, boolean?][]; empty: string; children: ReactNode[] }) => children.length
    ? <div className="construction-record-detail__table-wrap"><table>
        <thead><tr>{heads.map(([text, amount]) => <th key={text} className={amount ? "record-num" : undefined}>{text}</th>)}</tr></thead>
        <tbody>{children}</tbody>
    </table></div>
    : <p className="construction-record-detail__empty">{empty}</p>;

const badge = (status?: string) => status ? <StatusBadge value={status.replace(/_/g, " ")}/> : "—";
const days = (from?: string, to?: string) => from === to ? dateText(from) : `${dateText(from)} – ${dateText(to)}`;

/** The list of one tab. */
export function RecordTable({ kind, about, resource }: { kind: RecordKind; about: RecordAbout; resource: string }) {
    const { hasPermission } = usePermission();
    const seesMoney = !!about.money_visible;
    const project = (row: Project) => hasPermission("view projects") ? <Link to={`/construction/projects/${row.id}`}>{row.name}</Link> : row.name;
    const amount = (value: unknown, currency = "USD") => <td className="record-num">{money(Number(value ?? 0), currency)}</td>;

    if (kind === "projects" && resource === "customers") return <Table heads={[["Project"], ["Status"], ...(seesMoney ? [["Contract", true], ["Paid", true], ["Balance", true]] as [string, boolean][] : [])]} empty="This customer has no projects yet.">
        {(about.projects ?? []).map(row => <tr key={row.id}><td><b>{project(row)}</b><small className="record-sub">{row.reference}</small></td><td>{badge(row.status)}</td>{seesMoney && <>{amount(row.contract_amount, row.currency_code)}{amount(row.paid_amount, row.currency_code)}{amount(row.balance, row.currency_code)}</>}</tr>)}
    </Table>;
    if (kind === "projects") return <Table heads={[["Project"], ["Days worked", true], ["Dates"], ...(seesMoney ? [["Earned", true]] as [string, boolean][] : [])]} empty="This employee has not worked on a project yet.">
        {(about.projects ?? []).map(row => <tr key={row.id}><td><b>{project(row)}</b></td><td className="record-num">{row.days}</td><td>{days(row.first_day, row.last_day)}</td>{seesMoney && amount(row.earned)}</tr>)}
    </Table>;
    if (kind === "attendance") return <Table heads={[["Date"], ["Project"], ["Status"], ...(seesMoney ? [["Earned", true]] as [string, boolean][] : []), ["Who"]]} empty="No attendance is marked for this employee yet.">
        {about.attendance.map(row => <tr key={row.id}><td>{dateText(row.attendance_date)}</td><td>{row.project_name}</td><td>{badge(row.status)}</td>{seesMoney && amount(row.amount)}<td><WhoCell who={row.who ?? undefined} who_action={row.who_action ?? undefined}/></td></tr>)}
    </Table>;
    return <Table heads={[["Receipt No"], ["Date"], ["Project"], ["Payment method"], ["Details"], ["Amount", true]]} empty="This customer has not paid anything yet.">
        {about.payments.map(row => <tr key={row.id}><td>{row.payment_no}</td><td>{dateText(row.payment_date)}</td><td>{row.project_name}</td><td>{row.payment_method ?? "—"}</td><td>{row.notes || "—"}</td>{amount(row.amount, row.currency_code)}</tr>)}
    </Table>;
}
