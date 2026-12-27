<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * project_contract_additions: floors and money the customer added after the first contract. projects.floors and
 * projects.contract_amount always hold the total, so the first contract is the total minus these.
 * project_budget_extras: extra money approved for a section on top of its share of the contract.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('project_contract_additions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('project_id')->constrained()->cascadeOnDelete();
            $table->unsignedSmallInteger('floors_added')->default(0);
            $table->decimal('amount', 18, 2);
            $table->date('addition_date');
            $table->string('notes', 2000)->nullable();
            $table->timestamps();
        });

        Schema::create('project_budget_extras', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->foreignId('project_section_id')->constrained()->cascadeOnDelete();
            $table->decimal('amount', 18, 2);
            $table->string('reason', 2000);
            $table->foreignId('approved_by')->constrained('users')->restrictOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_budget_extras');
        Schema::dropIfExists('project_contract_additions');
    }
};
