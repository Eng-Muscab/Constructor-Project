<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** paid_to is who or where the money was given to; notes says more about an expense than its name (description). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('construction_expenses', function (Blueprint $table) {
            $table->string('paid_to', 180)->nullable()->after('description');
            $table->text('notes')->nullable()->after('paid_to');
        });
    }

    public function down(): void
    {
        Schema::table('construction_expenses', fn (Blueprint $table) => $table->dropColumn(['paid_to', 'notes']));
    }
};
