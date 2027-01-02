import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { matchesSearch } from "../lib/search";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import SearchSelect from "./SearchSelect";
import "../pages/attendance.css";
import "./project-breakdown.css";

type Sender = { project_id: number; project: string; reference: string | null; engineer_id: number; engineer: string; phone: string };
type Worker = { id: number; name: string; phone: string | null; work_category_id: number | null; department: string | null; status: "present" | "absent" | null; present_at: string | null };
export type SiteImage = { id: number; title: string; image_url: string };
type Sheet = { id: number | null; date: string; work_done: string; workers: Worker[]; departments: { id: number; name: string }[]; images: SiteImage[] };
type Picked = { key: number; file: File; preview: string };
type WorkerForm = { id: number | null; name: string; phone: string; department: string };

const MAX_SIZE = 10 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const unique = <T,>(rows: T[], key: (row: T) => number) => [...new Map(rows.map(row => [key(row), row])).values()];

/** Today's report of a contract engineer: what was done, which of their workers came, and photos. Opening it again the same day corrects it. */
export default function SiteReportForm({ project: startProject, engineer: startEngineer, onSaved, onClose }: { project: string; engineer: string; onSaved: () => void; onClose: () => void }) {
    const [senders, setSenders] = useState<Sender[] | null>(null);
    const [project, setProject] = useState(startProject);
    const [engineer, setEngineer] = useState(startEngineer);
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [workDone, setWorkDone] = useState("");
    const [present, setPresent] = useState<Set<number>>(new Set());
    const [search, setSearch] = useState("");
    const [worker, setWorker] = useState<WorkerForm | null>(null);
    const [picked, setPicked] = useState<Picked[]>([]);
    const [deleteTarget, setDeleteTarget] = useState<SiteImage | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const nextKey = useRef(1);
    const previews = useRef<Picked[]>([]);
    previews.current = picked;
    useEffect(() => () => previews.current.forEach(image => URL.revokeObjectURL(image.preview)), []);

    useEffect(() => {
        let current = true;
        axiosInstance.get("/construction/site-reports/options")
            .then(({ data }) => { if (current) setSenders(data.data); })
            .catch(reason => { if (current) { setSenders([]); setError(apiError(reason)); } });
        return () => { current = false; };
    }, []);

    const projects = unique(senders ?? [], row => row.project_id);
    const engineers = (senders ?? []).filter(row => String(row.project_id) === project);
    // With only one to choose from it is chosen, so an engineer with one project starts right away.
    const onlyProject = projects.length === 1 ? String(projects[0].project_id) : "";
    const onlyEngineer = engineers.length === 1 ? String(engineers[0].engineer_id) : "";
    useEffect(() => { if (!project && onlyProject) setProject(onlyProject); }, [project, onlyProject]);
    useEffect(() => { if (!engineer && onlyEngineer) setEngineer(onlyEngineer); }, [engineer, onlyEngineer]);

    useEffect(() => {
        setSheet(null);
        if (!project || !engineer) return;
        let current = true;
        setError("");
        axiosInstance.get("/construction/site-reports/today", { params: { project_id: project, engineer_id: engineer } }).then(({ data }) => {
            if (!current) return;
            const today = data.data as Sheet;
            setSheet(today);
            setWorkDone(today.work_done);
            setPresent(new Set(today.workers.filter(row => row.status === "present").map(row => row.id)));
        }).catch(reason => { if (current) setError(apiError(reason)); });
        return () => { current = false; };
    }, [project, engineer]);

    const workers = sheet?.workers ?? [];
    const free = workers.filter(row => !row.present_at);
    const visible = workers.filter(row => matchesSearch(search, [row.name, row.phone, row.department]));
    const tickable = visible.filter(row => !row.present_at);
    const allTicked = tickable.length > 0 && tickable.every(row => present.has(row.id));
    const count = free.filter(row => present.has(row.id)).length;
    const tick = (rows: Worker[], on: boolean) => setPresent(current => {
        const next = new Set(current);
        rows.forEach(({ id }) => on ? next.add(id) : next.delete(id));
        return next;
    });

    const pick = (event: ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        const good = files.filter(file => {
            const allowed = TYPES.includes(file.type) && file.size <= MAX_SIZE;
            if (!allowed) toast.error(`${file.name}: use a JPG, PNG, WEBP or GIF of 10 MB or less.`);
            return allowed;
        });
        const added = good.map(file => ({ key: nextKey.current++, file, preview: URL.createObjectURL(file) }));
        setPicked(current => [...current, ...added]);
    };
    const drop = (image: Picked) => {
        URL.revokeObjectURL(image.preview);
        setPicked(current => current.filter(other => other.key !== image.key));
    };

    const saveWorker = async () => {
        if (!worker || !sheet || busy) return;
        if (!worker.name.trim()) return setError("Enter the worker's name.");
        if (!worker.phone.trim()) return setError("Enter the worker's phone.");
        if (!worker.department) return setError("Select the worker's department.");
        setBusy("worker");
        setError("");
        try {
            const details = { name: worker.name.trim(), phone: worker.phone.trim(), work_category_id: Number(worker.department) };
            const saved = (worker.id
                ? await axiosInstance.patch(`/construction/site-workers/${worker.id}`, details)
                : await axiosInstance.post("/construction/site-workers", { ...details, engineer_id: Number(engineer) })).data.data;
            const old = sheet.workers.find(row => row.id === saved.id);
            const row: Worker = { id: saved.id, name: saved.name, phone: saved.phone, work_category_id: saved.work_category_id, department: saved.department, status: old?.status ?? null, present_at: old?.present_at ?? null };
            setSheet({ ...sheet, workers: [...sheet.workers.filter(entry => entry.id !== row.id), row].sort((a, b) => a.name.localeCompare(b.name)) });
            // Someone added today is there today.
            if (!old) tick([row], true);
            setWorker(null);
            toast.success(old ? "Worker updated." : "Worker added.");
        } catch (reason) {
            setError(apiError(reason));
        } finally {
            setBusy("");
        }
    };
    const removeWorker = async (row: Worker) => {
        setBusy("worker");
        setError("");
        try {
            await axiosInstance.patch(`/construction/site-workers/${row.id}`, { is_active: false });
            setSheet(current => current && { ...current, workers: current.workers.filter(entry => entry.id !== row.id) });
            tick([row], false);
            toast.success("Worker removed from the list.");
        } catch (reason) {
            setError(apiError(reason));
        } finally {
            setBusy("");
        }
    };

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!sheet || busy) return;
        if (worker) return setError("Save the worker first, or press Cancel beside it.");
        setBusy("Saving…");
        setError("");
        try {
            const saved: Sheet = (await axiosInstance.post("/construction/site-reports", {
                project_id: Number(project), engineer_id: Number(engineer), work_done: workDone.trim(),
                workers: free.map(row => ({ id: row.id, status: present.has(row.id) ? "present" : "absent" })),
            })).data.data;
            setSheet(saved);
            let failed = "";
            for (const [index, image] of picked.entries()) {
                setBusy(`Saving photo ${index + 1} of ${picked.length}…`);
                const body = new FormData();
                body.append("image", image.file);
                try {
                    const added: SiteImage = (await axiosInstance.post(`/construction/site-reports/${saved.id}/images`, body, { headers: { "Content-Type": "multipart/form-data" } })).data.data;
                    setSheet(current => current && { ...current, images: [...current.images, added] });
                    drop(image);
                } catch (reason) {
                    failed = `${image.file.name}: ${apiError(reason)}`;
                }
            }
            // Photos that could not be sent stay here to try again.
            if (failed) return setError(failed);
            toast.success("Site report saved.");
            onSaved();
        } catch (reason) {
            setError(apiError(reason));
        } finally {
            setBusy("");
        }
    };

    const deleteImage = async (reason: string) => {
        if (!deleteTarget || !sheet) return;
        setBusy("image");
        setError("");
        try {
            await axiosInstance.delete(`/construction/site-reports/${sheet.id}/images/${deleteTarget.id}`, { data: { reason } });
            setSheet({ ...sheet, images: sheet.images.filter(image => image.id !== deleteTarget.id) });
            setDeleteTarget(null);
            toast.success("Image deleted.");
        } catch (requestError) {
            setError(apiError(requestError));
        } finally {
            setBusy("");
        }
    };

    return <>
        <Modal open size="wide" title={sheet?.id ? "Edit Site Report" : "Add Site Report"} subtitle="What was done on the building today, who worked, and photos of it." onClose={() => { if (!busy) onClose(); }} footer={<>
            <button type="button" className="btn btn-cancel" onClick={onClose} disabled={!!busy}>Cancel</button>
            <button type="submit" form="site-report-form" className="btn btn-primary" disabled={!!busy || !sheet}>{busy.startsWith("Saving") ? busy : "Save Report"}</button>
        </>}>
            {!senders ? <AppLoader size="table"/> : !senders.length && !error
                ? <p className="attendance-empty">No engineer sends site reports yet. Open a project, go to Engineers, edit the engineer and tick "Sends a daily site report".</p>
                : <form id="site-report-form" className="clean-form form-grid site-report-form" onSubmit={save}>
                    <label className="field"><span>Project<i>*</i></span><SearchSelect value={project} disabled={!!startProject} placeholder="Select project"
                        choices={projects.map(row => ({ value: String(row.project_id), label: [row.reference, row.project].filter(Boolean).join(" — ") }))} onChange={value => { setProject(value); setEngineer(""); }}/></label>
                    <label className="field"><span>Engineer<i>*</i></span><SearchSelect value={engineer} disabled={!project || !!startEngineer} placeholder="Select engineer"
                        choices={engineers.map(row => ({ value: String(row.engineer_id), label: row.engineer, hint: row.phone }))} onChange={setEngineer}/></label>
                    <label className="field"><span>Date (today only)</span><input readOnly value={(sheet ? new Date(`${sheet.date}T00:00:00`) : new Date()).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric" })}/></label>
                    {project && engineer && !sheet && !error && <AppLoader size="table"/>}
                    {sheet && <>
                        <label className="field full"><span>What was done today<i>*</i></span>
                            <textarea required rows={3} maxLength={5000} value={workDone} onChange={event => setWorkDone(event.target.value)} placeholder="e.g. Finished the columns of the 2nd floor"/>
                        </label>

                        <div className="field full site-report-form__head">
                            <h4>Attendance of the workers</h4>
                            <p className="attendance-count" aria-live="polite"><b className="is-present">{count} present</b><b className="is-absent">{free.length - count} absent</b></p>
                            <button type="button" className="btn btn-light" disabled={!!busy || !!worker} onClick={() => { setError(""); setWorker({ id: null, name: "", phone: "", department: "" }); }}><Icon name="plus" size={15}/> Add worker</button>
                        </div>
                        {worker && <div className="field full site-report-form__worker" onKeyDown={event => { if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT") { event.preventDefault(); void saveWorker(); } }}>
                            <label className="field"><span>Name<i>*</i></span><input autoFocus maxLength={180} value={worker.name} onChange={event => setWorker({ ...worker, name: event.target.value })} placeholder="e.g. Ahmed Hassan Ali"/></label>
                            <label className="field"><span>Phone<i>*</i></span><input type="tel" maxLength={40} value={worker.phone} onChange={event => setWorker({ ...worker, phone: event.target.value })} placeholder="e.g. +252 61 234 5678"/></label>
                            <label className="field"><span>Department<i>*</i></span><SearchSelect value={worker.department} placeholder="Select department" choices={sheet.departments.map(row => ({ value: String(row.id), label: row.name }))} onChange={value => setWorker({ ...worker, department: value })}/></label>
                            <div><button type="button" className="btn btn-cancel" disabled={!!busy} onClick={() => setWorker(null)}>Cancel</button><button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void saveWorker()}>Save worker</button></div>
                        </div>}
                        {workers.length > 0 && <>
                            {workers.length > 8 && <label className="field full"><span>Search</span><input value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} placeholder="Name, phone or department"/></label>}
                            <div className="field full attendance-check">
                                <label className="attendance-all"><input type="checkbox" checked={allTicked} disabled={!tickable.length} onChange={() => tick(tickable, !allTicked)}/><span>Everyone is present</span></label>
                                {visible.map(row => <div key={row.id} className="site-report-form__row">
                                    <label>
                                        <input type="checkbox" checked={present.has(row.id)} disabled={!!row.present_at} onChange={event => tick([row], event.target.checked)}/>
                                        <span>{row.name}<small>{[row.department, row.phone].filter(Boolean).join(" · ")}</small></span>
                                        {row.present_at ? <em className="attendance-status is-elsewhere">At {row.present_at}</em> : <em className={`attendance-status is-${present.has(row.id) ? "present" : "absent"}`}>{present.has(row.id) ? "Present" : "Absent"}</em>}
                                    </label>
                                    <span className="row-actions">
                                        <button type="button" title="Edit worker" aria-label={`Edit ${row.name}`} disabled={!!busy} onClick={() => { setError(""); setWorker({ id: row.id, name: row.name, phone: row.phone ?? "", department: String(row.work_category_id ?? "") }); }}><Icon name="edit" size={14}/></button>
                                        {/* A worker already in today's report stays in it. */}
                                        {row.status === null && <button type="button" className="danger" title="Remove from the list" aria-label={`Remove ${row.name} from the list`} disabled={!!busy} onClick={() => void removeWorker(row)}><Icon name="close" size={14}/></button>}
                                    </span>
                                </div>)}
                                {!visible.length && <p className="attendance-empty">No workers found.</p>}
                            </div>
                        </>}
                        {!workers.length && !worker && <p className="field full attendance-empty">No workers yet. Press Add worker to write the first one.</p>}

                        <div className="field full site-report-form__head"><h4>Photos of the building</h4></div>
                        <div className="field full"><div className="add-images">
                            {sheet.images.map(image => <figure key={image.id}>
                                <a href={image.image_url} target="_blank" rel="noreferrer" title="Open full size"><img src={image.image_url} alt={image.title} loading="lazy"/></a>
                                <button type="button" className="add-images__remove" disabled={!!busy} title="Delete image" aria-label={`Delete ${image.title}`} onClick={() => { setError(""); setDeleteTarget(image); }}><Icon name="delete" size={13}/></button>
                            </figure>)}
                            {picked.map(image => <figure key={`new-${image.key}`}>
                                <img src={image.preview} alt={image.file.name}/>
                                <button type="button" className="add-images__remove" disabled={!!busy} title="Remove" aria-label={`Remove ${image.file.name}`} onClick={() => drop(image)}><Icon name="close" size={13}/></button>
                            </figure>)}
                            <button type="button" className="add-images__plus" disabled={!!busy} onClick={() => input.current?.click()}><Icon name="plus" size={26}/><span>Add photos</span></button>
                        </div></div>
                        <input ref={input} type="file" accept={TYPES.join(",")} multiple hidden aria-label="Photos to add" onChange={pick}/>
                    </>}
                    {error && !deleteTarget && <div role="alert" className="alert alert-danger field full">{error}</div>}
                </form>}
        </Modal>
        <DeleteDialog open={!!deleteTarget} title="Delete Image" message={`Are you sure you want to delete ${deleteTarget?.title ?? "this image"}? The file cannot be restored.`}
            pending={busy === "image"} error={error} onClose={() => { setError(""); setDeleteTarget(null); }} onDelete={reason => void deleteImage(reason)}/>
    </>;
}
