import { useEffect, useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { usePermission } from "../../hooks/usePermission";
import { useSelector } from "react-redux";
import type { IRootState } from "../../store";
import { useT } from "../../lib/i18n";
import { useOptionalOrganization } from "../../contexts/OrganizationContext";
import { activeMenuItemId, orderSidebarSections, resolvedItemRoute, sectionContainsItem, visibleSidebarSections } from "../../lib/sidebar";
import type { MenuItem } from "../../types/sidebar";
import Icon from "../Icon";

const getCompanyInitials = (name: string): string => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (parts[0] || "CE").slice(0, 2).toUpperCase();
};

type Props = { mobileOpen: boolean; closeMobile: () => void };
export default function Sidebar({ mobileOpen, closeMobile }: Props) {
    const location = useLocation();
    const user = useSelector((state: IRootState) => state.auth.user);
    const organization = useOptionalOrganization()?.organization;
    const { hasPermission, hasAnyPermission, hasAnyRole } = usePermission();
    const { tr } = useT();
    const [isDarkTheme, setIsDarkTheme] = useState(() => document.documentElement.dataset.theme === "dark");
    const [logoError, setLogoError] = useState(false);

    useEffect(() => {
        const root = document.documentElement;
        const sync = () => setIsDarkTheme(root.dataset.theme === "dark");
        sync();
        const observer = new MutationObserver(sync);
        observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
        return () => observer.disconnect();
    }, []);

    const sections = useMemo(() => {
        const visible = visibleSidebarSections({ hasAnyPermission, hasAnyRole });
        const prefs = user?.preferences?.sidebarOrder;
        return orderSidebarSections(visible, prefs);
    }, [hasAnyPermission, hasAnyRole, user?.preferences?.sidebarOrder]);
    const activeItemId = useMemo(() => activeMenuItemId(sections, location.pathname), [sections, location.pathname]);

    const itemContainsActive = (item: MenuItem): boolean =>
        item.id === activeItemId || !!item.children?.some(itemContainsActive);

    const renderItem = (item: MenuItem) => {
        let route = resolvedItemRoute(item, hasPermission);
        if (item.id === "administration") {
            route = hasPermission("view users") ? "/users" : "/settings";
        } else if (item.id === "operations" && !hasPermission("view logs")) {
            route = "/trash";
        }
        const hasChildren = !!item.children?.length;
        const childIsActive = !!item.children?.some(itemContainsActive);

        if (hasChildren) {
            const tabRank = new Map((item.tabOrder || []).map((path, index) => [path, index]));
            const children = [...item.children!].sort((a, b) =>
                (tabRank.get(a.route || "") ?? Number.MAX_SAFE_INTEGER) -
                (tabRank.get(b.route || "") ?? Number.MAX_SAFE_INTEGER)
            );
            return <div className={`menu-group is-open ${childIsActive ? "has-active-child" : ""}`} key={item.id}>
                <NavLink className="menu-parent" to={route || item.route || "#"} onClick={closeMobile} title={tr(item.label)} aria-label={tr(item.label)}>{item.icon && <Icon name={item.icon}/>}<span>{tr(item.label)}</span><Icon name="chevron" size={14}/></NavLink>
                <div className="submenu">{children.map(renderItem)}</div>
            </div>;
        }

        if (!route) return null;
        const active = item.id === activeItemId;
        return <NavLink key={item.id} to={route} end onClick={closeMobile} title={tr(item.label)} aria-label={tr(item.label)} className={active ? "menu-link active" : "menu-link"}>
            {item.icon && <Icon name={item.icon}/>}<span>{tr(item.label)}</span>
        </NavLink>;
    };

        const displayMode = organization?.brand_display_mode || "both";
        const organizationName = organization?.name || tr("Construction ERP");
        const initials = getCompanyInitials(organizationName);
        const logoUrl = isDarkTheme
            ? (organization?.logo_dark_url || organization?.logo_url || null)
            : (organization?.logo_url || null);

        useEffect(() => {
            setLogoError(false);
        }, [logoUrl]);

        const hasValidLogo = !!logoUrl && !logoError;
        const showLogoSlot = displayMode === "logo" || displayMode === "both";
        const showName = displayMode === "name" || displayMode === "both";
        return <aside className={`sidebar ${mobileOpen ? "is-open" : ""}`}>
        {(showLogoSlot || showName) && <div className="brand" aria-label={organizationName}>
            {showLogoSlot && (hasValidLogo
                ? <img className="brand-logo" src={logoUrl} alt={organizationName} onError={() => setLogoError(true)}/>
                : <span className="brand-mark" aria-hidden="true">{initials}</span>)}
            {showName && <div className="brand-copy"><b>{organizationName}</b>{organization?.tagline?.trim() && <small>{organization.tagline}</small>}</div>}
        </div>}
        <nav className="sidebar-nav" aria-label="Main navigation">
            {sections.map(section => {
                const sectionIsActive = sectionContainsItem(section, activeItemId);
                return <section className={`sidebar-section ${sectionIsActive ? "has-active-item" : ""}`} key={section.id}>
                    <div className="menu-section">{tr(section.label)}</div>
                    <div className="section-items">{section.items.map(renderItem)}</div>
                </section>;
            })}
        </nav>
    </aside>;
}
