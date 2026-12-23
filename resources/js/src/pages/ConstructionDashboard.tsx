import { useMemo } from "react";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import {
    Building2, CalendarClock, ChartColumn, CircleCheck, Clock3, FolderKanban, HardHat, Handshake,
    Package, Receipt, TrendingDown, TrendingUp, Truck, UserRoundCheck, Users, Wallet, Warehouse, Wrench, type LucideIcon,
} from "lucide-react";
import { isoDate } from "../components/DatePicker";
import DateTimeNow from "../components/DateTimeNow";
import { MODULE_VISUALS, RecordThumbnail } from "../components/ModuleVisual";
import { APPROVAL_SERIES, BarRows, CountStrip, CurrencySelect, DonutChart, EmptyNote, Figure, FigurePanel, MonthlyChart, OverviewCard, OverviewErrors, OverviewLoading, PROJECT_STATUSES } from "../components/OverviewParts";
import PageHead from "../components/PageHead";
import StatusBadge from "../components/StatusBadge";
import { useConstructionOverview } from "../hooks/useConstructionOverview";
import { counted, currencyOf, expenseGroup, amountOf, money, monthlyFigures, percent, periodTotals, PeriodTotals, projectFigures, shortDate, statusLabel, sumAmounts } from "../lib/constructionFigures";
import { useT } from "../lib/i18n";
import { ConstructionRecord, ConstructionResourceKey } from "../services/constructionOverview";
import type { IRootState } from "../store";

const COUNTS: { key: ConstructionResourceKey; label: string; to: string; icon: LucideIcon; tone: "primary" | "teal" | "orange" | "secondary" }[] = [
    { key: "projects", label: "Projects", to: "/construction/projects", icon: FolderKanban, tone: "primary" },
    { key: "employees", label: "Employees", to: "/construction/employees", icon: Users, tone: "teal" },
    { key: "customers", label: "Customers", to: "/construction/customers", icon: Handshake, tone: "orange" },
    { key: "suppliers", label: "Suppliers", to: "/construction/suppliers", icon: Truck, tone: "secondary" },
    { key: "materials", label: "Materials", to: "/construction/materials", icon: Package, tone: "primary" },
    { key: "warehouses", label: "Warehouses", to: "/construction/warehouses", icon: Warehouse, tone: "teal" },
    { key: "equipment", label: "Equipment", to: "/construction/equipment", icon: Wrench, tone: "orange" },
    { key: "subcontractors", label: "Subcontractors", to: "/construction/subcontractors", icon: HardHat, tone: "secondary" },
];

const newest = (rows: ConstructionRecord[]) => [...rows].sort((a, b) => Number(b.id) - Number(a.id)).slice(0, 5);
const daysUntil = (date: string, today: string) => Math.round((Date.parse(date.slice(0, 10)) - Date.parse(today)) / 86_400_000);
const deadlineText = (days: number) => {
    const count = Math.abs(days);
    if (!days) return "Due today";
    return `${counted(count, "day")} ${days < 0 ? "overdue" : "left"}`;
};

const ProjectThumb = ({ project }: { project: ConstructionRecord }) => <RecordThumbnail src={project.image_url} fallbackSrc={MODULE_VISUALS.projects.src} alt="" />;

export default function ConstructionDashboard() {
    const { tr } = useT();
    const user = useSelector((state: IRootState) => state.auth.user);
    const { loading, refresh, resource, projects, expenses, revenues, errors, currencies, currency, setCurrency } = useConstructionOverview();
    const today = isoDate(new Date());

    const figures = useMemo(() => {
        const [year, month] = today.split("-").map(Number);
        const inCurrency = expenses.filter((row) => currencyOf(row) === currency);
        const accepted = inCurrency.filter((row) => expenseGroup(row) !== "rejected");
        const contracts = projects.filter((row) => currencyOf(row) === currency && row.status !== "cancelled");
        const approved = accepted.filter((row) => expenseGroup(row) === "approved");
        const pending = accepted.filter((row) => expenseGroup(row) === "pending");
        return {
            contracts, approved, pending,
            revenue: periodTotals(revenues.filter((row) => currencyOf(row) === currency), "revenue_date"),
            expense: periodTotals(accepted, "expense_date"),
            months: monthlyFigures(inCurrency, [], isoDate(new Date(year, month - 6, 1)), today),
            spending: projectFigures(projects, expenses, currency)
                .filter((row) => row.approved + row.pending > 0)
                .sort((a, b) => (b.used ?? 0) - (a.used ?? 0) || b.approved - a.approved)
                .slice(0, 5),
        };
    }, [projects, expenses, revenues, currency, today]);

    const deadlines = useMemo(() => projects
        .filter((row) => row.planned_end_date && !["completed", "cancelled"].includes(String(row.status)))
        .sort((a, b) => String(a.planned_end_date).localeCompare(String(b.planned_end_date)))
        .slice(0, 5), [projects]);

    const statuses = PROJECT_STATUSES
        .map((status) => ({ ...status, label: statusLabel(status.key), value: projects.filter((row) => row.status === status.key).length }))
        .filter((status) => status.value > 0);

    const staff = resource("employees");
    const staffStatuses = [...new Set(staff.rows.map((row) => String(row.status || "unspecified")))]
        .map((status) => ({ status, count: staff.rows.filter((row) => String(row.status || "unspecified") === status).length }))
        .sort((a, b) => b.count - a.count);

    const show = (key: ConstructionResourceKey) => resource(key).allowed && !resource(key).error;
    const showProjects = show("projects");
    const showExpenses = show("expenses");
    const periods = (totals: PeriodTotals): Figure[] => [
        { label: "Today", value: money(totals.today, currency), note: `${tr("Yesterday")}: ${money(totals.yesterday, currency)}` },
        { label: "This week", value: money(totals.week, currency), note: `${tr("Last week")}: ${money(totals.lastWeek, currency)}` },
        { label: "This month", value: money(totals.month, currency), note: `${tr("Last month")}: ${money(totals.lastMonth, currency)}` },
    ];
    const totals: Figure[] = [
        ...(showProjects ? [{ tone: "primary" as const, icon: Wallet, label: "Contract Value", value: money(sumAmounts(figures.contracts, "contract_amount"), currency), note: counted(figures.contracts.length, "project") }] : []),
        ...(showExpenses ? [
            { tone: "teal" as const, icon: CircleCheck, label: "Approved Expenses", value: money(sumAmounts(figures.approved), currency), note: counted(figures.approved.length, "expense") },
            { tone: "orange" as const, icon: Clock3, label: "Waiting for Approval", value: money(sumAmounts(figures.pending), currency), note: counted(figures.pending.length, "expense") },
        ] : []),
    ];
    const waiting = expenses.filter((row) => expenseGroup(row) === "pending").length;

    return (
        <div className="ov-page ov-page--color">
            <PageHead
                title={`${tr("Welcome")}, ${user?.name || ""}`}
                description={showExpenses && waiting ? `${waiting} ${waiting === 1 ? "expense is" : "expenses are"} waiting for approval` : "Here is what is happening across your projects"}
                onRefresh={() => void refresh()}
                beforeTools={<DateTimeNow />}
            >
                <CurrencySelect currencies={currencies} value={currency} onChange={setCurrency} />
            </PageHead>
            <OverviewErrors errors={errors} onRetry={() => void refresh()} />

            {loading ? <OverviewLoading /> : <>
                <CountStrip counts={COUNTS.filter(({ key }) => show(key)).map((item) => ({ ...item, value: resource(item.key).total.toLocaleString("en-US") }))} />
                <div className="ov-panels">
                    {show("revenues") && <FigurePanel tone="teal" icon={TrendingUp} title="Revenue" figures={periods(figures.revenue)} />}
                    {showExpenses && <FigurePanel tone="orange" icon={TrendingDown} title="Expenses" figures={periods(figures.expense)} />}
                </div>
                <FigurePanel figures={totals} />

                <div className="ov-grid">
                    {showExpenses && <OverviewCard className="ov-span-8" icon={ChartColumn} title="Expenses in the Last 6 Months" link={{ to: "/dashboard/analysis", label: "Open analysis" }}>
                        <MonthlyChart data={figures.months} currency={currency} series={APPROVAL_SERIES} look="area" />
                    </OverviewCard>}

                    {showProjects && <OverviewCard className="ov-span-4" icon={Building2} title="Project Status">
                        {!statuses.length ? <EmptyNote>No projects yet.</EmptyNote> : <DonutChart slices={statuses} total={String(projects.length)} caption="Projects" />}
                    </OverviewCard>}

                    {showProjects && <OverviewCard className="ov-span-4" icon={FolderKanban} title="Recent Projects" link={{ to: "/construction/projects" }}>
                        {!projects.length ? <EmptyNote>No projects yet.</EmptyNote> : <ul className="ov-list">
                            {newest(projects).map((project) => <li key={project.id}>
                                <ProjectThumb project={project} />
                                <div><Link to={`/construction/projects/${project.id}`}>{project.name}</Link><small>{money(amountOf(project.contract_amount), currencyOf(project))}</small></div>
                                <StatusBadge value={statusLabel(project.status)} />
                            </li>)}
                        </ul>}
                    </OverviewCard>}

                    {showProjects && <OverviewCard className="ov-span-4" icon={CalendarClock} title="Next Deadlines" link={{ to: "/construction/projects" }}>
                        {!deadlines.length ? <EmptyNote>No open project has an end date.</EmptyNote> : <ul className="ov-list">
                            {deadlines.map((project) => {
                                const days = daysUntil(String(project.planned_end_date), today);
                                return <li key={project.id}>
                                    <ProjectThumb project={project} />
                                    <div><Link to={`/construction/projects/${project.id}`}>{project.name}</Link><small>{shortDate(project.planned_end_date)}</small></div>
                                    <span className={`ov-days ${days < 0 ? "is-late" : days <= 30 ? "is-soon" : ""}`}>{deadlineText(days)}</span>
                                </li>;
                            })}
                        </ul>}
                    </OverviewCard>}

                    {showExpenses && <OverviewCard className="ov-span-4" icon={Receipt} title="Recent Expenses" link={{ to: "/construction/construction-expenses" }}>
                        {!expenses.length ? <EmptyNote>No expenses yet.</EmptyNote> : <ul className="ov-list">
                            {newest(expenses).map((expense) => <li key={expense.id}>
                                <div><b>{expense.description || expense.expense_no}</b><small>{shortDate(expense.expense_date)}</small></div>
                                <div className="is-end"><b>{money(amountOf(expense.amount), currencyOf(expense))}</b><StatusBadge value={statusLabel(expense.status)} /></div>
                            </li>)}
                        </ul>}
                    </OverviewCard>}

                    {showProjects && showExpenses && <OverviewCard className="ov-span-8" icon={Wallet} title="Contract Used by Project" link={{ to: "/dashboard/analysis", label: "All projects" }}>
                        {!figures.spending.length ? <EmptyNote>No project has expenses yet.</EmptyNote> : <BarRows items={figures.spending.map((row) => ({
                            key: String(row.project.id),
                            label: String(row.project.name),
                            value: percent(row.used),
                            share: row.used ?? 0,
                            danger: (row.used ?? 0) > 100,
                            note: `${money(row.approved, currency)} approved of ${money(row.contract, currency)}`,
                        }))} />}
                    </OverviewCard>}

                    {show("employees") && <OverviewCard className="ov-span-4" icon={UserRoundCheck} title="Employees by Status" link={{ to: "/construction/employees" }}>
                        {!staffStatuses.length ? <EmptyNote>No employees yet.</EmptyNote> : <BarRows items={staffStatuses.map(({ status, count }) => ({
                            key: status, label: statusLabel(status), value: String(count), share: (count / staff.rows.length) * 100,
                        }))} />}
                    </OverviewCard>}
                </div>
            </>}
        </div>
    );
}
