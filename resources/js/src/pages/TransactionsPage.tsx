import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import ModuleTabs, { ACCOUNTS_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import TableEntries from "../components/TableEntries";
import TablePages from "../components/TablePages";
import AppLoader from "../components/AppLoader";
import DeleteDialog, { CANCEL_PAYMENT_WORDS } from "../components/DeleteDialog";
import Icon from "../components/Icon";
import TableFilters, { type FilterOption, type FilterValues } from "../components/TableFilters";
import { currencySign, money } from "../lib/constructionFigures";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { useDebounced } from "../hooks/useDebounced";
import { usePermission } from "../hooks/usePermission";
import axiosInstance from "../utils/axios";
import "./attendance.css";

type Transaction = {
    id: string;
    /** Only money out can be cancelled; a receipt is changed in Receipts. */
    payment_id: number | null;
    cancel_reason: string | null;
    cancelled_by: string | null;
    cancelled_at: string | null;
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
    { value: "revenue", label: "Receipt" }, { value: "salary", label: "Salary" }, { value: "expense", label: "Expense" },
    { value: "engineer", label: "Engineer" }, { value: "worker", label: "Site worker" }, { value: "material", label: "Material" }, { value: "rental", label: "Rental" },
    { value: "supplier", label: "Supplier" }, { value: "other", label: "Other" },
];
const typeLabel = (type: string) => TYPES.find(({ value }) => value === type)?.label ?? type;
const monthLabel = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const recordedText = (value: string | null) => value ? new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const options = (list: FilterOption[] = []) => list.map(({ value, label }) => ({ value: String(value), label }));

/** Accounts → Transactions: all money in and out, filtered by month and more. */
export default function TransactionsPage() {
    const [answer, setAnswer] = useState<Answer | null>(null);
    const [filters, setFilters] = useState<FilterValues>({});
    const [search, setSearch] = useState("");
    const settledSearch = useDebounced(search);
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    const latest = useRef(0);
    const { hasPermission } = usePermission();
    const showsCancelled = filters.status === "cancelled";
    const canCancel = hasPermission("manage cancelled payments") && !showsCancelled;
    const [target, setTarget] = useState<Transaction | null>(null);
    const [cancelling, setCancelling] = useState(false);
    const [cancelError, setCancelError] = useState("");

    const params = useMemo(() => ({ ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)), search: settledSearch.trim() || undefined }), [filters, settledSearch]);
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
    const cancelPayment = async (reason: string) => {
        setCancelling(true);
        setCancelError("");
        try {
            await axiosInstance.delete(`/construction/payments/${target?.payment_id}`, { data: { reason } });
            toast.success("Payment cancelled.");
            setTarget(null);
            void load();
        } catch (failure) {
            setCancelError((failure as { message?: string })?.message || "The payment could not be cancelled.");
        } finally {
            setCancelling(false);
        }
    };
    const exportTable = async (format: ExportFormat) => {
        try {
            const rows: Transaction[] = [];
            for (let next = 1, last = 1; next <= last; next++) {
                const { data } = await axiosInstance.get<Answer>("/construction/transactions", { params: { ...params, page: next, per_page: 100 } });
                rows.push(...data.data);
                last = data.last_page;
            }
            await exportSheet(format, showsCancelled ? "Cancelled payments" : "Transactions", {
                headers: ["Date", "Recorded", "Number", "Type", "Details", "Reference", "Payment method", "Who", "Currency", "In", "Out", ...(showsCancelled ? ["Cancelled by", "Cancelled", "Reason"] : [])],
                rows: rows.map((row) => {
                    const amount = format === "xlsx" ? Number(row.amount) : Number(row.amount).toLocaleString("en-US", { minimumFractionDigits: 2 });
                    return [recordedText(row.date), recordedText(row.recorded_at), row.number, typeLabel(row.type), row.details ?? "", row.reference ?? "", row.payment_method, row.who, currencySign(row.currency_code), row.direction === "in" ? amount : "", row.direction === "out" ? amount : "", ...(showsCancelled ? [row.cancelled_by ?? "", recordedText(row.cancelled_at), row.cancel_reason ?? ""] : [])];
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

    return <section className="construction-page construction-page--flat transactions-page">
        <PageHead title="Transactions" description="All money in and out" onExport={(format) => void exportTable(format)} onRefresh={() => void load()}/>
        <ModuleTabs tabs={ACCOUNTS_TABS}/>
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search number, reference or name" aria-label="Search transactions"/></div>
                <div className="table-tools"><TableFilters dateLabel="Date" values={filters} onChange={change} selects={[
                    { key: "status", all: "Without cancelled", options: [{ value: "cancelled", label: "Cancelled payments" }] },
                    { key: "direction", all: "In and out", options: DIRECTIONS },
                    { key: "month", all: "All months", options: monthOptions },
                    { key: "type", all: "All types", options: TYPES },
                    { key: "payment_method_id", all: "All payment methods", options: options(answer?.filters.payment_methods) },
                    { key: "user_id", all: "All users", options: options(answer?.filters.users) },
                ]}/></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table">
                <thead><tr><th>Date</th><th>Recorded</th><th>Number</th><th>Type</th><th>Details</th><th>Reference</th><th>Payment method</th><th>Who</th><th className="week-money">In</th><th className="week-money">Out</th>{canCancel && <th>Actions</th>}</tr></thead>
                <tbody>
                    {rows.map((row) => <tr key={row.id}>
                        <td className="nowrap">{recordedText(row.date)}</td>
                        <td className="nowrap">{recordedText(row.recorded_at)}</td>
                        <td><b>{row.number}</b></td>
                        <td>{typeLabel(row.type)}</td>
                        <td className="transaction-details" title={row.details ?? undefined}>{row.details || "—"}{row.cancel_reason && <small className="transaction-cancelled" title={row.cancel_reason}><span>{`Cancelled by ${row.cancelled_by ?? "System"}, ${recordedText(row.cancelled_at)}`}</span><span data-no-translate>{row.cancel_reason}</span></small>}</td>
                        <td>{row.reference || "—"}</td>
                        <td>{row.payment_method || "—"}</td>
                        <td>{row.who}</td>
                        <td className="week-money is-in">{row.direction === "in" ? money(Number(row.amount), row.currency_code) : "—"}</td>
                        <td className="week-money is-out">{row.direction === "out" ? money(Number(row.amount), row.currency_code) : "—"}</td>
                        {canCancel && <td>{row.payment_id !== null && <div className="row-actions construction-row-actions"><button type="button" className="danger" title="Cancel payment" aria-label={`Cancel payment ${row.number}`} onClick={() => { setCancelError(""); setTarget(row); }}><Icon name="close" size={15}/></button></div>}</td>}
                    </tr>)}
                    {!rows.length && <tr><td colSpan={canCancel ? 11 : 10} className="attendance-empty">{state === "loading" ? <AppLoader size="table"/> : state === "error" ? "The transactions could not be loaded." : "No transactions found."}</td></tr>}
                </tbody>
                {rows.length > 0 && !showsCancelled && <tfoot>{answer?.totals.map((total) => <tr key={total.currency_code}>
                    <td colSpan={8}>Total {currencySign(total.currency_code)}</td><td className="week-money is-in">{money(total.in, total.currency_code)}</td><td className="week-money is-out">{money(total.out, total.currency_code)}</td>{canCancel && <td/>}
                </tr>)}</tfoot>}
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={page} perPage={perPage} total={answer?.total ?? 0} onPerPage={(value) => { setPerPage(value); setPage(1); }}/>
                <TablePages page={page} pages={lastPage} onPage={setPage}/>
            </div>
        </div>
        <DeleteDialog
            open={!!target}
            title="Cancel Payment"
            message={`Cancel payment ${target?.number ?? ""} of ${money(Number(target?.amount ?? 0), target?.currency_code ?? "USD")}? The money will be owed again.`}
            words={CANCEL_PAYMENT_WORDS}
            pending={cancelling}
            error={cancelError}
            onClose={() => setTarget(null)}
            onDelete={reason => void cancelPayment(reason)}
        />
    </section>;
}
