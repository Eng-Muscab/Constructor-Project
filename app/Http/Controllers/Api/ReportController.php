<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\ProjectFinance;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/** Money reports for the manager. Every figure is added up from saved records; nothing is estimated. */
class ReportController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    /** What each project brought in, what it cost and what is left, and the company's costs that belong to no project. */
    public function projectProfit(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        abort_unless(ProjectFinance::visibleTo($request->user()), 403, 'This report shows revenue, expenses and salaries, so you need the permission to view all three.');

        $projects = DB::table('projects')->where('company_id', $companyId)->whereNull('deleted_at')->orderByDesc('id')->get()
            ->map(fn ($project) => ['id' => $project->id, 'reference' => $project->reference, 'name' => $project->name, 'status' => $project->status] + ProjectFinance::of($project));

        return $this->successResponse([
            'projects' => $projects,
            'company_costs' => ProjectFinance::withoutProject($companyId),
        ]);
    }
}
