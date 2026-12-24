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

const resourceDefinitions = [
    { key: "projects", label: "Projects", permission: "view projects", endpoint: "/construction/projects" },
    { key: "expenses", label: "Expenses", permission: "view construction expenses", endpoint: "/construction/construction-expenses" },
    { key: "revenues", label: "Revenue", permission: "view revenues", endpoint: "/construction/revenues" },
    { key: "categories", label: "Expense categories", permission: "view expense categories", endpoint: "/construction/expense-categories" },
    { key: "employees", label: "Employees", permission: "view employees", endpoint: "/construction/employees" },
    { key: "customers", label: "Customers", permission: "view customers", endpoint: "/construction/customers" },
    { key: "suppliers", label: "Suppliers", permission: "view suppliers", endpoint: "/construction/suppliers" },
    { key: "materials", label: "Materials", permission: "view materials", endpoint: "/construction/materials" },
    { key: "warehouses", label: "Warehouses", permission: "view warehouses", endpoint: "/construction/warehouses" },
    { key: "equipment", label: "Equipment", permission: "view equipment", endpoint: "/construction/equipment" },
    { key: "subcontractors", label: "Subcontractors", permission: "view subcontractors", endpoint: "/construction/subcontractors" },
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
    const wanted = resourceDefinitions.filter(({ key, permission }) => keys.includes(key) && can(permission));
    let loaded: Record<string, { rows: ConstructionRecord[]; total: number }> = {};
    let failed = false;
    try {
        // One request for everything: the lists used to be asked for one by one.
        const names = wanted.map(({ endpoint }) => endpoint.replace("/construction/", ""));
        if (names.length) loaded = (await axiosInstance.get("/construction/overview", { params: { resources: names.join(",") } })).data.data;
    } catch {
        failed = true;
    }
    const entries = resourceDefinitions.map(({ key, permission, endpoint }) => {
        const asked = wanted.some((definition) => definition.key === key);
        const { rows = [], total = 0 } = loaded[endpoint.replace("/construction/", "")] ?? {};
        return [key, { rows, total, error: failed && asked, allowed: can(permission) }] as const;
    });

    return { resources: Object.fromEntries(entries) as ConstructionOverview["resources"], errors: failed ? wanted.map(({ label }) => label) : [] };
}
