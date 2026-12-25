<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Employee codes are now EMP0001, EMP0002, ... Older codes (e.g. SOM-EMP-014 or EMP-0003) are renumbered
 * in the order the employees were added, after the highest EMP number a company already uses.
 */
return new class extends Migration
{
    public function up(): void
    {
        $pattern = '^EMP[0-9]{1,9}$';
        $number = fn (?string $code) => $code !== null && preg_match('/^EMP(\d{1,9})$/', $code, $m) ? (int) $m[1] : 0;

        DB::transaction(function () use ($pattern, $number) {
            foreach (DB::table('employees')->distinct()->pluck('company_id') as $companyId) {
                $used = DB::table('employees')->where('company_id', $companyId)->whereRaw('employee_no REGEXP ?', [$pattern])->pluck('employee_no')
                    ->merge(DB::table('deleted_records')->where('company_id', $companyId)->where('module', 'employees')
                        ->selectRaw("JSON_UNQUOTE(JSON_EXTRACT(data, '$.employee_no')) as employee_no")->pluck('employee_no'))
                    ->map($number)
                    ->max() ?? 0;

                DB::table('employees')->where('company_id', $companyId)
                    ->whereRaw('employee_no NOT REGEXP ?', [$pattern])
                    ->orderBy('id')
                    ->pluck('id')
                    ->each(function ($id) use (&$used) {
                        DB::table('employees')->where('id', $id)->update(['employee_no' => sprintf('EMP%04d', ++$used)]);
                    });
            }
        });
    }

    /** The old codes are not kept, so this cannot be undone. */
    public function down(): void
    {
    }
};
