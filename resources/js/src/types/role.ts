import { ITimestamped } from './common';

// Permission interface for role permissions
export interface IPermission extends ITimestamped {
    id: number;
    name: string;
    guard_name: string;
    /** In the list of the Roles page: the menu heading, and the name of the page. */
    menu?: string;
    module?: string;
    pivot?: {
        role_id: number;
        permission_id: number;
    };
}

// Role interface
export interface IRole extends ITimestamped {
    id: number;
    name: string;
    guard_name: string;
    permissions?: IPermission[];
}

// Role creation/update payload
export interface IRolePayload {
    name: string;
    guard_name: string;
}
