import { MutableRefObject } from "react";
import DataTable from "../../components/DataTable";
import Icon from "../../components/Icon";
import { useRowFilters } from "../../components/TableFilters";
import { usePermission } from "../../hooks/usePermission";
import { IRole } from "../../types";
import { roleColumns } from "./rolesColumns";
import { RoleRow, isAdmin } from "./roleUtils";

const FILTERS = {
    selects: [
        { key: "name", all: "All roles", value: (row: RoleRow) => row.name },
        { key: "who", all: "Who: everyone", value: (row: RoleRow) => row.user },
    ],
    dateLabel: "Created",
    date: (row: RoleRow) => row.created,
};

type Props = {
    rows: RoleRow[];
    viewRef: MutableRefObject<RoleRow[]>;
    isError: boolean;
    isLoading: boolean;
    onRetry: () => void;
    onManage: (role: IRole) => void;
    onEdit: (role: IRole) => void;
    onDelete: (role: IRole) => void;
};

/** Roles data table with manage / edit / delete row actions (or the load-error panel). */
export default function RolesTable({ rows, viewRef, isError, isLoading, onRetry, onManage, onEdit, onDelete }: Props) {
    const { hasPermission } = usePermission();
    const canEdit = hasPermission("edit roles");
    const { rows: shown, filters } = useRowFilters(rows, FILTERS);
    if (isError) return <section className="panel">
        <div className="table-state error">Unable to load roles. <button className="text-button" onClick={onRetry}>Try again</button></div>
    </section>;

    return <DataTable rows={shown} filters={filters} columns={roleColumns} title="Roles" viewRef={viewRef} searchPlaceholder="Search roles & permission" loading={isLoading} emptyText="No roles found."
        actions={row => <>
            {canEdit && <button title="Manage permissions" onClick={() => onManage(row.role)}><Icon name="shield" size={15}/></button>}
            {canEdit && <button title="Edit role" onClick={() => onEdit(row.role)}><Icon name="edit" size={15}/></button>}
            {hasPermission("delete roles") && <button title={isAdmin(row.role) ? "Admin role cannot be deleted" : "Delete role"} disabled={isAdmin(row.role)} className="danger" onClick={() => !isAdmin(row.role) && onDelete(row.role)}><Icon name="delete" size={15}/></button>}
        </>}/>;
}
