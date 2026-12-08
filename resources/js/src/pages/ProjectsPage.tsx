import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import DataTable, { Column, sheetFromColumns } from "../components/DataTable";
import DatePicker from "../components/DatePicker";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
import PageHead from "../components/PageHead";
import SearchSelect from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { exportSheet, ExportFormat } from "../lib/spreadsheet";
import axiosInstance from "../utils/axios";
import "./entity/EntityFormModal.css";

type Project = {
    id: string;
    reference: string;
    name: string;
    description?: string | null;
    client_name?: string | null;
    location?: string | null;
    planned_start_date?: string | null;
    planned_end_date?: string | null;
    contract_amount?: number | string | null;
    currency_code?: string | null;
    manager_user_id?: number | null;
    status: string;
};

type UserOption = {
    id: number;
    name: string;
};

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
    reference: "",
    name: "",
    client_name: "",
    location: "",
    planned_start_date: "",
    planned_end_date: "",
    contract_amount: "",
    currency_code: "USD",
    manager_user_id: "",
    description: "",
});

const ProjectsPage: React.FC = () => {
    const [projects, setProjects] = useState<Project[]>([]);
    const [users, setUsers] = useState<UserOption[]>([]);
    const [statusFilter, setStatusFilter] = useState("all");
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const viewRef = useRef<Project[]>([]);

    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState(emptyForm);

    const [statusModalProject, setStatusModalProject] = useState<Project | null>(null);
    const [nextStatus, setNextStatus] = useState("active");
    const [statusReason, setStatusReason] = useState("");

    const loadData = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [projRes, usersRes] = await Promise.allSettled([
                axiosInstance.get("/construction/projects", { params: { per_page: 100 } }),
                axiosInstance.get("/users", { params: { per_page: 100 } }),
            ]);
            if (projRes.status === "fulfilled") {
                setProjects(extractList(projRes.value).map((p) => ({ ...p, id: String(p.id) })));
            } else {
                setError(getErrorMessage(projRes.reason));
            }
            if (usersRes.status === "fulfilled") {
                setUsers(extractList(usersRes.value));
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
    const statusChoices = useMemo(
        () => STATUS_OPTIONS.map((s) => ({ value: s, label: s.replace("_", " ").toUpperCase() })),
        []
    );

    const filteredProjects = useMemo(() => {
        if (statusFilter === "all") return projects;
        return projects.filter((p) => p.status === statusFilter);
    }, [projects, statusFilter]);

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
                    <div>
                        <div className="fw-bold">{row.name}</div>
                        {row.location && <small style={{ color: "var(--text-muted)" }}>{row.location}</small>}
                    </div>
                ),
            },
            {
                key: "client_name",
                header: "Client",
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
                header: "Start Date",
                sortable: true,
                value: (row) => (row.planned_start_date ? String(row.planned_start_date).slice(0, 10) : "—"),
            },
            {
                key: "contract_amount",
                header: "Contract",
                sortable: true,
                align: "right",
                value: (row) => Number(row.contract_amount || 0),
                render: (row) =>
                    row.contract_amount != null
                        ? `${row.currency_code || "USD"} ${Number(row.contract_amount).toLocaleString()}`
                        : "—",
            },
            {
                key: "status",
                header: "Status",
                sortable: true,
                render: (row) => <StatusBadge value={row.status.replace("_", " ")} />,
            },
        ],
        [userMap]
    );

    const openCreate = () => {
        setEditingId(null);
        const suggestedRef = `PRJ-${String(projects.length + 1).padStart(3, "0")}`;
        setForm({ ...emptyForm(), reference: suggestedRef });
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const openEdit = (p: Project) => {
        setEditingId(p.id);
        setForm({
            reference: p.reference || "",
            name: p.name || "",
            client_name: p.client_name || "",
            location: p.location || "",
            planned_start_date: p.planned_start_date ? String(p.planned_start_date).slice(0, 10) : "",
            planned_end_date: p.planned_end_date ? String(p.planned_end_date).slice(0, 10) : "",
            contract_amount: p.contract_amount != null ? String(p.contract_amount) : "",
            currency_code: p.currency_code || "USD",
            manager_user_id: p.manager_user_id != null ? String(p.manager_user_id) : "",
            description: p.description || "",
        });
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const handleSave = async () => {
        const nextErrs: Record<string, string> = {};
        if (!form.reference.trim()) nextErrs.reference = "Project reference is required.";
        if (!form.name.trim()) nextErrs.name = "Project name is required.";
        if (Object.keys(nextErrs).length) {
            setFieldErrors(nextErrs);
            return;
        }
        setSaving(true);
        setError("");
        setFieldErrors({});
        const payload = {
            reference: form.reference.trim(),
            name: form.name.trim(),
            client_name: form.client_name.trim() || null,
            location: form.location.trim() || null,
            planned_start_date: form.planned_start_date || null,
            planned_end_date: form.planned_end_date || null,
            contract_amount: form.contract_amount === "" ? null : Number(form.contract_amount),
            currency_code: (form.currency_code || "USD").toUpperCase(),
            manager_user_id: form.manager_user_id === "" ? null : Number(form.manager_user_id),
            description: form.description.trim() || null,
        };
        try {
            if (editingId === null) {
                await axiosInstance.post("/construction/projects", payload);
                toast.success("Project saved successfully.");
            } else {
                await axiosInstance.patch(`/construction/projects/${editingId}`, payload);
                toast.success("Project updated successfully.");
            }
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

    const handleArchive = async (id: string) => {
        if (!window.confirm("Archive this project? It will be retained for audit history.")) return;
        setError("");
        try {
            await axiosInstance.delete(`/construction/projects/${id}`);
            toast.success("Project archived successfully.");
            await loadData();
        } catch (err) {
            const msg = getErrorMessage(err);
            setError(msg);
            toast.error(msg);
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

    const handleExport = (format: ExportFormat) => {
        const list = viewRef.current.length ? viewRef.current : filteredProjects;
        exportSheet(format, "projects-register", "Projects Register", sheetFromColumns(columns, list));
    };

    return (
        <section className="construction-page construction-page--table-only">
            <PageHead
                title="Projects"
                description="Manage multi-site construction projects, managers, contracts, and status history."
                onExport={handleExport}
                onRefresh={() => void loadData()}
            >
                <button type="button" className="btn btn-primary" onClick={openCreate}>
                    <Icon name="plus" size={16} /> Add New
                </button>
            </PageHead>

            {error && !formOpen && !statusModalProject && (
                <div role="alert" className="alert alert-danger" style={{ marginBottom: "1rem" }}>
                    {error}
                </div>
            )}

            <DataTable
                title="Projects Register"
                rows={filteredProjects}
                columns={columns}
                viewRef={viewRef}
                searchPlaceholder="Search"
                emptyText={loading ? "Loading projects…" : "No projects found."}
                filters={
                    <select
                        aria-label="Filter by status"
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                    >
                        <option value="all">All Statuses</option>
                        {STATUS_OPTIONS.map((s) => (
                            <option key={s} value={s}>
                                {s.replace("_", " ").toUpperCase()}
                            </option>
                        ))}
                    </select>
                }
                actions={(row) => (
                    <div className="row-actions">
                        <button type="button" title="Edit" aria-label="Edit project" onClick={() => openEdit(row)}>
                            <Icon name="edit" size={15} />
                        </button>
                        <button
                            type="button"
                            title="Change Status"
                            aria-label="Change project status"
                            onClick={() => {
                                setStatusModalProject(row);
                                setNextStatus(row.status || "active");
                                setStatusReason("");
                                setError("");
                            }}
                        >
                            <Icon name="refresh" size={15} />
                        </button>
                        <button
                            type="button"
                            title="Archive"
                            aria-label="Archive project"
                            onClick={() => void handleArchive(row.id)}
                        >
                            <Icon name="delete" size={15} />
                        </button>
                    </div>
                )}
            />

            <Modal
                open={formOpen}
                size="wide"
                title={editingId === null ? "Add Project" : "Edit Project"}
                subtitle="Enter project details, assigned manager, and planned schedule."
                onClose={() => setFormOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setFormOpen(false)}>
                            Cancel
                        </button>
                        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                            {saving ? "Saving…" : "Save Project"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field">
                        <span>Project Reference *</span>
                        <input
                            value={form.reference}
                            onChange={(e) => {
                                setForm({ ...form, reference: e.target.value });
                                if (fieldErrors.reference) setFieldErrors((p) => ({ ...p, reference: "" }));
                            }}
                            placeholder="e.g. PRJ-001"
                        />
                        {fieldErrors.reference && <small className="field-error">{fieldErrors.reference}</small>}
                    </label>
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
                        <span>Client Name</span>
                        <input
                            value={form.client_name}
                            onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                            placeholder="Enter client name"
                        />
                    </label>
                    <label className="field">
                        <span>Site Location</span>
                        <input
                            value={form.location}
                            onChange={(e) => setForm({ ...form, location: e.target.value })}
                            placeholder="Enter site location"
                        />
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
                    <label className="field">
                        <span>Contract Amount</span>
                        <input
                            type="number"
                            step="any"
                            min="0"
                            value={form.contract_amount}
                            onChange={(e) => setForm({ ...form, contract_amount: e.target.value })}
                            placeholder="e.g. 0.00"
                        />
                    </label>
                    <label className="field">
                        <span>Planned Start Date</span>
                        <DatePicker
                            value={form.planned_start_date}
                            onChange={(val) => setForm({ ...form, planned_start_date: val })}
                            placeholder="Select start date"
                            ariaLabel="Planned Start Date"
                        />
                    </label>
                    <label className="field">
                        <span>Planned End Date</span>
                        <DatePicker
                            value={form.planned_end_date}
                            min={form.planned_start_date || undefined}
                            onChange={(val) => setForm({ ...form, planned_end_date: val })}
                            placeholder="Select end date"
                            ariaLabel="Planned End Date"
                        />
                    </label>
                    <label className="field">
                        <span>Currency</span>
                        <input
                            maxLength={3}
                            value={form.currency_code}
                            onChange={(e) => setForm({ ...form, currency_code: e.target.value.toUpperCase() })}
                            placeholder="USD"
                        />
                    </label>
                    <label className="field full">
                        <span>Description</span>
                        <textarea
                            rows={2}
                            value={form.description}
                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                            placeholder="Enter project scope and notes"
                        />
                    </label>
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
                        <button type="button" className="btn btn-light" onClick={() => setStatusModalProject(null)}>
                            Cancel
                        </button>
                        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleStatusSave()}>
                            {saving ? "Updating…" : "Update Status"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field full">
                        <span>Project Status *</span>
                        <SearchSelect
                            value={nextStatus}
                            choices={statusChoices}
                            onChange={(val) => setNextStatus(val)}
                            placeholder="Select status"
                        />
                    </label>
                    <label className="field full">
                        <span>Reason / Audit Note</span>
                        <textarea
                            rows={2}
                            value={statusReason}
                            onChange={(e) => setStatusReason(e.target.value)}
                            placeholder="Optional note for status history"
                        />
                    </label>
                </div>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>
        </section>
    );
};

export default ProjectsPage;
