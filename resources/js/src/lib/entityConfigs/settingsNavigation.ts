import type { IconName } from "../../components/Icon";

export type SettingsNavigationItem = { id: string; label: string; icon: IconName };

/** Shared by Settings and the sidebar ordering editor. */
export const SETTINGS_NAVIGATION: SettingsNavigationItem[] = [
    { id: "organization", label: "Organization", icon: "building" },
    { id: "roles", label: "Roles & Permissions", icon: "shield" },
    { id: "branches", label: "Branches", icon: "school" },
    { id: "sidebar-order", label: "Sidebar Menu Ordering", icon: "menu" },
    { id: "payment", label: "Payment Configurations", icon: "wallet" },
    { id: "database", label: "Database Updates", icon: "refresh" },
];
