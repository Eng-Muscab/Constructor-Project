<?php

namespace App\Support;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * What the site workers of the contract engineers earned and were paid: a row per worker, project and week. The money is the
 * engineer's own: a salary is a payment for the engineer's work on that project, so it is never a cost on top of it.
 */
class SiteWages
{
    /** The first day of the week of a report; 2000-01-01 was a Saturday. */
    private const WEEK = "DATE_SUB(report.report_date, INTERVAL MOD(DATEDIFF(report.report_date, '2000-01-01'), 7) DAY)";

    /** Every mark with its report. */
    public static function marks(int $companyId): Builder
    {
        return DB::table('site_report_workers as mark')->join('site_reports as report', 'report.id', '=', 'mark.site_report_id')->where('report.company_id', $companyId);
    }

    /** Earned, paid and left: "worker|project|week" => row. Without a project, of all of them. */
    public static function weeks(int $companyId, ?int $projectId = null, ?int $engineerId = null): Collection
    {
        $rows = self::marks($companyId)->where('mark.status', 'present')
            ->when($projectId, fn ($query) => $query->where('report.project_id', $projectId))->when($engineerId, fn ($query) => $query->where('report.engineer_id', $engineerId))
            ->groupBy('mark.engineer_worker_id', 'report.project_id', 'report.engineer_id', DB::raw(self::WEEK))
            ->selectRaw('mark.engineer_worker_id as worker_id, report.project_id, report.engineer_id, ' . self::WEEK . ' as week_start, COALESCE(SUM(mark.amount), 0) as earned')->get();
        $paid = CancelledPayments::leaveOut(DB::table('site_worker_payments'))->where('company_id', $companyId)->when($projectId, fn ($query) => $query->where('project_id', $projectId))
            ->groupBy('engineer_worker_id', 'project_id', 'week_start')->selectRaw("CONCAT_WS('|', engineer_worker_id, project_id, week_start) as week, SUM(amount) as paid")->pluck('paid', 'week');

        return $rows->each(function ($row) use ($paid) {
            $row->earned = round((float) $row->earned, 2);
            $row->paid = round((float) ($paid[self::key($row)] ?? 0), 2);
            $row->balance = round($row->earned - $row->paid, 2);
        })->keyBy(fn ($row) => self::key($row));
    }

    public static function key(object $row): string
    {
        return "{$row->worker_id}|{$row->project_id}|{$row->week_start}";
    }

    /** Call after a day or a daily pay was changed: a week cannot be worth less than what was already paid for it. */
    public static function abortIfPaidMore(int $companyId, array $workerIds): void
    {
        $earned = self::weeks($companyId);
        $paid = CancelledPayments::leaveOut(DB::table('site_worker_payments'))->join('engineer_workers', 'engineer_workers.id', '=', 'site_worker_payments.engineer_worker_id')
            ->where('site_worker_payments.company_id', $companyId)->whereIn('engineer_worker_id', $workerIds)->groupBy('engineer_worker_id', 'engineer_workers.name', 'project_id', 'week_start')
            ->selectRaw('engineer_worker_id as worker_id, engineer_workers.name, project_id, week_start, SUM(amount) as paid')->get();
        foreach ($paid as $row) {
            abort_if(round((float) $row->paid, 2) > ($earned[self::key($row)]->earned ?? 0), 409, "{$row->name} was already paid " . number_format((float) $row->paid, 2)
                . ' for this week, so the days cannot be worth less than that. Cancel the payment first.');
        }
    }

    /** The engineer's work lines of a project with what is left to pay of each: id => left. */
    public static function engineerLines(int $projectId, int $engineerId): Collection
    {
        $lines = DB::table('project_items')->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')->where('project_sections.project_id', $projectId)
            ->where('project_items.engineer_id', $engineerId)->where('project_items.type', 'labour')->whereNotNull('project_items.parent_id')->orderBy('project_items.id')->pluck('project_items.planned_amount', 'project_items.id');
        $paid = ProjectPayments::paid(ProjectPayments::WORK, $lines->keys());

        return $lines->map(fn ($total, $id) => round((float) $total - (float) ($paid[$id] ?? 0), 2));
    }

    /** What the engineer's workers still have to get of the engineer's money on a project. */
    public static function owed(int $companyId, int $projectId, int $engineerId): float
    {
        return round(self::weeks($companyId, $projectId, $engineerId)->sum(fn ($row) => max(0, $row->balance)), 2);
    }
}
