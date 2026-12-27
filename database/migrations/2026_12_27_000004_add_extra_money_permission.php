<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\PermissionRegistrar;

/** Extra money for a project section is seen and approved with a permission of its own, given only to the admin role. */
return new class extends Migration
{
    private const NAME = 'manage extra money';

    public function up(): void
    {
        DB::table('permissions')->insertOrIgnore(['name' => self::NAME, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()]);
        $permissionId = DB::table('permissions')->where('name', self::NAME)->where('guard_name', 'web')->value('id');
        foreach (DB::table('roles')->where('name', 'admin')->where('guard_name', 'web')->pluck('id') as $roleId) {
            DB::table('role_has_permissions')->insertOrIgnore(['role_id' => $roleId, 'permission_id' => $permissionId]);
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        DB::table('permissions')->where('name', self::NAME)->where('guard_name', 'web')->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
