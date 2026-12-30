import { dateText } from "../lib/dates";
import { Fragment, useEffect, useState } from "react";
import { counted, money as moneyText, percent } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type Expense = {
    id: number | string;
    expense_no: string | null;
    description: string;
    paid_to: string | null;
    section: string | null;
    amount: number;
    currency_code: string;
    expense_date: string | null;
    /** Null for wages: a week is paid for all projects together. */
    status: string | null;
    who: string | null;
    who_action: string | null;
};
/** An expense category, or "workers", "materials", "rentals", "wages" or "payroll". */
type Category = { id: number | string | null; name: string; count: number; subtotal: number; expenses: Expense[] };
type ExpensesByCategory = { currency_code: string; sections: { code: string; name: string }[]; categories: Category[]; total: number; other_currency_count: number; salaries_hidden: boolean };

/** Everything a project costs, in the sections of the project: Structural, Finishing and Other Expenses, each with its own rows and total. */
export default function ProjectExpenses({ projectId }: { projectId: string }) {
    const [data, setData] = useState<ExpensesByCategory | null>(null);
    const [error, setError] = useState("");
    /** Groups whose expenses are listed; all closed at first so the subtotals read as a summary. */
    const [open, setOpen] = useState<Set<string>>(new Set());

    useEffect(() => {
        let current = true;
        axiosInstance.get(`/construction/projects/${projectId}/expenses`)
            .then(response => { if (current) { setData(response.data.data); setError(""); } })
            .catch((requestError: unknown) => { if (current) setError(apiError(requestError)); });
        return () => { current = false; };
    }, [projectId]);

    if (error) return <div role="alert" className="alert alert-danger">{error}</div>;
    if (!data) return <AppLoader size="table"/>;

    const money = (amount: number, currency = data.currency_code) => moneyText(amount, currency);
    const sum = (rows: Expense[]) => Math.round(rows.filter(row => row.currency_code === data.currency_code).reduce((total, row) => total + Number(row.amount), 0) * 100) / 100;
    const share = (amount: number) => percent(data.total > 0 ? amount / data.total * 100 : 0);
    const toggle = (key: string) => setOpen(current => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });

    const named = data.sections.filter(section => section.code !== "other").map(section => section.name);
    const sections = data.sections.map(section => {
        const other = section.code === "other";
        const groups = data.categories.map(category => {
            const rows = category.expenses.filter(row => other ? !named.includes(row.section ?? "") : row.section === section.name);
            return { key: `${section.code}-${category.id ?? "none"}`, name: category.name, rows, total: sum(rows), plain: other && typeof category.id !== "string" };
        }).filter(group => group.rows.length > 0);
        // The expenses of Other Expenses go by their own names, so they are one group; salaries are a group beside it.
        const plain = groups.filter(group => group.plain).flatMap(group => group.rows).sort((a, b) => String(b.expense_date ?? "").localeCompare(String(a.expense_date ?? "")));
        const all = groups.flatMap(group => group.rows);
        const lists = [...(plain.length ? [{ key: `${section.code}-own`, name: section.name, rows: plain, total: sum(plain) }] : []), ...groups.filter(group => !group.plain)];
        return { ...section, groups: lists, count: all.length, total: sum(all) };
    });

    const line = (expense: Expense) => <tr key={expense.id} className="project-expenses__line">
        <td>{expense.expense_no ? <span className="record-id">{expense.expense_no}</span> : "—"}</td>
        <td>{expense.description}</td>
        <td>{expense.paid_to || "—"}</td>
        <td>{dateText(expense.expense_date) || "—"}</td>
        <td>{expense.status ? <StatusBadge value={expense.status.replace(/_/g, " ")}/> : "—"}</td>
        <td className="project-breakdown__amount">{money(expense.amount, expense.currency_code)}</td>
        <td>{expense.who ? <WhoCell who={expense.who} who_action={expense.who_action}/> : "—"}</td>
    </tr>;

    return <div className="project-expenses">
        <div className="record-figures">
            {sections.map(section => <div key={section.code}><span>{section.name}</span><strong>{money(section.total)}</strong><small>{`${share(section.total)} of all expenses`}</small></div>)}
            <div><span>Total expenses</span><strong>{money(data.total)}</strong><small>{counted(sections.reduce((count, section) => count + section.count, 0), "expense")}</small></div>
        </div>

        {sections.map(section => <section key={section.code} className="project-expenses__section">
            <header><h4>{section.name}</h4><small>{counted(section.count, "expense")}</small><b>{money(section.total)}</b></header>
            {section.count === 0 ? <p className="construction-record-detail__empty">No expenses here yet.</p> : <div className="construction-record-detail__table-wrap project-expenses__table"><table>
                <colgroup><col style={{ width: "13%" }}/><col style={{ width: "26%" }}/><col style={{ width: "16%" }}/><col style={{ width: "15%" }}/><col style={{ width: "11%" }}/><col style={{ width: "9%" }}/><col style={{ width: "10%" }}/></colgroup>
                <thead><tr><th>Expense</th><th>Description</th><th>Money given to</th><th>Date</th><th>Status</th><th className="project-breakdown__amount">Amount</th><th>Who</th></tr></thead>
                <tbody>
                    {section.groups.map(group => <Fragment key={group.key}>
                        <tr className="project-expenses__category">
                            <td colSpan={5}><button type="button" aria-expanded={open.has(group.key)} onClick={() => toggle(group.key)}>
                                <span className="project-expenses__chevron" aria-hidden="true">{open.has(group.key) ? "▾" : "▸"}</span>
                                <b>{group.name}</b>
                                <small>{counted(group.rows.length, "expense")}</small>
                            </button></td>
                            <td className="project-breakdown__amount"><b>{money(group.total)}</b></td>
                            <td/>
                        </tr>
                        {open.has(group.key) && group.rows.map(line)}
                    </Fragment>)}
                </tbody>
                <tfoot><tr className="project-expenses__total">
                    <td colSpan={5}><b>Total</b></td>
                    <td className="project-breakdown__amount"><b>{money(section.total)}</b></td>
                    <td/>
                </tr></tfoot>
            </table></div>}
        </section>)}
        {data.salaries_hidden && <p className="project-breakdown__note">Salaries are not shown here, because you do not have permission to see them.</p>}
        {data.other_currency_count > 0 && <p className="project-breakdown__note">{counted(data.other_currency_count, "expense")} in another currency are listed but not added to the subtotals.</p>}
    </div>;
}
