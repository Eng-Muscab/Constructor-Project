import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import Modal from "../components/Modal";
import SearchSelect, { type Choice } from "../components/SearchSelect";
import { matchesSearch } from "../lib/search";
import axiosInstance from "../utils/axios";

type Person = {
    id: number;
    employee_no: string;
    name: string;
    phone: string | null;
    status: "present" | "absent" | null;
    /** The other project this person is already present at that day. */
    present_at: string | null;
};
type Sheet = { date: string; taken: boolean; who: string | null; employees: Person[] };
type Props = {
    open: boolean;
    projects: Choice[];
    /** What the form starts with. */
    project: string;
    onSaved: () => void;
    onClose: () => void;
};

const failure = (error: unknown) => (error as { message?: string })?.message || "The request could not be completed.";

/** Tick who is present on a project today; everyone else is absent. Opening it again the same day corrects it. */
export default function AttendanceForm({ open, projects, project: startProject, onSaved, onClose }: Props) {
    const [project, setProject] = useState("");
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [present, setPresent] = useState<Set<number>>(new Set());
    const [search, setSearch] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        if (!open) return;
        setProject(startProject || (projects.length === 1 ? projects[0].value : ""));
        setSearch("");
    }, [open]);
    useEffect(() => {
        setSheet(null);
        setError("");
        if (!open || !project) return;
        let current = true;
        axiosInstance.get("/construction/attendance", { params: { project_id: project } }).then(({ data }) => {
            if (!current) return;
            setSheet(data.data);
            setPresent(new Set((data.data as Sheet).employees.filter((person) => person.status === "present").map((person) => person.id)));
        }).catch((reason) => { if (current) setError(failure(reason)); });
        return () => { current = false; };
    }, [open, project]);

    const free = (sheet?.employees ?? []).filter((person) => !person.present_at);
    const visible = (sheet?.employees ?? []).filter((person) => matchesSearch(search, [person.name, person.employee_no, person.phone]));
    const tickable = visible.filter((person) => !person.present_at);
    const allTicked = tickable.length > 0 && tickable.every((person) => present.has(person.id));
    const count = free.filter((person) => present.has(person.id)).length;
    const tick = (people: Person[], on: boolean) => setPresent((current) => {
        const next = new Set(current);
        people.forEach(({ id }) => on ? next.add(id) : next.delete(id));
        return next;
    });

    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (!sheet || saving) return;
        setSaving(true);
        setError("");
        try {
            await axiosInstance.post("/construction/attendance", {
                project_id: Number(project),
                date: sheet.date,
                employees: free.map((person) => ({ employee_id: person.id, status: present.has(person.id) ? "present" : "absent" })),
            });
            toast.success("Attendance saved.");
            onSaved();
        } catch (reason) {
            setError(failure(reason));
        } finally {
            setSaving(false);
        }
    };

    return <Modal open={open} size="wide" title={sheet?.taken ? "Edit Attendance" : "Add Attendance"} subtitle="Tick the employees who are present. Everyone else is absent." onClose={() => { if (!saving) onClose(); }} footer={<>
        <button type="button" className="btn btn-cancel" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="submit" form="attendance-form" className="btn btn-primary" disabled={saving || !free.length}>{saving ? "Saving…" : "Save Attendance"}</button>
    </>}>
        <form id="attendance-form" className="clean-form form-grid" onSubmit={save}>
            <label className="field"><span>Project<i>*</i></span><SearchSelect value={project} choices={projects} onChange={setProject} placeholder="Select project"/></label>
            <label className="field"><span>Date (today only)</span><input readOnly value={(sheet ? new Date(`${sheet.date}T00:00:00`) : new Date()).toLocaleDateString("en-GB", { weekday: "long", day: "2-digit", month: "short", year: "numeric" })}/></label>
            {sheet && <>
                <label className="field"><span>Search</span><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }} placeholder="Name, ID or phone"/></label>
                <div className="field"><span>{sheet.taken ? `Taken by ${sheet.who ?? "System"}` : "Not taken yet"}</span><p className="attendance-count" aria-live="polite"><b className="is-present">{count} present</b><b className="is-absent">{free.length - count} absent</b></p></div>
                <div className="field full attendance-check">
                    <label className="attendance-all"><input type="checkbox" checked={allTicked} disabled={!tickable.length} onChange={() => tick(tickable, !allTicked)}/><span>Everyone is present</span></label>
                    {visible.map((person) => <label key={person.id}>
                        <input type="checkbox" checked={present.has(person.id)} disabled={!!person.present_at} onChange={(event) => tick([person], event.target.checked)}/>
                        <span>{person.name}<small>{[person.employee_no, person.phone].filter(Boolean).join(" · ")}</small></span>
                        {person.present_at ? <em className="attendance-status is-elsewhere">At {person.present_at}</em> : <em className={`attendance-status is-${present.has(person.id) ? "present" : "absent"}`}>{present.has(person.id) ? "Present" : "Absent"}</em>}
                    </label>)}
                    {!visible.length && <p className="attendance-empty">No employees found.</p>}
                </div>
            </>}
            {!sheet && !error && <p className="field full attendance-empty">{project ? "Loading employees…" : "Select a project to see the employees."}</p>}
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
        </form>
    </Modal>;
}
