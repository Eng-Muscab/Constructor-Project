import { KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useLocation } from "react-router-dom";
import DataTable, { Column } from "../components/DataTable";
import TableFilters, { type FilterOption, type FilterValues, useRowFilters } from "../components/TableFilters";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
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
    reason: string | null;
    date: string;
    user: string;
    details: { label: string; value: string }[];
    /** What was deleted together with it, e.g. a project's images. */
    parts: { label: string; count: number }[];
};

type ActivityTabKey = "overview" | "previous" | "new";

const SENSITIVE_KEY_RE = /password|token|secret|api_key|private_key/i;

const displayDate = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value || "—";
    return new Intl.DateTimeFormat("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
    }).format(date);
};

const displayValues = (values: Record<string, unknown>) => {
    const entries = Object.entries(values || {})
        .filter(([key]) => !["created_at", "updated_at", "deleted_at", "password", "remember_token"].includes(key))
        .slice(0, 3)
        .map(([key, value]) => {
            const safeVal = SENSITIVE_KEY_RE.test(key)
                ? "••••••"
                : typeof value === "object" && value !== null
                    ? JSON.stringify(value)
                    : String(value ?? "—");
            return `${key.replace(/_/g, " ")}: ${safeVal}`;
        });
    return entries.join(" · ") || "—";
};

const actionTone = (event: string): "success" | "warning" | "danger" | "info" => {
    const normalized = event.toLowerCase();
    if (normalized.includes("creat") || normalized.includes("restor")) return "success";
    if (normalized.includes("delet") || normalized.includes("remov") || normalized.includes("archiv")) return "danger";
    if (normalized.includes("updat") || normalized.includes("edit")) return "warning";
    return "info";
};

const maskAndFormatValue = (key: string, value: unknown): { text: string; isJson: boolean } => {
    if (SENSITIVE_KEY_RE.test(key)) return { text: "••••••", isJson: false };
    if (value === null || value === undefined || value === "") return { text: "—", isJson: false };
    if (typeof value === "object") return { text: JSON.stringify(value, null, 2), isJson: true };
    return { text: String(value), isJson: false };
};

const areEqualValues = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if ((a === null || a === undefined || a === "") && (b === null || b === undefined || b === "")) return true;
    return JSON.stringify(a) === JSON.stringify(b);
};

const fullEntries = (values: Record<string, unknown>) => Object.entries(values || {});

const TRASH_FILTERS = {
    selects: [
        { key: "module", all: "All types", value: (row: TrashRow) => row.module },
        { key: "who", all: "Who: everyone", value: (row: TrashRow) => row.user },
    ],
    dateLabel: "Deleted on",
    date: (row: TrashRow) => row.date,
};

export default function SystemPage() {
    const { pathname } = useLocation();
    const isTrash = pathname === "/trash";
    const [activityRows, setActivityRows] = useState<ActivityRow[]>([]);
    const [trashRows, setTrashRows] = useState<TrashRow[]>([]);
    const shownTrash = useRowFilters(trashRows, TRASH_FILTERS);
    const [filters, setFilters] = useState<FilterValues>({});
    const [filterLists, setFilterLists] = useState<{ events: string[]; modules: FilterOption[]; users: FilterOption[] }>({ events: [], modules: [], users: [] });
    const [loading, setLoading] = useState(true);
    const [selectedDeleted, setSelectedDeleted] = useState<TrashRow | null>(null);
    const [error, setError] = useState("");
    const [selectedActivity, setSelectedActivity] = useState<ActivityRow | null>(null);
    const [activityTab, setActivityTab] = useState<ActivityTabKey>("overview");
    const [showAllFields, setShowAllFields] = useState(false);
    const tabRefs = useRef<Record<ActivityTabKey, HTMLButtonElement | null>>({
        overview: null,
        previous: null,
        new: null,
    });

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
                        event: filters.event || undefined,
                        module: filters.module || undefined,
                        user_id: filters.user_id || undefined,
                        from: filters.date_from || undefined,
                        to: filters.date_to || undefined,
                    },
                });
                setActivityRows(response.data?.data || []);
                if (response.data?.filters) setFilterLists(response.data.filters);
            }
        } catch (requestError) {
            const message = apiError(requestError);
            setError(message);
            toast.error(message);
        } finally {
            setLoading(false);
        }
    }, [filters, isTrash]);

    useEffect(() => {
        void load();
    }, [load]);

    const activityColumns = useMemo<Column<ActivityRow>[]>(() => [
        { key: "date", header: "Date & Time", value: row => row.date, render: row => displayDate(row.date) },
        { key: "user", header: "Who" },
        { key: "event", header: "Action", value: row => row.event.replace(/_/g, " ") },
        { key: "module", header: "Module" },
        { key: "record_id", header: "Record ID" },
        { key: "old_values", header: "Previous Values", value: row => displayValues(row.old_values), render: row => displayValues(row.old_values) },
        { key: "new_values", header: "New Values", value: row => displayValues(row.new_values), render: row => displayValues(row.new_values) },
        { key: "ip_address", header: "IP Address", value: row => row.ip_address || "—" },
    ], []);

    const trashColumns = useMemo<Column<TrashRow>[]>(() => [
        { key: "record_id", header: "Record ID" },
        { key: "record_name", header: "Deleted Record" },
        { key: "module", header: "Type" },
        { key: "reason", header: "Reason", value: row => row.reason || "—" },
        { key: "user", header: "Who" },
        { key: "date", header: "Deleted On", value: row => row.date, render: row => displayDate(row.date) },
    ], []);

    const tabOrder: ActivityTabKey[] = ["overview", "previous", "new"];
    const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: ActivityTabKey) => {
        const index = tabOrder.indexOf(current);
        let nextKey: ActivityTabKey | null = null;
        if (event.key === "ArrowRight") nextKey = tabOrder[(index + 1) % tabOrder.length];
        else if (event.key === "ArrowLeft") nextKey = tabOrder[(index - 1 + tabOrder.length) % tabOrder.length];
        else if (event.key === "Home") nextKey = tabOrder[0];
        else if (event.key === "End") nextKey = tabOrder[tabOrder.length - 1];
        if (nextKey) {
            event.preventDefault();
            setActivityTab(nextKey);
            tabRefs.current[nextKey]?.focus();
        }
    };

    const renderValueCell = (key: string, value: unknown, diffMode: "old" | "new" | null) => {
        const { text, isJson } = maskAndFormatValue(key, value);
        const diffClass = diffMode === "old" ? "activity-diff-old" : diffMode === "new" ? "activity-diff-new" : "";
        return isJson ? (
            <pre className={`activity-json ${diffClass}`.trim()}>{text}</pre>
        ) : (
            <span className={`activity-val ${diffClass}`.trim()}>{text}</span>
        );
    };

    const renderValuesTable = (mode: "previous" | "new") => {
        if (!selectedActivity) return null;
        const primary = mode === "previous" ? selectedActivity.old_values || {} : selectedActivity.new_values || {};
        const other = mode === "previous" ? selectedActivity.new_values || {} : selectedActivity.old_values || {};
        const entries = fullEntries(primary);
        const visible = showAllFields
            ? entries
            : entries.filter(([key, val]) => !areEqualValues(val, other[key]));

        return (
            <div className="activity-values-wrap">
                <div className="activity-values-bar">
                    <span className="activity-values-hint">
                        {showAllFields ? `Showing all ${entries.length} fields` : `Showing ${visible.length} changed field${visible.length === 1 ? "" : "s"}`}
                    </span>
                    <label className="activity-values-toggle">
                        <input
                            type="checkbox"
                            checked={showAllFields}
                            onChange={(e) => setShowAllFields(e.target.checked)}
                        />
                        <span>Show all fields</span>
                    </label>
                </div>
                {visible.length ? (
                    <div className="activity-kv-table-wrap">
                        <table className="activity-kv-table">
                            <thead>
                                <tr>
                                    <th>Field</th>
                                    <th>{mode === "previous" ? "Previous Value" : "New Value"}</th>
                                    {!showAllFields && <th>{mode === "previous" ? "New Value" : "Previous Value"}</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map(([key, value]) => {
                                    const changed = !areEqualValues(value, other[key]);
                                    return (
                                        <tr key={key}>
                                            <td className="activity-kv-key">{key.replace(/_/g, " ")}</td>
                                            <td>{renderValueCell(key, value, changed ? (mode === "previous" ? "old" : "new") : null)}</td>
                                            {!showAllFields && (
                                                <td>{renderValueCell(key, other[key], changed ? (mode === "previous" ? "new" : "old") : null)}</td>
                                            )}
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <div className="activity-detail-empty-box">
                        <Icon name="file" size={20} />
                        <b>{entries.length ? "No changed fields" : `No ${mode} values recorded`}</b>
                        <span>{entries.length ? "Enable “Show all fields” to inspect unchanged values." : "This action did not record any values for this section."}</span>
                    </div>
                )}
            </div>
        );
    };

    const prevCount = selectedActivity ? fullEntries(selectedActivity.old_values).length : 0;
    const newCount = selectedActivity ? fullEntries(selectedActivity.new_values).length : 0;

    return (
        <section className="construction-page construction-page--flat">
            <SystemTabs group="operations" />
            <PageHead
                title={isTrash ? "Deleted Records" : "Activity Logs"}
                description={isTrash
                    ? "Everything that was deleted, who deleted it and why."
                    : "Review recent changes made across this organization."}
                onRefresh={() => void load()}
            />
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
            {isTrash ? (
                <DataTable
                    title="Deleted Records"
                    rows={shownTrash.rows}
                    filters={shownTrash.filters}
                    columns={trashColumns}
                    selectable={false}
                    loading={loading}
                    emptyText="Nothing has been deleted."
                    actions={row => (
                        <button
                            type="button"
                            title="View details"
                            aria-label={`View ${row.record_name}`}
                            onClick={() => setSelectedDeleted(row)}
                        >
                            <Icon name="eye" size={15} />
                        </button>
                    )}
                />
            ) : (
                <DataTable
                    title="Activity Logs"
                    rows={activityRows}
                    columns={activityColumns}
                    selectable={false}
                    loading={loading}
                    emptyText="No activity found."
                    actions={row => (
                        <button
                            type="button"
                            title="View full details"
                            aria-label={`View activity log ${row.id}`}
                            onClick={() => {
                                setSelectedActivity(row);
                                setActivityTab("overview");
                                setShowAllFields(false);
                            }}
                        >
                            <Icon name="eye" size={15} />
                        </button>
                    )}
                    filters={<TableFilters dateLabel="Date" values={filters} onChange={setFilters} selects={[
                        { key: "event", all: "All actions", options: filterLists.events.map(event => ({ value: event, label: event.replace(/_/g, " ") })) },
                        { key: "module", all: "All modules", options: filterLists.modules },
                        { key: "user_id", all: "Who: everyone", options: filterLists.users.map(({ value, label }) => ({ value: String(value), label })) },
                    ]}/>}
                />
            )}

            <Modal
                open={!!selectedDeleted}
                size="wide"
                title={selectedDeleted?.record_name || ""}
                subtitle={selectedDeleted ? `${selectedDeleted.module} #${selectedDeleted.record_id}` : undefined}
                onClose={() => setSelectedDeleted(null)}
                footer={<button type="button" className="btn btn-light" onClick={() => setSelectedDeleted(null)}>Close</button>}
            >
                {selectedDeleted && (
                    <div className="activity-detail-modal">
                        <div className="activity-overview-grid">
                            <div><small>Deleted On</small><b>{displayDate(selectedDeleted.date)}</b></div>
                            <div><small>Who</small><b>{selectedDeleted.user}</b></div>
                            <div><small>Reason</small><b>{selectedDeleted.reason || "—"}</b></div>
                            {selectedDeleted.parts.length > 0 && (
                                <div><small>Deleted With It</small><b>{selectedDeleted.parts.map(part => `${part.label}: ${part.count}`).join(", ")}</b></div>
                            )}
                        </div>
                        <div className="activity-kv-table-wrap">
                            <table className="activity-kv-table">
                                <thead><tr><th>Field</th><th>Value</th></tr></thead>
                                <tbody>
                                    {selectedDeleted.details.map(detail => (
                                        <tr key={detail.label}><td className="activity-kv-key">{detail.label}</td><td>{detail.value}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </Modal>

            <Modal
                open={!!selectedActivity}
                size="wide"
                title="Activity Log Details"
                subtitle={selectedActivity ? `${selectedActivity.module} #${selectedActivity.record_id}` : undefined}
                subtitleBadge={selectedActivity ? {
                    label: selectedActivity.event.replace(/_/g, " "),
                    tone: actionTone(selectedActivity.event),
                } : undefined}
                onClose={() => setSelectedActivity(null)}
                footer={<button type="button" className="btn btn-light" onClick={() => setSelectedActivity(null)}>Close</button>}
            >
                {selectedActivity && (
                    <div className="activity-detail-modal">
                        <nav className="activity-tabs" role="tablist" aria-label="Activity log sections">
                            <button
                                ref={(el) => { tabRefs.current.overview = el; }}
                                id="activity-tab-overview"
                                type="button"
                                role="tab"
                                tabIndex={activityTab === "overview" ? 0 : -1}
                                aria-selected={activityTab === "overview"}
                                aria-controls="activity-panel-overview"
                                className={activityTab === "overview" ? "active" : ""}
                                onClick={() => setActivityTab("overview")}
                                onKeyDown={(e) => handleTabKeyDown(e, "overview")}
                            >
                                <Icon name="file" size={15} />
                                <span>Overview</span>
                            </button>
                            <button
                                ref={(el) => { tabRefs.current.previous = el; }}
                                id="activity-tab-previous"
                                type="button"
                                role="tab"
                                tabIndex={activityTab === "previous" ? 0 : -1}
                                aria-selected={activityTab === "previous"}
                                aria-controls="activity-panel-previous"
                                className={activityTab === "previous" ? "active" : ""}
                                onClick={() => setActivityTab("previous")}
                                onKeyDown={(e) => handleTabKeyDown(e, "previous")}
                            >
                                <Icon name="clock" size={15} />
                                <span>Previous Values</span>
                                <span className="activity-tab-pill">{prevCount}</span>
                            </button>
                            <button
                                ref={(el) => { tabRefs.current.new = el; }}
                                id="activity-tab-new"
                                type="button"
                                role="tab"
                                tabIndex={activityTab === "new" ? 0 : -1}
                                aria-selected={activityTab === "new"}
                                aria-controls="activity-panel-new"
                                className={activityTab === "new" ? "active" : ""}
                                onClick={() => setActivityTab("new")}
                                onKeyDown={(e) => handleTabKeyDown(e, "new")}
                            >
                                <Icon name="edit" size={15} />
                                <span>New Values</span>
                                <span className="activity-tab-pill">{newCount}</span>
                            </button>
                        </nav>

                        {activityTab === "overview" && (
                            <div id="activity-panel-overview" role="tabpanel" aria-labelledby="activity-tab-overview" className="activity-overview-grid">
                                <div><small>Date &amp; Time</small><b>{displayDate(selectedActivity.date)}</b></div>
                                <div><small>User</small><b>{selectedActivity.user || "—"}</b></div>
                                <div><small>Action</small><b>{selectedActivity.event.replace(/_/g, " ")}</b></div>
                                <div><small>Module</small><b>{selectedActivity.module || "—"}</b></div>
                                <div><small>Record ID</small><b>{selectedActivity.record_id || "—"}</b></div>
                                <div><small>IP Address</small><b>{selectedActivity.ip_address || "—"}</b></div>
                            </div>
                        )}

                        {activityTab === "previous" && (
                            <div id="activity-panel-previous" role="tabpanel" aria-labelledby="activity-tab-previous">
                                {renderValuesTable("previous")}
                            </div>
                        )}

                        {activityTab === "new" && (
                            <div id="activity-panel-new" role="tabpanel" aria-labelledby="activity-tab-new">
                                {renderValuesTable("new")}
                            </div>
                        )}
                    </div>
                )}
            </Modal>
        </section>
    );
}
