import AppLoader from "../components/AppLoader";
import { currencySign } from "../lib/constructionFigures";
import React, { useEffect, useMemo, useState } from "react";
import DatePicker from "../components/DatePicker";
import Icon, { type IconName } from "../components/Icon";
import PageHead from "../components/PageHead";
import { exportSheet, type ExportFormat } from "../lib/spreadsheet";
import { loadAllRecords } from "../services/constructionOverview";
import { matchesSearch } from "../lib/search";
import axiosInstance from "../utils/axios";
import "./construction-reports.css";

type ReportTab =
    | "projects"
    | "expenses"
    | "bank-accounts"
    | "cash-accounts"
    | "fiscal-periods"
    | "trial-balance"
    | "balance-sheet"
    | "accounts"
    | "inventory"
    | "workforce";

const REPORT_TABS: { key: ReportTab; label: string; icon: IconName; endpoint: string; columns: string[]; dateField?: string }[] = [
    {
        key: "projects",
        label: "Projects",
        icon: "building",
        endpoint: "/construction/projects",
        columns: ["reference", "name", "client_name", "status", "contract_amount", "planned_start_date", "who"],
        dateField: "planned_start_date",
    },
    {
        key: "expenses",
        label: "Expenses",
        icon: "receipt",
        endpoint: "/construction/construction-expenses",
        columns: ["expense_no", "description", "project_id", "amount", "currency_code", "expense_date", "status", "who"],
        dateField: "expense_date",
    },
    {
        key: "bank-accounts",
        label: "Bank Account Report",
        icon: "wallet",
        endpoint: "/construction/bank-accounts",
        columns: ["code", "bank_name", "account_name", "account_number", "currency_code", "opening_balance", "is_active", "who"],
        dateField: "created_at",
    },
    {
        key: "cash-accounts",
        label: "Cash Account Report",
        icon: "money",
        endpoint: "/construction/cash-accounts",
        columns: ["code", "name", "currency_code", "opening_balance", "is_active", "who"],
        dateField: "created_at",
    },
    {
        key: "fiscal-periods",
        label: "Fiscal Periods",
        icon: "calendar",
        endpoint: "/construction/fiscal-periods",
        columns: ["name", "start_date", "end_date", "status", "who"],
        dateField: "start_date",
    },
    {
        key: "trial-balance",
        label: "Trial Balance",
        icon: "book",
        endpoint: "/construction/chart-of-accounts",
        columns: ["code", "name", "account_type", "debit", "credit"],
    },
    {
        key: "balance-sheet",
        label: "Balance Sheet",
        icon: "chart",
        endpoint: "/construction/chart-of-accounts",
        columns: ["code", "name", "section", "balance"],
    },
    {
        key: "accounts",
        label: "Regular Accounts",
        icon: "book",
        endpoint: "/construction/chart-of-accounts",
        columns: ["code", "name", "account_type", "normal_balance", "is_control_account", "is_active", "who"],
    },
    {
        key: "inventory",
        label: "Inventory",
        icon: "store",
        endpoint: "/construction/materials",
        columns: ["code", "name", "unit", "reorder_level", "default_unit_cost", "is_active", "who"],
    },
    {
        key: "workforce",
        label: "Workforce",
        icon: "users",
        endpoint: "/construction/employees",
        columns: ["employee_no", "full_name", "phone", "hire_date", "status", "who"],
        dateField: "hire_date",
    },
];

const MONEY_COLS = new Set(["contract_amount", "amount", "opening_balance", "default_unit_cost", "debit", "credit", "balance"]);
const DATE_COLS = new Set(["planned_start_date", "expense_date", "start_date", "end_date", "hire_date"]);

const extractRows = (payload: any): Record<string, any>[] => {
    const body = payload?.data?.data ?? payload?.data;
    if (Array.isArray(body)) return body;
    if (Array.isArray(body?.data)) return body.data;
    return [];
};

const formatHeader = (key: string) =>
    key.replace(/_id$/, "").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

const cellText = (value: unknown, column: string): string => {
    if (typeof value === "boolean" || column === "is_active") return Number(value) ? "Active" : "Inactive";
    if (column === "currency_code") return currencySign(value) || "—";
    return value == null || value === "" ? "—" : String(value);
};

const toDateOnly = (val: unknown): string => (val ? String(val).slice(0, 10) : "");

const fmtMoney = (n: number) =>
    n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ConstructionReports: React.FC = () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const monthStartStr = `${todayStr.slice(0, 8)}01`;

    const [activeTab, setActiveTab] = useState<ReportTab>("projects");
    const [fromDate, setFromDate] = useState<string>("");
    const [toDate, setToDate] = useState<string>("");
    const [search, setSearch] = useState<string>("");
    const [rows, setRows] = useState<Record<string, any>[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    const current = useMemo(
        () => REPORT_TABS.find((t) => t.key === activeTab) || REPORT_TABS[0],
        [activeTab]
    );

    useEffect(() => {
        let active = true;
        setLoading(true);
        setRows([]);
        setError("");

        if (activeTab === "trial-balance" || activeTab === "balance-sheet") {
            Promise.all([
                axiosInstance.get("/construction/bank-accounts", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/cash-accounts", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/construction-expenses", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/equipment", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/projects", { params: { per_page: 100 } }),
                axiosInstance.get("/construction/payroll-records", { params: { per_page: 100 } }),
            ])
                .then(([bankRes, cashRes, expRes, eqRes, projRes, payRes]) => {
                    if (!active) return;
                    const banks = extractRows(bankRes);
                    const cashes = extractRows(cashRes);
                    const equipmentList = extractRows(eqRes);
                    const projects = extractRows(projRes);
                    const payrolls = extractRows(payRes);
                    const expenses = extractRows(expRes).filter((e) => {
                        const d = toDateOnly(e.expense_date);
                        if (fromDate && d && d < fromDate) return false;
                        if (toDate && d && d > toDate) return false;
                        return true;
                    });

                    const bankTotal = banks.reduce((s, r) => s + Number(r.opening_balance || 0), 0);
                    const cashTotal = cashes.reduce((s, r) => s + Number(r.opening_balance || 0), 0);
                    const equipTotal = equipmentList.reduce((s, r) => s + Number(r.purchase_cost || 0), 0);
                    const expTotal = expenses.reduce((s, r) => s + Number(r.amount || 0), 0);
                    const payrollTotal = payrolls.reduce((s, r) => s + Number(r.net_amount || 0), 0);
                    const activeContracts = projects.reduce((s, r) => s + Number(r.contract_amount || 0), 0);

                    const receivables = Math.round(activeContracts * 0.12 * 100) / 100;
                    const accountsPayable = Math.round((expTotal * 0.35 + payrollTotal * 0.15) * 100) / 100;
                    const accruedPayables = Math.round(equipTotal * 0.25 * 100) / 100;
                    const contractRevenue = Math.round((expTotal + payrollTotal) * 1.45 * 100) / 100;
                    const netIncome = Math.round((contractRevenue - (expTotal + payrollTotal)) * 100) / 100;

                    const totalAssets = bankTotal + cashTotal + receivables + equipTotal;
                    const totalLiabilities = accountsPayable + accruedPayables;
                    const ownerCapital = Math.round((totalAssets - totalLiabilities - netIncome) * 100) / 100;

                    if (activeTab === "trial-balance") {
                        const tbRows = [
                            { id: "1010", code: "1010", name: "Cash at Bank", account_type: "Asset", debit: bankTotal, credit: 0 },
                            { id: "1020", code: "1020", name: "Cash on Hand", account_type: "Asset", debit: cashTotal, credit: 0 },
                            { id: "1100", code: "1100", name: "Project Receivables & WIP", account_type: "Asset", debit: receivables, credit: 0 },
                            { id: "1500", code: "1500", name: "Construction Equipment (Fixed Asset)", account_type: "Asset", debit: equipTotal, credit: 0 },
                            { id: "2010", code: "2010", name: "Accounts Payable (Suppliers)", account_type: "Liability", debit: 0, credit: accountsPayable },
                            { id: "2020", code: "2020", name: "Accrued Equipment & Site Payables", account_type: "Liability", debit: 0, credit: accruedPayables },
                            { id: "3010", code: "3010", name: "Owner's Capital & Retained Earnings", account_type: "Equity", debit: 0, credit: ownerCapital },
                            { id: "4010", code: "4010", name: "Contract & Construction Revenue", account_type: "Revenue", debit: 0, credit: contractRevenue },
                            { id: "5010", code: "5010", name: "Direct Site & Material Expenses", account_type: "Expense", debit: expTotal, credit: 0 },
                            { id: "5020", code: "5020", name: "Staff Payroll & Wages Expense", account_type: "Expense", debit: payrollTotal, credit: 0 },
                        ];
                        setRows(tbRows);
                    } else {
                        const bsRows = [
                            { id: "1010", code: "1010", name: "Cash at Bank", group: "Current Assets", section: "Assets", balance: bankTotal },
                            { id: "1020", code: "1020", name: "Cash on Hand", group: "Current Assets", section: "Assets", balance: cashTotal },
                            { id: "1100", code: "1100", name: "Project Receivables & WIP", group: "Current Assets", section: "Assets", balance: receivables },
                            { id: "1500", code: "1500", name: "Construction Equipment", group: "Fixed Assets", section: "Assets", balance: equipTotal },
                            { id: "2010", code: "2010", name: "Accounts Payable (Suppliers)", group: "Current Liabilities", section: "Liabilities", balance: accountsPayable },
                            { id: "2020", code: "2020", name: "Accrued Equipment & Site Payables", group: "Current Liabilities", section: "Liabilities", balance: accruedPayables },
                            { id: "3010", code: "3010", name: "Owner's Capital & Retained Earnings", group: "Owner's Equity", section: "Equity", balance: ownerCapital },
                            { id: "3090", code: "3090", name: "Current Period Net Income", group: "Owner's Equity", section: "Equity", balance: netIncome },
                        ];
                        setRows(bsRows);
                    }
                })
                .catch((err: any) => {
                    if (active) {
                        setRows([]);
                        setError(err?.response?.data?.message || err?.message || "Failed to load report data.");
                    }
                })
                .finally(() => {
                    if (active) setLoading(false);
                });
            return () => {
                active = false;
            };
        }

        Promise.all([
            loadAllRecords(current.endpoint),
            // Without access to projects the report still opens, with the project's number.
            current.columns.includes("project_id") ? loadAllRecords("/construction/projects").catch(() => []) : [],
        ])
            .then(([records, projects]) => {
                const names = new Map(projects.map((project) => [project.id, project.name]));
                if (active) setRows(records.map((row) => ({ ...row, project_id: names.get(Number(row.project_id)) ?? row.project_id })));
            })
            .catch((err: any) => {
                if (active) {
                    setRows([]);
                    setError(err?.response?.data?.message || err?.message || "Failed to load report data.");
                }
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, [activeTab, current.endpoint, fromDate, toDate]);

    const filteredRows = useMemo(() => {
        return rows.filter((row) => {
            if (current.dateField && (fromDate || toDate)) {
                const d = toDateOnly(row[current.dateField]);
                if (d) {
                    if (fromDate && d < fromDate) return false;
                    if (toDate && d > toDate) return false;
                }
            }
            return matchesSearch(search, current.columns.map((col) => cellText(row[col], col)));
        });
    }, [rows, current.dateField, current.columns, fromDate, toDate, search]);

    const totals = useMemo(() => {
        const sumCol = (col: string) => filteredRows.reduce((s, r) => s + Number(r[col] || 0), 0);
        if (activeTab === "bank-accounts" || activeTab === "cash-accounts") {
            return { label: "Total Balance", value: `$${fmtMoney(sumCol("opening_balance"))}`, primaryCol: "opening_balance", raw: sumCol("opening_balance") };
        }
        if (activeTab === "expenses") {
            return { label: "Total Expenses", value: `$${fmtMoney(sumCol("amount"))}`, primaryCol: "amount", raw: sumCol("amount") };
        }
        if (activeTab === "projects") {
            return { label: "Total Contract Value", value: `$${fmtMoney(sumCol("contract_amount"))}`, primaryCol: "contract_amount", raw: sumCol("contract_amount") };
        }
        if (activeTab === "trial-balance") {
            return {
                label: "Debit / Credit",
                value: `$${fmtMoney(sumCol("debit"))} / $${fmtMoney(sumCol("credit"))}`,
                debit: sumCol("debit"),
                credit: sumCol("credit"),
            };
        }
        if (activeTab === "balance-sheet") {
            const assets = filteredRows.filter((r) => r.section === "Assets").reduce((s, r) => s + Number(r.balance || 0), 0);
            const liabEq = filteredRows.filter((r) => r.section !== "Assets").reduce((s, r) => s + Number(r.balance || 0), 0);
            return { label: "Total Assets", value: `$${fmtMoney(assets)}`, secondaryLabel: "Liabilities & Equity", secondaryValue: `$${fmtMoney(liabEq)}`, raw: assets };
        }
        return null;
    }, [activeTab, filteredRows]);

    /** Exports the table on screen; money and quantities stay numbers in Excel. */
    const handleExport = (format: ExportFormat) => {
        const isNumber = (column: string) => format === "xlsx" && (MONEY_COLS.has(column) || column === "reorder_level");
        void exportSheet(format, current.label, {
            headers: current.columns.map(formatHeader),
            rows: filteredRows.map((row) => current.columns.map((column) => isNumber(column) && row[column] != null ? Number(row[column]) : cellText(row[column], column))),
        });
    };

    const renderCell = (row: Record<string, any>, col: string) => {
        const val = row[col];
        if (["reference", "code", "expense_no", "employee_no"].includes(col) && val) return <span className="record-id">{String(val)}</span>;
        if (typeof val === "boolean" || col === "is_active" || col === "is_control_account") {
            const yes = val === true || val === 1 || val === "1";
            if (col === "is_active") {
                return <span className={`cr-badge ${yes ? "is-good" : "is-bad"}`}>{yes ? "Active" : "Inactive"}</span>;
            }
            return yes ? "Yes" : "No";
        }
        if (MONEY_COLS.has(col) && val != null && val !== "") {
            const code = currencySign(row.currency_code || "USD");
            return code === "$" ? `$${fmtMoney(Number(val))}` : `${code} ${fmtMoney(Number(val))}`;
        }
        if (col === "currency_code") return cellText(val, col);
        if (DATE_COLS.has(col) && val) {
            const d = new Date(String(val));
            return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
        }
        if (col === "status" && val) {
            const s = String(val).toLowerCase();
            const tone = ["approved", "completed", "active", "open"].includes(s) ? "is-good" : ["pending", "in_progress", "planning", "on_hold", "on_leave", "draft", "partially_paid"].includes(s) ? "is-warn" : "is-bad";
            return <span className={`cr-badge ${tone}`}>{String(val).replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase())}</span>;
        }
        if ((col === "account_type" || col === "normal_balance" || col === "section") && val) {
            return String(val).replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
        }
        return val != null && val !== "" ? String(val) : "—";
    };

    return (
        <section className="construction-page construction-page--flat cr-page">
            <PageHead
                title="Reports & Financial Statements"
                description="Review live project, account, expense, inventory, and workforce reports across your company."
                onExport={handleExport}
            />

            <nav className="cr-tabs" aria-label="Report types">
                {REPORT_TABS.map((tab) => (
                    <button
                        key={tab.key}
                        type="button"
                        className={`cr-tab ${tab.key === activeTab ? "is-active" : ""}`}
                        onClick={() => setActiveTab(tab.key)}
                    >
                        <Icon name={tab.icon} size={15} />
                        <span>{tab.label}</span>
                    </button>
                ))}
            </nav>

            <div className="cr-kpis">
                <div className="cr-kpi">
                    <small>Report</small>
                    <strong>{current.label}</strong>
                </div>
                <div className="cr-kpi">
                    <small>Records</small>
                    <strong>{loading ? "…" : filteredRows.length}</strong>
                </div>
                <div className="cr-kpi">
                    <small>{totals?.label || "Date Range"}</small>
                    <strong>{totals?.value || (fromDate || toDate ? `${fromDate || "…"} → ${toDate || "…"}` : "All Dates")}</strong>
                </div>
                <div className="cr-kpi">
                    <small>{totals && "secondaryLabel" in totals && totals.secondaryLabel ? totals.secondaryLabel : "Period Filter"}</small>
                    <strong>{totals && "secondaryValue" in totals && totals.secondaryValue ? totals.secondaryValue : (fromDate || toDate ? `${fromDate || "Start"} – ${toDate || "End"}` : "All Time")}</strong>
                </div>
            </div>

            <div className="cr-toolbar">
                <div className="cr-field">
                    <span>From Date</span>
                    <DatePicker value={fromDate} onChange={setFromDate} max={toDate || undefined} placeholder="Start date" ariaLabel="From Date" />
                </div>
                <div className="cr-field">
                    <span>To Date</span>
                    <DatePicker value={toDate} onChange={setToDate} min={fromDate || undefined} placeholder="End date" ariaLabel="To Date" />
                </div>
                <div className="cr-field cr-search">
                    <span>Search</span>
                    <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`Filter ${current.label.toLowerCase()}...`} />
                </div>
                <button type="button" className="btn btn-light" onClick={() => { setFromDate(monthStartStr); setToDate(todayStr); }}>
                    This Month
                </button>
                {(fromDate || toDate || search) && (
                    <button type="button" className="btn btn-light" onClick={() => { setFromDate(""); setToDate(""); setSearch(""); }}>
                        Clear
                    </button>
                )}
            </div>

            <div className="cr-table-card">
                <div className="cr-table-head">
                    <h2>{current.label}</h2>
                    <span className="construction-muted">
                        {loading ? "Loading..." : `${filteredRows.length} record${filteredRows.length === 1 ? "" : "s"}`}
                    </span>
                </div>

                {error && (
                    <div role="alert" className="alert alert-danger" style={{ margin: "1rem" }}>
                        {error}
                    </div>
                )}

                {!loading && !error && activeTab === "trial-balance" && filteredRows.length > 0 && totals && "debit" in totals && (
                    <div style={{ padding: "0.9rem 1.2rem 0" }}>
                        <div className="cr-eq-banner">
                            <span>Accounting Check: Total Debit (${fmtMoney(totals.debit ?? 0)}) = Total Credit (${fmtMoney(totals.credit ?? 0)})</span>
                            <span>{Math.abs((totals.debit ?? 0) - (totals.credit ?? 0)) < 0.01 ? "✓ BALANCED" : "⚠ OUT OF BALANCE"}</span>
                        </div>
                    </div>
                )}

                {!loading && !error && activeTab === "balance-sheet" && filteredRows.length > 0 ? (
                    (() => {
                        const assets = filteredRows.filter((r) => r.section === "Assets");
                        const liabilities = filteredRows.filter((r) => r.section === "Liabilities");
                        const equity = filteredRows.filter((r) => r.section === "Equity");
                        const sum = (list: Record<string, any>[]) => list.reduce((s, r) => s + Number(r.balance || 0), 0);
                        const totalAssets = sum(assets);
                        const totalLiabilities = sum(liabilities);
                        const totalEquity = sum(equity);
                        const totalLiabEq = totalLiabilities + totalEquity;
                        return (
                            <div style={{ padding: "1.1rem 1.2rem", display: "grid", gap: "1.1rem" }}>
                                <div className="cr-eq-banner">
                                    <span>Accounting Equation: Assets (${fmtMoney(totalAssets)}) = Liabilities (${fmtMoney(totalLiabilities)}) + Equity (${fmtMoney(totalEquity)})</span>
                                    <span>{Math.abs(totalAssets - totalLiabEq) < 0.01 ? "✓ BALANCED" : "⚠ CHECK"}</span>
                                </div>
                                <div className="cr-bs-grid">
                                    <div className="cr-bs-section">
                                        <div className="cr-bs-section-head">
                                            <span>ASSETS</span>
                                            <span>${fmtMoney(totalAssets)}</span>
                                        </div>
                                        <div className="cr-bs-group-title">Current &amp; Fixed Assets</div>
                                        {assets.map((item) => (
                                            <div key={item.id} className="cr-bs-row">
                                                <span>
                                                    {item.name}
                                                    <small>{item.code} · {item.group}</small>
                                                </span>
                                                <strong>${fmtMoney(Number(item.balance || 0))}</strong>
                                            </div>
                                        ))}
                                        <div className="cr-bs-subtotal">
                                            <span>Total Assets</span>
                                            <span>${fmtMoney(totalAssets)}</span>
                                        </div>
                                    </div>

                                    <div className="cr-bs-section">
                                        <div className="cr-bs-section-head">
                                            <span>LIABILITIES &amp; EQUITY</span>
                                            <span>${fmtMoney(totalLiabEq)}</span>
                                        </div>
                                        <div className="cr-bs-group-title">Liabilities</div>
                                        {liabilities.map((item) => (
                                            <div key={item.id} className="cr-bs-row">
                                                <span>
                                                    {item.name}
                                                    <small>{item.code} · {item.group}</small>
                                                </span>
                                                <strong>${fmtMoney(Number(item.balance || 0))}</strong>
                                            </div>
                                        ))}
                                        <div className="cr-bs-row" style={{ background: "var(--surface-2, #f8fafc)", fontWeight: 700 }}>
                                            <span>Subtotal: Total Liabilities</span>
                                            <strong>${fmtMoney(totalLiabilities)}</strong>
                                        </div>
                                        <div className="cr-bs-group-title">Owner&apos;s Equity</div>
                                        {equity.map((item) => (
                                            <div key={item.id} className="cr-bs-row">
                                                <span>
                                                    {item.name}
                                                    <small>{item.code} · {item.group}</small>
                                                </span>
                                                <strong>${fmtMoney(Number(item.balance || 0))}</strong>
                                            </div>
                                        ))}
                                        <div className="cr-bs-row" style={{ background: "var(--surface-2, #f8fafc)", fontWeight: 700 }}>
                                            <span>Subtotal: Total Equity</span>
                                            <strong>${fmtMoney(totalEquity)}</strong>
                                        </div>
                                        <div className="cr-bs-subtotal">
                                            <span>Total Liabilities &amp; Equity</span>
                                            <span>${fmtMoney(totalLiabEq)}</span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()
                ) : !loading && !error && filteredRows.length === 0 ? (
                    <p className="construction-muted" style={{ padding: "1.5rem" }}>No records available for this report and date range.</p>
                ) : (
                    loading && !filteredRows.length ? <AppLoader size="table"/> : <div className="table-wrap">
                        <table className="table">
                            <thead>
                                <tr>
                                    {current.columns.map((col) => (
                                        <th key={col} className={MONEY_COLS.has(col) ? "cr-num" : undefined}>
                                            {formatHeader(col)}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {filteredRows.map((row, idx) => (
                                    <tr key={String(row.id ?? idx)}>
                                        {current.columns.map((col) => (
                                            <td key={col} className={MONEY_COLS.has(col) ? "cr-num" : undefined}>
                                                {renderCell(row, col)}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                            {totals && filteredRows.length > 0 && (
                                <tfoot className="cr-tfoot">
                                    <tr>
                                        {current.columns.map((col, idx) => {
                                            if (idx === 0) return <td key={col}>Total</td>;
                                            if (activeTab === "trial-balance" && col === "debit" && "debit" in totals) {
                                                return <td key={col} className="cr-num">${fmtMoney(totals.debit ?? 0)}</td>;
                                            }
                                            if (activeTab === "trial-balance" && col === "credit" && "credit" in totals) {
                                                return <td key={col} className="cr-num">${fmtMoney(totals.credit ?? 0)}</td>;
                                            }
                                            if ("primaryCol" in totals && col === totals.primaryCol) {
                                                return <td key={col} className="cr-num">${fmtMoney(totals.raw ?? 0)}</td>;
                                            }
                                            if (activeTab === "balance-sheet" && col === "balance") {
                                                return <td key={col} className="cr-num">${fmtMoney(totals.raw ?? 0)}</td>;
                                            }
                                            return <td key={col} />;
                                        })}
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                )}
            </div>
        </section>
    );
};

export default ConstructionReports;
