import { Column } from "./DataTable";

export type WhoFields = { who?: string | null; who_action?: string | null };

/** The user behind the latest action on a record, with what they did underneath. */
export function WhoCell({ who, who_action }: WhoFields) {
    return <span className="who-cell"><b>{who || "System"}</b>{who_action && <small>{who_action.replaceAll("_", " ")}</small>}</span>;
}

/** "Who" column shared by every data table. */
export const whoColumn = <T extends object>(): Column<T> => ({
    key: "who",
    header: "Who",
    sortable: true,
    value: row => (row as WhoFields).who || "System",
    render: row => <WhoCell {...(row as WhoFields)}/>,
});
