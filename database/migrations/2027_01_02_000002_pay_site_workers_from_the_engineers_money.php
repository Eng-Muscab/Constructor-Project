<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\PermissionRegistrar;

/**
 * The workers of a contract engineer get a department and a daily pay. Each present day keeps the pay of that day, and what the
 * office pays them is a payment for the engineer's own work, so a project never counts it twice.
 * Employees are office staff: they have no departments and no attendance any more. What was saved of both stays.
 */
return new class extends Migration
{
    /** No screen uses these any more. */
    private const PERMISSIONS = ['view departments', 'create departments', 'edit departments', 'delete departments', 'create attendance'];

    public function up(): void
    {
        Schema::table('engineer_workers', function (Blueprint $table) {
            $table->foreignId('work_category_id')->nullable()->after('phone')->constrained()->restrictOnDelete();
            $table->decimal('day_pay', 12, 2)->nullable()->after('work_category_id');
        });
        // What was typed as the kind of work becomes a department.
        foreach (DB::table('engineer_workers')->whereNotNull('work')->where('work', '!=', '')->get(['id', 'company_id', 'work']) as $worker) {
            $department = DB::table('work_categories')->where('company_id', $worker->company_id)->where('name', $worker->work)->whereNull('deleted_at')->value('id');
            DB::table('engineer_workers')->where('id', $worker->id)->update(['work_category_id' => $department]);
        }
        Schema::table('engineer_workers', fn (Blueprint $table) => $table->dropColumn('work'));
        Schema::table('site_report_workers', function (Blueprint $table) {
            $table->decimal('amount', 12, 2)->nullable()->after('status');
        });
        Schema::create('site_worker_payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('engineer_worker_id')->constrained()->restrictOnDelete();
            $table->foreignId('project_id')->constrained()->restrictOnDelete();
            $table->foreignId('payment_id')->constrained()->restrictOnDelete();
            $table->date('week_start');
            $table->decimal('amount', 14, 2);
            $table->timestamps();
            $table->index(['company_id', 'week_start']);
        });
        DB::table('permissions')->whereIn('name', self::PERMISSIONS)->delete();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    /** Which roles had the permissions is not kept. */
    public function down(): void
    {
        foreach (self::PERMISSIONS as $name) {
            DB::table('permissions')->insertOrIgnore(['name' => $name, 'guard_name' => 'web', 'created_at' => now(), 'updated_at' => now()]);
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        Schema::dropIfExists('site_worker_payments');
        Schema::table('site_report_workers', fn (Blueprint $table) => $table->dropColumn('amount'));
        Schema::table('engineer_workers', function (Blueprint $table) {
            $table->dropConstrainedForeignId('work_category_id');
            $table->dropColumn('day_pay');
            $table->string('work', 120)->nullable()->after('phone');
        });
    }
};
