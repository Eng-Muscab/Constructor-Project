import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useT } from "../../lib/i18n";
import Icon from "../Icon";
import ProfileMenu from "./ProfileMenu";

type Props = {
    collapsed: boolean;
    toggleCollapsed: () => void;
    openMobile: () => void;
    theme: string;
    cycleTheme: () => void;
};

const QUICK_LINKS = [
    { label: "Dashboard", path: "/dashboard" },
    { label: "Projects", path: "/construction/projects" },
    { label: "Work Categories", path: "/construction/work-categories" },
    { label: "Employees", path: "/construction/employees" },
    { label: "Suppliers", path: "/construction/suppliers" },
    { label: "Materials", path: "/construction/materials" },
    { label: "Warehouses", path: "/construction/warehouses" },
    { label: "Equipment", path: "/construction/equipment" },
    { label: "Subcontractors", path: "/construction/subcontractors" },
    { label: "Project Expenses", path: "/construction/construction-expenses" },
    { label: "Chart of Accounts", path: "/construction/chart-of-accounts" },
    { label: "Payroll Periods", path: "/construction/payroll-periods" },
    { label: "Reports", path: "/construction/reports" },
    { label: "Users", path: "/users" },
    { label: "Roles & Permissions", path: "/roles" },
];

const INITIAL_NOTIFICATIONS = [
    { id: "1", title: "Construction ERP Ready", detail: "Database and modules are connected.", time: "Just now", unread: true },
    { id: "2", title: "Audit Trail Active", detail: "All financial and stock events are logged.", time: "Today", unread: true },
];

const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
};

export default function Topbar({ collapsed, toggleCollapsed, openMobile, theme, cycleTheme }: Props) {
    const { tr } = useT();
    const navigate = useNavigate();
    const searchInputRef = useRef<HTMLInputElement>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);

    const unreadCount = notifications.filter((n) => n.unread).length;

    const filteredLinks = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return QUICK_LINKS.slice(0, 6);
        return QUICK_LINKS.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 8);
    }, [searchQuery]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setSearchOpen(true);
                setNotifOpen(false);
                searchInputRef.current?.focus();
            } else if (event.key === "Escape") {
                setSearchOpen(false);
                setNotifOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, []);

    const handleSearchIconClick = () => {
        setNotifOpen(false);
        setSearchOpen((prev) => !prev);
        setTimeout(() => searchInputRef.current?.focus(), 0);
    };

    const handleSelectRoute = (path: string) => {
        setSearchOpen(false);
        setSearchQuery("");
        navigate(path);
    };

    return (
        <header className="topbar">
            <button className="icon-button mobile-menu" onClick={openMobile} aria-label="Open menu">
                <Icon name="menu" />
            </button>
            <button className="collapse-button header-collapse" onClick={toggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                <Icon name="menu" size={19} />
            </button>

            <div className="top-search-wrap">
                <div className="top-search">
                    <Icon name="search" size={17} />
                    <input
                        ref={searchInputRef}
                        value={searchQuery}
                        onFocus={() => { setSearchOpen(true); setNotifOpen(false); }}
                        onChange={(e) => { setSearchQuery(e.target.value); setSearchOpen(true); }}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && filteredLinks[0]) {
                                handleSelectRoute(filteredLinks[0].path);
                            }
                        }}
                        placeholder={tr("Search")}
                        aria-label="Search modules"
                    />
                    <kbd>⌘ K</kbd>
                </div>
                {searchOpen && (
                    <div className="control-menu topbar-dropdown topbar-search-menu" role="listbox" aria-label="Quick navigation">
                        {filteredLinks.length === 0 ? (
                            <div className="topbar-empty">No matching module found.</div>
                        ) : (
                            filteredLinks.map((item) => (
                                <button key={item.path} type="button" onClick={() => handleSelectRoute(item.path)}>
                                    <Icon name="search" size={14} />
                                    <span>{item.label}</span>
                                </button>
                            ))
                        )}
                    </div>
                )}
            </div>

            <div className="top-actions">
                <button
                    className="icon-button topbar-search-btn"
                    type="button"
                    onClick={handleSearchIconClick}
                    aria-label="Search"
                    title="Search (⌘K)"
                >
                    <Icon name="search" size={18} />
                </button>

                <div className="topbar-notif-wrap">
                    <button
                        className="icon-button topbar-notif-btn"
                        type="button"
                        onClick={() => { setNotifOpen((prev) => !prev); setSearchOpen(false); }}
                        aria-label="Notifications"
                        title="Notifications"
                    >
                        <Icon name="bell" size={18} />
                        {unreadCount > 0 && <span className="topbar-notif-dot" aria-hidden="true" />}
                    </button>
                    {notifOpen && (
                        <div className="control-menu topbar-dropdown topbar-notif-menu" role="dialog" aria-label="Notifications">
                            <div className="topbar-notif-head">
                                <strong>Notifications</strong>
                                {unreadCount > 0 && (
                                    <button
                                        type="button"
                                        className="topbar-notif-clear"
                                        onClick={() => setNotifications((prev) => prev.map((n) => ({ ...n, unread: false })))}
                                    >
                                        Mark all read
                                    </button>
                                )}
                            </div>
                            <div className="topbar-notif-list">
                                {notifications.map((item) => (
                                    <div key={item.id} className={`topbar-notif-item ${item.unread ? "is-unread" : ""}`}>
                                        <div>
                                            <b>{item.title}</b>
                                            <p>{item.detail}</p>
                                        </div>
                                        <small>{item.time}</small>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <button className="icon-button fullscreen-button" onClick={toggleFullscreen} aria-label="Toggle fullscreen" title="Fullscreen">
                    <span className="fullscreen-glyph" />
                </button>
                <button
                    className={`icon-button direct-theme ${theme}`}
                    onClick={cycleTheme}
                    aria-label={`Current mode: ${theme}. Click to change mode`}
                    title={`Appearance: ${theme}`}
                >
                    {theme === "dark" ? <span className="moon-icon">☾</span> : theme === "system" ? <span className="monitor-icon" /> : <span className="sun-icon">☀</span>}
                </button>
                <ProfileMenu />
            </div>
        </header>
    );
}
