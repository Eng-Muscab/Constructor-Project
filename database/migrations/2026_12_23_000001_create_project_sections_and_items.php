<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The fixed top level of every project: Structural, Other, Finishing.
        Schema::create('project_sections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->string('code', 40);
            $table->string('name', 120);
            $table->decimal('budget_percent', 5, 2)->default(0);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
            $table->unique(['project_id', 'code']);
        });

        // Nested work items and materials below a section.
        Schema::create('project_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_section_id')->constrained()->cascadeOnDelete();
            $table->foreignId('parent_id')->nullable()->constrained('project_items')->restrictOnDelete();
            $table->foreignId('material_id')->nullable()->constrained()->nullOnDelete();
            $table->string('type', 20)->default('work');
            $table->string('name', 180);
            $table->decimal('quantity', 16, 4)->nullable();
            $table->string('unit', 30)->nullable();
            $table->decimal('planned_amount', 18, 2)->default(0);
            $table->text('notes')->nullable();
            $table->timestamps();
        });

        Schema::table('construction_expenses', function (Blueprint $table) {
            $table->foreignId('project_section_id')->nullable()->after('project_id')->constrained()->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('construction_expenses', function (Blueprint $table) {
            $table->dropConstrainedForeignId('project_section_id');
        });
        Schema::dropIfExists('project_items');
        Schema::dropIfExists('project_sections');
    }
};
