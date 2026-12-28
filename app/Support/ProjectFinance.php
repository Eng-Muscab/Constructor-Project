<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/** What a project earned and cost so far, in the project's own currency. */
class ProjectFinance
{
    private const OWED = ['approved', 'partially_paid', 'paid'];

    /** Salaries are kept in US dollars. */
    private const SALARY_CURRENCY = 'USD';

    /** Profit gives away revenue, expenses and salaries, so it is only for those who may see all three. */
    public static function visibleTo($user): bool
    {
        return $user->can('view revenues') && $user->can('view construction expenses') && WorkWeek::salariesVisibleTo($user);
    }

    /** Office costs: approved expenses and salaries that belong to no project, per currency. */
    public static function withoutProject(int $companyId): array
    {
        $costs = DB::table('construction_expenses')->where('company_id', $companyId)->whereNull('project_id')->whereNull('deleted_at')
            ->whereIn('status', self::OWED)->groupBy('currency_code')->selectRaw('currency_code, SUM(amount) as amount')->get()
            ->map(fn ($row) => ['label' => 'Expenses', 'currency_code' => $row->currency_code, 'amount' => round((float) $row->amount, 2)]);
        $salaries = (float) DB::table('payroll_records')->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
            ->where('payroll_periods.company_id', $companyId)->whereNull('payroll_periods.deleted_at')
            ->whereNull('payroll_records.project_id')->whereIn('payroll_records.status', ['approved', 'paid'])->sum('payroll_records.net_amount');
        if ($salaries > 0) {
            $costs->push(['label' => 'Payroll', 'currency_code' => self::SALARY_CURRENCY, 'amount' => round($salaries, 2)]);
        }

        return $costs->all();
    }

    public static function of(object $project): array
    {
        $left = 0;
        // Amounts in another currency cannot be added up, so they are only counted.
        $sum = function ($query, string $amount, string $currency) use ($project, &$left): float {
            $left += (clone $query)->where($currency, '!=', $project->currency_code)->count();

            return round((float) $query->where($currency, $project->currency_code)->sum($amount), 2);
        };
        $expenses = fn (array $statuses) => DB::table('construction_expenses')->where('project_id', $project->id)->whereNull('deleted_at')->whereIn('status', $statuses);

        $received = $sum(DB::table('revenues')->where('project_id', $project->id)->whereNull('deleted_at'), 'amount', 'currency_code');
        // Workers paid per m², material invoices and rentals, all entered in the project's own currency.
        $work = ProjectBudget::work($project->id);
        $costs = [
            'Workers' => $work['workers'],
            'Materials' => $work['materials'],
            'Rentals' => $work['rentals'],
            'Expenses' => $sum($expenses(self::OWED), 'amount', 'currency_code'),
            // Each present day was charged to the project it was worked on.
            'Wages' => self::salaries($project, DB::table('attendance_details')->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
                ->where('attendance.project_id', $project->id)->where('attendance_details.status', 'present'), 'attendance_details.amount', $left),
            'Payroll' => self::salaries($project, DB::table('payroll_records')->where('project_id', $project->id)->whereIn('status', ['approved', 'paid']), 'net_amount', $left),
            'Supplier invoices' => $sum(DB::table('supplier_invoices')->join('purchase_orders', 'purchase_orders.id', '=', 'supplier_invoices.purchase_order_id')
                ->where('purchase_orders.project_id', $project->id)->whereIn('supplier_invoices.status', self::OWED), 'supplier_invoices.total_amount', 'supplier_invoices.currency_code'),
        ];
        $spent = round(array_sum($costs), 2);
        $contract = (float) $project->contract_amount;

        return [
            'currency_code' => $project->currency_code,
            'contract_amount' => $contract,
            'received_amount' => $received,
            'to_receive_amount' => round(max(0, $contract - $received), 2),
            'spent_amount' => $spent,
            'costs' => collect($costs)->filter()->map(fn ($amount, $label) => ['label' => $label, 'amount' => $amount])->values()->all(),
            // Counted in full above; this is what is still owed to them.
            'workers_not_paid_amount' => $work['workers_not_paid'],
            'pending_expenses_amount' => $sum($expenses(['pending']), 'amount', 'currency_code'),
            // Below zero means more was spent than the contract is worth.
            'left_of_contract' => round($contract - $spent, 2),
            'profit_amount' => round($received - $spent, 2),
            'other_currency_count' => $left,
        ];
    }

    private static function salaries(object $project, $query, string $amount, int &$left): float
    {
        if ($project->currency_code !== self::SALARY_CURRENCY) {
            $left += $query->where($amount, '>', 0)->count();

            return 0.0;
        }

        return round((float) $query->sum($amount), 2);
    }
}
