<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Support\Facades\DB;

/** Issues the next company-wide number for a record, e.g. CUS-0007, or EMP0007 with no separator. Call it inside the transaction that inserts the record. */
trait GeneratesCodes
{
    private function nextCode(int $companyId, string $table, string $column, string $prefix, string $separator = '-'): string
    {
        // Two people saving at once queue on the company row. The second read also locks, so it sees the first one's number.
        DB::table('companies')->where('id', $companyId)->lockForUpdate()->value('id');
        $start = strlen($prefix) + strlen($separator) + 1;
        $highest = fn ($query, string $code) => (int) $query
            ->where('company_id', $companyId)
            ->whereRaw("{$code} REGEXP ?", ["^{$prefix}{$separator}[0-9]{1,9}$"])
            ->max(DB::raw("CAST(SUBSTRING({$code}, {$start}) AS UNSIGNED)"));
        // A deleted record's number is never given to another one.
        $last = max(
            $highest(DB::table($table)->lockForUpdate(), $column),
            $highest(DB::table('deleted_records')->where('module', $table), "JSON_UNQUOTE(JSON_EXTRACT(data, '$.{$column}'))"),
        );

        return sprintf('%s%s%04d', $prefix, $separator, $last + 1);
    }
}
