import { IRole } from "../../types";

/** Work categories are shown as departments; "Project" keeps them apart from the employee departments. Positions are shown as titles. */
export const pretty = (value: string) => value.replace("work categories", "project departments").replace(/\bpositions\b/, "titles").replace(/\b\w/g, char => char.toUpperCase());
export const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
export const isAdmin = (role?: IRole | null) => role?.name.toLowerCase() === "admin";

/** Matrix columns; a permission is "<verb> <module>", e.g. "edit projects". */
export const ACTIONS = ["view", "create", "edit", "delete", "manage"] as const;
export type Action = (typeof ACTIONS)[number];
export type Module = { name: string; cells: Partial<Record<Action, string>> };

export type RoleRow = { id: string; role: IRole; name: string; created: string; user: string };

/** Order-independent fingerprint of a set of permission names. */
export const setKey = (set: Set<string>) => [...set].sort().join("|");
