import { ChangeEvent, FormEvent, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "sonner";
import { IRootState } from "../../store";
import { updateUser } from "../../store/authSlice";
import { userApi } from "../../services/user";
import { IUser } from "../../types";
import { UserForm, emptyForm, formFromUser } from "./userForm";
import { apiError } from "../../utils/apiError";
import { uploadUserPhoto } from "../../utils/uploads";

/** State and save mutation for the add / edit user modal. */
export function useUserForm() {
    const client = useQueryClient();
    const dispatch = useDispatch();
    const signedIn = useSelector((state: IRootState) => state.auth.user);
    const [editing, setEditing] = useState<IUser | null>(null);
    const [modalOpen, setModalOpen] = useState(false);
    const [form, setForm] = useState<UserForm>(emptyForm);
    const [initialForm, setInitialForm] = useState<UserForm>(emptyForm);
    const formDirty = !editing || JSON.stringify(form) !== JSON.stringify(initialForm);

    const save = useMutation({
        mutationFn: async () => {
            const payload: any = { ...form, role_id: Number(form.role_id) };
            if (editing && !payload.password) { delete payload.password; delete payload.password_confirmation; }
            return editing ? userApi.update(editing.id, payload) : userApi.create(payload);
        },
        onSuccess: () => {
            toast.success(editing ? "User updated" : "User created");
            client.invalidateQueries({ queryKey: ["users"] });
            // The top bar shows the signed-in user, so it follows an edit of their own account.
            if (editing && signedIn && Number(editing.id) === Number(signedIn.id)) dispatch(updateUser({ ...signedIn, name: form.name, profile_image: form.profile_image || null }));
            closeModal();
        },
        onError: (error: any) => toast.error(apiError(error)),
    });

    const closeModal = () => { setModalOpen(false); setEditing(null); setForm(emptyForm); };
    const openCreate = () => { setEditing(null); setForm(emptyForm); setModalOpen(true); };
    const openEdit = (user: IUser) => { const next = formFromUser(user); setEditing(user); setForm(next); setInitialForm(next); setModalOpen(true); };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        if (form.password !== form.password_confirmation) return toast.error("Passwords do not match");
        save.mutate();
    };
    const update = (field: keyof UserForm, value: string) => setForm(current => ({ ...current, [field]: value }));
    const updateFields = (values: Partial<UserForm>) => setForm(current => ({ ...current, ...values }));
    const uploadImage = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        try {
            update("profile_image", await uploadUserPhoto(file));
        } catch (error: any) {
            toast.error(apiError(error));
        }
    };

    return { editing, modalOpen, form, formDirty, save, closeModal, openCreate, openEdit, submit, update, updateFields, uploadImage };
}

export type UserFormState = ReturnType<typeof useUserForm>;
