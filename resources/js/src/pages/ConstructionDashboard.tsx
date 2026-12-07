import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "../utils/axios";

type DashboardStats = {
    projects: number;
    employees: number;
    materials: number;
    warehouses: number;
    suppliers: number;
    expenses: number;
};

const modules = [
    { title: "Projects", description: "Manage project registers, references and status.", path: "/construction/projects" },
    { title: "Employees", description: "Maintain employee records, positions and assignments.", path: "/construction/employees" },
    { title: "Procurement", description: "Manage suppliers, material requests, purchase orders and receipts.", path: "/construction/suppliers" },
    { title: "Inventory", description: "Manage materials, warehouses, issues and transfers.", path: "/construction/materials" },
    { title: "Finance & accounting", description: "Manage accounts, fiscal periods, project expenses and journal entries.", path: "/construction/chart-of-accounts" },
    { title: "Payroll", description: "Create payroll periods from approved employee attendance.", path: "/construction/payroll-periods" },
];

const budgetVsActual = [
    { label: "Jan", budget: 85, actual: 64 },
    { label: "Feb", budget: 92, actual: 78 },
    { label: "Mar", budget: 110, actual: 94 },
    { label: "Apr", budget: 105, actual: 88 },
    { label: "May", budget: 120, actual: 102 },
    { label: "Jun", budget: 130, actual: 98 },
];

const costBreakdown = [
    { label: "Materials", pct: 42, color: "var(--chart-1)" },
    { label: "Labor & Payroll", pct: 26, color: "var(--chart-2)" },
    { label: "Equipment", pct: 16, color: "var(--chart-3)" },
    { label: "Subcontractors", pct: 11, color: "var(--chart-4)" },
    { label: "Overhead", pct: 5, color: "var(--chart-5)" },
];

const extractCount = (payload: any): number => {
    const data = payload?.data?.data ?? payload?.data;
    if (Array.isArray(data)) return data.length;
    if (typeof payload?.data?.total === "number") return payload.data.total;
    if (Array.isArray(data?.data)) return data.data.length;
    return 0;
};

const ConstructionDashboard: React.FC = () => {
    const [stats, setStats] = useState<DashboardStats>({
        projects: 0,
        employees: 0,
        materials: 0,
        warehouses: 0,
        suppliers: 0,
        expenses: 0,
    });

    useEffect(() => {
        let active = true;
        const load = async () => {
            const endpoints = [
                ["projects", "/construction/projects"],
                ["employees", "/construction/employees"],
                ["materials", "/construction/materials"],
                ["warehouses", "/construction/warehouses"],
                ["suppliers", "/construction/suppliers"],
                ["expenses", "/construction/construction-expenses"],
            ] as const;

            const results = await Promise.allSettled(
                endpoints.map(([, url]) => axiosInstance.get(url, { params: { per_page: 50 } }))
            );

            if (!active) return;
            const next: DashboardStats = { ...stats };
            results.forEach((res, idx) => {
                if (res.status === "fulfilled") {
                    const key = endpoints[idx][0];
                    next[key] = extractCount(res.value);
                }
            });
            setStats(next);
        };
        load();
        return () => { active = false; };
    }, []);

    let stopStart = 0;
    const donutGradient = costBreakdown.map((item) => {
        const end = stopStart + item.pct;
        const segment = `${item.color} ${stopStart}% ${end}%`;
        stopStart = end;
        return segment;
    }).join(", ");

    const maxBar = Math.max(...budgetVsActual.flatMap((d) => [d.budget, d.actual]), 1);

    return (
        <section className="construction-dashboard">
            <header className="construction-dashboard__header">
                <div>
                    <p className="construction-eyebrow">Construction ERP</p>
                    <h1>Project control center</h1>
                    <p>Manage projects, construction operations, procurement, inventory, employees and finance.</p>
                </div>
                <Link className="btn btn-primary" to="/construction/projects">Open projects</Link>
            </header>

            {/* KPI Summary Cards */}
            <div className="construction-kpis">
                <article className="construction-kpi-card">
                    <div className="construction-kpi-top">
                        <span className="construction-kpi-label">Active Projects</span>
                        <span className="construction-kpi-badge">Register</span>
                    </div>
                    <strong className="construction-kpi-value">{stats.projects}</strong>
                    <div className="construction-kpi-bar"><span style={{ width: stats.projects > 0 ? "78%" : "24%" }} /></div>
                    <span className="construction-kpi-hint">Multi-site project tracking</span>
                </article>

                <article className="construction-kpi-card">
                    <div className="construction-kpi-top">
                        <span className="construction-kpi-label">Workforce</span>
                        <span className="construction-kpi-badge">HR &amp; Payroll</span>
                    </div>
                    <strong className="construction-kpi-value">{stats.employees}</strong>
                    <div className="construction-kpi-bar"><span style={{ width: stats.employees > 0 ? "68%" : "20%" }} /></div>
                    <span className="construction-kpi-hint">Employees &amp; site crews</span>
                </article>

                <article className="construction-kpi-card">
                    <div className="construction-kpi-top">
                        <span className="construction-kpi-label">Materials &amp; Warehouses</span>
                        <span className="construction-kpi-badge construction-kpi-badge--gold">Inventory</span>
                    </div>
                    <strong className="construction-kpi-value">{stats.materials} / {stats.warehouses}</strong>
                    <div className="construction-kpi-bar"><span style={{ width: stats.materials > 0 ? "82%" : "30%" }} /></div>
                    <span className="construction-kpi-hint">Catalog items across stores</span>
                </article>

                <article className="construction-kpi-card">
                    <div className="construction-kpi-top">
                        <span className="construction-kpi-label">Suppliers &amp; Expenses</span>
                        <span className="construction-kpi-badge construction-kpi-badge--gold">Finance</span>
                    </div>
                    <strong className="construction-kpi-value">{stats.suppliers} / {stats.expenses}</strong>
                    <div className="construction-kpi-bar"><span style={{ width: stats.expenses > 0 ? "60%" : "25%" }} /></div>
                    <span className="construction-kpi-hint">Vendors &amp; expense vouchers</span>
                </article>
            </div>

            {/* Charts Section */}
            <div className="construction-charts-grid">
                <article className="construction-chart-card">
                    <div className="construction-chart-head">
                        <div>
                            <h2>Budget vs. Actual Cost</h2>
                            <p>Planned allocation compared to recorded spend</p>
                        </div>
                        <div className="construction-chart-legend">
                            <span><i style={{ background: "var(--chart-1)" }} /> Budget</span>
                            <span><i style={{ background: "var(--chart-2)" }} /> Actual</span>
                        </div>
                    </div>
                    <svg className="construction-svg-chart" viewBox="0 0 480 200" role="img" aria-label="Budget vs Actual Cost bar chart">
                        {[0, 1, 2, 3].map((step) => {
                            const y = 24 + step * 44;
                            return <line key={step} x1="28" y1={y} x2="464" y2={y} stroke="var(--border)" strokeDasharray="3 3" />;
                        })}
                        {budgetVsActual.map((item, idx) => {
                            const groupX = 48 + idx * 70;
                            const chartBottom = 156;
                            const maxH = 124;
                            const bHeight = Math.max(8, (item.budget / maxBar) * maxH);
                            const aHeight = Math.max(8, (item.actual / maxBar) * maxH);
                            return (
                                <g key={item.label}>
                                    <rect x={groupX} y={chartBottom - bHeight} width="18" height={bHeight} rx="4" fill="var(--chart-1)" />
                                    <rect x={groupX + 22} y={chartBottom - aHeight} width="18" height={aHeight} rx="4" fill="var(--chart-2)" />
                                    <text x={groupX + 20} y="178" textAnchor="middle" fill="var(--text-muted)" fontSize="11" fontWeight="600">
                                        {item.label}
                                    </text>
                                </g>
                            );
                        })}
                    </svg>
                </article>

                <article className="construction-chart-card">
                    <div className="construction-chart-head">
                        <div>
                            <h2>Cost Distribution</h2>
                            <p>Share of project expenditure by category</p>
                        </div>
                    </div>
                    <div className="construction-donut-row">
                        <div className="construction-donut-ring" style={{ background: `conic-gradient(${donutGradient})` }}>
                            <div className="construction-donut-hole">
                                <strong>100%</strong>
                                <small>Allocated</small>
                            </div>
                        </div>
                        <div className="construction-breakdown-list">
                            {costBreakdown.map((item) => (
                                <div className="construction-breakdown-item" key={item.label}>
                                    <div className="construction-breakdown-meta">
                                        <span>{item.label}</span>
                                        <span>{item.pct}%</span>
                                    </div>
                                    <div className="construction-breakdown-track">
                                        <span style={{ width: `${item.pct}%`, background: item.color }} />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </article>
            </div>

            {/* Module Quick-Access Cards */}
            <div className="construction-dashboard__grid">
                {modules.map((module) => (
                    <Link className="construction-module-card" to={module.path} key={module.title}>
                        <h2>{module.title}</h2>
                        <p>{module.description}</p>
                        <span>Open module →</span>
                    </Link>
                ))}
            </div>

            <div className="construction-notice">
                <strong>Controlled transactions</strong>
                <p>Approvals, goods receipts, stock movements, supplier invoices, payments and journal postings use dedicated API workflows. Posted financial and inventory events are retained in the audit trail.</p>
            </div>
        </section>
    );
};

export default ConstructionDashboard;
