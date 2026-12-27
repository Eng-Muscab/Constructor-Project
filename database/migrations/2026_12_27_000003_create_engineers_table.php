<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Engineers are people from outside the company who take a part of a building as a subcontract, paid per m², and bring
 * their own workers. They are neither employees nor users, so they get their own table. A project's engineers and its
 * worker lines point to them; worker_name and worker_phone on a line keep the engineer's name and phone.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('engineers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->string('name', 180);
            $table->string('phone', 40);
            $table->timestamps();
            $table->index(['company_id', 'phone']);
        });
        Schema::table('project_engineers', function (Blueprint $table) {
            $table->foreignId('engineer_id')->nullable()->after('project_id')->constrained()->restrictOnDelete();
        });

        // Engineers chosen from the employees so far become engineers of their own.
        $employees = DB::table('employees')->whereIn('id', DB::table('project_engineers')->select('employee_id'))->get();
        foreach ($employees as $employee) {
            $id = DB::table('engineers')->insertGetId([
                'company_id' => $employee->company_id, 'name' => trim("{$employee->first_name} {$employee->last_name}"), 'phone' => $employee->phone ?? '',
                'created_at' => now(), 'updated_at' => now(),
            ]);
            DB::table('project_engineers')->where('employee_id', $employee->id)->update(['engineer_id' => $id]);
        }

        Schema::table('project_engineers', function (Blueprint $table) {
            $table->unique(['project_id', 'engineer_id']);
            $table->dropForeign(['employee_id']);
            $table->dropUnique(['project_id', 'employee_id']);
            // created_at is the register date.
            $table->dropColumn(['employee_id', 'role', 'assigned_date']);
        });
        Schema::table('project_items', function (Blueprint $table) {
            $table->foreignId('engineer_id')->nullable()->after('material_id')->constrained()->restrictOnDelete();
        });
    }

    /** The employees behind the engineers are not known any more, so the projects' engineers are not kept. */
    public function down(): void
    {
        Schema::table('project_items', fn (Blueprint $table) => $table->dropConstrainedForeignId('engineer_id'));
        DB::table('project_engineers')->delete();
        Schema::table('project_engineers', function (Blueprint $table) {
            $table->foreignId('employee_id')->after('project_id')->constrained()->cascadeOnDelete();
            $table->string('role', 80)->nullable()->after('employee_id');
            $table->date('assigned_date')->after('role');
            $table->unique(['project_id', 'employee_id']);
            $table->dropForeign(['engineer_id']);
            $table->dropUnique(['project_id', 'engineer_id']);
            $table->dropColumn('engineer_id');
        });
        Schema::dropIfExists('engineers');
    }
};
