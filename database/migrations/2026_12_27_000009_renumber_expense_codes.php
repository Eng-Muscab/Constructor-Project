<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Expense categories are now EXP0001, EXP0002, ... and expense charges EXPCH0001, EXPCH0002, ...
 * Older codes are renumbered in the order they were added, after the highest new code a company already uses.
 */
return new class extends Migration
{
    private const CODES = [['expense_categories', 'code', 'EXP'], ['construction_expenses', 'expense_no', 'EXPCH']];

    public function up(): void
    {
        DB::transaction(function () {
            foreach (self::CODES as [$table, $column, $prefix]) {
                $pattern = "^{$prefix}[0-9]{1,9}$";
                foreach (DB::table($table)->distinct()->pluck('company_id') as $companyId) {
                    $rows = fn () => DB::table($table)->where('company_id', $companyId);
                    $used = $rows()->whereRaw("{$column} REGEXP ?", [$pattern])->pluck($column)
                        ->merge(DB::table('deleted_records')->where('company_id', $companyId)->where('module', $table)
                            ->selectRaw("JSON_UNQUOTE(JSON_EXTRACT(data, '$.{$column}')) as old_code")->pluck('old_code'))
                        ->map(fn ($code) => preg_match("/^{$prefix}(\d{1,9})$/", (string) $code, $match) ? (int) $match[1] : 0)->max() ?? 0;
                    foreach ($rows()->whereRaw("{$column} NOT REGEXP ?", [$pattern])->orderBy('id')->pluck('id') as $id) {
                        DB::table($table)->where('id', $id)->update([$column => sprintf('%s%04d', $prefix, ++$used)]);
                    }
                }
            }
        });
    }

    /** The old codes are not kept, so this cannot be undone. */
    public function down(): void
    {
    }
};
