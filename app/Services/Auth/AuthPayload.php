<?php

namespace App\Services\Auth;

use App\Models\User;

/**
 * Builds the "user" arrays returned by the auth endpoints.
 *
 * Key order matters (clients and snapshot tests compare JSON), so every
 * shape below keeps exactly the order the original AuthController used.
 */
class AuthPayload
{
    /** id, name, email, status — register / verify responses. */
    public function basic(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'username' => $user->username,
            'email' => $user->email,
            'status' => $user->status,
        ];
    }

    /** Payload returned by the shared POST /auth/login endpoint (expects roles loaded). */
    public function forLogin(User $user): array
    {
        return $this->session($user) + $this->rolesAndPermissions($user);
    }

    /** Payload returned by POST /auth/admin/login (expects roles loaded). */
    public function forAdmin(User $user): array
    {
        return $this->forLogin($user);
    }

    /** Payload returned by GET /auth/me (expects roles loaded). */
    public function forMe(User $user): array
    {
        return $this->session($user)
            + ['email_verified_at' => $user->email_verified_at]
            + $this->rolesAndPermissions($user);
    }

    /** Small identity card shown on the lock screen. */
    public function lockSummary(User $user): array
    {
        return [
            'id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'profile_image' => $user->profile_image,
        ];
    }

    /** Common signed-in user fields (login, admin login, me). */
    private function session(User $user): array
    {
        return $this->basic($user) + [
            'user_type' => $user->user_type,
            'phone' => $user->phone,
            'address' => $user->address,
            'profile_image' => $user->profile_image,
            'preferences' => $user->preferences ?? (object) [],
        ];
    }

    private function rolesAndPermissions(User $user): array
    {
        return [
            'roles' => $user->roles->makeHidden('permissions'),
            'permissions' => $user->getAllPermissions(),
        ];
    }
}
