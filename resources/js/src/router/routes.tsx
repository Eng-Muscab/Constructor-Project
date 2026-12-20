import React, { lazy, Suspense } from "react";
import { Navigate } from "react-router-dom";
import { useSelector } from "react-redux";
import AppLoader from "../components/AppLoader";
import type { IRootState } from "../store";
import Unauthorized from "../pages/Unauthorized";
import { authUtils } from "../utils/auth";

// every page is loaded when it is first opened (smaller first download)
const ConstructionDashboard = lazy(() => import("../pages/ConstructionDashboard"));
const ConstructionAnalysis = lazy(() => import("../pages/ConstructionAnalysis"));
const ConstructionReports = lazy(() => import("../pages/ConstructionReports"));
const ProjectsPage = lazy(() => import("../pages/ProjectsPage"));
const PayrollPage = lazy(() => import("../pages/PayrollPage"));
const WorkCategoriesPage = lazy(() => import("../pages/WorkCategoriesPage"));
const ConstructionResourcePage = lazy(() => import("../pages/ConstructionResourcePage"));
const ConstructionRecordDetails = lazy(() => import("../pages/ConstructionRecordDetails"));
const Login = lazy(() => import("../pages/Login"));
const WebsiteHomePage = lazy(() => import("../pages/website/HomePage"));
const WebsiteAboutPage = lazy(() => import("../pages/website/AboutPage"));
const WebsiteServicesPage = lazy(() => import("../pages/website/ServicesPage"));
const WebsiteServiceDetailPage = lazy(() => import("../pages/website/ServiceDetailPage"));
const WebsiteProjectsPage = lazy(() => import("../pages/website/ProjectsPage"));
const WebsiteProjectDetailPage = lazy(() => import("../pages/website/ProjectDetailPage"));
const WebsiteContactPage = lazy(() => import("../pages/website/ContactPage"));
const NotFound = lazy(() => import("../pages/NotFound"));
const Users = lazy(() => import("../pages/Users"));
const Roles = lazy(() => import("../pages/Roles"));
const Settings = lazy(() => import("../pages/Settings"));
const SystemPage = lazy(() => import("../pages/SystemPage"));
const Profile = lazy(() => import("../pages/Profile"));
const NotificationsPage = lazy(() => import("../pages/NotificationsPage"));

const page = (element: React.ReactNode) => <Suspense fallback={<AppLoader full={false} />}>{element}</Suspense>;

export type RouteConfig = {
    path: string;
    element: React.ReactNode;
    layout: "default" | "blank";
    isPublic?: boolean;
    permissions?: string[];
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
    "material-categories": "material categories",
    materials: "materials",
    departments: "departments",
    positions: "positions",
    employees: "employees",
    customers: "customers",
    suppliers: "suppliers",
    warehouses: "warehouses",
    equipment: "equipment",
    subcontractors: "subcontractors",
    "chart-of-accounts": "chart of accounts",
    "cash-accounts": "cash accounts",
    "bank-accounts": "bank accounts",
    "expense-categories": "expense categories",
    "construction-expenses": "construction expenses",
    "fiscal-periods": "fiscal periods",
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
    suppliers: "suppliers",
    materials: "materials",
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
        permissions: ["view dashboard"],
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
        permissions: ["manage settings"],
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
