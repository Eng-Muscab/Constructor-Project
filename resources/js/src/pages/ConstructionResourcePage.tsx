import React, { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import axiosInstance from "../utils/axios";
import type { IRootState } from "../store";
import Avatar from "../components/Avatar";
import DatePicker from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import Modal from "../components/Modal";
import { ImageUploadField, ImageUploadValue, MODULE_VISUALS, RecordThumbnail, resolveResourceVisualKey } from "../components/ModuleVisual";
import SearchSelect from "../components/SearchSelect";
import { usePermission } from "../hooks/usePermission";
import "./construction-resource-people.css";

type Field = {
    key: string;
    label: string;
    type?: "text" | "number" | "date" | "email" | "checkbox" | "select";
    required?: boolean;
    placeholder?: string;
    options?: { label: string; value: string }[];
};

const placeholderForField = (field: Field): string => {
    if (field.placeholder) return field.placeholder;
    const k = field.key.toLowerCase();
    const l = field.label.toLowerCase();
    if (k === "employee_no") return "e.g. EMP-001";
    if (k === "first_name") return "e.g. Ahmed";
    if (k === "last_name") return "e.g. Hassan";
    if (k === "supplier_code") return "e.g. SUP-001";
    if (k === "customer_code") return "e.g. CUS-001";
    if (k === "asset_no") return "e.g. EQP-001";
    if (k === "expense_no") return "e.g. EXP-001";
    if (k === "reference") return "e.g. PRJ-001";
    if (k === "code") return "e.g. CODE-001";
    if (k === "currency_code") return "e.g. USD";
    if (k === "unit") return "e.g. Bag, Ton, Piece";
    if (k === "account_type") return "asset, liability, equity, revenue, or expense";
    if (k === "normal_balance") return "debit or credit";
    if (k === "bank_name") return "e.g. Premier Bank";
    if (k === "account_name") return "e.g. Main Operating Account";
    if (k === "account_number") return "e.g. 0012345678";
    if (k === "tax_number" || k === "registration_no") return "e.g. REG-10293";
    if (k === "serial_no") return "e.g. SN-88412";
    if (k === "location") return "e.g. Mogadishu — Hodan";
    if (k === "contact_name") return "e.g. Mohamed Ali";
    if (k === "category") return "e.g. Heavy Machinery";
    if (k === "title") return "e.g. Site Engineer";
    if (field.type === "email" || k === "email") return "e.g. name@company.com";
    if (k === "phone") return "e.g. +252 61 234 5678";
    if (field.type === "date") return `Select ${l}`;
    if (k.endsWith("_id")) return `Enter ${l}`;
    if (field.type === "number") return "e.g. 0.00";
    return `Enter ${l}`;
};

type ResourceDefinition = {
    title: string;
    description?: string;
    fields: Field[];
    columns: string[];
    archive?: boolean;
};

const RESOURCES: Record<string, ResourceDefinition> = {
    departments: { title: "Departments", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["name", "code", "is_active", "created_at"] },
    projects: { title: "Projects", fields: [{ key: "reference", label: "Project reference", required: true }, { key: "name", label: "Project name", required: true }, { key: "client_name", label: "Client" }, { key: "location", label: "Location" }, { key: "planned_start_date", label: "Planned start", type: "date" }, { key: "planned_end_date", label: "Planned end", type: "date" }, { key: "contract_amount", label: "Contract amount", type: "number" }, { key: "currency_code", label: "Currency" }, { key: "manager_user_id", label: "Manager user ID", type: "number" }, { key: "description", label: "Description" }], columns: ["reference", "name", "client_name", "status", "planned_start_date"], archive: true },
    "work-categories": { title: "Work categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "material-categories": { title: "Material categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }], columns: ["code", "name"] },
    materials: { title: "Materials", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "unit", label: "Unit", required: true }, { key: "material_category_id", label: "Category", type: "select" }, { key: "reorder_level", label: "Reorder level", type: "number" }, { key: "default_unit_cost", label: "Default unit cost", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "unit", "reorder_level", "is_active"], archive: true },
    positions: { title: "Positions", fields: [{ key: "title", label: "Title", required: true }, { key: "department_id", label: "Department", type: "select" }, { key: "description", label: "Description" }], columns: ["title", "department_id"] },
    employees: { title: "Employees", description: "Manage your employees", fields: [{ key: "employee_no", label: "Employee number", required: true }, { key: "first_name", label: "First name", required: true }, { key: "last_name", label: "Last name", required: true }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "department_id", label: "Department", type: "select" }, { key: "position_id", label: "Designation", type: "select" }, { key: "hire_date", label: "Hire date", type: "date" }, { key: "status", label: "Status", type: "select", options: [{ label: "Active", value: "active" }, { label: "Inactive", value: "inactive" }, { label: "On leave", value: "on_leave" }, { label: "Terminated", value: "terminated" }] }], columns: ["employee_no", "first_name", "position_id", "email", "phone", "department_id", "status"], archive: true },
    suppliers: { title: "Suppliers", fields: [{ key: "supplier_code", label: "Supplier code", required: true }, { key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "tax_number", label: "Tax number" }, { key: "address", label: "Address" }], columns: ["supplier_code", "name", "contact_name", "phone", "status"], archive: true },
    customers: { title: "Customers", fields: [{ key: "customer_code", label: "Customer code", required: true }, { key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "tax_number", label: "Tax number" }, { key: "address", label: "Address" }], columns: ["customer_code", "name", "contact_name", "phone", "status"], archive: true },
    warehouses: { title: "Warehouses", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "project_id", label: "Project", type: "select" }, { key: "location", label: "Location" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "project_id", "location", "is_active"] },
    equipment: { title: "Equipment", fields: [{ key: "asset_no", label: "Asset number", required: true }, { key: "name", label: "Name", required: true }, { key: "category", label: "Category" }, { key: "serial_no", label: "Serial number" }, { key: "purchase_date", label: "Purchase date", type: "date" }, { key: "purchase_cost", label: "Purchase cost", type: "number" }, { key: "notes", label: "Notes" }], columns: ["asset_no", "name", "category", "status"], archive: true },
    subcontractors: { title: "Subcontractors", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "registration_no", label: "Registration number" }], columns: ["code", "name", "contact_name", "phone", "status"] },
    "chart-of-accounts": { title: "Chart of accounts", fields: [{ key: "code", label: "Account code", required: true }, { key: "name", label: "Name", required: true }, { key: "account_type", label: "Type", required: true }, { key: "normal_balance", label: "Normal balance" }, { key: "is_control_account", label: "Control account", type: "checkbox" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "account_type", "normal_balance"] },
    "cash-accounts": { title: "Cash accounts", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "currency_code", label: "Currency" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "currency_code", "opening_balance", "is_active"] },
    "bank-accounts": { title: "Bank accounts", fields: [{ key: "code", label: "Code", required: true }, { key: "bank_name", label: "Bank", required: true }, { key: "account_name", label: "Account name", required: true }, { key: "account_number", label: "Account number" }, { key: "currency_code", label: "Currency" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "bank_name", "account_name", "account_number"] },
    "expense-categories": { title: "Expense categories", fields: [{ key: "code", label: "Code", required: true }, { key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "construction-expenses": { title: "Project expenses", fields: [{ key: "expense_no", label: "Expense number", required: true }, { key: "description", label: "Description", required: true }, { key: "project_id", label: "Project", type: "select" }, { key: "expense_category_id", label: "Expense category", type: "select", required: true }, { key: "amount", label: "Amount", type: "number", required: true }, { key: "currency_code", label: "Currency" }, { key: "expense_date", label: "Expense date", type: "date", required: true }], columns: ["expense_no", "description", "project_id", "amount", "expense_date", "status"] },
    "fiscal-periods": { title: "Fiscal periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }], columns: ["name", "start_date", "end_date", "status"] },
    "payroll-periods": { title: "Payroll periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }, { key: "payment_date", label: "Payment date", type: "date" }], columns: ["name", "start_date", "end_date", "status"] },
};

const ACCOUNTS_TABS: { label: string; path: string; icon: IconName }[] = [
    { label: "Chart of Accounts", path: "/construction/chart-of-accounts", icon: "book" },
    { label: "Cash Accounts", path: "/construction/cash-accounts", icon: "money" },
    { label: "Bank Accounts", path: "/construction/bank-accounts", icon: "wallet" },
    { label: "Fiscal Periods", path: "/construction/fiscal-periods", icon: "calendar" },
];

const EXPENSE_TABS: { label: string; path: string; icon: IconName }[] = [
    { label: "Project Expenses", path: "/construction/construction-expenses", icon: "receipt" },
    { label: "Expense Categories", path: "/construction/expense-categories", icon: "filter" },
];

const PAYROLL_TABS: { label: string; path: string; icon: IconName }[] = [
    { label: "Payroll Periods", path: "/construction/payroll-periods", icon: "calendar" },
];

const EMPLOYEE_TABS: { label: string; path: string; icon: IconName; permission?: string }[] = [
    { label: "Employees", path: "/construction/employees", icon: "users", permission: "view employees" },
    { label: "Departments", path: "/construction/departments", icon: "building", permission: "view departments" },
    { label: "Positions", path: "/construction/positions", icon: "award", permission: "view positions" },
];

const GROUP_TABS: Record<string, { label: string; path: string; icon: IconName; permission?: string }[]> = {
    employees: EMPLOYEE_TABS,
    departments: EMPLOYEE_TABS,
    positions: EMPLOYEE_TABS,
    "chart-of-accounts": ACCOUNTS_TABS,
    "cash-accounts": ACCOUNTS_TABS,
    "bank-accounts": ACCOUNTS_TABS,
    "fiscal-periods": ACCOUNTS_TABS,
    "construction-expenses": EXPENSE_TABS,
    "expense-categories": EXPENSE_TABS,
    "payroll-periods": PAYROLL_TABS,
};

const emptyForm = (fields: Field[]): Record<string, string | boolean> =>
    Object.fromEntries(fields.map((field) => [field.key, field.type === "checkbox" ? true : field.type === "select" ? field.options?.[0]?.value || "" : ""]));

const errorMessage = (error: unknown): string => {
    if (error && typeof error === "object" && "message" in error && typeof error.message === "string") return error.message;
    return "The request could not be completed.";
};

type ResourceRow = Record<string, unknown>;

const responseRows = (response: unknown): ResourceRow[] => {
    if (!response || typeof response !== "object") return [];
    const data = (response as { data?: unknown }).data;
    if (!data || typeof data !== "object") return [];
    const rows = (data as { data?: unknown }).data;
    return Array.isArray(rows) ? rows.filter((row): row is ResourceRow => !!row && typeof row === "object") : [];
};

const ConstructionResourcePage: React.FC<{ resource: string }> = ({ resource }) => {
    const activeUser = useSelector((state: IRootState) => state.auth.user);
    const { hasPermission } = usePermission();
    const navigate = useNavigate();
    const definition = RESOURCES[resource];
    const [rows, setRows] = useState<Record<string, unknown>[]>([]);
    const [relatedRows, setRelatedRows] = useState<{
        employees: ResourceRow[];
        positions: ResourceRow[];
        departments: ResourceRow[];
        materialCategories: ResourceRow[];
        projects: ResourceRow[];
        expenseCategories: ResourceRow[];
    }>({
        employees: [],
        positions: [],
        departments: [],
        materialCategories: [],
        projects: [],
        expenseCategories: [],
    });
    const [form, setForm] = useState<Record<string, string | boolean>>({});
    const [editingId, setEditingId] = useState<number | null>(null);
    const [search, setSearch] = useState("");
    const [statusFilter, setStatusFilter] = useState("");
    const [designationFilter, setDesignationFilter] = useState("");
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [totalRows, setTotalRows] = useState(0);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [displayMode, setDisplayMode] = useState<"list" | "grid">("list");
    const [error, setError] = useState("");
    const [relatedError, setRelatedError] = useState("");
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [imageUpload, setImageUpload] = useState<ImageUploadValue>({ preview: "", file: null, removed: false });
    const [archiveTarget, setArchiveTarget] = useState<ResourceRow | null>(null);
    const [viewTarget, setViewTarget] = useState<ResourceRow | null>(null);
    const [archiving, setArchiving] = useState(false);
    const [archiveError, setArchiveError] = useState("");

    const endpoint = useMemo(() => `/construction/${resource}`, [resource]);

    useEffect(() => {
        setRows([]);
        setPage(1);
        setSelected(new Set());
        setDisplayMode("list");
    }, [resource]);

    useEffect(() => {
        let current = true;
        setRelatedError("");

        const emptyState = {
            employees: [] as ResourceRow[],
            positions: [] as ResourceRow[],
            departments: [] as ResourceRow[],
            materialCategories: [] as ResourceRow[],
            projects: [] as ResourceRow[],
            expenseCategories: [] as ResourceRow[],
        };

        if (resource === "employees" || resource === "departments") {
            const employeeRequest = axiosInstance.get("/construction/employees", { params: { per_page: 100 } });
            const positionRequest = axiosInstance.get("/construction/positions", { params: { per_page: 100 } });
            const departmentRequest = resource === "employees"
                ? axiosInstance.get("/construction/departments", { params: { per_page: 100 } })
                : Promise.resolve(null);

            void Promise.all([employeeRequest, positionRequest, departmentRequest])
                .then(([employeeResponse, positionResponse, departmentResponse]) => {
                    if (!current) return;
                    setRelatedRows({
                        ...emptyState,
                        employees: responseRows(employeeResponse),
                        positions: responseRows(positionResponse),
                        departments: departmentResponse ? responseRows(departmentResponse) : [],
                    });
                })
                .catch((requestError: unknown) => {
                    if (current) setRelatedError(errorMessage(requestError));
                });
        } else if (resource === "positions") {
            void axiosInstance.get("/construction/departments", { params: { per_page: 100 } })
                .then((res) => { if (current) setRelatedRows({ ...emptyState, departments: responseRows(res) }); })
                .catch((err: unknown) => { if (current) setRelatedError(errorMessage(err)); });
        } else if (resource === "materials") {
            void axiosInstance.get("/construction/material-categories", { params: { per_page: 100 } })
                .then((res) => { if (current) setRelatedRows({ ...emptyState, materialCategories: responseRows(res) }); })
                .catch((err: unknown) => { if (current) setRelatedError(errorMessage(err)); });
        } else if (resource === "warehouses") {
            void axiosInstance.get("/construction/projects", { params: { per_page: 100 } })
                .then((res) => { if (current) setRelatedRows({ ...emptyState, projects: responseRows(res) }); })
                .catch((err: unknown) => { if (current) setRelatedError(errorMessage(err)); });
        } else if (resource === "construction-expenses") {
            void Promise.all([
                axiosInstance.get("/construction/projects", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/expense-categories", { params: { per_page: 100 } }),
            ])
                .then(([projRes, catRes]) => {
                    if (current) {
                        setRelatedRows({
                            ...emptyState,
                            projects: responseRows(projRes),
                            expenseCategories: responseRows(catRes),
                        });
                    }
                })
                .catch((err: unknown) => { if (current) setRelatedError(errorMessage(err)); });
        } else {
            setRelatedRows(emptyState);
        }

        return () => { current = false; };
    }, [resource]);

    const loadRows = useCallback(async () => {
        if (!definition) return;
        setLoading(true);
        setError("");
        try {
            const statusKey = resource === "departments" ? "is_active" : "status";
            const response = await axiosInstance.get(endpoint, { params: { per_page: perPage, page, search: search || undefined, [statusKey]: statusFilter || undefined, position_id: resource === "employees" ? designationFilter || undefined : undefined } });
            const resultRows = Array.isArray(response.data?.data) ? response.data.data : [];
            setRows(resultRows);
            setTotalRows(Number(response.data?.total ?? resultRows.length));
        } catch (requestError) {
            setError(errorMessage(requestError));
        } finally {
            setLoading(false);
        }
    }, [definition, endpoint, search, page, perPage, resource, statusFilter, designationFilter]);

    useEffect(() => {
        void loadRows();
    }, [loadRows]);
    useEffect(() => { setPage(1); }, [search, perPage, statusFilter, designationFilter]);

    if (!definition) return <section className="card"><h1>Unknown construction module</h1></section>;

    const singularTitle = definition.title.replace(/ies$/, "y").replace(/s$/, "");
    const formFields = definition.fields.map((field) => {
        if ((resource === "employees" || resource === "positions") && field.key === "department_id") {
            return { ...field, options: [{ label: "Select department", value: "" }, ...relatedRows.departments.map((row) => ({ label: String(row.name ?? ""), value: String(row.id) }))] };
        }
        if (resource === "employees" && field.key === "position_id") {
            return { ...field, options: [{ label: "Select designation", value: "" }, ...relatedRows.positions.map((row) => ({ label: String(row.title ?? ""), value: String(row.id) }))] };
        }
        if (resource === "materials" && field.key === "material_category_id") {
            return { ...field, options: [{ label: "Select category", value: "" }, ...relatedRows.materialCategories.map((row) => ({ label: `${row.code ? `${row.code} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) }))] };
        }
        if ((resource === "warehouses" || resource === "construction-expenses") && field.key === "project_id") {
            return { ...field, options: [{ label: "Select project", value: "" }, ...relatedRows.projects.map((row) => ({ label: `${row.reference ? `${row.reference} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) }))] };
        }
        if (resource === "construction-expenses" && field.key === "expense_category_id") {
            return { ...field, options: [{ label: "Select expense category", value: "" }, ...relatedRows.expenseCategories.map((row) => ({ label: `${row.code ? `${row.code} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) }))] };
        }
        return field;
    });

    const supportsImage = ["employees", "departments", "customers", "suppliers", "subcontractors", "equipment", "materials", "warehouses"].includes(resource);
    const moduleVisualKey = resolveResourceVisualKey(resource);
    const fallbackImageSrc = moduleVisualKey ? MODULE_VISUALS[moduleVisualKey].src : MODULE_VISUALS.projects.src;

    const openCreate = () => {
        setEditingId(null);
        setForm(emptyForm(formFields));
        setImageUpload({ preview: "", file: null, removed: false });
        setFormOpen(true);
        setError("");
    };

    const openEdit = (row: Record<string, unknown>) => {
        setEditingId(Number(row.id));
        setForm(Object.fromEntries(formFields.map((field) => {
            const value = row[field.key];
            return [field.key, field.type === "checkbox" ? Boolean(value) : value == null ? "" : String(value)];
        })));
        const existingPhoto = row.avatar_url ?? row.photo_url ?? row.image_url ?? row.profile_image ?? row.cover_image_url;
        setImageUpload({
            preview: typeof existingPhoto === "string" ? existingPhoto : "",
            file: null,
            removed: false,
        });
        setFormOpen(true);
        setError("");
    };

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSaving(true);
        setError("");
        const payload: Record<string, unknown> = Object.fromEntries(Object.entries(form).map(([key, value]) => {
            const field = formFields.find((item) => item.key === key);
            if (field?.type === "select" && key.endsWith("_id")) {
                return [key, value === "" ? null : Number(value)];
            }
            return [key, field?.type === "number" ? (value === "" ? null : Number(value)) : value === "" ? null : value];
        }));
        if (resource === "employees" && editingId === null && activeUser?.id) {
            payload.user_id = activeUser.id;
        }
        try {
            let savedId = editingId;
            if (editingId === null) {
                const res = await axiosInstance.post(endpoint, payload);
                const createdId = Number(res?.data?.data?.id);
                if (Number.isFinite(createdId) && createdId > 0) savedId = createdId;
            } else {
                await axiosInstance.patch(`${endpoint}/${editingId}`, payload);
            }
            if (supportsImage && savedId !== null) {
                if (imageUpload.file) {
                    const imgForm = new FormData();
                    imgForm.append("image", imageUpload.file);
                    await axiosInstance.post(`${endpoint}/${savedId}/image`, imgForm, {
                        headers: { "Content-Type": "multipart/form-data" },
                    });
                } else if (imageUpload.removed) {
                    await axiosInstance.delete(`${endpoint}/${savedId}/image`);
                }
            }
            setFormOpen(false);
            await loadRows();
        } catch (requestError) {
            setError(errorMessage(requestError));
        } finally {
            setSaving(false);
        }
    };

    const archive = async () => {
        if (!archiveTarget) return;
        setArchiving(true);
        setArchiveError("");
        try {
            await axiosInstance.delete(`${endpoint}/${Number(archiveTarget.id)}`);
            setArchiveTarget(null);
            await loadRows();
        } catch (requestError) {
            setArchiveError(errorMessage(requestError));
        } finally {
            setArchiving(false);
        }
    };

    const totalPages = Math.max(1, Math.ceil(totalRows / perPage));
    const visibleRows = rows;
    const deleteResource = resource === "construction-expenses"
        ? "construction expenses"
        : resource.replaceAll("-", " ");
    const canDelete = hasPermission(`delete ${deleteResource}`);
    const isEmployees = resource === "employees";
    const isDepartments = resource === "departments";
    const rowPhoto = (row: ResourceRow): string | null => {
        const candidate = row.avatar_url ?? row.photo_url ?? row.image_url ?? row.profile_image ?? row.cover_image_url;
        return typeof candidate === "string" && candidate.trim() ? candidate : null;
    };
    const baseColumns = isEmployees
        ? ["employee_no", "first_name", "position_id", "email", "phone", "department_id", "status"]
        : isDepartments
            ? ["name", "head", "members", "total_members", "created_at", "is_active"]
            : definition.columns;
    const columns = supportsImage ? ["image_url", ...baseColumns] : baseColumns;
    const positionNames = new Map(relatedRows.positions.map((row) => [Number(row.id), String(row.title ?? "")]));
    const departmentNames = new Map(relatedRows.departments.map((row) => [Number(row.id), String(row.name ?? "")]));
    const projectNames = new Map(relatedRows.projects.map((row) => [Number(row.id), String(row.name ?? "")]));
    const employeeName = (row: ResourceRow) => `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
    const departmentEmployees = (row: ResourceRow) => relatedRows.employees.filter((employee) => Number(employee.department_id) === Number(row.id));
    const departmentHead = (row: ResourceRow) => {
        const members = departmentEmployees(row);
        return members.find((employee) => /manager|maareeye/i.test(positionNames.get(Number(employee.position_id)) ?? "")) ?? members[0];
    };
    const employeeStats = {
        total: relatedRows.employees.length,
        active: relatedRows.employees.filter((row) => row.status === "active").length,
        inactive: relatedRows.employees.filter((row) => row.status === "inactive" || row.status === "terminated").length,
        newJoiners: relatedRows.employees.filter((row) => {
            if (typeof row.hire_date !== "string") return false;
            const joined = new Date(row.hire_date).getTime();
            return Number.isFinite(joined) && joined >= Date.now() - 30 * 24 * 60 * 60 * 1000;
        }).length,
    };
    const employeeColumns = ["employee_no", "first_name", "position_id", "email", "phone", "department_id", "status"];
    const departmentColumns = ["name", "head", "members", "total_members", "created_at", "is_active"];
    const columnLabel = (column: string) => ({
        image_url: "Image",
        employee_no: "ID",
        first_name: "Employee",
        position_id: isEmployees ? "Designation" : "Position",
        department_id: "Department",
        project_id: "Project",
        head: "HOD",
        members: "Members",
        total_members: "Total Members",
        created_at: "Created On",
        is_active: "Status",
    }[column] ?? column.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()));
    const departmentMemberNames = (row: ResourceRow) => departmentEmployees(row).map(employeeName).filter(Boolean);
    const isActiveValue = (value: unknown) => value === true || value === 1 || value === "1";
    const toggleRow = (id: number) => setSelected(current => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const toggleVisible = () => setSelected(current => {
        const next = new Set(current);
        const allSelected = visibleRows.length > 0 && visibleRows.every(row => next.has(Number(row.id)));
        visibleRows.forEach(row => allSelected ? next.delete(Number(row.id)) : next.add(Number(row.id)));
        return next;
    });
    const csvValue = (row: ResourceRow, column: string): string => {
        if (isEmployees && column === "first_name") return employeeName(row);
        if (isEmployees && column === "position_id") return positionNames.get(Number(row.position_id)) ?? "";
        if (isEmployees && column === "department_id") return departmentNames.get(Number(row.department_id)) ?? "";
        if (isDepartments && column === "head") {
            const head = departmentHead(row);
            return head ? employeeName(head) : "";
        }
        if (isDepartments && column === "members") return departmentMemberNames(row).join(", ");
        if (isDepartments && column === "total_members") return String(departmentEmployees(row).length);
        return String(row[column] ?? "");
    };
    const exportCsv = () => {
        const exportColumns = isEmployees ? employeeColumns : isDepartments ? departmentColumns : definition.columns;
        const csv = [exportColumns.map(columnLabel).join(","), ...rows.map(row => exportColumns.map(key => `"${csvValue(row, key).replaceAll('"', '""')}"`).join(","))].join("\r\n");
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `${resource}.csv`;
        anchor.click();
        URL.revokeObjectURL(url);
    };
    const formatCell = (row: Record<string, unknown>, column: string) => {
        if (column === "image_url") {
            const label = isEmployees ? employeeName(row) : String(row.name ?? definition.title);
            const isPerson = ["employees", "customers", "suppliers", "subcontractors"].includes(resource);
            return isPerson
                ? <Avatar name={label || "User"} photo={rowPhoto(row)} size="sm" />
                : <RecordThumbnail src={rowPhoto(row)} fallbackSrc={fallbackImageSrc} alt={label} />;
        }
        if (isEmployees && column === "first_name") {
            const name = employeeName(row);
            return <div className="userimgname construction-person"><Avatar name={name} photo={rowPhoto(row)}/><b>{name || "—"}</b></div>;
        }
        if (isEmployees && column === "employee_no") return <span className="record-id">{String(row[column] ?? "—")}</span>;
        if (isEmployees && column === "position_id") return positionNames.get(Number(row.position_id)) || "—";
        if (column === "department_id") return departmentNames.get(Number(row.department_id)) || "—";
        if (column === "project_id") return projectNames.get(Number(row.project_id)) || "—";
        if ((resource === "customers" || resource === "suppliers" || resource === "subcontractors") && column === "name") {
            const name = String(row[column] ?? "");
            return <div className="userimgname construction-person"><Avatar name={name || "Client"} photo={rowPhoto(row)}/><b>{name || "—"}</b></div>;
        }
        if (isDepartments && column === "name") {
            const name = String(row[column] ?? "");
            return <div className="userimgname construction-person"><RecordThumbnail src={rowPhoto(row)} fallbackSrc={MODULE_VISUALS.departments.src} alt={name || "Department"}/><b>{name || "—"}</b></div>;
        }
        if (resource === "equipment" && column === "name") {
            const name = String(row[column] ?? "");
            return <div className="userimgname construction-person"><RecordThumbnail src={rowPhoto(row)} fallbackSrc={MODULE_VISUALS.assets.src} alt={name || "Equipment"}/><b>{name || "—"}</b></div>;
        }
        if ((resource === "materials" || resource === "material-categories" || resource === "warehouses") && column === "name") {
            const name = String(row[column] ?? "");
            return <div className="userimgname construction-person"><RecordThumbnail src={rowPhoto(row)} fallbackSrc={MODULE_VISUALS.inventory.src} alt={name || "Inventory"}/><b>{name || "—"}</b></div>;
        }
        if (isDepartments && column === "head") {
            const head = departmentHead(row);
            return head
                ? <div className="userimgname construction-person"><Avatar name={employeeName(head)} photo={rowPhoto(head)}/><b>{employeeName(head)}</b></div>
                : "—";
        }
        if (isDepartments && column === "members") {
            const members = departmentEmployees(row);
            return <div className="department-member-stack">{members.slice(0, 4).map((member) => <Avatar key={String(member.id)} name={employeeName(member)} photo={rowPhoto(member)} size="sm"/>)}{members.length > 4 && <span className="department-member-more">+{members.length - 4}</span>}</div>;
        }
        if (isDepartments && column === "total_members") return String(departmentEmployees(row).length).padStart(2, "0");
        if (column === "status" || column === "is_active") {
            const active = column === "is_active" ? isActiveValue(row[column]) : String(row[column]).toLowerCase() === "active";
            const label = column === "is_active" ? (active ? "Active" : "Inactive") : String(row[column] ?? "—").replaceAll("_", " ");
            const statusClass = active ? "" : row.status === "on_leave" ? "pending" : "inactive";
            return <span className={`status-pill ${statusClass}`}><i/> {label}</span>;
        }
        if (column === "created_at" || column.endsWith("_date")) {
            const date = row[column] ? new Date(String(row[column])) : null;
            return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—";
        }
        return row[column] == null || row[column] === "" ? "—" : String(row[column]);
    };

    return (
        <section className="construction-page construction-page--flat">
            <header className="construction-page__header">
                <div>
                    <h1>{definition.title}</h1>
                    <p>{definition.description || `Manage your ${definition.title.toLowerCase()}`}</p>
                </div>
                <div className="construction-page__header-actions">
                    {(isEmployees || isDepartments) && <div className="construction-view-toggle" aria-label="Choose layout">
                        <button type="button" className={`construction-tool-button ${displayMode === "list" ? "active" : ""}`} title="List view" aria-label="List view" onClick={() => setDisplayMode("list")}><Icon name="menu" size={16}/></button>
                        <button type="button" className={`construction-tool-button ${displayMode === "grid" ? "active" : ""}`} title="Grid view" aria-label="Grid view" onClick={() => setDisplayMode("grid")}><Icon name="dashboard" size={16}/></button>
                    </div>}
                    <ul className="table-top-head construction-table-actions">
                        <li><button type="button" title="Print or save as PDF" aria-label="Print or save as PDF" onClick={() => window.print()}><img src="/assets/img/icons/pdf.svg" alt=""/></button></li>
                        <li><button type="button" title="Export CSV for Excel" aria-label="Export CSV for Excel" onClick={exportCsv}><img src="/assets/img/icons/excel.svg" alt=""/></button></li>
                        <li><button type="button" title="Refresh records" aria-label="Refresh records" onClick={() => void loadRows()}><Icon name="refresh" size={16}/></button></li>
                    </ul>
                    <button type="button" className="btn btn-primary construction-add-button" onClick={openCreate}><Icon name="plus" size={16}/> Add {singularTitle}</button>
                </div>
            </header>

            {GROUP_TABS[resource] && (
                <nav className="module-tabs" aria-label="Module sections" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
                    {GROUP_TABS[resource].filter(tab => !tab.permission || hasPermission(tab.permission)).map((tab) => (
                        <NavLink
                            key={tab.path}
                            to={tab.path}
                            className={({ isActive }) => (isActive ? "active" : "")}
                        >
                            <Icon name={tab.icon} size={15} />
                            <span>{tab.label}</span>
                        </NavLink>
                    ))}
                </nav>
            )}

            {isEmployees && <div className="employee-summary">
                <article className="employee-summary-card employee-summary-card--total"><span>Total Employee</span><strong>{employeeStats.total}</strong><Icon name="users" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--active"><span>Active</span><strong>{employeeStats.active}</strong><Icon name="user" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--inactive"><span>Inactive</span><strong>{employeeStats.inactive}</strong><Icon name="user" size={22}/></article>
                <article className="employee-summary-card employee-summary-card--new"><span>New Joiners</span><strong>{employeeStats.newJoiners}</strong><Icon name="user" size={22}/></article>
            </div>}

            <div className="construction-data-card panel construction-table-panel data-table template-datatable">
            <div className="construction-page__toolbar dt-toolbar">
                <label className="construction-page__search table-search"><input aria-label="Search records" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={event => { if (event.key === "Enter") void loadRows(); }} placeholder="Search"/>{search && <button type="button" className="dt-clear" onClick={() => setSearch("")} aria-label="Clear search"><Icon name="close" size={12}/></button>}</label>
                <div className="construction-page__filters table-tools filter-inline">
                    {isEmployees && <select aria-label="Filter by designation" value={designationFilter} onChange={event => setDesignationFilter(event.target.value)}><option value="">All designations</option>{relatedRows.positions.map(position => <option key={String(position.id)} value={String(position.id)}>{String(position.title ?? "")}</option>)}</select>}
                    {(isEmployees || isDepartments) && <select aria-label={`Filter ${definition.title.toLowerCase()} by status`} value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">All statuses</option>{isEmployees ? <><option value="active">Active</option><option value="inactive">Inactive</option><option value="on_leave">On leave</option><option value="terminated">Terminated</option></> : <><option value="1">Active</option><option value="0">Inactive</option></>}</select>}
                </div>
            </div>

            {(error || relatedError) && <div role="alert" className="alert alert-danger">{error || relatedError}</div>}
            {loading ? (
                <div className="table-loading-center" role="status" aria-live="polite">
                    <span className="table-loading-spinner" aria-hidden="true" />
                    <b>Loading {definition.title.toLowerCase()}…</b>
                    <span>Please wait while we fetch the latest records.</span>
                </div>
            ) : (isEmployees || isDepartments) && displayMode === "grid" ? (
                <div className={isEmployees ? "people-card-grid employee-card-grid" : "people-card-grid department-card-grid"}>
                    {visibleRows.map((row) => {
                        if (isEmployees) {
                            const name = employeeName(row);
                            const position = positionNames.get(Number(row.position_id)) || "—";
                            const department = departmentNames.get(Number(row.department_id)) || "—";
                            return <article className="people-demo-card employee-demo-card" key={String(row.id)}>
                                <label className="people-card-check"><input type="checkbox" checked={selected.has(Number(row.id))} onChange={() => toggleRow(Number(row.id))} aria-label={`Select ${name}`}/></label>
                                <details className="people-card-menu"><summary aria-label={`Actions for ${name}`}><Icon name="more" size={18}/></summary><div>
                                    <button type="button" onClick={() => navigate(`/construction/${resource}/${row.id}`)}><Icon name="eye" size={14}/> View</button>
                                    <button type="button" onClick={() => openEdit(row)}><Icon name="edit" size={14}/> Edit</button>
                                    {canDelete && <button type="button" onClick={() => { setArchiveTarget(row); setArchiveError(""); }}><Icon name="delete" size={14}/> Delete</button>}
                                </div></details>
                                <Avatar name={name} photo={rowPhoto(row)} size="xl"/>
                                <span className="employee-card-id">EMP ID : {String(row.employee_no ?? "—")}</span>
                                <strong>{name || "—"}</strong>
                                <span className="employee-card-designation">{position}</span>
                                <div className="employee-card-meta"><div><b>Joined</b><span>{row.hire_date ? new Date(String(row.hire_date)).toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }) : "—"}</span></div><div><b>Department</b><span>{department}</span></div></div>
                                <span className={`status-pill ${row.status === "active" ? "" : row.status === "on_leave" ? "pending" : "inactive"}`}><i/> {String(row.status ?? "—").replaceAll("_", " ")}</span>
                            </article>;
                        }

                        const head = departmentHead(row);
                        const members = departmentEmployees(row);
                        return <article className="people-demo-card department-demo-card" key={String(row.id)}>
                            <label className="people-card-check"><input type="checkbox" checked={selected.has(Number(row.id))} onChange={() => toggleRow(Number(row.id))} aria-label={`Select ${String(row.name ?? "department")}`}/></label>
                            <span className="department-card-code">{String(row.code ?? "")}</span>
                            <strong>{String(row.name ?? "—")}</strong>
                            <div className="department-card-head">{head ? <><Avatar name={employeeName(head)} size="sm"/><span><b>{employeeName(head)}</b><small>Head of department</small></span></> : "No department head assigned"}</div>
                            <div className="department-card-meta"><span>{members.length} members</span><span>{isActiveValue(row.is_active) ? "Active" : "Inactive"}</span></div>
                            <div className="department-card-actions">
                                <button type="button" className="department-card-edit" onClick={() => openEdit(row)}><Icon name="edit" size={14}/> Edit department</button>
                                {canDelete && <button type="button" className="department-card-edit danger" onClick={() => { setArchiveTarget(row); setArchiveError(""); }}><Icon name="delete" size={14}/> Delete</button>}
                            </div>
                        </article>;
                    })}
                    {!visibleRows.length && <div className="construction-empty"><Icon name="search" size={22}/><b>No {definition.title.toLowerCase()} found</b><span>Try another search or add a record to get started.</span></div>}
                </div>
            ) : (
                <div className="table-wrap">
                    <table className="table">
                        <thead><tr><th className="construction-check-column"><input type="checkbox" aria-label="Select all rows on page" checked={visibleRows.length > 0 && visibleRows.every(row => selected.has(Number(row.id)))} onChange={toggleVisible}/></th>{columns.map((column) => <th key={column}>{columnLabel(column)}</th>)}<th className="construction-actions-heading">Actions</th></tr></thead>
                        <tbody>
                            {visibleRows.map((row) => (
                                <tr key={String(row.id)}>
                                    <td className="construction-check-column"><input type="checkbox" aria-label={`Select row ${row.id}`} checked={selected.has(Number(row.id))} onChange={() => toggleRow(Number(row.id))}/></td>
                                    {columns.map((column) => <td key={column}>{formatCell(row, column)}</td>)}
                                    <td><div className="row-actions construction-row-actions">
                                        {["employees", "customers", "suppliers", "materials"].includes(resource) ? (
                                            <button type="button" title={`View ${singularTitle.toLowerCase()}`} aria-label={`View ${singularTitle.toLowerCase()}`} onClick={() => navigate(`/construction/${resource}/${row.id}`)}><Icon name="eye" size={15}/></button>
                                        ) : (
                                            <button type="button" title={`View ${singularTitle.toLowerCase()}`} aria-label={`View ${singularTitle.toLowerCase()}`} onClick={() => setViewTarget(row)}><Icon name="eye" size={15}/></button>
                                        )}
                                        <button type="button" title="Edit record" aria-label="Edit record" onClick={() => openEdit(row)}><Icon name="edit" size={15}/></button>
                                        {canDelete && <button type="button" className="danger" title="Delete record" aria-label="Delete record" onClick={() => { setArchiveTarget(row); setArchiveError(""); }}><Icon name="delete" size={15}/></button>}
                                    </div></td>
                                </tr>
                            ))}
                            {!rows.length && <tr><td className="construction-empty" colSpan={columns.length + 2}><Icon name="search" size={22}/><b>No {definition.title.toLowerCase()} found</b><span>Try another search or add a record to get started.</span></td></tr>}
                        </tbody>
                    </table>
                </div>
            )}
            <footer className="construction-page__pagination datatable-footer"><div>Row Per Page <select aria-label="Rows per page" value={perPage} onChange={event => setPerPage(Number(event.target.value))}>{[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}</select> Entries <span className="dt-range">{totalRows ? `${(page - 1) * perPage + 1}–${Math.min(page * perPage, totalRows)} / ${totalRows}` : "0 / 0"}</span></div><div className="construction-page__pages circle-pagination dt-pages"><button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(value => value - 1)}>‹</button><b>{page}</b><button type="button" aria-label="Next page" disabled={page >= totalPages} onClick={() => setPage(value => value + 1)}>›</button></div></footer>
            </div>

            <Modal
                open={formOpen}
                title={`${editingId === null ? "Add" : "Edit"} ${singularTitle}`}
                onClose={() => setFormOpen(false)}
                size={formFields.length > 6 ? "wide" : "normal"}
                footer={<>
                    <button type="button" className="btn btn-cancel" onClick={() => setFormOpen(false)}>Cancel</button>
                    <button type="submit" form="construction-resource-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : editingId === null ? `Add ${singularTitle}` : "Save changes"}</button>
                </>}
            >
                <form id="construction-resource-form" className="clean-form form-grid construction-resource-form" onSubmit={save}>
                    {supportsImage && (
                        <ImageUploadField
                            label={`${singularTitle} Image`}
                            value={imageUpload}
                            fallbackSrc={fallbackImageSrc}
                            onChange={setImageUpload}
                        />
                    )}
                    {formFields.map((field) => {
                        const isLongText = ["description", "notes", "address"].includes(field.key);
                        const placeholder = placeholderForField(field);
                        return <label className={`field${isLongText ? " full" : ""}${field.type === "checkbox" ? " checkbox-field" : ""}`} key={field.key}>
                            <span>{field.label}{field.required && <i>*</i>}</span>
                            {field.type === "checkbox" ? (
                                <input type="checkbox" checked={Boolean(form[field.key])} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.checked }))} />
                            ) : field.type === "select" ? (
                                <SearchSelect
                                    value={String(form[field.key] ?? "")}
                                    choices={field.options || []}
                                    onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
                                    placeholder={`Select ${field.label.toLowerCase()}`}
                                />
                            ) : field.type === "date" ? (
                                <DatePicker
                                    value={String(form[field.key] ?? "")}
                                    onChange={(value) => setForm((current) => ({ ...current, [field.key]: value }))}
                                    placeholder={placeholder}
                                    ariaLabel={field.label}
                                />
                            ) : isLongText ? (
                                <textarea required={field.required} value={String(form[field.key] ?? "")} onChange={event => setForm(current => ({ ...current, [field.key]: event.target.value }))} placeholder={placeholder} rows={3}/>
                            ) : (
                                <input
                                    type={field.type || "text"}
                                    required={field.required}
                                    step={field.type === "number" ? "any" : undefined}
                                    value={String(form[field.key] ?? "")}
                                    onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))}
                                    placeholder={placeholder}
                                />
                            )}
                        </label>;
                    })}
                    {error && <div role="alert" className="alert alert-danger">{error}</div>}
                </form>
            </Modal>
            <Modal
                open={!!viewTarget}
                title={`${singularTitle} Information`}
                onClose={() => setViewTarget(null)}
                size="wide"
                footer={<>
                    {["cash-accounts", "bank-accounts", "fiscal-periods", "chart-of-accounts"].includes(resource) && (
                        <button type="button" className="btn btn-light" onClick={() => { setViewTarget(null); navigate("/construction/reports"); }}>
                            <Icon name="file" size={14} /> Open Financial Reports
                        </button>
                    )}
                    <button type="button" className="btn btn-primary" onClick={() => setViewTarget(null)}>Close</button>
                </>}
            >
                {viewTarget && (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "0.9rem" }}>
                        {Object.entries(viewTarget)
                            .filter(([key]) => !["company_id", "deleted_at", "image_url"].includes(key))
                            .map(([key, value]) => (
                                <div key={key} style={{ padding: "0.75rem 0.9rem", borderRadius: "10px", border: "1px solid var(--line, #e2e8f0)", background: "var(--surface-2, #f8fafc)" }}>
                                    <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted, #64748b)", marginBottom: "0.25rem" }}>
                                        {columnLabel(key)}
                                    </div>
                                    <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink, #0f172a)", wordBreak: "break-word" }}>
                                        {formatCell(viewTarget, key) || String(value ?? "—")}
                                    </div>
                                </div>
                            ))}
                    </div>
                )}
            </Modal>
            <Modal
                open={!!archiveTarget}
                title={`Delete ${singularTitle}`}
                subtitle={`Are you sure you want to delete this ${singularTitle.toLowerCase()}? It will be retained for audit history.`}
                variant="confirm"
                onClose={() => { if (!archiving) setArchiveTarget(null); }}
                footer={<>
                    <button type="button" className="btn btn-cancel" onClick={() => setArchiveTarget(null)} disabled={archiving}>Cancel</button>
                    <button type="button" className="btn btn-primary" onClick={() => void archive()} disabled={archiving}>{archiving ? "Deleting…" : "Yes, Delete"}</button>
                </>}
            >
                {archiveError && <div role="alert" className="alert alert-danger">{archiveError}</div>}
            </Modal>
        </section>
    );
};

export default ConstructionResourcePage;
