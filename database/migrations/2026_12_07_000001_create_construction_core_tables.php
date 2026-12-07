<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('companies', function (Blueprint $table) {
            $table->id();
            $table->string('name', 180);
            $table->string('code', 40)->unique();
            $table->string('registration_no', 100)->nullable();
            $table->string('email', 180)->nullable();
            $table->string('phone', 40)->nullable();
            $table->string('address')->nullable();
            $table->string('currency_code', 3)->default('USD');
            $table->string('status', 20)->default('active')->index();
            $table->timestamps();
            $table->softDeletes();
        });

        Schema::table('users', function (Blueprint $table) {
            $table->foreignId('company_id')->nullable()->after('id')->constrained('companies')->restrictOnDelete();
            $table->index(['company_id', 'id']);
        });

        Schema::create('departments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->string('name', 120);
            $table->string('code', 40);
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->unique(['company_id', 'code']);
            $table->unique(['company_id', 'name']);
        });

        Schema::create('projects', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->string('reference', 60);
            $table->string('name', 180);
            $table->text('description')->nullable();
            $table->string('client_name', 180)->nullable();
            $table->string('location')->nullable();
            $table->date('planned_start_date')->nullable();
            $table->date('planned_end_date')->nullable();
            $table->date('actual_start_date')->nullable();
            $table->date('actual_end_date')->nullable();
            $table->decimal('contract_amount', 18, 2)->default(0);
            $table->string('currency_code', 3)->default('USD');
            $table->string('status', 24)->default('planning')->index();
            $table->foreignId('manager_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
            $table->unique(['company_id', 'reference']);
            $table->index(['company_id', 'status']);
        });

        Schema::create('project_members', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('project_role', 80)->nullable();
            $table->date('joined_at')->nullable();
            $table->date('left_at')->nullable();
            $table->timestamps();
            $table->unique(['project_id', 'user_id']);
        });

        Schema::create('project_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('title', 180);
            $table->string('document_type', 60)->nullable();
            $table->string('file_path', 500);
            $table->string('mime_type', 120)->nullable();
            $table->unsignedBigInteger('file_size')->nullable();
            $table->timestamps();
        });

        Schema::create('project_status_history', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->string('from_status', 24)->nullable();
            $table->string('to_status', 24);
            $table->text('reason')->nullable();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();
            $table->index(['project_id', 'created_at']);
        });

        Schema::create('work_categories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('parent_id')->nullable()->constrained('work_categories')->nullOnDelete();
            $table->string('code', 40);
            $table->string('name', 140);
            $table->text('description')->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
            $table->unique(['company_id', 'code']);
        });

        Schema::create('work_activities', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('work_category_id')->constrained()->restrictOnDelete();
            $table->foreignId('parent_id')->nullable()->constrained('work_activities')->nullOnDelete();
            $table->string('code', 50);
            $table->string('name', 180);
            $table->text('description')->nullable();
            $table->string('unit', 30)->nullable();
            $table->decimal('planned_quantity', 18, 4)->default(0);
            $table->date('planned_start_date')->nullable();
            $table->date('planned_end_date')->nullable();
            $table->string('status', 24)->default('not_started')->index();
            $table->timestamps();
            $table->softDeletes();
            $table->unique(['project_id', 'code']);
        });

        Schema::create('activity_progress', function (Blueprint $table) {
            $table->id();
            $table->foreignId('work_activity_id')->constrained()->cascadeOnDelete();
            $table->date('progress_date');
            $table->decimal('quantity_completed', 18, 4)->default(0);
            $table->decimal('percent_complete', 5, 2)->default(0);
            $table->text('notes')->nullable();
            $table->foreignId('reported_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['work_activity_id', 'progress_date']);
        });

        Schema::create('activity_documents', function (Blueprint $table) {
            $table->id();
            $table->foreignId('work_activity_id')->constrained()->cascadeOnDelete();
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('title', 180);
            $table->string('file_path', 500);
            $table->string('mime_type', 120)->nullable();
            $table->timestamps();
        });

        Schema::create('project_budgets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('version')->default(1);
            $table->string('currency_code', 3)->default('USD');
            $table->decimal('total_amount', 18, 2)->default(0);
            $table->string('status', 24)->default('draft')->index();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('approved_at')->nullable();
            $table->timestamps();
            $table->unique(['project_id', 'version']);
        });

        Schema::create('category_budgets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_budget_id')->constrained()->cascadeOnDelete();
            $table->foreignId('work_category_id')->constrained()->restrictOnDelete();
            $table->decimal('allocated_amount', 18, 2)->default(0);
            $table->timestamps();
            $table->unique(['project_budget_id', 'work_category_id']);
        });

        Schema::create('activity_budgets', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_budget_id')->constrained()->cascadeOnDelete();
            $table->foreignId('category_budget_id')->constrained()->cascadeOnDelete();
            $table->foreignId('work_activity_id')->constrained()->restrictOnDelete();
            $table->decimal('allocated_amount', 18, 2)->default(0);
            $table->timestamps();
            $table->unique(['project_budget_id', 'work_activity_id']);
        });

        Schema::create('budget_revisions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_budget_id')->constrained()->cascadeOnDelete();
            $table->unsignedInteger('revision_no');
            $table->decimal('previous_amount', 18, 2);
            $table->decimal('revised_amount', 18, 2);
            $table->text('reason');
            $table->string('status', 24)->default('pending')->index();
            $table->foreignId('requested_by')->constrained('users')->restrictOnDelete();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
            $table->unique(['project_budget_id', 'revision_no']);
        });

        Schema::create('budget_approvals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_budget_id')->constrained()->cascadeOnDelete();
            $table->foreignId('budget_revision_id')->nullable()->constrained('budget_revisions')->cascadeOnDelete();
            $table->foreignId('requested_by')->constrained('users')->restrictOnDelete();
            $table->foreignId('approver_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('status', 24)->default('pending')->index();
            $table->text('comments')->nullable();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('budget_approvals');
        Schema::dropIfExists('budget_revisions');
        Schema::dropIfExists('activity_budgets');
        Schema::dropIfExists('category_budgets');
        Schema::dropIfExists('project_budgets');
        Schema::dropIfExists('activity_documents');
        Schema::dropIfExists('activity_progress');
        Schema::dropIfExists('work_activities');
        Schema::dropIfExists('work_categories');
        Schema::dropIfExists('project_status_history');
        Schema::dropIfExists('project_documents');
        Schema::dropIfExists('project_members');
        Schema::dropIfExists('projects');
        Schema::dropIfExists('departments');

        Schema::table('users', function (Blueprint $table) {
            $table->dropConstrainedForeignId('company_id');
        });

        Schema::dropIfExists('companies');
    }
};
