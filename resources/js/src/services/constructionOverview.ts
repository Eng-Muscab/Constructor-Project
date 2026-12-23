import axiosInstance from "../utils/axios";

export type ConstructionRecord = {
    id?: number;
    reference?: string;
    name?: string;
    client_name?: string | null;
    status?: string | null;
    contract_amount?: number | string | null;
    currency_code?: string | null;
    planned_end_date?: string | null;
    image_url?: string | null;
    amount?: number | string | null;
    expense_no?: string;
    description?: string;
    expense_date?: string | null;
    revenue_date?: string | null;
    project_id?: number | null;
    expense_category_id?: number | null;
    [key: string]: unknown;
};

/** `all` loads every record because the pages add them up; the others only need their total. */
const resourceDefinitions = [
    { key: "projects", label: "Projects", permission: "view projects", endpoint: "/construction/projects", all: true },
    { key: "expenses", label: "Expenses", permission: "view construction expenses", endpoint: "/construction/construction-expenses", all: true },
    { key: "revenues", label: "Revenue", permission: "view revenues", endpoint: "/construction/revenues", all: true },
    { key: "categories", label: "Expense categories", permission: "view expense categories", endpoint: "/construction/expense-categories", all: true },
    { key: "employees", label: "Employees", permission: "view employees", endpoint: "/construction/employees", all: true },
    { key: "customers", label: "Customers", permission: "view customers", endpoint: "/construction/customers", all: false },
    { key: "suppliers", label: "Suppliers", permission: "view suppliers", endpoint: "/construction/suppliers", all: false },
    { key: "materials", label: "Materials", permission: "view materials", endpoint: "/construction/materials", all: false },
    { key: "warehouses", label: "Warehouses", permission: "view warehouses", endpoint: "/construction/warehouses", all: false },
    { key: "equipment", label: "Equipment", permission: "view equipment", endpoint: "/construction/equipment", all: false },
    { key: "subcontractors", label: "Subcontractors", permission: "view subcontractors", endpoint: "/construction/subcontractors", all: false },
] as const;

export type ConstructionResourceKey = typeof resourceDefinitions[number]["key"];

/** `allowed` is false when the user may not view the module, so its cards are left out. */
export type ConstructionResourcePage = { rows: ConstructionRecord[]; total: number; error: boolean; allowed: boolean };

export type ConstructionOverview = {
    resources: Record<ConstructionResourceKey, ConstructionResourcePage>;
    errors: string[];
};

const PAGE_SIZE = 100;
const PARALLEL_PAGES = 5;

async function fetchPage(endpoint: string, page: number, perPage: number, params: Record<string, unknown> = {}) {
    const { data: payload } = await axiosInstance.get(endpoint, { params: { ...params, per_page: perPage, page } });
    const body = Array.isArray(payload?.data) ? payload : payload?.data ?? {};
    const rows: ConstructionRecord[] = Array.isArray(body.data) ? body.data : [];
    return { rows, total: Number(body.total ?? rows.length), lastPage: Number(body.last_page ?? 1) };
}

async function fetchResource(endpoint: string, all: boolean, params: Record<string, unknown> = {}) {
    const first = await fetchPage(endpoint, 1, all ? PAGE_SIZE : 1, params);
    const rows = [...first.rows];
    for (let page = 2; all && page <= first.lastPage; page += PARALLEL_PAGES) {
        const pages = Array.from({ length: Math.min(PARALLEL_PAGES, first.lastPage - page + 1) }, (_, index) => page + index);
        (await Promise.all(pages.map((number) => fetchPage(endpoint, number, PAGE_SIZE, params)))).forEach((next) => rows.push(...next.rows));
    }
    return { rows, total: first.total };
}

/** Every record of a list that matches the filters, not just the page on screen. */
export const loadAllRecords = async (endpoint: string, params: Record<string, unknown> = {}) => (await fetchResource(endpoint, true, params)).rows;

export async function loadConstructionOverview(
    can: (permission: string) => boolean,
    keys: readonly ConstructionResourceKey[] = resourceDefinitions.map((definition) => definition.key),
): Promise<ConstructionOverview> {
    const errors: string[] = [];
    const entries = await Promise.all(resourceDefinitions.map(async ({ key, label, permission, endpoint, all }) => {
        const empty = { rows: [], total: 0, error: false, allowed: can(permission) };
        if (!empty.allowed || !keys.includes(key)) return [key, empty] as const;
        try {
            return [key, { ...empty, ...await fetchResource(endpoint, all) }] as const;
        } catch {
            errors.push(label);
            return [key, { ...empty, error: true }] as const;
        }
    }));

    return { resources: Object.fromEntries(entries) as ConstructionOverview["resources"], errors };
}
