<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\LocalTime;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** What each employee earned in a week from attendance, what was paid and what is left. */
class WeeklySalaryController extends Controller
{
    use ApiResponseTrait, GeneratesCodes, WorksOnProjects;

    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view payroll periods');
        $data = $request->validate(['date' => ['nullable', 'date_format:Y-m-d']]);
        $start = WorkWeek::start($data['date'] ?? WorkWeek::today());

        return $this->successResponse([
            'week_start' => $start->toDateString(),
            'week_end' => $start->addDays(6)->toDateString(),
            'days' => $this->days($start),
            'employees' => $this->sheet($companyId, $start)->values(),
        ]);
    }

    public function pay(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'pay payroll');
        $data = $request->validate([
            'week_start' => ['required', 'date_format:Y-m-d'],
            'payment_date' => ['required', 'date'],
            'payment_method_id' => [
                'required', 'integer',
                Rule::exists('payment_methods', 'id')->where('company_id', $companyId)->where('is_active', true)->whereNull('deleted_at'),
            ],
            'reference' => ['nullable', 'string', 'max:120'],
            'employees' => ['required', 'array', 'min:1', 'max:1000'],
            'employees.*.employee_id' => ['required', 'integer', 'distinct'],
            'employees.*.amount' => ['required', 'numeric', 'decimal:0,2', 'gt:0'],
        ], ['payment_method_id.exists' => 'This payment method is not active. Choose another one.']);
        $data['payment_date'] = LocalTime::from($data['payment_date']);
        $start = WorkWeek::start($data['week_start']);
        abort_unless($start->toDateString() === $data['week_start'], 422, 'The week must begin on its first day.');

        $payment = DB::transaction(function () use ($companyId, $data, $start, $request) {
            // Shared with attendance, so the balance cannot change while it is being paid.
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->first();
            $sheet = $this->sheet($companyId, $start);
            foreach ($data['employees'] as $line) {
                $row = $sheet[$line['employee_id']] ?? null;
                abort_if(! $row, 422, 'An employee does not belong to this week.');
                abort_if((float) $line['amount'] > $row['balance'], 409, "{$row['name']} has a balance of " . number_format($row['balance'], 2) . ', so more than that cannot be paid. Refresh the page and try again.');
            }

            $now = now();
            $total = round(collect($data['employees'])->sum('amount'), 2);
            $method = DB::table('payment_methods')->find($data['payment_method_id']);
            $paymentId = DB::table('payments')->insertGetId([
                'company_id' => $companyId,
                'payment_method_id' => $method->id,
                'payment_no' => $this->nextCode($companyId, 'payments', 'payment_no', 'PAY'),
                'payment_date' => $data['payment_date'],
                'amount' => $total,
                'payment_method' => $method->method_type,
                'reference' => $data['reference'] ?? null,
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            foreach ($data['employees'] as $line) {
                $id = DB::table('weekly_salary_payments')->insertGetId([
                    'company_id' => $companyId, 'employee_id' => $line['employee_id'], 'payment_id' => $paymentId,
                    'week_start' => $data['week_start'], 'amount' => $line['amount'], 'paid_by' => $request->user()->id,
                    'created_at' => $now, 'updated_at' => $now,
                ]);
                DB::table('payment_allocations')->insert([
                    'payment_id' => $paymentId, 'target_type' => 'weekly_salary', 'target_id' => $id, 'amount' => $line['amount'],
                    'created_at' => $now, 'updated_at' => $now,
                ]);
                $this->audit($companyId, $request, 'paid', 'weekly_salary_payments', $id, [], ['payment_id' => $paymentId, 'week_start' => $data['week_start']] + $line);
            }

            return DB::table('payments')->find($paymentId);
        });

        return $this->createdResponse($payment, count($data['employees']) === 1 ? 'Salary paid.' : count($data['employees']) . ' salaries paid.');
    }

    /** Keyed by employee id. */
    private function sheet(int $companyId, $start): Collection
    {
        $first = $start->toDateString();
        $marks = fn () => DB::table('attendance_details')->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')->where('attendance.company_id', $companyId);
        $week = $marks()->whereBetween('attendance_date', [$first, $start->addDays(6)->toDateString()])
            ->get(['employee_id', 'attendance_date', 'attendance_details.status', 'amount'])->groupBy('employee_id');

        $payments = fn () => CancelledPayments::leaveOut(DB::table('weekly_salary_payments'))->where('company_id', $companyId)->groupBy('employee_id')->selectRaw('employee_id, SUM(amount) as paid');
        $paid = $payments()->where('week_start', $first)->pluck('paid', 'employee_id');
        $paidBefore = $payments()->where('week_start', '<', $first)->pluck('paid', 'employee_id');
        // Rounded week by week, the same way each of those weeks was shown and paid.
        $weeksBefore = $marks()->where('attendance_date', '<', $first)->where('attendance_details.status', 'present')
            ->selectRaw('employee_id, ROUND(SUM(amount), 2) as earned')->groupBy('employee_id')->groupByRaw('FLOOR(DATEDIFF(attendance_date, ?) / 7)', [$first]);
        $before = DB::query()->fromSub($weeksBefore, 'weeks')->groupBy('employee_id')->selectRaw('employee_id, SUM(earned) as earned')
            ->pluck('earned', 'employee_id')->map(fn ($earned, $id) => round($earned - ($paidBefore[$id] ?? 0), 2))->filter(fn ($left) => $left > 0);

        return DB::table('employees')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->where('employees.company_id', $companyId)
            ->where(fn ($query) => $query->where(fn ($active) => $active->where('employees.status', 'active')->whereNull('employees.deleted_at'))
                ->orWhereIn('employees.id', $week->keys()->merge($before->keys())))
            ->orderBy('employees.first_name')->orderBy('employees.last_name')
            ->get(['employees.id', 'employees.employee_no', 'employees.first_name', 'employees.last_name', 'employees.phone', 'employees.salary_type', 'employees.salary_amount', 'departments.name as department'])
            ->keyBy('id')
            ->map(function ($employee) use ($start, $week, $paid, $before) {
                $rows = $week[$employee->id] ?? collect();
                $present = $rows->where('status', 'present');
                $total = round((float) $present->sum('amount'), 2);
                $settled = (float) ($paid[$employee->id] ?? 0);

                return [
                    'employee_id' => $employee->id,
                    'employee_no' => $employee->employee_no,
                    'name' => trim("{$employee->first_name} {$employee->last_name}"),
                    'phone' => $employee->phone,
                    'department' => $employee->department,
                    'salary_type' => $employee->salary_type,
                    'salary_amount' => $employee->salary_amount,
                    'day_rate' => WorkWeek::dayRate($employee->salary_type, $employee->salary_amount),
                    // Present on any project wins over an absent mark on another one.
                    'days' => collect($this->days($start))->mapWithKeys(fn ($day) => [$day => $present->contains('attendance_date', $day) ? 'present' : ($rows->contains('attendance_date', $day) ? 'absent' : null)]),
                    'present' => $present->count(),
                    'absent' => $rows->where('status', 'absent')->whereNotIn('attendance_date', $present->pluck('attendance_date'))->unique('attendance_date')->count(),
                    'without_salary' => $present->whereNull('amount')->count(),
                    'total' => $total,
                    'paid' => $settled,
                    'balance' => round($total - $settled, 2),
                    'earlier_balance' => $before[$employee->id] ?? 0,
                ];
            });
    }

    private function days($start): array
    {
        return array_map(fn ($day) => $start->addDays($day)->toDateString(), range(0, 6));
    }
}
