import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "react-router-dom";
import DataTable, { Column } from "../components/DataTable";
import Icon from "../components/Icon";
import PageHead from "../components/PageHead";
import SystemTabs from "../components/SystemTabs";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";

type ActivityRow = {
    id: string;
    event: string;
    module: string;
    record_id: string;
    old_values: Record<string, unknown>;
    new_values: Record<string, unknown>;
    ip_address: string | null;
    date: string;
    user: string;
};

type TrashRow = {
    id: string;
    record_id: string;
    record_name: string;
    module: string;
    date: string;
    user: string;
};

const displayDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value || "—" : date.toLocaleString();
};

const displayValues = (values: Record<string, unknown>) => {
    const entries = Object.entries(values)
        .filter(([key]) => !["created_at", "updated_at", "deleted_at", "password", "remember_token"].includes(key))
        .slice(0, 3)
        .map(([key, value]) => `${key.replace(/_/g, " ")}: ${typeof value === "object" && value !== null ? JSON.stringify(value) : String(value ?? "—")}`);
    return entries.join(" · ") || "—";
};

export default function SystemPage() {
    const { pathname } = useLocation();
    const isTrash = pathname === "/trash";
    const [activityRows, setActivityRows] = useState<ActivityRow[]>([]);
    const [trashRows, setTrashRows] = useState<TrashRow[]>([]);
    const [eventFilter, setEventFilter] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [loading, setLoading] = useState(true);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState("");

    const load = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            if (isTrash) {
                const response = await axiosInstance.get("/system/trash");
                setTrashRows(response.data?.data || []);
            } else {
                const response = await axiosInstance.get("/system/activity", {
                    params: {
                        per_page: 100,
                        event: eventFilter || undefined,
                        from: from || undefined,
                        to: to || undefined,
                    },
                });
                setActivityRows(response.data?.data || []);
            }
        } catch (requestError) {
            const message = apiError(requestError);
            setError(message);
            toast.error(message);
        } finally {
            setLoading(false);
        }
    }, [eventFilter, from, isTrash, to]);

    useEffect(() => {
        void load();
    }, [load]);

    const restore = async (row: TrashRow) => {
        setBusyId(row.id);
        try {
            await axiosInstance.post(`/system/trash/${row.id}/restore`);
            toast.success(`${row.record_name} restored.`);
            await load();
        } catch (requestError) {
            const message = apiError(requestError);
            setError(message);
            toast.error(message);
        } finally {
            setBusyId(null);
        }
    };

    const activityColumns = useMemo<Column<ActivityRow>[]>(() => [
        { key: "date", header: "Date & Time", value: row => row.date, render: row => displayDate(row.date) },
        { key: "user", header: "User" },
        { key: "event", header: "Action", value: row => row.event.replace(/_/g, " ") },
        { key: "module", header: "Module" },
        { key: "record_id", header: "Record ID" },
        { key: "old_values", header: "Previous Values", value: row => displayValues(row.old_values), render: row => displayValues(row.old_values) },
        { key: "new_values", header: "New Values", value: row => displayValues(row.new_values), render: row => displayValues(row.new_values) },
        { key: "ip_address", header: "IP Address", value: row => row.ip_address || "—" },
    ], []);

    const eventOptions = useMemo(
        () => [...new Set(activityRows.map(row => row.event))].sort(),
        [activityRows]
    );

    const trashColumns = useMemo<Column<TrashRow>[]>(() => [
        { key: "record_id", header: "Record ID" },
        { key: "record_name", header: "Deleted Record" },
        { key: "module", header: "Type" },
        { key: "user", header: "Deleted By" },
        { key: "date", header: "Deleted On", value: row => row.date, render: row => displayDate(row.date) },
    ], []);

    return (
        <section className="construction-page">
            <SystemTabs group="operations"/>
            <PageHead
                title={isTrash ? "Trash" : "Activity Logs"}
                description={isTrash
                    ? "Review archived construction records and restore them when needed."
                    : "Review recent changes made across this organization."}
                onRefresh={() => void load()}
            />
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
            {isTrash ? (
                <DataTable
                    title="Trash"
                    rows={trashRows}
                    columns={trashColumns}
                    selectable={false}
                    emptyText={loading ? "Loading archived records…" : "Trash is empty."}
                    actions={row => (
                        <button
                            type="button"
                            title="Restore record"
                            aria-label={`Restore ${row.record_name}`}
                            disabled={busyId === row.id}
                            onClick={() => void restore(row)}
                        >
                            <Icon name="refresh" size={15} />
                        </button>
                    )}
                />
            ) : (
                <DataTable
                    title="Activity Logs"
                    rows={activityRows}
                    columns={activityColumns}
                    selectable={false}
                    emptyText={loading ? "Loading activity…" : "No activity found."}
                    filters={
                        <>
                            <select aria-label="Filter by action" value={eventFilter} onChange={event => setEventFilter(event.target.value)}>
                                <option value="">All actions</option>
                                {eventOptions.map(event => (
                                    <option key={event} value={event}>{event.replace(/_/g, " ")}</option>
                                ))}
                            </select>
                            <input aria-label="From date" type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)} />
                            <input aria-label="To date" type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} />
                        </>
                    }
                />
            )}
        </section>
    );
}
