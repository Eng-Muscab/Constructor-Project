<?php

use Illuminate\Database\Migrations\Migration;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/**
 * Suppliers, materials, material categories, warehouses and subcontractors are no longer part of the app.
 * Their tables and rows stay. "view materials" is kept, because project breakdowns still pick from the materials list.
 */
return new class extends Migration
{
    private array $permissions = [
        'view suppliers', 'create suppliers', 'edit suppliers', 'delete suppliers',
        'create materials', 'edit materials', 'delete materials',
        'view material categories', 'create material categories', 'edit material categories', 'delete material categories',
        'view warehouses', 'create warehouses', 'edit warehouses', 'delete warehouses',
        'view subcontractors', 'create subcontractors', 'edit subcontractors', 'delete subcontractors',
    ];

    public function up(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        // Deleting a permission also takes it away from every role and user that had it.
        Permission::whereIn('name', $this->permissions)->get()->each->delete();
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
    }

    /** Brings the permissions back for the admin role only; other roles must be given them again. */
    public function down(): void
    {
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
        foreach ($this->permissions as $name) {
            Permission::firstOrCreate(['name' => $name, 'guard_name' => 'web']);
        }
        Role::where('name', 'admin')->first()?->givePermissionTo($this->permissions);
        app()[PermissionRegistrar::class]->forgetCachedPermissions();
    }
};
