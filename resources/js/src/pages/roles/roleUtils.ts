import { IPermission, IRole } from "../../types";

export const pretty = (value: string) => value.replace(/\b\w/g, char => char.toUpperCase());
/** "view construction expenses" reads "View Expense Charges": the verb with the name its page has. */
export const permissionLabel = (permission: IPermission) => `${sentence(permission.name.split(" ")[0])} ${permission.module || pretty(permission.name.split(" ").slice(1).join(" "))}`;
export const sentence = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
export const isAdmin = (role?: IRole | null) => role?.name.toLowerCase() === "admin";

/** Matrix columns; a permission is "<verb> <module>", e.g. "edit projects". */
export const ACTIONS = ["view", "create", "edit", "delete", "manage", "approve", "pay"] as const;
export type Action = (typeof ACTIONS)[number];
export type Module = { name: string; /** Heading of the menu it is under. */ menu: string; cells: Partial<Record<Action, string>>; /** Permissions with any other verb, a verb without a column. */ others: string[] };
export const namesOf = (module: Module): string[] => [...Object.values(module.cells) as string[], ...module.others];

export type RoleRow = { id: string; role: IRole; name: string; created: string; user: string };

/** Order-independent fingerprint of a set of permission names. */
export const setKey = (set: Set<string>) => [...set].sort().join("|");
