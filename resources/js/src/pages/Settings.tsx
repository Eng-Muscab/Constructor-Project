import { useState } from "react";
import Icon from "../components/Icon";
import Roles from "./Roles";
import OrganizationSettings from "./settings/OrganizationSettings";
import { useSearchParams } from "react-router-dom";
import SidebarMenuOrdering from "./settings/SidebarMenuOrdering";
import DatabaseUpdates from "./settings/DatabaseUpdates";
import { SETTINGS_NAVIGATION } from "../lib/settingsNavigation";
import { usePermission } from "../hooks/usePermission";
import { useSelector } from "react-redux";
import type { IRootState } from "../store";
import SystemTabs from "../components/SystemTabs";

type SectionId = string;

export default function Settings(){
    const user = useSelector((state: IRootState) => state.auth.user);
    const { hasAnyPermission } = usePermission();
    const [params, setParams] = useSearchParams();
    const initial = params.get("section");
    const settingsOrder = user?.preferences?.sidebarOrder?.tabs?.settings || [];
    const sections = SETTINGS_NAVIGATION.filter(item => hasAnyPermission(item.permissions)).sort((a, b) => {
        const ai = settingsOrder.indexOf(a.id), bi = settingsOrder.indexOf(b.id);
        return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
    });
    const [active,setActive] = useState<SectionId>(sections.some(item=>item.id===initial)?initial as SectionId:sections.some(item=>item.id==="organization")?"organization":sections[0]?.id);
    const select = (id:SectionId) => {setActive(id);setParams({section:id},{replace:true})};
    return <div className="settings-page">
        <div className="breadcrumb settings-breadcrumb"><span>Dashboard</span><span>›</span><b>Settings</b></div>
        <SystemTabs group="administration"/>
        <section className="settings-shell panel"><h1>Settings</h1><div className="settings-layout">
            <aside className="settings-nav">{sections.map(item=><button key={item.id} className={active===item.id?"active":""} onClick={()=>select(item.id)}><Icon name={item.icon} size={17}/>{item.label}</button>)}</aside>
            <main className="settings-content" key={active}>
                {active==="organization"?<OrganizationSettings/>
                :active==="roles"?<Roles embedded/>
                :active==="sidebar-order"?<SidebarMenuOrdering/>
                :active==="database"?<DatabaseUpdates/>:null}
            </main>
        </div></section>
    </div>;
}
