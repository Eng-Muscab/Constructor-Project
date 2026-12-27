import Modal from "../../components/Modal";
import UserPhoto from "../../components/UserPhoto";
import SearchSelect from "../../components/SearchSelect";
import { IRole } from "../../types";
import { UserFormState } from "./useUserForm";

/** Add or edit a construction-system user account. */
export default function UserFormModal({ state, roles }: { state: UserFormState; roles?: IRole[] }) {
    const { modalOpen, closeModal, editing, save, formDirty, form, update, updateFields, submit, uploadImage } = state;

    return <Modal open={modalOpen} onClose={closeModal} title={editing ? "Edit User" : "Add User"} footer={<>
        <button className="btn btn-cancel" onClick={closeModal}>Cancel</button>
        <button className="btn btn-primary" form="user-form" disabled={save.isPending || (!!editing && !formDirty)}>{save.isPending ? "Saving..." : editing ? "Save Changes" : "Add User"}</button>
    </>}>
        <form id="user-form" className="form-grid clean-form" onSubmit={submit}>
            <div className="field full">
                <span>Role <i>*</i></span>
                <SearchSelect value={form.role_id} onChange={role_id => updateFields({ role_id })} choices={(roles || []).map(role => ({ value: String(role.id), label: role.name }))} placeholder="Select role"/>
            </div>

            <label className="field full"><span>Full Name <i>*</i></span><input required placeholder="Enter full name" value={form.name} onChange={event => update("name", event.target.value)}/></label>
            <label className="field"><span>Username / Login</span><input required={!form.email} data-required="Enter a username or an email." type="text" autoComplete="off" placeholder="e.g. abshir.maxamuud" value={form.username} onChange={event => update("username", event.target.value.toLowerCase())}/><small className="field-hint">Use a username, email, or both.</small></label>
            <label className="field"><span>Email Address</span><input required={!form.username} data-required="Enter a username or an email." type="email" autoComplete="off" placeholder="name@example.com" value={form.email} onChange={event => update("email", event.target.value)}/><small className="field-hint">A system email is generated for username-only accounts.</small></label>
            <label className="field full"><span>Phone</span><input type="tel" value={form.phone} onChange={event => update("phone", event.target.value)}/></label>
            <label className="field">
                <span>Status</span>
                <select value={form.status} onChange={event => update("status", event.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select>
            </label>
            <label className="field user-image-field">
                <span>Profile Image</span>
                <span className="user-image-control">
                    <span className="user-image-preview">{form.profile_image ? <UserPhoto src={form.profile_image} name={form.name} alt="User preview"/> : "+"}</span>
                    <span className="user-image-button">Choose Image<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={uploadImage}/></span>
                    {form.profile_image && <button type="button" className="text-button" onClick={() => update("profile_image", "")}>Remove</button>}
                </span>
            </label>
            <label className="field">
                <span>Password {!editing && <i>*</i>}</span>
                <input required={!editing} minLength={8} type="password" autoComplete="new-password" placeholder={editing ? "Leave blank to keep it" : undefined} value={form.password} onChange={event => update("password", event.target.value)}/>
            </label>
            <label className="field">
                <span>Confirm Password {!editing && <i>*</i>}</span>
                <input required={!editing} type="password" autoComplete="new-password" value={form.password_confirmation} onChange={event => update("password_confirmation", event.target.value)}/>
            </label>
        </form>
    </Modal>;
}
