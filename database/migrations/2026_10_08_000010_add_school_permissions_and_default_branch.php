<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Retains branch access and provisions a default branch for existing accounts. */
return new class extends Migration
{
    private function permissions(): array
    {
        return ['manage branches', 'view all branches'];
    }

    public function up(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        foreach ($this->permissions() as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }
        if ($admin = Role::where('name', 'admin')->first()) {
            $admin->givePermissionTo($this->permissions());
        }

        if (! DB::table('branches')->exists()) {
            $organization = DB::table('organizations')->whereNull('deleted_at')->orderBy('id')->first();
            $branchId = DB::table('branches')->insertGetId([
                'organization_id' => $organization?->id,
                'name' => 'Main Branch',
                'code' => 'MAIN',
                'phone' => $organization?->phone,
                'email' => $organization?->email,
                'status' => 'active',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('users')->whereNull('branch_id')->update(['branch_id' => $branchId]);
            $rows = DB::table('users')->pluck('id')->map(fn ($id) => [
                'user_id' => $id, 'branch_id' => $branchId, 'is_primary' => true, 'joined_at' => now()->toDateString(),
                'created_at' => now(), 'updated_at' => now(),
            ])->all();
            DB::table('user_branch')->insertOrIgnore($rows);
        }
    }

    public function down(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        Permission::whereIn('name', $this->permissions())->delete();
    }
};
