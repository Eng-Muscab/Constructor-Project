<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Support\Facades\DB;

/** Issues the next company-wide number for a record, e.g. CUS-0007. Call it inside the transaction that inserts the record. */
trait GeneratesCodes
{
    private function nextCode(int $companyId, string $table, string $column, string $prefix): string
    {
        // Two people saving at once queue on the company row. The second read also locks, so it sees the first one's number.
        DB::table('companies')->where('id', $companyId)->lockForUpdate()->value('id');
        $last = (int) DB::table($table)
            ->where('company_id', $companyId)
            ->where($column, 'regexp', "^{$prefix}-[0-9]{1,9}$")
            ->lockForUpdate()
            ->max(DB::raw('CAST(SUBSTRING(' . $column . ', ' . (strlen($prefix) + 2) . ') AS UNSIGNED)'));

        return sprintf('%s-%04d', $prefix, $last + 1);
    }
}
