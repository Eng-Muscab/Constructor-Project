import type { IconName } from "../components/Icon";

export type SettingsNavigationItem = { id: string; label: string; icon: IconName; /** One of these opens it. */ permissions: string[] };

/** Shared by Settings and the sidebar ordering editor. */
export const SETTINGS_NAVIGATION: SettingsNavigationItem[] = [
    { id: "organization", label: "Organization", icon: "building", permissions: ["edit organizations", "manage settings"] },
    { id: "roles", label: "Roles & Permissions", icon: "shield", permissions: ["view roles"] },
    { id: "sidebar-order", label: "Sidebar Menu Ordering", icon: "menu", permissions: ["manage settings"] },
    { id: "database", label: "Database Updates", icon: "refresh", permissions: ["manage settings"] },
];

/** One of these opens the Settings page; each part of it then asks for its own. */
export const SETTINGS_PERMISSIONS = [...new Set(SETTINGS_NAVIGATION.flatMap(item => item.permissions))];
