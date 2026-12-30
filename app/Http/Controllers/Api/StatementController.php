<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\LocalTime;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** The account of one customer or one employee: what was charged, what was paid, and the balance after each line. Without an id only the list to choose from is sent. */
class StatementController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    /**
     * A customer is charged the contract of a project from the moment it is registered, and every addition to it on its own date.
     * The charges are read from the projects themselves, so they always match the contract. A project that was paid for
     * before it was typed in is charged on the day of its first payment.
     */
    public function customer(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        $this->authorizeCompany($request, 'view customers');
        $this->authorizeCompany($request, 'view revenues');
        [$id, $from, $to] = $this->filters($request);
        $customers = DB::table('customers')->where('company_id', $companyId)->whereNull('deleted_at')->orderBy('name')->get(['id', 'name', 'customer_code', 'phone']);
        $projectsOf = fn () => DB::table('projects')->where('company_id', $companyId)->whereNull('deleted_at');
        $customer = $customers->firstWhere('id', $id);
        abort_if($id !== null && ! $customer, 404, 'Record not found.');

        $projects = $projectsOf()->where('customer_id', $id)->orderBy('id')->get(['id', 'name', 'reference', 'contract_amount', 'currency_code', 'created_at'])->keyBy('id');
        $additions = DB::table('project_contract_additions')->whereIn('project_id', $projects->keys())->get()->groupBy('project_id');
        $firstPaid = DB::table('revenues')->whereIn('project_id', $projects->keys())->whereNull('deleted_at')->groupBy('project_id')->selectRaw('project_id, MIN(revenue_date) as day')->pluck('day', 'project_id');
        $lines = $projects->flatMap(function ($project) use ($additions, $firstPaid) {
            $added = $additions->get($project->id, collect());
            $line = fn (string $id, ?string $date, string $details, float $amount) => ['id' => $id, 'currency_code' => $project->currency_code, 'date' => $date, 'number' => $project->reference, 'name' => $project->name, 'details' => $details, 'charge' => round($amount, 2), 'paid' => 0.0];

            return [
                $line("project-{$project->id}", collect([LocalTime::ofStamp($project->created_at), $firstPaid[$project->id] ?? null])->filter()->min(), 'Contract', (float) $project->contract_amount - (float) $added->sum('amount')),
                ...$added->map(fn ($addition) => $line("addition-{$addition->id}", $addition->addition_date, 'Added to the contract', (float) $addition->amount)),
            ];
        })->where('charge', '!=', 0)->concat(DB::table('revenues')->leftJoin('payment_methods', 'payment_methods.id', '=', 'revenues.payment_method_id')
            ->whereIn('revenues.project_id', $projects->keys())->whereNull('revenues.deleted_at')
            ->get(['revenues.id', 'revenues.project_id', 'revenues.revenue_no', 'revenues.revenue_date', 'revenues.amount', 'revenues.currency_code', 'payment_methods.name as method'])
            ->map(fn ($receipt) => ['id' => "receipt-{$receipt->id}", 'currency_code' => $receipt->currency_code, 'date' => $receipt->revenue_date, 'number' => $receipt->revenue_no, 'name' => $projects[$receipt->project_id]->name,
                'details' => $receipt->method, 'charge' => 0.0, 'paid' => (float) $receipt->amount]));

        return $this->statement($customers->map(fn ($row) => ['id' => $row->id, 'name' => $row->name, 'hint' => implode(' · ', array_filter([$row->customer_code, $row->phone]))]), $id, $lines, $from, $to);
    }

    /** An employee is charged with each week of days worked and each monthly salary, and paid by the salary payments. */
    public function employee(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        $this->authorizeCompany($request, 'view employees');
        abort_unless(WorkWeek::salariesVisibleTo($request->user()), 403, 'This report shows salaries, so you need the permission to view them.');
        [$id, $from, $to] = $this->filters($request);
        $employees = DB::table('employees')->where('company_id', $companyId)->whereNull('deleted_at')->orderBy('first_name')->orderBy('last_name')->get(['id', 'employee_no', 'first_name', 'last_name', 'phone']);
        $days = fn () => DB::table('attendance_details as mark')->join('attendance', 'attendance.id', '=', 'mark.attendance_id')->where('attendance.company_id', $companyId)->where('mark.status', 'present')->where('mark.amount', '>', 0);
        abort_if($id !== null && ! $employees->contains('id', $id), 404, 'Record not found.');

        // Days before the first chosen date are kept apart from the rest of their week, because they belong to the balance before it.
        $weeks = $days()->where('mark.employee_id', $id)->when($to, fn ($query) => $query->where('attendance.attendance_date', '<=', $to))->orderBy('attendance.attendance_date')
            ->get(['attendance.attendance_date as date', 'mark.amount'])
            ->groupBy(fn ($day) => ($from && $day->date < $from ? 'before-' : 'week-') . WorkWeek::start($day->date)->toDateString())
            ->map(fn (Collection $week, string $key) => ['id' => $key, 'date' => $week->max('date'), 'number' => null, 'name' => 'Days worked',
                'details' => $week->count() . ($week->count() === 1 ? ' day worked' : ' days worked'), 'charge' => round((float) $week->sum('amount'), 2), 'paid' => 0.0])->values();
        $months = DB::table('payroll_records as record')->join('payroll_periods as period', 'period.id', '=', 'record.payroll_period_id')->where('period.company_id', $companyId)->whereNull('period.deleted_at')
            ->where('record.employee_id', $id)->whereIn('record.status', ['approved', 'paid'])->get(['record.id', 'record.net_amount', 'period.name', DB::raw('COALESCE(record.charged_at, period.end_date) as date')])
            ->map(fn ($record) => ['id' => "month-{$record->id}", 'date' => $record->date, 'number' => null, 'name' => 'Monthly salary', 'details' => $record->name, 'charge' => (float) $record->net_amount, 'paid' => 0.0]);
        $paidBy = fn ($query) => CancelledPayments::leaveOut($query)->join('payments', 'payments.id', '=', 'line.payment_id')->leftJoin('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
            ->where('payments.company_id', $companyId)->get(['line.id', 'line.amount', 'payments.payment_no', 'payments.payment_date', 'payment_methods.name as method']);
        $payment = fn (string $kind) => fn ($line) => ['id' => "{$kind}-{$line->id}", 'date' => $line->payment_date, 'number' => $line->payment_no, 'name' => 'Salary paid', 'details' => $line->method, 'charge' => 0.0, 'paid' => (float) $line->amount];
        $lines = $weeks->concat($months)
            ->concat($paidBy(DB::table('weekly_salary_payments as line')->where('line.employee_id', $id))->map($payment('weekly')))
            ->concat($paidBy(DB::table('payroll_payments as line')->join('payroll_records as record', 'record.id', '=', 'line.payroll_record_id')->where('record.employee_id', $id))->map($payment('monthly')))
            ->map(fn ($line) => $line + ['currency_code' => 'USD']);

        return $this->statement($employees->map(fn ($row) => ['id' => $row->id, 'name' => trim("{$row->first_name} {$row->last_name}"), 'hint' => implode(' · ', array_filter([$row->employee_no, $row->phone]))]), $id, $lines, $from, $to);
    }

    /** One account per currency: the balance before the dates, the lines inside them with the balance after each, and the totals. */
    private function statement(Collection $choices, ?int $id, Collection $lines, ?string $from, ?string $to)
    {
        $day = fn (array $line) => substr((string) $line['date'], 0, 10);
        $accounts = $lines->groupBy('currency_code')->sortKeysDesc()->map(function (Collection $lines, string $currency) use ($day, $from, $to) {
            [$before, $rest] = $lines->partition(fn ($line) => $from && $day($line) < $from);
            $balance = $opening = round($before->sum('charge') - $before->sum('paid'), 2);
            // In the same minute a charge comes before its payment: a chosen payment time has no seconds.
            $minute = fn (array $a, array $b) => substr((string) $a['date'], 0, 16) <=> substr((string) $b['date'], 0, 16);
            $rows = $rest->filter(fn ($line) => ! $to || $day($line) <= $to)->sortBy([$minute, ['paid', 'asc'], ['date', 'asc']])->values()->map(function ($line) use (&$balance) {
                $balance = round($balance + $line['charge'] - $line['paid'], 2);

                return $line + ['balance' => $balance];
            });

            return ['currency_code' => $currency, 'opening' => $opening, 'lines' => $rows,
                'charges' => $rows->where('charge', '!=', 0)->groupBy('name')->map(fn ($group, $name) => ['name' => $name, 'amount' => round($group->sum('charge'), 2)])->values(),
                'charged_amount' => round($rows->sum('charge'), 2), 'paid_amount' => round($rows->sum('paid'), 2), 'balance' => $balance];
        })->values();
        $none = ['currency_code' => 'USD', 'opening' => 0, 'lines' => [], 'charges' => [], 'charged_amount' => 0, 'paid_amount' => 0, 'balance' => 0];

        return $this->successResponse(['choices' => $choices->values(), 'selected' => $id === null ? null : $choices->firstWhere('id', $id), 'accounts' => $id === null ? [] : ($accounts->isEmpty() ? [$none] : $accounts)]);
    }

    private function filters(Request $request): array
    {
        $data = $request->validate(['id' => ['nullable', 'integer'], 'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'] + ($request->filled('date_from') ? [2 => 'after_or_equal:date_from'] : [])]);

        return [isset($data['id']) ? (int) $data['id'] : null, $data['date_from'] ?? null, $data['date_to'] ?? null];
    }
}
