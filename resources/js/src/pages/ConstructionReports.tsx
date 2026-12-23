import { currencySign } from "../lib/constructionFigures";
import React, { useEffect, useMemo, useState } from "react";
import Icon, { type IconName } from "../components/Icon";
import PageHead from "../components/PageHead";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { loadAllRecords } from "../services/constructionOverview";

type ReportTab = "projects" | "expenses" | "inventory" | "workforce";

const REPORT_TABS: { key: ReportTab; label: string; icon: IconName; endpoint: string; columns: string[] }[] = [
    {
        key: "projects",
        label: "Projects Report",
        icon: "building",
        endpoint: "/construction/projects",
        columns: ["reference", "name", "client_name", "status", "contract_amount", "planned_start_date", "who"],
    },
    {
        key: "expenses",
        label: "Expenses Report",
        icon: "receipt",
        endpoint: "/construction/construction-expenses",
        columns: ["expense_no", "description", "project_id", "amount", "currency_code", "expense_date", "status", "who"],
    },
    {
        key: "inventory",
        label: "Materials & Inventory",
        icon: "store",
        endpoint: "/construction/materials",
        columns: ["code", "name", "unit", "reorder_level", "default_unit_cost", "is_active", "who"],
    },
    {
        key: "workforce",
        label: "Workforce Report",
        icon: "users",
        endpoint: "/construction/employees",
        columns: ["employee_no", "full_name", "phone", "hire_date", "status", "who"],
    },
];

const formatHeader = (key: string) =>
    key.replace(/_id$/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const cellText = (value: unknown, column: string): string => {
    if (typeof value === "boolean" || column === "is_active") return Number(value) ? "Active" : "Inactive";
    if (column === "currency_code") return currencySign(value) || "—";
    return value == null || value === "" ? "—" : String(value);
};

const ConstructionReports: React.FC = () => {
    const [activeTab, setActiveTab] = useState<ReportTab>("projects");
    const [rows, setRows] = useState<Record<string, any>[]>([]);
    const [loading, setLoading] = useState(false);

    const current = useMemo(
        () => REPORT_TABS.find((t) => t.key === activeTab) || REPORT_TABS[0],
        [activeTab]
    );

    useEffect(() => {
        let active = true;
        setLoading(true);
        setRows([]);
        Promise.all([
            loadAllRecords(current.endpoint),
            // Without access to projects the report still opens, with the project's number.
            current.columns.includes("project_id") ? loadAllRecords("/construction/projects").catch(() => []) : [],
        ])
            .then(([records, projects]) => {
                const names = new Map(projects.map((project) => [project.id, project.name]));
                if (active) setRows(records.map((row) => ({ ...row, project_id: names.get(Number(row.project_id)) ?? row.project_id })));
            })
            .catch(() => {
                if (active) setRows([]);
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [current]);

    /** Exports the table on screen; money and quantities stay numbers in Excel. */
    const handleExport = (format: ExportFormat) => {
        const isNumber = (column: string) => format === "xlsx" && /amount|cost|level/.test(column);
        void exportSheet(format, current.label, {
            headers: current.columns.map(formatHeader),
            rows: rows.map((row) => current.columns.map((column) => isNumber(column) && row[column] != null ? Number(row[column]) : cellText(row[column], column))),
        });
    };

    return (
        <section className="construction-page">
            <PageHead
                title="Reports"
                description="Review live project, expense, inventory, and workforce reports across your company."
                onExport={handleExport}
            />

            <div className="module-tabs" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
                {REPORT_TABS.map((tab) => (
                    <button
                        key={tab.key}
                        type="button"
                        className={tab.key === activeTab ? "btn btn-primary" : "btn-light"}
                        style={{ padding: "0.5rem 0.95rem", borderRadius: "8px", cursor: "pointer", fontWeight: 600 }}
                        onClick={() => setActiveTab(tab.key)}
                    >
                        <Icon name={tab.icon} size={15} />
                        <span>{tab.label}</span>
                    </button>
                ))}
            </div>

            <div className="card" style={{ padding: "1rem", overflowX: "auto" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
                    <h2 style={{ margin: 0, fontSize: "1.05rem" }}>{current.label}</h2>
                    <span className="badge-ok" style={{ padding: "0.25rem 0.65rem", borderRadius: "999px", fontSize: "0.8rem", fontWeight: 700 }}>
                        {rows.length} {rows.length === 1 ? "record" : "records"}
                    </span>
                </div>

                {loading ? (
                    <p style={{ color: "var(--text-muted)", margin: "1rem 0" }}>Loading report data…</p>
                ) : rows.length === 0 ? (
                    <p style={{ color: "var(--text-muted)", margin: "1rem 0" }}>
                        No records found for {current.label.toLowerCase()} yet.
                    </p>
                ) : (
                    <table className="table" style={{ width: "100%", borderCollapse: "collapse" }}>
                        <thead>
                            <tr>
                                {current.columns.map((col) => (
                                    <th key={col} style={{ textAlign: "left", padding: "0.65rem 0.75rem" }}>
                                        {formatHeader(col)}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, idx) => (
                                <tr key={row.id ?? idx}>
                                    {current.columns.map((col) => (
                                        <td key={col} style={{ padding: "0.65rem 0.75rem" }}>
                                            {cellText(row[col], col)}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </section>
    );
};

export default ConstructionReports;
