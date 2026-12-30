<?php

namespace App\Support;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Every amount a company earned or was charged, each with its day, so reports can be limited to any dates.
 * It counts the same records as ProjectFinance: expenses, workers, material invoices, rentals and salaries.
 */
class MoneyReport
{
    private const OWED = ['approved', 'partially_paid', 'paid'];

    public const LABELS = ['revenue' => 'Receipts', 'worker' => "Engineers' work", 'material' => 'Materials', 'rental' => 'Rentals',
        'expense' => 'Expenses', 'wage' => 'Wages', 'payroll' => 'Payroll', 'supplier' => 'Supplier invoices'];

    /** Rows of kind, project_id, category_id, day, currency_code and amount. Days are in the company's own time; without a date of its own a record counts on the day it was entered. */
    public static function rows(int $companyId, ?string $from = null, ?string $to = null): Builder
    {
        $minutes = now(config('construction.timezone'))->utcOffset();
        $local = fn (string $stamp) => "DATE(DATE_ADD({$stamp}, INTERVAL {$minutes} MINUTE))";
        $entered = $local('COALESCE(item.created_at, project.created_at)');
        $items = fn (string $type) => DB::table('project_items as item')->join('project_sections as section', 'section.id', '=', 'item.project_section_id')
            ->join('projects as project', 'project.id', '=', 'section.project_id')->where('project.company_id', $companyId)->whereNull('project.deleted_at')->where('item.type', $type);
        $columns = fn (string $kind, string $project, string $day, string $currency, string $amount, string $category = 'NULL') => "'{$kind}' as kind, {$project} as project_id, {$category} as category_id, {$day} as day, {$currency} as currency_code, {$amount} as amount";

        $all = DB::table('revenues')->where('company_id', $companyId)->whereNull('deleted_at')->selectRaw($columns('revenue', 'project_id', 'DATE(revenue_date)', 'currency_code', 'amount'))
            ->unionAll($items('labour')->selectRaw($columns('worker', 'project.id', $entered, 'project.currency_code', 'item.planned_amount')))
            ->unionAll($items('rental')->selectRaw($columns('rental', 'project.id', "COALESCE(item.start_date, {$entered})", 'project.currency_code', 'item.planned_amount')))
            ->unionAll($items('material')->whereNotNull('item.invoice_no')
                ->leftJoin('project_material_invoices as invoice', fn ($join) => $join->on('invoice.part_id', '=', 'item.parent_id')->on('invoice.invoice_no', '=', 'item.invoice_no'))
                ->selectRaw($columns('material', 'project.id', "COALESCE(invoice.invoice_date, {$entered})", 'project.currency_code', 'item.planned_amount')))
            // Tax and discount of the invoices that still have rows.
            ->unionAll($items('material')->join('project_material_invoices as invoice', 'invoice.part_id', '=', 'item.id')
                ->whereExists(fn ($rows) => $rows->from('project_items as line')->whereColumn('line.parent_id', 'invoice.part_id')->whereColumn('line.invoice_no', 'invoice.invoice_no'))
                ->selectRaw($columns('material', 'project.id', "COALESCE(invoice.invoice_date, {$entered})", 'project.currency_code', 'invoice.tax - invoice.discount')))
            ->unionAll(DB::table('construction_expenses')->where('company_id', $companyId)->whereNull('deleted_at')->whereIn('status', ProjectBudget::COUNTED_EXPENSES)
                ->selectRaw($columns('expense', 'project_id', 'DATE(expense_date)', 'currency_code', 'amount', 'expense_category_id')))
            ->unionAll(DB::table('attendance_details as mark')->join('attendance', 'attendance.id', '=', 'mark.attendance_id')->where('attendance.company_id', $companyId)
                ->where('mark.status', 'present')->where('mark.amount', '>', 0)->selectRaw($columns('wage', 'attendance.project_id', 'attendance.attendance_date', "'USD'", 'mark.amount')))
            ->unionAll(DB::table('payroll_records as record')->join('payroll_periods as period', 'period.id', '=', 'record.payroll_period_id')->where('period.company_id', $companyId)
                ->whereNull('period.deleted_at')->whereIn('record.status', ['approved', 'paid'])
                ->selectRaw($columns('payroll', 'record.project_id', 'DATE(COALESCE(record.charged_at, period.end_date))', "'USD'", 'record.net_amount')))
            ->unionAll(DB::table('supplier_invoices as bill')->join('purchase_orders as purchase', 'purchase.id', '=', 'bill.purchase_order_id')->where('bill.company_id', $companyId)
                ->whereIn('bill.status', self::OWED)->selectRaw($columns('supplier', 'purchase.project_id', 'DATE(bill.invoice_date)', 'bill.currency_code', 'bill.total_amount')));

        return DB::query()->fromSub($all, 'money')
            ->when($from, fn ($query) => $query->where('day', '>=', $from))
            ->when($to, fn ($query) => $query->where('day', '<=', $to));
    }

    /**
     * What each employee earned and was paid: a row per week of attendance and per monthly salary charge. A week or month with
     * any day inside the dates is included whole, because that is how it is paid.
     */
    public static function salaries(int $companyId, ?string $from = null, ?string $to = null): Collection
    {
        // 2000-01-01 was a Saturday, the first day of the working week.
        $week = "DATE_SUB(attendance.attendance_date, INTERVAL MOD(DATEDIFF(attendance.attendance_date, '2000-01-01'), 7) DAY)";
        $paidWeeks = CancelledPayments::leaveOut(DB::table('weekly_salary_payments as weekly'))->join('payments', 'payments.id', '=', 'weekly.payment_id')->where('weekly.company_id', $companyId)
            ->groupBy('weekly.employee_id', 'weekly.week_start')->selectRaw('weekly.employee_id, weekly.week_start, SUM(weekly.amount) as paid, MAX(payments.payment_date) as paid_on')->get()->keyBy(fn ($row) => "{$row->employee_id}|{$row->week_start}");
        $weeks = DB::table('attendance_details as mark')->join('attendance', 'attendance.id', '=', 'mark.attendance_id')->where('attendance.company_id', $companyId)
            ->where('mark.status', 'present')->where('mark.amount', '>', 0)->groupBy('mark.employee_id', DB::raw($week))
            ->selectRaw("mark.employee_id, {$week} as start_date, COUNT(*) as days, ROUND(SUM(mark.amount), 2) as earned")->get()
            ->map(fn ($row) => (object) ['key' => "week-{$row->employee_id}-{$row->start_date}", 'type' => 'weekly', 'employee_id' => $row->employee_id, 'period' => null, 'start_date' => $row->start_date,
                'end_date' => WorkWeek::start($row->start_date)->addDays(6)->toDateString(), 'days' => (int) $row->days, 'earned' => (float) $row->earned,
                'paid' => (float) ($paidWeeks["{$row->employee_id}|{$row->start_date}"]->paid ?? 0), 'paid_on' => $paidWeeks["{$row->employee_id}|{$row->start_date}"]->paid_on ?? null]);

        $paidMonths = CancelledPayments::leaveOut(DB::table('payroll_payments as monthly'))->join('payments', 'payments.id', '=', 'monthly.payment_id')->where('payments.company_id', $companyId)
            ->groupBy('monthly.payroll_record_id')->selectRaw('monthly.payroll_record_id, SUM(monthly.amount) as paid, MAX(payments.payment_date) as paid_on')->get()->keyBy('payroll_record_id');
        $months = DB::table('payroll_records as record')->join('payroll_periods as period', 'period.id', '=', 'record.payroll_period_id')->where('period.company_id', $companyId)
            ->whereNull('period.deleted_at')->whereIn('record.status', ['approved', 'paid'])->get(['record.id', 'record.employee_id', 'record.net_amount', 'period.name', 'period.start_date', 'period.end_date'])
            ->map(fn ($row) => (object) ['key' => "month-{$row->id}", 'type' => 'monthly', 'employee_id' => $row->employee_id, 'period' => $row->name, 'start_date' => $row->start_date, 'end_date' => $row->end_date,
                'days' => null, 'earned' => (float) $row->net_amount, 'paid' => (float) ($paidMonths[$row->id]->paid ?? 0), 'paid_on' => $paidMonths[$row->id]->paid_on ?? null]);

        return $weeks->concat($months)->filter(fn ($row) => (! $to || $row->start_date <= $to) && (! $from || $row->end_date >= $from))
            ->each(function ($row) {
                $row->balance = max(0, round($row->earned - $row->paid, 2));
                $row->status = ProjectPayments::status($row->earned, $row->paid);
            })->sortBy([['start_date', 'desc'], ['key', 'asc']])->values();
    }
}
