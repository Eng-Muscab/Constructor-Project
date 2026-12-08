import { useEffect, useMemo, useRef, useState } from "react";
import Cookies from "js-cookie";
import { useNavigate } from "react-router-dom";
import Icon, { IconName } from "../Icon";
import ProfileMenu from "./ProfileMenu";

type Props = {
    collapsed: boolean;
    toggleCollapsed: () => void;
    openMobile: () => void;
    theme: string;
    setTheme?: (next: "light" | "dark" | "system") => void;
    cycleTheme: () => void;
};

type SearchItem = {
    label: string;
    path: string;
    icon: IconName;
};

const LOOKING_FOR: SearchItem[] = [
    { label: "Projects", path: "/construction/projects", icon: "building" },
    { label: "Work Categories", path: "/construction/work-categories", icon: "filter" },
    { label: "Employees", path: "/construction/employees", icon: "users" },
    { label: "Suppliers", path: "/construction/suppliers", icon: "store" },
    { label: "Materials", path: "/construction/materials", icon: "store" },
    { label: "Finance", path: "/construction/chart-of-accounts", icon: "wallet" },
    { label: "Reports", path: "/construction/reports", icon: "chart" },
];

const QUICK_ACTIONS: SearchItem[] = [
    { label: "Projects Register", path: "/construction/projects", icon: "plus" },
    { label: "Work Categories", path: "/construction/work-categories", icon: "plus" },
    { label: "Project Expenses", path: "/construction/construction-expenses", icon: "plus" },
    { label: "Payroll Periods", path: "/construction/payroll-periods", icon: "plus" },
    { label: "Warehouses", path: "/construction/warehouses", icon: "building" },
    { label: "Users & Access", path: "/users", icon: "users" },
    { label: "Settings", path: "/settings", icon: "settings" },
];

const ALL_ITEMS = [...LOOKING_FOR, ...QUICK_ACTIONS];
const RECENT_COOKIE = "construction_recent_searches";

const readRecentSearches = (): { label: string; path?: string }[] => {
    try {
        const raw = Cookies.get(RECENT_COOKIE);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
        return [];
    }
};

const saveRecentSearch = (entry: { label: string; path?: string }) => {
    const existing = readRecentSearches().filter(
        (item) => item.label.toLowerCase() !== entry.label.toLowerCase()
    );
    const next = [entry, ...existing].slice(0, 6);
    Cookies.set(RECENT_COOKIE, JSON.stringify(next), { expires: 30, sameSite: "lax" });
    return next;
};

const INITIAL_NOTIFICATIONS = [
    { id: "1", title: "Construction ERP Ready", detail: "Database and modules are connected.", time: "Just now", unread: true },
    { id: "2", title: "Audit Trail Active", detail: "All financial and stock events are logged.", time: "Today", unread: true },
];

const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
};

export default function Topbar({ collapsed, toggleCollapsed, openMobile, theme, setTheme, cycleTheme }: Props) {
    const navigate = useNavigate();
    const modalInputRef = useRef<HTMLInputElement>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);
    const [recentSearches, setRecentSearches] = useState<{ label: string; path?: string }[]>(readRecentSearches);
    const [notifOpen, setNotifOpen] = useState(false);
    const [themeOpen, setThemeOpen] = useState(false);
    const [notifications, setNotifications] = useState(INITIAL_NOTIFICATIONS);
    const themeWrapRef = useRef<HTMLDivElement>(null);

    const unreadCount = notifications.filter((n) => n.unread).length;

    const filteredChips = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return LOOKING_FOR;
        return LOOKING_FOR.filter((item) => item.label.toLowerCase().includes(q));
    }, [searchQuery]);

    const filteredActions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return QUICK_ACTIONS;
        return QUICK_ACTIONS.filter((item) => item.label.toLowerCase().includes(q));
    }, [searchQuery]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setSearchOpen(true);
                setNotifOpen(false);
            } else if (event.key === "Escape") {
                setSearchOpen(false);
                setNotifOpen(false);
                setThemeOpen(false);
            }
        };
        const onDocClick = (event: MouseEvent) => {
            if (!themeWrapRef.current?.contains(event.target as Node)) {
                setThemeOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        document.addEventListener("mousedown", onDocClick);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            document.removeEventListener("mousedown", onDocClick);
        };
    }, []);

    useEffect(() => {
        if (searchOpen) {
            const id = window.setTimeout(() => modalInputRef.current?.focus(), 20);
            return () => window.clearTimeout(id);
        }
    }, [searchOpen]);

    const handleSelectItem = (item: { label: string; path?: string }) => {
        const updated = saveRecentSearch({ label: item.label, path: item.path });
        setRecentSearches(updated);
        setSearchOpen(false);
        setSearchQuery("");
        if (item.path) navigate(item.path);
    };

    const handleSubmitSearch = () => {
        const q = searchQuery.trim();
        if (!q) return;
        const match = ALL_ITEMS.find((item) => item.label.toLowerCase().includes(q.toLowerCase()));
        handleSelectItem(match ? { label: match.label, path: match.path } : { label: q });
    };

    const handleClearRecent = () => {
        Cookies.remove(RECENT_COOKIE);
        setRecentSearches([]);
    };

    return (
        <>
            <header className="topbar">
                <button className="icon-button mobile-menu" onClick={openMobile} aria-label="Open menu">
                    <Icon name="menu" />
                </button>
                <button className="collapse-button header-collapse" onClick={toggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
                    <Icon name="menu" size={19} />
                </button>

                <button className="top-search-trigger" type="button" onClick={() => { setSearchOpen(true); setNotifOpen(false); }} aria-label="Search" title="Search (Ctrl+K)">
                    <Icon name="search" size={18}/><span>Search</span><kbd>Ctrl K</kbd>
                </button>

                <div className="top-actions">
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
                    <div className="topbar-theme-wrap" ref={themeWrapRef}>
                        <button
                            className={`icon-button direct-theme ${theme}`}
                            type="button"
                            onClick={() => { setThemeOpen((prev) => !prev); setNotifOpen(false); setSearchOpen(false); }}
                            aria-label={`Appearance: ${theme}`}
                            aria-expanded={themeOpen}
                            title={`Appearance: ${theme}`}
                        >
                            {theme === "dark" ? <span className="moon-icon">☾</span> : theme === "system" ? <span className="monitor-icon" /> : <span className="sun-icon">☀</span>}
                        </button>
                        {themeOpen && (
                            <div className="control-menu topbar-dropdown topbar-theme-menu" role="menu" aria-label="Theme mode">
                                {(["light", "dark", "system"] as const).map((mode) => (
                                    <button
                                        key={mode}
                                        type="button"
                                        role="menuitem"
                                        className={theme === mode ? "active" : undefined}
                                        onClick={() => {
                                            if (setTheme) setTheme(mode);
                                            else cycleTheme();
                                            setThemeOpen(false);
                                        }}
                                    >
                                        <span className="topbar-theme-glyph" aria-hidden="true">
                                            {mode === "light" ? "☀" : mode === "dark" ? "☾" : "🖥"}
                                        </span>
                                        <span>{mode === "light" ? "Light" : mode === "dark" ? "Dark" : "System"}</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                    <ProfileMenu />
                </div>
            </header>

            {searchOpen && (
                <div className="search-modal-backdrop" role="dialog" aria-modal="true" aria-label="Global Search" onClick={() => setSearchOpen(false)}>
                    <div className="search-modal-card" onClick={(e) => e.stopPropagation()}>
                        <div className="search-modal-header">
                            <h2>Search</h2>
                            <button type="button" className="search-modal-close" onClick={() => setSearchOpen(false)} aria-label="Close search">
                                <Icon name="close" size={16} />
                            </button>
                        </div>

                        <div className="search-modal-input-box">
                            <input
                                ref={modalInputRef}
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSubmitSearch();
                                }}
                                placeholder="Search Keywords"
                                aria-label="Search Keywords"
                            />
                            <Icon name="search" size={18} />
                        </div>

                        <div className="search-modal-section">
                            <h3>I’m Looking For</h3>
                            <div className="search-modal-chips">
                                {filteredChips.map((item) => (
                                    <button key={item.path} type="button" className="search-modal-chip" onClick={() => handleSelectItem(item)}>
                                        {item.label}
                                    </button>
                                ))}
                                {!filteredChips.length && <span className="search-modal-muted">No matching modules.</span>}
                            </div>
                        </div>

                        <div className="search-modal-section">
                            <h3>Quick Actions</h3>
                            <div className="search-modal-list">
                                {filteredActions.map((item) => (
                                    <button key={item.label} type="button" className="search-modal-row" onClick={() => handleSelectItem(item)}>
                                        <Icon name={item.icon} size={16} />
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                                {!filteredActions.length && <span className="search-modal-muted">No matching actions.</span>}
                            </div>
                        </div>

                        <div className="search-modal-section">
                            <div className="search-modal-section-head">
                                <h3>Search</h3>
                                {recentSearches.length > 0 && (
                                    <button type="button" className="search-modal-clear" onClick={handleClearRecent}>
                                        Clear
                                    </button>
                                )}
                            </div>
                            <div className="search-modal-list">
                                {recentSearches.map((item, idx) => (
                                    <button key={`${item.label}-${idx}`} type="button" className="search-modal-row" onClick={() => handleSelectItem(item)}>
                                        <Icon name="clock" size={16} />
                                        <span>{item.label}</span>
                                    </button>
                                ))}
                                {!recentSearches.length && <span className="search-modal-muted">No recent searches yet.</span>}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
