import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import ModuleTabs, { ACCOUNTS_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import TableEntries from "../components/TableEntries";
import TableFilters, { type FilterOption, type FilterValues } from "../components/TableFilters";
import { currencySign, money } from "../lib/constructionFigures";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import axiosInstance from "../utils/axios";
import "./attendance.css";

type Transaction = {
    id: string;
    direction: "in" | "out";
    type: string;
    number: string;
    reference: string | null;
    details: string | null;
    date: string;
    recorded_at: string | null;
    amount: string;
    currency_code: string;
    payment_method: string;
    who: string;
};
type Total = { currency_code: string; in: number; out: number; net: number };
type Answer = {
    data: Transaction[];
    total: number;
    last_page: number;
    totals: Total[];
    months: { month: string; totals: Total[] }[];
    filters: { payment_methods: FilterOption[]; users: FilterOption[] };
};

const DIRECTIONS = [{ value: "in", label: "Money in" }, { value: "out", label: "Money out" }];
const TYPES = [
    { value: "revenue", label: "Revenue" }, { value: "salary", label: "Salary" }, { value: "expense", label: "Expense" },
    { value: "supplier", label: "Supplier" }, { value: "other", label: "Other" },
];
const typeLabel = (type: string) => TYPES.find(({ value }) => value === type)?.label ?? type;
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const dayText = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
const recordedText = (value: string | null) => value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const options = (list: FilterOption[] = []) => list.map(({ value, label }) => ({ value: String(value), label }));

/** Accounts → Transactions: all money in and out, filtered by month and more. */
export default function TransactionsPage() {
    const [answer, setAnswer] = useState<Answer | null>(null);
    const [filters, setFilters] = useState<FilterValues>({});
    const [search, setSearch] = useState("");
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    const latest = useRef(0);

    const params = useMemo(() => ({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), search: search.trim() || undefined }), [filters, search]);
    const load = useCallback(async () => {
        const request = ++latest.current;
        setState("loading");
        try {
            const { data } = await axiosInstance.get("/construction/transactions", { params: { ...params, page, per_page: perPage } });
            if (request !== latest.current) return;
            setAnswer(data);
            setState("ready");
        } catch {
            if (request === latest.current) setState("error");
        }
    }, [params, page, perPage]);
    useEffect(() => { void load(); }, [load]);

    const change = (values: FilterValues) => { setFilters(values); setPage(1); };
    const exportTable = async (format: ExportFormat) => {
        try {
            const rows: Transaction[] = [];
            for (let next = 1, last = 1; next <= last; next++) {
                const { data } = await axiosInstance.get<Answer>("/construction/transactions", { params: { ...params, page: next, per_page: 100 } });
                rows.push(...data.data);
                last = data.last_page;
            }
            await exportSheet(format, "Transactions", {
                headers: ["Date", "Recorded", "Number", "Type", "Details", "Reference", "Payment method", "Who", "Currency", "In", "Out"],
                rows: rows.map((row) => {
                    const amount = format === "xlsx" ? Number(row.amount) : Number(row.amount).toLocaleString("en-US", { minimumFractionDigits: 2 });
                    return [dayText(row.date), recordedText(row.recorded_at), row.number, typeLabel(row.type), row.details ?? "", row.reference ?? "", row.payment_method, row.who, currencySign(row.currency_code), row.direction === "in" ? amount : "", row.direction === "out" ? amount : ""];
                }),
            });
        } catch (reason) {
            toast.error((reason as { message?: string })?.message || "The transactions could not be exported.");
        }
    };

    const months = answer?.months ?? [];
    const monthOptions = months.map(({ month }) => ({ value: month, label: monthLabel(month) }));
    if (filters.month && !monthOptions.some(({ value }) => value === filters.month)) monthOptions.push({ value: filters.month, label: monthLabel(filters.month) });
    const rows = state === "ready" ? answer?.data ?? [] : [];
    const lastPage = answer?.last_page ?? 1;

    return <section className="construction-page transactions-page">
        <PageHead title="Transactions" description="All money in and out" onExport={(format) => void exportTable(format)} onRefresh={() => void load()}/>
        <ModuleTabs tabs={ACCOUNTS_TABS}/>
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search number, reference or name" aria-label="Search transactions"/></div>
                <div className="table-tools"><TableFilters dateLabel="Date" values={filters} onChange={change} selects={[
                    { key: "direction", all: "In and out", options: DIRECTIONS },
                    { key: "month", all: "All months", options: monthOptions },
                    { key: "type", all: "All types", options: TYPES },
                    { key: "payment_method_id", all: "All payment methods", options: options(answer?.filters.payment_methods) },
                    { key: "user_id", all: "All users", options: options(answer?.filters.users) },
                ]}/></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table">
                <thead><tr><th>Date</th><th>Recorded</th><th>Number</th><th>Type</th><th>Details</th><th>Reference</th><th>Payment method</th><th>Who</th><th className="week-money">In</th><th className="week-money">Out</th></tr></thead>
                <tbody>
                    {rows.map((row) => <tr key={row.id}>
                        <td className="nowrap">{dayText(row.date)}</td>
                        <td className="nowrap">{recordedText(row.recorded_at)}</td>
                        <td><b>{row.number}</b></td>
                        <td>{typeLabel(row.type)}</td>
                        <td className="transaction-details" title={row.details ?? undefined}>{row.details || "—"}</td>
                        <td>{row.reference || "—"}</td>
                        <td>{row.payment_method || "—"}</td>
                        <td>{row.who}</td>
                        <td className="week-money is-in">{row.direction === "in" ? money(Number(row.amount), row.currency_code) : "—"}</td>
                        <td className="week-money is-out">{row.direction === "out" ? money(Number(row.amount), row.currency_code) : "—"}</td>
                    </tr>)}
                    {!rows.length && <tr><td colSpan={10} className="attendance-empty">{state === "loading" ? "Loading transactions…" : state === "error" ? "The transactions could not be loaded." : "No transactions found."}</td></tr>}
                </tbody>
                {rows.length > 0 && <tfoot>{answer?.totals.map((total) => <tr key={total.currency_code}>
                    <td colSpan={8}>Total {currencySign(total.currency_code)}</td><td className="week-money is-in">{money(total.in, total.currency_code)}</td><td className="week-money is-out">{money(total.out, total.currency_code)}</td>
                </tr>)}</tfoot>}
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={page} perPage={perPage} total={answer?.total ?? 0} onPerPage={(value) => { setPerPage(value); setPage(1); }}/>
                <div className="circle-pagination">
                    <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
                    <b>{page}</b>
                    <button type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>›</button>
                </div>
            </div>
        </div>
    </section>;
}
