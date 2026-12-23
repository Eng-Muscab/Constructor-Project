import { ITimestamped } from "./common";
import { IPermission, IRole } from "./role";

// User interface
export interface IUser extends ITimestamped {
    id: number;
    name: string;
    username?: string | null;
    who?: string;
    who_action?: string | null;
    email: string;
    user_type?: string;
    email_verified_at: string | null;
    phone?: string | null;
    address?: string | null;
    profile_image?: string | null;
    fcm_token?: string | null;
    provider?: string | null;
    status?: string;
    online_token_count?: number;
    last_seen?: string | null;
    preferences?: { theme?: "light" | "dark" | "system"; language?: "en" | "ar" | "so"; sidebarOrder?: { sections?: string[]; menus?: Record<string, string[]>; tabs?: Record<string, string[]> } };
    roles?: IRole[] | null;
    permissions?: IPermission[];
}
