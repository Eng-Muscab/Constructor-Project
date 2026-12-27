import { utcTime } from "./dates";
import { isoDate } from "../components/DatePicker";
import { ConstructionRecord } from "../services/constructionOverview";

export type ExpenseGroup = "approved" | "pending" | "rejected";

export const amountOf = (value: unknown): number => {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
};

export const currencyOf = (row: ConstructionRecord): string => row.currency_code || "USD";

export const expenseGroup = (row: ConstructionRecord): ExpenseGroup => {
    const status = String(row.status || "").toLowerCase();
    if (["approved", "partially_paid", "paid"].includes(status)) return "approved";
    return ["rejected", "cancelled"].includes(status) ? "rejected" : "pending";
};

export const sumAmounts = (rows: ConstructionRecord[], key: "amount" | "contract_amount" = "amount"): number =>
    rows.reduce((sum, row) => sum + amountOf(row[key]), 0);

/** US dollars show as $, other currencies by their code. */
export const currencySign = (currency: unknown): string => currency === "USD" ? "$" : String(currency ?? "");
export const money = (value: number, currency: string): string => {
    const figure = Math.abs(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
    return `${value < 0 ? "-" : ""}${currency === "USD" ? "$" : `${currency} `}${figure}`;
};

export const counted = (count: number, word: string): string => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

export const statusLabel = (status?: string | null): string =>
    (status || "unspecified").replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export const shortDate = (value?: string | null): string => {
    const date = value ? new Date(`${value.slice(0, 10)}T00:00:00`) : null;
    return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—";
};

/** Currencies in use, most used first. Amounts in different currencies are never added together. */
export const currenciesIn = (...lists: ConstructionRecord[][]): string[] => {
    const counts = new Map<string, number>();
    lists.flat().forEach((row) => counts.set(currencyOf(row), (counts.get(currencyOf(row)) || 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([currency]) => currency);
};

/** The work week starts on Saturday. */
const WEEK_START = 6;

export type PeriodTotals = { today: number; yesterday: number; week: number; lastWeek: number; month: number; lastMonth: number };

/** Totals for today, this week and this month up to today, each with the full period before it. */
export const periodTotals = (rows: ConstructionRecord[], dateKey: "expense_date" | "revenue_date", now = new Date()): PeriodTotals => {
    const day = (year: number, month: number, date: number) => isoDate(new Date(year, month, date));
    const [year, month, date] = [now.getFullYear(), now.getMonth(), now.getDate()];
    const weekStart = date - ((now.getDay() - WEEK_START + 7) % 7);
    const between = (from: string, to: string) => sumAmounts(rows.filter((row) => {
        const value = String(row[dateKey] || "").slice(0, 10);
        return value >= from && value <= to;
    }));
    const today = day(year, month, date);
    return {
        today: between(today, today),
        yesterday: between(day(year, month, date - 1), day(year, month, date - 1)),
        week: between(day(year, month, weekStart), today),
        lastWeek: between(day(year, month, weekStart - 7), day(year, month, weekStart - 1)),
        month: between(day(year, month, 1), today),
        lastMonth: between(day(year, month - 1, 1), day(year, month, 0)),
    };
};

export type MonthFigure = { key: string; month: string; approved: number; pending: number; revenue: number; expense: number };

/** One entry for every month from `start` to `end` (YYYY-MM-DD), including the empty ones. Rejected expenses are left out. */
export const monthlyFigures = (expenses: ConstructionRecord[], revenues: ConstructionRecord[], start: string, end: string): MonthFigure[] => {
    const [startYear, startMonth] = start.split("-").map(Number);
    const [endYear, endMonth] = end.split("-").map(Number);
    const count = Math.max(1, (endYear - startYear) * 12 + endMonth - startMonth + 1);
    const months = Array.from({ length: count }, (_, index) => {
        const date = new Date(startYear, startMonth - 1 + index, 1);
        return {
            key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
            month: date.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }),
            approved: 0,
            pending: 0,
            revenue: 0,
            expense: 0,
        };
    });
    const byKey = new Map(months.map((month) => [month.key, month]));
    expenses.forEach((row) => {
        const group = expenseGroup(row);
        const month = byKey.get(String(row.expense_date || "").slice(0, 7));
        if (!month || group === "rejected") return;
        month[group] += amountOf(row.amount);
        month.expense += amountOf(row.amount);
    });
    revenues.forEach((row) => {
        const month = byKey.get(String(row.revenue_date || "").slice(0, 7));
        if (month) month.revenue += amountOf(row.amount);
    });
    return months;
};

export type ProjectFigure = { project: ConstructionRecord; contract: number; approved: number; pending: number; used: number | null };

/** Contract and spending per project, in the project's own currency. */
export const projectFigures = (projects: ConstructionRecord[], expenses: ConstructionRecord[], currency: string): ProjectFigure[] => {
    const spent = new Map<number, { approved: number; pending: number }>();
    expenses.forEach((row) => {
        const group = expenseGroup(row);
        if (row.project_id == null || group === "rejected" || currencyOf(row) !== currency) return;
        const totals = spent.get(Number(row.project_id)) || { approved: 0, pending: 0 };
        totals[group] += amountOf(row.amount);
        spent.set(Number(row.project_id), totals);
    });
    return projects.filter((project) => currencyOf(project) === currency).map((project) => {
        const { approved, pending } = spent.get(Number(project.id)) || { approved: 0, pending: 0 };
        const contract = amountOf(project.contract_amount);
        return { project, contract, approved, pending, used: contract > 0 ? (approved / contract) * 100 : null };
    });
};

export const percent = (value: number | null): string =>
    value === null ? "—" : `${value > 0 && value < 10 ? value.toFixed(1) : Math.round(value)}%`;

/** The server sends "2026-12-25 10:30:00"; shown as a date and time where the viewer is. */
export const dateTimeText = (value: string | null) => {
    const date = value ? new Date(utcTime(value)) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
        : "—";
};
