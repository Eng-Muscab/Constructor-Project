<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The order a part is shown in, the day a rental starts, and invoice dates as whole days. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->unsignedSmallInteger('sort_order')->nullable()->after('code');
            $table->date('start_date')->nullable()->after('unit_price');
        });
        Schema::table('project_material_invoices', fn (Blueprint $table) => $table->date('invoice_date')->nullable()->change());
    }

    public function down(): void
    {
        Schema::table('project_items', fn (Blueprint $table) => $table->dropColumn(['sort_order', 'start_date']));
        Schema::table('project_material_invoices', fn (Blueprint $table) => $table->dateTime('invoice_date')->nullable()->change());
    }
};
