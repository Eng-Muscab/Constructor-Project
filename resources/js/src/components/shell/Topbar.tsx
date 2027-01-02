import { SETTINGS_PERMISSIONS } from "../../lib/settingsNavigation";
import { usePermission } from "../../hooks/usePermission";
import { useEffect, useMemo, useRef, useState } from "react";
import Cookies from "js-cookie";
import { useNavigate } from "react-router-dom";
import Icon, { IconName } from "../Icon";
import { useNotifications } from "../../hooks/useNotifications";
import LanguageMenu from "./LanguageMenu";
import { Language } from "./languages";
import ProfileMenu from "./ProfileMenu";

type Props = {
    collapsed: boolean;
    toggleCollapsed: () => void;
    openMobile: () => void;
    theme: string;
    cycleTheme: () => void;
    language: Language;
    setLanguage: (item: { code: string }) => void;
};

type SearchItem = {
    label: string;
    path: string;
    icon: IconName;
    /** One of these opens the page; others do not see it. */
    permissions: string[];
};

const LOOKING_FOR: SearchItem[] = [
    { label: "Projects", path: "/construction/projects", icon: "building", permissions: ["view projects"] },
    { label: "Site Reports", path: "/construction/site-reports", icon: "image", permissions: ["view site reports"] },
    { label: "Departments", path: "/construction/work-categories", icon: "filter", permissions: ["view work categories"] },
    { label: "Employees", path: "/construction/employees", icon: "users", permissions: ["view employees"] },
    { label: "Customers", path: "/construction/customers", icon: "users", permissions: ["view customers"] },
    { label: "Site Workers", path: "/construction/site-workers", icon: "users", permissions: ["view site workers"] },
    { label: "Attendance", path: "/construction/attendance", icon: "calendar", permissions: ["view attendance"] },
    { label: "Weekly Salaries", path: "/construction/weekly-salaries", icon: "wallet", permissions: ["view payroll periods"] },
    { label: "Transactions", path: "/construction/transactions", icon: "receipt", permissions: ["view transactions"] },
    { label: "Payment Methods", path: "/construction/payment-methods", icon: "wallet", permissions: ["view payment methods"] },
    { label: "Reports", path: "/construction/reports", icon: "chart", permissions: ["view reports"] },
];

const QUICK_ACTIONS: SearchItem[] = [
    { label: "Projects", path: "/construction/projects", icon: "plus", permissions: ["view projects"] },
    { label: "Departments", path: "/construction/work-categories", icon: "plus", permissions: ["view work categories"] },
    { label: "Receipts", path: "/construction/revenues", icon: "plus", permissions: ["view revenues"] },
    { label: "Expense Charges", path: "/construction/construction-expenses", icon: "plus", permissions: ["view construction expenses"] },
    { label: "Payroll", path: "/construction/payroll-periods", icon: "plus", permissions: ["view payroll periods"] },
    { label: "Users", path: "/users", icon: "users", permissions: ["view users"] },
    { label: "Settings", path: "/settings", icon: "settings", permissions: SETTINGS_PERMISSIONS },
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

const toggleFullscreen = async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
};

export default function Topbar({ collapsed, toggleCollapsed, openMobile, theme, cycleTheme, language, setLanguage }: Props) {
    const navigate = useNavigate();
    const { hasAnyPermission } = usePermission();
    const modalInputRef = useRef<HTMLInputElement>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);
    const [recentSearches, setRecentSearches] = useState<{ label: string; path?: string }[]>(readRecentSearches);
    const [notifOpen, setNotifOpen] = useState(false);
    const { notifications, unreadCount, markRead, markAllRead } = useNotifications();
    const nextTheme = theme === "light" ? "dark" : theme === "dark" ? "system" : "light";

    const filteredChips = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return LOOKING_FOR.filter((item) => hasAnyPermission(item.permissions) && item.label.toLowerCase().includes(q));
    }, [searchQuery, hasAnyPermission]);

    const filteredActions = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return QUICK_ACTIONS.filter((item) => hasAnyPermission(item.permissions) && item.label.toLowerCase().includes(q));
    }, [searchQuery, hasAnyPermission]);

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                setSearchOpen(true);
                setNotifOpen(false);
            } else if (event.key === "Escape") {
                setSearchOpen(false);
                setNotifOpen(false);
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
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
        const match = ALL_ITEMS.find((item) => hasAnyPermission(item.permissions) && item.label.toLowerCase().includes(q.toLowerCase()));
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
                                            onClick={markAllRead}
                                        >
                                            Mark all read
                                        </button>
                                    )}
                                </div>
                                <div className="topbar-notif-list">
                                    {notifications.slice(0, 5).map((item) => (
                                        <div
                                            key={item.id}
                                            className={`topbar-notif-item ${item.unread ? "is-unread" : ""}`}
                                            style={{ cursor: "pointer" }}
                                            onClick={() => {
                                                markRead(item.id);
                                                setNotifOpen(false);
                                                navigate(item.link);
                                            }}
                                        >
                                            <div>
                                                <b>{item.title}</b>
                                                <p>{item.detail}</p>
                                            </div>
                                            <small>{item.time}</small>
                                        </div>
                                    ))}
                                </div>
                                <div className="topbar-notif-foot">
                                    <button
                                        type="button"
                                        className="topbar-notif-view-all"
                                        onClick={() => {
                                            setNotifOpen(false);
                                            navigate("/notifications");
                                        }}
                                    >
                                        View all notifications ({notifications.length}) →
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <button className="icon-button fullscreen-button" onClick={toggleFullscreen} aria-label="Toggle fullscreen" title="Fullscreen">
                        <span className="fullscreen-glyph" />
                    </button>
                    <LanguageMenu language={language} setLanguage={setLanguage}/>
                    <div className="topbar-theme-wrap">
                        <button
                            className={`icon-button direct-theme ${theme}`}
                            type="button"
                            onClick={cycleTheme}
                            aria-label={`Theme mode: ${theme}. Switch to ${nextTheme} mode`}
                            title={`Theme: ${theme}. Click for ${nextTheme} mode`}
                        >
                            {theme === "dark" ? <span className="moon-icon">☾</span> : theme === "system" ? <span className="monitor-icon" /> : <span className="sun-icon">☀</span>}
                        </button>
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
