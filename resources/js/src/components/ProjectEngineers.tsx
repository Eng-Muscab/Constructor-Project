import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { counted, dateTimeText } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import ProjectEngineerDetails from "./ProjectEngineerDetails";
import SearchSelect, { namePhone } from "./SearchSelect";
import { WhoCell, type WhoFields } from "./whoColumn";
import "./project-breakdown.css";

type Person = { id: number; name: string; phone: string };
type Engineer = Person & WhoFields & { engineer_id: number; created_at: string; sends_reports: boolean; user_id: number | null; account: string | null };
type Account = { id: number; name: string; email: string };
/** `mode` is how an engineer is added: typed in for the first time, or chosen because another project already has them. */
type Form = { mode: "new" | "known"; engineer_id: string; name: string; phone: string; sends_reports: boolean; user_id: string };
const EMPTY: Form = { mode: "new", engineer_id: "", name: "", phone: "", sends_reports: false, user_id: "" };

/** The project's engineers: people from outside who take work paid per m² and manage their own workers. Not employees or users. */
export default function ProjectEngineers({ projectId }: { projectId: string }) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit projects");
    /** The account an engineer signs in with is chosen from the users. */
    const seesAccounts = hasPermission("view users");
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [engineers, setEngineers] = useState<Engineer[] | null>(null);
    const [available, setAvailable] = useState<Person[]>([]);
    const [error, setError] = useState("");
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [modal, setModal] = useState<{ engineer: Engineer | null } | null>(null);
    const [form, setForm] = useState<Form>(EMPTY);
    const [removeTarget, setRemoveTarget] = useState<Engineer | null>(null);
    /** The engineer whose details are open. */
    const [opened, setOpened] = useState<number | null>(null);

    const load = useCallback(async () => {
        try {
            const { data } = (await axiosInstance.get(`/construction/projects/${projectId}/engineers`)).data;
            setEngineers(data.engineers);
            setAvailable(data.available);
            setAccounts(data.accounts);
            setError("");
        } catch (requestError) {
            setError(apiError(requestError));
        }
    }, [projectId]);
    useEffect(() => { void load(); }, [load]);

    const choices = useMemo(() => available.map(person => ({ value: String(person.id), label: person.name, pick: namePhone(person.name, person.phone) })), [available]);

    if (opened) return <ProjectEngineerDetails projectId={projectId} engineerId={opened} onBack={() => setOpened(null)}/>;
    if (error) return <div role="alert" className="alert alert-danger">{error}</div>;
    if (!engineers) return <AppLoader size="table"/>;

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
        setForm({ ...EMPTY, name: engineer?.name ?? "", phone: engineer?.phone ?? "", sends_reports: engineer?.sends_reports ?? false, user_id: engineer?.user_id ? String(engineer.user_id) : "" });
        setFormError("");
        setModal({ engineer });
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const engineer = modal?.engineer;
        const known = !engineer && form.mode === "known";
        if (known && !form.engineer_id) return setFormError("Select an engineer.");
        const details = {
            ...(known ? { engineer_id: Number(form.engineer_id) } : { name: form.name.trim(), phone: form.phone.trim() }),
            sends_reports: form.sends_reports,
            // Someone registered before keeps the account they have; it is changed by editing them.
            ...(seesAccounts && !known ? { user_id: form.user_id ? Number(form.user_id) : null } : {}),
        };
        void run(
            () => engineer
                ? axiosInstance.patch(`/construction/project-engineers/${engineer.id}`, details)
                : axiosInstance.post(`/construction/projects/${projectId}/engineers`, details),
            engineer ? "Engineer updated." : "Engineer added.",
        );
    };

    return <div className="project-breakdown">
        <div className="project-breakdown__bar">
            <p>{`${counted(engineers.length, "engineer")} on this project`}</p>
            {canEdit && <button type="button" className="btn btn-primary" onClick={() => open(null)}><Icon name="plus" size={15}/> Add engineer</button>}
        </div>
        {engineers.length
            ? <div className="construction-record-detail__table-wrap"><table>
                <thead><tr><th>Engineer</th><th>Phone</th><th>Site reports</th>{seesAccounts && <th>Login account</th>}<th>Register date</th><th>Who</th><th className="project-breakdown__actions">Actions</th></tr></thead>
                <tbody>{engineers.map(engineer => <tr key={engineer.id}>
                    <td><button type="button" className="engineer-open" onClick={() => setOpened(engineer.engineer_id)}>{engineer.name}</button></td>
                    <td>{engineer.phone || "—"}</td>
                    <td>{engineer.sends_reports ? "Every day" : "No"}</td>
                    {seesAccounts && <td>{engineer.account || "—"}</td>}
                    <td>{dateTimeText(engineer.created_at)}</td>
                    <td><WhoCell who={engineer.who} who_action={engineer.who_action}/></td>
                    <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        <button type="button" title="View engineer" aria-label={`View ${engineer.name}`} onClick={() => setOpened(engineer.engineer_id)}><Icon name="eye" size={15}/></button>
                        {canEdit && <><button type="button" title="Edit engineer" aria-label={`Edit ${engineer.name}`} onClick={() => open(engineer)}><Icon name="edit" size={15}/></button>
                        <button type="button" className="danger" title="Remove engineer" aria-label={`Remove ${engineer.name}`} onClick={() => setRemoveTarget(engineer)}><Icon name="delete" size={15}/></button></>}
                    </div></td>
                </tr>)}</tbody>
            </table></div>
            : <p className="construction-record-detail__empty">No engineers are assigned to this project yet.</p>}

        <Modal
            open={!!modal}
            title={modal?.engineer ? `Edit ${modal.engineer.name}` : "Add Engineer"}
            subtitle={modal?.engineer ? "A new name or phone also changes on their work." : "The person who takes the work and manages their own workers."}
            onClose={() => setModal(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setModal(null)}>Cancel</button>
                <button type="submit" form="project-engineer-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Engineer"}</button>
            </>}
        >
            <form id="project-engineer-form" className="form-grid" onSubmit={submit}>
                {!modal?.engineer && choices.length > 0 && <div className="field full" role="group" aria-label="How to add the engineer">
                    <div className="choice-buttons">
                        {([["new", "New engineer"], ["known", "Registered before"]] as const).map(([mode, label]) => <button key={mode} type="button" aria-pressed={form.mode === mode} onClick={() => { setFormError(""); setForm({ ...form, mode }); }}>{label}</button>)}
                    </div>
                </div>}
                {!modal?.engineer && form.mode === "known"
                    ? <label className="field full"><span>Engineer *</span>
                        <SearchSelect value={form.engineer_id} choices={choices} onChange={value => setForm({ ...form, engineer_id: value })} placeholder="Select engineer"/>
                    </label>
                    : <>
                        <label className="field"><span>Name *</span>
                            <input required maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="e.g. Ahmed Hassan Ali"/>
                        </label>
                        <label className="field"><span>Phone *</span>
                            <input type="tel" required maxLength={40} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} placeholder="e.g. +252 61 234 5678"/>
                        </label>
                    </>}
                <label className="field full engineer-reports"><input type="checkbox" checked={form.sends_reports} onChange={event => setForm({ ...form, sends_reports: event.target.checked })}/>
                    <span>Sends a daily site report<small>Their workers, attendance and photos of what was done today.</small></span>
                </label>
                {seesAccounts && form.mode === "new" && <label className="field full"><span>Login account</span>
                    <SearchSelect value={form.user_id} placeholder="No account" onChange={value => setForm({ ...form, user_id: value })}
                        choices={[{ value: "", label: "No account" }, ...accounts.map(account => ({ value: String(account.id), label: account.name, hint: account.email }))]}/>
                    <small>With an account the engineer signs in and sends the report. They see only their own reports.</small>
                </label>}
                <label className="field full"><span>Register date</span>
                    <input disabled value={dateTimeText(modal?.engineer?.created_at ?? new Date().toISOString())}/>
                </label>
            </form>
            {formError && <div role="alert" className="alert alert-danger">{formError}</div>}
        </Modal>

        <DeleteDialog
            open={!!removeTarget}
            title="Remove Engineer"
            message={`Remove ${removeTarget?.name ?? "this engineer"} from this project? Work already entered for them stays.`}
            pending={saving}
            onClose={() => setRemoveTarget(null)}
            onDelete={reason => void run(() => axiosInstance.delete(`/construction/project-engineers/${removeTarget?.id}`, { data: { reason } }), "Engineer removed.")}
        />
    </div>;
}
