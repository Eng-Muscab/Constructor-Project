<?php

namespace Database\Seeders;

use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;

class ConstructionSeeder extends Seeder
{
    public function run(): void
    {
        $companyId = DB::table('companies')->where('code', 'DEFAULT')->value('id');
        if (! $companyId) {
            $companyId = DB::table('companies')->insertGetId([
                'name' => 'Default Construction Company',
                'code' => 'DEFAULT',
                'currency_code' => 'USD',
                'status' => 'active',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        User::query()->whereNull('company_id')->update(['company_id' => $companyId]);

        $permissions = [
            'view logs', 'view trash items',
            'view company profile', 'edit company profile',
            'view companies', 'create companies', 'edit companies', 'delete companies',
            'view departments', 'create departments', 'edit departments', 'delete departments',
            'view projects', 'create projects', 'edit projects', 'delete projects',
            'view work categories', 'create work categories', 'edit work categories', 'delete work categories',
            'edit work activities',
            'view material categories', 'create material categories', 'edit material categories', 'delete material categories',
            'view materials', 'create materials', 'edit materials', 'delete materials',
            'view positions', 'create positions', 'edit positions', 'delete positions',
            'view suppliers', 'create suppliers', 'edit suppliers', 'delete suppliers',
            'view customers', 'create customers', 'edit customers', 'delete customers',
            'view warehouses', 'create warehouses', 'edit warehouses', 'delete warehouses',
            'view employees', 'create employees', 'edit employees', 'delete employees',
            'view equipment', 'create equipment', 'edit equipment', 'delete equipment',
            'view subcontractors', 'create subcontractors', 'edit subcontractors', 'delete subcontractors',
            'view chart of accounts', 'create chart of accounts', 'edit chart of accounts', 'delete chart of accounts',
            'view cash accounts', 'create cash accounts', 'edit cash accounts', 'delete cash accounts',
            'view bank accounts', 'create bank accounts', 'edit bank accounts', 'delete bank accounts',
            'view payment methods', 'create payment methods', 'edit payment methods', 'delete payment methods',
            'view waafi settings', 'edit waafi settings', 'view transactions',
            'view expense categories', 'create expense categories', 'edit expense categories', 'delete expense categories',
            'view construction expenses', 'create construction expenses', 'edit construction expenses', 'delete construction expenses',
            'view revenues', 'create revenues', 'edit revenues', 'delete revenues',
            'view fiscal periods', 'create fiscal periods', 'edit fiscal periods', 'delete fiscal periods',
            'view payroll periods', 'create payroll periods', 'edit payroll periods', 'delete payroll periods',
            'create material requests', 'approve material requests',
            'create purchase orders', 'approve purchase orders', 'receive materials',
            'create project budgets', 'approve project budgets',
            'create supplier invoices', 'approve supplier invoices', 'pay supplier invoices',
            'approve construction expenses', 'pay construction expenses',
            'issue materials', 'transfer materials',
            'return materials', 'adjust inventory',
            'view attendance', 'create attendance',
            'create payroll', 'approve payroll', 'pay payroll',
            'post journal entries', 'manage project status',
        ];

        foreach ($permissions as $permission) {
            Permission::firstOrCreate(['name' => $permission, 'guard_name' => 'web']);
        }

        $admin = Role::firstOrCreate(['name' => 'admin', 'guard_name' => 'web']);
        $admin->givePermissionTo($permissions);

        foreach ([
            ['code' => 'GEN', 'name' => 'General Works'],
            ['code' => 'CIV', 'name' => 'Civil Works'],
            ['code' => 'MEP', 'name' => 'Mechanical and Electrical'],
        ] as $category) {
            DB::table('work_categories')->updateOrInsert(
                ['company_id' => $companyId, 'code' => $category['code']],
                $category + ['company_id' => $companyId, 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]
            );
        }

        if (! DB::table('payment_methods')->where('company_id', $companyId)->exists()) {
            DB::table('payment_methods')->insert(['company_id' => $companyId, 'code' => 'PMT-0001', 'name' => 'Waafi', 'method_type' => 'mobile', 'is_active' => true, 'created_at' => now(), 'updated_at' => now()]);
        }

        app(\Spatie\Permission\PermissionRegistrar::class)->forgetCachedPermissions();
    }
}
