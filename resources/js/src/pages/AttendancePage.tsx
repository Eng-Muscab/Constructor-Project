import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppLoader from "../components/AppLoader";
import DatePicker, { isoDate } from "../components/DatePicker";
import Icon from "../components/Icon";
import ModuleTabs, { ATTENDANCE_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import SiteReportForm from "../components/SiteReportForm";
import TableEntries from "../components/TableEntries";
import TableFilters, { type FilterValues } from "../components/TableFilters";
import TablePages from "../components/TablePages";
import { usePermission } from "../hooks/usePermission";
import { matchesSearch } from "../lib/search";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import axiosInstance from "../utils/axios";
import "./attendance.css";

type Mark = {
    mark_id: number; project_id: number; project: string; engineer_id: number; engineer: string;
    name: string; phone: string | null; department: string | null; status: "present" | "absent"; who: string;
};
type Missing = { project: string; engineer: string };

const STATUS = [{ value: "present", label: "Present" }, { value: "absent", label: "Absent" }];
const statusText = (status: string) => status === "present" ? "Present" : "Absent";

/** People → Attendance: which site workers were present and absent on a day. Their engineer takes it in the daily site report. */
export default function AttendancePage() {
    const { hasPermission } = usePermission();
    const canTake = hasPermission("create site reports");
    const today = isoDate(new Date());
    const [date, setDate] = useState(today);
    const [marks, setMarks] = useState<Mark[]>([]);
    const [missing, setMissing] = useState<Missing[]>([]);
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    /** The report the form opens with; null while it is closed. */
    const [taking, setTaking] = useState<{ project: string; engineer: string } | null>(null);
    const latest = useRef(0);
    /** Attendance is taken and corrected on the day itself only. */
    const canEdit = canTake && date === today;

    const load = useCallback(async () => {
        const request = ++latest.current;
        setState("loading");
        try {
            const { data } = await axiosInstance.get("/construction/attendance", { params: { date } });
            if (request !== latest.current) return;
            setMarks(data.data.marks);
            setMissing(data.data.missing);
            setState("ready");
        } catch {
            if (request !== latest.current) return;
            setMarks([]);
            setMissing([]);
            setState("error");
        }
    }, [date]);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => { setPage(1); }, [date, search, filters, perPage]);

    const options = useMemo(() => {
        const of = (key: "project" | "engineer" | "department") => [...new Set(marks.map(mark => mark[key]).filter((name): name is string => !!name))].sort().map(name => ({ value: name, label: name }));
        return { project: of("project"), engineer: of("engineer"), department: of("department") };
    }, [marks]);
    const found = marks.filter(mark => matchesSearch(search, [mark.name, mark.phone, mark.department, mark.engineer, mark.project, mark.status, mark.who])
        && (["project", "engineer", "department", "status"] as const).every(key => !filters[key] || mark[key] === filters[key]));
    const lastPage = Math.max(1, Math.ceil(found.length / perPage));
    const current = Math.min(page, lastPage);
    const visible = found.slice((current - 1) * perPage, current * perPage);
    const presentCount = found.filter(mark => mark.status === "present").length;
    const close = () => { setTaking(null); void load(); };
    // What was saved is of today, so today is shown.
    const saved = () => { if (date === today) close(); else { setTaking(null); setDate(today); } };

    const exportTable = (format: ExportFormat) => exportSheet(format, `Attendance ${date}`, {
        headers: ["Worker", "Phone", "Department", "Engineer", "Project", "Status", "Who"],
        rows: found.map(mark => [mark.name, mark.phone ?? "", mark.department ?? "", mark.engineer, mark.project, statusText(mark.status), mark.who]),
    });

    return <section className="construction-page construction-page--flat attendance-page">
        <PageHead title="Attendance" description="Which site workers were present and absent each day" onExport={format => void exportTable(format)} onRefresh={() => void load()}>
            {canTake && <button type="button" className="btn btn-primary" onClick={() => setTaking({ project: "", engineer: "" })}><Icon name="plus" size={16}/> Add Attendance</button>}
        </PageHead>
        <ModuleTabs tabs={ATTENDANCE_TABS}/>
        {missing.length > 0 && <p className="attendance-note"><span>No attendance yet today from:</span> <b>{missing.map(row => `${row.engineer} (${row.project})`).join(", ")}</b></p>}
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search attendance"/></div>
                <div className="table-tools"><TableFilters selects={[
                    { key: "project", all: "All projects", options: options.project },
                    { key: "engineer", all: "All engineers", options: options.engineer },
                    { key: "department", all: "All departments", options: options.department },
                    { key: "status", all: "All statuses", options: STATUS },
                ]} values={filters} onChange={setFilters}>
                    <div className="table-filter-dates"><DatePicker value={date} max={today} onChange={value => setDate(value || today)} placeholder="Date" ariaLabel="Date"/></div>
                </TableFilters></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table attendance-table">
                <thead><tr><th>Worker</th><th>Phone</th><th>Department</th><th>Engineer</th><th>Project</th><th>Status</th><th>Who</th>{canEdit && <th>Actions</th>}</tr></thead>
                <tbody>
                    {state === "ready" && visible.map(mark => <tr key={mark.mark_id}>
                        <td><b>{mark.name}</b></td>
                        <td>{mark.phone || "—"}</td>
                        <td>{mark.department || "—"}</td>
                        <td>{mark.engineer}</td>
                        <td>{mark.project}</td>
                        <td><span className={`attendance-status is-${mark.status}`}>{statusText(mark.status)}</span></td>
                        <td>{mark.who}</td>
                        {canEdit && <td><div className="row-actions construction-row-actions"><button type="button" title="Edit attendance" aria-label={`Edit attendance of ${mark.project}`} onClick={() => setTaking({ project: String(mark.project_id), engineer: String(mark.engineer_id) })}><Icon name="edit" size={15}/></button></div></td>}
                    </tr>)}
                    {(state !== "ready" || !visible.length) && <tr><td colSpan={8} className="attendance-empty">{state === "loading" ? <AppLoader size="table"/> : state === "error" ? "The attendance could not be loaded." : marks.length ? "No workers match these filters." : "No attendance was taken on this day."}</td></tr>}
                </tbody>
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={current} perPage={perPage} total={found.length} onPerPage={setPerPage}/>
                {found.length > 0 && <p className="attendance-count"><b className="is-present">{presentCount} present</b><b className="is-absent">{found.length - presentCount} absent</b></p>}
                <TablePages page={current} pages={lastPage} onPage={setPage}/>
            </div>
        </div>
        {taking && <SiteReportForm project={taking.project} engineer={taking.engineer} onClose={close} onSaved={saved}/>}
    </section>;
}
