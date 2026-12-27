import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Icon from "./Icon";
import axiosInstance from "../utils/axios";

/**
 * Shown when the code is newer than the database (migrations not run yet): pages would fail with
 * "table / column not found". An administrator is sent to Settings, where the updates are run.
 */
export default function DatabaseUpdateBanner() {
    const [pending, setPending] = useState<string[]>([]);
    const [canUpdate, setCanUpdate] = useState(false);
    const { pathname, search } = useLocation();
    const onPage = pathname === "/settings" && search.includes("section=database");

    // Asked again when the updates page is opened or left, so it goes away once they have run.
    useEffect(() => {
        axiosInstance.get("/system/status").then(r => {
            setPending(r.data?.data?.pending_migrations || []);
            setCanUpdate(!!r.data?.data?.can_update);
        }).catch(() => undefined);
    }, [onPage]);

    if (!pending.length || onPage) return null;
    return <div className="db-update-banner" role="alert">
        <Icon name="alert" size={18}/>
        <div><b>The database needs {pending.length} update{pending.length === 1 ? "" : "s"}.</b>
            <span>{canUpdate ? " Some pages will show errors until it is updated." : " Ask an administrator to update it (or run php artisan migrate)."}</span></div>
        {canUpdate && <Link className="btn btn-primary" to="/settings?section=database">Open Database Updates</Link>}
    </div>;
}
