import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import DatePicker, { isoDate } from "./DatePicker";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import SearchSelect from "./SearchSelect";
import { WhoCell, type WhoFields } from "./whoColumn";
import "./project-breakdown.css";

type Person = { id: number; employee_no: string; name: string; position: string | null };
type Engineer = Person & WhoFields & { employee_id: number; phone: string | null; role: string | null; assigned_date: string };

const isEngineer = (person: Person) => /engineer|injineer/i.test(person.position ?? "");

/** Engineers assigned to one project, chosen from the company's employees. */
export default function ProjectEngineers({ projectId }: { projectId: string }) {
    const canEdit = usePermission().hasPermission("edit projects");
    const [engineers, setEngineers] = useState<Engineer[] | null>(null);
    const [available, setAvailable] = useState<Person[]>([]);
    const [error, setError] = useState("");
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [modal, setModal] = useState<{ engineer: Engineer | null } | null>(null);
    const [form, setForm] = useState({ employee_id: "", role: "", assigned_date: "" });
    const [removeTarget, setRemoveTarget] = useState<Engineer | null>(null);

    const load = useCallback(async () => {
        try {
            const { data } = (await axiosInstance.get(`/construction/projects/${projectId}/engineers`)).data;
            setEngineers(data.engineers);
            setAvailable(data.available);
            setError("");
        } catch (requestError) {
            setError(apiError(requestError));
        }
    }, [projectId]);
    useEffect(() => { void load(); }, [load]);

    // Employees whose position is an engineering one come first.
    const choices = useMemo(() => [...available]
        .sort((a, b) => Number(isEngineer(b)) - Number(isEngineer(a)))
        .map(person => ({ value: String(person.id), label: person.position ? `${person.name} — ${person.position}` : person.name, hint: person.employee_no })), [available]);

    if (error) return <div role="alert" className="alert alert-danger">{error}</div>;
    if (!engineers) return <div className="construction-record-detail__state">Loading engineers…</div>;

    const run = async (request: () => Promise<unknown>, success: string) => {
        setSaving(true);
        setFormError("");
        try {
            await request();
            toast.success(success);
            setModal(null);
            setRemoveTarget(null);
            await load();
        } catch (requestError) {
            setFormError(apiError(requestError));
            toast.error(apiError(requestError));
        } finally {
            setSaving(false);
        }
    };

    const open = (engineer: Engineer | null) => {
        setForm({ employee_id: "", role: engineer?.role ?? "", assigned_date: engineer?.assigned_date.slice(0, 10) ?? isoDate(new Date()) });
        setFormError("");
        setModal({ engineer });
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const engineer = modal?.engineer;
        if (!engineer && !form.employee_id) return setFormError("Select an engineer.");
        if (!form.assigned_date) return setFormError("Select the assigned date.");
        const details = { role: form.role.trim() || null, assigned_date: form.assigned_date };
        void run(
            () => engineer
                ? axiosInstance.patch(`/construction/project-engineers/${engineer.id}`, details)
                : axiosInstance.post(`/construction/projects/${projectId}/engineers`, { ...details, employee_id: Number(form.employee_id) }),
            engineer ? "Engineer updated." : "Engineer added.",
        );
    };

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p>{engineers.length} {engineers.length === 1 ? "engineer" : "engineers"} on this project</p>
            {canEdit && <button type="button" className="btn btn-primary" onClick={() => open(null)}><Icon name="plus" size={15}/> Add engineer</button>}
        </div>
        {engineers.length
            ? <div className="construction-record-detail__table-wrap"><table>
                <thead><tr><th>ID</th><th>Engineer</th><th>Title</th><th>Phone</th><th>Role on project</th><th>Assigned date</th><th>Who</th>{canEdit && <th>Actions</th>}</tr></thead>
                <tbody>{engineers.map(engineer => <tr key={engineer.id}>
                    <td>{engineer.employee_no}</td>
                    <td><b>{engineer.name}</b></td>
                    <td>{engineer.position || "—"}</td>
                    <td>{engineer.phone || "—"}</td>
                    <td>{engineer.role || "—"}</td>
                    <td>{new Date(engineer.assigned_date).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" })}</td>
                    <td><WhoCell who={engineer.who} who_action={engineer.who_action}/></td>
                    {canEdit && <td><div className="row-actions construction-row-actions">
                        <button type="button" title="Edit engineer" aria-label={`Edit ${engineer.name}`} onClick={() => open(engineer)}><Icon name="edit" size={15}/></button>
                        <button type="button" className="danger" title="Remove engineer" aria-label={`Remove ${engineer.name}`} onClick={() => setRemoveTarget(engineer)}><Icon name="delete" size={15}/></button>
                    </div></td>}
                </tr>)}</tbody>
            </table></div>
            : <p className="construction-record-detail__empty">No engineers are assigned to this project yet.</p>}

        <Modal
            open={!!modal}
            title={modal?.engineer ? `Edit ${modal.engineer.name}` : "Add Engineer"}
            subtitle={modal?.engineer ? "Change the role or assigned date." : "Choose from your active employees."}
            onClose={() => setModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" form="project-engineer-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Engineer"}</button>
            </>}
        >
            <form id="project-engineer-form" className="form-grid" onSubmit={submit}>
                {!modal?.engineer && <label className="field full"><span>Engineer *</span>
                    <SearchSelect value={form.employee_id} choices={choices} onChange={value => setForm({ ...form, employee_id: value })} placeholder="Select engineer"/>
                </label>}
                <label className="field"><span>Role on project</span>
                    <input maxLength={80} value={form.role} onChange={event => setForm({ ...form, role: event.target.value })} placeholder="e.g. Site engineer"/>
                </label>
                <label className="field"><span>Assigned date *</span>
                    <DatePicker value={form.assigned_date} onChange={value => setForm({ ...form, assigned_date: value })} ariaLabel="Assigned date"/>
                </label>
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <DeleteDialog
            open={!!removeTarget}
            title="Remove Engineer"
            message={`Remove ${removeTarget?.name ?? "this engineer"} from this project? The employee record is kept.`}
            pending={saving}
            onClose={() => setRemoveTarget(null)}
            onDelete={reason => void run(() => axiosInstance.delete(`/construction/project-engineers/${removeTarget?.id}`, { data: { reason } }), "Engineer removed.")}
        />
    </div>;
}
