import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Receipt, RefreshCw } from "lucide-react";
import {
    Bar,
    BarChart,
    CartesianGrid,
    ComposedChart,
    Legend,
    Line,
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
type MonthlyExpenseSeries = { currency: string; data: { key: string; month: string; amount: number; cumulative: number }[] };
type AmountSeries = { currency: string; data: { name: string; amount: number }[] };
type BudgetSpendSeries = { currency: string; data: { name: string; budget: number; spent: number }[] };

function numVal(value: unknown): number {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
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

    return {
        startIso: start.toISOString().slice(0, 10),
        endIso: end.toISOString().slice(0, 10),
    };
}

function inWindow(dateValue: unknown, startIso: string, endIso: string): boolean {
    if (typeof dateValue !== "string" || !dateValue) return true;
    const date = dateValue.slice(0, 10);
    return date >= startIso && date <= endIso;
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
    const expensePage = page("expenses");
    const win = useMemo(() => getDateWindow(range, customStart, customEnd), [range, customStart, customEnd]);

    const filteredProjects = useMemo(() => {
        const rows = projectPage?.rows || [];
        return selectedProjectId === "all" ? rows : rows.filter(project => String(project.id) === selectedProjectId);
    }, [projectPage?.rows, selectedProjectId]);

    const filteredExpenses = useMemo(() => {
        const rows = expensePage?.rows || [];
        return rows.filter(expense => {
            if (selectedProjectId !== "all" && String(expense.project_id) !== selectedProjectId) return false;
            return inWindow(expense.expense_date || expense.created_at, win.startIso, win.endIso);
        });
    }, [expensePage?.rows, selectedProjectId, win]);

    const monthlyExpenseSeries = useMemo<MonthlyExpenseSeries[]>(() => {
        if (!filteredExpenses.length) return [];

        const start = new Date(`${win.startIso}T00:00:00`);
        const end = new Date(`${win.endIso}T00:00:00`);
        const monthsCount = Math.max(1, (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth() + 1);
        const currencies = [...new Set(filteredExpenses.map(expense => String(expense.currency_code || "USD")))];

        return currencies.map(currency => {
            const data = Array.from({ length: monthsCount }, (_, index) => {
                const date = new Date(start.getFullYear(), start.getMonth() + index, 1);
                return {
                    key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
                    month: date.toLocaleDateString(undefined, { month: "short", year: "2-digit" }),
                    amount: 0,
                    cumulative: 0,
                };
            });
            const bucketByMonth = new Map(data.map((bucket, index) => [bucket.key, index]));

            filteredExpenses.forEach(expense => {
                if (String(expense.currency_code || "USD") !== currency || typeof expense.expense_date !== "string") return;
                const index = bucketByMonth.get(expense.expense_date.slice(0, 7));
                if (index !== undefined) data[index].amount += numVal(expense.amount);
            });

            let cumulative = 0;
            data.forEach(bucket => {
                cumulative += bucket.amount;
                bucket.cumulative = cumulative;
            });

            return { currency, data };
        });
    }, [filteredExpenses, win]);

    const largestContractsByCurrency = useMemo(() => {
        const groups = new Map<string, ConstructionRecord[]>();
        filteredProjects.forEach(project => {
            if (numVal(project.contract_amount) <= 0) return;
            const currency = typeof project.currency_code === "string" && project.currency_code ? project.currency_code : "USD";
            const projects = groups.get(currency) || [];
            projects.push(project);
            groups.set(currency, projects);
        });

        return [...groups.entries()].map(([currency, projects]) => ({
            currency,
            projects: [...projects]
                .sort((left, right) => numVal(right.contract_amount) - numVal(left.contract_amount))
                .slice(0, 5)
                .map(project => ({
                    name: String(project.reference || project.name || `Project ${project.id || ""}`),
                    amount: numVal(project.contract_amount),
                })),
        }));
    }, [filteredProjects]);

    const budgetSpendByCurrency = useMemo<BudgetSpendSeries[]>(() => {
        const groups = new Map<string, Map<string, { name: string; budget: number; spent: number }>>();
        const projectNames = new Map<string, string>();

        filteredProjects.forEach(project => {
            if (project.id == null) return;
            const id = String(project.id);
            const currency = typeof project.currency_code === "string" && project.currency_code ? project.currency_code : "USD";
            const name = String(project.reference || project.name || `Project ${id}`);
            projectNames.set(id, name);
            const data = groups.get(currency) || new Map();
            data.set(id, { name, budget: numVal(project.contract_amount), spent: 0 });
            groups.set(currency, data);
        });

        filteredExpenses.forEach(expense => {
            if (expense.project_id == null) return;
            const id = String(expense.project_id);
            const currency = String(expense.currency_code || "USD");
            const data = groups.get(currency) || new Map();
            const project = data.get(id) || {
                name: projectNames.get(id) || `Project ${id}`,
                budget: 0,
                spent: 0,
            };
            project.spent += numVal(expense.amount);
            data.set(id, project);
            groups.set(currency, data);
        });

        return [...groups.entries()].map(([currency, projects]) => ({
            currency,
            data: [...projects.values()]
                .sort((left, right) => (right.budget + right.spent) - (left.budget + left.spent))
                .slice(0, 8),
        }));
    }, [filteredProjects, filteredExpenses]);

    const expenseAmountsByStatus = useMemo<AmountSeries[]>(() => {
        const groups = new Map<string, Map<string, number>>();
        filteredExpenses.forEach(expense => {
            const currency = String(expense.currency_code || "USD");
            const status = typeof expense.status === "string" && expense.status
                ? expense.status.replace(/_/g, " ").replace(/\b\w/g, character => character.toUpperCase())
                : "Unspecified";
            const amounts = groups.get(currency) || new Map<string, number>();
            amounts.set(status, (amounts.get(status) || 0) + numVal(expense.amount));
            groups.set(currency, amounts);
        });

        return [...groups.entries()].map(([currency, amounts]) => ({
            currency,
            data: [...amounts.entries()]
                .map(([name, amount]) => ({ name, amount }))
                .sort((left, right) => right.amount - left.amount),
        }));
    }, [filteredExpenses]);

    const handleExportCsv = () => {
        const headers = ["Type", "Reference", "Name/Description", "Status", "Amount", "Currency", "Date"];
        const lines = [
            headers.join(","),
            ...filteredProjects.map(project =>
                [
                    "Project",
                    project.reference || "",
                    project.name || "",
                    project.status || "",
                    numVal(project.contract_amount),
                    project.currency_code || "USD",
                    project.planned_end_date || "",
                ].map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")
            ),
            ...filteredExpenses.map(expense =>
                [
                    "Expense",
                    expense.expense_no || "",
                    expense.description || "",
                    expense.status || "",
                    numVal(expense.amount),
                    expense.currency_code || "USD",
                    expense.expense_date || "",
                ].map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")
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
                    <p className="ce-subtitle">Review project contract values and expense trends.</p>
                </div>

                <div className="ce-filters">
                    <select className="ce-control" aria-label="Date range" value={range} onChange={event => setRange(event.target.value as DateRangeKey)}>
                        <option value="month">This month</option>
                        <option value="3months">3 months</option>
                        <option value="year">Year</option>
                        <option value="custom">Custom</option>
                    </select>

                    {range === "custom" && <>
                        <input type="date" className="ce-control" aria-label="Start date" value={customStart} onChange={event => setCustomStart(event.target.value)}/>
                        <input type="date" className="ce-control" aria-label="End date" value={customEnd} onChange={event => setCustomEnd(event.target.value)}/>
                    </>}

                    <select className="ce-control" aria-label="Filter by project" value={selectedProjectId} onChange={event => setSelectedProjectId(event.target.value)}>
                        <option value="all">All projects</option>
                        {(projectPage?.rows || []).map(project => (
                            <option key={project.id} value={String(project.id)}>
                                {project.reference ? `${project.reference} — ${project.name || ""}` : project.name || `Project #${project.id}`}
                            </option>
                        ))}
                    </select>

                    <button type="button" className="ce-btn ce-btn--secondary" onClick={handleExportCsv}>
                        <Download size={18} strokeWidth={1.75}/> Export
                    </button>
                </div>
            </header>

            {failures.length > 0 && (
                <div className="ce-banner-warn" role="status">
                    <span>Some analysis data could not be loaded: {failures.join(", ")}. Check the related module permissions.</span>
                    <button type="button" className="ce-btn ce-btn--secondary" onClick={() => void fetchOverview()}>
                        <RefreshCw size={18} strokeWidth={1.75}/> Retry
                    </button>
                </div>
            )}

            <div className="ce-analysis-grid" aria-busy={loading}>
                <section className="ce-analysis-chart">
                    <header className="ce-analysis-chart__head">
                        <div>
                            <h2>Expense activity</h2>
                            <p>Monthly spend and cumulative trend for the selected period.</p>
                        </div>
                        <Link className="ce-link" to="/construction/construction-expenses">View expenses</Link>
                    </header>

                    {loading ? <div className="ce-skeleton ce-skeleton--chart"/> : filteredExpenses.length === 0 ? (
                        <p className="ce-analysis-empty">No expense activity in the selected period.</p>
                    ) : (
                        <div className="ce-analysis-series">
                            {monthlyExpenseSeries.map(series => <div className="ce-analysis-series__item" key={series.currency}>
                                <h3>{series.currency}</h3>
                                <div className="ce-chart-wrap">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <ComposedChart data={series.data} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false}/>
                                            <XAxis dataKey="month" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <YAxis tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <Tooltip content={<ChartTooltip unit={series.currency}/>}/>
                                            <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }}/>
                                            <Bar dataKey="amount" name="Monthly spend" fill="var(--chart-1)" radius={[5, 5, 0, 0]}/>
                                            <Line type="monotone" dataKey="cumulative" name="Cumulative spend" stroke="var(--chart-2)" strokeWidth={2.5} dot={{ r: 3 }}/>
                                        </ComposedChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>)}
                        </div>
                    )}
                </section>

                <section className="ce-analysis-chart">
                    <header className="ce-analysis-chart__head">
                        <div>
                            <h2>Largest project contracts</h2>
                            <p>Highest contract values, grouped by currency.</p>
                        </div>
                        <Link className="ce-link" to="/construction/projects">View projects</Link>
                    </header>

                    {loading ? <div className="ce-skeleton ce-skeleton--chart"/> : largestContractsByCurrency.length === 0 ? (
                        <p className="ce-analysis-empty">No project contract values are available.</p>
                    ) : (
                        <div className="ce-analysis-series">
                            {largestContractsByCurrency.map(group => <div className="ce-analysis-series__item" key={group.currency}>
                                <h3>{group.currency}</h3>
                                <div className="ce-chart-wrap">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={group.projects} layout="vertical" margin={{ top: 4, right: 18, left: 12, bottom: 0 }}>
                                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false}/>
                                            <XAxis type="number" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <YAxis type="category" dataKey="name" width={120} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <Tooltip content={<ChartTooltip unit={group.currency}/>}/>
                                            <Bar dataKey="amount" name="Contract value" fill="var(--chart-1)" radius={[0, 5, 5, 0]}/>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>)}
                        </div>
                    )}
                </section>

                <section className="ce-analysis-chart">
                    <header className="ce-analysis-chart__head">
                        <div>
                            <h2>Contract budget vs. spend</h2>
                            <p>Compare contract values with recorded expenses by project.</p>
                        </div>
                        <Link className="ce-link" to="/construction/construction-expenses">View expenses</Link>
                    </header>

                    {loading ? <div className="ce-skeleton ce-skeleton--chart"/> : budgetSpendByCurrency.length === 0 ? (
                        <p className="ce-analysis-empty">No project budgets or linked expenses are available.</p>
                    ) : (
                        <div className="ce-analysis-series">
                            {budgetSpendByCurrency.map(group => <div className="ce-analysis-series__item" key={group.currency}>
                                <h3>{group.currency}</h3>
                                <div className="ce-chart-wrap">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={group.data} layout="vertical" margin={{ top: 4, right: 18, left: 12, bottom: 0 }}>
                                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false}/>
                                            <XAxis type="number" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <YAxis type="category" dataKey="name" width={120} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <Tooltip content={<ChartTooltip unit={group.currency}/>}/>
                                            <Legend wrapperStyle={{ fontSize: 12, color: "var(--text-muted)" }}/>
                                            <Bar dataKey="budget" name="Contract value" fill="var(--chart-1)" radius={[0, 5, 5, 0]}/>
                                            <Bar dataKey="spent" name="Recorded expenses" fill="var(--chart-2)" radius={[0, 5, 5, 0]}/>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>)}
                        </div>
                    )}
                </section>

                <section className="ce-analysis-chart">
                    <header className="ce-analysis-chart__head">
                        <div>
                            <h2>Expense value by status</h2>
                            <p>Compare the value of expenses across workflow statuses.</p>
                        </div>
                        <Link className="ce-link" to="/construction/construction-expenses">View expenses</Link>
                    </header>

                    {loading ? <div className="ce-skeleton ce-skeleton--chart"/> : expenseAmountsByStatus.length === 0 ? (
                        <p className="ce-analysis-empty">No expense values are available for this period.</p>
                    ) : (
                        <div className="ce-analysis-series">
                            {expenseAmountsByStatus.map(group => <div className="ce-analysis-series__item" key={group.currency}>
                                <h3>{group.currency}</h3>
                                <div className="ce-chart-wrap">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={group.data} layout="vertical" margin={{ top: 4, right: 18, left: 12, bottom: 0 }}>
                                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" horizontal={false}/>
                                            <XAxis type="number" tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <YAxis type="category" dataKey="name" width={120} tick={{ fill: "var(--text-muted)", fontSize: 12 }} stroke="var(--border)"/>
                                            <Tooltip content={<ChartTooltip unit={group.currency}/>}/>
                                            <Bar dataKey="amount" name="Expense value" fill="var(--chart-3)" radius={[0, 5, 5, 0]}/>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>)}
                        </div>
                    )}
                </section>
            </div>
        </section>
    );
};

export default ConstructionAnalysis;
