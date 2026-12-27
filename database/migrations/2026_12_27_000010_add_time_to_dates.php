<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Money, register, hire and purchase dates now have a time, in the company's time zone.
 * Older records only had the day, so they get the time at which they were entered in the system.
 */
return new class extends Migration
{
    /** table => [column, nullable] */
    private const DATES = [
        'construction_expenses' => ['expense_date', false],
        'payments' => ['payment_date', false],
        'payroll_payments' => ['paid_at', false],
        'revenues' => ['revenue_date', false],
        'project_contract_additions' => ['addition_date', false],
        'customers' => ['register_date', true],
        'employees' => ['hire_date', true],
        'equipment' => ['purchase_date', true],
    ];

    public function up(): void
    {
        $offset = now(config('construction.timezone'))->format('P');
        foreach (self::DATES as $table => [$column, $nullable]) {
            if (Schema::getColumnType($table, $column) !== 'date') {
                continue;
            }
            Schema::table($table, fn (Blueprint $blueprint) => $blueprint->dateTime($column)->nullable($nullable)->change());
            DB::table($table)->whereNotNull($column)->whereNotNull('created_at')
                ->update([$column => DB::raw("TIMESTAMP(DATE({$column}), TIME(CONVERT_TZ(created_at, '+00:00', '{$offset}')))")]);
        }
    }

    public function down(): void
    {
        foreach (self::DATES as $table => [$column, $nullable]) {
            Schema::table($table, fn (Blueprint $blueprint) => $blueprint->date($column)->nullable($nullable)->change());
        }
    }
};
