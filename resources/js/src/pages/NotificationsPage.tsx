import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../components/Icon";
import { NotificationCategory, useNotifications } from "../hooks/useNotifications";

type FilterTab = "all" | "unread" | NotificationCategory;

export default function NotificationsPage() {
    const navigate = useNavigate();
    const { notifications, unreadCount, loading, refresh, markRead, markAllRead } = useNotifications();
    const [tab, setTab] = useState<FilterTab>("all");

    const filtered = useMemo(() => {
        if (tab === "all") return notifications;
        if (tab === "unread") return notifications.filter((n) => n.unread);
        return notifications.filter((n) => n.category === tab);
    }, [notifications, tab]);

    const projectAlerts = notifications.filter((n) => n.category === "projects").length;
    const financeAlerts = notifications.filter((n) => n.category === "finance").length;

    return (
        <section className="construction-page" style={{ display: "grid", gap: "1.15rem" }}>
            <header style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "1rem" }}>
                <div>
                    <p className="construction-eyebrow">Construction ERP · Alerts &amp; Reminders</p>
                    <h1 style={{ margin: "0.15rem 0 0.2rem", fontSize: "1.5rem", fontWeight: 800 }}>Notifications Center</h1>
                </div>
                <div style={{ display: "flex", gap: "0.6rem" }}>
                    <button type="button" className="btn btn-light" onClick={refresh} disabled={loading}>
                        <Icon name="refresh" size={15} /> Refresh
                    </button>
                    {unreadCount > 0 && (
                        <button type="button" className="btn btn-primary" onClick={markAllRead}>
                            <Icon name="check" size={15} /> Mark all read
                        </button>
                    )}
                </div>
            </header>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: "0.85rem" }}>
                <div className="construction-card">
                    <small className="construction-muted">Total Alerts</small>
                    <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem" }}>{notifications.length}</div>
                </div>
                <div className="construction-card">
                    <small className="construction-muted">Unread</small>
                    <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem", color: "var(--primary, #1e63c8)" }}>{unreadCount}</div>
                </div>
                <div className="construction-card">
                    <small className="construction-muted">Project Deadlines</small>
                    <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem", color: "#d97706" }}>{projectAlerts}</div>
                </div>
                <div className="construction-card">
                    <small className="construction-muted">Finance &amp; Payroll</small>
                    <div style={{ fontSize: "1.4rem", fontWeight: 800, marginTop: "0.25rem" }}>{financeAlerts}</div>
                </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
                {([
                    ["all", "All"],
                    ["unread", `Unread (${unreadCount})`],
                    ["projects", "Project Deadlines"],
                    ["finance", "Finance & Payroll"],
                    ["operations", "System & Reports"],
                ] as [FilterTab, string][]).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        className={tab === key ? "btn btn-primary" : "btn btn-light"}
                        onClick={() => setTab(key)}
                    >
                        {label}
                    </button>
                ))}
            </div>

            <div className="construction-card" style={{ display: "grid", gap: "0.75rem" }}>
                {loading && notifications.length === 0 ? (
                    <p className="construction-muted">Loading live notifications...</p>
                ) : filtered.length === 0 ? (
                    <p className="construction-muted">No notifications in this category.</p>
                ) : (
                    filtered.map((item) => {
                        const badgeColor =
                            item.severity === "urgent"
                                ? "#dc2626"
                                : item.severity === "warning"
                                    ? "#d97706"
                                    : "#1e63c8";
                        return (
                            <div
                                key={item.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                    markRead(item.id);
                                    navigate(item.link);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        markRead(item.id);
                                        navigate(item.link);
                                    }
                                }}
                                style={{
                                    display: "flex",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    justifyContent: "space-between",
                                    gap: "1rem",
                                    padding: "1rem 1.15rem",
                                    borderRadius: "12px",
                                    border: "1px solid var(--line, #e2e8f0)",
                                    borderLeft: `4px solid ${badgeColor}`,
                                    background: item.unread ? "var(--surface-2, #f8fafc)" : "var(--surface, #ffffff)",
                                    cursor: "pointer",
                                }}
                            >
                                <div style={{ display: "grid", gap: "0.25rem", flex: "1 1 260px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                                        <strong style={{ fontSize: "14.5px", color: "var(--ink, #0f172a)" }}>{item.title}</strong>
                                        {item.unread && (
                                            <span style={{ padding: "0.1rem 0.45rem", borderRadius: "999px", fontSize: "10.5px", fontWeight: 700, background: "var(--primary, #1e63c8)", color: "#fff" }}>
                                                New
                                            </span>
                                        )}
                                    </div>
                                    <p style={{ margin: 0, fontSize: "13px", color: "var(--muted, #64748b)" }}>{item.detail}</p>
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                                    <small style={{ color: "var(--muted, #64748b)", fontWeight: 600 }}>{item.time}</small>
                                    <span className="btn btn-light" style={{ padding: "0.35rem 0.7rem", fontSize: "12px" }}>
                                        Open →
                                    </span>
                                </div>
                            </div>
                        );
                    })
                )}
            </div>
        </section>
    );
}
