import { useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import Icon from "../../components/Icon";
import { ACCOUNTS_TABS, ATTENDANCE_TABS, EQUIPMENT_TABS, EXPENSE_TABS } from "../../components/ModuleTabs";
import { SYSTEM_TABS } from "../../components/SystemTabs";
import { SETTINGS_NAVIGATION } from "../../lib/settingsNavigation";
import { constructionSections, orderSidebarSections, SidebarOrder } from "../../lib/sidebar";
import type { IRootState } from "../../store";
import { updateUser } from "../../store/authSlice";
import axiosInstance from "../../utils/axios";

const move = (items: string[], from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    return next;
};

const menusForSection = (sectionId: string) => {
    const section = constructionSections.find(item => item.id === sectionId);
    if (!section) return [];
    if (sectionId === "system") return section.items.map(item => ({ id: item.id, label: item.label, icon: item.icon }));
    return section.items.map(item => ({ id: item.id, label: item.label, icon: item.icon }));
};

/** The names the tabs have on their pages. */
const TAB_LABELS = new Map([...ACCOUNTS_TABS, ...ATTENDANCE_TABS, ...EXPENSE_TABS, ...EQUIPMENT_TABS, ...SYSTEM_TABS.administration, ...SYSTEM_TABS.operations].map(tab => [tab.path, tab.label]));
// The tabs of the Employees page.
TAB_LABELS.set("/construction/departments", "Departments").set("/construction/positions", "Titles");

const tabsForMenu = (menuId: string) => {
    if (menuId === "settings") return SETTINGS_NAVIGATION.map(item => ({ ...item }));
    const menu = constructionSections.flatMap(section => section.items).find(item => item.id === menuId);
    const routes = menu?.matchRoutes || (menu?.route ? [menu.route] : []);
    return routes.map(path => ({
        id: path,
        label: TAB_LABELS.get(path) || (path === menu?.route ? menu.label : "") || path.split("/").filter(Boolean).pop()?.replace(/-/g, " ") || path,
        icon: menu?.icon || "dashboard",
    }));
};

export default function SidebarMenuOrdering() {
    const user = useSelector((state: IRootState) => state.auth.user);
    const dispatch = useDispatch();
    const defaults = useMemo<SidebarOrder>(() => ({
        sections: constructionSections.map(section => section.id),
        menus: Object.fromEntries(constructionSections.map(section => [section.id, menusForSection(section.id).map(menu => menu.id)])),
        tabs: { ...Object.fromEntries(constructionSections.flatMap(section => menusForSection(section.id).map(menu => [menu.id, tabsForMenu(menu.id).map(tab => tab.id)]))), settings: tabsForMenu("settings").map(tab => tab.id) },
    }), []);
    const saved = user?.preferences?.sidebarOrder || {};
    const [draft, setDraft] = useState<SidebarOrder>({ ...defaults, ...saved, menus: { ...defaults.menus, ...saved.menus }, tabs: { ...defaults.tabs, ...saved.tabs } });
    const [baseline, setBaseline] = useState<SidebarOrder>({ ...defaults, ...saved, menus: { ...defaults.menus, ...saved.menus }, tabs: { ...defaults.tabs, ...saved.tabs } });
    const [sectionId, setSectionId] = useState(constructionSections[0]?.id || "");
    const [menuId, setMenuId] = useState(constructionSections[0]?.items[0]?.id || "");
    const [settingsDrilldown, setSettingsDrilldown] = useState(false);
    const [busy, setBusy] = useState(false);
    const sections = useMemo(() => orderSidebarSections(constructionSections, draft), [draft]);
    const section = sections.find(item => item.id === sectionId) || sections[0];
    const sectionOrder = sections.map(item => item.id);
    const menuOrder = section ? (draft.menus?.[section.id] || menusForSection(section.id).map(menu => menu.id)) : [];
    const selectedMenu = menuOrder.includes(menuId) ? menuId : menuOrder[0] || "";
    const selectedMenuLabel = settingsDrilldown ? "Settings" : menusForSection(section?.id || "").find(menu => menu.id === selectedMenu)?.label || "";
    const tabMenuId = settingsDrilldown ? "settings" : selectedMenu;
    const baseTabs = tabsForMenu(tabMenuId);
    const savedTabOrder = draft.tabs?.[tabMenuId] || [];
    const tabOrder = [
        ...savedTabOrder.filter(id => baseTabs.some(tab => tab.id === id)),
        ...baseTabs.map(tab => tab.id).filter(id => !savedTabOrder.includes(id)),
    ];

    const reorder = (column: "sections" | "menus" | "tabs", from: number, to: number) => {
        if (column === "sections") setDraft(current => ({ ...current, sections: move(sectionOrder, from, to) }));
        else if (column === "menus" && section) {
            const reordered = move(menuOrder, from, to);
            setMenuId(reordered[to] || menuId);
            setDraft(current => ({ ...current, menus: { ...current.menus, [section.id]: reordered } }));
        }
        else if (column === "tabs") setDraft(current => ({ ...current, tabs: { ...current.tabs, [tabMenuId]: move(tabOrder, from, to) } }));
    };

    const persist = async (sidebarOrder: SidebarOrder, reset: boolean) => {
        if (!user) return;
        setBusy(true);
        try {
            await axiosInstance.put("/auth/preferences", { sidebarOrder });
            dispatch(updateUser({ ...user, preferences: { ...user.preferences, sidebarOrder } }));
            setDraft(sidebarOrder);
            setBaseline(sidebarOrder);
            toast.success(reset ? "Sidebar order reset to defaults" : "Sidebar order saved");
        } catch {
            toast.error("Could not save sidebar order");
        } finally { setBusy(false); }
    };

    const renderRows = (ids: string[], selected: string, column: "sections" | "menus" | "tabs") => ids.map((id, index) => {
        const item = column === "sections" ? sections.find(entry => entry.id === id) : column === "menus" ? menusForSection(section?.id || "").find(entry => entry.id === id) : baseTabs.find(entry => entry.id === id);
        const label = item?.label || id;
        const icon = item && "icon" in item ? item.icon : undefined;
        return <div className={`smo-row ${id === selected ? "selected" : ""}`} key={id}>
            <button className="smo-handle" title="Drag to reorder" draggable onDragStart={event => event.dataTransfer.setData("text/plain", String(index))} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const from = Number(event.dataTransfer.getData("text/plain")); if (from !== index) reorder(column, from, index); }}><span>⠿</span></button>
            <button className="smo-select" onClick={() => {
                if (column === "sections") { setSectionId(id); setSettingsDrilldown(false); }
                else if (column === "menus") { setMenuId(id); setSettingsDrilldown(false); }
                else if (section?.id === "system" && selectedMenu === "administration" && id === "/settings") setSettingsDrilldown(true);
            }}>{icon && <Icon name={icon} size={16}/>}<span>{label}</span></button>
            {(column !== "tabs" || (section?.id === "system" && selectedMenu === "administration" && id === "/settings")) && <button className="smo-next" onClick={() => {
                if (column === "sections") { setSectionId(id); setSettingsDrilldown(false); }
                else if (column === "menus") { setMenuId(id); setSettingsDrilldown(false); }
                else setSettingsDrilldown(true);
            }} aria-label={`Select ${label}`}><Icon name="chevron" size={16}/></button>}
        </div>;
    });

    return <div className="sidebar-ordering">
        <header className="smo-head"><div><h2>Sidebar Menu Ordering</h2><p>Choose a section, then a menu, to reorder the tabs shown for that menu. Save to apply the order to your account.</p></div><div className="smo-actions"><button className="btn btn-light" disabled={busy} onClick={() => { setDraft(defaults); void persist(defaults, true); }}>Reset defaults</button><button className="btn btn-primary" disabled={busy || JSON.stringify(draft) === JSON.stringify(baseline)} onClick={() => void persist(draft, false)}><Icon name="download" size={15}/>{busy ? "Saving…" : "Save order"}</button></div></header>
        <div className="smo-columns">
            <section className="smo-panel"><header><b>Sections</b><small>Groups in your main sidebar</small></header><div>{renderRows(sectionOrder, section?.id || "", "sections")}</div></section>
            <section className="smo-panel"><header><b>Menus <i>· {section?.label || ""}</i></b><small>Menus in the selected section</small></header><div>{renderRows(menuOrder, selectedMenu, "menus")}</div></section>
            <section className="smo-panel"><header><b>Tabs <i>· {selectedMenuLabel}</i></b><small>Links in the selected menu</small></header><div>{renderRows(tabOrder, "", "tabs")}</div></section>
        </div>
    </div>;
}
