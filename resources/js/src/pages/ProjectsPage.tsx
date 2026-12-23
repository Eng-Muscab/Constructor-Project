import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import ConstructionTable from "../components/ConstructionTable";
import { Column } from "../components/DataTable";
import DatePicker from "../components/DatePicker";
import DeleteDialog from "../components/DeleteDialog";
import Modal from "../components/Modal";
import { ImageUploadField, ImageUploadValue, MODULE_VISUALS, RecordThumbnail } from "../components/ModuleVisual";
import SearchSelect from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { money } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";
import { currencyChoices } from "../utils/currencies";

type Project = {
    id: string;
    reference: string;
    name: string;
    description?: string | null;
    client_name?: string | null;
    customer_id?: number | null;
    district?: string | null;
    location?: string | null;
    planned_start_date?: string | null;
    planned_end_date?: string | null;
    contract_amount?: number | string | null;
    currency_code?: string | null;
    manager_user_id?: number | null;
    cover_image_url?: string | null;
    image_url?: string | null;
    thumbnail_url?: string | null;
    status: string;
};

type UserOption = { id: number; name: string };
type District = { name: string; flag: string };
type CustomerOption = { id: number; name: string; customer_code: string; phone?: string | null };

const STATUS_OPTIONS = ["planning", "active", "on_hold", "completed", "cancelled"] as const;

const extractList = (payload: any): any[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};

const getErrorMessage = (err: unknown): string => {
    if (err && typeof err === "object" && "message" in err && typeof (err as any).message === "string") {
        return (err as any).message;
    }
    return "Request could not be completed.";
};

const emptyForm = () => ({
    name: "",
    customer_id: "",
    district: "",
    location: "",
    planned_start_date: "",
    planned_end_date: "",
    contract_amount: "",
    currency_code: "USD",
    manager_user_id: "",
    description: "",
});

const ProjectsPage: React.FC = () => {
    const navigate = useNavigate();
    const [projects, setProjects] = useState<Project[]>([]);
    const [users, setUsers] = useState<UserOption[]>([]);
    const [customers, setCustomers] = useState<CustomerOption[]>([]);
    const [districts, setDistricts] = useState<District[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Project | null>(null);
    const editingId = editing?.id ?? null;
    const [form, setForm] = useState(emptyForm);
    const [imageUpload, setImageUpload] = useState<ImageUploadValue>({ preview: "", file: null, removed: false });

    const [statusModalProject, setStatusModalProject] = useState<Project | null>(null);
    const [nextStatus, setNextStatus] = useState("active");
    const [statusReason, setStatusReason] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

    const loadData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [projRes, usersRes, customersRes, districtsRes] = await Promise.allSettled([
                axiosInstance.get("/construction/projects", { params: { per_page: 100 } }),
                axiosInstance.get("/users", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/customers", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/districts"),
            ]);
            if (projRes.status === "fulfilled") {
                setProjects(extractList(projRes.value).map((p) => ({ ...p, id: String(p.id) })));
            } else {
                setError(getErrorMessage(projRes.reason));
            }
            if (usersRes.status === "fulfilled") {
                setUsers(extractList(usersRes.value));
            }
            if (customersRes.status === "fulfilled") {
                setCustomers(extractList(customersRes.value));
            }
            if (districtsRes.status === "fulfilled") {
                setDistricts(extractList(districtsRes.value));
            }
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    const userMap = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
    const managerChoices = useMemo(
        () => [{ value: "", label: "Unassigned" }, ...users.map((u) => ({ value: String(u.id), label: u.name }))],
        [users]
    );
    const customerChoices = useMemo(() => {
        const choices = customers.map((c) => ({ value: String(c.id), label: c.name, hint: `${c.customer_code} ${c.phone ?? ""}` }));
        // Keep showing the saved customer even if it was archived or is not in the loaded list.
        if (editing?.customer_id && !customers.some((c) => c.id === editing.customer_id)) {
            choices.unshift({ value: String(editing.customer_id), label: editing.client_name || `Customer #${editing.customer_id}`, hint: "" });
        }
        return [{ value: "", label: "No customer", hint: "" }, ...choices];
    }, [customers, editing]);
    const districtChoices = useMemo(() => districts.map((d) => ({ value: d.name, label: d.name, image: d.flag })), [districts]);
    const statusChoices = useMemo(
        () => STATUS_OPTIONS.map((s) => ({ value: s, label: s.replace("_", " ").toUpperCase() })),
        []
    );

    const { rows: filteredProjects, filters } = useRowFilters(projects, useMemo(() => ({
        selects: [
            { key: "status", all: "All statuses", value: (p: Project) => p.status, options: STATUS_OPTIONS.map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1).replace("_", " ") })) },
            { key: "district", all: "All districts", value: (p: Project) => p.district },
            { key: "customer", all: "All customers", value: (p: Project) => p.client_name },
            { key: "manager", all: "All managers", value: (p: Project) => p.manager_user_id, label: (p: Project) => userMap.get(p.manager_user_id as number) || `User #${p.manager_user_id}` },
        ],
        dateLabel: "Planned start",
        date: (p: Project) => p.planned_start_date,
    }), [userMap]));

    const columns: Column<Project>[] = useMemo(
        () => [
            {
                key: "reference",
                header: "Reference",
                sortable: true,
                render: (row) => <strong>{row.reference}</strong>,
            },
            {
                key: "name",
                header: "Project Name",
                sortable: true,
                render: (row) => (
                    <div className="userimgname">
                        <RecordThumbnail
                            src={row.cover_image_url || row.image_url || row.thumbnail_url}
                            fallbackSrc={MODULE_VISUALS.projects.src}
                            alt=""
                            variant="project"
                        />
                        <b>{row.name}</b>
                    </div>
                ),
            },
            {
                key: "district",
                header: "District",
                sortable: true,
                value: (row) => row.district || "—",
                render: (row) => {
                    if (!row.district) return "—";
                    const flag = districts.find((d) => d.name === row.district)?.flag;
                    return <span className="district-cell">{flag && <img src={flag} alt="" />}{row.district}</span>;
                },
            },
            {
                key: "client_name",
                header: "Customer",
                sortable: true,
                value: (row) => row.client_name || "—",
            },
            {
                key: "manager_user_id",
                header: "Manager",
                sortable: true,
                value: (row) => (row.manager_user_id ? userMap.get(row.manager_user_id) || `User #${row.manager_user_id}` : "—"),
            },
            {
                key: "planned_start_date",
                header: "Planned Start",
                sortable: true,
                value: (row) => (row.planned_start_date ? String(row.planned_start_date).slice(0, 10) : "—"),
            },
            {
                key: "planned_end_date",
                header: "Planned End",
                sortable: true,
                value: (row) => (row.planned_end_date ? String(row.planned_end_date).slice(0, 10) : "—"),
            },
            {
                key: "contract_amount",
                header: "Contract",
                sortable: true,
                align: "right",
                value: (row) => Number(row.contract_amount || 0),
                render: (row) =>
                    row.contract_amount != null
                        ? money(Number(row.contract_amount), row.currency_code || "USD")
                        : "—",
            },
            {
                key: "status",
                header: "Status",
                sortable: true,
                render: (row) => <StatusBadge value={row.status.replace("_", " ")} />,
            },
            whoColumn<Project>(),
        ],
        [userMap, districts]
    );

    const openCreate = () => {
        setEditing(null);
        setForm(emptyForm());
        setImageUpload({ preview: "", file: null, removed: false });
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const openEdit = (p: Project) => {
        setEditing(p);
        setForm({
            name: p.name || "",
            customer_id: p.customer_id != null ? String(p.customer_id) : "",
            district: p.district || "",
            location: p.location || "",
            planned_start_date: p.planned_start_date ? String(p.planned_start_date).slice(0, 10) : "",
            planned_end_date: p.planned_end_date ? String(p.planned_end_date).slice(0, 10) : "",
            contract_amount: p.contract_amount != null ? String(p.contract_amount) : "",
            currency_code: p.currency_code || "USD",
            manager_user_id: p.manager_user_id != null ? String(p.manager_user_id) : "",
            description: p.description || "",
        });
        setImageUpload({
            preview: p.cover_image_url || p.image_url || p.thumbnail_url || "",
            file: null,
            removed: false,
        });
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const handleSave = async () => {
        const nextErrs: Record<string, string> = {};
        if (!form.name.trim()) nextErrs.name = "Project name is required.";
        if (Object.keys(nextErrs).length) {
            setFieldErrors(nextErrs);
            return;
        }
        setSaving(true);
        setError("");
        setFieldErrors({});
        const payload = {
            name: form.name.trim(),
            // Only sent when changed, so a project whose customer was archived can still be edited.
            ...(form.customer_id !== String(editing?.customer_id ?? "") ? { customer_id: form.customer_id === "" ? null : Number(form.customer_id) } : {}),
            district: form.district || null,
            location: form.location.trim() || null,
            planned_start_date: form.planned_start_date || null,
            planned_end_date: form.planned_end_date || null,
            contract_amount: form.contract_amount === "" ? null : Number(form.contract_amount),
            currency_code: (form.currency_code || "USD").toUpperCase(),
            manager_user_id: form.manager_user_id === "" ? null : Number(form.manager_user_id),
            description: form.description.trim() || null,
        };
        try {
            let savedId = editingId;
            if (editingId === null) {
                const res = await axiosInstance.post("/construction/projects", payload);
                savedId = String(res?.data?.data?.id ?? "");
            } else {
                await axiosInstance.patch(`/construction/projects/${editingId}`, payload);
            }
            if (savedId && imageUpload.file) {
                const imgForm = new FormData();
                imgForm.append("image", imageUpload.file);
                await axiosInstance.post(`/construction/projects/${savedId}/image`, imgForm, {
                    headers: { "Content-Type": "multipart/form-data" },
                });
            } else if (savedId && imageUpload.removed) {
                await axiosInstance.delete(`/construction/projects/${savedId}/image`);
            }
            toast.success(editingId === null ? "Project saved successfully." : "Project updated successfully.");
            setFormOpen(false);
            await loadData();
        } catch (err) {
            const msg = getErrorMessage(err);
            setError(msg);
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const handleArchive = async (reason: string) => {
        if (!deleteTarget) return;
        setSaving(true);
        setError("");
        try {
            await axiosInstance.delete(`/construction/projects/${deleteTarget.id}`, { data: { reason } });
            toast.success("Project archived successfully.");
            setDeleteTarget(null);
            await loadData();
        } catch (err) {
            const msg = getErrorMessage(err);
            setError(msg);
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const handleStatusSave = async () => {
        if (!statusModalProject) return;
        setSaving(true);
        setError("");
        try {
            await axiosInstance.post(`/construction/projects/${statusModalProject.id}/status`, {
                status: nextStatus,
                reason: statusReason.trim() || null,
            });
            toast.success("Project status updated successfully.");
            setStatusModalProject(null);
            await loadData();
        } catch (err) {
            const msg = getErrorMessage(err);
            setError(msg);
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <ConstructionTable
                title="Projects"
                description="Manage multi-site construction projects, managers, contracts, and status history."
                rows={filteredProjects}
                columns={columns}
                rowActionsDisplay="inline"
                loading={loading}
                error={!formOpen && !statusModalProject ? error : ""}
                onAddNew={openCreate}
                onRefresh={() => void loadData()}
                filters={filters}
                rowActions={(row) => [
                    { label: "View", icon: "eye", onClick: () => navigate(`/construction/projects/${row.id}`) },
                    { label: "Edit", icon: "edit", onClick: () => openEdit(row) },
                    { label: "Archive", icon: "delete", danger: true, onClick: () => setDeleteTarget(row) },
                    {
                        label: "Change Status",
                        icon: "refresh",
                        onClick: () => {
                            setStatusModalProject(row);
                            setNextStatus(row.status || "active");
                            setStatusReason("");
                            setError("");
                        },
                    },
                ]}
            />

            <Modal
                open={formOpen}
                size="wide"
                title={editing ? `Edit Project — ${editing.reference}` : "Add Project"}
                subtitle={editing ? "Update project details, assigned manager, and planned schedule." : "The project reference is created automatically when you save."}
                onClose={() => setFormOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setFormOpen(false)}>Cancel</button>
                        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                            {saving ? "Saving…" : "Save Project"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field">
                        <span>Project Name *</span>
                        <input
                            value={form.name}
                            onChange={(e) => {
                                setForm({ ...form, name: e.target.value });
                                if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: "" }));
                            }}
                            placeholder="Enter project name"
                        />
                        {fieldErrors.name && <small className="field-error">{fieldErrors.name}</small>}
                    </label>
                    <label className="field">
                        <span>Customer</span>
                        <SearchSelect value={form.customer_id} choices={customerChoices} onChange={(val) => setForm({ ...form, customer_id: val })} placeholder="Select customer" />
                    </label>
                    <label className="field">
                        <span>District</span>
                        <SearchSelect value={form.district} choices={districtChoices} onChange={(val) => setForm({ ...form, district: val })} placeholder="Select district" />
                    </label>
                    <label className="field">
                        <span>Site Location</span>
                        <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Enter site location" />
                    </label>
                    <label className="field">
                        <span>Contract Amount</span>
                        <input type="number" step="any" min="0" value={form.contract_amount} onChange={(e) => setForm({ ...form, contract_amount: e.target.value })} placeholder="e.g. 0.00" />
                    </label>
                    <label className="field">
                        <span>Currency</span>
                        <SearchSelect value={form.currency_code} choices={currencyChoices(editing?.currency_code)} onChange={(val) => setForm({ ...form, currency_code: val || "USD" })} placeholder="Select currency" />
                    </label>
                    <label className="field">
                        <span>Planned Start Date</span>
                        <DatePicker value={form.planned_start_date} onChange={(val) => setForm({ ...form, planned_start_date: val })} placeholder="Select start date" ariaLabel="Planned Start Date" />
                    </label>
                    <label className="field">
                        <span>Planned End Date</span>
                        <DatePicker value={form.planned_end_date} min={form.planned_start_date || undefined} onChange={(val) => setForm({ ...form, planned_end_date: val })} placeholder="Select end date" ariaLabel="Planned End Date" />
                    </label>
                    <label className="field full">
                        <span>Description</span>
                        <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Enter project scope and notes" />
                    </label>
                    <label className="field">
                        <span>Project Manager</span>
                        <SearchSelect
                            value={form.manager_user_id}
                            choices={managerChoices}
                            onChange={(val) => setForm({ ...form, manager_user_id: val })}
                            placeholder="Select project manager"
                        />
                    </label>
                    <ImageUploadField
                        label="Project Cover Image"
                        half
                        value={imageUpload}
                        fallbackSrc={MODULE_VISUALS.projects.src}
                        onChange={setImageUpload}
                    />
                </div>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>

            <Modal
                open={!!statusModalProject}
                title={`Update Status — ${statusModalProject?.reference || ""}`}
                subtitle="Status changes are recorded in the project status history and audit log."
                onClose={() => setStatusModalProject(null)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setStatusModalProject(null)}>Cancel</button>
                        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleStatusSave()}>
                            {saving ? "Updating…" : "Update Status"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field full">
                        <span>Project Status *</span>
                        <SearchSelect value={nextStatus} choices={statusChoices} onChange={(val) => setNextStatus(val)} placeholder="Select status" />
                    </label>
                    <label className="field full">
                        <span>Reason / Audit Note</span>
                        <textarea rows={2} value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Optional note for status history" />
                    </label>
                </div>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>
            <DeleteDialog
                open={!!deleteTarget}
                title="Archive Project"
                message={`Are you sure you want to archive ${deleteTarget?.reference || ""} (${deleteTarget?.name || ""})? It will be retained in the audit history.`}
                pending={saving}
                onClose={() => setDeleteTarget(null)}
                onDelete={(reason) => void handleArchive(reason)}
            />
        </>
    );
};

export default ProjectsPage;
