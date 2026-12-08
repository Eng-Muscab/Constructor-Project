import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    ConstructionOverview,
    ConstructionRecord,
    ConstructionResourceKey,
    loadConstructionOverview,
} from "../services/constructionOverview";

const colors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function statusCounts(rows: ConstructionRecord[]): [string, number][] {
    const counts = new Map<string, number>();
    rows.forEach(row => {
        const raw = typeof row.status === "string" ? row.status : "";
        const label = raw ? raw.replace(/_/g, " ").replace(/\b\w/g, character => character.toUpperCase()) : "Unspecified";
        counts.set(label, (counts.get(label) || 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function AnalysisBreakdown({ title, page, loading }: {
    title: string;
    page: ConstructionOverview["resources"][ConstructionResourceKey] | undefined;
    loading: boolean;
}) {
    const rows = page?.rows || [];
    const counts = statusCounts(rows);
    const total = counts.reduce((sum, [, count]) => sum + count, 0);

    return <article className="construction-chart-card">
        <div className="construction-chart-head">
            <div>
                <h2>{title}</h2>
                <p>Latest 100 records{page ? ` · ${page.total.toLocaleString()} total` : ""}</p>
            </div>
        </div>
        {loading ? <p>Loading records…</p>
            : page?.error ? <p>Data unavailable for your account.</p>
                : total === 0 ? <p>No records available yet.</p>
                    : <div className="construction-breakdown-list">
                        {counts.map(([label, count], index) => <div className="construction-breakdown-item" key={label}>
                            <div className="construction-breakdown-meta">
                                <span>{label}</span>
                                <span>{count} ({Math.round(count / total * 100)}%)</span>
                            </div>
                            <div className="construction-breakdown-track">
                                <span style={{ width: `${count / total * 100}%`, background: colors[index % colors.length] }}/>
                            </div>
                        </div>)}
                    </div>}
    </article>;
}

function getExpenseMonths(rows: ConstructionRecord[]) {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, index) => {
        const date = new Date(now.getFullYear(), now.getMonth() - 5 + index, 1);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
        return { key, label: date.toLocaleDateString(undefined, { month: "short" }), count: 0 };
    });
    const monthIndex = new Map(months.map((month, index) => [month.key, index]));

    rows.forEach(row => {
        if (typeof row.expense_date !== "string") return;
        const index = monthIndex.get(row.expense_date.slice(0, 7));
        if (index !== undefined) months[index].count += 1;
    });
    return months;
}

function ExpenseTrend({ page, loading }: {
    page: ConstructionOverview["resources"][ConstructionResourceKey] | undefined;
    loading: boolean;
}) {
    const months = useMemo(() => getExpenseMonths(page?.rows || []), [page?.rows]);
    const max = Math.max(1, ...months.map(month => month.count));
    const chartTop = 16;
    const chartBottom = 176;
    const chartHeight = chartBottom - chartTop;

    return <article className="construction-chart-card">
        <div className="construction-chart-head">
            <div>
                <h2>Expense activity</h2>
                <p>Expense records per month · latest 100 loaded records</p>
            </div>
            <Link to="/construction/construction-expenses">View expenses</Link>
        </div>
        {loading ? <p>Loading expense activity…</p>
            : page?.error ? <p>Expense data unavailable for your account.</p>
                : <div className="construction-svg-wrap">
                    {months.every(month => month.count === 0)
                        ? <p>No expense records in the last six months.</p>
                        : <svg className="construction-svg-chart" viewBox="0 0 520 220" role="img" aria-label="Monthly expense record counts for the last six months">
                            {[0, 1, 2, 3].map(step => {
                                const y = chartTop + step * chartHeight / 3;
                                return <g key={step}>
                                    <line x1="42" y1={y} x2="510" y2={y} className="construction-chart-gridline"/>
                                    <text x="34" y={y + 4} textAnchor="end" className="construction-chart-axis">{Math.round(max * (3 - step) / 3)}</text>
                                </g>;
                            })}
                            {months.map((month, index) => {
                                const x = 70 + index * 75;
                                const height = month.count ? month.count / max * chartHeight : 0;
                                return <g key={month.key}>
                                    {month.count > 0 && <rect x={x} y={chartBottom - height} width="34" height={height} rx="5" fill={colors[0]}/>}
                                    <text x={x + 17} y={Math.max(chartBottom - height - 7, 11)} textAnchor="middle" className="construction-chart-value">{month.count}</text>
                                    <text x={x + 17} y="202" textAnchor="middle" className="construction-chart-axis">{month.label}</text>
                                </g>;
                            })}
                        </svg>}
                </div>}
    </article>;
}

function amountValue(record: ConstructionRecord): number {
    const value = Number(record.contract_amount);
    return Number.isFinite(value) ? value : 0;
}

const ConstructionAnalysis: React.FC = () => {
    const [overview, setOverview] = useState<ConstructionOverview | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        loadConstructionOverview().then(data => {
            if (active) setOverview(data);
        }).finally(() => {
            if (active) setLoading(false);
        });
        return () => { active = false; };
    }, []);

    const page = (key: ConstructionResourceKey) => overview?.resources[key];
    const failures = overview?.errors || [];
    const projectPage = page("projects");
    const employeePage = page("employees");
    const expensePage = page("expenses");
    const materialPage = page("materials");
    const projectGroups = new Map<string, ConstructionRecord[]>();
    (projectPage?.rows || []).forEach(project => {
        if (amountValue(project) <= 0) return;
        const currency = typeof project.currency_code === "string" && project.currency_code
            ? project.currency_code
            : "Currency n/a";
        const group = projectGroups.get(currency) || [];
        group.push(project);
        projectGroups.set(currency, group);
    });
    const largestProjectsByCurrency = [...projectGroups.entries()].map(([currency, projects]) => {
        const sorted = projects.sort((a, b) => amountValue(b) - amountValue(a));
        return { currency, projects: sorted.slice(0, 5), maximum: amountValue(sorted[0]) };
    });

    const metrics: { key: ConstructionResourceKey; title: string; href: string }[] = [
        { key: "projects", title: "Projects", href: "/construction/projects" },
        { key: "employees", title: "Employees", href: "/construction/employees" },
        { key: "expenses", title: "Expense records", href: "/construction/construction-expenses" },
        { key: "materials", title: "Material items", href: "/construction/materials" },
    ];

    return <section className="construction-analysis">
        <header className="construction-dashboard__header">
            <div>
                <p className="construction-eyebrow">Construction ERP</p>
                <h1>Analysis</h1>
                <p>Explore live project, workforce and expense patterns from your company records.</p>
            </div>
        </header>

        {failures.length > 0 && <div className="construction-data-warning" role="status">
            Some analysis data could not be loaded: {failures.join(", ")}. Check the related module permissions.
        </div>}

        <div className="construction-analysis-metrics">
            {metrics.map(metric => {
                const data = page(metric.key);
                return <Link className="construction-kpi-card" to={metric.href} key={metric.key}>
                    <span className="construction-kpi-label">{metric.title}</span>
                    <strong className="construction-kpi-value">
                        {loading ? "…" : data?.error ? "—" : (data?.total || 0).toLocaleString()}
                    </strong>
                    <span className="construction-kpi-hint">Total company records</span>
                </Link>;
            })}
        </div>

        <div className="construction-charts-grid">
            <AnalysisBreakdown title="Project status" page={projectPage} loading={loading}/>
            <AnalysisBreakdown title="Workforce status" page={employeePage} loading={loading}/>
        </div>

        <div className="construction-charts-grid">
            <ExpenseTrend page={expensePage} loading={loading}/>
            <article className="construction-chart-card">
                <div className="construction-chart-head">
                    <div>
                        <h2>Largest project contracts</h2>
                        <p>Ranked within each currency · latest 100 project records</p>
                    </div>
                    <Link to="/construction/projects">View projects</Link>
                </div>
                {loading ? <p>Loading project values…</p>
                    : projectPage?.error ? <p>Project data unavailable for your account.</p>
                        : largestProjectsByCurrency.length === 0 ? <p>No project contract values available yet.</p>
                            : <div className="construction-breakdown-list">
                                {largestProjectsByCurrency.map(group => <section key={group.currency}>
                                    <h3>{group.currency}</h3>
                                    {group.projects.map(project => {
                                        const percent = group.maximum > 0 ? amountValue(project) / group.maximum * 100 : 0;
                                        const amount = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amountValue(project));
                                        return <div className="construction-breakdown-item" key={project.id}>
                                            <div className="construction-breakdown-meta">
                                                <span>{project.name || project.reference || `Project ${project.id || ""}`}</span>
                                                <strong>{group.currency} {amount}</strong>
                                            </div>
                                            <div className="construction-breakdown-track">
                                                <span style={{ width: `${percent}%`, background: colors[1] }}/>
                                            </div>
                                        </div>;
                                    })}
                                </section>)}
                            </div>}
            </article>
        </div>

        <article className="construction-chart-card construction-analysis-inventory">
            <div className="construction-chart-head">
                <div>
                    <h2>Inventory overview</h2>
                    <p>Current material catalogue size</p>
                </div>
                <Link to="/construction/materials">Open materials</Link>
            </div>
            <div className="construction-inventory-summary">
                <strong>{loading ? "…" : materialPage?.error ? "—" : (materialPage?.total || 0).toLocaleString()}</strong>
                <span>material records</span>
                {!loading && materialPage?.error && <small>Data unavailable for your account.</small>}
            </div>
        </article>
    </section>;
};

export default ConstructionAnalysis;
