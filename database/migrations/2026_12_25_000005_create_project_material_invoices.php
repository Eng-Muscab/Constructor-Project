<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The discount and tax of one supplier invoice of a Material part. Its rows stay in project_items (same invoice_no);
 * the invoice costs its rows − discount + tax.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('project_material_invoices', function (Blueprint $table) {
            $table->id();
            $table->foreignId('part_id')->constrained('project_items')->cascadeOnDelete();
            $table->string('invoice_no', 80);
            $table->decimal('discount', 18, 2)->default(0);
            $table->decimal('tax', 18, 2)->default(0);
            $table->timestamps();
            $table->unique(['part_id', 'invoice_no']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_material_invoices');
    }
};
