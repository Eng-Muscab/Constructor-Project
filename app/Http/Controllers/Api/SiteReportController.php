<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\KnowsEngineers;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Support\SiteWages;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * The daily site report of a contract engineer, one per project and day: what was done, photos, and the attendance of the engineer's own workers.
 * Each present day is worth the daily pay of the worker; the office pays it in Weekly Salaries out of the engineer's money. This screen never shows money.
 * Someone whose account belongs to an engineer sees and sends only that engineer's reports. Made from the web or the mobile app.
 */
class SiteReportController extends Controller
{
    use ApiResponseTrait, KnowsEngineers, ResolvesWho, WorksOnProjects;

    private const MAX_IMAGES = 30;

    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view site reports');
        $filters = $request->validate(['project_id' => ['nullable', 'integer'], 'date_from' => ['nullable', 'date_format:Y-m-d'], 'date_to' => ['nullable', 'date_format:Y-m-d']]);
        $count = fn (string $status) => DB::table('site_report_workers')->whereColumn('site_report_id', 'site_reports.id')->where('status', $status)->selectRaw('COUNT(*)');
        $reports = $this->reports($request, $companyId)
            ->when($filters['project_id'] ?? null, fn ($query, $id) => $query->where('site_reports.project_id', $id))
            ->when($filters['date_from'] ?? null, fn ($query, $date) => $query->where('report_date', '>=', $date))
            ->when($filters['date_to'] ?? null, fn ($query, $date) => $query->where('report_date', '<=', $date))
            ->orderByDesc('report_date')->orderByDesc('site_reports.id')
            ->selectSub($count('present'), 'present')->selectSub($count('absent'), 'absent')
            ->selectSub(DB::table('site_report_images')->whereColumn('site_report_id', 'site_reports.id')->selectRaw('COUNT(*)'), 'images')->get();

        return $this->successResponse(['today' => WorkWeek::today(), 'reports' => $this->attachWho($companyId, 'site_reports', $reports)]);
    }

    public function show(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'view site reports');

        return $this->successResponse($this->details($companyId, $this->report($request, $companyId, $id)));
    }

    /** The projects a report can be sent for, with the engineers who send one there. */
    public function options(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create site reports');

        return $this->successResponse($this->senders($request, $companyId)->orderBy('projects.name')->orderBy('engineers.name')
            ->get(['projects.id as project_id', 'projects.name as project', 'projects.reference', 'engineers.id as engineer_id', 'engineers.name as engineer', 'engineers.phone']));
    }

    /** Today's report of an engineer on a project, as far as it is filled in, with all of their workers. */
    public function today(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create site reports');
        $data = $request->validate(['project_id' => ['required', 'integer'], 'engineer_id' => ['required', 'integer']]);
        $this->sender($request, $companyId, (int) $data['project_id'], (int) $data['engineer_id']);

        return $this->successResponse($this->sheet($companyId, (int) $data['project_id'], (int) $data['engineer_id']));
    }

    /** Saves today's report. Workers that were not sent keep their mark. */
    public function store(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create site reports');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'engineer_id' => ['required', 'integer'],
            'work_done' => ['required', 'string', 'max:5000'],
            'workers' => ['present', 'array', 'max:1000'],
            'workers.*.id' => ['required', 'integer', 'distinct'],
            'workers.*.status' => ['required', 'in:present,absent'],
        ]);
        [$projectId, $engineerId] = [(int) $data['project_id'], (int) $data['engineer_id']];
        $this->sender($request, $companyId, $projectId, $engineerId);
        $marks = collect($data['workers'])->pluck('status', 'id');

        DB::transaction(function () use ($request, $companyId, $projectId, $engineerId, $data, $marks) {
            // One save at a time for an engineer, so a day gets one report and a worker is present at one project.
            DB::table('engineers')->where('id', $engineerId)->lockForUpdate()->value('id');
            $today = WorkWeek::today();
            $workers = DB::table('engineer_workers')->where('engineer_id', $engineerId)->whereIn('id', $marks->keys())->get(['id', 'name', 'day_pay'])->keyBy('id');
            abort_if($workers->count() !== $marks->count(), 422, 'A worker does not belong to this engineer.');
            $elsewhere = $this->presentElsewhere($engineerId, $projectId, $today);
            foreach ($marks as $id => $status) {
                abort_if($status === 'present' && isset($elsewhere[$id]), 422, "{$workers[$id]->name} is already present at " . ($elsewhere[$id] ?? '') . ' today.');
            }

            $values = ['work_done' => trim($data['work_done'])];
            $report = DB::table('site_reports')->where(['project_id' => $projectId, 'engineer_id' => $engineerId, 'report_date' => $today])->first();
            if ($report) {
                DB::table('site_reports')->where('id', $report->id)->update($values + ['updated_at' => now()]);
            }
            $reportId = $report->id ?? DB::table('site_reports')->insertGetId($values + ['company_id' => $companyId, 'project_id' => $projectId, 'engineer_id' => $engineerId,
                'report_date' => $today, 'created_at' => now(), 'updated_at' => now()]);
            $old = DB::table('site_report_workers')->where('site_report_id', $reportId)->pluck('status', 'engineer_worker_id');
            $changes = $marks->filter(fn ($status, $id) => ($old[$id] ?? null) !== $status);
            foreach ($changes as $id => $status) {
                DB::table('site_report_workers')->updateOrInsert(['site_report_id' => $reportId, 'engineer_worker_id' => $id],
                    ['status' => $status, 'amount' => $status === 'present' ? $workers[$id]->day_pay : null, 'updated_at' => now()] + (isset($old[$id]) ? [] : ['created_at' => now()]));
            }
            SiteWages::abortIfPaidMore($companyId, $changes->keys()->all());
            $this->audit($companyId, $request, $report ? 'updated' : 'created', 'site_reports', $reportId,
                $report ? ['work_done' => $report->work_done, 'workers' => $old->only($changes->keys())->all()] : [], $values + ['workers' => $changes->all()]);
        });

        return $this->successResponse($this->sheet($companyId, $projectId, $engineerId), 'Site report saved.');
    }

    /** One photo per request, so many photos never exceed the server's upload size limit. */
    public function storeImage(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'create site reports');
        $report = $this->todaysReport($request, $companyId, $id);
        $file = $request->validate(['image' => ['required', 'file', 'mimes:jpeg,png,jpg,gif,webp', 'max:10240']])['image'];
        $folder = "upload/construction/site-reports/{$id}";
        $url = "/{$folder}/" . ($name = Str::uuid() . '.' . $file->extension());
        $title = Str::limit(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME), 177) ?: 'Image';
        $file->move(public_path($folder), $name);

        try {
            $imageId = DB::transaction(function () use ($request, $companyId, $report, $title, $url) {
                DB::table('site_reports')->where('id', $report->id)->lockForUpdate()->value('id');
                abort_if(DB::table('site_report_images')->where('site_report_id', $report->id)->count() >= self::MAX_IMAGES, 422, 'A report can have at most ' . self::MAX_IMAGES . ' photos.');
                $values = ['site_report_id' => $report->id, 'title' => $title, 'image_url' => $url];
                $imageId = DB::table('site_report_images')->insertGetId($values + ['uploaded_by' => $request->user()->id, 'created_at' => now(), 'updated_at' => now()]);
                $this->audit($companyId, $request, 'created', 'site_report_images', $imageId, [], $values);

                return $imageId;
            });
        } catch (\Throwable $error) {
            DeletedRecords::deleteFile($url);
            throw $error;
        }

        return $this->createdResponse(DB::table('site_report_images')->find($imageId, ['id', 'title', 'image_url', 'created_at']), 'Image added.');
    }

    public function destroyImage(Request $request, int $id, int $imageId)
    {
        $companyId = $this->authorizeCompany($request, 'create site reports');
        $this->todaysReport($request, $companyId, $id);
        DB::transaction(function () use ($request, $companyId, $id, $imageId) {
            $image = DB::table('site_report_images')->where('site_report_id', $id)->where('id', $imageId)->lockForUpdate()->first();
            abort_if(! $image, 404, 'Image not found.');
            DeletedRecords::remove($request, 'site_report_images', $image);
            $this->audit($companyId, $request, 'deleted', 'site_report_images', $imageId, (array) $image, $request->only('reason'));
        });

        return $this->noContentResponse('Image deleted.');
    }

    public function destroy(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'delete site reports');
        $engineerId = $this->report($request, $companyId, $id)->engineer_id;
        DB::transaction(function () use ($request, $companyId, $id, $engineerId) {
            DB::table('engineers')->where('id', $engineerId)->lockForUpdate()->value('id');
            $workers = DB::table('site_report_workers')->where('site_report_id', $id)->pluck('engineer_worker_id')->all();
            $report = DB::table('site_reports')->where('id', $id)->lockForUpdate()->first();
            abort_if(! $report, 404, 'Report not found.');
            DeletedRecords::remove($request, 'site_reports', $report);
            SiteWages::abortIfPaidMore($companyId, $workers);
            $this->audit($companyId, $request, 'deleted', 'site_reports', $id, (array) $report, $request->only('reason'));
        });

        return $this->noContentResponse('Site report deleted.');
    }

    private function senders(Request $request, int $companyId): Builder
    {
        return DB::table('project_engineers')->join('projects', 'projects.id', '=', 'project_engineers.project_id')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')
            ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')->where('project_engineers.sends_reports', true)
            ->when($this->ownEngineer($request), fn ($query, $id) => $query->where('engineers.id', $id));
    }

    private function sender(Request $request, int $companyId, ?int $projectId, int $engineerId): void
    {
        abort_unless($this->senders($request, $companyId)->where('engineers.id', $engineerId)->when($projectId, fn ($query) => $query->where('projects.id', $projectId))->exists(),
            404, 'This engineer does not send site reports for this project.');
    }

    private function reports(Request $request, int $companyId): Builder
    {
        return DB::table('site_reports')->join('projects', 'projects.id', '=', 'site_reports.project_id')->join('engineers', 'engineers.id', '=', 'site_reports.engineer_id')
            ->where('site_reports.company_id', $companyId)->when($this->ownEngineer($request), fn ($query, $id) => $query->where('site_reports.engineer_id', $id))
            ->select(['site_reports.id', 'site_reports.project_id', 'projects.name as project', 'site_reports.engineer_id', 'engineers.name as engineer', 'engineers.phone', 'report_date', 'work_done', 'site_reports.updated_at']);
    }

    private function report(Request $request, int $companyId, int $id): object
    {
        $report = $this->reports($request, $companyId)->where('site_reports.id', $id)->first();
        abort_if(! $report, 404, 'Report not found.');

        return $report;
    }

    private function todaysReport(Request $request, int $companyId, int $id): object
    {
        $report = $this->report($request, $companyId, $id);
        abort_if($report->report_date !== WorkWeek::today(), 409, 'A site report can only be changed on its own day.');

        return $report;
    }

    private function details(int $companyId, object $report): array
    {
        return (array) $this->attachWho($companyId, 'site_reports', collect([$report]))->first() + [
            'workers' => DB::table('site_report_workers as mark')->join('engineer_workers as worker', 'worker.id', '=', 'mark.engineer_worker_id')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')
                ->where('site_report_id', $report->id)->orderBy('worker.name')->get(['worker.id', 'worker.name', 'worker.phone', 'department.name as department', 'mark.status']),
            'images' => $this->images($report->id),
        ];
    }

    private function images(?int $reportId)
    {
        return DB::table('site_report_images')->where('site_report_id', $reportId)->orderBy('id')->get(['id', 'title', 'image_url', 'created_at']);
    }

    private function sheet(int $companyId, int $projectId, int $engineerId): array
    {
        $today = WorkWeek::today();
        $report = DB::table('site_reports')->where(['company_id' => $companyId, 'project_id' => $projectId, 'engineer_id' => $engineerId, 'report_date' => $today])->first();
        $marks = DB::table('site_report_workers')->where('site_report_id', $report?->id)->pluck('status', 'engineer_worker_id');
        $elsewhere = $this->presentElsewhere($engineerId, $projectId, $today);

        return [
            'id' => $report?->id,
            'date' => $today,
            'work_done' => $report->work_done ?? '',
            'departments' => SiteWorkerController::departments($companyId),
            'workers' => DB::table('engineer_workers as worker')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')->where('engineer_id', $engineerId)
                ->where(fn ($query) => $query->where('worker.is_active', true)->orWhereIn('worker.id', $marks->keys()))->orderBy('worker.name')->get(['worker.id', 'worker.name', 'worker.phone', 'worker.work_category_id', 'department.name as department'])
                ->each(function ($worker) use ($marks, $elsewhere) {
                    $worker->status = $marks[$worker->id] ?? null;
                    $worker->present_at = $elsewhere[$worker->id] ?? null;
                }),
            'images' => $this->images($report?->id),
        ];
    }

    /** Worker id => name of the other project they are present at that day. */
    private function presentElsewhere(int $engineerId, int $projectId, string $date)
    {
        return DB::table('site_report_workers as mark')->join('site_reports as report', 'report.id', '=', 'mark.site_report_id')->join('projects', 'projects.id', '=', 'report.project_id')
            ->where('report.engineer_id', $engineerId)->where('report.report_date', $date)->where('report.project_id', '!=', $projectId)->where('mark.status', 'present')
            ->pluck('projects.name', 'mark.engineer_worker_id');
    }
}
