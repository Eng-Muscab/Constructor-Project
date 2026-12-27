<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * project_contract_files: photos or PDFs of a contract. Without an addition they belong to the first contract.
 * project_budget_extras.percent: set when the extra money was approved as a percent of the contract; `amount` is what it came to.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('project_contract_files', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->foreignId('addition_id')->nullable()->constrained('project_contract_additions')->cascadeOnDelete();
            $table->string('name', 180);
            $table->string('image_url', 255);
            $table->timestamps();
        });

        Schema::table('project_budget_extras', function (Blueprint $table) {
            $table->decimal('percent', 5, 2)->nullable()->after('project_section_id');
        });
    }

    public function down(): void
    {
        Schema::table('project_budget_extras', fn (Blueprint $table) => $table->dropColumn('percent'));
        Schema::dropIfExists('project_contract_files');
    }
};
