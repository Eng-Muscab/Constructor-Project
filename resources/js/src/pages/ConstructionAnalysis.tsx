import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    Download,
    FolderKanban,
    Package,
    Receipt,
    RefreshCw,
    TrendingDown,
    TrendingUp,
    Users,
} from "lucide-react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    ComposedChart,
    Legend,
    Line,
    Pie,
    PieChart,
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

type DateRangeKey = "month" | "3months" | "year" | "custom";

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

function numVal(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
}

function getDateWindow(range: DateRangeKey, customStart: string, customEnd: string) {
    const now = new Date();
    const end = range === "custom" && customEnd ? new Date(customEnd) : now;
    let start: Date;
    if (range === "month") {
        start = new Date(now.getFullYear(), now.getMonth(), 1);
    } else if (range === "3months") {
        start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    } else if (range === "year") {
        start = new Date(now.getFullYear(), 0, 1);
    } else {
        start = customStart ? new Date(customStart) : new Date(now.getFullYear(), 0, 1);
    }
    const spanMs = Math.max(86_400_000, end.getTime() - start.getTime());
    const prevEnd = new Date(start.getTime() - 86_400_000);
    const prevStart = new Date(prevEnd.getTime() - spanMs);
    return {
        startIso: start.toISOString().slice(0, 10),
        endIso: end.toISOString().slice(0, 10),
        prevStartIso: prevStart.toISOString().slice(0, 10),
        prevEndIso: prevEnd.toISOString().slice(0, 10),
    };
}

function inWindow(dateStr: unknown, startIso: string, endIso: string): boolean {
    if (typeof dateStr !== "string" || !dateStr) return true;
    const d = dateStr.slice(0, 10);
    return d >= startIso && d <= endIso;
}

function pctDelta(current: number, previous: number): { label: string; dir: "up" | "down" | "flat" } {
    if (previous === 0 && current === 0) return { label: "0% vs prev", dir: "flat" };
    if (previous === 0) return { label: "+100% vs prev", dir: "up" };
    const pct = Math.round(((current - previous) / previous) * 100);
    if (pct > 0) return { label: `+${pct}% vs prev`, dir: "up" };
    if (pct < 0) return { label: `${pct}% vs prev`, dir: "down" };
    return { label: "0% vs prev", dir: "flat" };
}

const ChartTooltip = ({ active, payload, label, unit = "" }: any) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="ce-tooltip">
            {label && <strong>{label}</strong>}
            {payload.map((entry: any) => (
                <div key={entry.name || entry.dataKey}>
                    {entry.name}: {Number(entry.value || 0).toLocaleString()} {unit}
                </div>
            ))}
        </div>
    );
};

const ConstructionAnalysis: React.FC = () => {
    const [overview, setOverview] = useState<ConstructionOverview | null>(null);
    const [loading, setLoading] = useState(true);
    const [range, setRange] = useState<DateRangeKey>("3months");
    const [customStart, setCustomStart] = useState("");
    const [customEnd, setCustomEnd] = useState("");
    const [selectedProjectId, setSelectedProjectId] = useState("all");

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

    const page = (key: ConstructionResourceKey) => overview?.resources[key];
    const failures = overview?.errors || [];
    const projectPage = page("projects");
    const employeePage = page("employees");
    const expensePage = page("expenses");
    const materialPage = page("materials");

    const win = useMemo(() => getDateWindow(range, customStart, customEnd), [range, customStart, customEnd]);

    const filteredProjects = useMemo(() => {
        const rows = projectPage?.rows || [];
        if (selectedProjectId === "all") return rows;
        return rows.filter((p) => String(p.id) === selectedProjectId);
    }, [projectPage?.rows, selectedProjectId]);

    const filteredExpenses = useMemo(() => {
        const rows = expensePage?.rows || [];
        return rows.filter((e) => {
            if (selectedProjectId !== "all" && String(e.project_id) !== selectedProjectId) return false;
            return inWindow(e.expense_date || e.created_at, win.startIso, win.endIso);
        });
    }, [expensePage?.rows, selectedProjectId, win]);

    const prevExpenses = useMemo(() => {
        const rows = expensePage?.rows || [];
        return rows.filter((e) => {
            if (selectedProjectId !== "all" && String(e.project_id) !== selectedProjectId) return false;
            return inWindow(e.expense_date || e.created_at, win.prevStartIso, win.prevEndIso);
        });
    }, [expensePage?.rows, selectedProjectId, win]);

    const contractTotal = useMemo(
        () => filteredProjects.reduce((sum, p) => sum + numVal(p.contract_amount), 0),
        [filteredProjects]
    );
    const expenseTotal = useMemo(
        () => filteredExpenses.reduce((sum, e) => sum + numVal(e.amount), 0),
        [filteredExpenses]
    );
    const prevExpenseTotal = useMemo(
        () => prevExpenses.reduce((sum, e) => sum + numVal(e.amount), 0),
        [prevExpenses]
    );
    const expenseDelta = useMemo(() => pctDelta(expenseTotal, prevExpenseTotal), [expenseTotal, prevExpenseTotal]);

    const activeEmployees = useMemo(
        () => (employeePage?.rows || []).filter((e) => String(e.status || "").toLowerCase() === "active").length,
        [employeePage?.rows]
    );

    const projectStatusData = useMemo(() => {
        const counts = new Map<string, number>();
        filteredProjects.forEach((p) => {
            const label = formatStatus(typeof p.status === "string" ? p.status : null);
            counts.set(label, (counts.get(label) || 0) + 1);
        });
        return [...counts.entries()].map(([name, value]) => ({ name, value }));
    }, [filteredProjects]);

    const workforceStatusData = useMemo(() => {
        const counts = new Map<string, number>();
        (employeePage?.rows || []).forEach((e) => {
            const label = formatStatus(typeof e.status === "string" ? e.status : null);
            counts.set(label, (counts.get(label) || 0) + 1);
        });
        return [...counts.entries()].map(([name, count]) => ({ name, count }));
    }, [employeePage?.rows]);

    const expenseMonthlyData = useMemo(() => {
        const monthsCount = range === "month" ? 1 : range === "year" ? 12 : 6;
        const now = new Date();
        const buckets = Array.from({ length: monthsCount }, (_, i) => {
            const d = new Date(now.getFullYear(), now.getMonth() - (monthsCount - 1) + i, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
            return { key, month: d.toLocaleDateString(undefined, { month: "short" }), amount: 0, cumulative: 0 };
        });
        const map = new Map(buckets.map((b, idx) => [b.key, idx]));
        filteredExpenses.forEach((e) => {
            if (typeof e.expense_date !== "string") return;
            const idx = map.get(e.expense_date.slice(0, 7));
            if (idx !== undefined) buckets[idx].amount += numVal(e.amount);
        });
        let running = 0;
        buckets.forEach((b) => {
            running += b.amount;
            b.cumulative = running;
        });
        return buckets;
    }, [filteredExpenses, range]);

    const largestContractsByCurrency = useMemo(() => {
        const groups = new Map<string, ConstructionRecord[]>();
        filteredProjects.forEach((p) => {
            if (numVal(p.contract_amount) <= 0) return;
            const cur = typeof p.currency_code === "string" && p.currency_code ? p.currency_code : "USD";
            const list = groups.get(cur) || [];
            list.push(p);
            groups.set(cur, list);
        });
        return [...groups.entries()].map(([currency, list]) => {
            const sorted = [...list].sort((a, b) => numVal(b.contract_amount) - numVal(a.contract_amount));
            return { currency, projects: sorted.slice(0, 5), maximum: numVal(sorted[0]?.contract_amount) };
        });
    }, [filteredProjects]);

    const materialUnitBreakdown = useMemo(() => {
        const counts = new Map<string, number>();
        (materialPage?.rows || []).forEach((m) => {
            const label = typeof m.unit === "string" && m.unit ? m.unit : "General";
            counts.set(label, (counts.get(label) || 0) + 1);
        });
        return [...counts.entries()].slice(0, 5).map(([unit, count]) => ({ unit, count }));
    }, [materialPage?.rows]);

    const handleExportCsv = () => {
        const headers = ["Type", "Reference", "Name/Description", "Status", "Amount", "Currency", "Date"];
        const lines = [
            headers.join(","),
            ...filteredProjects.map((p) =>
                [
                    "Project",
                    p.reference || "",
                    p.name || "",
                    p.status || "",
                    numVal(p.contract_amount),
                    p.currency_code || "USD",
                    p.planned_end_date || "",
                ]
                    .map((v) => `"${String(v).replace(/"/g, '""')}"`)
                    .join(",")
            ),
            ...filteredExpenses.map((e) =>
                [
                    "Expense",
                    e.expense_no || "",
                    e.description || "",
                    e.status || "",
                    numVal(e.amount),
                    e.currency_code || "USD",
                    e.expense_date || "",
                ]
                    .map((v) => `"${String(v).replace(/"/g, '""')}"`)
                    .join(",")
            ),
        ];
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `construction-analysis-${win.startIso}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <section className="ce-page">
            <header className="ce-header">
                <div className="ce-header__copy">
                    <p className="ce-eyebrow">CONSTRUCTION ERP</p>
                    <h1 className="ce-title">Analysis</h1>
                    <p className="ce-subtitle">
                        Explore live project contracts, workforce trends, and expense activity across your company.
                    </p>
                </div>

                <div className="ce-filters">
                    <select
                        className="ce-control"
                        aria-label="Date range"
                        value={range}
                        onChange={(e) => setRange(e.target.value as DateRangeKey)}
                    >
                        <option value="month">This month</option>
                        <option value="3months">3 months</option>
                        <option value="year">Year</option>
                        <option value="custom">Custom</option>
                    </select>

                    {range === "custom" && (
                        <>
                            <input
                                type="date"
                                className="ce-control"
                                aria-label="Start date"
                                value={customStart}
                                onChange={(e) => setCustomStart(e.target.value)}
                            />
                            <input
                                type="date"
                                className="ce-control"
                                aria-label="End date"
                                value={customEnd}
                                onChange={(e) => setCustomEnd(e.target.value)}
                            />
                        </>
                    )}

                    <select
                        className="ce-control"
                        aria-label="Filter by project"
                        value={selectedProjectId}
                        onChange={(e) => setSelectedProjectId(e.target.value)}
                    >
                        <option value="all">All projects</option>
                        {(projectPage?.rows || []).map((p) => (
                            <option key={p.id} value={String(p.id)}>
                                {p.reference ? `${p.reference} — ${p.name || ""}` : p.name || `Project #${p.id}`}
                            </option>
                        ))}
                    </select>

                    <button type="button" className="ce-btn ce-btn--secondary" onClick={handleExportCsv}>
                        <Download size={20} strokeWidth={1.75} /> Export
                    </button>
                </div>
            </header>

            {failures.length > 0 && (
                <div className="ce-banner-warn" role="status">
                    <span>
                        Some analysis data could not be loaded: {failures.join(", ")}. Check the related module permissions.
                    </span>
                    <button type="button" className="ce-btn ce-btn--secondary" onClick={() => void fetchOverview()}>
                        <RefreshCw size={18} strokeWidth={1.75} /> Retry
                    </button>
                </div>
            )}

            {/* KPI Row (4 columns): money & trends */}
            <div className="ce-kpi-grid" aria-busy={loading}>
                <Link className="ce-kpi-card" to="/construction/projects">
                    <div className="ce-kpi-card__head">
                        <span className="ce-icon-tile">
                            <FolderKanban size={20} strokeWidth={1.75} />
                        </span>
                        <span className="ce-kpi-card__label">Contract portfolio</span>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--num" />
                    ) : (
                        <strong className={`ce-kpi-card__value ${contractTotal === 0 ? "ce-kpi-card__value--zero" : ""}`}>
                            {projectPage?.error ? "—" : `$${contractTotal.toLocaleString()}`}
                        </strong>
                    )}
                    <div className="ce-kpi-card__foot">
                        {loading ? (
                            <div className="ce-skeleton ce-skeleton--line" />
                        ) : (
                            <span className="ce-kpi-card__hint">{filteredProjects.length} projects in scope</span>
                        )}
                    </div>
                </Link>

                <Link className="ce-kpi-card" to="/construction/employees">
                    <div className="ce-kpi-card__head">
                        <span className="ce-icon-tile">
                            <Users size={20} strokeWidth={1.75} />
                        </span>
                        <span className="ce-kpi-card__label">Active workforce</span>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--num" />
                    ) : (
                        <strong className={`ce-kpi-card__value ${activeEmployees === 0 ? "ce-kpi-card__value--zero" : ""}`}>
                            {employeePage?.error ? "—" : activeEmployees.toLocaleString()}
                        </strong>
                    )}
                    <div className="ce-kpi-card__foot">
                        {loading ? (
                            <div className="ce-skeleton ce-skeleton--line" />
                        ) : (
                            <span className="ce-kpi-card__hint">
                                {employeePage?.total || 0} total registered
                            </span>
                        )}
                    </div>
                </Link>

                <Link className="ce-kpi-card" to="/construction/construction-expenses">
                    <div className="ce-kpi-card__head">
                        <span className="ce-icon-tile">
                            <Receipt size={20} strokeWidth={1.75} />
                        </span>
                        <span className="ce-kpi-card__label">Expenses total amount</span>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--num" />
                    ) : (
                        <strong className={`ce-kpi-card__value ${expenseTotal === 0 ? "ce-kpi-card__value--zero" : ""}`}>
                            {expensePage?.error ? "—" : `$${expenseTotal.toLocaleString()}`}
                        </strong>
                    )}
                    <div className="ce-kpi-card__foot">
                        {loading ? (
                            <div className="ce-skeleton ce-skeleton--line" />
                        ) : (
                            <>
                                <span className={`ce-delta ce-delta--${expenseDelta.dir}`}>
                                    {expenseDelta.dir === "up" && <TrendingUp size={14} strokeWidth={1.75} />}
                                    {expenseDelta.dir === "down" && <TrendingDown size={14} strokeWidth={1.75} />}
                                    {expenseDelta.label}
                                </span>
                                <span className="ce-kpi-card__hint">{filteredExpenses.length} vouchers</span>
                            </>
                        )}
                    </div>
                </Link>

                <Link className="ce-kpi-card" to="/construction/materials">
                    <div className="ce-kpi-card__head">
                        <span className="ce-icon-tile">
                            <Package size={20} strokeWidth={1.75} />
                        </span>
                        <span className="ce-kpi-card__label">Material items</span>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--num" />
                    ) : (
                        <strong className={`ce-kpi-card__value ${(materialPage?.total || 0) === 0 ? "ce-kpi-card__value--zero" : ""}`}>
                            {materialPage?.error ? "—" : (materialPage?.total || 0).toLocaleString()}
                        </strong>
                    )}
                    <div className="ce-kpi-card__foot">
                        {loading ? (
                            <div className="ce-skeleton ce-skeleton--line" />
                        ) : (
                            <span className="ce-kpi-card__hint">{materialUnitBreakdown.length} active unit types</span>
                        )}
                    </div>
                </Link>
            </div>

            {/* Row 2: Project status (6) + Workforce status (6) */}
            <div className="ce-grid-12">
                <article className="ce-card ce-card--chart ce-col-6" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Project status</h2>
                            <p className="ce-card__subtitle">Breakdown of projects by lifecycle state (count)</p>
                        </div>
                        <Link className="ce-link" to="/construction/projects">View projects</Link>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : projectStatusData.length === 0 ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile"><FolderKanban size={20} strokeWidth={1.75} /></span>
                            <p>No project records available yet.</p>
                        </div>
                    ) : (
                        <div className="ce-donut-center">
                            <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                    <Pie
                                        data={projectStatusData}
                                        dataKey="value"
                                        nameKey="name"
                                        innerRadius={56}
                                        outerRadius={82}
                                        paddingAngle={3}
                                    >
                                        {projectStatusData.map((_, idx) => (
                                            <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip content={<ChartTooltip unit="projects" />} />
                                    <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
                                </PieChart>
                            </ResponsiveContainer>
                            <div className="ce-donut-total">
                                <strong>{filteredProjects.length}</strong>
                                <span>projects</span>
                            </div>
                        </div>
                    )}
                </article>

                <article className="ce-card ce-card--chart ce-col-6" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Workforce status</h2>
                            <p className="ce-card__subtitle">Employee distribution by employment status (employees)</p>
                        </div>
                        <Link className="ce-link" to="/construction/employees">View employees</Link>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : workforceStatusData.length === 0 ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile"><Users size={20} strokeWidth={1.75} /></span>
                            <p>No employee records available yet.</p>
                        </div>
                    ) : (
                        <div className="ce-chart-wrap">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={workforceStatusData} layout="vertical" margin={{ top: 8, right: 20, left: 12, bottom: 0 }}>
                                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
                                    <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                    <YAxis type="category" dataKey="name" width={90} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                    <Tooltip content={<ChartTooltip unit="employees" />} />
                                    <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
                                    <Bar dataKey="count" name="Employees" fill="var(--chart-1)" radius={[0, 6, 6, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </article>
            </div>

            {/* Row 3: Expense activity (8) + Largest contracts (4) */}
            <div className="ce-grid-12">
                <article className="ce-card ce-card--chart ce-col-8" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Expense activity</h2>
                            <p className="ce-card__subtitle">Monthly spend (USD) with cumulative total trend</p>
                        </div>
                        <Link className="ce-link" to="/construction/construction-expenses">View expenses</Link>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : filteredExpenses.length === 0 ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile"><Receipt size={20} strokeWidth={1.75} /></span>
                            <p>No expense vouchers in the selected period.</p>
                        </div>
                    ) : (
                        <div className="ce-chart-wrap">
                            <ResponsiveContainer width="100%" height="100%">
                                <ComposedChart data={expenseMonthlyData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                                    <XAxis dataKey="month" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                    <YAxis tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                    <Tooltip content={<ChartTooltip unit="USD" />} />
                                    <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }} />
                                    <Bar dataKey="amount" name="Monthly spend (USD)" fill="var(--chart-1)" radius={[6, 6, 0, 0]} />
                                    <Line type="monotone" dataKey="cumulative" name="Cumulative total (USD)" stroke="var(--chart-2)" strokeWidth={2.5} dot={{ r: 3 }} />
                                </ComposedChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </article>

                <article className="ce-card ce-card--chart ce-col-4" aria-busy={loading}>
                    <div className="ce-card__head">
                        <div>
                            <h2 className="ce-card__title">Largest project contracts</h2>
                            <p className="ce-card__subtitle">Ranked within each currency</p>
                        </div>
                        <Link className="ce-link" to="/construction/projects">View projects</Link>
                    </div>
                    {loading ? (
                        <div className="ce-skeleton ce-skeleton--chart" />
                    ) : largestContractsByCurrency.length === 0 ? (
                        <div className="ce-empty">
                            <span className="ce-icon-tile"><FolderKanban size={20} strokeWidth={1.75} /></span>
                            <p>No project contract values available yet.</p>
                        </div>
                    ) : (
                        <div className="ce-ranked-groups">
                            {largestContractsByCurrency.map((group) => (
                                <section className="ce-ranked-group" key={group.currency}>
                                    <h3>{group.currency}</h3>
                                    {group.projects.map((project) => {
                                        const val = numVal(project.contract_amount);
                                        const pct = group.maximum > 0 ? (val / group.maximum) * 100 : 0;
                                        return (
                                            <div className="ce-ranked-item" key={project.id}>
                                                <div className="ce-ranked-meta">
                                                    <span>{project.name || project.reference || `Project #${project.id}`}</span>
                                                    <strong>{group.currency} {val.toLocaleString()}</strong>
                                                </div>
                                                <div className="ce-ranked-track">
                                                    <span style={{ width: `${pct}%` }} />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </section>
                            ))}
                        </div>
                    )}
                </article>
            </div>

            {/* Row 4: Inventory overview (12) */}
            <article className="ce-card" aria-busy={loading}>
                <div className="ce-card__head">
                    <div>
                        <h2 className="ce-card__title">Inventory overview</h2>
                        <p className="ce-card__subtitle">Current material catalogue size and unit breakdown (items)</p>
                    </div>
                    <Link className="ce-link" to="/construction/materials">Open materials</Link>
                </div>

                {loading ? (
                    <div className="ce-skeleton ce-skeleton--bar" />
                ) : materialPage?.error ? (
                    <div className="ce-empty">
                        <p>Material data unavailable for your account.</p>
                    </div>
                ) : (
                    <div className="ce-inventory-layout">
                        <div className="ce-inventory-tile">
                            <span className="ce-icon-tile">
                                <Package size={20} strokeWidth={1.75} />
                            </span>
                            <strong>{(materialPage?.total || 0).toLocaleString()}</strong>
                            <span>Total material items</span>
                        </div>

                        {materialUnitBreakdown.length === 0 ? (
                            <div className="ce-empty">
                                <p>No material items registered yet.</p>
                            </div>
                        ) : (
                            <div className="ce-chart-wrap" style={{ height: 180 }}>
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={materialUnitBreakdown} layout="vertical" margin={{ top: 4, right: 20, left: 10, bottom: 0 }}>
                                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false} />
                                        <XAxis type="number" allowDecimals={false} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                        <YAxis type="category" dataKey="unit" width={80} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)" />
                                        <Tooltip content={<ChartTooltip unit="items" />} />
                                        <Bar dataKey="count" name="Items" fill="var(--chart-3)" radius={[0, 6, 6, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </div>
                )}
            </article>
        </section>
    );
};

export default ConstructionAnalysis;
