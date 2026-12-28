<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\TableSearch;
use App\Traits\ApiResponseTrait;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Carbon;

/** All money that came in (revenues) and went out (salaries, expenses, engineers, materials, rentals, supplier invoices) in one list. */
class TransactionController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    private const TYPES = ['revenue', 'salary', 'expense', 'engineer', 'material', 'rental', 'supplier', 'other'];

    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view transactions');
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'direction' => ['nullable', 'in:in,out'],
            'status' => ['nullable', 'in:cancelled'],
            'type' => ['nullable', 'in:' . implode(',', self::TYPES)],
            'payment_method_id' => ['nullable', 'integer'],
            'user_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        // Cancelled payments are only seen on their own, never added to the others.
        $cancelled = isset($filters['status']);
        $all = fn () => DB::query()->fromSub($cancelled ? $this->moneyOut($companyId, CancelledPayments::STATUS) : $this->moneyIn($companyId)->unionAll($this->moneyOut($companyId)), 'transactions');
        $matching = fn () => $all()
            ->when($filters['direction'] ?? null, fn ($query, $value) => $query->where('direction', $value))
            ->when($filters['type'] ?? null, fn ($query, $value) => $query->where('type', $value))
            ->when($filters['payment_method_id'] ?? null, fn ($query, $value) => $query->where('payment_method_id', $value))
            ->when($filters['user_id'] ?? null, fn ($query, $value) => $query->where('user_id', $value))
            ->tap(fn ($query) => TableSearch::apply($query, $filters['search'] ?? null, [
                'text' => ['number', 'reference', 'details', 'type', 'currency_code',
                    'COALESCE((SELECT methods.name FROM payment_methods methods WHERE methods.id = payment_method_id), method)',
                    "COALESCE((SELECT users.name FROM users WHERE users.id = user_id), 'System')"],
                'dates' => ['date', 'created_at'],
                'amounts' => ['amount'],
            ]));
        $dated = fn () => $matching()
            ->when($filters['month'] ?? null, fn ($query, $value) => $query->where('date', '>=', $value . '-01')->where('date', '<', Carbon::createFromFormat('!Y-m', $value)->addMonth()->toDateString()))
            ->when($filters['date_from'] ?? null, fn ($query, $value) => $query->whereDate('date', '>=', $value))
            ->when($filters['date_to'] ?? null, fn ($query, $value) => $query->whereDate('date', '<=', $value));

        $page = $dated()->orderByDesc('date')->orderByDesc('created_at')->orderByDesc('id')->paginate((int) ($filters['per_page'] ?? 10));
        $names = DB::table('users')->whereIn('id', $page->getCollection()->pluck('user_id'))->pluck('name', 'id');
        $cancels = $cancelled ? DB::table('payments')->leftJoin('users', 'users.id', '=', 'payments.cancelled_by')->whereIn('payments.id', $page->getCollection()->pluck('id'))
            ->get(['payments.id', 'payments.cancel_reason', 'payments.cancelled_at', 'users.name'])->keyBy('id') : collect();
        $methods = DB::table('payment_methods')->where('company_id', $companyId)->orderBy('name')->pluck('name', 'id');
        $page->getCollection()->transform(fn ($row) => [
            'id' => "{$row->direction}-{$row->id}",
            // Money in is a revenue record; only a payment can be cancelled.
            'payment_id' => $row->direction === 'out' ? $row->id : null,
            'cancel_reason' => $cancels->get($row->id)?->cancel_reason,
            'cancelled_by' => $cancels->get($row->id)?->name,
            'cancelled_at' => ($at = $cancels->get($row->id)?->cancelled_at) ? Carbon::parse($at)->toIso8601String() : null,
            'direction' => $row->direction,
            'type' => $row->type,
            'number' => $row->number,
            'reference' => $row->reference,
            'details' => $row->details,
            'date' => $row->date,
            'recorded_at' => $row->created_at ? Carbon::parse($row->created_at)->toIso8601String() : null,
            'amount' => $row->amount,
            'currency_code' => $row->currency_code,
            'payment_method' => $methods[$row->payment_method_id] ?? ucfirst((string) $row->method),
            'who' => $names[$row->user_id] ?? 'System',
        ]);

        return response()->json($page->toArray() + [
            'totals' => $this->totals($dated()->groupBy('direction', 'currency_code')->selectRaw('direction, currency_code, SUM(amount) as amount')->get()),
            // Every month that matches the other filters, newest first.
            'months' => $matching()->groupBy('month', 'direction', 'currency_code')
                ->selectRaw("DATE_FORMAT(date, '%Y-%m') as month, direction, currency_code, SUM(amount) as amount")->get()
                ->groupBy('month')->sortKeysDesc()->take(12)
                ->map(fn ($rows, $month) => ['month' => $month, 'totals' => $this->totals($rows)])->values(),
            'filters' => [
                'payment_methods' => $methods->map(fn ($name, $id) => ['value' => $id, 'label' => $name])->values(),
                'users' => DB::table('users')->whereIn('id', $all()->select('user_id'))->orderBy('name')->get(['id as value', 'name as label']),
            ],
        ]);
    }

    /** In, out and what is left, per currency: different currencies are never added together. */
    private function totals(Collection $rows): Collection
    {
        return $rows->groupBy('currency_code')->sortKeysDesc()->map(function ($group, $currency) {
            $in = (float) $group->where('direction', 'in')->sum('amount');
            $out = (float) $group->where('direction', 'out')->sum('amount');

            return ['currency_code' => $currency, 'in' => round($in, 2), 'out' => round($out, 2), 'net' => round($in - $out, 2)];
        })->values();
    }

    private function moneyIn(int $companyId): Builder
    {
        return DB::table('revenues')
            ->leftJoin('projects', 'projects.id', '=', 'revenues.project_id')
            ->where('revenues.company_id', $companyId)->whereNull('revenues.deleted_at')
            ->selectRaw("revenues.id, 'in' as direction, 'revenue' as type, revenues.revenue_no as number, revenues.notes as reference,
                CONCAT_WS(' — ', projects.name, projects.client_name) as details, revenues.revenue_date as date, revenues.created_at,
                revenues.amount, revenues.currency_code, revenues.payment_method_id, NULL as method,
                (SELECT logs.user_id FROM audit_logs logs WHERE logs.company_id = revenues.company_id AND logs.auditable_type = 'revenues'
                    AND logs.auditable_id = revenues.id AND logs.event = 'created' ORDER BY logs.id LIMIT 1) as user_id");
    }

    private function moneyOut(int $companyId, string $status = 'posted'): Builder
    {
        $target = '(SELECT MIN(target.target_type) FROM payment_allocations target WHERE target.payment_id = payments.id)';
        $rented = "(SELECT CONCAT(rental.name, ' — ', projects.name) FROM payment_allocations paid JOIN project_items rental ON rental.id = paid.target_id
                    JOIN project_sections sections ON sections.id = rental.project_section_id JOIN projects ON projects.id = sections.project_id
                    WHERE paid.payment_id = payments.id AND paid.target_type = 'project_work' AND rental.type = 'rental' LIMIT 1)";
        $employee = "TRIM(CONCAT(employees.first_name, ' ', employees.last_name))";

        return DB::table('payments')
            ->leftJoin('suppliers', 'suppliers.id', '=', 'payments.supplier_id')
            ->where('payments.company_id', $companyId)->where('payments.status', $status)
            ->selectRaw("payments.id, 'out' as direction,
                CASE {$target} WHEN 'weekly_salary' THEN 'salary' WHEN 'payroll_record' THEN 'salary' WHEN 'construction_expense' THEN 'expense' WHEN 'project_work' THEN IF({$rented} IS NULL, 'engineer', 'rental') WHEN 'material_invoice' THEN 'material' WHEN 'supplier_invoice' THEN 'supplier' ELSE 'other' END as type,
                payments.payment_no as number, payments.reference,
                COALESCE(suppliers.name,
                    (SELECT GROUP_CONCAT({$employee} ORDER BY employees.first_name SEPARATOR ', ') FROM weekly_salary_payments weekly JOIN employees ON employees.id = weekly.employee_id WHERE weekly.payment_id = payments.id),
                    (SELECT GROUP_CONCAT({$employee} ORDER BY employees.first_name SEPARATOR ', ') FROM payroll_payments monthly JOIN payroll_records records ON records.id = monthly.payroll_record_id JOIN employees ON employees.id = records.employee_id WHERE monthly.payment_id = payments.id),
                    (SELECT CONCAT(expenses.expense_no, ' — ', expenses.description) FROM payment_allocations paid JOIN construction_expenses expenses ON expenses.id = paid.target_id WHERE paid.payment_id = payments.id AND paid.target_type = 'construction_expense' LIMIT 1),
                (SELECT CONCAT_WS(' — ', work.worker_name, projects.name, CONCAT_WS(', ', part.name, floor.name)) FROM payment_allocations paid JOIN project_items work ON work.id = paid.target_id
                    JOIN project_items floor ON floor.id = work.parent_id JOIN project_items part ON part.id = floor.parent_id
                    JOIN project_sections sections ON sections.id = work.project_section_id JOIN projects ON projects.id = sections.project_id
                    WHERE paid.payment_id = payments.id AND paid.target_type = 'project_work' LIMIT 1),
                {$rented},
                (SELECT CONCAT('Invoice ', invoices.invoice_no, ' — ', projects.name) FROM payment_allocations paid JOIN project_material_invoices invoices ON invoices.id = paid.target_id
                    JOIN project_items part ON part.id = invoices.part_id
                    JOIN project_sections sections ON sections.id = part.project_section_id JOIN projects ON projects.id = sections.project_id
                    WHERE paid.payment_id = payments.id AND paid.target_type = 'material_invoice' LIMIT 1)
                ) as details,
                payments.payment_date as date, payments.created_at, payments.amount, payments.currency_code, payments.payment_method_id, payments.payment_method as method, payments.created_by as user_id");
    }
}
