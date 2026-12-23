import type {
    MenuItem,
    MenuSection,
    SidebarAccess,
    SidebarAccessChecker,
} from "../types/sidebar";
import type { IconName } from "../components/Icon";

const link = (
    id: string,
    label: string,
    icon: IconName,
    route: string,
    permissions: string[],
    access: SidebarAccess = {},
): MenuItem => ({
    id,
    label,
    icon,
    route,
    matchRoutes: [route],
    permissions,
    ...access,
});

export const constructionSections: MenuSection[] = [
    {
        id: "dashboard",
        label: "Dashboard",
        items: [
            link("dashboard", "Dashboard", "dashboard", "/dashboard", ["view dashboard"]),
            link("dashboard-analysis", "Analysis", "chart", "/dashboard/analysis", ["view dashboard"]),
        ],
    },
    {
        id: "projects",
        label: "Projects",
        items: [
            link("projects", "Projects", "building", "/construction/projects", ["view projects"]),
            link("work-categories", "Departments", "settings", "/construction/work-categories", ["view work categories"]),
        ],
    },
    {
        id: "people",
        label: "People",
        items: [
            {
                ...link("employees", "Employees", "users", "/construction/employees", ["view employees", "view departments", "view positions"]),
                matchRoutes: ["/construction/employees", "/construction/departments", "/construction/positions"],
            },
            {
                ...link("attendance", "Attendance", "calendar", "/construction/attendance", ["view attendance", "view payroll periods"]),
                matchRoutes: ["/construction/attendance", "/construction/weekly-salaries"],
            },
            link("customers", "Customers", "users", "/construction/customers", ["view customers"]),
            link("suppliers", "Suppliers", "store", "/construction/suppliers", ["view suppliers"]),
        ],
    },
    {
        id: "inventory-equipment",
        label: "Inventory & Equipments",
        items: [
            link("materials", "Materials", "store", "/construction/materials", ["view materials"]),
            link("material-categories", "Material Categories", "filter", "/construction/material-categories", ["view material categories"]),
            link("warehouses", "Warehouses", "building", "/construction/warehouses", ["view warehouses"]),
            link("equipment", "Equipment", "settings", "/construction/equipment", ["view equipment"]),
            link("subcontractors", "Subcontractors", "users", "/construction/subcontractors", ["view subcontractors"]),
        ],
    },
    {
        id: "finance",
        label: "Finance & Payroll",
        items: [
            {
                ...link("accounts", "Accounts", "wallet", "/construction/transactions", ["view transactions", "view payment methods", "view waafi settings"]),
                matchRoutes: ["/construction/transactions", "/construction/payment-methods", "/construction/waafi"],
            },
            link("revenues", "Revenue", "money", "/construction/revenues", ["view revenues"]),
            {
                ...link("expenses", "Expense", "receipt", "/construction/construction-expenses", ["view construction expenses", "view expense categories"]),
                matchRoutes: [
                    "/construction/construction-expenses",
                    "/construction/expense-categories",
                ],
            },
            {
                ...link("payroll", "Payroll", "calendar", "/construction/payroll-periods", ["view payroll periods"]),
                matchRoutes: ["/construction/payroll-periods"],
            },
        ],
    },
    {
        id: "reports",
        label: "Reports",
        permissions: ["view dashboard"],
        items: [
            link("reports", "Reports", "chart", "/construction/reports", ["view dashboard"]),
        ],
    },
    {
        id: "system",
        label: "System",
        permissions: ["view users", "manage settings", "view logs", "view trash items"],
        items: [
            {
                ...link("administration", "Administration", "settings", "/users", ["view users", "manage settings"]),
                matchRoutes: ["/users", "/settings"],
            },
            {
                ...link("operations", "Operations", "logs", "/logs", ["view logs", "view trash items"]),
                matchRoutes: ["/logs", "/trash"],
            },
        ],
    },
];

export type SidebarOrder = { sections?: string[]; menus?: Record<string, string[]>; tabs?: Record<string, string[]> };

export const orderSidebarSections = (sections: MenuSection[], order?: SidebarOrder): MenuSection[] => {
    const sort = <T extends { id: string }>(items: T[], ids?: string[]) => {
        const rank = new Map((ids || []).map((id, index) => [id, index]));
        return [...items].sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    };
    return sort(sections, order?.sections).map(section => ({
        ...section,
        items: sort(section.items, order?.menus?.[section.id]).map(item => {
            const routes = item.matchRoutes || (item.route ? [item.route] : []);
            const tabOrder = sort(routes.map(path => ({ id: path })), order?.tabs?.[item.id]).map(tab => tab.id);
            return { ...item, tabOrder };
        }),
    }));
};

const canSee = (entry: SidebarAccess, access: SidebarAccessChecker): boolean => {
    if (entry.permissions?.length && ["operations", "administration"].includes((entry as MenuItem).id)) {
        return entry.permissions.some(permission => access.hasAnyPermission([permission]));
    }
    if (entry.permissions?.length && !access.hasAnyPermission(entry.permissions)) return false;
    if (entry.roles?.length && !access.hasAnyRole(entry.roles)) return false;
    return !entry.excludeRoles?.length || !access.hasAnyRole(entry.excludeRoles);
};

const visibleItem = (item: MenuItem, access: SidebarAccessChecker): MenuItem | null => {
    if (!canSee(item, access)) return null;
    const children = item.children?.map(child => visibleItem(child, access)).filter((child): child is MenuItem => !!child);
    if (item.children && !children?.length && !item.route) return null;
    return children ? { ...item, children } : item;
};

export const visibleSidebarSections = (access: SidebarAccessChecker): MenuSection[] =>
    constructionSections
        .filter(section => canSee(section, access))
        .map(section => ({
            ...section,
            items: section.items.map(item => visibleItem(item, access)).filter((item): item is MenuItem => !!item),
        }))
        .filter(section => section.items.length > 0);

const TAB_VIEW_PERMISSIONS: Record<string, string> = {
    "/construction/departments": "view departments",
    "/construction/positions": "view positions",
    "/construction/material-categories": "view material categories",
    "/construction/attendance": "view attendance",
    "/construction/weekly-salaries": "view payroll periods",
    "/construction/transactions": "view transactions",
    "/construction/payment-methods": "view payment methods",
    "/construction/waafi": "view waafi settings",
    "/construction/expense-categories": "view expense categories",
};

export const resolvedItemRoute = (item: MenuItem, hasPermission: (permission: string) => boolean): string | undefined =>
    item.matchRoutes?.find(route => !TAB_VIEW_PERMISSIONS[route] || hasPermission(TAB_VIEW_PERMISSIONS[route])) || item.route;

export const sidebarPaths = (): Set<string> => {
    const paths = new Set<string>();
    const collect = (item: MenuItem) => {
        if (item.route) paths.add(item.route);
        item.children?.forEach(collect);
    };
    constructionSections.forEach(section => section.items.forEach(collect));
    return paths;
};

const patternMatchesPath = (pattern: string, pathname: string): boolean => {
    if (pattern === pathname) return true;
    const expression = "^" + pattern
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/:[^/]+/g, "[^/]+") + "$";
    return new RegExp(expression).test(pathname);
};

export const activeMenuItemId = (sections: MenuSection[], pathname: string): string | undefined => {
    let active: { id: string; length: number; depth: number } | undefined;
    const visit = (item: MenuItem, depth: number) => {
        for (const route of item.matchRoutes || (item.route ? [item.route] : [])) {
            if (patternMatchesPath(route, pathname) &&
                (!active || route.length > active.length || (route.length === active.length && depth > active.depth))) {
                active = { id: item.id, length: route.length, depth };
            }
        }
        item.children?.forEach(child => visit(child, depth + 1));
    };
    sections.forEach(section => section.items.forEach(item => visit(item, 0)));
    return active?.id;
};

export const sectionContainsItem = (section: MenuSection, itemId: string | undefined): boolean => {
    const contains = (item: MenuItem): boolean => item.id === itemId || !!item.children?.some(contains);
    return !!itemId && section.items.some(contains);
};
