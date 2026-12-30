<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\MoneyReport;
use App\Support\ProjectFinance;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Reports for the manager. Each takes date_from and date_to, one day or a range; without them it covers everything.
 * Every figure is added up from saved records; nothing is estimated.
 */
class ReportController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    /** Income, every kind of cost and what is left, in total and per month (per year when there are more than 12 months). */
    public function profitLoss(Request $request)
    {
        [$companyId, $from, $to] = $this->moneyReport($request);
        $project = $request->validate(['project_id' => ['nullable', 'regex:/^(none|\d+)$/']])['project_id'] ?? null;
        if ($project !== null && $project !== 'none') {
            $this->project($companyId, (int) $project);
        }
        $rows = MoneyReport::rows($companyId, $from, $to)
            ->when($project === 'none', fn ($query) => $query->whereNull('project_id'))
            ->when($project !== null && $project !== 'none', fn ($query) => $query->where('project_id', (int) $project))
            ->groupBy('currency_code', 'kind', 'category_id', 'month')
            ->selectRaw("currency_code, kind, category_id, COALESCE(DATE_FORMAT(day, '%Y-%m'), '') as month, SUM(amount) as amount")->havingRaw('SUM(amount) <> 0')->get();
        if ($rows->pluck('month')->unique()->count() > 12) {
            $rows->each(fn ($row) => $row->month = substr((string) $row->month, 0, 4));
        }
        $categories = DB::table('expense_categories')->whereIn('id', $rows->pluck('category_id')->filter())->pluck('name', 'id');
        $kinds = array_flip(array_keys(MoneyReport::LABELS));
        $sums = fn (Collection $rows) => ['amount' => round((float) $rows->sum('amount'), 2), 'periods' => (object) $rows->groupBy('month')->map(fn ($month) => round((float) $month->sum('amount'), 2))->all()];

        $statements = $rows->groupBy('currency_code')->map(function (Collection $rows, string $currency) use ($categories, $kinds, $sums) {
            $lines = $rows->sortBy(fn ($row) => $kinds[$row->kind])->groupBy(fn ($row) => $row->kind . '|' . ($row->kind === 'expense' ? $categories[$row->category_id] ?? 'Other Expenses' : ''))
                ->map(fn (Collection $line, string $key) => ['kind' => $line[0]->kind, 'label' => explode('|', $key, 2)[1] ?: MoneyReport::LABELS[$line[0]->kind]] + $sums($line))->values();
            [$income, $costs] = $rows->partition(fn ($row) => $row->kind === 'revenue');
            $profit = $income->concat($costs->map(fn ($row) => (object) ['month' => $row->month, 'amount' => -$row->amount]));

            return ['currency_code' => $currency, 'lines' => $lines, 'income' => $sums($income), 'costs' => $sums($costs), 'profit' => $sums($profit)];
        })->sortKeysDesc()->values();

        return $this->successResponse([
            'periods' => $rows->pluck('month')->unique()->sort()->values(),
            'statements' => $statements,
            'contracts' => $project === 'none' ? [] : $this->contracts($companyId, $project === null ? null : (int) $project),
            'projects' => DB::table('projects')->where('company_id', $companyId)->whereNull('deleted_at')->orderBy('name')->get(['id', 'name']),
        ]);
    }

    /**
     * The contracts per currency until today: customers pay in parts, so this shows what came in and what is left.
     * The result is what stays when the rest is paid too, after every cost so far.
     */
    private function contracts(int $companyId, ?int $projectId): Collection
    {
        $money = MoneyReport::rows($companyId)->when($projectId, fn ($query) => $query->where('project_id', $projectId))->groupBy('project_id', 'currency_code')
            ->selectRaw("project_id, currency_code, SUM(IF(kind = 'revenue', amount, 0)) as received, SUM(IF(kind = 'revenue', 0, amount)) as spent")->get()->groupBy('currency_code');

        return DB::table('projects')->where('company_id', $companyId)->whereNull('deleted_at')->when($projectId, fn ($query) => $query->where('id', $projectId))
            ->get(['id', 'currency_code', 'contract_amount'])->groupBy('currency_code')->map(function (Collection $projects, string $currency) use ($money) {
                $rows = $money->get($currency, collect());
                $received = $rows->pluck('received', 'project_id');
                // A customer who paid too much does not lower what another one still has to pay.
                $left = $projects->sum(fn ($project) => max(0, (float) $project->contract_amount - (float) ($received[$project->id] ?? 0)));

                return ['currency_code' => $currency, 'contract_amount' => round((float) $projects->sum('contract_amount'), 2),
                    'received_amount' => round((float) $projects->sum(fn ($project) => (float) ($received[$project->id] ?? 0)), 2), 'left_amount' => round($left, 2),
                    'result_amount' => round((float) $rows->sum('received') + $left - (float) $rows->sum('spent'), 2)];
            })->sortKeysDesc()->values();
    }

    /** What each project brought in, what it cost and what is left, and the company's costs that belong to no project. */
    public function projects(Request $request)
    {
        [$companyId, $from, $to] = $this->moneyReport($request);
        $sums = MoneyReport::rows($companyId, $from, $to)->groupBy('project_id', 'currency_code', 'kind')
            ->selectRaw('project_id, currency_code, kind, SUM(amount) as amount')->get()->groupBy(fn ($row) => $row->project_id ?? 0);
        // What is left of the contract does not depend on the chosen dates.
        $ever = $from || $to ? MoneyReport::rows($companyId)->whereNotNull('project_id')->groupBy('project_id', 'currency_code')
            ->selectRaw("project_id, currency_code, SUM(IF(kind = 'revenue', amount, 0)) as received, SUM(IF(kind = 'revenue', 0, amount)) as spent")->get()->groupBy('project_id') : null;
        $figures = function (Collection $rows): array {
            $of = fn (string ...$kinds) => round((float) $rows->whereIn('kind', $kinds)->sum('amount'), 2);
            $spent = round((float) $rows->where('kind', '!=', 'revenue')->sum('amount'), 2);

            return ['received_amount' => $of('revenue'), 'workers' => $of('worker'), 'materials' => $of('material', 'supplier'), 'rentals' => $of('rental'), 'expenses' => $of('expense'),
                'salaries' => $of('wage', 'payroll'), 'spent_amount' => $spent, 'profit_amount' => round($of('revenue') - $spent, 2)];
        };

        return $this->successResponse([
            'projects' => DB::table('projects')->leftJoin('users', 'users.id', '=', 'projects.manager_user_id')->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')->orderByDesc('projects.id')
                ->get(['projects.id', 'projects.reference', 'projects.name', 'projects.status', 'projects.client_name', 'projects.currency_code', 'projects.contract_amount', 'users.name as manager'])
                ->map(function ($project) use ($sums, $figures, $ever) {
                    [$same, $other] = $sums->get($project->id, collect())->partition(fn ($row) => $row->currency_code === $project->currency_code);

                    $now = $figures($same);
                    $total = $ever?->get($project->id)?->firstWhere('currency_code', $project->currency_code);

                    return ['contract_amount' => (float) $project->contract_amount, 'other_currency' => $other->isNotEmpty(),
                        'to_receive_amount' => round(max(0, (float) $project->contract_amount - ($ever ? (float) ($total->received ?? 0) : $now['received_amount'])), 2),
                        'spent_ever_amount' => round($ever ? (float) ($total->spent ?? 0) : $now['spent_amount'], 2)] + (array) $project + $now;
                }),
            'company_costs' => $sums->get(0, collect())->groupBy('currency_code')->map(fn ($rows, $currency) => ['currency_code' => $currency] + $figures($rows))->values(),
        ]);
    }

    /** What each customer agreed to, paid in the dates and still has to pay, with every payment. */
    public function customers(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        $this->authorizeCompany($request, 'view customers');
        $this->authorizeCompany($request, 'view revenues');
        [$from, $to] = $this->dates($request);
        $projects = DB::table('projects')->leftJoin('customers', 'customers.id', '=', 'projects.customer_id')->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')
            ->orderBy('projects.name')->get(['projects.id', 'projects.name', 'projects.customer_id', 'projects.currency_code', 'projects.contract_amount', 'customers.customer_code', 'customers.phone', DB::raw('COALESCE(customers.name, projects.client_name) as customer')])
            ->filter(fn ($project) => $project->customer !== null && $project->customer !== '');
        $payments = DB::table('revenues')->leftJoin('payment_methods', 'payment_methods.id', '=', 'revenues.payment_method_id')->where('revenues.company_id', $companyId)->whereNull('revenues.deleted_at')
            ->whereIn('revenues.project_id', $projects->pluck('id'))->orderByDesc('revenues.revenue_date')->orderByDesc('revenues.id')
            ->get(['revenues.id', 'revenues.revenue_no', 'revenues.project_id', 'revenues.amount', 'revenues.currency_code', 'revenues.revenue_date', 'payment_methods.name as method'])->groupBy('project_id');

        $rows = $projects->groupBy(fn ($project) => ($project->customer_id ?? "name-{$project->customer}") . '|' . $project->currency_code)->map(function (Collection $projects, string $key) use ($payments, $from, $to) {
            $first = $projects->first();
            // Money in another currency than the contract cannot be taken off it.
            $all = $projects->flatMap(fn ($project) => $payments->get($project->id, collect())->where('currency_code', $project->currency_code)->map(fn ($payment) => (object) ((array) $payment + ['project' => $project->name])));
            $paid = $all->groupBy('project_id')->map->sum('amount');
            $inDates = $all->filter(fn ($payment) => (! $from || substr($payment->revenue_date, 0, 10) >= $from) && (! $to || substr($payment->revenue_date, 0, 10) <= $to))->sortByDesc('revenue_date')->values();

            return [
                'key' => $key, 'customer_id' => $first->customer_id, 'customer' => $first->customer, 'customer_code' => $first->customer_code, 'phone' => $first->phone, 'currency_code' => $first->currency_code,
                'projects' => $projects->pluck('name')->values(),
                'project_rows' => $projects->map(fn ($project) => ['id' => $project->id, 'name' => $project->name, 'contract_amount' => (float) $project->contract_amount,
                    'paid_amount' => round((float) $inDates->where('project_id', $project->id)->sum('amount'), 2),
                    'balance' => round(max(0, (float) $project->contract_amount - (float) ($paid[$project->id] ?? 0)), 2)])->values(),
                'contract_amount' => round((float) $projects->sum('contract_amount'), 2),
                'paid_amount' => round((float) $inDates->sum('amount'), 2),
                'balance' => round($projects->sum(fn ($project) => max(0, (float) $project->contract_amount - (float) ($paid[$project->id] ?? 0))), 2),
                'last_payment' => $all->max('revenue_date'),
                'other_currency' => $projects->contains(fn ($project) => $payments->get($project->id, collect())->where('currency_code', '!=', $project->currency_code)->isNotEmpty()),
                'payments' => $inDates->map(fn ($payment) => ['id' => $payment->id, 'revenue_no' => $payment->revenue_no, 'project' => $payment->project, 'date' => $payment->revenue_date, 'method' => $payment->method, 'amount' => (float) $payment->amount]),
            ];
        });

        return $this->successResponse(['customers' => $rows->sortByDesc('balance')->values()]);
    }

    /** Days worked and missed, and for those who may see salaries what was earned, paid and is still owed. */
    public function employees(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        $this->authorizeCompany($request, 'view employees');
        [$from, $to] = $this->dates($request);
        $between = fn ($query, $column) => $query->when($from, fn ($query) => $query->whereDate($column, '>=', $from))->when($to, fn ($query) => $query->whereDate($column, '<=', $to));
        $marks = $between(DB::table('attendance_details as mark')->join('attendance', 'attendance.id', '=', 'mark.attendance_id')->leftJoin('projects', 'projects.id', '=', 'attendance.project_id')
            ->where('attendance.company_id', $companyId), 'attendance.attendance_date')
            ->get(['mark.employee_id', 'mark.status', 'mark.amount', 'attendance.attendance_date', 'projects.name as project'])->groupBy('employee_id');
        $seesSalaries = WorkWeek::salariesVisibleTo($request->user());
        $charged = $paid = $owed = collect();
        if ($seesSalaries) {
            $charged = $between(DB::table('payroll_records as record')->join('payroll_periods as period', 'period.id', '=', 'record.payroll_period_id')->where('period.company_id', $companyId)
                ->whereNull('period.deleted_at')->whereIn('record.status', ['approved', 'paid']), DB::raw('COALESCE(record.charged_at, period.end_date)'))
                ->groupBy('record.employee_id')->selectRaw('record.employee_id, SUM(record.net_amount) as amount')->pluck('amount', 'employee_id');
            $weekly = CancelledPayments::leaveOut(DB::table('weekly_salary_payments as line'))->join('payments', 'payments.id', '=', 'line.payment_id')->where('line.company_id', $companyId)
                ->selectRaw('line.employee_id, line.amount, payments.payment_date');
            $monthly = CancelledPayments::leaveOut(DB::table('payroll_payments as line'))->join('payments', 'payments.id', '=', 'line.payment_id')->join('payroll_records as record', 'record.id', '=', 'line.payroll_record_id')
                ->where('payments.company_id', $companyId)->selectRaw('record.employee_id, line.amount, payments.payment_date');
            $paid = $between(DB::query()->fromSub($weekly->unionAll($monthly), 'paid'), 'payment_date')->groupBy('employee_id')->selectRaw('employee_id, SUM(amount) as amount')->pluck('amount', 'employee_id');
            $owed = MoneyReport::salaries($companyId)->groupBy('employee_id')->map(fn ($rows) => round($rows->sum('balance'), 2));
        }

        $employees = $this->people($companyId)->map(function ($employee) use ($marks, $charged, $paid, $owed, $seesSalaries) {
            $days = $marks->get($employee->id, collect());
            $present = $days->where('status', 'present');

            if (! $seesSalaries) {
                unset($employee->salary_type, $employee->salary_amount);
            }

            return (array) $employee + [
                'days_worked' => $present->unique('attendance_date')->count(),
                // Present on any project wins over an absent mark on another one.
                'days_absent' => $days->where('status', 'absent')->whereNotIn('attendance_date', $present->pluck('attendance_date'))->unique('attendance_date')->count(),
                'projects' => $present->pluck('project')->filter()->unique()->values(),
                'earned' => $seesSalaries ? round((float) $present->sum('amount') + (float) ($charged[$employee->id] ?? 0), 2) : null,
                'paid' => $seesSalaries ? round((float) ($paid[$employee->id] ?? 0), 2) : null,
                'owed_now' => $seesSalaries ? $owed[$employee->id] ?? 0 : null,
            ];
        });

        return $this->successResponse(['salaries_visible' => $seesSalaries, 'employees' => $employees->values()]);
    }

    /** Every weekly and monthly salary: earned, paid and left. */
    public function payroll(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        abort_unless(WorkWeek::salariesVisibleTo($request->user()), 403, 'This report shows salaries, so you need the permission to view them.');
        [$from, $to] = $this->dates($request);
        $people = $this->people($companyId, true)->keyBy('id');

        return $this->successResponse(['salaries' => MoneyReport::salaries($companyId, $from, $to)->map(fn ($row) => (array) $row + [
            'employee_no' => $people[$row->employee_id]->employee_no ?? null,
            'name' => $people[$row->employee_id]->name ?? '',
            'department' => $people[$row->employee_id]->department ?? null,
        ])]);
    }

    private function people(int $companyId, bool $deleted = false): Collection
    {
        return DB::table('employees')->leftJoin('departments', 'departments.id', '=', 'employees.department_id')->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('employees.company_id', $companyId)->when(! $deleted, fn ($query) => $query->whereNull('employees.deleted_at'))
            ->orderBy('employees.first_name')->orderBy('employees.last_name')
            ->selectRaw("employees.id, employees.employee_no, TRIM(CONCAT(employees.first_name, ' ', employees.last_name)) as name, departments.name as department, positions.title as title, employees.status, employees.salary_type, employees.salary_amount")->get();
    }

    /** Profit gives away revenue, expenses and salaries, so it needs the permission for all three. */
    private function moneyReport(Request $request): array
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        abort_unless(ProjectFinance::visibleTo($request->user()), 403, 'This report shows receipts, expenses and salaries, so you need the permission to view all three.');

        return [$companyId, ...$this->dates($request)];
    }

    private function dates(Request $request): array
    {
        $data = $request->validate(['date_from' => ['nullable', 'date_format:Y-m-d'], 'date_to' => ['nullable', 'date_format:Y-m-d'] + ($request->filled('date_from') ? [2 => 'after_or_equal:date_from'] : [])]);

        return [$data['date_from'] ?? null, $data['date_to'] ?? null];
    }
}
