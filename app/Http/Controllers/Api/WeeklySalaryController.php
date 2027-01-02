<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use App\Http\Controllers\Api\Concerns\KnowsEngineers;
use App\Http\Controllers\Api\Concerns\TakesPayments;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\ProjectPayments;
use App\Support\SiteWages;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** What each site worker earned in a week from attendance, what was paid and what is left. The office pays it out of the engineer's money on that project. */
class WeeklySalaryController extends Controller
{
    use ApiResponseTrait, GeneratesCodes, KnowsEngineers, TakesPayments, WorksOnProjects;

    public function index(Request $request)
    {
        $companyId = $this->office($request, 'view payroll periods');
        $data = $request->validate(['date' => ['nullable', 'date_format:Y-m-d']]);
        $start = WorkWeek::start($data['date'] ?? WorkWeek::today());
        $rows = $this->sheet($companyId, $start);

        return $this->successResponse([
            'week_start' => $start->toDateString(),
            'week_end' => $start->addDays(6)->toDateString(),
            'days' => $this->days($start),
            'workers' => $rows->values(),
            // What is left of each engineer's money, which these salaries are paid from.
            'engineers' => $rows->unique(fn ($row) => "{$row['project_id']}|{$row['engineer_id']}")->map(fn ($row) => [
                'project_id' => $row['project_id'], 'engineer_id' => $row['engineer_id'], 'left' => round(SiteWages::engineerLines($row['project_id'], $row['engineer_id'])->sum(), 2),
            ])->values(),
        ]);
    }

    public function pay(Request $request)
    {
        $companyId = $this->office($request, 'pay payroll');
        [$data, $method] = $this->paymentFields($request, $companyId, [
            'week_start' => ['required', 'date_format:Y-m-d'],
            'workers' => ['required', 'array', 'min:1', 'max:1000'],
            'workers.*.worker_id' => ['required', 'integer'],
            'workers.*.project_id' => ['required', 'integer'],
            'workers.*.amount' => ['required', 'numeric', 'decimal:0,2', 'gt:0'],
        ]);
        $start = WorkWeek::start($data['week_start']);
        abort_unless($start->toDateString() === $data['week_start'], 422, 'The week must begin on its first day.');
        $lines = collect($data['workers']);
        abort_if($lines->unique(fn ($line) => "{$line['worker_id']}|{$line['project_id']}")->count() !== $lines->count(), 422, 'A worker is in the list twice.');

        $payments = DB::transaction(function () use ($companyId, $data, $method, $start, $lines, $request) {
            // First the engineers, as their reports do, then the projects, as every other payment does.
            DB::table('engineers')->where('company_id', $companyId)->whereIn('id', DB::table('engineer_workers')->whereIn('id', $lines->pluck('worker_id'))->pluck('engineer_id'))->orderBy('id')->lockForUpdate()->get('id');
            $projects = DB::table('projects')->where('company_id', $companyId)->whereIn('id', $lines->pluck('project_id'))->orderBy('id')->lockForUpdate()->get(['id', 'name', 'currency_code'])->keyBy('id');
            $sheet = $this->sheet($companyId, $start);
            foreach ($lines as $line) {
                $row = $sheet["{$line['worker_id']}|{$line['project_id']}"] ?? null;
                abort_if(! $row, 422, 'A worker does not belong to this week.');
                abort_if(round((float) $line['amount'], 2) > $row['balance'], 409, "{$row['name']} has a balance of " . number_format($row['balance'], 2) . ', so more than that cannot be paid. Refresh the page and try again.');
            }

            // One payment per engineer and project, because it comes out of that engineer's money there.
            return $lines->groupBy(fn ($line) => "{$line['project_id']}|" . $sheet["{$line['worker_id']}|{$line['project_id']}"]['engineer_id'])
                ->map(function (Collection $own) use ($companyId, $data, $method, $sheet, $projects, $request) {
                    $row = $sheet["{$own[0]['worker_id']}|{$own[0]['project_id']}"];
                    $project = $projects[$row['project_id']];
                    abort_if($project->currency_code !== 'USD', 422, "{$project->name} is not in US dollars, but a daily pay is, so its workers cannot be paid here.");
                    $total = round($own->sum(fn ($line) => (float) $line['amount']), 2);
                    $left = SiteWages::engineerLines($row['project_id'], $row['engineer_id'])->filter(fn ($amount) => $amount > 0);
                    abort_if($total > round($left->sum(), 2), 409, "Salaries are paid from the engineer's money. {$row['engineer']} has " . number_format($left->sum(), 2) . " left on {$project->name}, and these salaries are "
                        . number_format($total, 2) . ". Add the engineer's work in the project first, or pay less.");

                    $split = collect();
                    $rest = $total;
                    foreach ($left as $item => $amount) {
                        if ($rest <= 0) {
                            break;
                        }
                        $split[$item] = min($rest, $amount);
                        $rest = round($rest - $split[$item], 2);
                    }
                    $paymentId = $this->postPayment($request, $companyId, ['amount' => $total] + $data, $method, $project->currency_code, ProjectPayments::WORK, $split->all());
                    $split->keys()->each(fn ($item) => ProjectPayments::matchWork($item));
                    foreach ($own as $line) {
                        $id = DB::table('site_worker_payments')->insertGetId([
                            'company_id' => $companyId, 'engineer_worker_id' => $line['worker_id'], 'project_id' => $line['project_id'], 'payment_id' => $paymentId,
                            'week_start' => $data['week_start'], 'amount' => $line['amount'], 'created_at' => now(), 'updated_at' => now(),
                        ]);
                        $this->audit($companyId, $request, 'paid', 'site_worker_payments', $id, [], ['payment_id' => $paymentId, 'week_start' => $data['week_start']] + $line);
                    }

                    return $paymentId;
                })->values();
        });

        return $this->createdResponse(DB::table('payments')->whereIn('id', $payments)->orderBy('id')->get(), $lines->count() === 1 ? 'Salary paid.' : $lines->count() . ' salaries paid.');
    }

    /** An engineer's account never sees what the workers are paid. */
    private function office(Request $request, string $permission): int
    {
        abort_unless($request->user()?->can($permission), 403, \App\Support\Permissions::needed($permission));
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1 || $this->ownEngineer($request) !== null, 403, 'Only the office sees and pays the salaries of the site workers.');

        return $companyId;
    }

    /** Everyone who was marked in the week or is still owed from before it: "worker|project" => row. */
    private function sheet(int $companyId, $start): Collection
    {
        $first = $start->toDateString();
        $week = SiteWages::marks($companyId)->whereBetween('report.report_date', [$first, $start->addDays(6)->toDateString()])
            ->get(['mark.engineer_worker_id as worker_id', 'report.project_id', 'report.engineer_id', 'report.report_date', 'mark.status', 'mark.amount'])->groupBy(fn ($mark) => "{$mark->worker_id}|{$mark->project_id}");
        $weeks = SiteWages::weeks($companyId);
        $before = $weeks->filter(fn ($row) => $row->week_start < $first && $row->balance > 0)->groupBy(fn ($row) => "{$row->worker_id}|{$row->project_id}");
        $people = DB::table('engineer_workers as worker')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')->where('worker.company_id', $companyId)
            ->get(['worker.id', 'worker.name', 'worker.phone', 'worker.day_pay', 'department.name as department'])->keyBy('id');
        $projects = DB::table('projects')->where('company_id', $companyId)->pluck('name', 'id');
        $engineers = DB::table('engineers')->where('company_id', $companyId)->pluck('name', 'id');

        return $week->keys()->merge($before->keys())->unique()->mapWithKeys(function (string $key) use ($week, $weeks, $before, $people, $projects, $engineers, $start, $first) {
            [$workerId, $projectId] = array_map('intval', explode('|', $key));
            $marks = $week[$key] ?? collect();
            $own = $weeks["{$key}|{$first}"] ?? null;
            $status = $marks->pluck('status', 'report_date');
            $engineerId = (int) ($marks->first() ?? $before[$key]->first())->engineer_id;

            return [$key => [
                'worker_id' => $workerId,
                'project_id' => $projectId,
                'engineer_id' => $engineerId,
                'name' => $people[$workerId]->name,
                'phone' => $people[$workerId]->phone,
                'department' => $people[$workerId]->department,
                'project' => $projects[$projectId],
                'engineer' => $engineers[$engineerId],
                'day_pay' => $people[$workerId]->day_pay,
                'days' => collect($this->days($start))->mapWithKeys(fn ($day) => [$day => $status[$day] ?? null]),
                'present' => $marks->where('status', 'present')->count(),
                'absent' => $marks->where('status', 'absent')->count(),
                'without_pay' => $marks->where('status', 'present')->whereNull('amount')->count(),
                'total' => $own->earned ?? 0,
                'paid' => $own->paid ?? 0,
                'balance' => $own->balance ?? 0,
                'earlier_balance' => round(($before[$key] ?? collect())->sum('balance'), 2),
            ]];
        })->sortBy([['name', 'asc'], ['project', 'asc']]);
    }

    private function days($start): array
    {
        return array_map(fn ($day) => $start->addDays($day)->toDateString(), range(0, 6));
    }
}
