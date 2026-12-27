import { dateText } from "../lib/dates";
import { Fragment, useEffect, useState } from "react";
import { counted, money as moneyText } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import StatusBadge from "./StatusBadge";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

type Expense = {
    id: number;
    expense_no: string;
    description: string;
    paid_to: string | null;
    section: string | null;
    amount: number;
    currency_code: string;
    expense_date: string;
    status: string;
    updated_at: string | null;
    who: string;
    who_action: string | null;
};
type Category = { id: number | null; name: string; count: number; subtotal: number; pending_amount: number; expenses: Expense[] };
type ExpensesByCategory = { currency_code: string; categories: Category[]; total: number; pending_amount: number; other_currency_count: number };

/** Every expense of a project, grouped by expense category, with a subtotal for each category and a total. */
export default function ProjectExpenses({ projectId }: { projectId: string }) {
    const [data, setData] = useState<ExpensesByCategory | null>(null);
    const [error, setError] = useState("");
    /** Categories whose expenses are listed; all closed at first so the subtotals read as a summary. */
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
    if (!data.categories.length) return <p className="construction-record-detail__empty">No expenses are recorded for this project yet.</p>;

    const money = (amount: number, currency = data.currency_code) => moneyText(amount, currency);
    const keyOf = (category: Category) => String(category.id ?? "none");
    const toggle = (key: string) => setOpen(current => {
        const next = new Set(current);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });

    return <div className="project-expenses">
        <div className="construction-record-detail__table-wrap"><table>
            <thead><tr>
                <th>Category</th><th>Expense</th><th>Description</th><th>Money given to</th><th>Section</th><th>Date</th><th>Status</th><th>Who</th>
                <th className="project-breakdown__amount">Amount</th>
            </tr></thead>
            <tbody>
                {data.categories.map(category => {
                    const key = keyOf(category);
                    const expanded = open.has(key);
                    return <Fragment key={key}>
                        <tr className="project-expenses__category">
                            <td colSpan={8}>
                                <button type="button" aria-expanded={expanded} onClick={() => toggle(key)}>
                                    <span className="project-expenses__chevron" aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                                    <b>{category.name}</b>
                                    <small>{counted(category.count, "expense")}{category.pending_amount > 0 ? ` · ${money(category.pending_amount)} awaiting approval` : ""}</small>
                                </button>
                            </td>
                            <td className="project-breakdown__amount"><b>{money(category.subtotal)}</b></td>
                        </tr>
                        {expanded && category.expenses.map(expense => <tr key={expense.id}>
                            <td/>
                            <td><span className="record-id">{expense.expense_no}</span></td>
                            <td>{expense.description}</td>
                            <td>{expense.paid_to || "—"}</td>
                            <td>{expense.section ?? "—"}</td>
                            <td>{dateText(expense.expense_date)}</td>
                            <td><StatusBadge value={expense.status}/></td>
                            <td><WhoCell who={expense.who} who_action={expense.who_action}/></td>
                            <td className="project-breakdown__amount">{money(expense.amount, expense.currency_code)}</td>
                        </tr>)}
                        {expanded && <tr className="project-expenses__subtotal">
                            <td colSpan={8} className="project-breakdown__amount">Subtotal · {category.name}</td>
                            <td className="project-breakdown__amount"><b>{money(category.subtotal)}</b></td>
                        </tr>}
                    </Fragment>;
                })}
            </tbody>
            <tfoot><tr className="project-expenses__total">
                <td colSpan={8} className="project-breakdown__amount">Total expenses</td>
                <td className="project-breakdown__amount"><b>{money(data.total)}</b></td>
            </tr></tfoot>
        </table></div>
        {data.pending_amount > 0 && <p className="project-breakdown__note">{`${money(data.pending_amount)} of this total is still awaiting approval. Rejected expenses are not listed.`}</p>}
        {data.other_currency_count > 0 && <p className="project-breakdown__note">{counted(data.other_currency_count, "expense")} in another currency are listed but not added to the subtotals.</p>}
    </div>;
}
