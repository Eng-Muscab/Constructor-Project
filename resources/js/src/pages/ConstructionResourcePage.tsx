import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import axiosInstance from "../utils/axios";
import Avatar from "../components/Avatar";
import DatePicker, { isoDate } from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import Modal from "../components/Modal";
import ModuleTabs, { ACCOUNTS_TABS, type ModuleTab } from "../components/ModuleTabs";
import { MODULE_VISUALS, RecordThumbnail } from "../components/ModuleVisual";
import PayModal, { type PaymentFields } from "../components/PayModal";
import SearchSelect from "../components/SearchSelect";
import TableEntries from "../components/TableEntries";
import AppLoader from "../components/AppLoader";
import DeleteDialog from "../components/DeleteDialog";
import TablePages from "../components/TablePages";
import { dateText } from "../lib/dates";
import TableFilters, { ACTIVE_OPTIONS, type FilterOption, type FilterSelect, type FilterValues } from "../components/TableFilters";
import { WhoCell } from "../components/whoColumn";
import { usePaymentMethods } from "../hooks/usePaymentMethods";
import { usePermission } from "../hooks/usePermission";
import { currencySign, money } from "../lib/constructionFigures";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { useDebounced } from "../hooks/useDebounced";
import { loadAllRecords } from "../services/constructionOverview";
import { currencyChoices } from "../utils/currencies";
import { METHOD_TYPES, methodTypeLabel } from "../utils/paymentMethods";
import { SALARY_TYPES, salaryTypeLabel } from "../utils/salaries";
import "./construction-resource-people.css";

type Field = {
    key: string;
    label: string;
    type?: "text" | "number" | "date" | "email" | "checkbox" | "select";
    required?: boolean;
    placeholder?: string;
    options?: { label: string; value: string; image?: string }[];
    /** New records start with today's date. */
    defaultToday?: boolean;
    /** Keep a long text field to one column so two fit on a row. */
    half?: boolean;
};

const placeholderForField = (field: Field): string => {
    if (field.placeholder) return field.placeholder;
    const k = field.key.toLowerCase();
    const l = field.label.toLowerCase();
    if (k === "full_name") return "e.g. Ahmed Hassan Ali";
    if (k === "unit") return "e.g. Bag, Ton, Piece";
    if (k === "account_type") return "asset, liability, equity, revenue, or expense";
    if (k === "normal_balance") return "debit or credit";
    if (k === "bank_name") return "e.g. Premier Bank";
    if (k === "account_name") return "e.g. Main Operating Account";
    if (k === "account_number") return "e.g. 0012345678";
    if (k === "registration_no") return "e.g. REG-10293";
    if (k === "serial_no") return "e.g. SN-88412";
    if (k === "location") return "e.g. Mogadishu — Hodan";
    if (k === "contact_name") return "e.g. Mohamed Ali";
    if (k === "category") return "e.g. Heavy Machinery";
    if (k === "title") return "e.g. Site Engineer";
    if (field.type === "email" || k === "email") return "e.g. name@company.com";
    if (k === "phone" || k === "contact_phone") return "e.g. +252 61 234 5678";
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

const EMPLOYEE_COLUMNS = ["employee_no", "first_name", "phone", "department_id", "position_id", "salary_type", "salary_amount", "hire_date", "status"];
const SALARY_COLUMNS = ["salary_type", "salary_amount"];
const DEPARTMENT_COLUMNS = ["name", "head", "members", "total_members", "created_at", "is_active"];
// Everything else gets its code, reference or number from the server.
const WITHOUT_CODE = ["positions", "fiscal-periods", "payroll-periods"];

const CUSTOMER_TYPES = [{ label: "Company", value: "company" }, { label: "Person", value: "person" }];
/** The expense category choice that lets the user type a new category, which is saved with the expense. */
const OTHER_CATEGORY = "__other__";

const RESOURCES: Record<string, ResourceDefinition> = {
    departments: { title: "Departments", fields: [{ key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["name", "code", "is_active", "created_at"] },
    projects: { title: "Projects", fields: [{ key: "name", label: "Project name", required: true }, { key: "location", label: "Location" }, { key: "planned_start_date", label: "Planned start", type: "date" }, { key: "planned_end_date", label: "Planned end", type: "date" }, { key: "contract_amount", label: "Contract amount", type: "number" }, { key: "currency_code", label: "Currency", type: "select" }, { key: "manager_user_id", label: "Manager user ID", type: "number" }, { key: "description", label: "Description" }], columns: ["reference", "name", "client_name", "status", "planned_start_date"], archive: true },
    "work-categories": { title: "Work categories", fields: [{ key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "material-categories": { title: "Material categories", fields: [{ key: "name", label: "Name", required: true }, { key: "description", label: "Description" }], columns: ["code", "name"] },
    materials: { title: "Materials", fields: [{ key: "name", label: "Name", required: true }, { key: "unit", label: "Unit", required: true }, { key: "material_category_id", label: "Category", type: "select" }, { key: "reorder_level", label: "Reorder level", type: "number" }, { key: "default_unit_cost", label: "Default unit cost", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "unit", "reorder_level", "is_active"], archive: true },
    positions: { title: "Titles", fields: [{ key: "title", label: "Title", required: true }, { key: "department_id", label: "Department", type: "select" }, { key: "description", label: "Description" }], columns: ["title", "department_id"] },
    employees: { title: "Employees", description: "Manage your employees", fields: [{ key: "full_name", label: "Full name", required: true }, { key: "phone", label: "Phone", required: true }, { key: "department_id", label: "Department", type: "select", required: true }, { key: "position_id", label: "Title", type: "select" }, { key: "salary_type", label: "Salary type", type: "select", required: true, options: [{ label: "Select salary type", value: "" }, ...SALARY_TYPES] }, { key: "salary_amount", label: "Salary ($)", type: "number", required: true, placeholder: "e.g. 300" }, { key: "hire_date", label: "Hire date", type: "date", required: true, defaultToday: true }, { key: "status", label: "Status", type: "select", options: [{ label: "Active", value: "active" }, { label: "Inactive", value: "inactive" }, { label: "On leave", value: "on_leave" }, { label: "Terminated", value: "terminated" }] }], columns: EMPLOYEE_COLUMNS, archive: true },
    suppliers: { title: "Suppliers", fields: [{ key: "name", label: "Name", required: true }, { key: "phone", label: "Phone", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "address", label: "Address", half: true }, { key: "notes", label: "Notes", half: true }], columns: ["supplier_code", "name", "contact_name", "phone", "status"], archive: true },
    customers: { title: "Customers", fields: [{ key: "customer_type", label: "Customer type", type: "select", required: true, options: CUSTOMER_TYPES }, { key: "name", label: "Full name", required: true }, { key: "phone", label: "Phone", required: true }, { key: "contact_name", label: "Contact name", required: true }, { key: "contact_phone", label: "Contact phone", required: true }, { key: "register_date", label: "Register date", type: "date", required: true, defaultToday: true }], columns: ["customer_code", "name", "customer_type", "phone", "contact_name", "contact_phone", "register_date"], archive: true },
    warehouses: { title: "Warehouses", fields: [{ key: "name", label: "Name", required: true }, { key: "project_id", label: "Project", type: "select" }, { key: "location", label: "Location" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "project_id", "location", "is_active"] },
    equipment: { title: "Equipment", fields: [{ key: "name", label: "Name", required: true }, { key: "category", label: "Category" }, { key: "serial_no", label: "Serial number" }, { key: "purchase_date", label: "Purchase date", type: "date" }, { key: "purchase_cost", label: "Purchase cost", type: "number" }, { key: "notes", label: "Notes" }], columns: ["asset_no", "name", "category", "status"], archive: true },
    subcontractors: { title: "Subcontractors", fields: [{ key: "name", label: "Name", required: true }, { key: "contact_name", label: "Contact" }, { key: "email", label: "Email", type: "email" }, { key: "phone", label: "Phone" }, { key: "registration_no", label: "Registration number" }], columns: ["code", "name", "contact_name", "phone", "status"] },
    "payment-methods": { title: "Payment Methods", description: "The ways your company pays and gets paid", fields: [{ key: "name", label: "Name", required: true, placeholder: "e.g. EVC Plus" }, { key: "method_type", label: "Type", type: "select", required: true, options: METHOD_TYPES }, { key: "account_number", label: "Account or phone number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "method_type", "account_number", "is_active"], archive: true },
    "chart-of-accounts": { title: "Chart of accounts", fields: [{ key: "name", label: "Name", required: true }, { key: "account_type", label: "Type", required: true }, { key: "normal_balance", label: "Normal balance" }, { key: "is_control_account", label: "Control account", type: "checkbox" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "account_type", "normal_balance"] },
    "cash-accounts": { title: "Cash accounts", fields: [{ key: "name", label: "Name", required: true }, { key: "currency_code", label: "Currency", type: "select" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "currency_code", "opening_balance", "is_active"] },
    "bank-accounts": { title: "Bank accounts", fields: [{ key: "bank_name", label: "Bank", required: true }, { key: "account_name", label: "Account name", required: true }, { key: "account_number", label: "Account number" }, { key: "currency_code", label: "Currency", type: "select" }, { key: "opening_balance", label: "Opening balance", type: "number" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "bank_name", "account_name", "account_number"] },
    "expense-categories": { title: "Expense categories", fields: [{ key: "name", label: "Name", required: true }, { key: "description", label: "Description" }, { key: "is_active", label: "Active", type: "checkbox" }], columns: ["code", "name", "is_active"] },
    "construction-expenses": { title: "Project expenses", fields: [{ key: "description", label: "Description", required: true }, { key: "project_id", label: "Project", type: "select" }, { key: "project_section_id", label: "Project section", type: "select" }, { key: "expense_category_id", label: "Expense category", type: "select", required: true }, { key: "amount", label: "Amount", type: "number", required: true }, { key: "currency_code", label: "Currency", type: "select" }, { key: "expense_date", label: "Expense date", type: "date", required: true }], columns: ["expense_no", "description", "project_id", "amount", "expense_date", "status"] },
    revenues: { title: "Revenues", description: "Money received from customers for their projects", fields: [{ key: "project_id", label: "Project", type: "select", required: true }, { key: "revenue_date", label: "Date received", type: "date", required: true, defaultToday: true }, { key: "amount", label: "Amount", type: "number", required: true }, { key: "currency_code", label: "Currency", type: "select" }, { key: "payment_method_id", label: "Payment method", type: "select", required: true }, { key: "notes", label: "Notes" }], columns: ["revenue_no", "project_id", "client_name", "amount", "payment_method", "revenue_date"], archive: true },
    "fiscal-periods": { title: "Fiscal periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }], columns: ["name", "start_date", "end_date", "status"] },
    "payroll-periods": { title: "Payroll periods", fields: [{ key: "name", label: "Name", required: true }, { key: "start_date", label: "Start date", type: "date", required: true }, { key: "end_date", label: "End date", type: "date", required: true }, { key: "payment_date", label: "Payment date", type: "date" }], columns: ["name", "start_date", "end_date", "status"] },
};

/** What the date filter goes by; other lists go by the day the record was added. */
const DATE_LABELS: Record<string, string> = {
    employees: "Hire date",
    customers: "Register date",
    equipment: "Purchase date",
    "construction-expenses": "Expense date",
    revenues: "Date received",
    "fiscal-periods": "Start date",
};

const words = (...values: string[]): FilterOption[] => values.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") }));
const STATUSES: Record<string, FilterOption[]> = {
    employees: words("active", "inactive", "on_leave", "terminated"),
    suppliers: words("active", "inactive"),
    subcontractors: words("active", "inactive"),
    equipment: words("available", "in_use", "maintenance", "retired"),
    "construction-expenses": words("pending", "approved", "rejected", "partially_paid", "paid"),
    "fiscal-periods": words("open", "closed"),
};

const EXPENSE_TABS: ModuleTab[] = [
    { label: "Project Expenses", path: "/construction/construction-expenses", icon: "receipt" },
    { label: "Expense Categories", path: "/construction/expense-categories", icon: "filter" },
];

const PAYROLL_TABS: ModuleTab[] = [
    { label: "Payroll Periods", path: "/construction/payroll-periods", icon: "calendar" },
];

const EMPLOYEE_TABS: ModuleTab[] = [
    { label: "Employees", path: "/construction/employees", icon: "users", permission: "view employees" },
    { label: "Departments", path: "/construction/departments", icon: "building", permission: "view departments" },
    { label: "Titles", path: "/construction/positions", icon: "award", permission: "view positions" },
];

const GROUP_TABS: Record<string, ModuleTab[]> = {
    employees: EMPLOYEE_TABS,
    departments: EMPLOYEE_TABS,
    positions: EMPLOYEE_TABS,
    "payment-methods": ACCOUNTS_TABS,
    "construction-expenses": EXPENSE_TABS,
    "expense-categories": EXPENSE_TABS,
    "payroll-periods": PAYROLL_TABS,
};

const emptyForm = (fields: Field[]): Record<string, string | boolean> =>
    Object.fromEntries(fields.map((field) => [field.key, field.type === "checkbox" ? true : field.defaultToday ? isoDate(new Date()) : field.type === "select" ? field.options?.[0]?.value || "" : ""]));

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
    const [picked, setPicked] = useState<FilterValues>({});
    const [page, setPage] = useState(1);
    /** The customer filter lives in the address, so a refresh or the back button keeps it. Empty means all. */
    const [searchParams, setSearchParams] = useSearchParams();
    const isCustomers = resource === "customers";
    const customerType = isCustomers ? CUSTOMER_TYPES.find((type) => type.value === searchParams.get("type"))?.value ?? "" : "";
    const latestLoad = useRef(0);
    /** Bumped after each change so the employee cards and dropdown lists stay current. */
    const [changes, setChanges] = useState(0);
    const [perPage, setPerPage] = useState(10);
    const [totalRows, setTotalRows] = useState(0);
    const [selected, setSelected] = useState<Set<number>>(new Set());
    const [displayMode, setDisplayMode] = useState<"list" | "grid">("list");
    const [error, setError] = useState("");
    const [relatedError, setRelatedError] = useState("");
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [archiveTarget, setArchiveTarget] = useState<ResourceRow | null>(null);
    const [viewTarget, setViewTarget] = useState<ResourceRow | null>(null);
    const [archiving, setArchiving] = useState(false);
    const [archiveError, setArchiveError] = useState("");
    const [decision, setDecision] = useState<{ row: ResourceRow; value: "approved" | "rejected" } | null>(null);
    const [decisionReason, setDecisionReason] = useState("");
    const [decisionError, setDecisionError] = useState("");
    const [deciding, setDeciding] = useState(false);

    const [payTarget, setPayTarget] = useState<ResourceRow | null>(null);
    const [payAmount, setPayAmount] = useState("");
    const paymentMethods = usePaymentMethods(resource === "revenues");

    const [projectSections, setProjectSections] = useState<ResourceRow[]>([]);
    const [newCategoryName, setNewCategoryName] = useState("");
    const canAddCategory = resource === "construction-expenses" && hasPermission("create expense categories");
    const expenseProjectId = resource === "construction-expenses" && formOpen ? String(form.project_id ?? "") : "";

    const endpoint = useMemo(() => `/construction/${resource}`, [resource]);

    useEffect(() => {
        setProjectSections([]);
        if (!expenseProjectId) return;
        let current = true;
        axiosInstance.get(`/construction/projects/${expenseProjectId}/breakdown`)
            .then((res) => { if (current) setProjectSections(res.data?.data?.sections ?? []); })
            .catch((err: unknown) => { if (current) setError(errorMessage(err)); });
        return () => { current = false; };
    }, [expenseProjectId]);

    useEffect(() => {
        setRows([]);
        setPage(1);
        // The same empty filters again would load the list a second time.
        setPicked((current) => Object.keys(current).length ? {} : current);
        setSelected(new Set());
        setDisplayMode("list");
    }, [resource]);
    useEffect(() => {
        setPage(1);
        setSelected(new Set());
    }, [customerType]);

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
        } else if (resource === "warehouses" || resource === "revenues") {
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
    }, [resource, changes]);

    const settledSearch = useDebounced(search);
    const filters = useMemo(() => ({
        search: settledSearch || undefined,
        customer_type: customerType || undefined,
        ...Object.fromEntries(Object.entries(picked).filter(([, value]) => value)),
    }), [settledSearch, picked, customerType]);

    const loadRows = useCallback(async () => {
        if (!definition) return;
        const load = ++latestLoad.current;
        setLoading(true);
        setError("");
        try {
            const response = await axiosInstance.get(endpoint, { params: { ...filters, per_page: perPage, page } });
            const resultRows = Array.isArray(response.data?.data) ? response.data.data : [];
            if (load !== latestLoad.current) return; // a newer filter or search has taken over
            setRows(resultRows);
            setTotalRows(Number(response.data?.total ?? resultRows.length));
        } catch (requestError) {
            if (load === latestLoad.current) setError(errorMessage(requestError));
        } finally {
            if (load === latestLoad.current) setLoading(false);
        }
    }, [definition, endpoint, filters, page, perPage]);

    useEffect(() => {
        void loadRows();
    }, [loadRows]);
    useEffect(() => { setPage(1); }, [settledSearch, perPage, picked]);

    if (!definition) return <section className="card"><h1>Unknown construction module</h1></section>;

    const singularTitle = definition.title.replace(/ies$/, "y").replace(/s$/, "");
    const formFields = definition.fields.map((field) => {
        if ((resource === "employees" || resource === "positions") && field.key === "department_id") {
            return { ...field, options: [{ label: "Select department", value: "" }, ...relatedRows.departments.map((row) => ({ label: String(row.name ?? ""), value: String(row.id) }))] };
        }
        if (resource === "customers" && field.key === "name") {
            return form.customer_type === "person" ? field : { ...field, label: "Company name", placeholder: "e.g. Hodan Trading Company" };
        }
        if (resource === "employees" && field.key === "position_id") {
            return { ...field, options: [{ label: "Select title", value: "" }, ...relatedRows.positions.map((row) => ({ label: String(row.title ?? ""), value: String(row.id) }))] };
        }
        if (resource === "materials" && field.key === "material_category_id") {
            return { ...field, options: [{ label: "Select category", value: "" }, ...relatedRows.materialCategories.map((row) => ({ label: `${row.code ? `${row.code} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) }))] };
        }
        if (["warehouses", "construction-expenses", "revenues"].includes(resource) && field.key === "project_id") {
            return { ...field, options: [{ label: "Select project", value: "" }, ...relatedRows.projects.map((row) => ({ label: `${row.reference ? `${row.reference} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) }))] };
        }
        if (resource === "revenues" && field.key === "payment_method_id") {
            const kept = editingId !== null && form.payment_method_id && !paymentMethods.some((method) => method.value === form.payment_method_id);
            return { ...field, options: [{ label: "Select payment method", value: "" }, ...paymentMethods, ...(kept ? [{ label: String(rows.find((row) => Number(row.id) === editingId)?.payment_method ?? "Inactive method"), value: String(form.payment_method_id) }] : [])] };
        }
        if (field.key === "currency_code") {
            return { ...field, options: currencyChoices(form.currency_code) };
        }
        if (field.key === "project_section_id") {
            return { ...field, options: [{ label: form.project_id ? "No section" : "Select a project first", value: "" }, ...projectSections.map((row) => ({ label: String(row.name ?? ""), value: String(row.id) }))] };
        }
        if (resource === "construction-expenses" && field.key === "expense_category_id") {
            return { ...field, options: [
                { label: "Select expense category", value: "" },
                ...relatedRows.expenseCategories.map((row) => ({ label: `${row.code ? `${row.code} — ` : ""}${String(row.name ?? "")}`, value: String(row.id) })),
                ...(canAddCategory ? [{ label: "Other (add new category)", value: OTHER_CATEGORY }] : []),
            ] };
        }
        return field;
    });

    // Mirrors the API: approval locks what was charged and where, but an empty section can still be filled in once.
    const editingRow = editingId === null ? undefined : rows.find((row) => Number(row.id) === editingId);
    const approvedExpense = resource === "construction-expenses" && ["approved", "partially_paid", "paid"].includes(String(editingRow?.status));
    const isLocked = (key: string) => approvedExpense
        && (["project_id", "amount", "currency_code"].includes(key) || (key === "project_section_id" && editingRow?.project_section_id != null));

    const showCustomers = (type: string) => setSearchParams(type ? { type } : {}, { replace: true });

    const openCreate = () => {
        setEditingId(null);
        setForm({ ...emptyForm(formFields), ...(isCustomers ? { customer_type: customerType || "company" } : {}) });
        setNewCategoryName("");
        setFormOpen(true);
        setError("");
    };

    const openEdit = (row: Record<string, unknown>) => {
        setEditingId(Number(row.id));
        setForm(Object.fromEntries(formFields.map((field) => {
            const value = row[field.key];
            return [field.key, field.type === "checkbox" ? Boolean(value) : value == null ? "" : String(value)];
        })));
        setNewCategoryName("");
        setFormOpen(true);
        setError("");
    };

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        // The date picker and dropdown are not native inputs, so the browser cannot enforce "required" on them.
        const missing = formFields.find((field) => field.required && (field.type === "select" || field.type === "date") && !form[field.key]);
        if (missing) {
            setError(`${missing.label} is required.`);
            return;
        }
        const addingCategory = resource === "construction-expenses" && form.expense_category_id === OTHER_CATEGORY;
        const categoryName = newCategoryName.trim().replace(/\s+/g, " ");
        if (addingCategory && !categoryName) {
            setError("Type a name for the new expense category.");
            return;
        }
        setSaving(true);
        setError("");
        let values = form;
        if (addingCategory) {
            // A category with the same name is reused, so saving again after an error does not add it twice.
            const existing = relatedRows.expenseCategories.find((row) => String(row.name ?? "").trim().toLowerCase() === categoryName.toLowerCase());
            try {
                const category = existing ?? (await axiosInstance.post("/construction/expense-categories", { name: categoryName, is_active: true })).data?.data;
                if (!category?.id) throw new Error("The new expense category could not be saved.");
                if (!existing) {
                    setRelatedRows((current) => ({ ...current, expenseCategories: [...current.expenseCategories, category] }));
                    toast.success(`Expense category "${categoryName}" added.`);
                }
                values = { ...form, expense_category_id: String(category.id) };
                setForm(values);
                setNewCategoryName("");
            } catch (requestError) {
                setError(errorMessage(requestError));
                setSaving(false);
                return;
            }
        }
        const payload: Record<string, unknown> = Object.fromEntries(Object.entries(values).map(([key, value]) => {
            const field = formFields.find((item) => item.key === key);
            if (field?.type === "select" && key.endsWith("_id")) {
                return [key, value === "" ? null : Number(value)];
            }
            return [key, field?.type === "number" ? (value === "" ? null : Number(value)) : value === "" ? null : value];
        }));
        try {
            if (editingId === null) {
                await axiosInstance.post(endpoint, payload);
            } else {
                await axiosInstance.patch(`${endpoint}/${editingId}`, payload);
            }
            setFormOpen(false);
            setChanges((count) => count + 1);
            if (customerType && form.customer_type !== customerType) {
                showCustomers(""); // the saved customer is outside the filter, so show all; that reloads the list
            } else {
                await loadRows();
            }
        } catch (requestError) {
            setError(errorMessage(requestError));
        } finally {
            setSaving(false);
        }
    };

    const archive = async (reason: string) => {
        if (!archiveTarget) return;
        setArchiving(true);
        setArchiveError("");
        try {
            await axiosInstance.delete(`${endpoint}/${Number(archiveTarget.id)}`, { data: { reason } });
            setArchiveTarget(null);
            setChanges((count) => count + 1);
            await loadRows();
        } catch (requestError) {
            setArchiveError(errorMessage(requestError));
        } finally {
            setArchiving(false);
        }
    };

    const openDecision = (row: ResourceRow, value: "approved" | "rejected") => {
        setDecision({ row, value });
        setDecisionReason("");
        setDecisionError("");
    };

    const decide = async () => {
        if (!decision) return;
        setDeciding(true);
        setDecisionError("");
        try {
            await axiosInstance.post(`${endpoint}/${Number(decision.row.id)}/decision`, {
                decision: decision.value,
                reason: decisionReason.trim() || null,
            });
            toast.success(decision.value === "approved" ? "Expense approved." : "Expense rejected.");
            setDecision(null);
            setChanges((count) => count + 1);
            await loadRows();
        } catch (requestError) {
            setDecisionError(errorMessage(requestError));
        } finally {
            setDeciding(false);
        }
    };

    const openPayment = (row: ResourceRow) => {
        setPayTarget(row);
        setPayAmount(Number(row.balance).toFixed(2));
    };
    const payExpense = async (payment: PaymentFields) => {
        if (!payTarget) return;
        await axiosInstance.post(`${endpoint}/${Number(payTarget.id)}/payments`, { ...payment, amount: Number(payAmount) });
        toast.success("Expense paid.");
        setPayTarget(null);
        await loadRows();
    };

    // The server leaves salaries out for everyone else.
    const seesSalary = hasPermission("edit employees") || hasPermission("view payroll periods");
    const choices = (list: ResourceRow[], name = "name"): FilterOption[] => list.map((row) => ({ value: String(row.id), label: String(row[name] ?? "") }));
    const filterSelects: FilterSelect[] = [
        ...(isCustomers ? [{ key: "customer_type", all: "All customers", options: CUSTOMER_TYPES }] : []),
        ...(resource === "payment-methods" ? [{ key: "method_type", all: "All types", options: METHOD_TYPES }] : []),
        ...(resource === "materials" ? [{ key: "material_category_id", all: "All categories", options: choices(relatedRows.materialCategories) }] : []),
        ...(["warehouses", "construction-expenses", "revenues"].includes(resource) ? [{ key: "project_id", all: "All projects", options: choices(relatedRows.projects) }] : []),
        ...(resource === "construction-expenses" ? [{ key: "expense_category_id", all: "All categories", options: choices(relatedRows.expenseCategories) }] : []),
        ...(["employees", "positions"].includes(resource) ? [{ key: "department_id", all: "All departments", options: choices(relatedRows.departments) }] : []),
        ...(resource === "revenues" ? [{ key: "payment_method_id", all: "All payment methods", options: paymentMethods }] : []),
        ...(resource === "employees" && seesSalary ? [{ key: "salary_type", all: "All salary types", options: SALARY_TYPES }] : []),
        ...(resource === "employees" ? [{ key: "position_id", all: "All titles", options: choices(relatedRows.positions, "title") }] : []),
        ...(STATUSES[resource] ? [{ key: "status", all: "All statuses", options: STATUSES[resource] }] : []),
        ...(definition.fields.some((field) => field.key === "is_active") ? [{ key: "is_active", all: "All statuses", options: ACTIVE_OPTIONS }] : []),
    ];
    const pickFilters = ({ customer_type = "", ...values }: FilterValues) => {
        if (customer_type !== customerType) showCustomers(customer_type);
        setPicked(values);
    };

    const totalPages = Math.max(1, Math.ceil(totalRows / perPage));
    const visibleRows = rows;
    const deleteResource = resource === "construction-expenses"
        ? "construction expenses"
        : resource.replaceAll("-", " ");
    const canDelete = hasPermission(`delete ${deleteResource}`);
    const canDecide = resource === "construction-expenses" && hasPermission("approve construction expenses");
    const canPay = resource === "construction-expenses" && hasPermission("pay construction expenses");
    const isEmployees = resource === "employees";
    const isDepartments = resource === "departments";
    const rowPhoto = (row: ResourceRow): string | null => {
        const candidate = row.avatar_url ?? row.photo_url ?? row.image_url ?? row.profile_image ?? row.cover_image_url;
        return typeof candidate === "string" && candidate.trim() ? candidate : null;
    };
    const baseColumns = isEmployees
        ? EMPLOYEE_COLUMNS.filter((column) => !SALARY_COLUMNS.includes(column) || seesSalary)
        : isDepartments
            ? DEPARTMENT_COLUMNS
            : definition.columns;
    const columns = [...baseColumns, "who"];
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
    const columnLabel = (column: string) => (isCustomers && column === "name" && customerType
        ? (customerType === "company" ? "Company Name" : "Full Name")
        : undefined) ?? ({
        customer_type: "Type",
        method_type: "Type",
        employee_no: "ID",
        salary_type: "Salary Type",
        salary_amount: "Salary",
        first_name: "Employee",
        position_id: "Title",
        department_id: "Department",
        project_id: "Project",
        client_name: "Customer",
        revenue_date: "Date Received",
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
    /** What a table cell says, as plain text for the PDF, Excel and print versions. */
    const cellText = (row: ResourceRow, column: string): string => {
        if (column === "who") return String(row.who ?? "") || "System";
        if (isEmployees && column === "first_name") return employeeName(row);
        if (isEmployees && column === "position_id") return positionNames.get(Number(row.position_id)) ?? "";
        if (column === "salary_type") return salaryTypeLabel(row.salary_type);
        if (column === "salary_amount") return row.salary_amount ? money(Number(row.salary_amount), "USD") : "";
        if (column === "customer_type") return CUSTOMER_TYPES.find((type) => type.value === row[column])?.label ?? "";
        if (column === "method_type") return methodTypeLabel(row[column]);
        if (column === "department_id") return departmentNames.get(Number(row.department_id)) ?? "";
        if (column === "project_id") return projectNames.get(Number(row.project_id)) ?? "";
        if (column === "currency_code") return currencySign(row[column]);
        if (["revenues", "construction-expenses"].includes(resource) && column === "amount") return money(Number(row.amount), String(row.currency_code));
        if (isDepartments && column === "head") {
            const head = departmentHead(row);
            return head ? employeeName(head) : "";
        }
        if (isDepartments && column === "members") return departmentMemberNames(row).join(", ");
        if (isDepartments && column === "total_members") return String(departmentEmployees(row).length);
        if (column === "is_active") return isActiveValue(row[column]) ? "Active" : "Inactive";
        if (column === "status") return String(row[column] ?? "").replaceAll("_", " ").replace(/^\w/, (letter) => letter.toUpperCase());
        if (column === "created_at" || column.endsWith("_date")) return dateText(row[column]);
        return String(row[column] ?? "");
    };
    /** Exports the table only: the ticked rows, or else every record that matches the search and filters. */
    const exportTable = async (format: ExportFormat) => {
        try {
            const all: ResourceRow[] = await loadAllRecords(endpoint, filters);
            const ticked = all.filter((row) => selected.has(Number(row.id)));
            const records = ticked.length ? ticked : all;
            // Excel can only add up real numbers, so the currency moves to the heading when all rows share it.
            const currencies = new Set(records.map((row) => row.currency_code));
            const numeric = (column: string) => format === "xlsx" && definition.fields.some((field) => field.key === column && field.type === "number" && column !== "salary_amount")
                && (!["revenues", "construction-expenses"].includes(resource) || currencies.size === 1);
            await exportSheet(format, definition.title, {
                headers: columns.map((column) => ["revenues", "construction-expenses"].includes(resource) && numeric(column) ? `${columnLabel(column)} (${currencySign(records[0].currency_code)})` : columnLabel(column)),
                rows: records.map((row) => columns.map((column) => numeric(column) && row[column] != null && row[column] !== "" ? Number(row[column]) : cellText(row, column))),
            });
        } catch (exportError) {
            toast.error(errorMessage(exportError));
        }
    };
    const formatCell = (row: Record<string, unknown>, column: string) => {
        if (column === "who") return <WhoCell who={row.who as string} who_action={row.who_action as string}/>;
        if (isEmployees && column === "first_name") {
            const name = employeeName(row);
            return <b>{name || "—"}</b>;
        }
        if (["code", "employee_no", "supplier_code", "customer_code", "asset_no", "expense_no", "revenue_no"].includes(column)) return <span className="record-id">{String(row[column] ?? "—")}</span>;
        if (isEmployees && column === "position_id") return positionNames.get(Number(row.position_id)) || "—";
        if (column === "salary_type") return salaryTypeLabel(row.salary_type) || "—";
        if (column === "salary_amount") return row.salary_amount ? <b>{money(Number(row.salary_amount), "USD")}</b> : "Not set";
        if (column === "customer_type") return CUSTOMER_TYPES.find((type) => type.value === row[column])?.label ?? "—";
        if (column === "method_type") return methodTypeLabel(row[column]) || "—";
        if (column === "department_id") return departmentNames.get(Number(row.department_id)) || "—";
        if (column === "project_id") return projectNames.get(Number(row.project_id)) || "—";
        if (column === "currency_code") return currencySign(row[column]) || "—";
        if (["revenues", "construction-expenses"].includes(resource) && column === "amount") return <b>{money(Number(row.amount), String(row.currency_code))}</b>;
        if (resource === "suppliers" && column === "name") return <b>{String(row[column] ?? "") || "—"}</b>;
        if ((resource === "customers" || resource === "subcontractors") && column === "name") {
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
            const active = column === "is_active" ? isActiveValue(row[column]) : ["active", "approved", "paid"].includes(String(row[column]).toLowerCase());
            const label = column === "is_active" ? (active ? "Active" : "Inactive") : String(row[column] ?? "—").replaceAll("_", " ");
            const statusClass = active ? "" : ["on_leave", "pending", "partially_paid"].includes(String(row.status)) ? "pending" : "inactive";
            return <span className={`status-pill ${statusClass}`}><i/> {label}</span>;
        }
        if (column === "created_at" || column.endsWith("_date")) {
            return dateText(row[column]) || "—";
        }
        return row[column] == null || row[column] === "" ? "—" : String(row[column]);
    };

    return (
        <section className={"construction-page construction-page--flat"}>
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
                        <li><button type="button" title="Download PDF" aria-label="Download PDF" onClick={() => void exportTable("pdf")}><img src="/assets/img/icons/pdf.svg" alt=""/></button></li>
                        <li><button type="button" title="Download Excel" aria-label="Download Excel" onClick={() => void exportTable("xlsx")}><img src="/assets/img/icons/excel.svg" alt=""/></button></li>
                        <li><button type="button" title="Print" aria-label="Print" onClick={() => void exportTable("print")}><Icon name="printer" size={16}/></button></li>
                        <li><button type="button" title="Refresh records" aria-label="Refresh records" onClick={() => void loadRows()}><Icon name="refresh" size={16}/></button></li>
                    </ul>
                    <button type="button" className="btn btn-primary construction-add-button" onClick={openCreate}><Icon name="plus" size={16}/> Add {singularTitle}</button>
                </div>
            </header>

            {GROUP_TABS[resource] && (
                <ModuleTabs tabs={GROUP_TABS[resource]} />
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
                <div className="table-tools">
                    <TableFilters selects={filterSelects} dateLabel={DATE_LABELS[resource] ?? "Date added"} values={{ ...picked, customer_type: customerType }} onChange={pickFilters}/>
                </div>
            </div>

            {(error || relatedError) && <div role="alert" className="alert alert-danger">{error || relatedError}</div>}
            {loading && !rows.length ? (
                <AppLoader size="table"/>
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
                                        <button type="button" title={`View ${singularTitle.toLowerCase()}`} aria-label={`View ${singularTitle.toLowerCase()}`} onClick={() => ["employees", "customers", "suppliers", "materials"].includes(resource) ? navigate(`/construction/${resource}/${row.id}`) : setViewTarget(row)}><Icon name="eye" size={15}/></button>
                                        {canDecide && row.status === "pending" && <>
                                            <button type="button" title="Approve expense" aria-label={`Approve expense ${row.expense_no}`} onClick={() => openDecision(row, "approved")}><Icon name="check" size={15}/></button>
                                            <button type="button" className="danger" title="Reject expense" aria-label={`Reject expense ${row.expense_no}`} onClick={() => openDecision(row, "rejected")}><Icon name="close" size={15}/></button>
                                        </>}
                                        {canPay && ["approved", "partially_paid"].includes(String(row.status)) && <button type="button" title="Pay expense" aria-label={`Pay expense ${row.expense_no}`} onClick={() => openPayment(row)}><Icon name="wallet" size={15}/></button>}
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
            <footer className="construction-page__pagination datatable-footer"><TableEntries page={page} perPage={perPage} total={totalRows} onPerPage={setPerPage} /><TablePages page={page} pages={totalPages} onPage={setPage}/></footer>
            </div>

            <Modal
                open={formOpen}
                title={`${editingId === null ? "Add" : "Edit"} ${singularTitle}`}
                subtitle={editingId === null && !WITHOUT_CODE.includes(resource) ? "The code is created automatically when you save." : undefined}
                onClose={() => setFormOpen(false)}
                size={formFields.length > 6 ? "wide" : "normal"}
                footer={<>
                    <button type="button" className="btn btn-cancel" onClick={() => setFormOpen(false)}>Cancel</button>
                    <button type="submit" form="construction-resource-form" className="btn btn-primary" disabled={saving}>{saving ? "Saving…" : editingId === null ? `Add ${singularTitle}` : "Save changes"}</button>
                </>}
            >
                <form id="construction-resource-form" className="clean-form form-grid construction-resource-form" onSubmit={save}>
                    {isCustomers && (
                        <div className="field full module-tabs customer-type-tabs" role="group" aria-label="Customer type">
                            {CUSTOMER_TYPES.map((type) => (
                                <button
                                    key={type.value}
                                    type="button"
                                    className={form.customer_type === type.value ? "active" : ""}
                                    aria-pressed={form.customer_type === type.value}
                                    onClick={() => setForm((current) => ({ ...current, customer_type: type.value }))}
                                >
                                    <Icon name={type.value === "company" ? "building" : "user"} size={15} />
                                    <span>{type.label}</span>
                                </button>
                            ))}
                        </div>
                    )}
                    {approvedExpense && <p className="field full">This expense is approved, so its project, amount and currency are locked. {editingRow?.project_section_id == null ? "You can choose its section once." : "Its section is locked too."}</p>}
                    {formFields.filter((field) => field.key !== "customer_type").map((field) => {
                        const isLongText = ["description", "notes", "address"].includes(field.key);
                        const placeholder = placeholderForField(field);
                        const newCategoryField = field.key === "expense_category_id" && form.expense_category_id === OTHER_CATEGORY && (
                            <label className="field" key="new-expense-category">
                                <span>New category name<i>*</i></span>
                                <input autoFocus value={newCategoryName} maxLength={150} onChange={(event) => setNewCategoryName(event.target.value)} placeholder="e.g. Transport"/>
                            </label>
                        );
                        return <React.Fragment key={field.key}><label className={`field${(isLongText && !field.half) || field.key === "register_date" ? " full" : ""}${field.type === "checkbox" ? " checkbox-field" : ""}`}>
                            <span>{field.label}{field.required && <i>*</i>}</span>
                            {field.type === "checkbox" ? (
                                <input type="checkbox" checked={Boolean(form[field.key])} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.checked }))} />
                            ) : field.type === "select" ? (
                                <SearchSelect
                                    disabled={isLocked(field.key)}
                                    value={String(form[field.key] ?? "")}
                                    choices={field.options || []}
                                    onChange={(value) => setForm((current) => ({
                                        ...current,
                                        [field.key]: value,
                                        ...(field.key === "project_id" && "project_section_id" in current ? { project_section_id: "" } : {}),
                                        ...(field.key === "project_id" && "currency_code" in current ? {
                                            // An expense or revenue starts in its project's currency.
                                            currency_code: String(relatedRows.projects.find((row) => String(row.id) === value)?.currency_code ?? current.currency_code),
                                        } : {}),
                                    }))}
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
                                    disabled={isLocked(field.key)}
                                    step={field.type === "number" ? "any" : undefined}
                                    value={String(form[field.key] ?? "")}
                                    onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))}
                                    placeholder={placeholder}
                                />
                            )}
                        </label>{newCategoryField}</React.Fragment>;
                    })}
                    {error && <div role="alert" className="alert alert-danger">{error}</div>}
                </form>
            </Modal>
            <Modal
                open={!!decision}
                title={decision?.value === "rejected" ? "Reject Expense" : "Approve Expense"}
                subtitle={decision ? `${decision.row.expense_no} — ${decision.row.description} (${money(Number(decision.row.amount), String(decision.row.currency_code))})` : undefined}
                onClose={() => { if (!deciding) setDecision(null); }}
                footer={<>
                    <button type="button" className="btn btn-cancel" onClick={() => setDecision(null)} disabled={deciding}>Cancel</button>
                    <button type="button" className={`btn ${decision?.value === "rejected" ? "btn-danger" : "btn-primary"}`} onClick={() => void decide()} disabled={deciding}>{deciding ? "Saving…" : decision?.value === "rejected" ? "Reject" : "Approve"}</button>
                </>}
            >
                <p>This cannot be changed afterwards.</p>
                <label className="field"><span>Reason (optional)</span>
                    <textarea rows={3} maxLength={2000} value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)}/>
                </label>
                {decisionError && <div role="alert" className="alert alert-danger">{decisionError}</div>}
            </Modal>
            <PayModal open={!!payTarget} title="Pay Expense" subtitle={payTarget ? `${payTarget.expense_no} — ${payTarget.description}` : undefined} submitLabel="Pay Expense" onPay={payExpense} onClose={() => setPayTarget(null)}>
                <label className="field full"><span>Amount (balance {money(Number(payTarget?.balance ?? 0), String(payTarget?.currency_code ?? "USD"))})<i>*</i></span>
                    <input type="number" required min="0.01" max={Number(payTarget?.balance ?? 0)} step="0.01" value={payAmount} onChange={(event) => setPayAmount(event.target.value)}/>
                </label>
            </PayModal>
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
                            .filter(([key]) => !["company_id", "deleted_at", "image_url", "who_action"].includes(key))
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
            <DeleteDialog
                open={!!archiveTarget}
                title={`Delete ${singularTitle}`}
                message={`Are you sure you want to delete this ${singularTitle.toLowerCase()}? A copy is kept in Deleted Records.`}
                pending={archiving}
                error={archiveError}
                onClose={() => { if (!archiving) setArchiveTarget(null); }}
                onDelete={(reason) => void archive(reason)}
            />
        </section>
    );
};

export default ConstructionResourcePage;
