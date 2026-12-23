import Icon from "../../components/Icon";
import { WhoCell } from "../../components/whoColumn";
import { rowCheckProps } from "../../lib/selectAll";
import { IUser } from "../../types";
import { formatLastSeen, lastSeenDate } from "./lastSeen";

type Props = {
    user: IUser;
    index: number;
    accessStatus: string;
    canEdit: boolean;
    canDelete: boolean;
    isChangingAccess: boolean;
    onReset: (user: IUser) => void;
    onToggleAccess: (user: IUser) => void;
    onView: (user: IUser) => void;
    onEdit: (user: IUser) => void;
    onDelete: (user: IUser) => void;
};

export default function UserRow({ user, index, accessStatus, canEdit, canDelete, isChangingAccess, onReset, onToggleAccess, onView, onEdit, onDelete }: Props) {
    const active = accessStatus === "active";
    const statusLabel = accessStatus === "suspended" ? "Suspended" : active ? "Active" : "Inactive";
    const statusClass = active ? "" : accessStatus === "suspended" ? "suspended" : "inactive";
    const isOnline = Number(user.online_token_count || 0) > 0;
    return <tr>
        <td><input type="checkbox" {...rowCheckProps}/></td>
        <td>
            <div className="user-cell">
                <img className="table-avatar" src={user.profile_image || `/assets/img/warehouse/avatar-${String((index % 10) + 1).padStart(2, "0")}.png`} alt="" onError={event => { event.currentTarget.onerror = null; event.currentTarget.src = `/assets/img/warehouse/avatar-${String((index % 10) + 1).padStart(2, "0")}.png`; }}/>
                <b>{user.name}</b>
            </div>
        </td>
        <td>{user.phone || "—"}</td>
        <td>{user.email || "—"}</td>
        <td>{user.roles?.[0]?.name || "No Role"}</td>
        <td><span className={`user-mode-pill ${isOnline ? "online" : "offline"}`} title={isOnline ? "Active within the last 5 minutes" : "No activity in the last 5 minutes"}><i/> {isOnline ? "Online" : "Offline"}</span></td>
        <td title={lastSeenDate(user.last_seen)}>{formatLastSeen(user.last_seen)}</td>
        <td><span className={`status-pill ${statusClass}`}><i/> {statusLabel}</span></td>
        <td><WhoCell who={user.who} who_action={user.who_action}/></td>
        <td>
            <div className="row-actions">
                <button type="button" onClick={() => onView(user)} title="View" aria-label={`View ${user.name}`}><Icon name="eye" size={15}/></button>
                {canEdit && <>
                    <button type="button" onClick={() => onReset(user)} title="Reset password" aria-label={`Reset password for ${user.name}`}><Icon name="key" size={15}/></button>
                    <button type="button" onClick={() => onToggleAccess(user)} title={active ? "Deactivate" : "Activate"} aria-label={`${active ? "Deactivate" : "Activate"} ${user.name}`} disabled={isChangingAccess}><Icon name={active ? "lock" : "unlock"} size={15}/></button>
                </>}
                {canEdit && <button type="button" onClick={() => onEdit(user)} title="Edit" aria-label={`Edit ${user.name}`}><Icon name="edit" size={15}/></button>}
                {canDelete && <button type="button" className="danger" onClick={() => onDelete(user)} title="Delete" aria-label={`Delete ${user.name}`}><Icon name="delete" size={15}/></button>}
            </div>
        </td>
    </tr>;
}
