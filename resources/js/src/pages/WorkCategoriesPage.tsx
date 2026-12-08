import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import DataTable, { Column, sheetFromColumns } from "../components/DataTable";
import Icon from "../components/Icon";
import Modal from "../components/Modal";
import PageHead from "../components/PageHead";
import SearchSelect from "../components/SearchSelect";
import StatusBadge from "../components/StatusBadge";
import { exportSheet, ExportFormat } from "../lib/spreadsheet";
import axiosInstance from "../utils/axios";
import "./entity/EntityFormModal.css";

type WorkCategory = {
    id: string;
    parent_id?: number | null;
    code: string;
    name: string;
    description?: string | null;
    is_active: boolean | number;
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
    parent_id: "",
    code: "",
    name: "",
    description: "",
    is_active: true,
});

const WorkCategoriesPage: React.FC = () => {
    const [categories, setCategories] = useState<WorkCategory[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const viewRef = useRef<WorkCategory[]>([]);

    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [form, setForm] = useState(emptyForm);

    const loadCategories = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const res = await axiosInstance.get("/construction/work-categories", {
                params: { per_page: 100 },
            });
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

    const categoryMap = useMemo(() => new Map(categories.map((c) => [Number(c.id), c])), [categories]);

    const parentChoices = useMemo(
        () => [
            { value: "", label: "None (Top-level division)" },
            ...categories
                .filter((c) => c.id !== editingId)
                .map((c) => ({ value: c.id, label: `${c.code} — ${c.name}` })),
        ],
        [categories, editingId]
    );

    const columns: Column<WorkCategory>[] = useMemo(
        () => [
            {
                key: "code",
                header: "Code",
                sortable: true,
                render: (row) => <strong>{row.code}</strong>,
            },
            {
                key: "name",
                header: "Category Name",
                sortable: true,
                render: (row) => <span className="fw-bold">{row.name}</span>,
            },
            {
                key: "parent_id",
                header: "Parent Division",
                sortable: true,
                value: (row) => {
                    const parent = row.parent_id ? categoryMap.get(Number(row.parent_id)) : undefined;
                    return parent ? `${parent.code} — ${parent.name}` : "Top Level";
                },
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
        ],
        [categoryMap]
    );

    const openCreate = () => {
        setEditingId(null);
        setForm(emptyForm());
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const openEdit = (cat: WorkCategory) => {
        setEditingId(cat.id);
        setForm({
            parent_id: cat.parent_id != null ? String(cat.parent_id) : "",
            code: cat.code || "",
            name: cat.name || "",
            description: cat.description || "",
            is_active: Boolean(cat.is_active),
        });
        setFieldErrors({});
        setError("");
        setFormOpen(true);
    };

    const handleSave = async () => {
        const nextErrs: Record<string, string> = {};
        if (!form.code.trim()) nextErrs.code = "Code is required.";
        if (!form.name.trim()) nextErrs.name = "Category name is required.";
        if (Object.keys(nextErrs).length) {
            setFieldErrors(nextErrs);
            return;
        }
        setSaving(true);
        setError("");
        setFieldErrors({});
        const payload = {
            parent_id: form.parent_id === "" ? null : Number(form.parent_id),
            code: form.code.trim().toUpperCase(),
            name: form.name.trim(),
            description: form.description.trim() || null,
            is_active: form.is_active,
        };
        try {
            if (editingId === null) {
                await axiosInstance.post("/construction/work-categories", payload);
                toast.success("Work category saved successfully.");
            } else {
                await axiosInstance.patch(`/construction/work-categories/${editingId}`, payload);
                toast.success("Work category updated successfully.");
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

    const handleExport = (format: ExportFormat) => {
        const list = viewRef.current.length ? viewRef.current : categories;
        exportSheet(format, "work-categories", "Work Categories", sheetFromColumns(columns, list));
    };

    return (
        <section className="construction-page construction-page--table-only">
            <PageHead
                title="Work Categories"
                description="Organize construction scopes into top-level divisions and sub-categories."
                onExport={handleExport}
                onRefresh={() => void loadCategories()}
            >
                <button type="button" className="btn btn-primary" onClick={openCreate}>
                    <Icon name="plus" size={16} /> Add New
                </button>
            </PageHead>

            {error && !formOpen && (
                <div role="alert" className="alert alert-danger" style={{ marginBottom: "1rem" }}>
                    {error}
                </div>
            )}

            <DataTable
                title="Work Categories"
                rows={categories}
                columns={columns}
                viewRef={viewRef}
                searchPlaceholder="Search"
                emptyText={loading ? "Loading work categories…" : "No work categories found."}
                actions={(row) => (
                    <div className="row-actions">
                        <button type="button" title="Edit" aria-label="Edit work category" onClick={() => openEdit(row)}>
                            <Icon name="edit" size={15} />
                        </button>
                    </div>
                )}
            />

            <Modal
                open={formOpen}
                size="wide"
                title={editingId === null ? "Add Work Category" : "Edit Work Category"}
                subtitle="Assign a code, name, and optional parent division."
                onClose={() => setFormOpen(false)}
                footer={
                    <>
                        <button type="button" className="btn btn-light" onClick={() => setFormOpen(false)}>
                            Cancel
                        </button>
                        <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void handleSave()}>
                            {saving ? "Saving…" : "Save Category"}
                        </button>
                    </>
                }
            >
                <div className="form-grid">
                    <label className="field full">
                        <span>Parent Division</span>
                        <SearchSelect
                            value={form.parent_id}
                            choices={parentChoices}
                            onChange={(val) => setForm({ ...form, parent_id: val })}
                            placeholder="Select parent division"
                        />
                    </label>
                    <label className="field">
                        <span>Code *</span>
                        <input
                            value={form.code}
                            onChange={(e) => {
                                setForm({ ...form, code: e.target.value.toUpperCase() });
                                if (fieldErrors.code) setFieldErrors((p) => ({ ...p, code: "" }));
                            }}
                            placeholder="e.g. STR"
                        />
                        {fieldErrors.code && <small className="field-error">{fieldErrors.code}</small>}
                    </label>
                    <label className="field">
                        <span>Category Name *</span>
                        <input
                            value={form.name}
                            onChange={(e) => {
                                setForm({ ...form, name: e.target.value });
                                if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: "" }));
                            }}
                            placeholder="Enter category name"
                        />
                        {fieldErrors.name && <small className="field-error">{fieldErrors.name}</small>}
                    </label>
                    <label className="field full">
                        <span>Description</span>
                        <textarea
                            rows={2}
                            value={form.description}
                            onChange={(e) => setForm({ ...form, description: e.target.value })}
                            placeholder="Enter scope description"
                        />
                    </label>
                    <label className="field full" style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <input
                            type="checkbox"
                            checked={form.is_active}
                            onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
                        />
                        <span>Active category</span>
                    </label>
                </div>
                {error && <div role="alert" className="alert alert-danger" style={{ marginTop: "0.75rem" }}>{error}</div>}
            </Modal>
        </section>
    );
};

export default WorkCategoriesPage;
