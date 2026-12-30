<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Permission check, company-scoped project lookup and audit log for endpoints under a project. */
trait WorksOnProjects
{
    private function project(int $companyId, int $projectId): object
    {
        $project = DB::table('projects')->where('company_id', $companyId)->where('id', $projectId)->whereNull('deleted_at')->first();
        abort_if(! $project, 404, 'Project not found.');

        return $project;
    }

    private function authorizeCompany(Request $request, string $permission): int
    {
        abort_unless($request->user()?->can($permission), 403, \App\Support\Permissions::needed($permission));
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }

    private function audit(int $companyId, Request $request, string $event, string $type, int $id, array $old, array $new): void
    {
        DB::table('audit_logs')->insert([
            'company_id' => $companyId,
            'user_id' => $request->user()->id,
            'event' => $event,
            'auditable_type' => $type,
            'auditable_id' => $id,
            'old_values' => $old ? json_encode($old, JSON_THROW_ON_ERROR) : null,
            'new_values' => $new ? json_encode($new, JSON_THROW_ON_ERROR) : null,
            'ip_address' => $request->ip(),
            'request_id' => $request->header('X-Request-Id'),
            'created_at' => now(),
        ]);
    }
}
