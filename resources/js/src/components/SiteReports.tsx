import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { dateText } from "../lib/dates";
import { matchesSearch } from "../lib/search";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import SiteReportForm, { type SiteImage } from "./SiteReportForm";
import TableEntries from "./TableEntries";
import TableFilters, { type FilterValues } from "./TableFilters";
import TablePages from "./TablePages";
import { WhoCell, type WhoFields } from "./whoColumn";
import "../pages/attendance.css";
import "./project-breakdown.css";

type Report = WhoFields & { id: number; project_id: number; project: string; engineer_id: number; engineer: string; phone: string; report_date: string; work_done: string; present: number; absent: number; images: number };
type Details = Omit<Report, "images" | "present" | "absent"> & { workers: { id: number; name: string; phone: string | null; department: string | null; status: "present" | "absent" }[]; images: SiteImage[] };
type HeadProps = { onExport: (format: ExportFormat) => void; onRefresh: () => void; add: ReactNode };

/** The daily reports of the contract engineers: of one project (or one engineer on it) in its details, or of all projects with `head` above them. */
export default function SiteReports({ projectId, engineerId, head }: { projectId?: string; engineerId?: number; head?: (props: HeadProps) => ReactNode }) {
    const { hasPermission } = usePermission();
    const canSend = hasPermission("create site reports");
    const canDelete = hasPermission("delete site reports");
    const [reports, setReports] = useState<Report[] | null>(null);
    const [today, setToday] = useState("");
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [form, setForm] = useState<{ project: string; engineer: string } | null>(null);
    const [details, setDetails] = useState<{ id: number; report: Details | null; error: string } | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<Report | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [deleteError, setDeleteError] = useState("");
    const latest = useRef(0);

    const { date_from, date_to } = filters;
    const load = useCallback(async () => {
        const request = ++latest.current;
        try {
            const { data } = (await axiosInstance.get("/construction/site-reports", { params: { project_id: projectId, date_from: date_from || undefined, date_to: date_to || undefined } })).data;
            if (request !== latest.current) return;
            setReports(data.reports);
            setToday(data.today);
            setError("");
        } catch (requestError) {
            if (request === latest.current) setError(apiError(requestError));
        }
    }, [projectId, date_from, date_to]);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => { setPage(1); }, [search, filters, perPage]);

    const view = async (report: Report) => {
        setDetails({ id: report.id, report: null, error: "" });
        const show = (next: { report: Details | null; error: string }) => setDetails(current => current?.id === report.id ? { id: report.id, ...next } : current);
        try {
            show({ report: (await axiosInstance.get(`/construction/site-reports/${report.id}`)).data.data, error: "" });
        } catch (requestError) {
            show({ report: null, error: apiError(requestError) });
        }
    };
    const remove = async (reason: string) => {
        setDeleting(true);
        setDeleteError("");
        try {
            await axiosInstance.delete(`/construction/site-reports/${deleteTarget?.id}`, { data: { reason } });
            toast.success("Site report deleted.");
            setDeleteTarget(null);
            await load();
        } catch (requestError) {
            setDeleteError(apiError(requestError));
        } finally {
            setDeleting(false);
        }
    };

    const all = (reports ?? []).filter(row => !engineerId || row.engineer_id === engineerId);
    const options = (key: "project" | "engineer") => [...new Map(all.map(row => [String(row[`${key}_id`]), row[key]])).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
    const projects = useMemo(() => options("project"), [reports]);
    const engineers = useMemo(() => options("engineer"), [reports]);
    const found = all.filter(row => matchesSearch(search, [row.project, row.engineer, row.phone, row.work_done, row.who, dateText(row.report_date)])
        && (!filters.project || String(row.project_id) === filters.project) && (!filters.engineer || String(row.engineer_id) === filters.engineer));
    const lastPage = Math.max(1, Math.ceil(found.length / perPage));
    const current = Math.min(page, lastPage);
    const visible = found.slice((current - 1) * perPage, current * perPage);
    const columns = projectId ? 8 : 9;

    const exportTable = (format: ExportFormat) => void exportSheet(format, "Site Reports", {
        headers: ["Date", "Project", "Engineer", "Phone", "What was done", "Present", "Absent", "Photos", "Who"],
        rows: found.map(row => [dateText(row.report_date), row.project, row.engineer, row.phone, row.work_done, row.present, row.absent, row.images, row.who]),
    });
    const add = canSend && <button type="button" className="btn btn-primary" onClick={() => setForm({ project: projectId ?? "", engineer: engineerId ? String(engineerId) : "" })}><Icon name="plus" size={16}/> Add Site Report</button>;
    const shown = details?.report;

    return <>
        {head ? head({ onExport: exportTable, onRefresh: () => void load(), add }) : <div className="project-breakdown__bar site-reports__bar"><p>What the contract engineers did each day, with their workers and photos.</p>{add}</div>}
        <div className="panel construction-table-panel template-datatable data-table attendance-page">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search site reports"/></div>
                <div className="table-tools"><TableFilters dateLabel="Date" values={filters} onChange={setFilters} selects={[
                    ...(projectId ? [] : [{ key: "project", all: "All projects", options: projects }]),
                    ...(engineerId ? [] : [{ key: "engineer", all: "All engineers", options: engineers }]),
                ]}/></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table attendance-table">
                <thead><tr><th>Date</th>{!projectId && <th>Project</th>}<th>Engineer</th><th>What was done</th><th>Present</th><th>Absent</th><th>Photos</th><th>Who</th><th>Actions</th></tr></thead>
                <tbody>
                    {!error && visible.map(row => <tr key={row.id}>
                        <td>{dateText(row.report_date)}</td>
                        {!projectId && <td><b>{row.project}</b></td>}
                        <td>{row.engineer}</td>
                        <td><span className="site-report-text" title={row.work_done}>{row.work_done}</span></td>
                        <td className="is-present">{row.present}</td>
                        <td className="is-absent">{row.absent}</td>
                        <td>{row.images}</td>
                        <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                        <td><div className="row-actions construction-row-actions">
                            <button type="button" title="View report" aria-label={`View report of ${row.engineer}, ${dateText(row.report_date)}`} onClick={() => void view(row)}><Icon name="eye" size={15}/></button>
                            {canSend && row.report_date === today && <button type="button" title="Edit report" aria-label={`Edit report of ${row.engineer}`} onClick={() => setForm({ project: String(row.project_id), engineer: String(row.engineer_id) })}><Icon name="edit" size={15}/></button>}
                            {canDelete && <button type="button" className="danger" title="Delete report" aria-label={`Delete report of ${row.engineer}, ${dateText(row.report_date)}`} onClick={() => { setDeleteError(""); setDeleteTarget(row); }}><Icon name="delete" size={15}/></button>}
                        </div></td>
                    </tr>)}
                    {(error || !reports || !visible.length) && <tr><td colSpan={columns} className="attendance-empty">{error || (!reports ? <AppLoader size="table"/> : all.length ? "No site reports match the search or filters." : "No site reports yet.")}</td></tr>}
                </tbody>
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={current} perPage={perPage} total={found.length} onPerPage={setPerPage}/>
                <TablePages page={current} pages={lastPage} onPage={setPage}/>
            </div>
        </div>

        {form && <SiteReportForm project={form.project} engineer={form.engineer} onClose={() => { setForm(null); void load(); }} onSaved={() => { setForm(null); void load(); }}/>}

        <Modal open={!!details} size="wide" title="Site Report" subtitle={shown ? `${shown.project} · ${shown.engineer} · ${dateText(shown.report_date)}` : ""} onClose={() => setDetails(null)}
            footer={<button type="button" className="btn btn-primary" onClick={() => setDetails(null)}>Close</button>}>
            {details?.error ? <div role="alert" className="alert alert-danger">{details.error}</div> : !shown ? <AppLoader size="table"/> : <div className="site-report-view">
                <h4>What was done</h4>
                <p className="site-report-view__text">{shown.work_done}</p>
                <h4>Attendance of the workers</h4>
                {shown.workers.length ? <div className="construction-record-detail__table-wrap"><table>
                    <thead><tr><th>Name</th><th>Department</th><th>Phone</th><th>Status</th></tr></thead>
                    <tbody>{shown.workers.map(row => <tr key={row.id}><td><b>{row.name}</b></td><td>{row.department || "—"}</td><td>{row.phone || "—"}</td><td><span className={`attendance-status is-${row.status}`}>{row.status === "present" ? "Present" : "Absent"}</span></td></tr>)}</tbody>
                </table></div> : <p>No workers were written in this report.</p>}
                <h4>Photos of the building</h4>
                {shown.images.length ? <div className="add-images">{shown.images.map(image => <figure key={image.id}><a href={image.image_url} target="_blank" rel="noreferrer" title="Open full size"><img src={image.image_url} alt={image.title} loading="lazy"/></a></figure>)}</div> : <p>No photos in this report.</p>}
            </div>}
        </Modal>
        <DeleteDialog open={!!deleteTarget} title="Delete Site Report" message={`Are you sure you want to delete the report of ${deleteTarget?.engineer ?? ""} on ${dateText(deleteTarget?.report_date)}? Its photos are deleted too.`}
            pending={deleting} error={deleteError} onClose={() => setDeleteTarget(null)} onDelete={reason => void remove(reason)}/>
    </>;
}
