<?php

namespace App\Http\Controllers\Api\Concerns;

use App\Support\WorkWeek;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Limits someone who signs in as a contract engineer to their own workers and reports. */
trait KnowsEngineers
{
    /** The engineer this account belongs to; null for the company's own people, who see every engineer. */
    private function ownEngineer(Request $request): ?int
    {
        return DB::table('engineers')->where('user_id', $request->user()->id)->value('id');
    }

    /** What the workers are paid is for the office only, never for an engineer. */
    private function seesWages(Request $request): bool
    {
        return WorkWeek::salariesVisibleTo($request->user()) && $this->ownEngineer($request) === null;
    }
}
