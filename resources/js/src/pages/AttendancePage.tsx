import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import DatePicker, { isoDate } from "../components/DatePicker";
import Icon from "../components/Icon";
import ModuleTabs, { ATTENDANCE_TABS } from "../components/ModuleTabs";
import PageHead from "../components/PageHead";
import type { Choice } from "../components/SearchSelect";
import TableEntries from "../components/TableEntries";
import TableFilters, { type FilterValues } from "../components/TableFilters";
import { usePermission } from "../hooks/usePermission";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { loadAllRecords } from "../services/constructionOverview";
import { matchesSearch } from "../lib/search";
import axiosInstance from "../utils/axios";
import AttendanceForm from "./AttendanceForm";
import "./attendance.css";

type Mark = {
    id: number;
    project_id: number;
    project: string;
    employee_no: string;
    name: string;
    phone: string | null;
    department: string | null;
    title: string | null;
    status: "present" | "absent";
    who: string | null;
};

const STATUS = [{ value: "present", label: "Present" }, { value: "absent", label: "Absent" }];
const statusText = (status: string) => status === "present" ? "Present" : "Absent";

/** People → Attendance: who was present and absent on a day, taken from the app or with Add Attendance. */
export default function AttendancePage() {
    const { hasPermission } = usePermission();
    const canTake = hasPermission("create attendance");
    const today = isoDate(new Date());
    const [projects, setProjects] = useState<Choice[]>([]);
    const [date, setDate] = useState(today);
    const [marks, setMarks] = useState<Mark[]>([]);
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [state, setState] = useState<"loading" | "ready" | "error">("loading");
    /** The project the form opens with; null while it is closed. */
    const [taking, setTaking] = useState<string | null>(null);
    const latest = useRef(0);
    /** Attendance is taken and corrected on the day itself only. */
    const canEdit = canTake && date === today;

    useEffect(() => {
        loadAllRecords("/construction/projects").then((rows) => setProjects(rows.map((row) => ({ value: String(row.id), label: [row.reference, row.name].filter(Boolean).join(" — ") })))).catch(() => undefined);
    }, []);
    const load = useCallback(async () => {
        const request = ++latest.current;
        setState("loading");
        try {
            const { data } = await axiosInstance.get("/construction/attendance", { params: { date } });
            if (request !== latest.current) return;
            setMarks(data.data.marks);
            setState("ready");
        } catch {
            if (request !== latest.current) return;
            setMarks([]);
            setState("error");
        }
    }, [date]);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => { setPage(1); }, [date, search, filters, perPage]);

    const departments = useMemo(() => [...new Set(marks.map((mark) => mark.department).filter((name): name is string => !!name))].sort().map((name) => ({ value: name, label: name })), [marks]);
    const found = marks.filter((mark) => matchesSearch(search, [mark.name, mark.employee_no, mark.phone, mark.department, mark.title, mark.project, mark.status, mark.who ?? "System"])
        && (!filters.project || String(mark.project_id) === filters.project)
        && (!filters.department || mark.department === filters.department)
        && (!filters.status || mark.status === filters.status));
    const lastPage = Math.max(1, Math.ceil(found.length / perPage));
    const visible = found.slice((page - 1) * perPage, page * perPage);
    const presentCount = found.filter((mark) => mark.status === "present").length;

    const exportTable = (format: ExportFormat) => exportSheet(format, `Attendance ${date}`, {
        headers: ["ID", "Employee", "Phone", "Department", "Title", "Project", "Status", "Who"],
        rows: found.map((mark) => [mark.employee_no, mark.name, mark.phone ?? "", mark.department ?? "", mark.title ?? "", mark.project, statusText(mark.status), mark.who ?? "System"]),
    });

    return <section className="construction-page attendance-page">
        <PageHead title="Attendance" description="Who was present and absent each day" onExport={(format) => void exportTable(format)} onRefresh={() => void load()}>
            {canTake && <button type="button" className="btn btn-primary" onClick={() => setTaking(filters.project ?? "")}><Icon name="plus" size={16}/> Add Attendance</button>}
        </PageHead>
        <ModuleTabs tabs={ATTENDANCE_TABS}/>
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" aria-label="Search attendance"/></div>
                <div className="table-tools"><TableFilters selects={[
                    { key: "project", all: "All projects", options: projects },
                    { key: "department", all: "All departments", options: departments },
                    { key: "status", all: "All statuses", options: STATUS },
                ]} values={filters} onChange={setFilters}>
                    <div className="table-filter-dates"><DatePicker value={date} max={today} onChange={(value) => setDate(value || today)} placeholder="Date" ariaLabel="Date"/></div>
                </TableFilters></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table attendance-table">
                <thead><tr><th>ID</th><th>Employee</th><th>Phone</th><th>Department</th><th>Title</th><th>Project</th><th>Status</th><th>Who</th>{canEdit && <th>Actions</th>}</tr></thead>
                <tbody>
                    {state === "ready" && visible.map((mark) => <tr key={mark.id}>
                        <td><span className="record-id">{mark.employee_no}</span></td>
                        <td><b>{mark.name}</b></td>
                        <td>{mark.phone || "—"}</td>
                        <td>{mark.department || "—"}</td>
                        <td>{mark.title || "—"}</td>
                        <td>{mark.project}</td>
                        <td><span className={`attendance-status is-${mark.status}`}>{statusText(mark.status)}</span></td>
                        <td>{mark.who ?? "System"}</td>
                        {canEdit && <td><div className="row-actions construction-row-actions"><button type="button" title="Edit attendance" aria-label={`Edit attendance of ${mark.project}`} onClick={() => setTaking(String(mark.project_id))}><Icon name="edit" size={15}/></button></div></td>}
                    </tr>)}
                    {(state !== "ready" || !visible.length) && <tr><td colSpan={9} className="attendance-empty">{state === "loading" ? "Loading attendance…" : state === "error" ? "The attendance could not be loaded." : marks.length ? "No employees match these filters." : "No attendance was taken on this day."}</td></tr>}
                </tbody>
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={page} perPage={perPage} total={found.length} onPerPage={setPerPage}/>
                {found.length > 0 && <p className="attendance-count"><b className="is-present">{presentCount} present</b><b className="is-absent">{found.length - presentCount} absent</b></p>}
                <div className="circle-pagination">
                    <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
                    <b>{page}</b>
                    <button type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>›</button>
                </div>
            </div>
        </div>
        <AttendanceForm open={taking !== null} project={taking ?? ""} projects={projects} onClose={() => setTaking(null)} onSaved={() => { setTaking(null); if (date === today) void load(); else setDate(today); }}/>
    </section>;
}
