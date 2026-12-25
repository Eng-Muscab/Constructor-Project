<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Materials are entered from supplier invoices: each row is one item of an invoice, so many rows share an invoice number
 * and the uploaded invoice. Its total is quantity × price (unit_price).
 * Also renames the "Other" section of every project to "Other Expenses".
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->string('invoice_no', 80)->nullable()->after('material_id');
            $table->string('category', 120)->nullable()->after('invoice_no');
            $table->string('invoice_file', 255)->nullable()->after('category');
            $table->index(['parent_id', 'invoice_no']);
        });

        DB::table('project_sections')->where('code', 'other')->where('name', 'Other')->update(['name' => 'Other Expenses']);
    }

    public function down(): void
    {
        DB::table('project_sections')->where('code', 'other')->where('name', 'Other Expenses')->update(['name' => 'Other']);

        Schema::table('project_items', function (Blueprint $table) {
            $table->dropIndex(['parent_id', 'invoice_no']);
            $table->dropColumn(['invoice_no', 'category', 'invoice_file']);
        });
    }
};
