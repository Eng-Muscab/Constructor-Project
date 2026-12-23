<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Money received also goes through a payment method, every company can pick Waafi, and Accounts lists all money in and out. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('revenues', function (Blueprint $table) {
            $table->foreignId('payment_method_id')->nullable()->after('revenue_date')->constrained()->nullOnDelete();
        });

        foreach (DB::table('companies')->pluck('id') as $companyId) {
            $methods = DB::table('payment_methods')->where('company_id', $companyId)->get(['code', 'name']);
            if ($methods->contains(fn ($method) => stripos($method->name, 'waafi') !== false)) {
                continue;
            }
            $last = $methods->map(fn ($method) => preg_match('/^PMT-(\d+)$/', $method->code, $found) ? (int) $found[1] : 0)->max() ?? 0;
            DB::table('payment_methods')->insert([
                'company_id' => $companyId, 'code' => sprintf('PMT-%04d', $last + 1), 'name' => 'Waafi', 'method_type' => 'mobile',
                'is_active' => true, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Permission::findOrCreate('view transactions', 'web');
        Role::where(['name' => 'admin', 'guard_name' => 'web'])->first()?->givePermissionTo('view transactions');
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Permission::where('name', 'view transactions')->get()->each->delete();
        Schema::table('revenues', fn (Blueprint $table) => $table->dropConstrainedForeignId('payment_method_id'));
    }
};
