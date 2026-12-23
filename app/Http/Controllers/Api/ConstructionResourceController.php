<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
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
    use ApiResponseTrait, GeneratesCodes, ResolvesWho;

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
            if ($request->filled($field)) {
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

        $id = DB::transaction(function () use ($definition, $data, $companyId, $request, $now) {
            $data['company_id'] = $companyId;
            if ($code = $definition['code'] ?? null) {
                $data[$code['column']] = $this->nextCode($companyId, $definition['table'], $code['column'], $code['prefix']);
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

            $id = DB::table($definition['table'])->insertGetId($data);
            $this->audit($companyId, $request, 'created', $definition['table'], $id, [], $data);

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

        $record = DB::transaction(function () use ($resource, $definition, $data, $companyId, $request, $id) {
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
            abort_if($definition['table'] === 'work_categories' && $this->workCategoryInUse($id), 409, 'This department is used by project activities, budgets or sub-departments, so it cannot be deleted.');
            abort_if($definition['table'] === 'payment_methods' && WaafiSettings::receivesInto($companyId, $id), 409, 'Waafi payments go to this method. Choose another one on the Waafi tab first.');
            $query->update(['deleted_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'deleted', $definition['table'], $id, $old, []);
        });

        return $this->noContentResponse('Record archived.');
    }

    private function workCategoryInUse(int $id): bool
    {
        return DB::table('work_categories')->where('parent_id', $id)->whereNull('deleted_at')->exists()
            || DB::table('work_activities')->where('work_category_id', $id)->exists()
            || DB::table('category_budgets')->where('work_category_id', $id)->exists();
    }

    public function uploadImage(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'edit');
        $companyId = $this->companyId($request);
        $table = $definition['table'];

        abort_unless(
            Schema::hasColumn($table, 'image_url'),
            409,
            'Image storage is not yet migrated for this module. Please run Database Updates.'
        );

        $request->validate([
            'image' => ['required', 'file', 'mimes:jpeg,png,jpg,gif,webp,svg', 'max:2048'],
        ]);

        $record = DB::table($table)
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->when(Schema::hasColumn($table, 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();

        abort_if(! $record, 404, 'Record not found.');

        if (! empty($record->image_url)) {
            $oldPath = public_path(ltrim((string) $record->image_url, '/'));
            if (is_file($oldPath)) {
                @unlink($oldPath);
            }
        }

        $file = $request->file('image');
        $safeResource = preg_replace('/[^a-z0-9\-]/i', '', $resource) ?: 'records';
        $filename = $safeResource . '-' . $id . '-' . date('YmdHis') . '.' . $file->getClientOriginalExtension();
        $relativePath = 'upload/construction/' . $safeResource . '/' . $filename;
        $fullPath = public_path($relativePath);

        if (! is_dir(dirname($fullPath))) {
            mkdir(dirname($fullPath), 0755, true);
        }
        $file->move(dirname($fullPath), $filename);

        $imageUrl = '/' . $relativePath;
        DB::table($table)
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->update(['image_url' => $imageUrl, 'updated_at' => now()]);

        return $this->successResponse(['image_url' => $imageUrl], 'Image uploaded successfully.');
    }

    public function removeImage(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'edit');
        $companyId = $this->companyId($request);
        $table = $definition['table'];

        abort_unless(
            Schema::hasColumn($table, 'image_url'),
            409,
            'Image storage is not yet migrated for this module. Please run Database Updates.'
        );

        $record = DB::table($table)
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->when(Schema::hasColumn($table, 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();

        abort_if(! $record, 404, 'Record not found.');

        if (! empty($record->image_url)) {
            $oldPath = public_path(ltrim((string) $record->image_url, '/'));
            if (is_file($oldPath)) {
                @unlink($oldPath);
            }
        }

        DB::table($table)
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->update(['image_url' => null, 'updated_at' => now()]);

        return $this->successResponse(['image_url' => null], 'Image removed successfully.');
    }

    private function definition(Request $request, string $resource, string $action): array
    {
        $definition = config("construction.resources.{$resource}");
        abort_if(! $definition, 404, 'Unknown construction resource.');

        $permission = "{$action} {$definition['permission']}";
        abort_unless($request->user()?->can($permission), 403, "You need the \"{$permission}\" permission.");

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
        return $request->user()->can('edit employees') || $request->user()->can('view payroll periods');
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
                $type === 'date' => $found['dates'][] = $column,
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

        // What is still to be paid of an expense.
        if ($table === 'construction_expenses') {
            $paid = DB::table('payment_allocations')->join('payments', 'payments.id', '=', 'payment_allocations.payment_id')
                ->where('payments.status', 'posted')->where('target_type', 'construction_expense')->whereIn('target_id', $rows->pluck('id'))
                ->groupBy('target_id')->selectRaw('target_id, SUM(payment_allocations.amount) as paid')->pluck('paid', 'target_id');
            $rows->each(fn ($row) => $row->balance = round((float) $row->amount - (float) ($paid[$row->id] ?? 0), 2));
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
        if ($resource === 'construction-expenses') {
            return $this->prepareExpense($data, $old);
        }

        if ($resource === 'revenues') {
            if ($old === []) {
                $data['revenue_date'] ??= now()->toDateString();
            }

            return $this->withCurrency($data, $old, $data['project_id'] ?? $old['project_id']);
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
                $data['hire_date'] ??= now()->toDateString();
            }
        }

        if ($resource === 'customers' && $old === []) {
            $data['register_date'] ??= now()->toDateString();
        }

        return $data;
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

        $data = $this->withCurrency($data, $old, $projectId);

        if (in_array($old['status'] ?? null, ['approved', 'partially_paid', 'paid'], true)) {
            $this->abortIfApprovedExpenseChanges($data, $old);
        }

        return $data;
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

    /** Approval covers what was charged and where. A section that was never set can still be filled in once. */
    private function abortIfApprovedExpenseChanges(array $data, array $old): void
    {
        $changed = fn (string $field) => array_key_exists($field, $data) && (string) $data[$field] !== (string) $old[$field];

        abort_if(
            $changed('project_id')
                || $changed('currency_code')
                || ($old['project_section_id'] !== null && $changed('project_section_id'))
                || (array_key_exists('amount', $data) && round((float) $data['amount'], 2) !== round((float) $old['amount'], 2)),
            409,
            'The project, section, amount and currency of an approved expense cannot be changed.'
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
