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

    private const TYPES = ['revenue', 'salary', 'expense', 'engineer', 'worker', 'material', 'rental', 'supplier', 'other'];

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
        // Finding what a payment was for and who made it is slow, so for adding up it is only done when a filter needs it.
        $needs = isset($filters['search']) ? ['type', 'details', 'user_id'] : array_keys(array_filter(['type' => $filters['type'] ?? null, 'user_id' => $filters['user_id'] ?? null]));
        $status = $cancelled ? CancelledPayments::STATUS : 'posted';
        $matching = fn () => DB::query()->fromSub($cancelled ? $this->moneyOut($companyId, $status, $needs) : $this->moneyIn($companyId, $needs)->unionAll($this->moneyOut($companyId, $status, $needs)), 'transactions')
            ->when($filters['direction'] ?? null, fn ($query, $value) => $query->where('direction', $value))
            ->when($filters['type'] ?? null, fn ($query, $value) => $query->where('type', $value))
            ->when($filters['payment_method_id'] ?? null, fn ($query, $value) => $query->where('payment_method_id', $value))
            ->when($filters['user_id'] ?? null, fn ($query, $value) => $query->where('user_id', $value))
            ->tap(fn ($query) => TableSearch::apply($query, $filters['search'] ?? null, [
                'text' => ['number', 'reference', 'details', "IF(type = 'revenue', 'receipt', type)", 'currency_code',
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
        // Everything about the rows of this page only.
        $ids = fn (string $direction) => $page->getCollection()->where('direction', $direction)->pluck('id');
        $rows = $this->moneyIn($companyId)->whereIn('revenues.id', $ids('in'))->unionAll($this->moneyOut($companyId, $status)->whereIn('payments.id', $ids('out')))->get()->keyBy(fn ($row) => "{$row->direction}-{$row->id}");
        $page->setCollection($page->getCollection()->map(fn ($row) => $rows["{$row->direction}-{$row->id}"]));
        $names = DB::table('users')->whereIn('id', $page->getCollection()->pluck('user_id'))->pluck('name', 'id');
        $cancels = $cancelled ? DB::table('payments')->leftJoin('users', 'users.id', '=', 'payments.cancelled_by')->whereIn('payments.id', $page->getCollection()->pluck('id'))
            ->get(['payments.id', 'payments.cancel_reason', 'payments.cancelled_at', 'users.name'])->keyBy('id') : collect();
        $methods = DB::table('payment_methods')->where('company_id', $companyId)->orderBy('name')->pluck('name', 'id');
        $together = PaymentCancelController::ofOtherExpenses($page->getCollection()->where('direction', 'out')->pluck('id'));
        $page->getCollection()->transform(fn ($row) => [
            'id' => "{$row->direction}-{$row->id}",
            // Money in is a revenue record; only a payment can be cancelled, and that of an Other Expense goes with its expense.
            'payment_id' => $row->direction === 'out' && ! $together->contains($row->id) ? $row->id : null,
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
                'users' => $this->makers($companyId, $status)->orderBy('name')->get(['id as value', 'name as label']),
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

    /** Everyone who made one of these transactions. */
    private function makers(int $companyId, string $status): Builder
    {
        return DB::table('users')->where(fn ($query) => $query
            ->whereIn('id', DB::table('payments')->where('company_id', $companyId)->where('status', $status)->select('created_by'))
            ->when($status === 'posted', fn ($query) => $query->orWhereIn('id', DB::table('audit_logs')->join('revenues', 'revenues.id', '=', 'audit_logs.auditable_id')
                ->where('audit_logs.auditable_type', 'revenues')->where('audit_logs.event', 'created')->where('audit_logs.company_id', $companyId)
                ->where('revenues.company_id', $companyId)->whereNull('revenues.deleted_at')->select('audit_logs.user_id'))));
    }

    /** @param string[] $needs the slow columns to fill in; the others are left empty */
    private function moneyIn(int $companyId, array $needs = ['type', 'details', 'user_id']): Builder
    {
        $maker = in_array('user_id', $needs, true) ? "(SELECT logs.user_id FROM audit_logs logs WHERE logs.company_id = revenues.company_id AND logs.auditable_type = 'revenues'
                    AND logs.auditable_id = revenues.id AND logs.event = 'created' ORDER BY logs.id LIMIT 1)" : 'NULL';

        return DB::table('revenues')
            ->leftJoin('projects', 'projects.id', '=', 'revenues.project_id')
            ->where('revenues.company_id', $companyId)->whereNull('revenues.deleted_at')
            ->selectRaw("revenues.id, 'in' as direction, 'revenue' as type, revenues.revenue_no as number, revenues.notes as reference,
                CONCAT_WS(' — ', projects.name, projects.client_name) as details, revenues.revenue_date as date, revenues.created_at,
                revenues.amount, revenues.currency_code, revenues.payment_method_id, NULL as method,
                {$maker} as user_id");
    }

    /** @param string[] $needs the slow columns to fill in; the others are left empty */
    private function moneyOut(int $companyId, string $status = 'posted', array $needs = ['type', 'details', 'user_id']): Builder
    {
        $target = '(SELECT MIN(target.target_type) FROM payment_allocations target WHERE target.payment_id = payments.id)';
        $rented = "(SELECT CONCAT(rental.name, ' — ', projects.name) FROM payment_allocations paid JOIN project_items rental ON rental.id = paid.target_id
                    JOIN project_sections sections ON sections.id = rental.project_section_id JOIN projects ON projects.id = sections.project_id
                    WHERE paid.payment_id = payments.id AND paid.target_type = 'project_work' AND rental.type = 'rental' LIMIT 1)";
        $employee = "TRIM(CONCAT(employees.first_name, ' ', employees.last_name))";

        // Salaries of site workers are paid out of the engineer's money.
        $workers = "(SELECT CONCAT(GROUP_CONCAT(DISTINCT workers.name ORDER BY workers.name SEPARATOR ', '), ' — ', MIN(projects.name)) FROM site_worker_payments wages JOIN engineer_workers workers ON workers.id = wages.engineer_worker_id
                    JOIN projects ON projects.id = wages.project_id WHERE wages.payment_id = payments.id)";

        $type = "CASE {$target} WHEN 'weekly_salary' THEN 'salary' WHEN 'payroll_record' THEN 'salary' WHEN 'construction_expense' THEN 'expense' WHEN 'project_work' THEN IF(EXISTS (SELECT 1 FROM site_worker_payments wages WHERE wages.payment_id = payments.id), 'worker', IF({$rented} IS NULL, 'engineer', 'rental')) WHEN 'material_invoice' THEN 'material' WHEN 'supplier_invoice' THEN 'supplier' ELSE 'other' END";
        $details = "COALESCE(suppliers.name, {$workers},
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
                )";
        [$type, $details] = [in_array('type', $needs, true) ? $type : 'NULL', in_array('details', $needs, true) ? $details : 'NULL'];

        return DB::table('payments')
            ->leftJoin('suppliers', 'suppliers.id', '=', 'payments.supplier_id')
            ->where('payments.company_id', $companyId)->where('payments.status', $status)
            ->selectRaw("payments.id, 'out' as direction,
                {$type} as type,
                payments.payment_no as number, payments.reference,
                {$details} as details,
                payments.payment_date as date, payments.created_at, payments.amount, payments.currency_code, payments.payment_method_id, payments.payment_method as method, payments.created_by as user_id");
    }
}
