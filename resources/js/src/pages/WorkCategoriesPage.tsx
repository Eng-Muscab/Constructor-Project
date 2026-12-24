import React, { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import ConstructionTable from "../components/ConstructionTable";
import { Column } from "../components/DataTable";
import DeleteDialog from "../components/DeleteDialog";
import Modal from "../components/Modal";
import StatusBadge from "../components/StatusBadge";
import { ACTIVE_OPTIONS, useRowFilters } from "../components/TableFilters";
import { whoColumn } from "../components/whoColumn";
import { usePermission } from "../hooks/usePermission";
import axiosInstance from "../utils/axios";

type WorkCategory = {
    id: string;
    code: string;
    name: string;
    description?: string | null;
    is_active: boolean | number;
    created_at?: string | null;
};

const FILTERS = {
    selects: [{ key: "is_active", all: "All statuses", value: (row: WorkCategory) => Number(row.is_active), options: ACTIVE_OPTIONS }],
    dateLabel: "Date added",
    date: (row: WorkCategory) => row.created_at,
};

const extractList = (payload: any): WorkCategory[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body.map((c: any) => ({ ...c, id: String(c.id) }));
    if (Array.isArray(body?.data)) return body.data.map((c: any) => ({ ...c, id: String(c.id) }));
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
    description: "",
    is_active: true,
});

/** Project departments. The API still calls them work categories. */
const WorkCategoriesPage: React.FC = () => {
    const { hasPermission } = usePermission();
    const [categories, setCategories] = useState<WorkCategory[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState(emptyForm);
    const [deleteTarget, setDeleteTarget] = useState<WorkCategory | null>(null);

    const loadCategories = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await axiosInstance.get("/construction/work-categories", { params: { per_page: 100 } });
            setCategories(extractList(res));
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void loadCategories();
    }, [loadCategories]);

    const { rows: shownCategories, filters } = useRowFilters(categories, FILTERS);
    const columns: Column<WorkCategory>[] = useMemo(
        () => [
            {
                key: "code",
                header: "Code",
                sortable: true,
                render: (row) => <span className="record-id">{row.code}</span>,
            },
            {
                key: "name",
                header: "Department Name",
                sortable: true,
                render: (row) => <span className="fw-bold">{row.name}</span>,
            },
            {
                key: "description",
                header: "Description",
                sortable: true,
                value: (row) => row.description || "—",
            },
            {
                key: "is_active",
                header: "Status",
                sortable: true,
                value: (row) => (row.is_active ? "Active" : "Inactive"),
                render: (row) => <StatusBadge value={row.is_active ? "Active" : "Inactive"} />,
            },
            whoColumn<WorkCategory>(),
        ],
        []
    );

    const openCreate = () => {
        setEditingId(null);
        setForm(emptyForm());
        setError("");
        setFormOpen(true);
    };

    const openEdit = (cat: WorkCategory) => {
        setEditingId(cat.id);
        setForm({
            name: cat.name || "",
            description: cat.description || "",
            is_active: Boolean(cat.is_active),
        });
        setError("");
        setFormOpen(true);
    };

    const handleSave = async (event: FormEvent) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        const payload = {
            name: form.name.trim(),
            description: form.description.trim() || null,
            is_active: form.is_active,
        };
        try {
            if (editingId === null) {
                await axiosInstance.post("/construction/work-categories", payload);
                toast.success("Department saved successfully.");
            } else {
                await axiosInstance.patch(`/construction/work-categories/${editingId}`, payload);
                toast.success("Department updated successfully.");
            }
            setFormOpen(false);
            await loadCategories();
        } catch (err) {
            const msg = getErrorMessage(err);
            setError(msg);
            toast.error(msg);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (reason: string) => {
        if (!deleteTarget) return;
        setSaving(true);
        try {
            await axiosInstance.delete(`/construction/work-categories/${deleteTarget.id}`, { data: { reason } });
            toast.success("Department deleted successfully.");
            setDeleteTarget(null);
            await loadCategories();
        } catch (err) {
            toast.error(getErrorMessage(err));
        } finally {
            setSaving(false);
        }
    };

    return (
        <>
            <ConstructionTable
                title="Departments"
                description="Organize construction work into departments."
                rowActionsDisplay="inline"
                rows={shownCategories}
                filters={filters}
                columns={columns}
                loading={loading}
                error={!formOpen ? error : ""}
                onAddNew={hasPermission("create work categories") ? openCreate : undefined}
                onRefresh={() => void loadCategories()}
                rowActions={(row) => [
                    ...(hasPermission("edit work categories") ? [{ label: "Edit", icon: "edit" as const, onClick: () => openEdit(row) }] : []),
                    ...(hasPermission("delete work categories") ? [{ label: "Delete", icon: "delete" as const, danger: true, onClick: () => setDeleteTarget(row) }] : []),
                ]}
            />

            <Modal
                open={formOpen}
                size="wide"
                title={editingId === null ? "Add Department" : "Edit Department"}
                subtitle={editingId === null ? "The code is created automatically when you save." : "Update the department details."}
                onClose={() => setFormOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setFormOpen(false)}>Cancel</button>
                        <button type="submit" form="department-form" className="btn btn-primary" disabled={saving}>
                            {saving ? "Saving…" : "Save Department"}
                        </button>
                    </>
                }
            >
                <form id="department-form" className="form-grid" onSubmit={handleSave}>
                    <label className="field full">
                        <span>Department Name *</span>
                        <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Enter department name" />
                    </label>
                    <label className="field full">
                        <span>Description</span>
                        <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Enter description" />
                    </label>
                    <label className="field full checkbox-field">
                        <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                        <span>Active department</span>
                    </label>
                </form>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>
            <DeleteDialog
                open={!!deleteTarget}
                title="Delete Department"
                message={`Are you sure you want to delete ${deleteTarget?.name || ""}?`}
                pending={saving}
                onClose={() => setDeleteTarget(null)}
                onDelete={(reason) => void handleDelete(reason)}
            />
        </>
    );
};

export default WorkCategoriesPage;
