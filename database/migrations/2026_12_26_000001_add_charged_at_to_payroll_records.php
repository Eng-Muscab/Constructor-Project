<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** A salary charge records when it was charged (filled with the current date and time by default). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('payroll_records', function (Blueprint $table) {
            $table->dateTime('charged_at')->nullable()->after('net_amount');
        });
        DB::table('payroll_records')->whereNull('charged_at')->update(['charged_at' => DB::raw('created_at')]);
    }

    public function down(): void
    {
        Schema::table('payroll_records', function (Blueprint $table) {
            $table->dropColumn('charged_at');
        });
    }
};
