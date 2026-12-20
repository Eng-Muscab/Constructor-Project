import React, { useEffect, useMemo, useState } from "react";
import Icon, { type IconName } from "../components/Icon";
import axiosInstance from "../utils/axios";

type ReportTab = "projects" | "expenses" | "inventory" | "workforce";

const REPORT_TABS: { key: ReportTab; label: string; icon: IconName; endpoint: string; columns: string[] }[] = [
    {
        key: "projects",
        label: "Projects Report",
        icon: "building",
        endpoint: "/construction/projects",
        columns: ["reference", "name", "client_name", "status", "contract_amount", "planned_start_date"],
    },
    {
        key: "expenses",
        label: "Expenses Report",
        icon: "receipt",
        endpoint: "/construction/construction-expenses",
        columns: ["expense_no", "description", "project_id", "amount", "currency_code", "expense_date", "status"],
    },
    {
        key: "inventory",
        label: "Materials & Inventory",
        icon: "store",
        endpoint: "/construction/materials",
        columns: ["code", "name", "unit", "reorder_level", "default_unit_cost", "is_active"],
    },
    {
        key: "workforce",
        label: "Workforce Report",
        icon: "users",
        endpoint: "/construction/employees",
        columns: ["employee_no", "first_name", "last_name", "phone", "hire_date", "status"],
    },
];

const extractRows = (payload: any): Record<string, any>[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};

const formatHeader = (key: string) =>
    key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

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
        axiosInstance
            .get(current.endpoint, { params: { per_page: 100 } })
            .then((res) => {
                if (active) setRows(extractRows(res));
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
    }, [current.endpoint]);

    const handleExportCsv = () => {
        const headers = current.columns.map(formatHeader);
        const lines = [
            headers.join(","),
            ...rows.map((row) =>
                current.columns
                    .map((col) => {
                        const raw = row[col] ?? "";
                        const escaped = String(raw).replace(/"/g, '""');
                        return `"${escaped}"`;
                    })
                    .join(",")
            ),
        ];
        const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `construction-${current.key}-report.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <section className="construction-page">
            <header className="construction-page__header">
                <div>
                    <p className="construction-eyebrow">Construction ERP</p>
                    <h1>Reports &amp; Analytics</h1>
                    <p>Review live project, expense, inventory, and workforce reports across your company.</p>
                </div>
                <button className="btn btn-primary" type="button" onClick={handleExportCsv}>
                    Export CSV
                </button>
            </header>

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
                                            {typeof row[col] === "boolean"
                                                ? row[col]
                                                    ? "Active"
                                                    : "Inactive"
                                                : row[col] ?? "—"}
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
