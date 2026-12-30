<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ReadsRecordImages;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Traits\ApiResponseTrait;
use App\Support\CancelledPayments;
use App\Support\MoneyReport;
use App\Support\WorkWeek;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class ConstructionRecordDetailsController extends Controller
{
    use ApiResponseTrait, ReadsRecordImages, ResolvesWho;

    private const RESOURCES = ['employees', 'customers', 'projects'];

    public function show(Request $request, string $resource, int $id)
    {
        abort_unless(in_array($resource, self::RESOURCES, true), 404, 'Unknown construction resource.');

        $definition = config("construction.resources.{$resource}");
        abort_if(! $definition, 404, 'Unknown construction resource.');

        $permission = "view {$definition['permission']}";
        abort_unless($request->user()?->can($permission), 403, \App\Support\Permissions::needed($permission));

        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        $record = DB::table($definition['table'])
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();

        abort_if(! $record, 404, 'Record not found.');

        $seesSalaries = $resource === 'employees' && WorkWeek::salariesVisibleTo($request->user());
        $seesCosts = $request->user()->can('view construction expenses');
        $about = match ($resource) {
            'customers' => $this->customer($id, $companyId, $request->user()->can('view revenues')),
            'employees' => $this->employee($record, $companyId, $seesSalaries),
            default => ['payments' => $seesCosts ? $this->payments($resource, $id, $companyId) : []],
        };

        return $this->successResponse($about + [
            'images' => $this->recordImages($resource, $record)->each(fn ($image) => $image->url = $image->image_url),
            'invoices' => $seesCosts ? $this->invoices($resource, $id, $companyId) : [],
            'attendance' => $resource === 'employees' ? $this->attendance($id, $companyId, $seesSalaries) : [],
        ]);
    }

    /** The customer's projects, and for those who may see receipts what was agreed, paid and is left, with every receipt. */
    private function customer(int $id, int $companyId, bool $seesMoney): array
    {
        $projects = DB::table('projects')->where('company_id', $companyId)->where('customer_id', $id)->whereNull('deleted_at')->orderByDesc('id')
            ->get(['id', 'reference', 'name', 'status', 'currency_code', 'contract_amount']);
        if (! $seesMoney) {
            return ['money_visible' => false, 'totals' => [], 'payments' => [], 'projects' => $projects->map(fn ($project) => ['id' => $project->id, 'reference' => $project->reference, 'name' => $project->name, 'status' => $project->status])];
        }
        $receipts = DB::table('revenues')->join('projects', 'projects.id', '=', 'revenues.project_id')->leftJoin('payment_methods', 'payment_methods.id', '=', 'revenues.payment_method_id')
            ->where('revenues.company_id', $companyId)->whereIn('revenues.project_id', $projects->pluck('id'))->whereNull('revenues.deleted_at')
            ->orderByDesc('revenues.revenue_date')->orderByDesc('revenues.id')
            ->get(['revenues.id', 'revenues.revenue_no as payment_no', 'revenues.revenue_date as payment_date', 'revenues.amount', 'revenues.currency_code', 'revenues.project_id', 'projects.name as project_name', 'payment_methods.name as payment_method', 'revenues.notes']);
        $rows = $projects->map(function ($project) use ($receipts) {
            // Money in another currency than the contract cannot be taken off it.
            $paid = round((float) $receipts->where('project_id', $project->id)->where('currency_code', $project->currency_code)->sum('amount'), 2);

            return ['contract_amount' => (float) $project->contract_amount, 'paid_amount' => $paid, 'balance' => round(max(0, (float) $project->contract_amount - $paid), 2)] + (array) $project;
        });

        return ['money_visible' => true, 'projects' => $rows, 'payments' => $receipts,
            'totals' => $rows->groupBy('currency_code')->map(fn ($own, $currency) => ['currency_code' => $currency, 'contract_amount' => round($own->sum('contract_amount'), 2),
                'paid_amount' => round($own->sum('paid_amount'), 2), 'balance' => round($own->sum('balance'), 2)])->values()];
    }

    /** Where the employee works and worked, and for those who may see salaries what was earned, paid and is still owed. */
    private function employee(object $employee, int $companyId, bool $seesSalaries): array
    {
        $days = DB::table('attendance_details as mark')->join('attendance', 'attendance.id', '=', 'mark.attendance_id')->join('projects', 'projects.id', '=', 'attendance.project_id')
            ->where('attendance.company_id', $companyId)->where('mark.employee_id', $employee->id)
            ->get(['attendance.attendance_date', 'attendance.project_id', 'projects.name', 'mark.status', 'mark.amount']);
        $present = $days->where('status', 'present');
        $salaries = $seesSalaries ? MoneyReport::salaries($companyId)->where('employee_id', $employee->id)->values() : collect();
        $charges = DB::table('payroll_records')->where('employee_id', $employee->id)->get(['id', 'basic_amount', 'allowances', 'deductions', 'charged_at'])->keyBy(fn ($charge) => "month-{$charge->id}");

        return [
            'money_visible' => $seesSalaries,
            'department' => DB::table('departments')->where('id', $employee->department_id)->value('name'),
            'title' => DB::table('positions')->where('id', $employee->position_id)->value('title'),
            'days_worked' => $present->unique('attendance_date')->count(),
            // Present on any project wins over an absent mark on another one.
            'days_absent' => $days->where('status', 'absent')->whereNotIn('attendance_date', $present->pluck('attendance_date'))->unique('attendance_date')->count(),
            'last_day' => $present->max('attendance_date'),
            'projects' => $present->groupBy('project_id')->map(fn ($own, $project) => ['id' => $project, 'name' => $own->first()->name, 'days' => $own->count(), 'first_day' => $own->min('attendance_date'), 'last_day' => $own->max('attendance_date')]
                + ($seesSalaries ? ['earned' => round((float) $own->sum('amount'), 2)] : []))->sortByDesc('last_day')->values(),
            // A month carries how its salary was made up; a week of attendance has only its days.
            'salaries' => $salaries->map(fn ($row) => (array) $row + (isset($charges[$row->key]) ? ['record_id' => $charges[$row->key]->id] + (array) $charges[$row->key] : [])),
            'totals' => $seesSalaries ? [['currency_code' => 'USD', 'earned' => round($salaries->sum('earned'), 2), 'paid_amount' => round($salaries->sum('paid'), 2), 'balance' => round($salaries->sum('balance'), 2)]] : [],
            'payments' => $seesSalaries ? $this->payments('employees', $employee->id, $companyId) : [],
        ];
    }

    private function invoices(string $resource, int $id, int $companyId): array
    {
        if (! in_array($resource, ['suppliers', 'projects', 'materials'], true)) {
            return [];
        }

        $query = DB::table('supplier_invoices as invoices')
            ->join('suppliers', 'suppliers.id', '=', 'invoices.supplier_id')
            ->where('invoices.company_id', $companyId)
            ->where('suppliers.company_id', $companyId);

        if ($resource === 'suppliers') {
            $query->where('invoices.supplier_id', $id);
        } elseif ($resource === 'projects') {
            $query->join('purchase_orders', 'purchase_orders.id', '=', 'invoices.purchase_order_id')
                ->where('purchase_orders.company_id', $companyId)
                ->where('purchase_orders.project_id', $id);
        } else {
            $query->whereExists(function ($items) use ($id) {
                $items->selectRaw('1')
                    ->from('supplier_invoice_items')
                    ->leftJoin('purchase_order_items', 'purchase_order_items.id', '=', 'supplier_invoice_items.purchase_order_item_id')
                    ->whereColumn('supplier_invoice_items.supplier_invoice_id', 'invoices.id')
                    ->where(function ($material) use ($id) {
                        $material->where('supplier_invoice_items.material_id', $id)
                            ->orWhere('purchase_order_items.material_id', $id);
                    });
            });
        }

        $invoices = $query
            ->orderByDesc('invoices.invoice_date')
            ->limit(100)
            ->get([
                'invoices.id',
                'invoices.invoice_no',
                'invoices.supplier_invoice_no',
                'invoices.invoice_date',
                'invoices.due_date',
                'suppliers.name as supplier_name',
                'invoices.total_amount',
                'invoices.currency_code',
                'invoices.status',
            ]);

        return $this->attachWho($companyId, 'supplier_invoices', $invoices)->all();
    }

    private function payments(string $resource, int $id, int $companyId): array
    {
        if ($resource === 'employees') {
            $weekly = CancelledPayments::leaveOut(DB::table('weekly_salary_payments'), 'weekly_salary_payments.payment_id')
                ->join('payments', 'payments.id', '=', 'weekly_salary_payments.payment_id')
                ->leftJoin('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
                ->leftJoin('users', 'users.id', '=', 'weekly_salary_payments.paid_by')
                ->where('weekly_salary_payments.company_id', $companyId)->where('weekly_salary_payments.employee_id', $id)
                ->orderByDesc('payments.payment_date')->limit(100)
                ->selectRaw("CONCAT('week-', weekly_salary_payments.id) as id")
                ->addSelect('payments.payment_no', 'payments.payment_date', 'weekly_salary_payments.amount', 'payment_methods.name as payment_method', 'payments.reference', 'payments.status', 'users.name as who')
                ->get();

            return CancelledPayments::leaveOut(DB::table('payroll_payments'), 'payroll_payments.payment_id')
                ->join('payroll_records', 'payroll_records.id', '=', 'payroll_payments.payroll_record_id')
                ->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
                ->leftJoin('payments', 'payments.id', '=', 'payroll_payments.payment_id')
                ->leftJoin('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
                ->leftJoin('users', 'users.id', '=', 'payroll_payments.paid_by')
                ->where('payroll_periods.company_id', $companyId)
                ->where('payroll_records.employee_id', $id)
                ->orderByDesc('payroll_payments.paid_at')
                ->limit(100)
                ->get([
                    'payroll_payments.id',
                    'payments.payment_no',
                    'payroll_payments.paid_at as payment_date',
                    'payroll_payments.amount',
                    DB::raw('COALESCE(payment_methods.name, payments.payment_method) as payment_method'),
                    'payroll_payments.reference',
                    'payments.status',
                    'payroll_periods.name as period_name',
                    'users.name as who',
                ])
                ->concat($weekly)->sortByDesc('payment_date')->values()
                ->all();
        }

        if (! in_array($resource, ['suppliers', 'projects', 'materials'], true)) {
            return [];
        }

        $query = DB::table('payments')->leftJoin('users', 'users.id', '=', 'payments.created_by')->where('payments.company_id', $companyId)->where('payments.status', '!=', CancelledPayments::STATUS);

        if ($resource === 'suppliers') {
            $query->where('payments.supplier_id', $id);
        } else {
            $query->where(function ($relatedPayments) use ($resource, $id, $companyId) {
                $relatedPayments->whereExists(function ($allocations) use ($resource, $id, $companyId) {
                    $allocations->selectRaw('1')
                        ->from('payment_allocations')
                        ->join('supplier_invoices', function ($join) {
                            $join->on('supplier_invoices.id', '=', 'payment_allocations.target_id')
                                ->where('payment_allocations.target_type', '=', 'supplier_invoice');
                        })
                        ->whereColumn('payment_allocations.payment_id', 'payments.id')
                        ->where('supplier_invoices.company_id', $companyId);

                    if ($resource === 'projects') {
                        $allocations->join('purchase_orders', 'purchase_orders.id', '=', 'supplier_invoices.purchase_order_id')
                            ->where('purchase_orders.company_id', $companyId)
                            ->where('purchase_orders.project_id', $id);
                    } else {
                        $allocations->whereExists(function ($items) use ($id) {
                            $items->selectRaw('1')
                                ->from('supplier_invoice_items')
                                ->leftJoin('purchase_order_items', 'purchase_order_items.id', '=', 'supplier_invoice_items.purchase_order_item_id')
                                ->whereColumn('supplier_invoice_items.supplier_invoice_id', 'supplier_invoices.id')
                                ->where(function ($material) use ($id) {
                                    $material->where('supplier_invoice_items.material_id', $id)
                                        ->orWhere('purchase_order_items.material_id', $id);
                                });
                        });
                    }
                });

                if ($resource === 'projects') {
                    $relatedPayments->orWhereExists(function ($allocations) use ($id, $companyId) {
                        $allocations->selectRaw('1')
                            ->from('payment_allocations')
                            ->join('construction_expenses', function ($join) {
                                $join->on('construction_expenses.id', '=', 'payment_allocations.target_id')
                                    ->where('payment_allocations.target_type', '=', 'construction_expense');
                            })
                            ->whereColumn('payment_allocations.payment_id', 'payments.id')
                            ->where('construction_expenses.company_id', $companyId)
                            ->where('construction_expenses.project_id', $id);
                    });
                }
            });
        }

        return $query
            ->orderByDesc('payments.payment_date')
            ->limit(100)
            ->get([
                'payments.id',
                'payments.payment_no',
                'payments.payment_date',
                'payments.amount',
                'payments.currency_code',
                'payments.payment_method',
                'payments.reference',
                'payments.status',
                'users.name as who',
            ])
            ->all();
    }

    private function attendance(int $employeeId, int $companyId, bool $seesSalaries): array
    {
        return DB::table('attendance_details')
            ->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
            ->join('projects', 'projects.id', '=', 'attendance.project_id')
            ->leftJoin('users', 'users.id', '=', 'attendance.recorded_by')
            ->where('attendance.company_id', $companyId)
            ->where('projects.company_id', $companyId)
            ->where('attendance_details.employee_id', $employeeId)
            ->orderByDesc('attendance.attendance_date')
            ->limit(100)
            ->get([
                ...($seesSalaries ? ['attendance_details.amount'] : []),
                'attendance.id',
                'attendance.attendance_date',
                'attendance_details.status',
                'projects.name as project_name',
                'users.name as who',
            ])
            ->all();
    }
}
