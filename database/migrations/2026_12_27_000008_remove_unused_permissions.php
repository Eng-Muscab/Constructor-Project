<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\PermissionRegistrar;

/** Nothing in the system checks these, so ticking them in Roles did nothing. */
return new class extends Migration
{
    private const NAMES = [
        'approve attendance', 'view companies', 'create companies', 'edit companies', 'delete companies',
        'view pricing', 'edit pricing', 'manage pricing', 'take online exams', 'view own results', 'view teacher portal',
    ];

    public function up(): void
    {
        DB::table('permissions')->whereIn('name', self::NAMES)->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        foreach (self::NAMES as $name) {
            DB::table('permissions')->insertOrIgnore(['name' => $name, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()]);
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
