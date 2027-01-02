import { dateText } from "../lib/dates";
import React, { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import ConstructionTable from "../components/ConstructionTable";
import { Column } from "../components/DataTable";
import DatePicker, { isoDate, isoDateTime } from "../components/DatePicker";
import Icon from "../components/Icon";
import DeleteDialog from "../components/DeleteDialog";
import Modal from "../components/Modal";
import SearchSelect from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { usePermission } from "../hooks/usePermission";
import { money } from "../lib/constructionFigures";
import axiosInstance from "../utils/axios";
import { currencyChoices } from "../utils/currencies";
// The customer form's Company / Person tabs look the same as on the Customers page.
import "./construction-resource-people.css";

type Project = {
    id: string;
    reference: string;
    name: string;
    building_type?: string | null;
    floors?: number | null;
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
/** What each status can change to, the same as on the server. */
const NEXT_STATUS: Record<string, string[]> = { planning: ["active", "cancelled"], active: ["on_hold", "completed", "cancelled"], on_hold: ["active", "cancelled"], completed: ["active"], cancelled: [] };
type OpenWork = { section: string; part: string; not_assigned: number; not_done: number };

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

const BUILDING_TYPES = ["Sar", "Dabaq"].map(type => ({ value: type, label: type }));

/** The customer choice that opens the quick add form instead of picking a customer. */
const NEW_CUSTOMER = "__new__";
const CUSTOMER_TYPES = [{ value: "company", label: "Company" }, { value: "person", label: "Person" }];
const emptyCustomer = (name = "") => ({ customer_type: "company", name, phone: "", contact_name: "", contact_phone: "", register_date: isoDateTime() });

const emptyForm = () => ({
    name: "",
    building_type: "",
    floors: "",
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

    const [formOpen, setFormOpen] = useState(false);
    const [editing, setEditing] = useState<Project | null>(null);
    const editingId = editing?.id ?? null;
    const [form, setForm] = useState(emptyForm);

    const [statusModalProject, setStatusModalProject] = useState<Project | null>(null);
    const [nextStatus, setNextStatus] = useState("");
    /** What is not finished yet, asked when Completed is chosen; null while it loads. */
    const [openWork, setOpenWork] = useState<OpenWork[] | null>(null);
    const statusProjectId = statusModalProject?.id;
    const completing = !!statusProjectId && nextStatus === "completed";
    useEffect(() => {
        if (!completing) return;
        let current = true;
        setOpenWork(null);
        axiosInstance.get(`/construction/projects/${statusProjectId}/open-work`)
            .then(({ data }) => { if (current) setOpenWork(data.data); })
            .catch((err) => { if (current) setError(getErrorMessage(err)); });
        return () => { current = false; };
    }, [completing, statusProjectId]);
    const [statusReason, setStatusReason] = useState("");
    const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

    const { hasPermission } = usePermission();
    const canAddCustomer = hasPermission("create customers");
    const [quickCustomer, setQuickCustomer] = useState<ReturnType<typeof emptyCustomer> | null>(null);
    const [quickSaving, setQuickSaving] = useState(false);
    const [quickError, setQuickError] = useState("");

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
        return [
            { value: "", label: "No customer", hint: "" },
            ...choices,
            ...(canAddCustomer ? [{ value: NEW_CUSTOMER, label: "+ Add new customer", hint: "new create quick add" }] : []),
        ];
    }, [customers, editing, canAddCustomer]);

    const pickCustomer = (value: string) => {
        if (value === NEW_CUSTOMER) {
            setQuickCustomer(emptyCustomer());
            setQuickError("");
            return;
        }
        setForm((current) => ({ ...current, customer_id: value }));
    };

    /** Saves the new customer on its own, then picks it for this project. */
    const saveQuickCustomer = async () => {
        if (!quickCustomer || quickSaving) return;
        const values = Object.fromEntries(Object.entries(quickCustomer).map(([key, value]) => [key, value.trim()])) as ReturnType<typeof emptyCustomer>;
        const labels = { name: values.customer_type === "person" ? "Full name" : "Company name", phone: "Phone", register_date: "Register date" };
        const missing = (Object.keys(labels) as (keyof typeof labels)[]).find((key) => !values[key]);
        if (missing) {
            setQuickError(`${labels[missing]} is required.`);
            return;
        }
        setQuickSaving(true);
        setQuickError("");
        try {
            const res = await axiosInstance.post("/construction/customers", values);
            const customer = res.data?.data as CustomerOption | undefined;
            if (!customer?.id) throw new Error("The customer could not be saved.");
            setCustomers((current) => [customer, ...current]);
            setForm((current) => ({ ...current, customer_id: String(customer.id) }));
            setQuickCustomer(null);
            toast.success(`Customer "${customer.name}" added.`);
        } catch (err) {
            setQuickError(getErrorMessage(err));
        } finally {
            setQuickSaving(false);
        }
    };
    const districtChoices = useMemo(() => districts.map((d) => ({ value: d.name, label: d.name, image: d.flag })), [districts]);
    const statusChoices = useMemo(
        () => (NEXT_STATUS[statusModalProject?.status ?? ""] ?? []).map((s) => ({ value: s, label: s.replace("_", " ").toUpperCase() })),
        [statusModalProject],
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
                render: (row) => <span className="record-id">{row.reference}</span>,
            },
            {
                key: "name",
                header: "Project Name",
                sortable: true,
                render: (row) => <b>{row.name}</b>,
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
                render: (row) => dateText(row.planned_start_date) || "—",
            },
            {
                key: "planned_end_date",
                header: "Planned End",
                sortable: true,
                value: (row) => (row.planned_end_date ? String(row.planned_end_date).slice(0, 10) : "—"),
                render: (row) => dateText(row.planned_end_date) || "—",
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
        setQuickCustomer(null);
        setError("");
        setFormOpen(true);
    };

    const openEdit = (p: Project) => {
        setEditing(p);
        setForm({
            name: p.name || "",
            building_type: p.building_type || "",
            floors: p.floors != null ? String(p.floors) : "",
            customer_id: p.customer_id != null ? String(p.customer_id) : "",
            district: p.district || "",
            location: p.location || "",
            planned_start_date: p.planned_start_date ? String(p.planned_start_date).slice(0, 10) : "",
            planned_end_date: p.planned_end_date ? String(p.planned_end_date).slice(0, 10) : "",
            contract_amount: Number(p.contract_amount) > 0 ? String(p.contract_amount) : "",
            currency_code: p.currency_code || "USD",
            manager_user_id: p.manager_user_id != null ? String(p.manager_user_id) : "",
            description: p.description || "",
        });
        setQuickCustomer(null);
        setError("");
        setFormOpen(true);
    };

    const handleSave = async (event: FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        const payload = {
            name: form.name.trim(),
            building_type: form.building_type,
            floors: Number(form.floors),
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
            if (editingId === null) await axiosInstance.post("/construction/projects", payload);
            else await axiosInstance.patch(`/construction/projects/${editingId}`, payload);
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
            toast.success("Project deleted.");
            setDeleteTarget(null);
            await loadData();
        } catch (err) {
            toast.error(getErrorMessage(err));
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
                onAddNew={hasPermission("create projects") ? openCreate : undefined}
                onRefresh={() => void loadData()}
                filters={filters}
                rowActions={(row) => [
                    { label: "View", icon: "eye", onClick: () => navigate(`/construction/projects/${row.id}`) },
                    ...(hasPermission("edit projects") ? [{ label: "Edit", icon: "edit" as const, onClick: () => openEdit(row) }] : []),
                    ...(hasPermission("delete projects") ? [{ label: "Delete", icon: "delete" as const, danger: true, onClick: () => setDeleteTarget(row) }] : []),
                    ...(hasPermission("manage project status") ? [{
                        label: "Change Status",
                        icon: "refresh" as const,
                        onClick: () => {
                            setStatusModalProject(row);
                            setNextStatus("");
                            setStatusReason("");
                            setError("");
                        },
                    }] : []),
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
                        <button type="submit" form="project-form" className="btn btn-primary" disabled={saving}>
                            {saving ? "Saving…" : "Save Project"}
                        </button>
                    </>
                }
            >
                <form id="project-form" className="form-grid" onSubmit={handleSave}>
                    <label className="field">
                        <span>Project Name *</span>
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enter project name" />
                    </label>
                    <label className="field">
                        <span>Customer</span>
                        <SearchSelect value={form.customer_id} choices={customerChoices} onChange={pickCustomer} placeholder="Select customer" />
                    </label>
                    <label className="field">
                        <span>Building Type *</span>
                        <SearchSelect value={form.building_type} choices={BUILDING_TYPES} onChange={(val) => setForm({ ...form, building_type: val })} placeholder="Sar or Dabaq" />
                    </label>
                    <label className="field">
                        <span>Number of Floors *</span>
                        <input type="number" required min="1" max="100" step="1" value={form.floors} onChange={(e) => setForm({ ...form, floors: e.target.value })} placeholder="e.g. 3" />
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
                        <input type="number" step="any" min="0.01" value={form.contract_amount} onChange={(e) => setForm({ ...form, contract_amount: e.target.value })} placeholder="e.g. 0.00" />
                        <small className="construction-muted">{form.customer_id ? "The customer is charged this amount automatically." : "Choose a customer to charge this amount automatically."}</small>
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
                </form>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>

            {/* Opened from the project form's customer list; it sits on top of that form. */}
            <Modal
                open={!!quickCustomer}
                title="Add Customer"
                subtitle="The customer is saved and picked for this project."
                onClose={() => { if (!quickSaving) setQuickCustomer(null); }}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setQuickCustomer(null)} disabled={quickSaving}>Cancel</button>
                        <button type="submit" form="quick-customer-form" className="btn btn-primary" disabled={quickSaving}>
                            {quickSaving ? "Saving…" : "Add Customer"}
                        </button>
                    </>
                }
            >
                {quickCustomer && (
                    <form id="quick-customer-form" className="clean-form form-grid construction-resource-form" onSubmit={(e) => { e.preventDefault(); void saveQuickCustomer(); }}>
                        {/* The same Company / Person tabs as the Customers page. */}
                        <div className="field full module-tabs customer-type-tabs" role="group" aria-label="Customer type">
                            {CUSTOMER_TYPES.map((type) => (
                                <button
                                    key={type.value}
                                    type="button"
                                    className={quickCustomer.customer_type === type.value ? "active" : ""}
                                    aria-pressed={quickCustomer.customer_type === type.value}
                                    onClick={() => setQuickCustomer({ ...quickCustomer, customer_type: type.value })}
                                >
                                    <Icon name={type.value === "company" ? "building" : "user"} size={15} />
                                    <span>{type.label}</span>
                                </button>
                            ))}
                        </div>
                        <label className="field">
                            <span>{quickCustomer.customer_type === "person" ? "Full Name" : "Company Name"} *</span>
                            <input required maxLength={180} value={quickCustomer.name} onChange={(e) => setQuickCustomer({ ...quickCustomer, name: e.target.value })} placeholder={quickCustomer.customer_type === "person" ? "e.g. Ahmed Hassan Ali" : "e.g. Hodan Trading Company"} />
                        </label>
                        <label className="field">
                            <span>Phone *</span>
                            <input type="tel" required maxLength={40} value={quickCustomer.phone} onChange={(e) => setQuickCustomer({ ...quickCustomer, phone: e.target.value })} placeholder="e.g. +252 61 234 5678" />
                        </label>
                        <label className="field">
                            <span>Contact Name</span>
                            <input maxLength={150} value={quickCustomer.contact_name} onChange={(e) => setQuickCustomer({ ...quickCustomer, contact_name: e.target.value })} placeholder="e.g. Mohamed Ali" />
                        </label>
                        <label className="field">
                            <span>Contact Phone</span>
                            <input type="tel" maxLength={40} value={quickCustomer.contact_phone} onChange={(e) => setQuickCustomer({ ...quickCustomer, contact_phone: e.target.value })} placeholder="e.g. +252 61 234 5678" />
                        </label>
                        <label className="field full">
                            <span>Register Date *</span>
                            <DatePicker withTime value={quickCustomer.register_date} onChange={(val) => setQuickCustomer({ ...quickCustomer, register_date: val })} placeholder="Select register date" ariaLabel="Register Date" />
                        </label>
                    </form>
                )}
                {quickError && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{quickError}</div>}
            </Modal>

            <Modal
                open={!!statusModalProject}
                title={`Update Status — ${statusModalProject?.reference || ""}`}
                subtitle="Status changes are recorded in the project status history and audit log."
                onClose={() => setStatusModalProject(null)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setStatusModalProject(null)}>Cancel</button>
                        <button type="button" className="btn btn-primary" disabled={saving || !nextStatus || (completing && openWork?.length !== 0)} onClick={() => void handleStatusSave()}>
                            {saving ? "Updating…" : "Update Status"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field full">
                        <span>Project Status *</span>
                        <SearchSelect value={nextStatus} choices={statusChoices} disabled={!statusChoices.length} onChange={(val) => { setError(""); setNextStatus(val); }} placeholder={statusChoices.length ? "Select status" : "A cancelled project cannot change"} />
                    </label>
                    {completing && !!openWork?.length && <div className="field full open-work" role="alert">
                        <b>This project cannot be completed yet</b>
                        <p>Every floor needs an engineer and 100% progress. Finish these in the Breakdown tab first:</p>
                        <div className="open-work__list"><table className="table">
                            <thead><tr><th>Part</th><th className="open-work__number">No engineer</th><th className="open-work__number">Not finished</th></tr></thead>
                            <tbody>{openWork.map((row) => <tr key={`${row.section}-${row.part}`}><td><b>{row.part}</b> <small>{row.section}</small></td><td className="open-work__number">{row.not_assigned || "—"}</td><td className="open-work__number">{row.not_done || "—"}</td></tr>)}</tbody>
                        </table></div>
                        <button type="button" className="btn btn-light" onClick={() => navigate(`/construction/projects/${statusProjectId}`)}>Open the project</button>
                    </div>}
                    <label className="field full">
                        <span>Reason / Audit Note</span>
                        <textarea rows={2} value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Optional note for status history" />
                    </label>
                </div>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>
            <DeleteDialog
                open={!!deleteTarget}
                title="Delete Project"
                message={`Are you sure you want to delete ${deleteTarget?.reference || ""} (${deleteTarget?.name || ""})?`}
                pending={saving}
                onClose={() => setDeleteTarget(null)}
                onDelete={(reason) => void handleArchive(reason)}
            />
        </>
    );
};

export default ProjectsPage;
