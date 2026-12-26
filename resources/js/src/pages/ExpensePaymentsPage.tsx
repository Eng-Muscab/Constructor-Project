import { useCallback, useEffect, useMemo, useState } from "react";
import DataTable, { Column } from "../components/DataTable";
import ModuleTabs, { EXPENSE_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import StatusBadge from "../components/StatusBadge";
import { useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { dateText } from "../lib/dates";
import { money } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import "./construction-resource-people.css";

type ExpensePayment = {
    id: string;
    payment_no: string;
    payment_date: string;
    status: string;
    reference: string | null;
    currency_code: string | null;
    amount: number | string;
    expense_no: string;
    description: string;
    category: string | null;
    project_name: string | null;
    payment_method: string | null;
    created_at: string | null;
    who: string;
    who_action: string | null;
};

const FILTERS = {
    selects: [
        { key: "category", all: "All categories", value: (row: ExpensePayment) => row.category ?? "" },
        { key: "project", all: "All projects", value: (row: ExpensePayment) => row.project_name ?? "" },
    ],
    dateLabel: "Payment date",
    date: (row: ExpensePayment) => row.payment_date,
};

/** Expense › Expense Payments: every payment made against an expense charge. Payments are made from the Expense Charges tab. */
export default function ExpensePaymentsPage() {
    const [rows, setRows] = useState<ExpensePayment[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const response = await axiosInstance.get("/construction/expense-payments");
            setRows((response.data?.data ?? []).map((row: ExpensePayment) => ({ ...row, id: String(row.id) })));
            setError("");
        } catch (requestError) {
            setError(apiError(requestError));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void load(); }, [load]);

    const shown = useRowFilters(rows, FILTERS);
    const total = rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);

    const columns: Column<ExpensePayment>[] = useMemo(() => [
        { key: "payment_no", header: "Payment", sortable: true, render: row => <span className="record-id">{row.payment_no}</span> },
        { key: "expense_no", header: "Expense", sortable: true, render: row => <span className="record-id">{row.expense_no}</span> },
        { key: "description", header: "Name", sortable: true, render: row => <strong>{row.description}</strong> },
        { key: "category", header: "Category", sortable: true, value: row => row.category ?? "" },
        { key: "project_name", header: "Project", sortable: true, value: row => row.project_name ?? "" },
        { key: "amount", header: "Amount", align: "right", sortable: true, value: row => Number(row.amount), render: row => <strong>{money(Number(row.amount), row.currency_code ?? "USD")}</strong> },
        { key: "payment_method", header: "Payment Method", sortable: true, value: row => row.payment_method ?? "" },
        { key: "payment_date", header: "Payment Date", sortable: true, render: row => dateText(row.payment_date) || "—" },
        { key: "reference", header: "Reference", value: row => row.reference ?? "" },
        { key: "status", header: "Status", sortable: true, render: row => <StatusBadge value={row.status}/> },
        whoColumn(),
    ], []);

    return <section className="construction-page construction-page--flat">
        <PageHead title="Expense Payments" description="Payments made against expense charges. Pay an approved charge from the Expense Charges tab." onRefresh={() => void load()}/>
        <ModuleTabs tabs={EXPENSE_TABS}/>
        {error && <div role="alert" className="alert alert-danger">{error}</div>}
        <div className="payroll-summary-grid">
            <article className="employee-summary-card employee-summary-card--total"><span>Payments</span><strong>{rows.length}</strong></article>
            <article className="employee-summary-card employee-summary-card--active"><span>Total Paid</span><strong>{money(total, rows[0]?.currency_code ?? "USD")}</strong></article>
        </div>
        <DataTable title="Expense Payments" rows={shown.rows} filters={shown.filters} columns={columns} loading={loading} emptyText="No expense payments yet."/>
    </section>;
}
