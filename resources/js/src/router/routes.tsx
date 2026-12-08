import React, { lazy, Suspense } from "react";
import { Navigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { ENTITIES, MOVED_PATHS, PATHS } from "../lib/entities";
import type { IRootState } from "../store";
import Unauthorized from "../pages/Unauthorized";

// every page is loaded when it is first opened (smaller first download)
const Home = lazy(() => import("../pages/Home"));
const ConstructionDashboard = lazy(() => import("../pages/ConstructionDashboard"));
const ConstructionAnalysis = lazy(() => import("../pages/ConstructionAnalysis"));
const ConstructionReports = lazy(() => import("../pages/ConstructionReports"));
const ProjectsPage = lazy(() => import("../pages/ProjectsPage"));
const WorkCategoriesPage = lazy(() => import("../pages/WorkCategoriesPage"));
const ConstructionResourcePage = lazy(() => import("../pages/ConstructionResourcePage"));
const Login = lazy(() => import("../pages/Login"));
const NotFound = lazy(() => import("../pages/NotFound"));
const Users = lazy(() => import("../pages/Users"));
const Roles = lazy(() => import("../pages/Roles"));
const Settings = lazy(() => import("../pages/Settings"));
const SystemPage = lazy(() => import("../pages/SystemPage"));
const EntityPage = lazy(() => import("../pages/EntityPage"));
const Attendance = lazy(() => import("../pages/Attendance"));
const ReportCards = lazy(() => import("../pages/ReportCards"));
const ClassChanges = lazy(() => import("../pages/ClassChanges"));
const ExamSeating = lazy(() => import("../pages/ExamSeating"));
const Timetable = lazy(() => import("../pages/Timetable"));
const Results = lazy(() => import("../pages/Results"));
const Reports = lazy(() => import("../pages/Reports"));
const PricingEngine = lazy(() => import("../pages/PricingEngine"));
const StudentCharges = lazy(() => import("../pages/StudentCharges"));
const Transactions = lazy(() => import("../pages/finance/Transactions"));
const ResponsibleFinance = lazy(() => import("../pages/ResponsibleFinance"));
const OnlineExams = lazy(() => import("../pages/OnlineExams"));
const OnlineExamCreate = lazy(() => import("../pages/OnlineExamCreate"));
const OnlineExamEdit = lazy(() => import("../pages/OnlineExamEdit"));
const OnlineExamQuestions = lazy(() => import("../pages/OnlineExamQuestions"));
const OnlineExamRoom = lazy(() => import("../pages/OnlineExamRoom"));
const StudentModulePage = lazy(() => import("../pages/students/StudentModulePage"));
const TeacherClasses = lazy(() => import("../pages/teacher/TeacherClasses"));
const TeacherLessonSetup = lazy(() => import("../pages/teacher/TeacherLessonSetup"));
const ParentChildren = lazy(() => import("../pages/parent/ParentChildren"));
const ParentAttendance = lazy(() => import("../pages/parent/ParentAttendance"));
const ParentResults = lazy(() => import("../pages/parent/ParentResults"));
const ParentFees = lazy(() => import("../pages/parent/ParentFees"));
const ParentReports = lazy(() => import("../pages/parent/ParentReports"));
const ParentNotices = lazy(() => import("../pages/parent/ParentNotices"));
const PayrollPage = lazy(() => import("../pages/payroll/PayrollPage"));
const Profile = lazy(() => import("../pages/Profile"));

const page = (element: React.ReactNode) => <Suspense fallback={<div className="page-loading">Loading…</div>}>{element}</Suspense>;

export type RouteConfig = {
    path: string;
    element: React.ReactNode;
    layout: "default" | "blank";
    isPublic?: boolean;
    permissions?: string[];
};

const RedirectToDashboard = () => {
    const user = useSelector((state: IRootState) => state.auth.user);
    const isStudent = user?.roles?.some(role => role.name.toLowerCase() === "student");
    return <Navigate to={isStudent ? PATHS.myOnlineExams : "/dashboard"} replace />;
};

/** Dashboard access is role-bound so a stray permission cannot expose the admin home. */
const DashboardLanding = ({ analysis = false }: { analysis?: boolean }) => {
    const user = useSelector((state: IRootState) => state.auth.user);
    const canViewDashboard = user?.permissions?.some(permission => permission.name === "view dashboard");
    return canViewDashboard ? page(analysis ? <ConstructionAnalysis /> : <ConstructionDashboard />) : <Unauthorized />;
};

/** Only parent accounts may open the dedicated guardian portal routes. */
const ParentOnly = ({ element }: { element: React.ReactNode }) => {
    const user = useSelector((state: IRootState) => state.auth.user);
    const isParent = !!user?.roles?.some(role => role.name.toLowerCase() === "parent");
    return isParent ? page(element) : <Unauthorized />;
};

export const publicRoutes: RouteConfig[] = [
    {
        path: "/auth/login",
        element: page(<Login />),
        layout: "blank",
        isPublic: true,
    },
];

const schoolFeatureRoutes: RouteConfig[] = [
    // record-based modules (students, parents, classes, subjects, exams, certificates, expenses …)
    ...ENTITIES.filter(entity => entity.key !== "feeStructure" && entity.key !== "payroll").map(entity => ({ path: entity.path, element: page(<EntityPage />), layout: "default" as const })),
    { path: PATHS.payroll, element: page(<PayrollPage mode="charges" />), layout: "default", permissions: ["view payroll"] },
    { path: PATHS.payrollPayments, element: page(<PayrollPage mode="payments" />), layout: "default", permissions: ["view payroll"] },
    { path: PATHS.studentStatus, element: page(<StudentModulePage mode="status"/>), layout: "default", permissions: ["view students"] },
    { path: PATHS.studentOverview, element: page(<StudentModulePage mode="overview"/>), layout: "default", permissions: ["view students"] },
    { path: "/academics/class-timetable", element: page(<Timetable />), layout: "default" },
    { path: "/academics/teacher-timetable", element: page(<Timetable />), layout: "default" },
    { path: "/attendance/students", element: page(<Attendance />), layout: "default" },
    { path: "/attendance/students/:classId", element: page(<Attendance />), layout: "default" },
    { path: "/attendance/staff", element: page(<Attendance />), layout: "default" },
    { path: PATHS.examAttendance, element: page(<Attendance />), layout: "default" },
    { path: PATHS.examResults, element: page(<Results />), layout: "default" },
    { path: PATHS.reportCards, element: page(<ReportCards />), layout: "default" },
    { path: PATHS.academicTransfers, element: page(<ClassChanges mode="academic" />), layout: "default", permissions: ["view transfers"] },
    { path: PATHS.branchTransfers, element: page(<ClassChanges mode="branch" />), layout: "default", permissions: ["view transfers"] },
    { path: PATHS.classTransfers, element: page(<ClassChanges mode="class" />), layout: "default", permissions: ["view transfers"] },
    { path: PATHS.examSeating, element: page(<ExamSeating />), layout: "default" },
    { path: PATHS.onlineExamCreate, element: page(<OnlineExamCreate />), layout: "default", permissions: ["manage online exams"] },
    { path: "/exams/online/:id/edit", element: page(<OnlineExamEdit />), layout: "default", permissions: ["manage online exams"] },
    { path: "/exams/online/:id/questions", element: page(<OnlineExamQuestions />), layout: "default", permissions: ["manage online exams"] },
    { path: PATHS.onlineExams, element: page(<OnlineExams mode="manage" />), layout: "default", permissions: ["manage online exams"] },
    { path: "/student/online-exams/:id/take", element: page(<OnlineExamRoom />), layout: "blank", permissions: ["take online exams"] },
    // Taking an exam is the portal's only required permission. Results may be
    // hidden by the teacher, but must never block a student from their portal.
    { path: PATHS.myOnlineExams, element: page(<OnlineExams mode="student" />), layout: "default", permissions: ["take online exams"] },
    // renamed pages: old addresses open the new page
    ...Object.entries(MOVED_PATHS).map(([from, to]) => ({ path: from, element: <Navigate to={to} replace />, layout: "default" as const })),
    // grades now live in Settings
    { path: "/exams/grades", element: <Navigate to="/settings?section=grading" replace />, layout: "default" },
    { path: "/finance/charges", element: page(<StudentCharges />), layout: "default" },
    { path: "/system/operations", element: <Navigate to="/logs" replace />, layout: "default" },
    { path: "/system/administration", element: <Navigate to="/users" replace />, layout: "default" },
    { path: PATHS.studentTransactions, element: page(<Transactions />), layout: "default" },
    { path: PATHS.responsibleCharges, element: page(<ResponsibleFinance mode="charges" />), layout: "default", permissions: ["view charges"] },
    { path: PATHS.responsiblePayments, element: page(<ResponsibleFinance mode="payments" />), layout: "default", permissions: ["view receipts"] },
    { path: PATHS.paymentPlans, element: page(<ResponsibleFinance mode="plans" />), layout: "default", permissions: ["view charges"] },
    // fees are now managed in the Pricing Engine
    { path: "/finance/structure", element: <Navigate to="/pricing-engine?tab=fees" replace />, layout: "default" },
    { path: "/reports", element: page(<Reports />), layout: "default" },
    { path: "/reports/:slug", element: page(<Reports />), layout: "default" },
    { path: "/teacher/classes", element: page(<TeacherClasses />), layout: "default" },
    { path: PATHS.teacherLessons, element: page(<TeacherLessonSetup />), layout: "default", permissions: ["view teacher portal"] },
    { path: "/parent/children", element: <ParentOnly element={<ParentChildren />} />, layout: "default" },
    { path: "/parent/attendance", element: <ParentOnly element={<ParentAttendance />} />, layout: "default" },
    { path: "/parent/results", element: <ParentOnly element={<ParentResults />} />, layout: "default" },
    { path: "/parent/fees", element: <ParentOnly element={<ParentFees />} />, layout: "default" },
    { path: "/parent/reports", element: <ParentOnly element={<ParentReports />} />, layout: "default" },
    { path: "/parent/notices", element: <ParentOnly element={<ParentNotices />} />, layout: "default" },
];

const constructionResourcePermissions: Record<string, string> = {
    "material-categories": "material categories",
    materials: "materials",
    departments: "departments",
    positions: "positions",
    employees: "employees",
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
    "payroll-periods": "payroll periods",
};

const constructionFeatureRoutes: RouteConfig[] = Object.entries(constructionResourcePermissions).map(([resource, permission]) => ({
    path: `/construction/${resource}`,
    element: page(<ConstructionResourcePage resource={resource} />),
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
