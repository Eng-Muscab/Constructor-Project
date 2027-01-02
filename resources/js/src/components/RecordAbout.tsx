import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePermission } from "../hooks/usePermission";
import { counted, money, percent } from "../lib/constructionFigures";
import { dateText } from "../lib/dates";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";

export type RecordKind = "projects" | "payments" | "salaries";
type Total = { currency_code: string; contract_amount?: number; earned?: number; paid_amount: number; balance: number };
type Project = { id: number; reference?: string | null; name: string; status?: string; currency_code?: string; contract_amount?: number; paid_amount?: number; balance?: number; days?: number; first_day?: string; last_day?: string; earned?: number };
export type Payment = { id: number | string; payment_no: string | null; payment_date: string | null; amount: number | string; currency_code?: string; payment_method: string | null; project_name?: string; notes?: string | null; reference?: string | null; period_name?: string | null; who?: string | null; who_action?: string | null };
export type Salary = { key: string; record_id?: number; basic_amount?: number | string; allowances?: number | string; deductions?: number | string; charged_at?: string | null; type: string; period: string | null; start_date: string; end_date: string; days: number | null; earned: number; paid: number; balance: number; status: string };
/** What belongs to a customer (projects and money) or to an employee (salaries). */
export type RecordAbout = {
    money_visible?: boolean; totals?: Total[]; projects?: Project[]; payments: Payment[]; salaries?: Salary[]; title?: string | null;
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

/** The list of one tab. */
export function RecordTable({ kind, about, resource }: { kind: RecordKind; about: RecordAbout; resource: string }) {
    const { hasPermission } = usePermission();
    const seesMoney = !!about.money_visible;
    const project = (row: Project) => hasPermission("view projects") ? <Link to={`/construction/projects/${row.id}`}>{row.name}</Link> : row.name;
    const amount = (value: unknown, currency = "USD") => <td className="record-num">{money(Number(value ?? 0), currency)}</td>;

    if (kind === "projects") return <Table heads={[["Project"], ["Status"], ...(seesMoney ? [["Contract", true], ["Paid", true], ["Balance", true]] as [string, boolean][] : [])]} empty="This customer has no projects yet.">
        {(about.projects ?? []).map(row => <tr key={row.id}><td><b>{project(row)}</b><small className="record-sub">{row.reference}</small></td><td>{badge(row.status)}</td>{seesMoney && <>{amount(row.contract_amount, row.currency_code)}{amount(row.paid_amount, row.currency_code)}{amount(row.balance, row.currency_code)}</>}</tr>)}
    </Table>;
    return <Table heads={[["Receipt No"], ["Date"], ["Project"], ["Payment method"], ["Details"], ["Amount", true]]} empty="This customer has not paid anything yet.">
        {about.payments.map(row => <tr key={row.id}><td>{row.payment_no}</td><td>{dateText(row.payment_date)}</td><td>{row.project_name}</td><td>{row.payment_method ?? "—"}</td><td>{row.notes || "—"}</td>{amount(row.amount, row.currency_code)}</tr>)}
    </Table>;
}
