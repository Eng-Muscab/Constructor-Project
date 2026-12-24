import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDebounced } from "../../hooks/useDebounced";
import { toast } from "sonner";
import DeleteDialog from "../../components/DeleteDialog";
import PageHead from "../../components/PageHead";
import SystemTabs from "../../components/SystemTabs";
import type { FilterValues } from "../../components/TableFilters";
import axiosInstance from "../../utils/axios";
import { userApi } from "../../services/user";
import { roleApi } from "../../services/role";
import { IUser } from "../../types";
import { lastSeenDate } from "./lastSeen";
import { usePermission } from "../../hooks/usePermission";
import { ExportFormat, exportSheet } from "../../lib/spreadsheet";
import { pretty } from "../roles/roleUtils";
import { useUserForm } from "./useUserForm";
import { useResetPassword } from "./useResetPassword";
import UserDetails from "./UserDetails";
import UsersTable from "./UsersTable";
import UserFormModal from "./UserFormModal";
import ResetPasswordModal from "./ResetPasswordModal";
import Icon from "../../components/Icon";

export default function Users() {
    const client = useQueryClient();
    const { hasPermission } = usePermission();
    const [page, setPage] = useState(1);
    const [perPage, setPerPage] = useState(10);
    const [search, setSearch] = useState("");
    const [typed, setQuery] = useState("");
    const query = useDebounced(typed);
    const [filters, setFilters] = useState<FilterValues>({});
    const [viewing, setViewing] = useState<IUser | null>(null);
    const [deleting, setDeleting] = useState<IUser | null>(null);
    const userForm = useUserForm();
    const reset = useResetPassword();

    const users = useQuery({
        queryKey: ["users", page, perPage, query, filters],
        queryFn: () => userApi.getAll({
            page,
            per_page: perPage,
            filter: filters.status ? { status: filters.status } : undefined,
            role_id: filters.role_id || undefined,
            date_from: filters.date_from || undefined,
            date_to: filters.date_to || undefined,
            search: query.trim() || undefined,
            sort_by: "created_at",
            sort_direction: "desc",
        }),
        refetchInterval: 60_000,
        placeholderData: keepPreviousData,
    });
    const roles = useQuery({ queryKey: ["roles-options"], queryFn: () => roleApi.getAll({ per_page: 100, sort_by: "name", sort_direction: "asc" }) });
    const records = users.data?.data || [];

    const remove = useMutation({
        mutationFn: ({ id, reason }: { id: number; name: string; reason: string }) => axiosInstance.delete(`/users/${id}`, { data: { reason } }),
        onSuccess: () => { toast.success("User deleted"); client.invalidateQueries({ queryKey: ["users"] }); setDeleting(null); },
        onError: (error: any) => toast.error(error?.message || "Could not delete user"),
    });

    const changeAccess = useMutation({
        mutationFn: (user: IUser) => userApi.update(user.id, { status: (user.status || "active") === "active" ? "inactive" : "active" }),
        onSuccess: (_response, user) => {
            const wasActive = (user.status || "active") === "active";
            toast.success(wasActive ? `${user.name} was deactivated` : `${user.name} was activated`);
            client.invalidateQueries({ queryKey: ["users"] });
            setViewing(current => current?.id === user.id
                ? { ...current, status: wasActive ? "inactive" : "active" }
                : current);
        },
        onError: (error: any) => toast.error(error?.message || "Could not change account access"),
    });

    const handleExport = (format: ExportFormat) => {
        void exportSheet(format, "Users", {
            headers: ["User Name", "Phone", "Email", "Role", "Mode", "Last Seen", "Status", "Who"],
            rows: records.map(user => [
                user.name,
                user.phone || "",
                user.email,
                user.roles?.[0]?.name || "No Role",
                Number(user.online_token_count || 0) > 0 ? "Online" : "Offline",
                lastSeenDate(user.last_seen),
                user.status || "active",
                user.who || "System",
            ]),
        }, `${records.length} users`);
    };

    if (viewing) return <div className="users-page">
        <SystemTabs group="administration"/>
        <UserDetails
            user={viewing}
            onBack={() => { setViewing(null); reset.setResettingUser(null); }}
            canEdit={hasPermission("edit users")}
            onReset={() => reset.resetPassword(viewing)}
            onToggleAccess={() => changeAccess.mutate(viewing)}
            isUpdatingAccess={changeAccess.isPending}
        />
        <ResetPasswordModal state={reset}/>
    </div>;

    return <div className="users-page">
        <SystemTabs group="administration"/>
        <PageHead title="Users" description="Manage your users" includePrint={false}
            onExport={handleExport} onRefresh={() => { void users.refetch(); }}>
            {hasPermission("create users") && <button type="button" className="btn btn-primary" onClick={userForm.openCreate}><Icon name="plus" size={16}/> Add User</button>}
        </PageHead>
        <UsersTable records={records} isLoading={users.isLoading} isError={users.isError}
            page={page} lastPage={users.data?.last_page || 1} total={users.data?.total ?? records.length}
            perPage={perPage} onPerPage={value => { setPerPage(value); setPage(1); }}
            roles={(roles.data?.data || []).map(role => ({ value: String(role.id), label: pretty(role.name) }))}
            filters={filters} onFilters={values => { setFilters(values); setPage(1); }}
            canEdit={hasPermission("edit users")} canDelete={hasPermission("delete users")}
            search={search} onSearchChange={value => { setSearch(value); setPage(1); setQuery(value); }}
            onSearch={value => { setPage(1); setQuery(value); }} onPage={setPage}
            onReset={reset.resetPassword} onToggleAccess={changeAccess.mutate} isChangingAccess={changeAccess.isPending}
            onView={setViewing} onEdit={userForm.openEdit} onDelete={setDeleting}/>
        <UserFormModal state={userForm} roles={roles.data?.data}/>
        <ResetPasswordModal state={reset}/>
        <DeleteDialog open={!!deleting} onClose={() => setDeleting(null)} title="Delete User"
            message={`Are you sure you want to delete ${deleting?.name || "this user"}?`}
            pending={remove.isPending}
            onDelete={reason => deleting && remove.mutate({ id: deleting.id, name: deleting.name, reason })}/>
    </div>;
}
