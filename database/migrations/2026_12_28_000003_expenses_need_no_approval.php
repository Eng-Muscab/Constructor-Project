<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\PermissionRegistrar;

/** An expense counts as soon as it is registered: it is unpaid, partially paid or paid. Nobody approves it any more. */
return new class extends Migration
{
    public function up(): void
    {
        DB::table('construction_expenses')->whereIn('status', ['pending', 'approved'])->update(['status' => 'unpaid']);
        DB::statement("ALTER TABLE construction_expenses ALTER COLUMN status SET DEFAULT 'unpaid'");

        $ids = DB::table('permissions')->where('name', 'approve construction expenses')->pluck('id');
        foreach (['role_has_permissions', 'model_has_permissions'] as $table) {
            DB::table($table)->whereIn('permission_id', $ids)->delete();
        }
        DB::table('permissions')->whereIn('id', $ids)->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    /** Which expenses were still waiting is not kept, so they all go back as approved. */
    public function down(): void
    {
        DB::table('construction_expenses')->where('status', 'unpaid')->update(['status' => 'approved']);
        DB::statement("ALTER TABLE construction_expenses ALTER COLUMN status SET DEFAULT 'pending'");
    }
};
