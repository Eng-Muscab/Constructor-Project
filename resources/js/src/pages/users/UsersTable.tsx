import AppLoader from "../../components/AppLoader";
import { ReactNode } from "react";
import Icon from "../../components/Icon";
import TableEntries from "../../components/TableEntries";
import TablePages from "../../components/TablePages";
import TableFilters, { type FilterOption, type FilterValues } from "../../components/TableFilters";
import { selectAllProps } from "../../lib/selectAll";
import { IUser } from "../../types";
import UserRow from "./UserRow";

type Props = {
    records: IUser[];
    isLoading: boolean;
    isError: boolean;
    page: number;
    lastPage: number;
    total: number;
    perPage: number;
    onPerPage: (value: number) => void;
    roles: FilterOption[];
    filters: FilterValues;
    onFilters: (values: FilterValues) => void;
    canEdit: boolean;
    canDelete: boolean;
    isChangingAccess: boolean;
    search: string;
    onSearchChange: (value: string) => void;
    onSearch: (query: string) => void;
    onPage: (page: number) => void;
    onReset: (user: IUser) => void;
    onToggleAccess: (user: IUser) => void;
    onView: (user: IUser) => void;
    onEdit: (user: IUser) => void;
    onDelete: (user: IUser) => void;
};

const stateRow = (content: ReactNode) => <tr><td colSpan={10}>{content}</td></tr>;

/** Server-paginated users table with search toolbar and pager. */
export default function UsersTable({ records, isLoading, isError, page, lastPage, total, perPage, onPerPage, roles, filters, onFilters, canEdit, canDelete, isChangingAccess, search, onSearchChange, onSearch, onPage, onReset, onToggleAccess, onView, onEdit, onDelete }: Props) {
    return <section className="panel construction-table-panel template-datatable data-table">
        <div className="panel-toolbar dt-toolbar">
            <form className="table-search" onSubmit={e => { e.preventDefault(); onSearch(search); }}>
                <input aria-label="Search users" value={search} onChange={e => onSearchChange(e.target.value)} placeholder="Search"/>
            </form>
            <div className="table-tools"><TableFilters dateLabel="Date added" values={filters} onChange={onFilters} selects={[
                { key: "role_id", all: "All roles", options: roles },
                { key: "status", all: "All statuses", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "suspended", label: "Suspended" }] },
            ]}/></div>
        </div>
        <div className="table-wrap"><table className="table">
            <thead><tr><th><input type="checkbox" {...selectAllProps}/></th><th>User Name</th><th>Phone</th><th>Email</th><th>Role</th><th>Mode</th><th>Last Seen</th><th>Status</th><th>Who</th><th>Actions</th></tr></thead>
            <tbody>
                {isLoading ? stateRow(<AppLoader size="table"/>)
                    : isError ? stateRow(<div className="table-state error">Unable to load users. Check the API connection.</div>)
                    : records.length === 0 ? stateRow(<div className="table-state">No users found.</div>)
                    : records.map((user) => <UserRow key={user.id} user={user}
                        accessStatus={user.status || "active"}
                        canEdit={canEdit} canDelete={canDelete} isChangingAccess={isChangingAccess}
                        onReset={onReset} onToggleAccess={onToggleAccess} onView={onView} onEdit={onEdit} onDelete={onDelete}/>)}
            </tbody>
        </table></div>
        <div className="datatable-footer">
            <TableEntries page={page} perPage={perPage} total={total} onPerPage={onPerPage} />
            <TablePages page={page} pages={lastPage} onPage={onPage}/>
        </div>
    </section>;
}
