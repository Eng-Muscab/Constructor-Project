<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/** The search box of a table: every typed word must be found somewhere in the row, in any column. */
class TableSearch
{
    /**
     * Columns are SQL expressions written in code, never user input.
     *
     * @param  array{text?: string[], words?: string[], dates?: string[], amounts?: string[]}  $columns
     *         text: found anywhere; words: from the start of a word, so "active" leaves out "inactive".
     */
    public static function apply($query, ?string $search, array $columns): void
    {
        foreach (array_slice(preg_split('/\s+/u', trim((string) $search), -1, PREG_SPLIT_NO_EMPTY), 0, 8) as $word) {
            $term = addcslashes(rtrim($word, ',') ?: $word, '%_\\');
            $number = str_replace([',', '$'], '', $word);
            $query->where(function ($nested) use ($columns, $term, $number) {
                foreach ($columns['text'] ?? [] as $column) {
                    $nested->orWhereRaw("{$column} LIKE ?", ["%{$term}%"]);
                }
                foreach ($columns['words'] ?? [] as $column) {
                    $nested->orWhereRaw("CONCAT(' ', REPLACE({$column}, '_', ' ')) LIKE ?", ["% {$term}%"]);
                }
                foreach ($columns['dates'] ?? [] as $column) {
                    $nested->orWhereRaw("DATE_FORMAT({$column}, '%d %b %Y %Y-%m-%d') LIKE ?", ["%{$term}%"]);
                }
                if (is_numeric($number)) {
                    foreach ($columns['amounts'] ?? [] as $column) {
                        $nested->orWhereRaw("CAST({$column} AS CHAR) LIKE ?", ["{$number}%"]);
                    }
                }
            });
        }
    }

    /** The name shown in the "Who" column: the user behind the latest logged action. */
    public static function who(string $table, int $companyId): string
    {
        return "COALESCE((SELECT actors.name FROM audit_logs logs LEFT JOIN users actors ON actors.id = logs.user_id WHERE logs.company_id = {$companyId}
            AND logs.auditable_type = " . DB::getPdo()->quote($table) . " AND logs.auditable_id = {$table}.id ORDER BY logs.id DESC LIMIT 1), 'System')";
    }
}
