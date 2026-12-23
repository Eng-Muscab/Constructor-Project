<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Money received from customers for their projects. */
return new class extends Migration
{
    private const PERMISSIONS = ['view revenues', 'create revenues', 'edit revenues', 'delete revenues'];

    public function up(): void
    {
        Schema::create('revenues', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('project_id')->constrained()->restrictOnDelete();
            $table->string('revenue_no', 50);
            $table->decimal('amount', 18, 2);
            $table->string('currency_code', 3)->default('USD');
            $table->date('revenue_date');
            $table->text('notes')->nullable();
            $table->timestamps();
            $table->softDeletes();
            $table->unique(['company_id', 'revenue_no']);
            $table->index(['company_id', 'revenue_date']);
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        foreach (self::PERMISSIONS as $name) {
            Permission::findOrCreate($name, 'web');
        }
        Role::where(['name' => 'admin', 'guard_name' => 'web'])->first()?->givePermissionTo(self::PERMISSIONS);
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Permission::whereIn('name', self::PERMISSIONS)->get()->each->delete();
        Schema::dropIfExists('revenues');
    }
};
