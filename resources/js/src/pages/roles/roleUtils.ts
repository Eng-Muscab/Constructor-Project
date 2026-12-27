import { IRole } from "../../types";

/** Modules by the name their page has in the menu. "Project" keeps the work categories apart from the employee departments. */
const PAGE_NAMES: [RegExp, string][] = [
    [/\bwork categories\b/, "project departments"], [/\bpositions\b/, "titles"], [/\bconstruction expenses\b/, "expense charges"],
    [/\bequipment\b/, "machines"], [/\brevenues\b/, "revenue"], [/\btrash items\b/, "deleted records"], [/^((?:[a-z]+ )?)logs$/, "$1activity logs"], [/^activity activity logs$/, "activity logs"],
    [/\borganizations\b/, "organization"], [/\bpayroll periods\b/, "payroll"],
];
export const pageName = (value: string) => PAGE_NAMES.reduce((text, [saved, shown]) => text.replace(saved, shown), value);
export const pretty = (value: string) => pageName(value).replace(/\b\w/g, char => char.toUpperCase());
export const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
export const isAdmin = (role?: IRole | null) => role?.name.toLowerCase() === "admin";

/** Matrix columns; a permission is "<verb> <module>", e.g. "edit projects". */
export const ACTIONS = ["view", "create", "edit", "delete", "manage", "approve", "pay"] as const;
export type Action = (typeof ACTIONS)[number];
export type Module = { name: string; cells: Partial<Record<Action, string>>; /** Permissions with any other verb, a verb without a column. */ others: string[] };
export const namesOf = (module: Module): string[] => [...Object.values(module.cells) as string[], ...module.others];

export type RoleRow = { id: string; role: IRole; name: string; created: string; user: string };

/** Order-independent fingerprint of a set of permission names. */
export const setKey = (set: Set<string>) => [...set].sort().join("|");
