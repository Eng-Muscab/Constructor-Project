import { useCallback, useEffect, useRef, useState } from "react";
import StatusBadge from "../components/StatusBadge";
import TableEntries from "../components/TableEntries";
import TableFilters, { type FilterValues } from "../components/TableFilters";
import { money } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";

type Transaction = {
    id: number;
    reference: string;
    invoice_no: string | null;
    wallet: string;
    amount: number | string;
    currency_code: string;
    status: string;
    provider_id: string | null;
    created_at: string;
};

const STATUSES = ["pending", "approved", "failed", "timeout", "reversed"].map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

/** Every payment attempt through the gateway. `refresh` changes when the page asks for a reload. */
export default function WaafiTransactions({ refresh }: { refresh: number }) {
    const [rows, setRows] = useState<Transaction[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    const latest = useRef(0);

    const load = useCallback(async () => {
        const request = ++latest.current;
        setState("loading");
        try {
            const picked = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
            const { data } = await axiosInstance.get("/construction/waafi-transactions", { params: { ...picked, search: search.trim() || undefined, page, per_page: perPage } });
            if (request !== latest.current) return;
            setRows(data.data);
            setTotal(data.total);
            setState("ready");
        } catch {
            if (request === latest.current) setState("error");
        }
    }, [filters, search, page, perPage]);
    useEffect(() => { void load(); }, [load, refresh]);

    const lastPage = Math.max(1, Math.ceil(total / perPage));
    return (
        <section className="panel construction-table-panel template-datatable data-table waafi-transactions">
            <header>
                <h3>Gateway Transactions</h3>
                <p>Approved payments, failures, timeouts and reversals retained for reconciliation</p>
            </header>
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search" aria-label="Search transactions" /></div>
                <div className="table-tools">
                    <TableFilters selects={[{ key: "status", all: "All statuses", options: STATUSES }]} dateLabel="Date" values={filters} onChange={(values) => { setFilters(values); setPage(1); }} />
                </div>
            </div>
            <div className="table-wrap table-responsive">
                <table className="table">
                    <thead><tr><th>Date</th><th>Reference</th><th>Invoice</th><th>Wallet</th><th>Amount</th><th>Status</th><th>Provider ID</th></tr></thead>
                    <tbody>
                        {state === "ready" && rows.map((row) => (
                            <tr key={row.id}>
                                <td>{String(row.created_at).slice(0, 16)}</td>
                                <td><strong>{row.reference}</strong></td>
                                <td>{row.invoice_no || "—"}</td>
                                <td>{row.wallet}</td>
                                <td>{money(Number(row.amount), row.currency_code)}</td>
                                <td><StatusBadge value={row.status} /></td>
                                <td>{row.provider_id || "—"}</td>
                            </tr>
                        ))}
                        {(state !== "ready" || !rows.length) && <tr><td colSpan={7} className="waafi-empty">
                            {state === "loading" ? "Loading transactions…" : state === "error" ? "The transactions could not be loaded." : "No WAAFI transactions found."}
                        </td></tr>}
                    </tbody>
                </table>
            </div>
            <div className="datatable-footer">
                <TableEntries page={page} perPage={perPage} total={total} onPerPage={(value) => { setPerPage(value); setPage(1); }} />
                <div className="circle-pagination">
                    <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
                    <b>{page}</b>
                    <button type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>›</button>
                </div>
            </div>
        </section>
    );
}
