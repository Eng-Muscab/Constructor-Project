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
    first_name?: string;
    last_name?: string;
    employee_no?: string;
    amount?: number | string | null;
    expense_no?: string;
    description?: string;
    expense_date?: string | null;
    [key: string]: unknown;
};

const resourceDefinitions = [
    { key: "projects", label: "Projects", endpoint: "/construction/projects" },
    { key: "employees", label: "Employees", endpoint: "/construction/employees" },
    { key: "materials", label: "Materials", endpoint: "/construction/materials" },
    { key: "warehouses", label: "Warehouses", endpoint: "/construction/warehouses" },
    { key: "suppliers", label: "Suppliers", endpoint: "/construction/suppliers" },
    { key: "expenses", label: "Expenses", endpoint: "/construction/construction-expenses" },
    { key: "equipment", label: "Equipment", endpoint: "/construction/equipment" },
    { key: "subcontractors", label: "Subcontractors", endpoint: "/construction/subcontractors" },
] as const;

export type ConstructionResourceKey = typeof resourceDefinitions[number]["key"];

export type ConstructionResourcePage = {
    rows: ConstructionRecord[];
    total: number;
    error: boolean;
};

export type ConstructionOverview = {
    resources: Record<ConstructionResourceKey, ConstructionResourcePage>;
    errors: string[];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

function parsePage(payload: unknown): Pick<ConstructionResourcePage, "rows" | "total"> {
    const root = isRecord(payload) ? payload : {};
    const body = isRecord(root.data) ? root.data : root;
    const rawRows = Array.isArray(body.data) ? body.data : [];
    const rows = rawRows.filter(isRecord) as ConstructionRecord[];
    const total = typeof body.total === "number" && Number.isFinite(body.total) ? body.total : rows.length;

    return { rows, total };
}

export async function loadConstructionOverview(): Promise<ConstructionOverview> {
    const resources = {} as Record<ConstructionResourceKey, ConstructionResourcePage>;
    const errors: string[] = [];
    const results = await Promise.allSettled(
        resourceDefinitions.map(({ endpoint }) => axiosInstance.get(endpoint, { params: { per_page: 100 } }))
    );

    results.forEach((result, index) => {
        const definition = resourceDefinitions[index];
        if (result.status === "fulfilled") {
            resources[definition.key] = { ...parsePage(result.value.data), error: false };
        } else {
            resources[definition.key] = { rows: [], total: 0, error: true };
            errors.push(definition.label);
        }
    });

    return { resources, errors };
}
