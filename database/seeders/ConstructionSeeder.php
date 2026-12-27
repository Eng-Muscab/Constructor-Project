<?php

namespace Database\Seeders;

use App\Models\User;
use App\Support\Permissions;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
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

        Permissions::sync();
        $admin = Role::firstOrCreate(['name' => 'admin', 'guard_name' => 'web']);
        $admin->givePermissionTo(Permissions::names());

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
