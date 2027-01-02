import type {
    MenuItem,
    MenuSection,
    SidebarAccess,
    SidebarAccessChecker,
} from "../types/sidebar";
import type { IconName } from "../components/Icon";
import { SETTINGS_PERMISSIONS } from "./settingsNavigation";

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
            link("site-reports", "Site Reports", "image", "/construction/site-reports", ["view site reports"]),
            link("work-categories", "Departments", "settings", "/construction/work-categories", ["view work categories"]),
        ],
    },
    {
        id: "people",
        label: "People",
        items: [
            {
                ...link("employees", "Employees", "users", "/construction/employees", ["view employees", "view positions"]),
                matchRoutes: ["/construction/employees", "/construction/positions"],
            },
            link("customers", "Customers", "users", "/construction/customers", ["view customers"]),
            link("site-workers", "Site Workers", "users", "/construction/site-workers", ["view site workers"]),
            {
                ...link("attendance", "Attendance", "calendar", "/construction/attendance", ["view attendance", "view payroll periods"]),
                matchRoutes: ["/construction/attendance", "/construction/weekly-salaries"],
            },
        ],
    },
    {
        id: "inventory-equipment",
        label: "Equipment",
        items: [
            {
                ...link("equipment", "Equipment", "settings", "/construction/materials", ["view materials", "view equipment"]),
                matchRoutes: ["/construction/materials", "/construction/equipment"],
            },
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
            link("revenues", "Receipts", "money", "/construction/revenues", ["view revenues"]),
            {
                ...link("expenses", "Expense", "receipt", "/construction/construction-expenses", ["view construction expenses", "view expense categories"]),
                matchRoutes: [
                    "/construction/construction-expenses",
                    "/construction/expense-categories",
                    "/construction/expense-payments",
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
        permissions: ["view reports"],
        items: [
            link("reports", "Reports", "chart", "/construction/reports", ["view reports"]),
        ],
    },
    {
        id: "system",
        label: "System",
        permissions: ["view users", ...SETTINGS_PERMISSIONS, "view logs", "view trash items"],
        items: [
            {
                ...link("administration", "Administration", "settings", "/users", ["view users", ...SETTINGS_PERMISSIONS]),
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

/** One of these opens the page, so a menu never leads someone to a page they may not see. */
const TAB_VIEW_PERMISSIONS: Record<string, string[]> = {
    "/construction/positions": ["view positions"],
    "/construction/attendance": ["view attendance"],
    "/construction/weekly-salaries": ["view payroll periods"],
    "/construction/transactions": ["view transactions"],
    "/construction/payment-methods": ["view payment methods"],
    "/construction/waafi": ["view waafi settings"],
    "/construction/materials": ["view materials"],
    "/construction/equipment": ["view equipment"],
    "/construction/expense-categories": ["view expense categories"],
    "/construction/construction-expenses": ["view construction expenses"],
    "/construction/expense-payments": ["view construction expenses"],
    "/users": ["view users"],
    "/settings": SETTINGS_PERMISSIONS,
    "/logs": ["view logs"],
    "/trash": ["view trash items"],
};

export const resolvedItemRoute = (item: MenuItem, hasPermission: (permission: string) => boolean): string | undefined =>
    item.matchRoutes?.find(route => !TAB_VIEW_PERMISSIONS[route] || TAB_VIEW_PERMISSIONS[route].some(hasPermission)) || item.route;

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
