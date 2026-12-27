<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\PermissionRegistrar;

/** No screen uses these, so ticking them in Roles changed nothing people could see. The list is now config/permissions.php. */
return new class extends Migration
{
    private const NAMES = [
        'view chart of accounts', 'create chart of accounts', 'edit chart of accounts', 'delete chart of accounts',
        'view cash accounts', 'create cash accounts', 'edit cash accounts', 'delete cash accounts',
        'view bank accounts', 'create bank accounts', 'edit bank accounts', 'delete bank accounts',
        'view fiscal periods', 'create fiscal periods', 'edit fiscal periods', 'delete fiscal periods',
        'create payroll periods', 'edit payroll periods', 'delete payroll periods',
        'post journal entries', 'view company profile', 'edit company profile', 'view organizations', 'edit work activities',
        'create project budgets', 'approve project budgets', 'create material requests', 'approve material requests',
        'create purchase orders', 'approve purchase orders', 'create supplier invoices', 'approve supplier invoices', 'pay supplier invoices',
        'receive materials', 'issue materials', 'transfer materials', 'return materials', 'adjust inventory',
    ];

    public function up(): void
    {
        DB::table('permissions')->whereIn('name', self::NAMES)->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    /** Which roles had them is not kept. */
    public function down(): void
    {
        foreach (self::NAMES as $name) {
            DB::table('permissions')->insertOrIgnore(['name' => $name, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()]);
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }
};
