<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Fills the "Who" column: the user behind the latest logged action on each record. */
trait ResolvesWho
{
    /** Adds `who` and `who_action` to every row. Rows without a log entry (e.g. seeded data) show "System". */
    private function attachWho(int $companyId, string $table, Collection $rows): Collection
    {
        $latest = DB::table('audit_logs')
            ->where('company_id', $companyId)
            ->where('auditable_type', $table)
            ->whereIn('auditable_id', $rows->pluck('id'))
            ->groupBy('auditable_id')
            ->selectRaw('MAX(id) as id');
        $actors = DB::table('audit_logs as logs')
            ->joinSub($latest, 'latest', 'latest.id', '=', 'logs.id')
            ->leftJoin('users', 'users.id', '=', 'logs.user_id')
            ->get(['logs.auditable_id', 'logs.event', 'users.name'])
            ->keyBy('auditable_id');

        return $rows->each(function ($row) use ($actors) {
            $actor = $actors->get($row->id);
            $row->who = $actor->name ?? 'System';
            $row->who_action = $actor->event ?? null;
        });
    }
}
