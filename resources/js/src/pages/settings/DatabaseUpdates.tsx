import { type FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import Icon from "../../components/Icon";
import axiosInstance from "../../utils/axios";
import { apiError } from "../../utils/apiError";

type MigrationStatus = {
    pending_migrations: string[];
    ran_count: number;
    ui_migrate: boolean;
    can_manage: boolean;
    can_update: boolean;
};

const CONFIRM_WORD = "MIGRATE";

export default function DatabaseUpdates() {
    const [status, setStatus] = useState<MigrationStatus | null>(null);
    const [busy, setBusy] = useState<"" | "check" | "migrate" | "cache">("check");
    const [confirm, setConfirm] = useState("");
    const [applied, setApplied] = useState<string[]>([]);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        try {
            const response = await axiosInstance.get("/system/status");
            setStatus(response.data.data as MigrationStatus);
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
    </div>;
}
