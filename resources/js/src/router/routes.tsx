import { SETTINGS_PERMISSIONS } from "../lib/settingsNavigation";
import React, { Suspense } from "react";
import { Navigate } from "react-router-dom";
import { useSelector } from "react-redux";
import AppLoader from "../components/AppLoader";
import { lazyPage } from "../lib/lazyPage";
import type { IRootState } from "../store";
import Unauthorized from "../pages/Unauthorized";
import { authUtils } from "../utils/auth";

// every page is loaded when it is first opened (smaller first download)
const ConstructionDashboard = lazyPage(() => import("../pages/ConstructionDashboard"));
const ConstructionAnalysis = lazyPage(() => import("../pages/ConstructionAnalysis"));
const ConstructionReports = lazyPage(() => import("../pages/ConstructionReports"));
const ProjectsPage = lazyPage(() => import("../pages/ProjectsPage"));
const PayrollPage = lazyPage(() => import("../pages/PayrollPage"));
const ExpensePaymentsPage = lazyPage(() => import("../pages/ExpensePaymentsPage"));
const WaafiPage = lazyPage(() => import("../pages/WaafiPage"));
const SiteReportsPage = lazyPage(() => import("../pages/SiteReportsPage"));
const AttendancePage = lazyPage(() => import("../pages/AttendancePage"));
const SiteWorkersPage = lazyPage(() => import("../pages/SiteWorkersPage"));
const WeeklySalariesPage = lazyPage(() => import("../pages/WeeklySalariesPage"));
const TransactionsPage = lazyPage(() => import("../pages/TransactionsPage"));
const WorkCategoriesPage = lazyPage(() => import("../pages/WorkCategoriesPage"));
const ConstructionResourcePage = lazyPage(() => import("../pages/ConstructionResourcePage"));
const ConstructionRecordDetails = lazyPage(() => import("../pages/ConstructionRecordDetails"));
const Login = lazyPage(() => import("../pages/Login"));
const NotFound = lazyPage(() => import("../pages/NotFound"));
const Users = lazyPage(() => import("../pages/Users"));
const Roles = lazyPage(() => import("../pages/Roles"));
const Settings = lazyPage(() => import("../pages/Settings"));
const SystemPage = lazyPage(() => import("../pages/SystemPage"));
const Profile = lazyPage(() => import("../pages/Profile"));
const WebsiteHomePage = lazyPage(() => import("../pages/website/HomePage"));
const WebsiteAboutPage = lazyPage(() => import("../pages/website/AboutPage"));
const WebsiteServicesPage = lazyPage(() => import("../pages/website/ServicesPage"));
const WebsiteServiceDetailPage = lazyPage(() => import("../pages/website/ServiceDetailPage"));
const WebsiteProjectsPage = lazyPage(() => import("../pages/website/ProjectsPage"));
const WebsiteProjectDetailPage = lazyPage(() => import("../pages/website/ProjectDetailPage"));
const WebsiteContactPage = lazyPage(() => import("../pages/website/ContactPage"));
const NotificationsPage = lazyPage(() => import("../pages/NotificationsPage"));

const page = (element: React.ReactNode) => <Suspense fallback={<AppLoader full={false} />}>{element}</Suspense>;

export type RouteConfig = {
    path: string;
    element: React.ReactNode;
    layout: "default" | "blank";
    isPublic?: boolean;
    /** All of these are needed. */
    permissions?: string[];
    /** One of these is enough. */
    anyPermission?: string[];
};

const RedirectToDashboard = () => <Navigate to={authUtils.getHomePage()} replace />;

const DashboardLanding = ({ analysis = false }: { analysis?: boolean }) => {
    const user = useSelector((state: IRootState) => state.auth.user);
    const canViewDashboard = user?.permissions?.some(permission => permission.name === "view dashboard");
    return canViewDashboard ? page(analysis ? <ConstructionAnalysis /> : <ConstructionDashboard />) : <Unauthorized />;
};

export const publicRoutes: RouteConfig[] = [
    {
        path: "/auth/login",
        element: page(<Login />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website",
        element: page(<WebsiteHomePage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/about",
        element: page(<WebsiteAboutPage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/services",
        element: page(<WebsiteServicesPage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/services/:slug",
        element: page(<WebsiteServiceDetailPage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/projects",
        element: page(<WebsiteProjectsPage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/projects/:id",
        element: page(<WebsiteProjectDetailPage />),
        layout: "blank",
        isPublic: true,
    },
    {
        path: "/website/contact",
        element: page(<WebsiteContactPage />),
        layout: "blank",
        isPublic: true,
    },
];

const constructionResourcePermissions: Record<string, string> = {
    positions: "positions",
    employees: "employees",
    customers: "customers",
    materials: "materials",
    equipment: "equipment",
    "payment-methods": "payment methods",
    "expense-categories": "expense categories",
    "construction-expenses": "construction expenses",
    revenues: "revenues",
};

const constructionFeatureRoutes: RouteConfig[] = Object.entries(constructionResourcePermissions).map(([resource, permission]) => ({
    path: `/construction/${resource}`,
    element: page(<ConstructionResourcePage resource={resource} />),
    layout: "default",
    permissions: [`view ${permission}`],
}));

const constructionDetailPermissions: Record<string, string> = {
    employees: "employees",
    customers: "customers",
    projects: "projects",
};

const constructionDetailRoutes: RouteConfig[] = Object.entries(constructionDetailPermissions).map(([resource, permission]) => ({
    path: `/construction/${resource}/:id`,
    element: page(<ConstructionRecordDetails resource={resource}/>),
    layout: "default",
    permissions: [`view ${permission}`],
}));

export const protectedRoutes: RouteConfig[] = [
    {
        path: "/",
        element: <RedirectToDashboard />,
        layout: "default",
    },
    { path: "/profile", element: page(<Profile />), layout: "default" },
    { path: "/notifications", element: page(<NotificationsPage />), layout: "default" },
    {
        path: "/dashboard",
        element: <DashboardLanding />,
        layout: "default",
    },
    {
        path: "/dashboard/analysis",
        element: <DashboardLanding analysis />,
        layout: "default",
        permissions: ["view dashboard"],
    },
    {
        path: "/construction/reports",
        element: page(<ConstructionReports />),
        layout: "default",
        permissions: ["view reports"],
    },
    {
        path: "/construction/expense-payments",
        element: page(<ExpensePaymentsPage />),
        layout: "default",
        permissions: ["view construction expenses"],
    },
    {
        path: "/construction/payroll-periods",
        element: page(<PayrollPage />),
        layout: "default",
        permissions: ["view payroll periods"],
    },
    {
        path: "/reports",
        element: <Navigate to="/construction/reports" replace />,
        layout: "default",
    },
    {
        path: "/users",
        element: page(<Users />),
        layout: "default",
        permissions: ["view users"],
    },
    {
        path: "/roles",
        element: page(<Roles />),
        layout: "default",
        permissions: ["view roles"],
    },
    {
        path: "/settings",
        element: page(<Settings />),
        layout: "default",
        anyPermission: SETTINGS_PERMISSIONS,
    },
    {
        path: "/logs",
        element: page(<SystemPage />),
        layout: "default",
        permissions: ["view logs"],
    },
    {
        path: "/trash",
        element: page(<SystemPage />),
        layout: "default",
        permissions: ["view trash items"],
    },
    {
        path: "/construction/projects",
        element: page(<ProjectsPage />),
        layout: "default",
        permissions: ["view projects"],
    },
    {
        path: "/construction/site-reports",
        element: page(<SiteReportsPage />),
        layout: "default",
        permissions: ["view site reports"],
    },
    {
        path: "/construction/site-workers",
        element: page(<SiteWorkersPage />),
        layout: "default",
        permissions: ["view site workers"],
    },
    {
        path: "/construction/attendance",
        element: page(<AttendancePage />),
        layout: "default",
        permissions: ["view attendance"],
    },
    {
        path: "/construction/weekly-salaries",
        element: page(<WeeklySalariesPage />),
        layout: "default",
        permissions: ["view payroll periods"],
    },
    {
        path: "/construction/transactions",
        element: page(<TransactionsPage />),
        layout: "default",
        permissions: ["view transactions"],
    },
    {
        path: "/construction/waafi",
        element: page(<WaafiPage />),
        layout: "default",
        permissions: ["view waafi settings"],
    },
    {
        path: "/construction/work-categories",
        element: page(<WorkCategoriesPage />),
        layout: "default",
        permissions: ["view work categories"],
    },
    ...constructionFeatureRoutes,
    ...constructionDetailRoutes,
    {
        path: "/unauthorized",
        element: page(<Unauthorized />),
        layout: "default",
    },
    {
        path: "*",
        element: page(<NotFound />),
        layout: "default",
    },
];

export const routes: RouteConfig[] = [...publicRoutes, ...protectedRoutes];
