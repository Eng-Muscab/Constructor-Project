import { useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { IRootState } from "../../store";
import { useLogout } from "../../hooks/useAuth";
import { useT } from "../../lib/i18n";
import Icon from "../Icon";

export default function ProfileMenu() {
    const [profileOpen, setProfileOpen] = useState(false);
    const user = useSelector((state: IRootState) => state.auth.user);
    const navigate = useNavigate();
    const logout = useLogout();
    const { tr } = useT();
    const handleLogout = async () => {
        await logout.mutateAsync();
        navigate("/auth/login");
    };

    return <div className="profile-wrap">
        <button className="profile-button header-profile avatar-only" title={user?.name || "User"} aria-label="Open user menu" onClick={() => setProfileOpen(!profileOpen)}>
            <img src={user?.profile_image || "/assets/img/warehouse/avatar-01.png"} alt={user?.name || "User"}/>
        </button>
        {profileOpen && <div className="profile-menu dreampos-profile">
            <div className="profile-summary">
                <img src={user?.profile_image || "/assets/img/warehouse/avatar-01.png"} alt=""/>
                <div><b>{user?.name || "Admin User"}</b><small>{user?.roles?.[0]?.name || "Administrator"}</small></div>
            </div>
            <button onClick={() => { setProfileOpen(false); navigate("/profile"); }}><Icon name="user" size={15}/> {tr("My Profile")}</button>
            <button onClick={() => { setProfileOpen(false); navigate("/settings"); }}><Icon name="settings" size={15}/> {tr("Settings")}</button>
            <hr/>
            <button className="logout-button" onClick={handleLogout} disabled={logout.isPending}>↪ &nbsp; {logout.isPending ? tr("Signing out...") : tr("Logout")}</button>
        </div>}
    </div>;
}
