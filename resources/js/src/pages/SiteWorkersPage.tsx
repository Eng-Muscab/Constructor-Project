import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import AppLoader from "../components/AppLoader";
import DatePicker, { isoDate } from "../components/DatePicker";
import DeleteDialog from "../components/DeleteDialog";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
import PageHead from "../components/PageHead";
import SearchSelect from "../components/SearchSelect";
import TableEntries from "../components/TableEntries";
import TableFilters, { ACTIVE_OPTIONS, type FilterValues } from "../components/TableFilters";
import TablePages from "../components/TablePages";
import { WhoCell, type WhoFields } from "../components/whoColumn";
import { usePermission } from "../hooks/usePermission";
import { money } from "../lib/constructionFigures";
import { matchesSearch } from "../lib/search";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { apiError } from "../utils/apiError";
import axiosInstance from "../utils/axios";
import "./attendance.css";

type Worker = WhoFields & {
    id: number; engineer_id: number; engineer: string; name: string; phone: string | null; work_category_id: number | null; department: string | null; is_active: boolean | number; days_worked: number;
    /** Only for the office. */
    day_pay?: string | null; balance?: number;
};
type Named = { id: number; name: string; phone?: string };
type Data = { workers: Worker[]; engineers: Named[]; departments: Named[]; wages_visible: boolean };
type Form = { engineer_id: string; name: string; phone: string; work_category_id: string; day_pay: string; pay_from: string; is_active: boolean };

const usd = (value: unknown) => money(Number(value ?? 0), "USD");
const statusText = (row: Worker) => row.is_active ? "Active" : "Inactive";
const choices = (rows: Named[]) => rows.map(row => ({ value: String(row.id), label: row.name, hint: row.phone }));

/** People → Site Workers: everyone who works on a building, registered by their engineer. The office sets what one day is paid. */
export default function SiteWorkersPage() {
    const { hasPermission } = usePermission();
    const canAdd = hasPermission("create site workers") || hasPermission("create site reports");
    const canEdit = hasPermission("edit site workers") || hasPermission("create site reports");
    const canDelete = hasPermission("delete site workers");
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [filters, setFilters] = useState<FilterValues>({});
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [editing, setEditing] = useState<{ worker: Worker | null } | null>(null);
    const [form, setForm] = useState<Form>({ engineer_id: "", name: "", phone: "", work_category_id: "", day_pay: "", pay_from: "", is_active: true });
    const [formError, setFormError] = useState("");
    const [saving, setSaving] = useState(false);
    const [deleteTarget, setDeleteTarget] = useState<Worker | null>(null);

    const load = useCallback(async () => {
        try {
            setData((await axiosInstance.get("/construction/site-workers")).data.data);
            setError("");
        } catch (reason) {
            setError(apiError(reason));
        }
    }, []);
    useEffect(() => { void load(); }, [load]);
    useEffect(() => { setPage(1); }, [search, filters, perPage]);

    const workers = data?.workers ?? [];
    const seesPay = !!data?.wages_visible;
    const used = useMemo(() => new Set(workers.map(row => row.department)), [data]);
    const found = workers.filter(row => matchesSearch(search, [row.name, row.phone, row.department, row.engineer, statusText(row), row.who, ...(seesPay ? [row.day_pay, row.balance] : [])])
        && (!filters.engineer || String(row.engineer_id) === filters.engineer) && (!filters.department || row.department === filters.department)
        && (!filters.active || (filters.active === "1") === !!row.is_active));
    const lastPage = Math.max(1, Math.ceil(found.length / perPage));
    const current = Math.min(page, lastPage);
    const visible = found.slice((current - 1) * perPage, current * perPage);

    const open = (worker: Worker | null) => {
        const engineers = data?.engineers ?? [];
        setForm({
            engineer_id: String(worker?.engineer_id ?? (engineers.length === 1 ? engineers[0].id : "")), name: worker?.name ?? "", phone: worker?.phone ?? "", work_category_id: String(worker?.work_category_id ?? ""),
            day_pay: worker?.day_pay ? String(Number(worker.day_pay)) : "", pay_from: isoDate(new Date()), is_active: worker ? !!worker.is_active : true,
        });
        setFormError("");
        setEditing({ worker });
    };
    const old = editing?.worker;
    const payChanged = !!old?.day_pay && Number(form.day_pay) !== Number(old.day_pay);
    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (saving) return;
        if (!form.engineer_id) return setFormError("Select an engineer.");
        if (!form.work_category_id) return setFormError("Select a department.");
        setSaving(true);
        setFormError("");
        const details = {
            name: form.name.trim(), phone: form.phone.trim(), work_category_id: Number(form.work_category_id),
            ...(seesPay && form.day_pay ? { day_pay: Number(form.day_pay) } : {}),
            ...(payChanged ? { pay_from: form.pay_from } : {}),
        };
        try {
            if (old) await axiosInstance.patch(`/construction/site-workers/${old.id}`, { ...details, is_active: form.is_active });
            else await axiosInstance.post("/construction/site-workers", { ...details, engineer_id: Number(form.engineer_id) });
            toast.success(old ? "Worker updated." : "Worker added.");
            setEditing(null);
            await load();
        } catch (reason) {
            setFormError(apiError(reason));
        } finally {
            setSaving(false);
        }
    };
    const remove = async (reason: string) => {
        setSaving(true);
        setFormError("");
        try {
            await axiosInstance.delete(`/construction/site-workers/${deleteTarget?.id}`, { data: { reason } });
            toast.success("Worker deleted.");
            setDeleteTarget(null);
            await load();
        } catch (requestError) {
            setFormError(apiError(requestError));
        } finally {
            setSaving(false);
        }
    };
    const exportTable = (format: ExportFormat) => exportSheet(format, "Site Workers", {
        headers: ["Name", "Phone", "Department", "Engineer", "Days worked", ...(seesPay ? ["Daily pay", "Balance"] : []), "Status", "Who"],
        rows: found.map(row => [row.name, row.phone ?? "", row.department ?? "", row.engineer, row.days_worked, ...(seesPay ? [row.day_pay ? usd(row.day_pay) : "", usd(row.balance)] : []), statusText(row), row.who]),
    });
    const columns = 7 + (seesPay ? 2 : 0) + (canEdit || canDelete ? 1 : 0);

    return <section className="construction-page construction-page--flat attendance-page">
        <PageHead title="Site Workers" description="The people who work on the buildings, registered by their engineer" onExport={format => void exportTable(format)} onRefresh={() => void load()}>
            {canAdd && <button type="button" className="btn btn-primary" disabled={!data} onClick={() => open(null)}><Icon name="plus" size={16}/> Add Site Worker</button>}
        </PageHead>
        <div className="panel construction-table-panel template-datatable data-table">
            <div className="panel-toolbar dt-toolbar">
                <div className="table-search"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search" aria-label="Search site workers"/></div>
                <div className="table-tools"><TableFilters values={filters} onChange={setFilters} selects={[
                    { key: "engineer", all: "All engineers", options: choices(data?.engineers ?? []) },
                    { key: "department", all: "All departments", options: (data?.departments ?? []).filter(row => used.has(row.name)).map(row => ({ value: row.name, label: row.name })) },
                    { key: "active", all: "All statuses", options: ACTIVE_OPTIONS },
                ]}/></div>
            </div>
            <div className="table-wrap table-responsive"><table className="table attendance-table">
                <thead><tr><th>Name</th><th>Phone</th><th>Department</th><th>Engineer</th><th>Days worked</th>{seesPay && <><th>Daily pay</th><th>Balance</th></>}<th>Status</th><th>Who</th>{(canEdit || canDelete) && <th>Actions</th>}</tr></thead>
                <tbody>
                    {!error && visible.map(row => <tr key={row.id}>
                        <td><b>{row.name}</b></td>
                        <td>{row.phone || "—"}</td>
                        <td>{row.department || "—"}</td>
                        <td>{row.engineer}</td>
                        <td>{row.days_worked}</td>
                        {seesPay && <><td>{row.day_pay ? usd(row.day_pay) : <span className="is-due">Not set</span>}</td><td><b>{usd(row.balance)}</b></td></>}
                        <td><span className={`status-pill ${row.is_active ? "" : "inactive"}`}><i/> {statusText(row)}</span></td>
                        <td><WhoCell who={row.who} who_action={row.who_action}/></td>
                        {(canEdit || canDelete) && <td><div className="row-actions construction-row-actions">
                            {canEdit && <button type="button" title="Edit worker" aria-label={`Edit ${row.name}`} onClick={() => open(row)}><Icon name="edit" size={15}/></button>}
                            {canDelete && <button type="button" className="danger" title="Delete worker" aria-label={`Delete ${row.name}`} onClick={() => { setFormError(""); setDeleteTarget(row); }}><Icon name="delete" size={15}/></button>}
                        </div></td>}
                    </tr>)}
                    {(error || !data || !visible.length) && <tr><td colSpan={columns} className="attendance-empty">{error || (!data ? <AppLoader size="table"/> : workers.length ? "No site workers match the search or filters." : "No site workers yet. The engineer adds them in the site report, or add one here.")}</td></tr>}
                </tbody>
            </table></div>
            <div className="datatable-footer">
                <TableEntries page={current} perPage={perPage} total={found.length} onPerPage={setPerPage}/>
                <TablePages page={current} pages={lastPage} onPage={setPage}/>
            </div>
        </div>

        <Modal open={!!editing} title={old ? `Edit ${old.name}` : "Add Site Worker"} subtitle="Someone who works on a building for a contract engineer." onClose={() => { if (!saving) setEditing(null); }} footer={<>
            <button type="button" className="btn btn-cancel" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="site-worker-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save Worker"}</button>
        </>}>
            <form id="site-worker-form" className="clean-form form-grid" onSubmit={save}>
                <label className="field"><span>Engineer<i>*</i></span><SearchSelect value={form.engineer_id} disabled={!!old} placeholder="Select engineer" choices={choices(data?.engineers ?? [])} onChange={value => setForm({ ...form, engineer_id: value })}/></label>
                <label className="field"><span>Department<i>*</i></span><SearchSelect value={form.work_category_id} placeholder="Select department" choices={choices(data?.departments ?? [])} onChange={value => setForm({ ...form, work_category_id: value })}/></label>
                <label className="field"><span>Name<i>*</i></span><input required maxLength={180} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} placeholder="e.g. Ahmed Hassan Ali"/></label>
                <label className="field"><span>Phone<i>*</i></span><input type="tel" required maxLength={40} value={form.phone} onChange={event => setForm({ ...form, phone: event.target.value })} placeholder="e.g. +252 61 234 5678"/></label>
                {seesPay && <label className="field"><span>Daily pay ($)</span><input type="number" min="0.01" step="0.01" required={!!old?.day_pay} value={form.day_pay} onChange={event => setForm({ ...form, day_pay: event.target.value })} placeholder="e.g. 15"/></label>}
                {payChanged && <label className="field"><span>New pay counts from</span><DatePicker value={form.pay_from} max={isoDate(new Date())} onChange={value => setForm({ ...form, pay_from: value || isoDate(new Date()) })} ariaLabel="New pay counts from"/></label>}
                {old && <label className="field"><span>Status</span><select value={form.is_active ? "1" : "0"} onChange={event => setForm({ ...form, is_active: event.target.value === "1" })}>{ACTIVE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
                {formError && <div role="alert" className="alert alert-danger field full">{formError}</div>}
            </form>
        </Modal>
        <DeleteDialog open={!!deleteTarget} title="Delete Site Worker" message={`Are you sure you want to delete ${deleteTarget?.name ?? "this worker"}?`} pending={saving} error={formError} onClose={() => setDeleteTarget(null)} onDelete={reason => void remove(reason)}/>
    </section>;
}
