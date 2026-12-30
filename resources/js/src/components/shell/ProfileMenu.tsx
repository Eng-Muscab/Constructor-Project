import { useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { IRootState } from "../../store";
import { useLogout } from "../../hooks/useAuth";
import { useT } from "../../lib/i18n";
import { usePermission } from "../../hooks/usePermission";
import { SETTINGS_PERMISSIONS } from "../../lib/settingsNavigation";
import Icon from "../Icon";
import UserPhoto from "../UserPhoto";

export default function ProfileMenu() {
    const [profileOpen, setProfileOpen] = useState(false);
    const user = useSelector((state: IRootState) => state.auth.user);
    const { hasAnyPermission } = usePermission();
    const navigate = useNavigate();
    const logout = useLogout();
    const { tr } = useT();
    const handleLogout = async () => {
        await logout.mutateAsync();
        navigate("/auth/login");
    };

    return <div className="profile-wrap">
        <button className="profile-button header-profile avatar-only" title={user?.name || "User"} aria-label="Open user menu" onClick={() => setProfileOpen(!profileOpen)}>
            <UserPhoto src={user?.profile_image} name={user?.name || "User"}/>
        </button>
        {profileOpen && <div className="profile-menu dreampos-profile">
            <div className="profile-summary">
                <UserPhoto src={user?.profile_image} name={user?.name || "User"} alt=""/>
                <div><b>{user?.name || "Admin User"}</b><small>{user?.roles?.[0]?.name || "Administrator"}</small></div>
            </div>
            <button onClick={() => { setProfileOpen(false); navigate("/profile"); }}><Icon name="user" size={15}/> {tr("My Profile")}</button>
            {hasAnyPermission(SETTINGS_PERMISSIONS) && <button onClick={() => { setProfileOpen(false); navigate("/settings"); }}><Icon name="settings" size={15}/> {tr("Settings")}</button>}
            <hr/>
            <button className="logout-button" onClick={handleLogout} disabled={logout.isPending}>↪ &nbsp; {logout.isPending ? tr("Signing out...") : tr("Logout")}</button>
        </div>}
    </div>;
}
