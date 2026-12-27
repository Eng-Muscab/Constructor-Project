<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\PermissionRegistrar;

/** Keeps the saved permissions the same as config/permissions.php. */
class Permissions
{
    /** @return string[] every permission of the list, or of `without_screen` */
    public static function names(string $list = 'modules'): array
    {
        return collect(config("permissions.{$list}"))->flatMap(fn (array $verbs, string $module) => array_map(fn ($verb) => "{$verb} {$module}", $verbs))->values()->all();
    }

    /**
     * Saves the permissions that are new in the list and gives them to the admin role. What an administrator chose for
     * the existing ones is never touched, and nothing is deleted here: that takes a migration.
     */
    public static function sync(): void
    {
        if (! Schema::hasTable('permissions') || ! Schema::hasTable('role_has_permissions')) {
            return;
        }
        $new = array_values(array_diff(self::names(), DB::table('permissions')->where('guard_name', 'web')->pluck('name')->all()));
        if ($new === []) {
            return;
        }
        DB::transaction(function () use ($new) {
            DB::table('permissions')->insertOrIgnore(array_map(fn ($name) => ['name' => $name, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()], $new));
            $ids = DB::table('permissions')->whereIn('name', $new)->where('guard_name', 'web')->pluck('id');
            foreach (DB::table('roles')->where('name', 'admin')->where('guard_name', 'web')->pluck('id') as $roleId) {
                DB::table('role_has_permissions')->insertOrIgnore($ids->map(fn ($id) => ['role_id' => $roleId, 'permission_id' => $id])->all());
            }
        });
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
}
