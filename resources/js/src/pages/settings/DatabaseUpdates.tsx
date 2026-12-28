import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import DataTable, { type Column } from "../../components/DataTable";
import Icon from "../../components/Icon";
import StatusBadge from "../../components/StatusBadge";
import TableFilters, { type FilterValues } from "../../components/TableFilters";
import { isoDate } from "../../components/DatePicker";
import { dateTimeText } from "../../lib/constructionFigures";
import { utcTime } from "../../lib/dates";
import axiosInstance from "../../utils/axios";
import { apiError } from "../../utils/apiError";

type MigrationStatus = {
    pending_migrations: string[];
    ran_count: number;
    ui_migrate: boolean;
    can_manage: boolean;
    can_update: boolean;
};

type Migration = { name: string; title: string; status: "ran" | "pending"; batch: number | null; ran_at: string | null; who: string | null };
type MigrationRow = Migration & { id: string };

const COLUMNS: Column<MigrationRow>[] = [
    { key: "title", header: "Migration", value: row => `${row.title} ${row.name}`, render: row => <div className="database-updates__name"><b>{row.title}</b><small>{row.name}</small></div> },
    { key: "status", header: "Status", render: row => <StatusBadge value={row.status}/> },
    { key: "ran_at", header: "Date & Time", value: row => row.ran_at ?? "", render: row => dateTimeText(row.ran_at) },
    { key: "who", header: "Who", render: row => row.who ?? "—" },
    { key: "batch", header: "Batch", render: row => row.batch ?? "—" },
];

const CONFIRM_WORD = "MIGRATE";

export default function DatabaseUpdates() {
    const [status, setStatus] = useState<MigrationStatus | null>(null);
    const [history, setHistory] = useState<MigrationRow[] | null>(null);
    const [filters, setFilters] = useState<FilterValues>({});
    const [busy, setBusy] = useState<"" | "check" | "migrate" | "cache">("check");
    const [confirm, setConfirm] = useState("");
    const [applied, setApplied] = useState<string[]>([]);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        try {
            const response = await axiosInstance.get("/system/status");
            const current = response.data.data as MigrationStatus;
            setStatus(current);
            if (current.can_manage) {
                const migrations = (await axiosInstance.get("/system/migrations")).data.data as Migration[];
                setHistory(migrations.map(row => ({ ...row, id: row.name })));
            }
        } catch (failure) {
            toast.error(apiError(failure));
        }
    }, []);
    const refresh = useCallback(async () => {
        setBusy("check");
        await load();
        setBusy("");
    }, [load]);

    useEffect(() => { void refresh(); }, [refresh]);

    const clearCache = async () => {
        setBusy("cache");
        try {
            await axiosInstance.post("/system/clear-cache");
            toast.success("Server cache cleared.");
        } catch (failure) {
            toast.error(apiError(failure));
        } finally {
            setBusy("");
        }
    };

    const migrate = async (event: FormEvent) => {
        event.preventDefault();
        setBusy("migrate");
        setError("");
        try {
            const response = await axiosInstance.post("/system/migrate", { confirm });
            setApplied(response.data.data?.ran || []);
            toast.success("The database is up to date.");
        } catch (failure) {
            setError(apiError(failure));
        }
        setConfirm("");
        await load();
        setBusy("");
    };

    const rows = useMemo(() => (history ?? []).filter(row => {
        if (filters.status && row.status !== filters.status) return false;
        const day = row.ran_at ? isoDate(new Date(utcTime(row.ran_at))) : "";
        return (!filters.date_from || day >= filters.date_from) && (!filters.date_to || (!!day && day <= filters.date_to));
    }), [history, filters]);
    const pending = status?.pending_migrations ?? [];
    const locked = !!busy || !pending.length || !status?.can_update;
    return <div className="database-updates">
        <div className="settings-title">
            <div><h2>Database Updates</h2><p>Apply the database changes that came with a new version, without needing the server's command line. Your records are not wiped.</p></div>
            <div className="database-updates__tools">
                {status?.can_manage && <button type="button" className="btn btn-light" onClick={() => void clearCache()} disabled={!!busy}><Icon name="brush" size={15}/> {busy === "cache" ? "Clearing…" : "Clear server cache"}</button>}
                <button type="button" className="btn btn-light" onClick={() => void refresh()} disabled={!!busy}><Icon name="refresh" size={15}/> Refresh</button>
            </div>
        </div>
        <div className="database-updates__stats">
            <div><span>Pending</span><b>{status ? pending.length : "—"}</b></div>
            <div><span>Already ran</span><b>{status ? status.ran_count : "—"}</b></div>
            <div><span>Update from this page</span><b>{status ? (status.ui_migrate ? "Enabled" : "Disabled") : "—"}</b></div>
        </div>
        <section className="database-update-card">
            <form className="database-updates__run" onSubmit={migrate}>
                <h3>Run pending updates</h3>
                <p>This runs <code>php artisan migrate --force</code> only. It never refreshes or wipes the database. Make a backup first.</p>
                {!!pending.length && <div className="database-migration-list"><b>Waiting to run</b>{pending.map(name => <code key={name}>{name}</code>)}</div>}
                <label htmlFor="database-confirm">Type MIGRATE to confirm</label>
                <div className="database-updates__confirm">
                    <input id="database-confirm" autoComplete="off" value={confirm} placeholder={CONFIRM_WORD} disabled={locked} onChange={event => setConfirm(event.target.value)}/>
                    <button type="submit" className="btn btn-primary" disabled={locked || confirm !== CONFIRM_WORD}><Icon name="chevron" size={15}/> {busy === "migrate" ? "Updating…" : "Run pending updates"}</button>
                </div>
                {status && <div className={pending.length ? "database-updates__wait" : "database-updates__ok"} role="status">{
                    !pending.length ? "The database is up to date."
                        : status.can_update ? "Some pages can show errors until these updates run."
                            : status.can_manage ? "Updating from this page is turned off on this server." : "Ask an administrator to run these updates."
                }</div>}
                {error && <div role="alert" className="alert alert-danger">{error}</div>}
                {!!applied.length && <div className="database-migration-list"><b>Applied now</b>{applied.map(name => <code key={name}>{name}</code>)}</div>}
            </form>
        </section>
        {status?.can_manage && <div className="database-updates__history">
            <h3>All migrations</h3>
            <DataTable title="Migrations" rows={rows} columns={COLUMNS} selectable={false} loading={!history} emptyText="No migrations found."
                filters={<TableFilters selects={[{ key: "status", all: "All statuses", options: [{ value: "pending", label: "Pending" }, { value: "ran", label: "Ran" }] }]} dateLabel="Date" values={filters} onChange={setFilters}/>}/>
            <p>A dash means the migration ran before runs were recorded.</p>
        </div>}
    </div>;
}
