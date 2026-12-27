<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\PermissionRegistrar;

/**
 * The materials list has its own page again, because project invoices choose from it. Only the admin role may change it at first.
 * Codes are MAT0001, MAT0002, ...; older ones are renumbered in the order the materials were added.
 */
return new class extends Migration
{
    private const NAMES = ['create materials', 'edit materials', 'delete materials'];

    public function up(): void
    {
        foreach (self::NAMES as $name) {
            DB::table('permissions')->insertOrIgnore(['name' => $name, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()]);
        }
        $permissions = DB::table('permissions')->whereIn('name', self::NAMES)->where('guard_name', 'web')->pluck('id');
        foreach (DB::table('roles')->where('name', 'admin')->where('guard_name', 'web')->pluck('id') as $roleId) {
            foreach ($permissions as $permissionId) {
                DB::table('role_has_permissions')->insertOrIgnore(['role_id' => $roleId, 'permission_id' => $permissionId]);
            }
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        DB::transaction(function () {
            $number = fn ($code) => preg_match('/^MAT(\d{1,9})$/', (string) $code, $match) ? (int) $match[1] : 0;
            foreach (DB::table('materials')->distinct()->pluck('company_id') as $companyId) {
                $codes = DB::table('materials')->where('company_id', $companyId)->orderBy('id')->pluck('code', 'id');
                $used = $codes->map($number)->max();
                foreach ($codes->filter(fn ($code) => $number($code) === 0)->keys() as $id) {
                    DB::table('materials')->where('id', $id)->update(['code' => sprintf('MAT%04d', ++$used)]);
                }
            }
        });
    }

    /** The old codes are not kept. */
    public function down(): void
    {
        DB::table('permissions')->whereIn('name', self::NAMES)->where('guard_name', 'web')->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
