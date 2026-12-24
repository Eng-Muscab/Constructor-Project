import { ChangeEvent, FormEvent, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Icon from "../components/Icon";
import UserPhoto from "../components/UserPhoto";
import { apiError } from "../utils/apiError";
import { authService } from "../services/auth";
import type { IRootState } from "../store";
import { updateUser } from "../store/authSlice";
import "./profile.css";

export default function Profile() {
    const user = useSelector((state: IRootState) => state.auth.user);
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const fileInput = useRef<HTMLInputElement>(null);
    const nameParts = (user?.name || "").trim().split(/\s+/).filter(Boolean);
    const [firstName, setFirstName] = useState(nameParts[0] || "");
    const [lastName, setLastName] = useState(nameParts.slice(1).join(" "));
    const [phone, setPhone] = useState(user?.phone || "");
    const [newPassword, setNewPassword] = useState("");
    const [currentPassword, setCurrentPassword] = useState("");
    const [passwordConfirmation, setPasswordConfirmation] = useState("");
    const [showPassword, setShowPassword] = useState(false);
    const [busy, setBusy] = useState(false);

    if (!user) return null;

    const save = async (event: FormEvent) => {
        event.preventDefault();
        const first = firstName.trim();
        const last = lastName.trim();
        if (!first) {
            toast.error("First name is required");
            return;
        }
        if (newPassword) {
            if (!currentPassword) return void toast.error("Enter your current password to change it");
            if (newPassword.length < 8) return void toast.error("New password must be at least 8 characters");
            if (newPassword !== passwordConfirmation) return void toast.error("New password confirmation does not match");
        }

        setBusy(true);
        let profileSaved = false;
        try {
            const response = await authService.updateProfile({
                name: [first, last].filter(Boolean).join(" "),
                phone: phone.trim(),
            });
            dispatch(updateUser({ ...user, ...response.data.user, email: user.email, username: user.username }));
            profileSaved = true;

            if (newPassword) {
                await authService.changePassword({
                    current_password: currentPassword,
                    new_password: newPassword,
                    new_password_confirmation: passwordConfirmation,
                });
            }

            setCurrentPassword("");
            setNewPassword("");
            setPasswordConfirmation("");
            toast.success("Profile updated");
        } catch (error) {
            toast.error(profileSaved
                ? `Profile saved, but password change failed: ${apiError(error)}`
                : apiError(error));
        } finally {
            setBusy(false);
        }
    };

    const uploadPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        if (!["image/jpeg", "image/png"].includes(file.type)) return void toast.error("Choose a JPG or PNG image");
        if (file.size > 2 * 1024 * 1024) return void toast.error("Image must be 2 MB or smaller");
        setBusy(true);
        try {
            const response = await authService.updateProfilePicture(file);
            dispatch(updateUser({ ...user, profile_image: response.data.profile_image }));
            toast.success("Profile picture updated");
        } catch (error) {
            toast.error(apiError(error));
        } finally {
            setBusy(false);
        }
    };

    const removePhoto = async () => {
        setBusy(true);
        try {
            const response = await authService.removeProfilePicture();
            dispatch(updateUser({ ...user, profile_image: response.data.profile_image }));
            toast.success("Profile picture removed");
        } catch (error) {
            toast.error(apiError(error));
        } finally {
            setBusy(false);
        }
    };

    return <div className="profile-page clean-form">
        <header className="profile-page-heading">
            <h1>Profile</h1>
            <p>User Profile</p>
        </header>
        <form className="profile-card" onSubmit={save}>
            <div className="profile-card-title">Profile</div>
            <div className="profile-card-body">
                <div className="profile-section-heading">
                    <Icon name="user" size={15}/>
                    <h2>Basic Information</h2>
                </div>
                <div className="profile-image-row">
                    <div className="profile-image-frame">
                        <UserPhoto src={user.profile_image} name={user.name}/>
                        {user.profile_image && <button type="button" className="profile-image-remove" aria-label="Remove profile image" title="Remove image" disabled={busy} onClick={removePhoto}>
                            <Icon name="close" size={12}/>
                        </button>}
                    </div>
                    <div className="profile-image-upload">
                        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => fileInput.current?.click()}>Change Image</button>
                        <input ref={fileInput} hidden type="file" accept="image/jpeg,image/png" onChange={uploadPhoto}/>
                        <p>Upload an image below 2 MB, Accepted File format JPG, PNG</p>
                    </div>
                </div>
                <div className="profile-fields">
                    <label className="field">
                        <span>First Name <i>*</i></span>
                        <input required autoComplete="given-name" value={firstName} onChange={event => setFirstName(event.target.value)}/>
                    </label>
                    <label className="field">
                        <span>Last Name</span>
                        <input autoComplete="family-name" value={lastName} onChange={event => setLastName(event.target.value)}/>
                    </label>
                    <label className="field">
                        <span>Email <i>*</i></span>
                        <input type="email" autoComplete="email" readOnly value={user.email} title="Contact an administrator to change your email"/>
                    </label>
                    <label className="field">
                        <span>Phone Number</span>
                        <input type="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)}/>
                    </label>
                    <label className="field">
                        <span>User Name</span>
                        <input autoComplete="username" readOnly value={user.username || "Not set"} title="Contact an administrator to change your username"/>
                    </label>
                    <label className="field">
                        <span>Password</span>
                        <div className="profile-password-field">
                            <input type={showPassword ? "text" : "password"} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} placeholder="Leave blank to keep current password"/>
                            <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>
                                <Icon name="eye" size={16}/>
                            </button>
                        </div>
                    </label>
                    {newPassword && <>
                        <label className="field">
                            <span>Current Password <i>*</i></span>
                            <input type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}/>
                        </label>
                        <label className="field">
                            <span>Confirm New Password <i>*</i></span>
                            <input type="password" autoComplete="new-password" required value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)}/>
                        </label>
                    </>}
                </div>
                <div className="profile-editor-actions">
                    <button type="button" className="btn btn-cancel" disabled={busy} onClick={() => navigate(-1)}>Cancel</button>
                    <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save Changes"}</button>
                </div>
            </div>
        </form>
    </div>;
}
