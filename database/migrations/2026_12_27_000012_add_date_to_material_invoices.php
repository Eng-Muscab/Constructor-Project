<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** The date and time on the supplier's invoice, in the company's own time. Invoices already entered get the time they were entered. */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasColumn('project_material_invoices', 'invoice_date')) {
            Schema::table('project_material_invoices', fn (Blueprint $table) => $table->dateTime('invoice_date')->nullable()->after('invoice_no'));
        }
        foreach (DB::table('project_material_invoices')->whereNull('invoice_date')->whereNotNull('created_at')->get(['id', 'created_at']) as $invoice) {
            DB::table('project_material_invoices')->where('id', $invoice->id)
                ->update(['invoice_date' => \Carbon\CarbonImmutable::parse($invoice->created_at, 'UTC')->setTimezone(config('construction.timezone'))->toDateTimeString()]);
        }
    }

    public function down(): void
    {
        Schema::table('project_material_invoices', fn (Blueprint $table) => $table->dropColumn('invoice_date'));
    }
};
