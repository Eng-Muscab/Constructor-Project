import { ReactNode } from "react";
import Icon from "../../components/Icon";
import { selectAllProps } from "../../lib/selectAll";
import { IUser } from "../../types";
import UserRow from "./UserRow";

type Props = {
    records: IUser[];
    isLoading: boolean;
    isError: boolean;
    page: number;
    lastPage: number;
    perPage: number;
    onPerPage: (value: number) => void;
    statusFilter: string;
    onStatusChange: (value: string) => void;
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

const stateRow = (content: ReactNode) => <tr><td colSpan={8}>{content}</td></tr>;

/** Server-paginated users table with search toolbar and pager. */
export default function UsersTable({ records, isLoading, isError, page, lastPage, perPage, onPerPage, statusFilter, onStatusChange, canEdit, canDelete, isChangingAccess, search, onSearchChange, onSearch, onPage, onReset, onToggleAccess, onView, onEdit, onDelete }: Props) {
    return <section className="panel template-datatable">
        <div className="panel-toolbar">
            <form className="table-search" onSubmit={e => { e.preventDefault(); onSearch(search); }}>
                <input aria-label="Search users" value={search} onChange={e => onSearchChange(e.target.value)} placeholder="Search"/>
            </form>
            <div className="table-tools"><select aria-label="Filter by status" value={statusFilter} onChange={event => onStatusChange(event.target.value)}>
                <option value="">Status</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="suspended">Suspended</option>
            </select></div>
        </div>
        <div className="table-wrap"><table>
            <thead><tr><th><input type="checkbox" {...selectAllProps}/></th><th>User Name</th><th>Phone</th><th>Email</th><th>Role</th><th>Mode</th><th>Status</th><th></th></tr></thead>
            <tbody>
                {isLoading ? stateRow(<div className="table-state"><span className="spinner"/>Loading users...</div>)
                    : isError ? stateRow(<div className="table-state error">Unable to load users. Check the API connection.</div>)
                    : records.length === 0 ? stateRow(<div className="table-state">No users found.</div>)
                    : records.map((user, index) => <UserRow key={user.id} user={user} index={index}
                        accessStatus={user.status || "active"}
                        canEdit={canEdit} canDelete={canDelete} isChangingAccess={isChangingAccess}
                        onReset={onReset} onToggleAccess={onToggleAccess} onView={onView} onEdit={onEdit} onDelete={onDelete}/>)}
            </tbody>
        </table></div>
        <div className="datatable-footer">
            <div>Row Per Page <select aria-label="Rows per page" value={perPage} onChange={event => onPerPage(Number(event.target.value))}>{[10, 25, 50].map(size => <option key={size} value={size}>{size}</option>)}</select> Entries</div>
            <div className="circle-pagination">
                <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => onPage(page - 1)}>‹</button>
                <b>{page}</b>
                <button type="button" aria-label="Next page" disabled={page >= lastPage} onClick={() => onPage(page + 1)}>›</button>
            </div>
        </div>
    </section>;
}
