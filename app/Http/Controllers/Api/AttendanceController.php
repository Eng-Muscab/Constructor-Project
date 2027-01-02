<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\KnowsEngineers;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\SiteWages;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/** Which site workers were present and absent on a day. Their engineer takes it in the daily site report; here the office sees all of it. */
class AttendanceController extends Controller
{
    use ApiResponseTrait, KnowsEngineers, ResolvesWho, WorksOnProjects;

    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view attendance');
        $date = $request->validate(['date' => ['nullable', 'date_format:Y-m-d']])['date'] ?? WorkWeek::today();
        $own = $this->ownEngineer($request);
        $marks = SiteWages::marks($companyId)->where('report.report_date', $date)->when($own, fn ($query) => $query->where('report.engineer_id', $own))
            ->join('engineer_workers as worker', 'worker.id', '=', 'mark.engineer_worker_id')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')
            ->join('projects', 'projects.id', '=', 'report.project_id')->join('engineers', 'engineers.id', '=', 'report.engineer_id')
            ->orderBy('projects.name')->orderBy('engineers.name')->orderBy('worker.name')
            ->get(['mark.id as mark_id', 'report.id', 'report.project_id', 'projects.name as project', 'report.engineer_id', 'engineers.name as engineer', 'worker.name', 'worker.phone', 'department.name as department', 'mark.status']);

        return $this->successResponse([
            'date' => $date,
            'marks' => $this->attachWho($companyId, 'site_reports', $marks),
            // Who still has to send today's report.
            'missing' => $date !== WorkWeek::today() ? [] : DB::table('project_engineers')->join('projects', 'projects.id', '=', 'project_engineers.project_id')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')
                ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')->where('sends_reports', true)->when($own, fn ($query) => $query->where('engineers.id', $own))
                ->whereNotExists(fn ($sent) => $sent->from('site_reports')->whereColumn('site_reports.project_id', 'projects.id')->whereColumn('site_reports.engineer_id', 'engineers.id')->where('report_date', $date))
                ->orderBy('projects.name')->get(['projects.name as project', 'engineers.name as engineer']),
        ]);
    }
}
