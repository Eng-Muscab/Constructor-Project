import React, { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import axiosInstance from "../utils/axios";

type Field = {
    key: string;
    label: string;
    type?: "text" | "number" | "date" | "email" | "checkbox";
    required?: boolean;
};

type ResourceDefinition = {
    title: string;
    fields: Field[];
    columns: string[];
    archive?: boolean;
};

const RESOURCES: Record<string, ResourceDefinition> = {
    departments: { title: "Departments", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    projects: { title: "Projects", fields: [{ key: "reference", label: "Project reference", required: true }, { key: "name", label: "Project name", required: true }, { key: "client_name", label: "Client" }, { key: "location", label: "Location" }, { key: "planned_start_date", label: "Planned start", type: "date" }, { key: "planned_end_date", label: "Planned end", type: "date" }, { key: "contract_amount", label: "Contract amount", type: "number" }, { key: "currency_code", label: "Currency" }, { key: "manager_user_id", label: "Manager user ID", type: "number" }, { key: "description", label: "Description" }], columns: ["reference", "name", "client_name", "status", "planned_start_date"], archive: true },
    "work-categories": { title: "Work categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "material-categories": { title: "Material categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }], columns: ["code", "name"] },
    materials: { title: "Materials", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "unit", label: "Unit", required: true }, { key: "material_category_id", label: "Category ID", type: "number" }, { key: "reorder_level", label: "Reorder level", type: "number" }, { key: "default_unit_cost", label: "Default unit cost", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "unit", "reorder_level", "is_active"], archive: true },
    positions: { title: "Positions", fields: [{ key: "title", label: "Title", required: true }, { key: "department_id", label: "Department ID", type: "number" }, { key: "description", label: "Description" }], columns: ["title", "department_id"] },
    employees: { title: "Employees", fields: [{ key: "employee_no", label: "Employee number", required: true }, { key: "first_name", label: "First name", required: true }, { key: "last_name", label: "Last name", required: true }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "department_id", label: "Department ID", type: "number" }, { key: "position_id", label: "Position ID", type: "number" }, { key: "hire_date", label: "Hire date", type: "date" }, { key: "user_id", label: "User ID", type: "number" }], columns: ["employee_no", "first_name", "last_name", "phone", "status"], archive: true },
    suppliers: { title: "Suppliers", fields: [{ key: "supplier_code", label: "Supplier code", required: true }, { key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "tax_number", label: "Tax number" }, { key: "address", label: "Address" }], columns: ["supplier_code", "name", "contact_name", "phone", "status"], archive: true },
    warehouses: { title: "Warehouses", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "project_id", label: "Project ID", type: "number" }, { key: "location", label: "Location" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "project_id", "location", "is_active"] },
    equipment: { title: "Equipment", fields: [{ key: "asset_no", label: "Asset number", required: true }, { key: "name", label: "Name", required: true }, { key: "category", label: "Category" }, { key: "serial_no", label: "Serial number" }, { key: "purchase_date", label: "Purchase date", type: "date" }, { key: "purchase_cost", label: "Purchase cost", type: "number" }, { key: "notes", label: "Notes" }], columns: ["asset_no", "name", "category", "status"], archive: true },
    subcontractors: { title: "Subcontractors", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "registration_no", label: "Registration number" }], columns: ["code", "name", "contact_name", "phone", "status"] },
    "chart-of-accounts": { title: "Chart of accounts", fields: [{ key: "code", label: "Account code", required: true }, { key: "name", label: "Name", required: true }, { key: "account_type", label: "Type", required: true }, { key: "normal_balance", label: "Normal balance" }, { key: "is_control_account", label: "Control account", type: "checkbox" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "account_type", "normal_balance"] },
    "cash-accounts": { title: "Cash accounts", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "currency_code", label: "Currency" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "currency_code", "opening_balance", "is_active"] },
    "bank-accounts": { title: "Bank accounts", fields: [{ key: "code", label: "Code", required: true }, { key: "bank_name", label: "Bank", required: true }, { key: "account_name", label: "Account name", required: true }, { key: "account_number", label: "Account number" }, { key: "currency_code", label: "Currency" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "bank_name", "account_name", "account_number"] },
    "expense-categories": { title: "Expense categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "construction-expenses": { title: "Project expenses", fields: [{ key: "expense_no", label: "Expense number", required: true }, { key: "description", label: "Description", required: true }, { key: "project_id", label: "Project ID", type: "number" }, { key: "expense_category_id", label: "Expense category ID", type: "number", required: true }, { key: "amount", label: "Amount", type: "number", required: true }, { key: "currency_code", label: "Currency" }, { key: "expense_date", label: "Expense date", type: "date", required: true }], columns: ["expense_no", "description", "project_id", "amount", "expense_date", "status"] },
    "fiscal-periods": { title: "Fiscal periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }], columns: ["name", "start_date", "end_date", "status"] },
    "payroll-periods": { title: "Payroll periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }, { key: "payment_date", label: "Payment date", type: "date" }], columns: ["name", "start_date", "end_date", "status"] },
};

const emptyForm = (fields: Field[]): Record<string, string | boolean> =>
    Object.fromEntries(fields.map((field) => [field.key, field.type === "checkbox" ? true : ""]));

const errorMessage = (error: unknown): string => {
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
    return "The request could not be completed.";
};

const ConstructionResourcePage: React.FC = () => {
    const { resource = "" } = useParams();
    const definition = RESOURCES[resource];
    const [rows, setRows] = useState<Record<string, unknown>[]>([]);
    const [form, setForm] = useState<Record<string, string | boolean>>({});
    const [editingId, setEditingId] = useState<number | null>(null);
    const [search, setSearch] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formOpen, setFormOpen] = useState(false);

    const endpoint = useMemo(() => `/construction/${resource}`, [resource]);

    const loadRows = useCallback(async () => {
        if (!definition) return;
        setLoading(true);
        setError("");
        try {
            const response = await axiosInstance.get(endpoint, { params: { per_page: 100, search: search || undefined } });
            setRows(Array.isArray(response.data?.data) ? response.data.data : []);
        } catch (requestError) {
            setError(errorMessage(requestError));
        } finally {
            setLoading(false);
        }
    }, [definition, endpoint, search]);

    useEffect(() => {
        void loadRows();
    }, [loadRows]);

    if (!definition) return <section className="card"><h1>Unknown construction module</h1></section>;

    const openCreate = () => {
        setEditingId(null);
        setForm(emptyForm(definition.fields));
        setFormOpen(true);
        setError("");
    };

    const openEdit = (row: Record<string, unknown>) => {
        setEditingId(Number(row.id));
        setForm(Object.fromEntries(definition.fields.map((field) => {
            const value = row[field.key];
            return [field.key, field.type === "checkbox" ? Boolean(value) : value == null ? "" : String(value)];
        })));
        setFormOpen(true);
        setError("");
    };

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        const payload = Object.fromEntries(Object.entries(form).map(([key, value]) => {
            const field = definition.fields.find((item) => item.key === key);
            return [key, field?.type === "number" ? (value === "" ? null : Number(value)) : value === "" ? null : value];
        }));
        try {
            if (editingId === null) await axiosInstance.post(endpoint, payload);
            else await axiosInstance.patch(`${endpoint}/${editingId}`, payload);
            setFormOpen(false);
            await loadRows();
        } catch (requestError) {
            setError(errorMessage(requestError));
        } finally {
            setSaving(false);
        }
    };

    const archive = async (id: number) => {
        if (!window.confirm("Archive this record? It will be retained for audit history.")) return;
        setError("");
        try {
            await axiosInstance.delete(`${endpoint}/${id}`);
            await loadRows();
        } catch (requestError) {
            setError(errorMessage(requestError));
        }
    };

    return (
        <section className="card construction-page">
            <header className="construction-page__header">
                <div>
                    <h1>{definition.title}</h1>
                    <p>Company-scoped records. Changes are recorded in the audit log.</p>
                </div>
                <button type="button" className="btn btn-primary" onClick={openCreate}>Add {definition.title.replace(/s$/, "")}</button>
            </header>

            <div className="construction-page__toolbar">
                <input aria-label="Search records" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={`Search ${definition.title.toLowerCase()}…`} />
                <button type="button" className="btn btn-light" onClick={() => void loadRows()}>Search</button>
            </div>

            {error && <div role="alert" className="alert alert-danger">{error}</div>}
            {loading ? <p>Loading records…</p> : (
                <div className="table-responsive">
                    <table className="table">
                        <thead><tr>{definition.columns.map((column) => <th key={column}>{column.replaceAll("_", " ")}</th>)}<th>Actions</th></tr></thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={String(row.id)}>
                                    {definition.columns.map((column) => <td key={column}>{row[column] == null ? "—" : String(row[column])}</td>)}
                                    <td>
                                        <button type="button" className="btn btn-sm btn-light" onClick={() => openEdit(row)}>Edit</button>
                                        {definition.archive && <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => void archive(Number(row.id))}>Archive</button>}
                                    </td>
                                </tr>
                            ))}
                            {!rows.length && <tr><td colSpan={definition.columns.length + 1}>No records found.</td></tr>}
                        </tbody>
                    </table>
                </div>
            )}

            {formOpen && (
                <div className="construction-modal-backdrop" role="presentation">
                    <form className="construction-modal" onSubmit={save}>
                        <h2>{editingId === null ? `Create ${definition.title}` : `Edit ${definition.title}`}</h2>
                        {definition.fields.map((field) => (
                            <label className="construction-field" key={field.key}>
                                <span>{field.label}{field.required ? " *" : ""}</span>
                                {field.type === "checkbox" ? (
                                    <input type="checkbox" checked={Boolean(form[field.key])} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.checked }))} />
                                ) : (
                                    <input
                                        type={field.type || "text"}
                                        required={field.required}
                                        step={field.type === "number" ? "any" : undefined}
                                        value={String(form[field.key] ?? "")}
                                        onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))}
                                    />
                                )}
                            </label>
                        ))}
                        {error && <div role="alert" className="alert alert-danger">{error}</div>}
                        <footer>
                            <button type="button" className="btn btn-light" onClick={() => setFormOpen(false)}>Cancel</button>
                            <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
                        </footer>
                    </form>
                </div>
            )}
        </section>
    );
};

export default ConstructionResourcePage;
