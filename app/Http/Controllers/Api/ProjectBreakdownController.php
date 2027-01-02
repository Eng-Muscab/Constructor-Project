<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Support\CancelledPayments;
use App\Support\LocalTime;
use App\Support\MoneyReport;
use App\Support\ProjectBudget;
use App\Support\ProjectFinance;
use App\Support\ProjectPayments;
use App\Support\ProjectWork;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Every project is split into the sections in config('construction.project_sections').
 * Each section owns a share of the contract amount and a tree of work items and materials.
 * It starts with the parts in config('construction.project_parts'); those and their floors cannot be renamed or deleted.
 */
class ProjectBreakdownController extends Controller
{
    use ApiResponseTrait, ResolvesWho, WorksOnProjects;

    /** Parts that are bought or rented, shown after the work. */
    private const LAST_PARTS = ['material', 'rental'];


    /** Discount and tax of the invoices of each Material part, keyed by part id, while a breakdown is built. */
    private ?Collection $invoicesByPart = null;

    /** Payments of the work lines and of the material invoices, by their ids, while a breakdown is built. */
    private ?Collection $workPayments = null;

    private ?Collection $invoicePayments = null;

    public function show(Request $request, int $projectId)
    {
        $project = $this->project($this->authorizeCompany($request, 'view projects'), $projectId);
        $this->ensureSections($project);
        $this->ensureParts($project);

        return $this->successResponse($this->breakdown($project));
    }

    /** How far the work is and, for those who may see all of the money, whether the project makes a profit. */
    public function summary(Request $request, int $projectId)
    {
        $project = $this->project($this->authorizeCompany($request, 'view projects'), $projectId);
        $this->ensureSections($project);
        $this->ensureParts($project);
        $breakdown = $this->breakdown($project);

        return $this->successResponse([
            'progress' => $breakdown['progress'],
            'sections' => array_map(fn ($section) => ['code' => $section['code'], 'name' => $section['name'], 'progress' => $section['progress']], $breakdown['sections']),
            'finance' => ProjectFinance::visibleTo($request->user()) ? ProjectFinance::of($project) : null,
        ]);
    }

    /**
     * Everything that costs the project money: workers, material invoices, rentals, its expenses by category, and salaries for
     * those who may see them. Each group has a subtotal. Rejected expenses are left out; expenses in another currency are listed but not added up.
     */
    public function expenses(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        abort_unless($request->user()->can('view construction expenses'), 403, \App\Support\Permissions::needed('view construction expenses'));
        $project = $this->project($companyId, $projectId);
        [$byCategory, $otherCurrency] = $this->expenseCosts($companyId, $project);
        $seesSalaries = WorkWeek::salariesVisibleTo($request->user());
        $salaries = $seesSalaries ? $this->salaryCosts($project) : [];
        $categories = collect([...$this->workCosts($project), ...$byCategory, ...$salaries]);

        return $this->successResponse([
            'currency_code' => $project->currency_code,
            // A row goes in the section it names; what names none of them, such as salaries, is one of the other expenses.
            'sections' => $this->costSections($project)->map(fn ($section) => ['code' => $section->code, 'name' => $section->name])->values(),
            'categories' => $categories->all(),
            'total' => round((float) $categories->sum('subtotal'), 2),
            'other_currency_count' => $otherCurrency + collect($salaries)->sum(fn ($group) => collect($group['expenses'])->reject(fn ($row) => $row['currency_code'] === $project->currency_code)->count()),
            'salaries_hidden' => ! $seesSalaries,
        ]);
    }

    /**
     * The income statement of one project: every receipt, every cost line by section (Structural, Finishing, Other Expenses) in the chosen dates, and where the contract stands today.
     * Its lines are those of the project's Expenses tab. Without a project it only lists the projects to choose from.
     */
    public function incomeStatement(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        abort_unless(ProjectFinance::visibleTo($request->user()), 403, 'This report shows receipts, expenses and salaries, so you need the permission to view all three.');
        $filters = $request->validate(['project_id' => ['nullable', 'integer'], 'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'] + ($request->filled('date_from') ? [2 => 'after_or_equal:date_from'] : [])]);
        $projects = DB::table('projects')->where('company_id', $companyId)->whereNull('deleted_at')->orderBy('name')->get(['id', 'name', 'reference', 'client_name']);
        $projectId = $filters['project_id'] ?? null;
        if ($projectId === null) {
            return $this->successResponse(['projects' => $projects, 'statement' => null]);
        }
        $project = $this->project($companyId, (int) $projectId);
        [$from, $to] = [$filters['date_from'] ?? null, $filters['date_to'] ?? null];
        $inDates = $this->inDates($from, $to);

        $receipts = DB::table('revenues')->leftJoin('payment_methods', 'payment_methods.id', '=', 'revenues.payment_method_id')->where('revenues.project_id', $project->id)->whereNull('revenues.deleted_at')
            ->where('revenues.currency_code', $project->currency_code)->orderBy('revenues.revenue_date')->orderBy('revenues.id')
            ->get(['revenues.id', 'revenues.revenue_no as number', 'revenues.revenue_date as date', 'revenues.notes', 'payment_methods.name as method', 'revenues.amount'])
            ->filter(fn ($receipt) => $inDates($receipt->date))->each(fn ($receipt) => $receipt->amount = (float) $receipt->amount)->values();
        // An expense goes by the name it has in the project's Other Expenses; the categories belong to the company's own expenses.
        $lines = $this->costLines($companyId, $project, $inDates, $from, $to)->where('currency_code', $project->currency_code)
            ->map(fn ($line) => is_int($line['id']) ? ['group' => 'Other Expenses', 'label' => $line['name']] + $line : $line + ['label' => $line['group']]);
        // One card per section, also when it is empty. What belongs to no section, such as salaries, is one of the other expenses.
        $sections = $this->costSections($project);
        $limited = $sections->filter(fn ($section) => ProjectBudget::hasLimit($section))->pluck('name');
        $parts = collect($this->breakdown($project)['sections'])->pluck('items', 'code');
        $costs = $sections->map(function ($section) use ($lines, $limited, $parts) {
            $own = $lines->filter(fn ($line) => ProjectBudget::hasLimit($section) ? $line['section'] === $section->name : ! $limited->contains($line['section']))->values();
            // Every part of the section with what it cost, in its own order, then what was charged to no part: each expense by its name, and salaries.
            $summary = collect($parts->get($section->code, []))->map(fn ($part) => ['name' => $part['name'], 'amount' => round((float) $own->where('part', $part['id'])->sum('amount'), 2)])
                ->concat($own->whereNull('part')->groupBy('label')->map(fn (Collection $rows, string $name) => ['name' => $name, 'amount' => round((float) $rows->sum('amount'), 2)])->values());

            return ['code' => $section->code, 'name' => $section->name, 'amount' => round((float) $own->sum('amount'), 2), 'parts' => $summary, 'lines' => $own->map(fn ($line) => Arr::except($line, ['section', 'currency_code', 'kind', 'part', 'label']))];
        })->values();
        $received = round((float) $receipts->sum('amount'), 2);
        $spent = round((float) $lines->sum('amount'), 2);
        $finance = ProjectFinance::of($project);

        return $this->successResponse(['projects' => $projects, 'statement' => [
            'project' => ['id' => $project->id, 'name' => $project->name, 'reference' => $project->reference, 'client_name' => $project->client_name, 'status' => $project->status],
            'currency_code' => $project->currency_code,
            'receipts' => $receipts, 'received_amount' => $received,
            'costs' => $costs, 'spent_amount' => $spent,
            'balance' => round($received - $spent, 2),
            // Until today, whatever the dates are.
            'contract' => ['contract_amount' => $finance['contract_amount'], 'received_amount' => $finance['received_amount'], 'left_amount' => $finance['to_receive_amount'],
                'result_amount' => round($finance['received_amount'] + $finance['to_receive_amount'] - $finance['spent_amount'], 2)],
            'other_currency' => $finance['other_currency_count'] > 0,
        ]]);
    }

    /**
     * The company's own expenses, those of no project, by category. The costs of a project are in its income statement.
     * expense is an expense category, salaries, or all; without it only the choices are sent.
     */
    public function expenseStatement(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view reports');
        abort_unless($request->user()->can('view construction expenses') && WorkWeek::salariesVisibleTo($request->user()), 403, 'This report shows expenses and salaries, so you need the permission to view both.');
        $filters = $request->validate(['expense' => ['nullable', 'regex:/^(all|salaries|\d+)$/'], 'date_from' => ['nullable', 'date_format:Y-m-d'],
            'date_to' => ['nullable', 'date_format:Y-m-d'] + ($request->filled('date_from') ? [2 => 'after_or_equal:date_from'] : [])]);
        [$chosen, $from, $to] = [$filters['expense'] ?? null, $filters['date_from'] ?? null, $filters['date_to'] ?? null];
        $categories = DB::table('expense_categories')->where('company_id', $companyId)->whereNull('deleted_at')->orderBy('name')->get(['id', 'name', 'code']);
        abort_if(ctype_digit((string) $chosen) && ! $categories->contains('id', (int) $chosen), 404, 'Record not found.');
        if ($chosen === null) {
            return $this->successResponse(['categories' => $categories, 'statements' => []]);
        }

        $lines = $this->costLines($companyId, (object) ['id' => null, 'currency_code' => 'USD'], $this->inDates($from, $to), $from, $to)
            ->when($chosen !== 'all', fn ($lines) => $lines->where('kind', $chosen === 'salaries' ? 'payroll' : (int) $chosen));
        $paid = $this->paidOfCosts($lines);
        $lines = $lines->map(function ($line) use ($paid) {
            $amount = $line['status'] === 'paid' ? $line['amount'] : (float) ($paid[$line['id']] ?? 0);

            return $line + ['paid' => round($amount, 2), 'balance' => round($line['amount'] - $amount, 2)];
        });
        $totals = fn (Collection $rows) => ['amount' => round((float) $rows->sum('amount'), 2), 'paid' => round((float) $rows->sum('paid'), 2), 'balance' => round((float) $rows->sum('balance'), 2)];
        // A category without expenses is listed too, with zeros.
        $unused = $categories->when($chosen !== 'all', fn ($rows) => $rows->where('id', (int) $chosen))->whereNotIn('id', $lines->pluck('kind'))
            ->map(fn ($category) => ['name' => $category->name, 'lines' => []] + $totals(collect()))->values();
        $statements = ($lines->isEmpty() ? collect(['USD' => $lines]) : $lines->groupBy('currency_code')->sortKeysDesc())
            ->map(fn (Collection $rows, string $currency) => ['currency_code' => $currency] + $totals($rows) + [
                'groups' => $rows->groupBy(fn ($line) => $line['kind'] ?? 0)->map(fn (Collection $own) => ['name' => $own->first()['group']] + $totals($own) + [
                    'lines' => $own->sortBy('date')->values()->map(fn ($line) => Arr::except($line, ['section', 'currency_code', 'group', 'kind', 'part'])),
                ])->values(),
            ])->values()->map(fn ($statement, $place) => $place === 0 ? ['groups' => $statement['groups']->concat($unused)] + $statement : $statement);

        return $this->successResponse(['categories' => $categories, 'statements' => $statements]);
    }

    /** What was paid until today of the company's expenses, supplier invoices and monthly salaries: cost line id => amount. */
    private function paidOfCosts(Collection $lines): Collection
    {
        $ids = fn (string $prefix) => $lines->pluck('id')->filter(fn ($id) => str_starts_with((string) $id, $prefix))->map(fn ($id) => (int) substr($id, strlen($prefix)));
        $salaries = CancelledPayments::leaveOut(DB::table('payroll_payments'))->whereIn('payroll_record_id', $ids('payroll-'))
            ->groupBy('payroll_record_id')->selectRaw('payroll_record_id, SUM(amount) as paid')->pluck('paid', 'payroll_record_id');

        return ProjectPayments::paid('construction_expense', $lines->pluck('id')->filter(fn ($id) => is_int($id)))
            ->union(ProjectPayments::paid('supplier_invoice', $ids('supplier-'))->mapWithKeys(fn ($paid, $id) => ["supplier-{$id}" => $paid]))
            ->union($salaries->mapWithKeys(fn ($paid, $id) => ["payroll-{$id}" => $paid]));
    }

    private function inDates(?string $from, ?string $to): \Closure
    {
        return fn (?string $date) => (! $from || ($date !== null && substr($date, 0, 10) >= $from)) && (! $to || ($date !== null && substr($date, 0, 10) <= $to));
    }

    /** Every cost line of a project in the dates, in its own currency. A project without an id stands for the company's costs that belong to no project. */
    private function costLines(int $companyId, object $project, \Closure $inDates, ?string $from, ?string $to): Collection
    {
        $groups = [...($project->id === null ? [] : $this->workCosts($project)), ...$this->expenseCosts($companyId, $project)[0], ...$this->salaryCosts($project, $from, $to, $companyId), ...$this->supplierCosts($project, $companyId)];

        return collect($groups)->flatMap(fn ($group) => collect($group['expenses'])->filter(fn ($line) => $inDates($line['expense_date']))->sortBy('expense_date')
            ->map(function ($line) use ($group) {
                $salary = in_array($group['id'], ['wages', 'payroll'], true);

                return [
                    'id' => $line['id'], 'kind' => $group['id'], 'part' => $line['part'] ?? null, 'section' => $line['section'], 'currency_code' => $line['currency_code'], 'group' => $group['id'] === 'workers' ? MoneyReport::LABELS['worker'] : $group['name'],
                    // A salary is known by its employee, everything else by what was bought or done.
                    'name' => $salary ? $line['paid_to'] : ($line['description'] ?: $group['name']), 'details' => $salary ? $line['description'] : $line['paid_to'],
                    'number' => $line['expense_no'], 'date' => $line['expense_date'], 'status' => $line['status'], 'amount' => (float) $line['amount'],
                ];
            }));
    }

    /** The project's expenses by category, the biggest first, and how many are in another currency. */
    private function expenseCosts(int $companyId, object $project): array
    {
        $expenses = DB::table('construction_expenses')
            ->leftJoin('expense_categories', 'expense_categories.id', '=', 'construction_expenses.expense_category_id')
            ->leftJoin('project_sections', 'project_sections.id', '=', 'construction_expenses.project_section_id')
            ->where('construction_expenses.company_id', $companyId)
            ->where('construction_expenses.project_id', $project->id)
            ->whereNull('construction_expenses.deleted_at')
            ->whereIn('construction_expenses.status', ProjectBudget::COUNTED_EXPENSES)
            ->orderByDesc('construction_expenses.expense_date')->orderByDesc('construction_expenses.id')
            ->get([
                'construction_expenses.id', 'construction_expenses.expense_no', 'construction_expenses.description', 'construction_expenses.paid_to', 'construction_expenses.amount',
                'construction_expenses.currency_code', 'construction_expenses.expense_date', 'construction_expenses.status', 'construction_expenses.updated_at',
                'construction_expenses.expense_category_id', 'expense_categories.name as category', 'project_sections.name as section',
            ]);
        $expenses = $this->attachWho($companyId, 'construction_expenses', $expenses);
        $sameCurrency = fn ($expense) => $expense->currency_code === $project->currency_code;

        $byCategory = $expenses->groupBy(fn ($expense) => $expense->expense_category_id ?? 0)->map(fn (Collection $rows) => [
            'id' => $rows->first()->expense_category_id,
            'name' => $rows->first()->category ?? 'Other Expenses',
            'count' => $rows->count(),
            'subtotal' => round((float) $rows->filter($sameCurrency)->sum('amount'), 2),
            'expenses' => $rows->map(fn ($expense) => [
                'id' => $expense->id,
                'expense_no' => $expense->expense_no,
                'description' => $expense->description,
                'paid_to' => $expense->paid_to,
                'section' => $expense->section,
                'amount' => (float) $expense->amount,
                'currency_code' => $expense->currency_code,
                'expense_date' => $expense->expense_date,
                'status' => $expense->status,
                'updated_at' => $expense->updated_at,
                'who' => $expense->who,
                'who_action' => $expense->who_action,
            ])->values()->all(),
        ])->sortByDesc('subtotal')->values();

        return [$byCategory, $expenses->reject($sameCurrency)->count()];
    }

    /** Approved supplier invoices of the project's purchase orders. */
    private function supplierCosts(object $project, ?int $companyId = null): array
    {
        $rows = DB::table('supplier_invoices')->join('purchase_orders', 'purchase_orders.id', '=', 'supplier_invoices.purchase_order_id')->leftJoin('suppliers', 'suppliers.id', '=', 'purchase_orders.supplier_id')
            ->where('purchase_orders.project_id', $project->id)->when($project->id === null, fn ($query) => $query->where('supplier_invoices.company_id', $companyId))->whereIn('supplier_invoices.status', ['approved', 'partially_paid', 'paid'])
            ->get(['supplier_invoices.id', 'supplier_invoices.invoice_no', 'supplier_invoices.invoice_date', 'supplier_invoices.total_amount', 'supplier_invoices.currency_code', 'supplier_invoices.status', 'suppliers.name as supplier'])
            ->map(fn ($row) => ['id' => "supplier-{$row->id}", 'expense_no' => $row->invoice_no, 'description' => 'Supplier invoice', 'paid_to' => $row->supplier, 'amount' => (float) $row->total_amount,
                'currency_code' => $row->currency_code, 'expense_date' => $row->invoice_date, 'status' => $row->status]);

        return $rows->isEmpty() ? [] : [$this->costGroup($project, 'suppliers', 'Supplier invoices', $rows)];
    }

    /** One group of the Expenses tab that is not an expense category. */
    private function costGroup(object $project, string $id, string $name, Collection $rows): array
    {
        $rows = $rows->map(fn ($row) => $row + ['expense_no' => null, 'paid_to' => null, 'section' => null, 'currency_code' => $project->currency_code, 'who' => null, 'who_action' => null])
            ->sortByDesc('expense_date')->values();

        return ['id' => $id, 'name' => $name, 'count' => $rows->count(), 'subtotal' => round((float) $rows->where('currency_code', $project->currency_code)->sum('amount'), 2), 'expenses' => $rows->all()];
    }

    /** The sections costs are shown in: those of the project, and always Other Expenses, or costs of no section would be in the total but in none of them. */
    private function costSections(object $project): Collection
    {
        $sections = DB::table('project_sections')->where('project_id', $project->id)->orderBy('sort_order')->get(['code', 'name']);
        $sections = $sections->isEmpty() ? collect(config('construction.project_sections'))->map(fn ($section) => (object) $section) : $sections;
        if ($sections->every(fn ($section) => ProjectBudget::hasLimit($section))) {
            $sections->push((object) collect(config('construction.project_sections'))->firstWhere('code', 'other'));
        }

        return $sections;
    }

    /** Workers, material invoices and rentals, as entered in the Breakdown. */
    private function workCosts(object $project): array
    {
        $number = fn ($value) => rtrim(rtrim(number_format((float) $value, 2), '0'), '.');
        $rows = ['workers' => [], 'materials' => [], 'rentals' => []];
        foreach ($this->breakdown($project)['sections'] as $section) {
            foreach ($section['items'] as $part) {
                $lines = collect($part['children']);
                foreach ($lines->whereNotNull('floor_no') as $floor) {
                    foreach (collect($floor['children'])->where('type', 'labour') as $line) {
                        $rows['workers'][] = [
                            'id' => "work-{$line['id']}", 'part' => $part['id'], 'description' => "{$part['name']} · {$floor['name']} · {$number($line['quantity'])} m² × {$number($line['unit_price'])}", 'paid_to' => $line['worker_name'],
                            'section' => $section['name'], 'amount' => $line['planned_total'], 'expense_date' => LocalTime::ofStamp($line['created_at']), 'status' => $line['payment_status'], 'who' => $line['who'], 'who_action' => $line['who_action'],
                        ];
                    }
                }
                foreach ($part['invoices'] as $invoice) {
                    $items = $lines->filter(fn ($line) => mb_strtolower((string) $line['invoice_no']) === mb_strtolower($invoice['invoice_no']));
                    $rows['materials'][] = [
                        'id' => "invoice-{$invoice['id']}", 'part' => $part['id'], 'expense_no' => $invoice['invoice_no'], 'description' => $items->pluck('name')->unique()->join(', '),
                        'section' => $section['name'], 'amount' => $invoice['total'], 'expense_date' => $invoice['invoice_date'] ?? LocalTime::ofStamp($items->first()['created_at'] ?? null), 'status' => $invoice['payment_status'], 'who' => $items->last()['who'], 'who_action' => $items->last()['who_action'],
                    ];
                }
                foreach ($lines->where('type', 'rental') as $line) {
                    $rows['rentals'][] = [
                        'id' => "rental-{$line['id']}", 'part' => $part['id'], 'description' => "{$line['name']} · {$number($line['quantity'])} days × {$number($line['unit_price'])}",
                        'section' => $section['name'], 'amount' => $line['planned_total'], 'expense_date' => $line['start_date'] ?? LocalTime::ofStamp($line['created_at']), 'status' => $line['payment_status'], 'who' => $line['who'], 'who_action' => $line['who_action'],
                    ];
                }
            }
        }

        return collect(['workers' => 'Workers', 'materials' => 'Materials', 'rentals' => 'Rentals'])->filter(fn ($name, $id) => $rows[$id] !== [])
            ->map(fn ($name, $id) => $this->costGroup($project, $id, $name, collect($rows[$id])))->values()->all();
    }

    /** Days worked on the project, one row per employee, and monthly salaries charged to it. The same salaries as in the project's profit. */
    private function salaryCosts(object $project, ?string $from = null, ?string $to = null, ?int $companyId = null): array
    {
        $name = "TRIM(CONCAT(employees.first_name, ' ', employees.last_name)) as name";
        $wages = DB::table('attendance_details')->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')->join('employees', 'employees.id', '=', 'attendance_details.employee_id')
            ->where('attendance.project_id', $project->id)->where('attendance_details.status', 'present')->where('attendance_details.amount', '>', 0)
            ->when($from, fn ($query) => $query->where('attendance.attendance_date', '>=', $from))->when($to, fn ($query) => $query->where('attendance.attendance_date', '<=', $to))
            ->groupBy('employees.id', 'employees.first_name', 'employees.last_name')
            ->selectRaw("employees.id, {$name}, COUNT(*) as days, SUM(attendance_details.amount) as amount, MAX(attendance.attendance_date) as date")->get()
            // A week is paid for all its projects together, so these rows have no paid mark of their own.
            ->map(fn ($row) => ['id' => "wage-{$row->id}", 'description' => $row->days . ($row->days == 1 ? ' day worked' : ' days worked'), 'paid_to' => $row->name, 'amount' => (float) $row->amount, 'currency_code' => 'USD', 'expense_date' => $row->date, 'status' => null]);
        $payroll = DB::table('payroll_records')->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')->join('employees', 'employees.id', '=', 'payroll_records.employee_id')
            ->where('payroll_records.project_id', $project->id)->whereNull('payroll_periods.deleted_at')->whereIn('payroll_records.status', ['approved', 'paid'])
            ->when($project->id === null, fn ($query) => $query->where('payroll_periods.company_id', $companyId))
            ->selectRaw("payroll_records.id, {$name}, payroll_periods.name as period, COALESCE(payroll_records.charged_at, payroll_periods.end_date) as date, payroll_records.net_amount as amount, payroll_records.status")->get()
            ->map(fn ($row) => ['id' => "payroll-{$row->id}", 'description' => $row->period, 'paid_to' => $row->name, 'amount' => (float) $row->amount, 'currency_code' => 'USD', 'expense_date' => $row->date, 'status' => $row->status]);

        return array_values(array_filter([$this->costGroup($project, 'wages', 'Wages', $wages), $this->costGroup($project, 'payroll', 'Payroll', $payroll)], fn ($group) => $group['count'] > 0));
    }

    /** Moving money between sections raises a limit, so it needs the same permission as approving extra money. */
    public function updateSections(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'manage extra money');
        $project = $this->project($companyId, $projectId);
        $this->ensureSections($project);
        $data = $request->validate([
            'sections' => ['required', 'array'],
            'sections.*.id' => ['required', 'integer', 'distinct'],
            'sections.*.budget_percent' => ['required', 'numeric', 'min:0', 'max:100', 'decimal:0,2'],
        ]);

        DB::transaction(function () use ($companyId, $project, $data, $request) {
            $current = DB::table('project_sections')->where('project_id', $project->id)
                ->orderBy('id')->lockForUpdate()->pluck('budget_percent', 'id');
            $next = collect($data['sections'])->pluck('budget_percent', 'id');

            abort_unless(
                $current->keys()->sort()->values()->all() === $next->keys()->sort()->values()->all(),
                422,
                'Send a percentage for every section of this project.'
            );
            abort_unless(round((float) $next->sum(), 2) === 100.0, 422, 'Section percentages must add up to 100%.');

            foreach ($next as $id => $percent) {
                DB::table('project_sections')->where('id', $id)->update(['budget_percent' => $percent, 'updated_at' => now()]);
            }
            $this->audit($companyId, $request, 'updated', 'project_sections', $project->id, $current->all(), $next->all());
        });

        return $this->successResponse($this->breakdown($project), 'Budget split updated.');
    }

    /**
     * Divides Structural into Sub-structure (below the ground) and Super-structure (the floors), which share its percentage, or joins them again.
     * What is already entered in Structural stays in Super-structure.
     */
    public function updateStructure(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'manage extra money');
        $project = $this->project($companyId, $projectId);
        $this->ensureSections($project);
        $data = $request->validate([
            'divided' => ['required', 'boolean'],
            'sub_percent' => ['required_if:divided,true', 'numeric', 'gt:0', 'lt:100', 'decimal:0,2'],
        ]);
        $divide = $request->boolean('divided');

        DB::transaction(function () use ($companyId, $project, $data, $divide, $request) {
            DB::table('projects')->where('id', $project->id)->lockForUpdate()->value('id');
            $sections = ProjectBudget::sections($project->id)->keyBy('code');
            $main = $sections->get($divide ? 'structural' : 'super_structure');
            abort_if(! $main, 409, $divide ? 'Structural is already divided in this project.' : 'Structural is not divided in this project.');
            $old = $sections->map(fn ($section) => (float) $section->budget_percent)->all();

            if ($divide) {
                $left = round((float) $main->budget_percent - (float) $data['sub_percent'], 2);
                abort_if($left <= 0, 422, 'Sub-structure must be less than the ' . (float) $main->budget_percent . '% of Structural, so something is left for Super-structure.');
                DB::table('project_sections')->where('project_id', $project->id)->where('sort_order', '>=', $main->sort_order)->increment('sort_order');
                DB::table('project_sections')->where('id', $main->id)->update(['code' => 'super_structure', 'name' => 'Super-structure', 'budget_percent' => $left, 'updated_at' => now()]);
                DB::table('project_sections')->insert(['company_id' => $project->company_id, 'project_id' => $project->id, 'code' => 'sub_structure', 'name' => 'Sub-structure',
                    'budget_percent' => $data['sub_percent'], 'sort_order' => $main->sort_order, 'created_at' => now(), 'updated_at' => now()]);
                ProjectBudget::abortIfAlreadyUsed($project->id, 'Structural cannot be divided like this.', $main->id);
            } else {
                $sub = $sections['sub_structure'];
                abort_if($this->isUsed($sub->id), 409, 'Sub-structure already has costs or work in it, so it cannot be joined with Super-structure again.');
                DB::table('project_items')->where('project_section_id', $sub->id)->whereNotNull('parent_id')->delete();
                DB::table('project_sections')->where('id', $sub->id)->delete();
                DB::table('project_sections')->where('id', $main->id)->update(['code' => 'structural', 'name' => 'Structural',
                    'budget_percent' => round((float) $sub->budget_percent + (float) $main->budget_percent, 2), 'updated_at' => now()]);
            }
            $this->ensureParts($project);
            $this->audit($companyId, $request, 'updated', 'project_sections', $project->id, $old,
                ProjectBudget::sections($project->id)->mapWithKeys(fn ($section) => [$section->code => (float) $section->budget_percent])->all());
        });

        return $this->successResponse($this->breakdown($project), $divide ? 'Structural divided.' : 'Structural joined again.');
    }

    /** Whether anything was entered in a section, other than the parts and floors it starts with. */
    private function isUsed(int $sectionId): bool
    {
        return DB::table('project_items')->where('project_section_id', $sectionId)
            ->where(fn ($item) => $item->where(fn ($own) => $own->whereNull('code')->whereNull('floor_no'))
                ->orWhere('progress', '>', 0)->orWhere('planned_amount', '>', 0)->orWhereNotNull('notes'))->exists()
            || DB::table('project_budget_extras')->where('project_section_id', $sectionId)->exists()
            || DB::table('construction_expenses')->where('project_section_id', $sectionId)->whereNull('deleted_at')->exists();
    }

    /** The customer adds floors and money to the contract. The new total gives every section its share, and the new floors appear in every part. */
    public function storeContractAddition(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'floors_added' => ['nullable', 'integer', 'min:0', 'max:100'],
            'amount' => ['required', 'numeric', 'gt:0', 'max:999999999999', 'decimal:0,2'],
            'addition_date' => ['required', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ] + $this->contractFileRules(false));
        $files = $data['files'] ?? [];
        unset($data['files']);
        $data['addition_date'] = LocalTime::from($data['addition_date']);
        $data['floors_added'] = (int) ($data['floors_added'] ?? 0);

        $this->withContractFiles($files, $project->id, function (array $saved) use ($companyId, $project, $data, $request) {
            $current = DB::table('projects')->where('id', $project->id)->lockForUpdate()->first();
            $floors = (int) $current->floors + $data['floors_added'];
            abort_if($data['floors_added'] > 0 && ! $current->floors, 422, "Enter the project's number of floors first, then add the new ones.");
            abort_if($data['floors_added'] > 0 && $floors > 100, 422, 'A project can have at most 100 floors.');
            $id = DB::table('project_contract_additions')->insertGetId($data + ['company_id' => $companyId, 'project_id' => $project->id, 'created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'project_contract_additions', $id, [], $data);
            $this->addContractFiles($companyId, $request, $project->id, $id, $saved);
            ProjectWork::keepCompleted($project->id, fn () => $this->changeContract($companyId, $request, $current, $data['floors_added'], (float) $data['amount']));
        });

        return $this->createdResponse($this->breakdown($this->project($companyId, $projectId)), 'Contract updated.');
    }

    /** Photos or PDFs of the first contract, or of one that was added later. */
    public function storeContractFiles(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'addition_id' => ['nullable', 'integer', Rule::exists('project_contract_additions', 'id')->where('project_id', $project->id)],
        ] + $this->contractFileRules(true));

        $this->withContractFiles($data['files'], $project->id, fn (array $saved) => $this->addContractFiles($companyId, $request, $project->id, isset($data['addition_id']) ? (int) $data['addition_id'] : null, $saved));

        return $this->createdResponse($this->breakdown($project), 'Contract file added.');
    }

    public function destroyContractFile(Request $request, int $fileId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        DB::transaction(function () use ($companyId, $fileId, $request) {
            $file = DB::table('project_contract_files')->where('company_id', $companyId)->where('id', $fileId)->lockForUpdate()->first();
            abort_if(! $file, 404, 'File not found.');
            DeletedRecords::remove($request, 'project_contract_files', $file);
            $this->audit($companyId, $request, 'deleted', 'project_contract_files', $fileId, (array) $file, $request->only('reason'));
        });

        return $this->noContentResponse('Contract file deleted.');
    }

    private function contractFileRules(bool $required): array
    {
        return [
            'files' => [$required ? 'required' : 'nullable', 'array', 'max:10'],
            'files.*' => ['file', 'mimes:jpeg,png,jpg,webp,pdf', 'max:10240'],
        ];
    }

    /** Saves the uploaded files and runs $change with them; when it fails the files are removed again. */
    private function withContractFiles(array $files, int $projectId, callable $change): void
    {
        $folder = "upload/construction/contracts/{$projectId}";
        $saved = [];
        try {
            foreach ($files as $file) {
                $name = Str::limit($file->getClientOriginalName(), 177);
                $path = Str::uuid() . '.' . $file->extension();
                $file->move(public_path($folder), $path);
                $saved[] = ['name' => $name, 'image_url' => "/{$folder}/{$path}"];
            }
            DB::transaction(fn () => $change($saved));
        } catch (\Throwable $error) {
            array_map(fn ($file) => DeletedRecords::deleteFile($file['image_url']), $saved);
            throw $error;
        }
    }

    private function addContractFiles(int $companyId, Request $request, int $projectId, ?int $additionId, array $saved): void
    {
        foreach ($saved as $file) {
            $values = $file + ['company_id' => $companyId, 'project_id' => $projectId, 'addition_id' => $additionId];
            $id = DB::table('project_contract_files')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'project_contract_files', $id, [], $values);
        }
    }

    public function destroyContractAddition(Request $request, int $additionId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $projectId = (int) DB::table('project_contract_additions')->where('company_id', $companyId)->where('id', $additionId)->value('project_id');
        $this->project($companyId, $projectId);

        DB::transaction(function () use ($companyId, $projectId, $additionId, $request) {
            $project = DB::table('projects')->where('id', $projectId)->lockForUpdate()->first();
            $addition = DB::table('project_contract_additions')->where('id', $additionId)->lockForUpdate()->first();
            abort_if(! $addition, 404, 'Record not found.');
            DeletedRecords::remove($request, 'project_contract_additions', $addition);
            $this->audit($companyId, $request, 'deleted', 'project_contract_additions', $additionId, (array) $addition, $request->only('reason'));
            $this->changeContract($companyId, $request, $project, -$addition->floors_added, -(float) $addition->amount);

            $kept = DB::table('project_items')->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')
                ->where('project_sections.project_id', $projectId)->where('floor_no', '>', (int) $project->floors - $addition->floors_added)
                ->orderBy('floor_no')->value('project_items.name');
            abort_if($addition->floors_added > 0 && $kept !== null, 409, "Work is already entered on the {$kept}, so this addition cannot be deleted.");
            ProjectBudget::abortIfAlreadyUsed($projectId, 'This addition cannot be deleted.');
        });

        return $this->noContentResponse('Addition deleted.');
    }

    /** Extra money for one section, on top of its share: a fixed amount, or a percent of the contract as it is now. */
    public function storeBudgetExtra(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'manage extra money');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'amount' => ['required_without:percent', 'prohibits:percent', 'numeric', 'gt:0', 'max:999999999999', 'decimal:0,2'],
            'percent' => ['numeric', 'gt:0', 'max:100', 'decimal:0,2'],
            'reason' => ['required', 'string', 'min:5', 'max:2000'],
        ]);
        $section = DB::table('project_sections')->find($data['project_section_id']);
        abort_unless(ProjectBudget::hasLimit($section), 422, "{$section->name} has no limit, so it needs no extra money.");

        DB::transaction(function () use ($companyId, $project, $data, $request) {
            $contract = (float) DB::table('projects')->where('id', $project->id)->lockForUpdate()->value('contract_amount');
            $data['amount'] ??= round($contract * $data['percent'] / 100, 2);
            abort_if($data['amount'] <= 0, 422, 'This project has no contract amount, so a percent of it is nothing. Enter a fixed amount instead.');
            $values = $data + ['company_id' => $companyId, 'approved_by' => $request->user()->id];
            $id = DB::table('project_budget_extras')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'approved', 'project_budget_extras', $id, [], $values);
        });

        return $this->createdResponse($this->breakdown($project), 'Extra money approved.');
    }

    public function destroyBudgetExtra(Request $request, int $extraId)
    {
        $companyId = $this->authorizeCompany($request, 'manage extra money');
        $projectId = (int) DB::table('project_budget_extras')->join('project_sections', 'project_sections.id', '=', 'project_budget_extras.project_section_id')
            ->where('project_budget_extras.company_id', $companyId)->where('project_budget_extras.id', $extraId)->value('project_sections.project_id');
        $this->project($companyId, $projectId);

        DB::transaction(function () use ($companyId, $projectId, $extraId, $request) {
            DB::table('projects')->where('id', $projectId)->lockForUpdate()->value('id');
            $extra = DB::table('project_budget_extras')->where('id', $extraId)->lockForUpdate()->first();
            abort_if(! $extra, 404, 'Record not found.');
            DeletedRecords::remove($request, 'project_budget_extras', $extra);
            $this->audit($companyId, $request, 'deleted', 'project_budget_extras', $extraId, (array) $extra, $request->only('reason'));
            ProjectBudget::abortIfAlreadyUsed($projectId, 'This extra money cannot be deleted.', (int) $extra->project_section_id);
        });

        return $this->noContentResponse('Extra money deleted.');
    }

    /** Adds to (or takes from) the project's total contract and floors, and gives every part its floor lines. */
    private function changeContract(int $companyId, Request $request, object $project, int $floors, float $amount): void
    {
        $values = ['contract_amount' => round((float) $project->contract_amount + $amount, 2)]
            + ($floors ? ['floors' => (int) $project->floors + $floors] : []);
        DB::table('projects')->where('id', $project->id)->update($values + ['updated_at' => now()]);
        $this->audit($companyId, $request, 'updated', 'projects', $project->id, array_intersect_key((array) $project, $values), $values);
        $project = DB::table('projects')->find($project->id);
        $this->ensureSections($project);
        $this->ensureParts($project);
    }

    public function storeItem(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        if ($request->input('type') === 'labour') {
            return $this->storeWorkerLine($request, $companyId, $project);
        }
        if ($request->input('type') === 'rental') {
            return $this->storeRental($request, $companyId, $project);
        }
        if (! $request->filled('parent_id')) {
            return $this->storePart($request, $companyId, $project);
        }
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'parent_id' => [
                'nullable', 'integer',
                Rule::exists('project_items', 'id')->where('project_section_id', $request->integer('project_section_id')),
            ],
        ] + $this->itemRules($companyId, true));

        $id = ProjectBudget::guard($project->id, function () use ($companyId, $data, $request) {
            $values = $this->withoutMaterialForWork($data, $data['type']);
            $parent = isset($data['parent_id']) ? DB::table('project_items')->where('id', $data['parent_id'])->lockForUpdate()->first() : null;
            abort_if($parent?->code === 'rental', 422, 'Only rented items go in Rentals.');
            if ($parent?->code === 'material') {
                abort_unless($data['type'] === 'material' && isset($data['material_id']), 422, 'Choose the material from the materials list.');
                abort_if(
                    isset($data['material_id']) && DB::table('project_items')->where('parent_id', $parent->id)->where('material_id', $data['material_id'])->exists(),
                    409,
                    'This material is already in the list. Edit it instead.'
                );
            }
            $values['planned_amount'] = $values['planned_amount'] ?? 0;
            $id = DB::table('project_items')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Item added.');
    }

    /**
     * A part is added by its name, and by its place among the other parts. Like Faryamo and Feyrole it gets one line per floor of the project,
     * and its workers are paid per m² on those floors.
     */
    private function storePart(Request $request, int $companyId, object $project)
    {
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'name' => ['required', 'string', 'max:180'],
            'order_no' => ['nullable', 'integer', 'min:1', 'max:999'],
        ]);

        $id = ProjectWork::keepCompleted($project->id, function () use ($companyId, $project, $data, $request) {
            $values = ['project_section_id' => $data['project_section_id'], 'parent_id' => null, 'type' => 'work', 'name' => trim($data['name']), 'has_floors' => true, 'planned_amount' => 0];
            $id = DB::table('project_items')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->matchFloors($data['project_section_id'], $id, $this->floorNames((int) $data['project_section_id'], $project));
            $this->placePart((int) $data['project_section_id'], $id, isset($data['order_no']) ? (int) $data['order_no'] : null);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Part added.');
    }

    /** The name of a part added by name, and the place of any part. */
    private function updatePart(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate([
            'name' => ['sometimes', 'string', 'max:180'],
            'order_no' => ['sometimes', 'integer', 'min:1', 'max:999'],
        ]);
        abort_if($data === [], 422, 'No editable fields were provided.');
        $projectId = $this->projectIdOf($itemId);

        $part = DB::transaction(function () use ($request, $companyId, $projectId, $itemId, $data) {
            DB::table('projects')->where('id', $projectId)->lockForUpdate()->value('id');
            $part = $this->lockItem($companyId, $itemId);
            abort_if(isset($data['name']) && $this->isFixed($part), 422, "{$part->name} cannot be renamed.");
            if (isset($data['name'])) {
                DB::table('project_items')->where('id', $itemId)->update(['name' => trim($data['name'])]);
            }
            if (isset($data['order_no'])) {
                $this->placePart((int) $part->project_section_id, $itemId, (int) $data['order_no']);
            }
            DB::table('project_items')->where('id', $itemId)->update(['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $part, $data);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($part, 'Part updated.');
    }

    /** Puts a part at a place (1 is first) and numbers all parts of the section again. Without a place it goes after the last work part. */
    private function placePart(int $sectionId, int $partId, ?int $place): void
    {
        $code = DB::table('project_sections')->where('id', $sectionId)->value('code');
        $others = $this->inOrder($code, DB::table('project_items')->where('project_section_id', $sectionId)->whereNull('parent_id')->where('id', '!=', $partId)->get());
        $place ??= $others->filter(fn ($part) => ! in_array($part->code, self::LAST_PARTS, true))->keys()->max() + 2;
        $ids = $others->pluck('id')->all();
        array_splice($ids, $place - 1, 0, [$partId]);
        foreach ($ids as $index => $id) {
            DB::table('project_items')->where('id', $id)->update(['sort_order' => $index + 1]);
        }
    }

    /** Parts by the order people gave them; until then as in config/construction.php, then parts added by name, then Material and Rentals. */
    private function inOrder(string $sectionCode, Collection $parts): Collection
    {
        $position = array_flip(array_column(config("construction.project_parts.{$sectionCode}", []), 'code'));

        return $parts->sortBy(fn ($part) => [
            $part->sort_order ?? PHP_INT_MAX,
            in_array($part->code, self::LAST_PARTS, true) ? 2 : ($part->code === null ? 1 : 0),
            $position[$part->code] ?? PHP_INT_MAX,
            $part->id,
        ])->values();
    }

    public function updateItem(Request $request, int $itemId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $type = DB::table('project_items')->where('id', $itemId)->value('type');
        // Any part can be moved; a part with floors added by name has nothing else to change than its name and place.
        if (DB::table('project_items')->where('id', $itemId)->whereNull('parent_id')
            ->where(fn ($part) => $part->whereRaw($request->has('order_no') ? '1 = 1' : '1 = 0')->orWhere(fn ($named) => $named->whereNull('code')->where('has_floors', true)))->exists()) {
            return $this->updatePart($request, $companyId, $itemId);
        }
        if ($type === 'rental') {
            return $this->updateRental($request, $companyId, $itemId);
        }
        if ($type === 'labour') {
            return $this->updateWorkerLine($request, $companyId, $itemId);
        }
        if ($type === 'material' && $this->isInvoiceRow($itemId)) {
            return $this->updateMaterialRow($request, $companyId, $itemId);
        }
        $data = $request->validate($this->itemRules($companyId, false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $item = ProjectBudget::guard($this->projectIdOf($itemId), function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            if ($this->isFixed($item)) {
                $data = array_diff_key($data, array_flip(['type', 'name', 'material_id']));
                abort_if($data === [], 422, "{$item->name} cannot be renamed.");
            }
            abort_if($item->floor_no !== null && ($data['progress'] ?? 0) > 0 && ! $this->hasEngineer($itemId), 422, 'Assign an engineer to this floor first.');
            $values = $this->withoutMaterialForWork($data, $data['type'] ?? $item->type);
            if (array_key_exists('planned_amount', $values)) {
                $values['planned_amount'] = $values['planned_amount'] ?? 0;
            }
            DB::table('project_items')->where('id', $itemId)->update($values + ['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $item, $values);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($item, 'Item updated.');
    }

    public function destroyItem(Request $request, int $itemId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->only('reason');

        ProjectBudget::guard($this->projectIdOf($itemId), function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            abort_if($this->isFixed($item), 409, "{$item->name} is a fixed part of the breakdown, so it cannot be deleted.");
            // The floor lines of a part added by name go with it, once nothing is entered on them.
            if ($item->parent_id === null && $item->has_floors) {
                $floors = DB::table('project_items')->where('parent_id', $itemId)->whereNotNull('floor_no')->pluck('id');
                abort_if(DB::table('project_items')->whereIn('parent_id', $floors)->exists(), 409, "Delete the lines entered in {$item->name} first.");
                DB::table('project_items')->whereIn('id', $floors)->delete();
            }
            abort_if(DB::table('project_items')->where('parent_id', $itemId)->exists(), 409, 'Delete the items inside this one first.');
            DeletedRecords::remove($request, 'project_items', $item);
            if ($item->invoice_no !== null) {
                ProjectPayments::checkInvoice((int) $item->parent_id, $item->invoice_no);
            }
            $this->audit($companyId, $request, 'deleted', 'project_items', $itemId, (array) $item, $data);
        });

        return $this->noContentResponse('Item deleted.');
    }

    /**
     * Adds the rows of one supplier invoice to a Material part. Every row keeps the invoice number and the uploaded invoice,
     * and costs quantity × price.
     */
    public function storeMaterialInvoice(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'parent_id' => ['required', 'integer'],
            'invoice_no' => ['required', 'string', 'max:80'],
            'invoice_date' => ['nullable', 'date'],
            'invoice_file' => ['nullable', 'file', 'mimes:jpeg,png,jpg,webp,pdf', 'max:10240'],
            'rows' => ['required', 'array', 'min:1', 'max:200'],
            'rows.*.material_id' => ['required', 'integer', Rule::exists('materials', 'id')->where('company_id', $companyId)->where('is_active', true)->whereNull('deleted_at')],
            'rows.*.quantity' => ['required', 'numeric', 'gt:0', 'max:999999999'],
            'rows.*.unit_price' => ['required', 'numeric', 'gt:0', 'max:999999999999'],
            'discount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'tax' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
        ], ['rows.*.material_id.*' => 'Choose the item from the materials list.']);
        $invoiceNo = trim($data['invoice_no']);
        $file = $this->saveInvoiceFile($data['invoice_file'] ?? null, $project->id);

        try {
            $ids = ProjectBudget::guard($project->id, function () use ($companyId, $project, $data, $request, $invoiceNo, $file) {
                $part = $this->lockItem($companyId, (int) $data['parent_id']);
                $section = DB::table('project_sections')->find($part->project_section_id);
                abort_unless($part->code === 'material' && $part->parent_id === null && (int) $section->project_id === (int) $project->id, 422, 'Choose a Material part of this project.');
                // More rows of an invoice that was already uploaded keep its file.
                $file ??= DB::table('project_items')->where('parent_id', $part->id)->where('invoice_no', $invoiceNo)->whereNotNull('invoice_file')->value('invoice_file');

                $materials = $this->materials(array_column($data['rows'], 'material_id'));
                $ids = collect($data['rows'])->map(function ($row) use ($companyId, $part, $request, $invoiceNo, $file, $materials) {
                    $values = $this->materialValues($row, $materials[$row['material_id']]) + [
                        'project_section_id' => $part->project_section_id,
                        'parent_id' => $part->id,
                        'type' => 'material',
                        'invoice_no' => $invoiceNo,
                        'invoice_file' => $file,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ];
                    $id = DB::table('project_items')->insertGetId($values);
                    $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

                    return $id;
                })->all();
                $this->saveInvoiceCharges($companyId, $request, $part->id, $invoiceNo, $data);
                ProjectPayments::checkInvoice((int) $part->id, $invoiceNo);

                return $ids;
            });
        } catch (\Throwable $error) {
            $this->forgetNewFile($data['invoice_file'] ?? null, $file);
            throw $error;
        }

        return $this->createdResponse(DB::table('project_items')->whereIn('id', $ids)->orderBy('id')->get(), 'Invoice added.');
    }

    /** One row of an invoice. Sent as POST with _method=PATCH when a new invoice file comes with it. */
    private function updateMaterialRow(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate([
            'invoice_no' => ['sometimes', 'string', 'max:80'],
            'invoice_date' => ['nullable', 'date'],
            'invoice_file' => ['nullable', 'file', 'mimes:jpeg,png,jpg,webp,pdf', 'max:10240'],
            'material_id' => ['sometimes', 'integer', Rule::exists('materials', 'id')->where('company_id', $companyId)->whereNull('deleted_at')],
            'quantity' => ['sometimes', 'numeric', 'gt:0', 'max:999999999'],
            'unit_price' => ['sometimes', 'numeric', 'gt:0', 'max:999999999999'],
            'discount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'tax' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
        ], ['material_id.*' => 'Choose the item from the materials list.']);
        abort_if($data === [], 422, 'No editable fields were provided.');
        $projectId = $this->projectIdOf($itemId);
        $file = $this->saveInvoiceFile($data['invoice_file'] ?? null, $projectId);

        try {
            $row = ProjectBudget::guard($projectId, function () use ($companyId, $itemId, $data, $request, $file) {
                $row = $this->lockItem($companyId, $itemId);
                // A row keeps its material when that was made inactive since, but cannot change to an inactive one.
                $material = isset($data['material_id']) && (int) $data['material_id'] !== (int) $row->material_id ? $this->materials([$data['material_id']])->first() : null;
                abort_if($material && ! $material->is_active, 422, "{$material?->name} is inactive. Choose another material.");
                $values = $this->materialValues($data + ['quantity' => $row->quantity, 'unit_price' => $row->unit_price ?? 0], $material);
                if (isset($data['invoice_no'])) {
                    $values['invoice_no'] = trim($data['invoice_no']);
                }
                if ($file) {
                    $values['invoice_file'] = $file;
                }
                DB::table('project_items')->where('id', $itemId)->update($values + ['updated_at' => now()]);
                $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $row, $values);
                $this->saveInvoiceCharges($companyId, $request, (int) $row->parent_id, $values['invoice_no'] ?? $row->invoice_no, $data);
                // Also the invoice it was on before, when its number changed.
                foreach (array_unique([$row->invoice_no, $values['invoice_no'] ?? $row->invoice_no]) as $invoiceNo) {
                    ProjectPayments::checkInvoice((int) $row->parent_id, $invoiceNo);
                }

                return DB::table('project_items')->find($itemId);
            });
        } catch (\Throwable $error) {
            $this->forgetNewFile($data['invoice_file'] ?? null, $file);
            throw $error;
        }

        return $this->successResponse($row, 'Row updated.');
    }

    /** The chosen materials with the name of their category, by id. */
    private function materials(array $ids): Collection
    {
        return DB::table('materials')->leftJoin('material_categories', 'material_categories.id', '=', 'materials.material_category_id')
            ->whereIn('materials.id', $ids)->get(['materials.id', 'materials.name', 'materials.unit', 'materials.is_active', 'material_categories.name as category'])->keyBy('id');
    }

    /** Column values for an invoice row; its name, category and unit come from the materials list, and its total is quantity × price. */
    private function materialValues(array $row, ?object $material): array
    {
        $values = array_intersect_key($row, array_flip(['quantity', 'unit_price']));
        if ($material) {
            $values += ['material_id' => $material->id, 'name' => $material->name, 'category' => $material->category, 'unit' => $material->unit];
        }
        $values['planned_amount'] = round((float) $row['quantity'] * (float) $row['unit_price'], 2);

        return $values;
    }

    /**
     * Sets the date, discount and tax of an invoice when they are sent; otherwise an invoice keeps them (a new one starts today, at 0).
     * The discount cannot be more than what the invoice's rows cost.
     */
    private function saveInvoiceCharges(int $companyId, Request $request, int $partId, ?string $invoiceNo, array $data): void
    {
        if ($invoiceNo === null || $invoiceNo === '') {
            return;
        }
        $current = DB::table('project_material_invoices')->where('part_id', $partId)->where('invoice_no', $invoiceNo)->lockForUpdate()->first();
        $values = [
            'discount' => round((float) ($data['discount'] ?? $current->discount ?? 0), 2),
            'tax' => round((float) ($data['tax'] ?? $current->tax ?? 0), 2),
            'invoice_date' => isset($data['invoice_date']) ? LocalTime::day($data['invoice_date']) : ($current->invoice_date ?? LocalTime::day(LocalTime::now())),
        ];
        $rows = round((float) DB::table('project_items')->where('parent_id', $partId)->where('invoice_no', $invoiceNo)->sum('planned_amount'), 2);
        if ($values['discount'] > $rows) {
            throw ValidationException::withMessages(['discount' => "The discount cannot be more than the invoice's rows ({$rows})."]);
        }
        if ($current) {
            if ((float) $current->discount !== $values['discount'] || (float) $current->tax !== $values['tax'] || $current->invoice_date !== $values['invoice_date']) {
                DB::table('project_material_invoices')->where('id', $current->id)->update($values + ['updated_at' => now()]);
                $this->audit($companyId, $request, 'updated', 'project_material_invoices', $current->id, (array) $current, $values);
            }

            return;
        }
        $id = DB::table('project_material_invoices')->insertGetId($values + ['part_id' => $partId, 'invoice_no' => $invoiceNo, 'created_at' => now(), 'updated_at' => now()]);
        $this->audit($companyId, $request, 'created', 'project_material_invoices', $id, [], $values);
    }

    /** A row of a Material part that was entered from an invoice, or that has no materials-list link (older rows). */
    private function isInvoiceRow(int $itemId): bool
    {
        $item = DB::table('project_items')->find($itemId);
        $parent = $item?->parent_id ? DB::table('project_items')->find($item->parent_id) : null;

        return $parent?->code === 'material' && ($item->invoice_no !== null || $item->material_id === null);
    }

    private function saveInvoiceFile(?UploadedFile $file, int $projectId): ?string
    {
        if (! $file) {
            return null;
        }
        $folder = "upload/construction/material-invoices/{$projectId}";
        $name = Str::uuid() . '.' . $file->extension();
        $file->move(public_path($folder), $name);

        return "/{$folder}/{$name}";
    }

    /** Removes a file saved for a request that then failed. A file that already belonged to the invoice stays. */
    private function forgetNewFile(?UploadedFile $uploaded, ?string $path): void
    {
        if ($uploaded && $path) {
            File::delete(public_path(ltrim($path, '/')));
        }
    }

    /** A worker line goes under one floor of Faryamo or Feyrole. Its total is m² × price. */
    private function storeWorkerLine(Request $request, int $companyId, object $project)
    {
        $data = $request->validate($this->workerRules(true));

        $id = ProjectBudget::guard($project->id, function () use ($companyId, $project, $data, $request) {
            $floor = $this->workerFloor($companyId, (int) $data['parent_id'], (int) $project->id);
            $this->startFloor($floor->id);
            $values = $this->workerValues($data + $this->engineer((int) $project->id, (int) $data['engineer_id'])) + [
                'project_section_id' => $floor->project_section_id,
                'type' => 'labour',
                'payment_status' => 'unpaid',
                'created_at' => now(),
                'updated_at' => now(),
            ];
            $id = DB::table('project_items')->insertGetId($values);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Line added.');
    }

    private function updateWorkerLine(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate($this->workerRules(false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $line = ProjectBudget::guard($this->projectIdOf($itemId), function () use ($companyId, $itemId, $data, $request) {
            $line = $this->lockItem($companyId, $itemId);
            if (isset($data['parent_id']) && (int) $data['parent_id'] !== (int) $line->parent_id) {
                // It can move to another floor of the same part only.
                $floor = $this->workerFloor($companyId, (int) $data['parent_id']);
                $current = DB::table('project_items')->find($line->parent_id);
                abort_unless($floor->parent_id === $current?->parent_id, 422, 'Choose a floor of the same part.');
                $this->startFloor($floor->id);
            }
            // An engineer who has left the project stays on the lines they already have.
            if (isset($data['engineer_id']) && (int) $data['engineer_id'] !== (int) $line->engineer_id) {
                abort_if($line->payment_status !== 'unpaid', 409, 'This engineer was already paid for this work, so it cannot be given to someone else.');
                $data += $this->engineer($this->projectIdOf($itemId), (int) $data['engineer_id']);
            }
            $values = $this->workerValues($data + ['quantity' => $line->quantity, 'unit_price' => $line->unit_price]) + ['updated_at' => now()];
            DB::table('project_items')->where('id', $itemId)->update($values);
            ProjectPayments::matchWork($itemId);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $line, $values);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($line, 'Line updated.');
    }

    /** Something rented from someone else, in the Rentals part of a section. It costs days × price per day. */
    private function storeRental(Request $request, int $companyId, object $project)
    {
        $data = $request->validate(['parent_id' => ['required', 'integer']] + $this->rentalRules(true));

        $id = ProjectBudget::guard($project->id, function () use ($companyId, $project, $data, $request) {
            $part = $this->lockItem($companyId, (int) $data['parent_id']);
            abort_unless($part->code === 'rental' && $part->parent_id === null && $this->projectIdOf($part->id) === (int) $project->id, 422, 'Choose a Rentals part of this project.');
            $values = $this->rentalValues($data) + [
                'project_section_id' => $part->project_section_id,
                'parent_id' => $part->id,
                'type' => 'rental',
                'payment_status' => 'unpaid',
                'created_at' => now(),
                'updated_at' => now(),
            ];
            $id = DB::table('project_items')->insertGetId($values);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Rental added.');
    }

    private function updateRental(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate($this->rentalRules(false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $rental = ProjectBudget::guard($this->projectIdOf($itemId), function () use ($companyId, $itemId, $data, $request) {
            $rental = $this->lockItem($companyId, $itemId);
            abort_if($this->isFixed($rental), 422, "{$rental->name} cannot be renamed.");
            $values = $this->rentalValues($data + ['days' => (int) $rental->quantity, 'price_per_day' => $rental->unit_price]) + ['updated_at' => now()];
            DB::table('project_items')->where('id', $itemId)->update($values);
            ProjectPayments::matchWork($itemId);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $rental, $values);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($rental, 'Rental updated.');
    }

    private function rentalRules(bool $creating): array
    {
        $presence = $creating ? 'required' : 'sometimes';

        return [
            'name' => [$presence, 'string', 'max:180'],
            'days' => [$presence, 'integer', 'min:1', 'max:3650'],
            'price_per_day' => [$presence, 'numeric', 'decimal:0,2', 'gt:0', 'max:999999999'],
            'start_date' => [$presence, 'date'],
        ];
    }

    private function rentalValues(array $data): array
    {
        return array_filter([
            'name' => isset($data['name']) ? trim($data['name']) : null,
            'start_date' => isset($data['start_date']) ? LocalTime::day($data['start_date']) : null,
        ], fn ($value) => $value !== null) + [
            'quantity' => $data['days'],
            'unit' => 'day',
            'unit_price' => $data['price_per_day'],
            'planned_amount' => round((int) $data['days'] * (float) $data['price_per_day'], 2),
        ];
    }

    private function workerRules(bool $creating): array
    {
        $presence = $creating ? 'required' : 'sometimes';

        return [
            'parent_id' => [$presence, 'integer'],
            'engineer_id' => [$presence, 'integer'],
            'quantity' => [$presence, 'numeric', 'gt:0', 'max:999999999'],
            'unit_price' => [$presence, 'numeric', 'gt:0', 'max:999999999999'],
        ];
    }

    /** Column values for a worker line; the name it is listed under is the worker's. */
    private function workerValues(array $data): array
    {
        $values = array_intersect_key($data, array_flip(['parent_id', 'engineer_id', 'worker_name', 'worker_phone', 'quantity', 'unit_price']));
        if (isset($values['worker_name'])) {
            $values['name'] = $values['worker_name'];
        }
        $values['unit'] = 'm²';
        $values['planned_amount'] = round((float) $data['quantity'] * (float) $data['unit_price'], 2);

        return $values;
    }

    /** Name and phone of someone in the project's Engineers tab, for a worker line. */
    private function engineer(int $projectId, int $engineerId): array
    {
        $engineer = $this->engineers($projectId)->firstWhere('engineer_id', $engineerId);
        abort_if(! $engineer, 422, 'Choose an engineer of this project. Add them in the Engineers tab first.');

        return ['worker_name' => $engineer->name, 'worker_phone' => $engineer->phone];
    }

    private function engineers(int $projectId): Collection
    {
        return DB::table('project_engineers')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')
            ->where('project_engineers.project_id', $projectId)->orderBy('engineers.name')
            ->get(['engineers.id as engineer_id', 'engineers.name', 'engineers.phone']);
    }

    /** The floor a worker line goes under: a floor line of a part that has floors (Faryamo, Feyrole) in this company. */
    private function workerFloor(int $companyId, int $floorId, ?int $projectId = null): object
    {
        $floor = $this->lockItem($companyId, $floorId);
        $part = DB::table('project_items')->find($floor->parent_id);
        $section = DB::table('project_sections')->find($floor->project_section_id);
        abort_unless($floor->floor_no !== null && $part && $part->has_floors, 422, 'Choose one of the floors.');
        abort_if($projectId !== null && (int) $section->project_id !== $projectId, 422, 'Choose one of the floors.');

        return $floor;
    }

    /** Work on a floor is done by an engineer, so a floor without one has no progress. */
    private function hasEngineer(int $floorId): bool
    {
        return DB::table('project_items')->where('parent_id', $floorId)->where('type', 'labour')->exists();
    }

    /** The first engineer on a floor starts it at 0%, whatever was marked on it before. */
    private function startFloor(int $floorId): void
    {
        if (! $this->hasEngineer($floorId)) {
            DB::table('project_items')->where('id', $floorId)->update(['progress' => 0, 'updated_at' => now()]);
        }
    }

    private function breakdown(object $project): array
    {
        $sections = DB::table('project_sections')->where('project_id', $project->id)->orderBy('sort_order')->get();
        $items = DB::table('project_items')
            ->leftJoin('materials', 'materials.id', '=', 'project_items.material_id')
            ->whereIn('project_section_id', $sections->pluck('id'))
            // Floors from the ground up, and Material after the other parts.
            ->orderByRaw("COALESCE(project_items.code, '') = 'material', project_items.code IS NULL, project_items.floor_no IS NULL, project_items.floor_no, project_items.id")
            ->get(['project_items.*', 'materials.name as material_name']);
        $this->invoicesByPart = DB::table('project_material_invoices')->whereIn('part_id', $items->where('code', 'material')->pluck('id'))
            ->orderBy('invoice_no')->get()->groupBy('part_id');
        $this->workPayments = ProjectPayments::list(ProjectPayments::WORK, $items->whereIn('type', ProjectPayments::PAID_ITEMS)->pluck('id'));
        $this->invoicePayments = ProjectPayments::list(ProjectPayments::INVOICE, $this->invoicesByPart->flatten(1)->pluck('id'));
        $items = $this->attachWho($project->company_id, 'project_items', $items)->groupBy('project_section_id');

        // Expenses in another currency cannot be compared with the contract, so they are only counted.
        $expenses = DB::table('construction_expenses')->where('project_id', $project->id)->whereNull('deleted_at')
            ->whereIn('status', ProjectBudget::COUNTED_EXPENSES)
            ->get(['project_section_id', 'amount', 'currency_code', 'status']);
        [$comparable, $otherCurrency] = $expenses->partition(fn ($expense) => $expense->currency_code === $project->currency_code);

        $shares = ProjectBudget::shares($project, $sections);
        $used = ProjectBudget::used($project, $sections);
        $extras = DB::table('project_budget_extras')->leftJoin('users', 'users.id', '=', 'project_budget_extras.approved_by')
            ->whereIn('project_section_id', $sections->pluck('id'))->orderByDesc('project_budget_extras.id')
            ->get(['project_budget_extras.id', 'project_section_id', 'percent', 'amount', 'reason', 'users.name as approved_by', 'project_budget_extras.created_at as approved_at'])
            ->each(function ($extra) {
                $extra->amount = (float) $extra->amount;
                $extra->percent = $extra->percent === null ? null : (float) $extra->percent;
            })->groupBy('project_section_id');
        $additions = $this->attachWho($project->company_id, 'project_contract_additions',
            DB::table('project_contract_additions')->where('project_id', $project->id)->orderBy('addition_date')->orderBy('id')
                ->get(['id', 'floors_added', 'amount', 'addition_date', 'notes', 'created_at']))
            ->each(fn ($addition) => $addition->amount = (float) $addition->amount);

        // Who may not approve extra money sees only the limit it leads to.
        $seesExtra = (bool) request()->user()?->can('manage extra money');

        $breakdown = [
            'project_id' => $project->id,
            'currency_code' => $project->currency_code,
            'contract_amount' => (float) $project->contract_amount,
            'building_type' => $project->building_type,
            'floors' => $project->floors,
            // What was agreed first; the totals above include what the customer added later.
            'first_contract_amount' => round((float) $project->contract_amount - $additions->sum('amount'), 2),
            'first_floors' => $project->floors === null ? null : $project->floors - $additions->sum('floors_added'),
            'contract_additions' => $additions->all(),
            'contract_files' => DB::table('project_contract_files')->where('project_id', $project->id)->orderBy('id')->get(['id', 'addition_id', 'name', 'image_url'])->all(),
            'sections' => $sections->map(function ($section) use ($items, $comparable, $shares, $used, $extras, $seesExtra) {
                $approved = $extras->get($section->id, collect());
                $extra = round($approved->sum('amount'), 2);
                // Null when the section has no limit.
                $limit = ProjectBudget::hasLimit($section) ? round($shares[$section->id] + $extra, 2) : null;
                $byParent = $items->get($section->id, collect())->groupBy(fn ($item) => $item->parent_id ?? 0);
                $byParent->put(0, $this->inOrder($section->code, $byParent->get(0, collect())));
                $tree = $this->tree($byParent, 0);

                return [
                    'id' => $section->id,
                    'code' => $section->code,
                    'name' => $section->name,
                    'part_of' => in_array($section->code, ['sub_structure', 'super_structure'], true) ? 'Structural' : null,
                    'budget_percent' => (float) $section->budget_percent,
                    'allocated_amount' => $shares[$section->id],
                    'extra_amount' => $seesExtra ? $extra : null,
                    'limit_amount' => $limit,
                    'used_amount' => $used[$section->id],
                    'left_amount' => $limit === null ? null : round($limit - $used[$section->id], 2),
                    'extras' => $seesExtra ? $approved->values()->all() : [],
                    'planned_amount' => round(array_sum(array_column($tree, 'planned_total')), 2),
                    'progress' => $this->averageProgress($tree),
                    'exact_progress' => $this->average($tree),
                    ...$this->expenseTotals($comparable->where('project_section_id', $section->id)),
                    'items' => $tree,
                ];
            })->all(),
            'engineers' => $this->engineers($project->id)->all(),
            // The active materials of the company: what an invoice can choose from.
            'materials' => request()->user()->can('view materials') || request()->user()->can('edit projects')
                ? DB::table('materials')->leftJoin('material_categories', 'material_categories.id', '=', 'materials.material_category_id')
                    ->where('materials.company_id', $project->company_id)->where('materials.is_active', true)->whereNull('materials.deleted_at')
                    ->orderBy('materials.name')->get(['materials.id', 'materials.code', 'materials.name', 'materials.unit', 'material_categories.name as category'])
                : [],
            'unassigned_expenses' => $this->expenseTotals($comparable->whereNull('project_section_id')),
            'other_currency_expense_count' => $otherCurrency->count(),
        ];

        // A section counts for its share of the budget. One without work yet counts as not started.
        $done = array_sum(array_map(fn ($section) => $section['budget_percent'] / 100 * ($section['exact_progress'] ?? 0), $breakdown['sections']));

        return $breakdown + ['progress' => $this->wholePercent($done)];
    }

    /** Materials are bought, not built, so only work counts. Null when there is no work. */
    private function average(array $items): ?float
    {
        $work = array_filter(array_column($items, 'exact_progress'), fn ($progress) => $progress !== null);

        return $work ? array_sum($work) / count($work) : null;
    }

    private function averageProgress(array $items): ?int
    {
        $progress = $this->average($items);

        return $progress === null ? null : $this->wholePercent($progress);
    }

    /** 100% only when everything really is done. */
    private function wholePercent(float $percent): int
    {
        return (int) floor(round($percent, 4));
    }

    private function expenseTotals(Collection $expenses): array
    {
        return ['spent_amount' => round((float) $expenses->sum('amount'), 2)];
    }

    /** An item with children costs what its children cost; otherwise it costs its own planned amount. */
    private function tree(Collection $byParent, int $parentId): array
    {
        return $byParent->get($parentId, collect())->map(function ($item) use ($byParent) {
            $children = $this->tree($byParent, $item->id);
            $inside = $this->average($children);
            $own = $item->floor_no !== null && ! in_array('labour', array_column($children, 'type'), true) ? 0.0 : (float) $item->progress;
            // Materials are bought, things are rented and worker lines are paid for, so none has a progress of its own.
            $progress = in_array($item->type, ['material', 'labour', 'rental'], true) ? null : ($inside ?? $own);
            // A Material part also pays the tax, and saves the discount, of the invoices its rows come from.
            $invoices = $item->code === 'material' && $item->parent_id === null ? $this->invoiceCharges($item->id, $children) : [];
            $charges = array_sum(array_map(fn ($invoice) => $invoice['tax'] - $invoice['discount'], $invoices));

            return [
                'id' => $item->id,
                'parent_id' => $item->parent_id,
                'code' => $item->code,
                'floor_no' => $item->floor_no,
                'has_floors' => (bool) $item->has_floors,
                'type' => $item->type,
                'name' => $item->name,
                'material_id' => $item->material_id,
                'material_name' => $item->material_name,
                'quantity' => $item->quantity === null ? null : (float) $item->quantity,
                'unit' => $item->unit,
                'planned_amount' => (float) $item->planned_amount,
                'planned_total' => $children
                    ? round(array_sum(array_column($children, 'planned_total')) + $charges, 2)
                    : (float) $item->planned_amount,
                'invoices' => $invoices,
                'progress' => $progress === null ? null : $this->wholePercent($progress),
                'exact_progress' => $progress,
                'progress_is_average' => $inside !== null,
                'notes' => $item->notes,
                'engineer_id' => $item->engineer_id,
                'worker_name' => $item->worker_name,
                'worker_phone' => $item->worker_phone,
                'unit_price' => $item->unit_price === null ? null : (float) $item->unit_price,
                'payment_status' => $item->payment_status,
                ...$this->paidSoFar(in_array($item->type, ProjectPayments::PAID_ITEMS, true) ? $this->workPayments?->get($item->id) : null),
                'start_date' => $item->start_date,
                'invoice_no' => $item->invoice_no,
                'category' => $item->category,
                'invoice_file' => $item->invoice_file,
                'created_at' => $item->created_at,
                'updated_at' => $item->updated_at,
                'who' => $item->who,
                'who_action' => $item->who_action,
                'children' => $children,
            ];
        })->values()->all();
    }

    /** The invoices that still have rows in a Material part: what each costs and what was paid for it. */
    private function invoiceCharges(int $partId, array $rows): array
    {
        // The database reads INV-1 and inv-1 as the same invoice.
        $totals = collect($rows)->whereNotNull('invoice_no')->groupBy(fn ($row) => mb_strtolower($row['invoice_no']))->map(fn ($lines) => $lines->sum('planned_total'));

        return ($this->invoicesByPart ?? collect())->get($partId, collect())
            ->filter(fn ($invoice) => $totals->has(mb_strtolower($invoice->invoice_no)))
            ->map(function ($invoice) use ($totals) {
                $total = round($totals[mb_strtolower($invoice->invoice_no)] - (float) $invoice->discount + (float) $invoice->tax, 2);
                $paid = $this->paidSoFar($this->invoicePayments?->get($invoice->id));

                return [
                    'id' => $invoice->id,
                    'invoice_no' => $invoice->invoice_no,
                    'invoice_date' => $invoice->invoice_date,
                    'discount' => (float) $invoice->discount,
                    'tax' => (float) $invoice->tax,
                    'total' => $total,
                    'payment_status' => ProjectPayments::status($total, $paid['paid_amount']),
                ] + $paid;
            })->values()->all();
    }

    private function paidSoFar(?Collection $payments): array
    {
        return ['paid_amount' => round((float) $payments?->sum('amount'), 2), 'payments' => $payments?->values()->all() ?? []];
    }

    /** Gives the project all of its sections, parts and floors, as the Breakdown tab shows them. */
    public function prepare(object $project): void
    {
        $this->ensureSections($project);
        $this->ensureParts($project);
    }

    private function ensureSections(object $project): void
    {
        if (DB::table('project_sections')->where('project_id', $project->id)->exists()) {
            return;
        }

        $rows = [];
        foreach (config('construction.project_sections') as $index => $section) {
            $rows[] = $section + [
                'company_id' => $project->company_id,
                'project_id' => $project->id,
                'sort_order' => $index + 1,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }
        DB::table('project_sections')->insertOrIgnore($rows);
    }

    /** Adds the parts a section starts with, and one line per floor. Follows the project when its number of floors changes. */
    private function ensureParts(object $project): void
    {
        DB::transaction(function () use ($project) {
            DB::table('projects')->where('id', $project->id)->lockForUpdate()->value('id');
            foreach (DB::table('project_sections')->where('project_id', $project->id)->get() as $section) {
                foreach (config("construction.project_parts.{$section->code}", []) as $part) {
                    DB::table('project_items')->where('project_section_id', $section->id)->whereNull('parent_id')->where('code', $part['code'])->exists()
                        || $this->addPart($section->id, null, $part['name'], $part['type'], ['code' => $part['code'], 'has_floors' => $part['floors']]);
                }
                // Every part with floors, also the ones added by name, follows the project's number of floors.
                foreach (DB::table('project_items')->where('project_section_id', $section->id)->whereNull('parent_id')->where('has_floors', true)->pluck('id') as $partId) {
                    $this->matchFloors($section->id, $partId, $this->floorNames($section->id, $project));
                }
            }
        });
    }

    /** Floor number => name. Sub-structure is below the floors, so its work is all on the foundation. */
    private function floorNames(int $sectionId, object $project): array
    {
        if (DB::table('project_sections')->where('id', $sectionId)->value('code') === 'sub_structure') {
            return [1 => 'Foundation'];
        }
        $floors = (int) $project->floors;

        return $floors > 0 ? collect(range(1, $floors))->mapWithKeys(fn ($floor) => [$floor => $this->ordinal($floor) . ' Floor'])->all() : [];
    }

    private function matchFloors(int $sectionId, int $partId, array $names): void
    {
        $have = DB::table('project_items')->where('parent_id', $partId)->whereNotNull('floor_no')->pluck('floor_no')->all();
        foreach (array_diff_key($names, array_flip($have)) as $floor => $name) {
            $this->addPart($sectionId, $partId, $name, 'work', ['floor_no' => $floor]);
        }
        // A floor the project no longer has goes away, unless something was already entered on it.
        $extra = DB::table('project_items')->where('parent_id', $partId)->where('floor_no', '>', count($names))
            ->where('planned_amount', 0)->whereNull('quantity')->whereNull('notes')->pluck('id');
        $used = DB::table('project_items')->whereIn('parent_id', $extra)->pluck('parent_id');
        DB::table('project_items')->whereIn('id', $extra->diff($used))->delete();
    }

    private function addPart(int $sectionId, ?int $parentId, string $name, string $type, array $mark): int
    {
        return DB::table('project_items')->insertGetId($mark + [
            'project_section_id' => $sectionId, 'parent_id' => $parentId, 'name' => $name, 'type' => $type, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function ordinal(int $number): string
    {
        $ending = in_array($number % 100, [11, 12, 13], true) ? 'th' : (['th', 'st', 'nd', 'rd'][$number % 10] ?? 'th');

        return $number . $ending;
    }

    private function isFixed(object $item): bool
    {
        return $item->code !== null || $item->floor_no !== null;
    }

    private function itemRules(int $companyId, bool $creating): array
    {
        $presence = $creating ? 'required' : 'sometimes';

        return [
            'type' => [$presence, 'in:work,material'],
            'name' => [$presence, 'string', 'max:180'],
            'material_id' => ['nullable', 'integer', Rule::exists('materials', 'id')->where('company_id', $companyId)],
            'quantity' => ['nullable', 'numeric', 'min:0', 'max:999999999'],
            'unit' => ['nullable', 'string', 'max:30'],
            'planned_amount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'progress' => ['sometimes', 'required', 'integer', 'min:0', 'max:100'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    private function withoutMaterialForWork(array $values, string $type): array
    {
        return $type === 'work' ? array_merge($values, ['material_id' => null]) : $values;
    }

    private function projectIdOf(int $itemId): int
    {
        return (int) DB::table('project_items')->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')
            ->where('project_items.id', $itemId)->value('project_sections.project_id');
    }

    private function lockItem(int $companyId, int $itemId): object
    {
        $item = DB::table('project_items')
            ->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')
            ->join('projects', 'projects.id', '=', 'project_sections.project_id')
            ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')
            ->where('project_items.id', $itemId)
            ->select('project_items.*')->lockForUpdate()->first();
        abort_if(! $item, 404, 'Item not found.');

        return $item;
    }
}
