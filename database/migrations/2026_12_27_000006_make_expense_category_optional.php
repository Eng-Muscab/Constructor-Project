<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Expenses in a project's Other Expenses section have no type; every other expense still needs one (checked when saving). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('construction_expenses', fn (Blueprint $table) => $table->foreignId('expense_category_id')->nullable()->change());
    }

    /** Fails while expenses without a type exist, instead of guessing one for them. */
    public function down(): void
    {
        Schema::table('construction_expenses', fn (Blueprint $table) => $table->foreignId('expense_category_id')->nullable(false)->change());
    }
};
