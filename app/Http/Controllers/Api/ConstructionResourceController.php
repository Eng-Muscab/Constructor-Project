<?php

namespace App\Http\Controllers\Api;

use App\Traits\ApiResponseTrait;
use Illuminate\Routing\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class ConstructionResourceController extends Controller
{
    use ApiResponseTrait;

    public function index(Request $request, string $resource)
    {
        $definition = $this->definition($request, $resource, 'view');
        $request->validate([
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
            'search' => ['nullable', 'string', 'max:255'],
            'sort_by' => ['nullable', 'string'],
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

        if ($request->filled('search')) {
            $term = '%' . addcslashes($request->string('search')->toString(), '%_\\') . '%';
            $query->where(function ($nested) use ($definition, $term) {
                foreach ($definition['search'] as $field) {
                    $nested->orWhere($field, 'like', $term);
                }
            });
        }

        $sortBy = $request->input('sort_by', 'id');
        $sortable = array_merge(['id', 'created_at', 'updated_at'], $definition['filters'] ?? []);
        abort_unless(in_array($sortBy, $sortable, true), 422, 'Invalid sort field.');
        $direction = $request->input('sort_direction', 'desc');
        abort_unless(in_array($direction, ['asc', 'desc'], true), 422, 'Invalid sort direction.');

        return response()->json($query->orderBy($sortBy, $direction)->paginate((int) $request->input('per_page', 25)));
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

        return $this->successResponse($record);
    }

    public function store(Request $request, string $resource)
    {
        $definition = $this->definition($request, $resource, 'create');
        $companyId = $this->companyId($request);
        $data = $this->validatedData($request, $definition, true, $companyId);
        $now = now();

        $id = DB::transaction(function () use ($definition, $data, $companyId, $request, $now) {
            $data['company_id'] = $companyId;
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

        return $this->createdResponse(
            DB::table($definition['table'])->where('company_id', $companyId)->where('id', $id)->first()
        );
    }

    public function update(Request $request, string $resource, int $id)
    {
        $definition = $this->definition($request, $resource, 'edit');
        $companyId = $this->companyId($request);
        $data = $this->validatedData($request, $definition, false, $companyId);

        abort_if($data === [], 422, 'No editable fields were provided.');

        $record = DB::transaction(function () use ($definition, $data, $companyId, $request, $id) {
            $query = DB::table($definition['table'])
                ->where('company_id', $companyId)
                ->where('id', $id)
                ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'));
            $old = (array) $query->lockForUpdate()->first();
            abort_if($old === [], 404, 'Record not found.');

            $data['updated_at'] = now();
            $query->update($data);
            $this->audit($companyId, $request, 'updated', $definition['table'], $id, $old, $data);

            return DB::table($definition['table'])->where('company_id', $companyId)->where('id', $id)->first();
        });

        return $this->successResponse($record, 'Record updated.');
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
            $query->update(['deleted_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'deleted', $definition['table'], $id, $old, []);
        });

        return $this->noContentResponse('Record archived.');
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
