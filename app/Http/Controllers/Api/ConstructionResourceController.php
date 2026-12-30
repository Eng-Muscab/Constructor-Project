<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\TakesPayments;
use App\Support\DeletedRecords;
use App\Support\LocalTime;
use App\Support\ProjectBudget;
use App\Support\ProjectPayments;
use App\Support\TableSearch;
use App\Support\WaafiSettings;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Routing\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class ConstructionResourceController extends Controller
{
    use ApiResponseTrait, GeneratesCodes, ResolvesWho, TakesPayments;

    /** Lists the dashboard adds up, with only the columns it uses since it gets every row; of the other resources it only shows how many there are. */
    private const OVERVIEW_LISTS = [
        'projects' => ['id', 'reference', 'name', 'district', 'planned_end_date', 'contract_amount', 'currency_code', 'status', 'image_url'],
        'construction-expenses' => ['id', 'project_id', 'expense_category_id', 'expense_no', 'description', 'amount', 'currency_code', 'expense_date', 'status'],
        'revenues' => ['id', 'project_id', 'amount', 'currency_code', 'revenue_date'],
        'expense-categories' => ['id', 'name'],
        'employees' => ['id', 'status'],
    ];

    /** Everything the dashboard and analysis pages show, in one request. Leaves out what the user may not view. */
    public function overview(Request $request)
    {
        $companyId = $this->companyId($request);
        $names = array_intersect(array_keys(config('construction.resources')), explode(',', $request->string('resources')->toString()));
        $overview = [];
        foreach ($names as $name) {
            $definition = config("construction.resources.{$name}");
            if (! $request->user()->can("view {$definition['permission']}")) {
                continue;
            }
            $query = DB::table($definition['table'])->where('company_id', $companyId);
            if (Schema::hasColumn($definition['table'], 'deleted_at')) {
                $query->whereNull('deleted_at');
            }
            $rows = isset(self::OVERVIEW_LISTS[$name]) ? $query->orderByDesc('id')->get(self::OVERVIEW_LISTS[$name]) : collect();
            if ($name === 'construction-expenses') {
                $this->addBalance($companyId, $rows);
            }
            $overview[$name] = ['rows' => $rows, 'total' => $rows->count() ?: $query->count()];
        }

        return response()->json(['data' => (object) $overview]);
    }

    public function index(Request $request, string $resource)
    {
        $definition = $this->definition($request, $resource, 'view');
        $request->validate([
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'search' => ['nullable', 'string', 'max:255'],
            'sort_by' => ['nullable', 'string'],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'sort_direction' => ['nullable', 'in:asc,desc'],
        ]);
        $companyId = $this->companyId($request);
        $query = DB::table($definition['table'])->where('company_id', $companyId);
        if (Schema::hasColumn($definition['table'], 'deleted_at')) {
            $query->whereNull('deleted_at');
        }

        foreach ($definition['filters'] ?? [] as $field) {
            // project_id=none lists what belongs to no project, such as the company's own expenses.
            if ($field === 'project_id' && $request->input($field) === 'none') {
                $query->whereNull($field);
            } elseif ($request->filled($field)) {
                $query->where($field, $request->input($field));
            }
        }

        foreach (['date_from' => '>=', 'date_to' => '<='] as $field => $operator) {
            if ($request->filled($field)) {
                $query->whereDate($definition['date'] ?? 'created_at', $operator, $request->input($field));
            }
        }

        if ($request->filled('search')) {
            TableSearch::apply($query, $request->string('search')->toString(), $this->searchColumns($request, $definition, $companyId));
        }

        $sortBy = $request->input('sort_by', 'id');
        $sortable = array_merge(['id', 'created_at', 'updated_at'], $definition['filters'] ?? []);
        abort_unless(in_array($sortBy, $sortable, true), 422, 'Invalid sort field.');
        $direction = $request->input('sort_direction', 'desc');
        abort_unless(in_array($direction, ['asc', 'desc'], true), 422, 'Invalid sort direction.');

        $page = $query->orderBy($sortBy, $direction)->paginate((int) $request->input('per_page', 25));
        $this->present($definition['table'], $companyId, $page->getCollection());

        return response()->json($page);
    }

    public function show(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'view');
        $record = DB::table($definition['table'])
            ->where('company_id', $this->companyId($request))
            ->where('id', $id)
            ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();

        abort_if(! $record, 404, 'Record not found.');

        return $this->successResponse($this->present($definition['table'], $this->companyId($request), collect([$record]))->first());
    }

    public function store(Request $request, string $resource)
    {
        $definition = $this->definition($request, $resource, 'create');
        $companyId = $this->companyId($request);
        $data = $this->validatedData($request, $definition, true, $companyId);
        $data = $this->fillBlanks($definition['table'], $this->prepare($resource, $data));
        $now = now();

        // Other Expenses of a project are written down when the money is given, so they are paid at once.
        $payment = null;
        if ($resource === 'construction-expenses' && $this->isOtherExpense($data)) {
            $request->merge(['payment_date' => $data['expense_date']]);
            $payment = $this->paymentFields($request, $companyId);
        }

        // An expense may not make its section use more than its limit.
        $id = ProjectBudget::guard($resource === 'construction-expenses' ? $data['project_id'] ?? null : null, function () use ($definition, $data, $companyId, $request, $now, $payment) {
            $data['company_id'] = $companyId;
            if ($code = $definition['code'] ?? null) {
                $data[$code['column']] = $this->nextCode($companyId, $definition['table'], $code['column'], $code['prefix'], $code['separator'] ?? '-');
            }
            if (in_array('created_by', Schema::getColumnListing($definition['table']), true)) {
                $data['created_by'] = $request->user()->id;
            }
            if (in_array('submitted_by', Schema::getColumnListing($definition['table']), true)) {
                $data['submitted_by'] = $request->user()->id;
            }
            if (in_array('created_at', Schema::getColumnListing($definition['table']), true)) {
                $data['created_at'] = $now;
                $data['updated_at'] = $now;
            }

            if ($definition['table'] === 'construction_expenses') {
                $data['status'] = 'unpaid';
            }

            $id = DB::table($definition['table'])->insertGetId($data);
            $this->audit($companyId, $request, 'created', $definition['table'], $id, [], $data);
            if ($payment) {
                $paymentId = $this->postPayment($request, $companyId, $payment[0] + ['amount' => $data['amount']], $payment[1], $data['currency_code'], 'construction_expense', $id);
                DB::table('construction_expenses')->where('id', $id)->update(['status' => 'paid', 'payment_id' => $paymentId, 'approved_by' => $request->user()->id, 'approved_at' => $now]);
            }

            return $id;
        });

        $record = DB::table($definition['table'])->where('company_id', $companyId)->where('id', $id)->first();

        return $this->createdResponse($this->present($definition['table'], $companyId, collect([$record]))->first());
    }

    public function update(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'edit');
        $companyId = $this->companyId($request);
        $data = $this->validatedData($request, $definition, false, $companyId);

        abort_if($data === [], 422, 'No editable fields were provided.');

        $projectId = $resource === 'construction-expenses'
            ? (array_key_exists('project_id', $data) ? $data['project_id'] : DB::table('construction_expenses')->where('company_id', $companyId)->where('id', $id)->value('project_id'))
            : null;

        $record = ProjectBudget::guard($projectId, function () use ($resource, $definition, $data, $companyId, $request, $id) {
            $query = DB::table($definition['table'])
                ->where('company_id', $companyId)
                ->where('id', $id)
                ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'));
            $old = (array) $query->lockForUpdate()->first();
            abort_if($old === [], 404, 'Record not found.');
            abort_if($resource === 'payment-methods' && ! ($data['is_active'] ?? true) && WaafiSettings::receivesInto($companyId, $id), 409, 'Waafi payments go to this method. Choose another one on the Waafi tab first.');
            $data = $this->fillBlanks($definition['table'], $this->prepare($resource, $data, $old));

            $data['updated_at'] = now();
            $query->update($data);
            // The money was given on the date of the expense.
            if ($resource === 'construction-expenses' && isset($data['expense_date']) && $old['payment_id'] && $this->isOtherExpense($data + $old)) {
                DB::table('payments')->where('id', $old['payment_id'])->where('status', 'posted')->update(['payment_date' => $data['expense_date'], 'updated_at' => now()]);
            }
            if ($resource === 'customers' && isset($data['name'])) {
                DB::table('projects')->where('customer_id', $id)->update(['client_name' => $data['name']]);
            }
            if ($resource === 'employees' && (isset($data['salary_type']) || isset($data['salary_amount']))) {
                // Days worked before the first salary was entered are charged now; charged days keep their amount.
                $rate = WorkWeek::dayRate($data['salary_type'] ?? $old['salary_type'], $data['salary_amount'] ?? $old['salary_amount']);
                DB::table('attendance_details')->where('employee_id', $id)->where('status', 'present')->whereNull('amount')->update(['amount' => $rate]);
            }
            $this->audit($companyId, $request, 'updated', $definition['table'], $id, $old, $data);

            return DB::table($definition['table'])->where('company_id', $companyId)->where('id', $id)->first();
        });

        return $this->successResponse($this->present($definition['table'], $companyId, collect([$record]))->first(), 'Record updated.');
    }

    public function destroy(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'delete');
        $companyId = $this->companyId($request);
        $columns = Schema::getColumnListing($definition['table']);

        abort_unless(in_array('deleted_at', $columns, true), 409, 'This record type is retained for audit history and cannot be deleted.');

        DB::transaction(function () use ($definition, $companyId, $request, $id) {
            $query = DB::table($definition['table'])
                ->where('company_id', $companyId)
                ->where('id', $id)
                ->whereNull('deleted_at');
            $old = (array) $query->lockForUpdate()->first();
            abort_if($old === [], 404, 'Record not found.');
            abort_if($definition['table'] === 'payment_methods' && WaafiSettings::receivesInto($companyId, $id), 409, 'Waafi payments go to this method. Choose another one on the Waafi tab first.');
            // An Other Expense and its payment were written down together, so they also go together.
            if ($definition['table'] === 'construction_expenses' && $this->isOtherExpense($old)) {
                ProjectPayments::list('construction_expense', [$id])->flatten(1)->each(fn ($payment) => app(PaymentCancelController::class)->cancel($request, $payment->id));
            }
            DeletedRecords::remove($request, $definition['table'], (object) $old);
            $this->audit($companyId, $request, 'deleted', $definition['table'], $id, $old, ['reason' => $request->input('reason')]);
        });

        return $this->noContentResponse('Record deleted.');
    }

    private function definition(Request $request, string $resource, string $action): array
    {
        $definition = config("construction.resources.{$resource}");
        abort_if(! $definition, 404, 'Unknown construction resource.');

        $permission = "{$action} {$definition['permission']}";
        abort_unless($request->user()?->can($permission), 403, \App\Support\Permissions::needed($permission));

        return $definition;
    }

    private function companyId(Request $request): int
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }

    private function validatedData(Request $request, array $definition, bool $creating, int $companyId): array
    {
        $rules = [];
        foreach ($definition['fields'] as $field) {
            $baseRules = $definition['rules'][$field] ?? 'nullable';
            $rules[$field] = $creating && in_array($field, $definition['required'], true)
                ? 'required|' . $baseRules
                : $baseRules;
        }

        $validated = $request->validate($rules);

        $data = collect($validated)->only($definition['fields'])->all();
        foreach ($definition['relations'] ?? [] as $field => $table) {
            if (! isset($data[$field])) {
                continue;
            }
            $query = DB::table($table)->where('id', $data[$field]);
            if (Schema::hasColumn($table, 'company_id')) {
                $query->where('company_id', $companyId);
            }
            if (Schema::hasColumn($table, 'deleted_at')) {
                $query->whereNull('deleted_at');
            }
            abort_if(! $query->exists(), 422, "The selected {$field} does not belong to your company.");
        }

        return $data;
    }

    /** Adds the fields every screen shows but no table stores. */
    private function seesSalary(Request $request): bool
    {
        return WorkWeek::salariesVisibleTo($request->user());
    }

    /** Everything a row shows: its own fields, the names of what it is linked to and who changed it last. */
    private function searchColumns(Request $request, array $definition, int $companyId): array
    {
        $table = $definition['table'];
        $found = ['text' => array_map(fn ($field) => $field === 'full_name' ? "CONCAT(first_name, ' ', last_name)" : "{$table}.{$field}", $definition['search']), 'words' => [], 'dates' => [], 'amounts' => []];
        foreach (Schema::getColumns($table) as ['name' => $name, 'type_name' => $type]) {
            $hidden = str_starts_with($name, 'salary_') && ! $this->seesSalary($request);
            if ($hidden || in_array($name, $definition['search'], true) || (! in_array($name, $definition['fields'], true) && $name !== 'status')) {
                continue;
            }
            $column = "{$table}.{$name}";
            match (true) {
                $name === 'status' => $found['words'][] = $column,
                $name === 'is_active' => $found['words'][] = "IF({$column}, 'active', 'inactive')",
                $name === 'method_type' => $found['text'][] = "CASE {$column} WHEN 'bank' THEN 'bank transfer' WHEN 'mobile' THEN 'mobile money' ELSE {$column} END",
                in_array($type, ['date', 'datetime'], true) => $found['dates'][] = $column,
                $type === 'decimal' => $found['amounts'][] = $column,
                in_array($type, ['varchar', 'char', 'text'], true) && ! str_ends_with($name, '_url') => $found['text'][] = $column,
                default => null,
            };
        }
        foreach ($definition['relations'] ?? [] as $field => $related) {
            $names = ['positions' => 'related.title', 'projects' => "CONCAT_WS(' ', related.reference, related.name, related.client_name)"][$related] ?? 'related.name';
            $found['text'][] = "(SELECT {$names} FROM {$related} related WHERE related.id = {$table}.{$field})";
        }
        if ($table === 'departments') {
            $found['dates'][] = 'departments.created_at';
            if ($request->user()->can('view employees')) {
                $found['text'][] = "(SELECT GROUP_CONCAT(members.first_name, ' ', members.last_name SEPARATOR ' ') FROM employees members WHERE members.department_id = departments.id AND members.deleted_at IS NULL)";
            }
        }
        $found['text'][] = TableSearch::who($table, $companyId);

        return $found;
    }

    /** What is still to be paid of each expense; without ids, for all expenses of the company. */
    private function addBalance(int $companyId, Collection $rows, ?Collection $ids = null): void
    {
        $paid = DB::table('payment_allocations')->join('payments', 'payments.id', '=', 'payment_allocations.payment_id')
            ->where('payments.company_id', $companyId)->where('payments.status', 'posted')->where('target_type', 'construction_expense')
            ->when($ids, fn ($query) => $query->whereIn('target_id', $ids))
            ->groupBy('target_id')->selectRaw('target_id, SUM(payment_allocations.amount) as paid')->pluck('paid', 'target_id');
        $rows->each(fn ($row) => $row->balance = round((float) $row->amount - (float) ($paid[$row->id] ?? 0), 2));
    }

    private function present(string $table, int $companyId, Collection $rows): Collection
    {
        if ($table === 'employees') {
            $seesSalary = $this->seesSalary(request());
            $rows->each(function ($row) use ($seesSalary) {
                $row->full_name = trim("{$row->first_name} {$row->last_name}");
                if (! $seesSalary) {
                    unset($row->salary_type, $row->salary_amount);
                }
            });
        }

        // What each customer still has to pay of the contracts, per currency: the same as on the customer's page and in the report.
        if ($table === 'customers' && request()->user()?->can('view revenues')) {
            $received = DB::table('revenues')->whereNull('deleted_at')->groupBy('project_id', 'currency_code')->selectRaw('project_id, currency_code, SUM(amount) as paid');
            $balances = DB::table('projects')->leftJoinSub($received, 'received', fn ($join) => $join->on('received.project_id', '=', 'projects.id')->on('received.currency_code', '=', 'projects.currency_code'))
                ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')->whereIn('projects.customer_id', $rows->pluck('id'))
                ->groupBy('projects.customer_id', 'projects.currency_code')->orderBy('projects.currency_code')
                ->selectRaw('projects.customer_id, projects.currency_code, SUM(GREATEST(0, COALESCE(projects.contract_amount, 0) - COALESCE(received.paid, 0))) as balance')->get()->groupBy('customer_id');
            $rows->each(fn ($row) => $row->balances = $balances->get($row->id, collect())->map(fn ($own) => ['currency_code' => $own->currency_code, 'balance' => round((float) $own->balance, 2)])->values());
        }

        // What is still to be paid of an expense.
        if ($table === 'construction_expenses') {
            $this->addBalance($companyId, $rows, $rows->pluck('id'));
        }

        if ($table === 'materials') {
            $categories = DB::table('material_categories')->whereIn('id', $rows->pluck('material_category_id'))->pluck('name', 'id');
            $rows->each(fn ($row) => $row->category = $categories[$row->material_category_id] ?? null);
        }

        // The customer is the one the project belongs to.
        if ($table === 'revenues') {
            $customers = DB::table('projects')->whereIn('id', $rows->pluck('project_id'))->pluck('client_name', 'id');
            $methods = DB::table('payment_methods')->whereIn('id', $rows->pluck('payment_method_id'))->pluck('name', 'id');
            $rows->each(function ($row) use ($customers, $methods) {
                $row->client_name = $customers[$row->project_id] ?? null;
                $row->payment_method = $methods[$row->payment_method_id] ?? null;
            });
        }

        return $this->attachWho($companyId, $table, $rows);
    }

    /** Turns validated input into column values. $old is empty when creating. */
    private function prepare(string $resource, array $data, array $old = []): array
    {
        foreach (LocalTime::FIELDS as $field) {
            if (isset($data[$field])) {
                $data[$field] = LocalTime::from($data[$field], $old[$field] ?? null);
            }
        }

        if ($resource === 'construction-expenses') {
            return $this->prepareExpense($data, $old);
        }

        if ($resource === 'materials') {
            return $this->prepareMaterial($data, $old);
        }

        if ($resource === 'revenues') {
            if ($old === []) {
                $data['revenue_date'] ??= LocalTime::now();
            }

            return $this->withCurrency($data, $old, $data['project_id'] ?? $old['project_id']);
        }

        if ($resource === 'projects' && $old !== []) {
            $this->keepContractAdditions($data, (int) $old['id']);
        }

        if ($resource === 'projects' && array_key_exists('customer_id', $data)) {
            $data['client_name'] = DB::table('customers')->where('id', $data['customer_id'])->value('name');
        }

        if ($resource === 'employees') {
            if (isset($data['full_name'])) {
                [$data['first_name'], $data['last_name']] = array_pad(preg_split('/\s+/u', trim($data['full_name']), 2), 2, '');
                unset($data['full_name']);
            }
            if ($old === []) {
                $data['hire_date'] ??= LocalTime::now();
            }
        }

        if ($resource === 'customers' && $old === []) {
            $data['register_date'] ??= LocalTime::now();
        }

        return $data;
    }

    /** Every material is in the list once, so what the projects used of it can be added up. */
    private function prepareMaterial(array $data, array $old): array
    {
        $companyId = $this->companyId(request());
        $clean = fn (?string $text) => trim(preg_replace('/\s+/u', ' ', (string) $text));
        if (isset($data['name'])) {
            $data['name'] = $clean($data['name']);
            if (DB::table('materials')->where('company_id', $companyId)->where('name', $data['name'])->whereNull('deleted_at')->where('id', '!=', $old['id'] ?? 0)->exists()) {
                throw \Illuminate\Validation\ValidationException::withMessages(['name' => "\"{$data['name']}\" is already in the materials list."]);
            }
        }
        if (array_key_exists('category', $data)) {
            $name = $clean($data['category']);
            unset($data['category']);
            $data['material_category_id'] = $name === '' ? null : DB::transaction(function () use ($companyId, $name) {
                $categories = DB::table('material_categories')->where('company_id', $companyId);

                return (clone $categories)->where('name', $name)->whereNull('deleted_at')->value('id')
                    ?? DB::table('material_categories')->insertGetId(['company_id' => $companyId, 'name' => $name,
                        'code' => $this->nextCode($companyId, 'material_categories', 'code', 'MC', ''), 'created_at' => now(), 'updated_at' => now()]);
            });
        }

        return $data;
    }

    /** The project holds the total contract and floors, so they cannot go below what the customer added later. */
    private function keepContractAdditions(array $data, int $projectId): void
    {
        $added = DB::table('project_contract_additions')->where('project_id', $projectId)->selectRaw('COALESCE(SUM(amount), 0) as amount, COALESCE(SUM(floors_added), 0) as floors')->first();
        abort_if(array_key_exists('contract_amount', $data) && (float) $data['contract_amount'] < (float) $added->amount, 422,
            'The contract amount is the total, so it cannot be less than what was added to the contract later (' . number_format((float) $added->amount, 2) . ').');
        abort_if($added->floors > 0 && array_key_exists('floors', $data) && (int) $data['floors'] <= $added->floors, 422,
            "The number of floors is the total, so it must be more than the {$added->floors} floors added later.");
    }

    /** An optional field left blank gets the column's default when the column cannot hold null (e.g. contract amount 0). */
    private function fillBlanks(string $table, array $data): array
    {
        foreach (Schema::getColumns($table) as $column) {
            $name = $column['name'];
            if (array_key_exists($name, $data) && $data[$name] === null && ! $column['nullable'] && $column['default'] !== null) {
                $data[$name] = trim($column['default'], "'");
            }
        }

        return $data;
    }

    /**
     * An expense can only be charged to a section of its own project; moving it to another project clears the section.
     */
    private function prepareExpense(array $data, array $old = []): array
    {
        $projectId = array_key_exists('project_id', $data) ? $data['project_id'] : ($old['project_id'] ?? null);
        if (isset($data['project_section_id'])) {
            abort_unless(
                $projectId && DB::table('project_sections')->where('id', $data['project_section_id'])->where('project_id', $projectId)->exists(),
                422,
                'The selected section does not belong to this project.'
            );
        } elseif ($old !== [] && (int) $projectId !== (int) $old['project_id']) {
            $data['project_section_id'] = null;
        }

        // An expense of the company itself is charged now; nobody chooses or changes its date.
        if (! $projectId) {
            unset($data['expense_date']);
        }
        if ($old === []) {
            $data['expense_date'] ??= LocalTime::now();
        }

        // Only the Other Expenses section takes expenses without a type.
        $current = $data + $old;
        if (empty($current['expense_category_id']) && ! $this->isOtherExpense($current)) {
            throw \Illuminate\Validation\ValidationException::withMessages(['expense_category_id' => 'Choose the expense category.']);
        }

        // Other Expenses are always paid, so one that is not cannot be moved there.
        abort_if($old !== [] && $old['status'] !== 'paid' && $this->isOtherExpense($current) && ! $this->isOtherExpense($old), 409, 'Other Expenses are always paid. Pay this expense first.');

        $data = $this->withCurrency($data, $old, $projectId);

        if (in_array($old['status'] ?? null, ['partially_paid', 'paid'], true)) {
            $this->abortIfPaidExpenseChanges($data, $old);
        }

        return $data;
    }

    private function isOtherExpense(array $expense): bool
    {
        return isset($expense['project_section_id']) && DB::table('project_sections')->where('id', $expense['project_section_id'])->value('code') === 'other';
    }

    /** A blank currency falls back to the saved one, then to the project's. */
    private function withCurrency(array $data, array $old, ?int $projectId): array
    {
        if (empty($data['currency_code'])) {
            $data['currency_code'] = $old['currency_code']
                ?? DB::table('projects')->where('id', $projectId)->value('currency_code')
                ?? 'USD';
        }

        return $data;
    }

    /** A payment covers what was charged and where. A section that was never set can still be filled in once. */
    private function abortIfPaidExpenseChanges(array $data, array $old): void
    {
        $changed = fn (string $field) => array_key_exists($field, $data) && (string) $data[$field] !== (string) $old[$field];

        abort_if(
            $changed('project_id')
                || $changed('currency_code')
                || ($old['project_section_id'] !== null && $changed('project_section_id'))
                || (array_key_exists('amount', $data) && round((float) $data['amount'], 2) !== round((float) $old['amount'], 2)),
            409,
            'The project, section, amount and currency of a paid expense cannot be changed. Cancel its payment first.'
        );
    }

    private function audit(int $companyId, Request $request, string $event, string $type, int $id, array $old, array $new): void
    {
        DB::table('audit_logs')->insert([
            'company_id' => $companyId,
            'user_id' => $request->user()->id,
            'event' => $event,
            'auditable_type' => $type,
            'auditable_id' => $id,
            'old_values' => $old ? json_encode($old, JSON_THROW_ON_ERROR) : null,
            'new_values' => $new ? json_encode($new, JSON_THROW_ON_ERROR) : null,
            'ip_address' => $request->ip(),
            'request_id' => $request->header('X-Request-Id'),
            'created_at' => now(),
        ]);
    }
}
