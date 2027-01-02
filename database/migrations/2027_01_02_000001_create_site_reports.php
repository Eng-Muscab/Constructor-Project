<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The daily report of a contract engineer: what was done on the building, photos of it, and which of the engineer's own workers were there.
 * Those workers are paid by the engineer, so they are not employees and their attendance costs the company nothing.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('engineers', function (Blueprint $table) {
            // The account the engineer signs in with; one account is one engineer.
            $table->foreignId('user_id')->nullable()->unique()->after('company_id')->constrained()->nullOnDelete();
        });
        Schema::table('project_engineers', function (Blueprint $table) {
            $table->boolean('sends_reports')->default(false)->after('engineer_id');
        });
        Schema::create('engineer_workers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('engineer_id')->constrained()->restrictOnDelete();
            $table->string('name', 180);
            $table->string('phone', 40)->nullable();
            $table->string('work', 120)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });
        Schema::create('site_reports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('project_id')->constrained()->restrictOnDelete();
            $table->foreignId('engineer_id')->constrained()->restrictOnDelete();
            $table->date('report_date');
            $table->text('work_done');
            $table->timestamps();
            $table->unique(['project_id', 'engineer_id', 'report_date']);
            $table->index(['company_id', 'report_date']);
        });
        Schema::create('site_report_workers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('site_report_id')->constrained()->cascadeOnDelete();
            $table->foreignId('engineer_worker_id')->constrained()->restrictOnDelete();
            $table->string('status', 20);
            $table->timestamps();
            $table->unique(['site_report_id', 'engineer_worker_id']);
        });
        Schema::create('site_report_images', function (Blueprint $table) {
            $table->id();
            $table->foreignId('site_report_id')->constrained()->cascadeOnDelete();
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('title', 180);
            $table->string('image_url', 500);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('site_report_images');
        Schema::dropIfExists('site_report_workers');
        Schema::dropIfExists('site_reports');
        Schema::dropIfExists('engineer_workers');
        Schema::table('project_engineers', fn (Blueprint $table) => $table->dropColumn('sends_reports'));
        Schema::table('engineers', fn (Blueprint $table) => $table->dropConstrainedForeignId('user_id'));
    }
};
