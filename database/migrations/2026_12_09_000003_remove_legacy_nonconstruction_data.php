<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    private function legacyPermissionNames(): array
    {
        $resources = [
            'addresses', 'responsibles', 'students', 'student enrollments', 'class leaders', 'transfers',
            'certificates', 'job titles', 'staff', 'staff schedules', 'staff leaves', 'teacher classes',
            'class form masters', 'buses', 'academic years', 'terms', 'stages', 'levels', 'classes',
            'subjects', 'class subjects', 'shifts', 'periods', 'rooms', 'syllabus', 'staff syllabus',
            'lesson activities', 'activity results', 'timetable', 'grading scales', 'exams',
            'exam settings', 'exam schedules', 'exam seating', 'exam attendance', 'results',
            'report cards', 'student attendance', 'staff attendance', 'accounts', 'account transfers',
            'fee types', 'fee structures', 'charges', 'charge items', 'receipts', 'expense payments',
            'other income', 'expenses', 'payroll', 'payroll items', 'discount schemes',
            'student discounts', 'tax rules', 'branch settings', 'message logs', 'notices',
            'graduations', 'online exams', 'payment plans',
        ];
        $modules = ['students', 'staff', 'academics', 'exams', 'attendance', 'transport', 'finance', 'payroll'];
        $permissions = ['manage payment gateway', 'manage online exams', 'edit finance'];

        foreach (array_merge($resources, $modules) as $resource) {
            foreach (['view', 'create', 'edit', 'delete'] as $action) {
                $permissions[] = "{$action} {$resource}";
            }
        }

        $constructionPermissions = [
            'view expense categories',
            'create expense categories',
            'edit expense categories',
            'delete expense categories',
            'create attendance',
            'create payroll',
        ];

        return array_values(array_diff(array_unique($permissions), $constructionPermissions));
    }

    public function up(): void
    {
        if (Schema::hasTable('branches') && Schema::hasColumn('branches', 'manager_staff_id')) {
            Schema::table('branches', function (Blueprint $table) {
                $table->dropForeign('fk_branch_manager');
                $table->dropColumn('manager_staff_id');
            });
        }

        if (Schema::hasTable('addresses') && Schema::hasTable('branches')) {
            $branchAddressIds = DB::table('branches')->whereNotNull('address_id')->select('address_id');
            DB::table('addresses')->whereNotIn('id', $branchAddressIds)->delete();
        }

        if (Schema::hasTable('expense_categories') && Schema::hasColumn('expense_categories', 'company_id')) {
            DB::table('expense_categories')->whereNull('company_id')->delete();
        }

        $permissionConfig = config('permission.table_names');
        $roleTable = $permissionConfig['roles'] ?? 'roles';
        $rolePivotTable = $permissionConfig['model_has_roles'] ?? 'model_has_roles';
        $rolePermissionTable = $permissionConfig['role_has_permissions'] ?? 'role_has_permissions';
        $legacyRoles = Schema::hasTable($roleTable)
            ? DB::table($roleTable)->whereIn('name', ['teacher', 'student', 'parent'])->pluck('id')
            : collect();

        if ($legacyRoles->isNotEmpty()) {
            if (Schema::hasTable($rolePivotTable)) {
                DB::table($rolePivotTable)->whereIn('role_id', $legacyRoles)->delete();
            }
            if (Schema::hasTable($rolePermissionTable)) {
                DB::table($rolePermissionTable)->whereIn('role_id', $legacyRoles)->delete();
            }
            DB::table($roleTable)->whereIn('id', $legacyRoles)->delete();
        }

        $permissionTable = $permissionConfig['permissions'] ?? 'permissions';
        if (Schema::hasTable($permissionTable)) {
            DB::table($permissionTable)->whereIn('name', $this->legacyPermissionNames())->delete();
        }
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        $legacyTables = [
            'online_exam_answers', 'online_exam_attempts', 'online_exam_questions', 'online_exams',
            'payment_plans', 'notices', 'exam_registrations', 'expense_payments', 'exam_invigilators',
            'exam_attendance', 'exam_seating', 'exam_schedules', 'results', 'report_cards',
            'certificates', 'graduations', 'student_attendance', 'staff_attendance', 'staff_leaves',
            'staff_schedules', 'student_discounts', 'discount_schemes', 'tax_rules', 'payroll_items',
            'payroll', 'expenses', 'receipts', 'charges', 'charge_items', 'fee_structures', 'fee_types',
            'account_transfers', 'other_income', 'accounts', 'lesson_activities', 'activity_results',
            'staff_syllabus', 'syllabus', 'timetable', 'teacher_classes', 'class_subjects',
            'student_enrollments', 'class_form_masters', 'class_leaders', 'exam_settings',
            'grading_scales', 'exams', 'subjects', 'classes', 'levels', 'stages', 'terms',
            'academic_years', 'periods', 'rooms', 'shifts', 'buses', 'students', 'staff',
            'job_titles', 'responsibles', 'branch_settings', 'user_notifications', 'message_logs',
        ];

        Schema::disableForeignKeyConstraints();
        try {
            foreach ($legacyTables as $table) {
                Schema::dropIfExists($table);
            }
        } finally {
            Schema::enableForeignKeyConstraints();
        }
    }

    public function down(): void
    {
        // This destructive cleanup is intentionally irreversible.
    }
};
