<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    private const PERMISSIONS = [
        'view customers',
        'create customers',
        'edit customers',
        'delete customers',
    ];

    public function up(): void
    {
        $permissionConfig = config('permission.table_names');
        $permissionTable = $permissionConfig['permissions'] ?? 'permissions';
        $roleTable = $permissionConfig['roles'] ?? 'roles';
        $pivotTable = $permissionConfig['role_has_permissions'] ?? 'role_has_permissions';

        if (! Schema::hasTable($permissionTable)) {
            return;
        }

        foreach (self::PERMISSIONS as $name) {
            $permission = DB::table($permissionTable)
                ->where('name', $name)
                ->where('guard_name', 'web')
                ->first();

            if (! $permission) {
                $values = ['name' => $name, 'guard_name' => 'web'];
                if (Schema::hasColumn($permissionTable, 'created_at')) {
                    $values['created_at'] = now();
                }
                if (Schema::hasColumn($permissionTable, 'updated_at')) {
                    $values['updated_at'] = now();
                }
                DB::table($permissionTable)->insert($values);
                $permission = DB::table($permissionTable)
                    ->where('name', $name)
                    ->where('guard_name', 'web')
                    ->first();
            }

            if (! Schema::hasTable($roleTable) || ! Schema::hasTable($pivotTable)) {
                continue;
            }

            $adminRoleId = DB::table($roleTable)
                ->where('name', 'admin')
                ->where('guard_name', 'web')
                ->value('id');
            if (! $adminRoleId) {
                continue;
            }

            $exists = DB::table($pivotTable)
                ->where('role_id', $adminRoleId)
                ->where('permission_id', $permission->id)
                ->exists();
            if (! $exists) {
                DB::table($pivotTable)->insert([
                    'role_id' => $adminRoleId,
                    'permission_id' => $permission->id,
                ]);
            }
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
