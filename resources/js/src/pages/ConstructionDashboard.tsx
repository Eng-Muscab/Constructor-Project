import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    Building2,
    FolderKanban,
    HardHat,
    Package,
    Plus,
    Receipt,
    RefreshCw,
    Truck,
    Users,
    Warehouse,
    Wrench,
} from "lucide-react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Legend,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import {
    ConstructionOverview,
    ConstructionRecord,
    ConstructionResourceKey,
    loadConstructionOverview,
} from "../services/constructionOverview";
import "../styles/construction-overview.css";

type KpiDef = {
    key: ConstructionResourceKey;
    label: string;
    href: string;
    Icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
};

const KPI_CARDS: KpiDef[] = [
    { key: "projects", label: "Projects", href: "/construction/projects", Icon: FolderKanban },
    { key: "employees", label: "Employees", href: "/construction/employees", Icon: Users },
    { key: "materials", label: "Materials", href: "/construction/materials", Icon: Package },
    { key: "warehouses", label: "Warehouses", href: "/construction/warehouses", Icon: Warehouse },
    { key: "suppliers", label: "Suppliers", href: "/construction/suppliers", Icon: Truck },
    { key: "expenses", label: "Expenses", href: "/construction/construction-expenses", Icon: Receipt },
    { key: "equipment", label: "Equipment", href: "/construction/equipment", Icon: Wrench },
    { key: "subcontractors", label: "Subcontractors", href: "/construction/subcontractors", Icon: HardHat },
];

const CHART_COLORS = [
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "var(--chart-4)",
    "var(--chart-5)",
];

function formatStatus(status?: string | null): string {
    if (!status) return "Unspecified";
    return status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function badgeTone(status?: string | null): "success" | "warning" | "danger" | "info" {
    const s = (status || "").toLowerCase();
    if (["active", "approved", "paid", "completed"].includes(s)) return "success";
    if (["cancelled", "rejected", "terminated", "inactive"].includes(s)) return "danger";
    if (["planning", "draft", "submitted"].includes(s)) return "info";
    return "warning";
}

function displayDate(value?: string | null): string {
    return value ? value.slice(0, 10) : "—";
}

function displayAmount(value?: number | string | null, currency?: string | null): string {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return "—";
    return `${currency || "USD"} ${amount.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })}`;
}

function computeHint(key: ConstructionResourceKey, rows: ConstructionRecord[], total: number): string {
    if (total === 0) return "No records yet";
    if (key === "projects" || key === "employees") {
        const activeCount = rows.filter((r) => String(r.status || "").toLowerCase() === "active").length;
        return `${activeCount} active`;
    }
    if (key === "materials" || key === "warehouses" || key === "equipment") {
        const activeCount = rows.filter((r) => Boolean(r.is_active ?? r.status === "available")).length;
        return `${activeCount} active`;
    }
    if (key === "expenses") {
        const thisMonth = new Date().toISOString().slice(0, 7);
        const monthCount = rows.filter((r) => String(r.expense_date || "").startsWith(thisMonth)).length;
        return `+${monthCount} this month`;
    }
    return `${total} in register`;
}

function buildStatusSegments(rows: ConstructionRecord[], orderedKeys?: string[]) {
    const counts = new Map<string, number>();
    if (orderedKeys) {
        orderedKeys.forEach((k) => counts.set(k, 0));
    }
    rows.forEach((row) => {
        const label = formatStatus(typeof row.status === "string" ? row.status : null);
        counts.set(label, (counts.get(label) || 0) + 1);
    });
    return [...counts.entries()].filter(([, c]) => c > 0 || orderedKeys);
}

function StatusStackedCard({
    title,
    subtitle,
    page,
    loading,
    orderedKeys,
    emptyIcon: EmptyIcon,
    emptyText,
    emptyActionLabel,
    emptyActionHref,
}: {
    title: string;
    subtitle: string;
    page: ConstructionOverview["resources"][ConstructionResourceKey] | undefined;
    loading: boolean;
    orderedKeys?: string[];
    emptyIcon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
    emptyText: string;
    emptyActionLabel: string;
    emptyActionHref: string;
}) {
    const rows = page?.rows || [];
    const total = rows.length;
    const segments = buildStatusSegments(rows, orderedKeys);

    return (
        <article className="ce-card" aria-busy={loading}>
            <div className="ce-card__head">
                <div>
                    <h2 className="ce-card__title">{title}</h2>
                    <p className="ce-card__subtitle">{subtitle}</p>
                </div>
            </div>

            {loading ? (
                <>
                    <div className="ce-skeleton ce-skeleton--bar" />
                    <div className="ce-skeleton ce-skeleton--line" />
                </>
            ) : page?.error ? (
                <div className="ce-empty">
                    <p>Data unavailable for your account.</p>
                </div>
            ) : total === 0 ? (
                <div className="ce-empty">
                    <span className="ce-icon-tile">
                        <EmptyIcon size={20} strokeWidth={1.75} />
                    </span>
                    <p>{emptyText}</p>
                    <Link className="ce-btn ce-btn--secondary" to={emptyActionHref}>
                        <Plus size={18} strokeWidth={1.75} /> {emptyActionLabel}
                    </Link>
                </div>
            ) : (
                <>
                    <div className="ce-stacked-bar" role="img" aria-label={`${title} distribution`}>
                        {segments
                            .filter(([, count]) => count > 0)
                            .map(([label, count], idx) => (
                                <span
                                    key={label}
                                    className="ce-stacked-bar__seg"
                                    style={{
                                        width: `${(count / total) * 100}%`,
                                        background: CHART_COLORS[idx % CHART_COLORS.length],
                                    }}
                                    title={`${label}: ${count}`}
                                />
                            ))}
                    </div>
                    <div className="ce-legend-list">
                        {segments.map(([label, count], idx) => {
                            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                            return (
                                <div className="ce-legend-item" key={label}>
                                    <span className="ce-legend-item__left">
                                        <span
                                            className="ce-legend-dot"
                                            style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }}
                                        />
                                        <span className="ce-legend-item__name">{label}</span>
                                    </span>
                                    <span className="ce-legend-item__val">
                                        {count} ({pct}%)
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </article>
    );
}

const BudgetTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="ce-tooltip">
            <strong>{label}</strong>
            {payload.map((entry: any) => (
                <div key={entry.dataKey}>
                    {entry.name}: {Number(entry.value || 0).toLocaleString()}
                </div>
            ))}
        </div>
    );
};

const ConstructionDashboard: React.FC = () => {
    const [overview, setOverview] = useState<ConstructionOverview | null>(null);
    const [loading, setLoading] = useState(true);

    const fetchOverview = useCallback(async () => {
        setLoading(true);
        try {
            const data = await loadConstructionOverview();
            setOverview(data);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchOverview();
    }, [fetchOverview]);

    const resource = (key: ConstructionResourceKey) => overview?.resources[key];
    const projects = resource("projects");
    const employees = resource("employees");
    const expenses = resource("expenses");
    const failures = overview?.errors || [];

    const budgetVsSpent = useMemo(() => {
        const projRows = projects?.rows || [];
        const expRows = expenses?.rows || [];
        const spentByProject = new Map<number, number>();
        expRows.forEach((e) => {
            const pid = Number(e.project_id);
            const amt = Number(e.amount);
            if (Number.isFinite(pid) && Number.isFinite(amt)) {
                spentByProject.set(pid, (spentByProject.get(pid) || 0) + amt);
            }
        });
        return projRows
            .filter((p) => Number(p.contract_amount || 0) > 0 || (p.id && spentByProject.has(p.id)))
            .slice(0, 6)
            .map((p) => ({
                name: String(p.reference || p.name || `#${p.id}`),
                Budget: Number(p.contract_amount || 0),
                Spent: p.id ? spentByProject.get(p.id) || 0 : 0,
            }));
    }, [projects?.rows, expenses?.rows]);

    return (
        <section className="ce-page">
            <header className="ce-header">
                <div className="ce-header__copy">
                    <p className="ce-eyebrow">CONSTRUCTION ERP</p>
                    <h1 className="ce-title">Dashboard</h1>
                    <p className="ce-subtitle">
                        Live totals and recent activity across projects, workforce, inventory and finance.
                    </p>
                </div>
                <div className="ce-header__actions">
                    <Link className="ce-btn ce-btn--secondary" to="/construction/construction-expenses">
                        <Plus size={20} strokeWidth={1.75} /> New expense
                    </Link>
                    <Link className="ce-btn ce-btn--primary" to="/construction/projects">
                        <Plus size={20} strokeWidth={1.75} /> Open projects
                    </Link>
                </div>
            </header>

            {failures.length > 0 && (
                <div className="ce-banner-warn" role="status">
                    <span>
                        Some figures could not be loaded: {failures.join(", ")}. Check the related module permissions.
                    </span>
                    <button type="button" className="ce-btn ce-btn--secondary" onClick={() => void fetchOverview()}>
                        <RefreshCw size={18} strokeWidth={1.75} /> Retry
                    </button>
                </div>
            )}

            {/* 4x2 KPI Strip */}
            <div className="ce-kpi-grid" aria-busy={loading}>
                {KPI_CARDS.map(({ key, label, href, Icon }) => {
                    const page = resource(key);
                    const total = page?.total || 0;
                    const isZero = !loading && !page?.error && total === 0;
                    return (
                        <Link className="ce-kpi-card" to={href} key={key}>
                            <div className="ce-kpi-card__head">
                                <span className="ce-icon-tile">
                                    <Icon size={20} strokeWidth={1.75} />
                                </span>
                                <span className="ce-kpi-card__label" title={label}>
                                    {label}
                                </span>
                            </div>

                            {loading ? (
                                <div className="ce-skeleton ce-skeleton--num" />
                            ) : (
                                <strong className={`ce-kpi-card__value ${isZero ? "ce-kpi-card__value--zero" : ""}`}>
                                    {page?.error ? "—" : total.toLocaleString()}
                                </strong>
                            )}

                            <div className="ce-kpi-card__foot">
                                {loading ? (
                                    <div className="ce-skeleton ce-skeleton--line" />
                                ) : isZero ? (
                                    <>
                                        <span className="ce-kpi-card__hint">No records yet</span>
                                        <span className="ce-kpi-card__action">Add first record →</span>
                                    </>
                                ) : (
                                    <span className="ce-kpi-card__hint">
                                        {page?.error ? "Permission required" : computeHint(key, page?.rows || [], total)}
                                    </span>
                                )}
                            </div>
                        </Link>
                    );
                })}
            </div>

            {/* Row 2: 7 / 5 split */}
            <div className="ce-grid-12">
                <div className="ce-col-7">
                    <StatusStackedCard
                        title="Project status"
                        subtitle="Distribution from the latest 100 project records"
                        page={projects}
                        loading={loading}
                        orderedKeys={["Planning", "Active", "On Hold", "Completed"]}
                        emptyIcon={Building2}
                        emptyText="No projects yet"
                        emptyActionLabel="Add project"
                        emptyActionHref="/construction/projects"
                    />
                </div>
                <div className="ce-col-5">
                    <StatusStackedCard
                        title="Workforce status"
                        subtitle="Distribution from the latest 100 employee records"
                        page={employees}
                        loading={loading}
                        emptyIcon={Users}
                        emptyText="No employees yet"
                        emptyActionLabel="Add employee"
                        emptyActionHref="/construction/employees"
                    />
                </div>
            </div>

            {/* Row 3: Recent projects & Recent expenses */}
            <div className="ce-grid-12">
                <article className="ce-card ce-col-6" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Recent projects</h2>
                            <p className="ce-card__subtitle">Latest projects by record ID</p>
                        </div>
                        <Link className="ce-link" to="/construction/projects">
                            View all
                        </Link>
                    </div>

                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : projects?.error ? (
                        <div className="ce-empty">
                            <p>Project data unavailable.</p>
                        </div>
                    ) : !(projects?.rows || []).length ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile">
                                <FolderKanban size={20} strokeWidth={1.75} />
                            </span>
                            <p>No projects available yet.</p>
                            <Link className="ce-btn ce-btn--secondary" to="/construction/projects">
                                <Plus size={18} strokeWidth={1.75} /> Add project
                            </Link>
                        </div>
                    ) : (
                        <div className="ce-table-scroll">
                            <table className="ce-table">
                                <thead>
                                    <tr>
                                        <th>Project</th>
                                        <th>Client</th>
                                        <th>Status</th>
                                        <th className="is-right">Contract</th>
                                        <th>End date</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(projects?.rows || []).slice(0, 5).map((project) => (
                                        <tr key={project.id}>
                                            <td>
                                                <span className="ce-cell-main">
                                                    {project.name || project.reference || `Project ${project.id || ""}`}
                                                </span>
                                                <span className="ce-cell-sub">{project.reference || "—"}</span>
                                            </td>
                                            <td>{project.client_name || "—"}</td>
                                            <td>
                                                <span className={`ce-badge ce-badge--${badgeTone(project.status)}`}>
                                                    {formatStatus(project.status)}
                                                </span>
                                            </td>
                                            <td className="is-right">
                                                {displayAmount(project.contract_amount, project.currency_code)}
                                            </td>
                                            <td>{displayDate(project.planned_end_date)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </article>

                <article className="ce-card ce-col-6" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Recent expenses</h2>
                            <p className="ce-card__subtitle">Latest recorded expense vouchers</p>
                        </div>
                        <Link className="ce-link" to="/construction/construction-expenses">
                            View all
                        </Link>
                    </div>

                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : expenses?.error ? (
                        <div className="ce-empty">
                            <p>Expense data unavailable.</p>
                        </div>
                    ) : !(expenses?.rows || []).length ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile">
                                <Receipt size={20} strokeWidth={1.75} />
                            </span>
                            <p>No expenses available yet.</p>
                            <Link className="ce-btn ce-btn--secondary" to="/construction/construction-expenses">
                                <Plus size={18} strokeWidth={1.75} /> New expense
                            </Link>
                        </div>
                    ) : (
                        <div className="ce-table-scroll">
                            <table className="ce-table">
                                <thead>
                                    <tr>
                                        <th>Expense</th>
                                        <th className="is-right">Amount</th>
                                        <th>Date</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {(expenses?.rows || []).slice(0, 5).map((expense) => (
                                        <tr key={expense.id}>
                                            <td>
                                                <span className="ce-cell-main">
                                                    {expense.description || expense.expense_no || `Expense ${expense.id || ""}`}
                                                </span>
                                                <span className="ce-cell-sub">{expense.expense_no || "—"}</span>
                                            </td>
                                            <td className="is-right">
                                                {displayAmount(expense.amount, expense.currency_code)}
                                            </td>
                                            <td>{displayDate(expense.expense_date)}</td>
                                            <td>
                                                <span className={`ce-badge ce-badge--${badgeTone(expense.status)}`}>
                                                    {formatStatus(expense.status)}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </article>
            </div>

            {/* Row 4: Budget vs Spent per project */}
            <article className="ce-card ce-card--chart" aria-busy={loading}>
                <div className="ce-card__head">
                    <div>
                        <h2 className="ce-card__title">Budget vs spent</h2>
                        <p className="ce-card__subtitle">Contract allocation compared to recorded expenses per project</p>
                    </div>
                    <Link className="ce-link" to="/dashboard/analysis">
                        Open analysis
                    </Link>
                </div>

                {loading ? (
                    <div className="ce-skeleton ce-skeleton--chart" />
                ) : budgetVsSpent.length === 0 ? (
                    <div className="ce-empty">
                        <span className="ce-icon-tile">
                            <Building2 size={20} strokeWidth={1.75} />
                        </span>
                        <p>Add a project contract amount or expense to compare budget vs spent.</p>
                    </div>
                ) : (
                    <div className="ce-chart-wrap">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={budgetVsSpent} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                                <XAxis dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                <YAxis tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                <Tooltip content={<BudgetTooltip />} />
                                <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
                                <Bar dataKey="Budget" name="Contract / Budget" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
                                <Bar dataKey="Spent" name="Spent" fill="var(--chart-2)" radius={[6, 6, 0, 0]} />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </article>
        </section>
    );
};

export default ConstructionDashboard;
