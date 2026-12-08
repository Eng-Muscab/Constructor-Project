import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../components/Icon";
import {
    ConstructionOverview,
    ConstructionRecord,
    ConstructionResourceKey,
    loadConstructionOverview,
} from "../services/constructionOverview";

const modules = [
    { title: "Projects", description: "Manage project registers, references and status.", path: "/construction/projects" },
    { title: "Employees", description: "Maintain employee records, positions and assignments.", path: "/construction/employees" },
    { title: "Procurement", description: "Manage suppliers, material requests, purchase orders and receipts.", path: "/construction/suppliers" },
    { title: "Inventory", description: "Manage materials, warehouses, issues and transfers.", path: "/construction/materials" },
    { title: "Finance & accounting", description: "Manage accounts, fiscal periods, project expenses and journal entries.", path: "/construction/chart-of-accounts" },
    { title: "Payroll", description: "Create payroll periods from approved employee attendance.", path: "/construction/payroll-periods" },
];

const cards: { key: ConstructionResourceKey; label: string; icon: "building" | "users" | "store" | "wallet" | "receipt"; group: string }[] = [
    { key: "projects", label: "Projects", icon: "building", group: "Delivery" },
    { key: "employees", label: "Employees", icon: "users", group: "Workforce" },
    { key: "materials", label: "Materials", icon: "store", group: "Inventory" },
    { key: "warehouses", label: "Warehouses", icon: "store", group: "Inventory" },
    { key: "suppliers", label: "Suppliers", icon: "users", group: "Procurement" },
    { key: "expenses", label: "Expense records", icon: "wallet", group: "Finance" },
    { key: "equipment", label: "Equipment", icon: "building", group: "Assets" },
    { key: "subcontractors", label: "Subcontractors", icon: "receipt", group: "Delivery" },
];

const chartColors = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

function formatStatus(status?: string | null): string {
    if (!status) return "Unspecified";
    return status.replace(/_/g, " ").replace(/\b\w/g, character => character.toUpperCase());
}

function statusCounts(rows: ConstructionRecord[]): [string, number][] {
    const counts = new Map<string, number>();
    rows.forEach(row => {
        const status = formatStatus(typeof row.status === "string" ? row.status : null);
        counts.set(status, (counts.get(status) || 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function displayDate(value?: string | null): string {
    return value ? value.slice(0, 10) : "—";
}

function displayAmount(value?: number | string | null, currency?: string | null): string {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return "—";
    return `${currency || "Currency n/a"} ${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function StatusBreakdown({ title, page, loading }: {
    title: string;
    page: ConstructionOverview["resources"][ConstructionResourceKey] | undefined;
    loading: boolean;
}) {
    const counts = statusCounts(page?.rows || []);
    const total = counts.reduce((sum, [, count]) => sum + count, 0);

    return <article className="construction-chart-card">
        <div className="construction-chart-head">
            <div>
                <h2>{title}</h2>
                <p>Distribution from the latest 100 records</p>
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
                                <span style={{ width: `${count / total * 100}%`, background: chartColors[index % chartColors.length] }}/>
                            </div>
                        </div>)}
                    </div>}
    </article>;
}

const ConstructionDashboard: React.FC = () => {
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

    const resource = (key: ConstructionResourceKey) => overview?.resources[key];
    const projects = resource("projects");
    const expenses = resource("expenses");
    const failures = overview?.errors || [];

    return (
        <section className="construction-dashboard">
            <header className="construction-dashboard__header">
                <div>
                    <p className="construction-eyebrow">Construction ERP</p>
                    <h1>Dashboard</h1>
                    <p>Live totals and recent activity across projects, workforce, inventory and finance.</p>
                </div>
                <Link className="btn btn-primary" to="/construction/projects">Open projects</Link>
            </header>

            {failures.length > 0 && <div className="construction-data-warning" role="status">
                Some figures could not be loaded: {failures.join(", ")}. Check the related module permissions.
            </div>}

            <div className="construction-kpis">
                {cards.map(card => {
                    const page = resource(card.key);
                    return <article className="construction-kpi-card" key={card.key}>
                        <div className="construction-kpi-top">
                            <span className="construction-kpi-label"><Icon name={card.icon} size={16}/>{card.label}</span>
                            <span className="construction-kpi-badge">{card.group}</span>
                        </div>
                        <strong className="construction-kpi-value">
                            {loading ? "…" : page?.error ? "—" : (page?.total || 0).toLocaleString()}
                        </strong>
                        <span className="construction-kpi-hint">Total records in this company</span>
                    </article>;
                })}
            </div>

            <div className="construction-charts-grid">
                <StatusBreakdown title="Project status" page={projects} loading={loading}/>
                <StatusBreakdown title="Workforce status" page={resource("employees")} loading={loading}/>
            </div>

            <div className="construction-charts-grid">
                <article className="construction-chart-card">
                    <div className="construction-chart-head">
                        <div>
                            <h2>Recent projects</h2>
                            <p>Latest projects by record ID</p>
                        </div>
                        <Link to="/construction/projects">View all</Link>
                    </div>
                    <div className="construction-data-table-wrap">
                        <table className="construction-data-table">
                            <thead><tr><th>Project</th><th>Client</th><th>Status</th><th>End date</th></tr></thead>
                            <tbody>
                                {loading ? <tr><td colSpan={4}>Loading projects…</td></tr>
                                    : projects?.error ? <tr><td colSpan={4}>Project data unavailable.</td></tr>
                                        : (projects?.rows || []).slice(0, 5).map(project => <tr key={project.id}>
                                            <td><b>{project.name || project.reference || `Project ${project.id || ""}`}</b><small>{project.reference || "—"}</small></td>
                                            <td>{project.client_name || "—"}</td>
                                            <td>{formatStatus(project.status)}</td>
                                            <td>{displayDate(project.planned_end_date)}</td>
                                        </tr>)}
                                {!loading && !projects?.error && !projects?.rows.length && <tr><td colSpan={4}>No projects available yet.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </article>

                <article className="construction-chart-card">
                    <div className="construction-chart-head">
                        <div>
                            <h2>Recent expenses</h2>
                            <p>Latest recorded expense vouchers</p>
                        </div>
                        <Link to="/construction/construction-expenses">View all</Link>
                    </div>
                    <div className="construction-data-table-wrap">
                        <table className="construction-data-table">
                            <thead><tr><th>Expense</th><th>Amount</th><th>Date</th><th>Status</th></tr></thead>
                            <tbody>
                                {loading ? <tr><td colSpan={4}>Loading expenses…</td></tr>
                                    : expenses?.error ? <tr><td colSpan={4}>Expense data unavailable.</td></tr>
                                        : (expenses?.rows || []).slice(0, 5).map(expense => <tr key={expense.id}>
                                            <td><b>{expense.description || expense.expense_no || `Expense ${expense.id || ""}`}</b><small>{expense.expense_no || "—"}</small></td>
                                            <td>{displayAmount(expense.amount, expense.currency_code)}</td>
                                            <td>{displayDate(expense.expense_date)}</td>
                                            <td>{formatStatus(expense.status)}</td>
                                        </tr>)}
                                {!loading && !expenses?.error && !expenses?.rows.length && <tr><td colSpan={4}>No expenses available yet.</td></tr>}
                            </tbody>
                        </table>
                    </div>
                </article>
            </div>

            <div className="construction-dashboard__grid">
                {modules.map((module) => (
                    <Link className="construction-module-card" to={module.path} key={module.title}>
                        <h2>{module.title}</h2>
                        <p>{module.description}</p>
                        <span>Open module →</span>
                    </Link>
                ))}
            </div>
        </section>
    );
};

export default ConstructionDashboard;
