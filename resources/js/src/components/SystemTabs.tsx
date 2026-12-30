import { NavLink, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { usePermission } from "../hooks/usePermission";
import { SETTINGS_PERMISSIONS } from "../lib/settingsNavigation";
import { useT } from "../lib/i18n";
import type { IRootState } from "../store";
import Icon, { IconName } from "./Icon";

type SystemTab = { label: string; path: string; icon: IconName; permissions: string[] };
type SystemTabGroup = "administration" | "operations";

export const SYSTEM_TABS: Record<SystemTabGroup, SystemTab[]> = {
    administration: [
        { label: "Users", path: "/users", icon: "users", permissions: ["view users"] },
        { label: "Settings", path: "/settings", icon: "settings", permissions: SETTINGS_PERMISSIONS },
    ],
    operations: [
        { label: "Activity Logs", path: "/logs", icon: "logs", permissions: ["view logs"] },
        { label: "Deleted Records", path: "/trash", icon: "trash", permissions: ["view trash items"] },
    ],
};

export default function SystemTabs({ group }: { group: SystemTabGroup }) {
    const { hasAnyPermission } = usePermission();
    const { tr } = useT();
    const { pathname } = useLocation();
    const user = useSelector((state: IRootState) => state.auth.user);
    const savedOrder = user?.preferences?.sidebarOrder?.tabs?.[group] || [];
    const orderRank = new Map(savedOrder.map((path, index) => [path, index]));
    const tabs = SYSTEM_TABS[group]
        .filter(tab => hasAnyPermission(tab.permissions))
        .sort((a, b) =>
            (orderRank.get(a.path) ?? Number.MAX_SAFE_INTEGER) -
            (orderRank.get(b.path) ?? Number.MAX_SAFE_INTEGER)
        );

    if (!tabs.length) return null;

    return (
        <nav className="module-tabs no-print" role="tablist" aria-label={`${group} tabs`}>
            {tabs.map(tab => (
                <NavLink
                    key={tab.path}
                    to={tab.path}
                    end
                    role="tab"
                    aria-selected={pathname === tab.path}
                    className={pathname === tab.path ? "active" : ""}
                >
                    <Icon name={tab.icon} size={15} />
                    <span>{tr(tab.label)}</span>
                </NavLink>
            ))}
        </nav>
    );
}
