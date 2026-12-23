<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Every day an employee is present earns that day's share of the salary; the week is then paid from the balance. */
return new class extends Migration
{
    private const PERMISSIONS = ['view attendance', 'create attendance'];
    private const SITE_ROLES = ['admin', 'Site Manager', 'Site Supervisor', 'Project Engineer', 'Civil Engineer'];

    public function up(): void
    {
        Schema::table('employees', function (Blueprint $table) {
            $table->string('salary_type', 10)->nullable()->after('hire_date');
            $table->decimal('salary_amount', 14, 2)->nullable()->after('salary_type');
        });
        // Kept per day, so a later raise does not change days already worked. Empty until the employee has a salary.
        Schema::table('attendance_details', function (Blueprint $table) {
            $table->decimal('amount', 14, 4)->nullable()->after('status');
        });
        Schema::create('weekly_salary_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('employee_id')->constrained()->restrictOnDelete();
            $table->foreignId('payment_id')->constrained()->restrictOnDelete();
            $table->date('week_start');
            $table->decimal('amount', 14, 2);
            $table->foreignId('paid_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['company_id', 'week_start', 'employee_id']);
        });

        app(PermissionRegistrar::class)->forgetCachedPermissions();
        foreach (self::PERMISSIONS as $name) {
            Permission::findOrCreate($name, 'web');
        }
        Role::where('guard_name', 'web')->whereIn('name', self::SITE_ROLES)->get()->each->givePermissionTo(self::PERMISSIONS);
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        Schema::dropIfExists('weekly_salary_payments');
        Schema::table('attendance_details', fn (Blueprint $table) => $table->dropColumn('amount'));
        Schema::table('employees', fn (Blueprint $table) => $table->dropColumn(['salary_type', 'salary_amount']));
    }
};
