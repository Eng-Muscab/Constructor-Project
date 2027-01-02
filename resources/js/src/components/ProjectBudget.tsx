import DatePicker, { isoDateTime } from "./DatePicker";
import { dateText } from "../lib/dates";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { usePermission } from "../hooks/usePermission";
import { counted, currencySign, dateTimeText, money as moneyText } from "../lib/constructionFigures";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import AppLoader from "./AppLoader";
import DeleteDialog from "./DeleteDialog";
import Icon from "./Icon";
import Modal from "./Modal";
import { WhoCell } from "./whoColumn";
import "./project-breakdown.css";

/** `percent` is set when it was approved as a percent of the contract; `amount` is what that came to. */
export type BudgetExtra = { id: number; percent: number | null; amount: number; reason: string; approved_by: string | null; approved_at: string };
export type SectionBudget = {
    id: number;
    code: string;
    name: string;
    /** "Structural" for Sub-structure and Super-structure, which share its percentage. */
    part_of: string | null;
    budget_percent: number;
    /** The section's share of the contract. */
    allocated_amount: number;
    /** Extra money approved on top of the share; null for people who may not see it. */
    extra_amount: number | null;
    /** Share + extra money; null when the section has no limit. */
    limit_amount: number | null;
    /** Workers, material invoices and expenses. */
    used_amount: number;
    left_amount: number | null;
    extras: BudgetExtra[];
};
export type ContractAddition = { id: number; floors_added: number; amount: number; addition_date: string; notes: string | null; who: string; who_action: string | null };
/** A photo or PDF of a contract; without an addition it belongs to the first contract. */
export type ContractFile = { id: number; addition_id: number | null; name: string; image_url: string };
export type ProjectContract = {
    currency_code: string;
    contract_amount: number;
    floors: number | null;
    first_contract_amount: number;
    first_floors: number | null;
    contract_additions: ContractAddition[];
    contract_files: ContractFile[];
    sections: SectionBudget[];
};

const FILE_TYPES = "image/jpeg,image/png,image/webp,application/pdf";
const MULTIPART = { headers: { "Content-Type": "multipart/form-data" } };
const isPdf = (file: ContractFile) => file.image_url.toLowerCase().endsWith(".pdf");

const floorsText = (floors: number) => counted(floors, "floor");

/** Sends one change, shows its message, and reloads the breakdown. */
function useChange(onSaved: () => void) {
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const send = async (request: () => Promise<unknown>, success: string, close: () => void) => {
        setSaving(true);
        setError("");
        try {
            await request();
            toast.success(success);
            close();
            onSaved();
        } catch (requestError) {
            setError(apiError(requestError));
        } finally {
            setSaving(false);
        }
    };
    return { saving, error, setError, send };
}

/** The project's Contracts tab. `onChange` tells the page that the contract amount or floors may have changed. */
export function ProjectContracts({ projectId, onChange }: { projectId: string; onChange?: () => void }) {
    const [contract, setContract] = useState<ProjectContract | null>(null);
    const [loadError, setLoadError] = useState("");
    const load = useCallback(async () => {
        try {
            const response = await axiosInstance.get(`/construction/projects/${projectId}/breakdown`);
            setContract(response.data.data);
            setLoadError("");
        } catch (requestError) {
            setLoadError(apiError(requestError));
        }
    }, [projectId]);
    useEffect(() => { void load(); }, [load]);

    if (loadError) return <div role="alert" className="alert alert-danger">{loadError}</div>;
    if (!contract) return <AppLoader size="table"/>;
    return <div className="project-breakdown"><ContractPanel projectId={projectId} contract={contract} onSaved={() => { void load(); onChange?.(); }}/></div>;
}

/** What the customer agreed to pay: the first contract and the contracts added later, each with its photos or PDFs. */
function ContractPanel({ projectId, contract, onSaved }: { projectId: string; contract: ProjectContract; onSaved: () => void }) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit projects");
    const { saving, error, setError, send } = useChange(onSaved);
    const [form, setForm] = useState<{ floors_added: string; amount: string; addition_date: string; notes: string; files: File[] } | null>(null);
    const [deleting, setDeleting] = useState<ContractAddition | null>(null);
    const [deletingFile, setDeletingFile] = useState<ContractFile | null>(null);
    const money = (amount: number) => moneyText(amount, contract.currency_code);
    const additions = contract.contract_additions;

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!form) return;
        const body = new FormData();
        body.append("floors_added", form.floors_added || "0");
        body.append("amount", form.amount);
        body.append("addition_date", form.addition_date);
        body.append("notes", form.notes.trim());
        form.files.forEach(file => body.append("files[]", file));
        void send(() => axiosInstance.post(`/construction/projects/${projectId}/contract-additions`, body, MULTIPART), "Contract added.", () => setForm(null));
    };

    const upload = (files: FileList | null, additionId: number | null) => {
        if (!files?.length) return;
        const body = new FormData();
        if (additionId) body.append("addition_id", String(additionId));
        [...files].forEach(file => body.append("files[]", file));
        void send(() => axiosInstance.post(`/construction/projects/${projectId}/contract-files`, body, MULTIPART), "Contract file added.", () => undefined);
    };

    const filesCell = (additionId: number | null, name: string) => {
        const files = contract.contract_files.filter(file => file.addition_id === additionId);
        return <div className="contract-files">
            {files.map(file => <span key={file.id} className="contract-files__file">
                <a href={file.image_url} target="_blank" rel="noreferrer" title={file.name} aria-label={`Open ${file.name}`}>
                    {isPdf(file) ? <Icon name="file" size={18}/> : <img src={file.image_url} alt="" loading="lazy"/>}
                </a>
                {canEdit && <button type="button" title="Delete file" aria-label={`Delete ${file.name}`} onClick={() => { setError(""); setDeletingFile(file); }}><Icon name="close" size={10}/></button>}
            </span>)}
            {canEdit && <label className="contract-files__add" title="Add photo or PDF">
                <input type="file" multiple accept={FILE_TYPES} disabled={saving} aria-label={`Add photo or PDF of ${name}`} onChange={event => { upload(event.target.files, additionId); event.target.value = ""; }}/>
                <Icon name="upload" size={15}/>
            </label>}
            {!canEdit && !files.length && "—"}
        </div>;
    };

    const newTotal = contract.contract_amount + Number(form?.amount || 0);
    const newFloors = (contract.floors ?? 0) + Number(form?.floors_added || 0);

    return <>
        <div className="project-breakdown__bar">
            <p className="project-contract__total">
                <span>Contract amount <b>{money(contract.contract_amount)}</b></span>
                {!!contract.floors && <span>Floors <b>{contract.floors}</b></span>}
            </p>
            <div className="project-breakdown__tools">
                {canEdit && <button type="button" className="btn btn-primary" onClick={() => { setError(""); setForm({ floors_added: "", amount: "", addition_date: isoDateTime(), notes: "", files: [] }); }}><Icon name="plus" size={15}/> Add contract</button>}
            </div>
        </div>

        {error && !form && !deleting && !deletingFile && <div role="alert" className="alert alert-danger">{error}</div>}

        <div className="construction-record-detail__table-wrap"><table>
            <thead><tr><th>Contract</th><th>Date</th><th>Floors</th><th className="project-breakdown__amount">Amount</th><th>Contract files</th><th>Notes</th><th>Who</th>{canEdit && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
            <tbody>
                <tr>
                    <td><b>First contract</b></td><td>—</td><td>{contract.first_floors ?? "—"}</td>
                    <td className="project-breakdown__amount">{money(contract.first_contract_amount)}</td><td>{filesCell(null, "First contract")}</td><td>—</td><td>—</td>{canEdit && <td className="project-breakdown__actions"/>}
                </tr>
                {additions.map((addition, index) => <tr key={addition.id}>
                    <td><b>{`Added contract ${index + 1}`}</b></td>
                    <td>{dateText(addition.addition_date)}</td>
                    <td>{addition.floors_added ? `+${addition.floors_added}` : "—"}</td>
                    <td className="project-breakdown__amount">{`+${money(addition.amount)}`}</td>
                    <td>{filesCell(addition.id, `Added contract ${index + 1}`)}</td>
                    <td className="project-contract__notes">{addition.notes || "—"}</td>
                    <td><WhoCell who={addition.who} who_action={addition.who_action}/></td>
                    {canEdit && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                        <button type="button" className="danger" title="Delete contract" aria-label={`Delete Added contract ${index + 1}`} onClick={() => { setError(""); setDeleting(addition); }}><Icon name="delete" size={15}/></button>
                    </div></td>}
                </tr>)}
            </tbody>
            <tfoot className="project-breakdown__totals"><tr className="is-total">
                <td colSpan={2}><b>Total</b></td><td><b>{contract.floors ?? "—"}</b></td><td className="project-breakdown__amount"><b>{money(contract.contract_amount)}</b></td><td colSpan={canEdit ? 4 : 3}/>
            </tr></tfoot>
        </table></div>

        <Modal
            open={!!form}
            title="Add contract"
            subtitle="More floors or work the customer asked for after the first contract."
            onClose={() => setForm(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setForm(null)}>Cancel</button>
                <button type="submit" form="project-contract-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
            </>}
        >
            {form && <form id="project-contract-form" className="form-grid" onSubmit={submit}>
                <label className="field"><span>Floors to add</span>
                    <input type="number" min="1" max={100 - (contract.floors ?? 0)} step="1" disabled={!contract.floors} value={form.floors_added} onChange={event => setForm({ ...form, floors_added: event.target.value })} placeholder="e.g. 3"/>
                    {!contract.floors && <small>Edit the project and enter its number of floors first.</small>}
                </label>
                <label className="field"><span>Amount to add ({currencySign(contract.currency_code)}) *</span>
                    <input type="number" required min="0.01" step="0.01" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} placeholder="e.g. 30000"/>
                </label>
                <label className="field"><span>Date & Time *</span>
                    <DatePicker withTime value={form.addition_date} onChange={addition_date => setForm({ ...form, addition_date })} ariaLabel="Date & Time"/>
                </label>
                <label className="field full"><span>Notes</span>
                    <textarea rows={2} maxLength={2000} value={form.notes} onChange={event => setForm({ ...form, notes: event.target.value })}/>
                </label>
                <label className="field full"><span>Photos or PDF of the contract</span>
                    <input type="file" multiple accept={FILE_TYPES} onChange={event => setForm({ ...form, files: [...(event.target.files ?? [])] })}/>
                    <small>Up to 10 files, 10 MB each. Optional.</small>
                </label>
                <div className="field full project-contract__preview" aria-live="polite">
                    <div><span>New contract amount</span><b>{money(newTotal)}</b></div>
                    {!!contract.floors && <div><span>New number of floors</span><b>{newFloors}</b></div>}
                    {contract.sections.filter(section => section.limit_amount !== null).map(section => <div key={section.id}>
                        <span>{`${section.name} ${section.budget_percent}%`}</span><b>{money(newTotal * section.budget_percent / 100)}</b>
                    </div>)}
                </div>
            </form>}
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
        </Modal>

        <DeleteDialog
            open={!!deleting}
            title="Delete Contract"
            message={deleting ? `Are you sure you want to delete ${[deleting.floors_added ? floorsText(deleting.floors_added) : "", money(deleting.amount)].filter(Boolean).join(", ")}?` : ""}
            pending={saving}
            error={error}
            onClose={() => setDeleting(null)}
            onDelete={reason => void send(() => axiosInstance.delete(`/construction/project-contract-additions/${deleting?.id}`, { data: { reason } }), "Contract deleted.", () => setDeleting(null))}
        />
        <DeleteDialog
            open={!!deletingFile}
            title="Delete File"
            message={`Are you sure you want to delete ${deletingFile?.name ?? ""}?`}
            pending={saving}
            error={error}
            onClose={() => setDeletingFile(null)}
            onDelete={reason => void send(() => axiosInstance.delete(`/construction/project-contract-files/${deletingFile?.id}`, { data: { reason } }), "Contract file deleted.", () => setDeletingFile(null))}
        />
    </>;
}

/** What one section may use, what it used, and the extra money approved for it. */
export function SectionLimit({ projectId, section, contractAmount, currencyCode, onSaved }: { projectId: string; section: SectionBudget; contractAmount: number; currencyCode: string; onSaved: () => void }) {
    const { hasPermission } = usePermission();
    const canApprove = hasPermission("manage extra money");
    const { saving, error, setError, send } = useChange(onSaved);
    const [form, setForm] = useState<{ kind: "fixed" | "percent"; value: string; reason: string } | null>(null);
    const [deleting, setDeleting] = useState<BudgetExtra | null>(null);
    const money = (amount: number) => moneyText(amount, currencyCode);
    if (section.limit_amount === null || section.left_amount === null) return null;
    const left = section.left_amount;
    const extraAmount = form?.kind === "percent" ? Math.round(contractAmount * Number(form.value || 0)) / 100 : Number(form?.value || 0);

    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (!form) return;
        void send(() => axiosInstance.post(`/construction/projects/${projectId}/budget-extras`, {
            project_section_id: section.id, [form.kind === "percent" ? "percent" : "amount"]: Number(form.value), reason: form.reason.trim(),
        }), "Extra money approved.", () => setForm(null));
    };

    return <div className="section-limit">
        <div className="section-limit__figures">
            {section.extra_amount === null
                ? <div><span>Limit</span><b>{money(section.limit_amount)}</b></div>
                : <>
                    <div><span>{`${section.budget_percent}% of the contract`}</span><b>{money(section.allocated_amount)}</b></div>
                    <div><span>Extra approved</span><b>{section.extra_amount > 0 ? `+${money(section.extra_amount)}` : money(0)}</b></div>
                </>}
            <div><span>Used</span><b>{money(section.used_amount)}</b></div>
            <div className={left < 0 ? "is-over" : ""}><span>{left < 0 ? "Over the limit" : "Left"}</span><b>{money(Math.abs(left))}</b></div>
            {canApprove && <button type="button" className="btn btn-light" onClick={() => { setError(""); setForm({ kind: "fixed", value: left < 0 ? String(-left) : "", reason: "" }); }}><Icon name="shield" size={15}/> Approve extra money</button>}
        </div>
        {left <= 0 && <p className="section-limit__full" role="status">{`No more costs can be added to ${section.name} until extra money is approved.`}</p>}

        {section.extras.length > 0 && <div className="construction-record-detail__table-wrap"><table>
            <thead><tr><th className="project-breakdown__amount">Extra money</th><th>Reason</th><th>Approved by</th><th>Date</th>{canApprove && <th className="project-breakdown__actions">Actions</th>}</tr></thead>
            <tbody>{section.extras.map(extra => <tr key={extra.id}>
                <td className="project-breakdown__amount"><b>{`+${money(extra.amount)}`}</b>{extra.percent !== null && <small className="section-limit__percent">{`${extra.percent}% of the contract`}</small>}</td>
                <td className="project-contract__notes">{extra.reason}</td>
                <td>{extra.approved_by ?? "—"}</td>
                <td>{dateTimeText(extra.approved_at)}</td>
                {canApprove && <td className="project-breakdown__actions"><div className="row-actions construction-row-actions">
                    <button type="button" className="danger" title="Delete extra money" aria-label={`Delete ${money(extra.amount)}`} onClick={() => { setError(""); setDeleting(extra); }}><Icon name="delete" size={15}/></button>
                </div></td>}
            </tr>)}</tbody>
        </table></div>}

        <Modal
            open={!!form}
            title="Approve extra money"
            subtitle={section.name}
            onClose={() => setForm(null)}
            footer={<>
                <button type="button" className="btn btn-cancel" onClick={() => setForm(null)}>Cancel</button>
                <button type="submit" form="section-extra-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Approve"}</button>
            </>}
        >
            {form && <form id="section-extra-form" className="form-grid" onSubmit={submit}>
                <div className="field full" role="group" aria-label="Type of extra money"><span>Type</span>
                    <div className="choice-buttons">
                        {([["fixed", "Fixed amount"], ["percent", "Percentage"]] as const).map(([kind, label]) => <button key={kind} type="button" aria-pressed={form.kind === kind} onClick={() => form.kind !== kind && setForm({ ...form, kind, value: "" })}>{label}</button>)}
                    </div>
                </div>
                <label className="field full"><span>{form.kind === "percent" ? "Percent of the contract (%) *" : `Extra amount (${currencySign(currencyCode)}) *`}</span>
                    <input key={form.kind} type="number" required min="0.01" max={form.kind === "percent" ? 100 : undefined} step="0.01" value={form.value} onChange={event => setForm({ ...form, value: event.target.value })} placeholder={form.kind === "percent" ? "e.g. 5" : "e.g. 5000"}/>
                </label>
                <div className="field full project-contract__preview" aria-live="polite">
                    {form.kind === "percent" && <div><span>Contract amount</span><b>{money(contractAmount)}</b></div>}
                    <div><span>Extra money</span><b>{`+${money(extraAmount)}`}</b></div>
                    <div><span>New limit</span><b>{money(section.limit_amount + extraAmount)}</b></div>
                </div>
                <label className="field full"><span>Reason *</span>
                    <textarea required rows={3} minLength={5} maxLength={2000} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} placeholder="e.g. Steel became more expensive"/>
                </label>
            </form>}
            {error && <div role="alert" className="alert alert-danger">{error}</div>}
        </Modal>

        <DeleteDialog
            open={!!deleting}
            title="Delete Extra Money"
            message={`Are you sure you want to delete ${money(deleting?.amount ?? 0)}?`}
            pending={saving}
            error={error}
            onClose={() => setDeleting(null)}
            onDelete={reason => void send(() => axiosInstance.delete(`/construction/project-budget-extras/${deleting?.id}`, { data: { reason } }), "Extra money deleted.", () => setDeleting(null))}
        />
    </div>;
}
