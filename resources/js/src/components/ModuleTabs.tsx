import { NavLink } from "react-router-dom";
import { usePermission } from "../hooks/usePermission";
import Icon, { type IconName } from "./Icon";

export type ModuleTab = { label: string; path: string; icon: IconName; permission?: string };

/** Pages behind Accounts in the menu. */
export const ACCOUNTS_TABS: ModuleTab[] = [
    { label: "Transactions", path: "/construction/transactions", icon: "receipt", permission: "view transactions" },
    { label: "Payment Methods", path: "/construction/payment-methods", icon: "wallet", permission: "view payment methods" },
    { label: "Waafi", path: "/construction/waafi", icon: "money", permission: "view waafi settings" },
];

/** Pages behind Attendance in the menu. */
export const ATTENDANCE_TABS: ModuleTab[] = [
    { label: "Daily Attendance", path: "/construction/attendance", icon: "check", permission: "view attendance" },
    { label: "Weekly Salaries", path: "/construction/weekly-salaries", icon: "wallet", permission: "view payroll periods" },
];

/** Pages behind Expense in the menu: the categories, the charges (the expenses themselves) and their payments. */
export const EXPENSE_TABS: ModuleTab[] = [
    { label: "Expense Categories", path: "/construction/expense-categories", icon: "filter", permission: "view expense categories" },
    { label: "Expense Charges", path: "/construction/construction-expenses", icon: "receipt", permission: "view construction expenses" },
    { label: "Expense Payments", path: "/construction/expense-payments", icon: "wallet", permission: "view construction expenses" },
];

/** Pages behind Equipment in the menu: what is bought and used up, and what is kept and used again. */
export const EQUIPMENT_TABS: ModuleTab[] = [
    { label: "Materials", path: "/construction/materials", icon: "store", permission: "view materials" },
    { label: "Machines", path: "/construction/equipment", icon: "settings", permission: "view equipment" },
];

/** Tabs between pages that share one menu entry. */
export default function ModuleTabs({ tabs }: { tabs: ModuleTab[] }) {
    const { hasPermission } = usePermission();
    return (
        <nav className="module-tabs" aria-label="Module sections" style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem", marginBottom: "1rem" }}>
            {tabs.filter((tab) => !tab.permission || hasPermission(tab.permission)).map((tab) => (
                <NavLink key={tab.path} to={tab.path} className={({ isActive }) => (isActive ? "active" : "")}>
                    <Icon name={tab.icon} size={15} />
                    <span>{tab.label}</span>
                </NavLink>
            ))}
        </nav>
    );
}
