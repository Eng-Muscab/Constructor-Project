<?php

namespace App\Http\Controllers\Api;

use App\Support\DeletedRecords;
use App\Support\WorkWeek;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class SystemOperationsController
{
    public function activity(Request $request)
    {
        $companyId = $this->companyId($request);
        $filters = $request->validate([
            'event' => ['nullable', 'string', 'max:60'],
            'module' => ['nullable', 'string', 'max:120'],
            'user_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date', 'after_or_equal:from'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $page = DB::table('audit_logs as logs')
            ->leftJoin('users', 'users.id', '=', 'logs.user_id')
            ->where('logs.company_id', $companyId)
            ->when($filters['event'] ?? null, fn ($query, $event) => $query->where('logs.event', $event))
            ->when($filters['module'] ?? null, fn ($query, $module) => $query->where('logs.auditable_type', $module))
            ->when($filters['user_id'] ?? null, fn ($query, $user) => $query->where('logs.user_id', $user))
            ->when($filters['from'] ?? null, fn ($query, $date) => $query->whereDate('logs.created_at', '>=', $date))
            ->when($filters['to'] ?? null, fn ($query, $date) => $query->whereDate('logs.created_at', '<=', $date))
            ->orderByDesc('logs.id')
            ->select([
                'logs.id',
                'logs.event',
                'logs.auditable_type',
                'logs.auditable_id',
                'logs.old_values',
                'logs.new_values',
                'logs.ip_address',
                'logs.created_at',
                'users.name as user_name',
            ])
            ->paginate((int) ($filters['per_page'] ?? 100));

        $page->getCollection()->transform(fn ($log) => [
            'id' => (string) $log->id,
            'event' => $log->event,
            'module' => $this->moduleName($log->auditable_type),
            'record_id' => (string) $log->auditable_id,
            'old_values' => $this->decodeValues($log->old_values),
            'new_values' => $this->decodeValues($log->new_values),
            'ip_address' => $log->ip_address,
            'date' => $log->created_at,
            'user' => $log->user_name ?: 'System',
        ]);

        return response()->json([
            'data' => $page->items(),
            // Everything that can be picked in the filters, not only what this page shows.
            'filters' => [
                'events' => DB::table('audit_logs')->where('company_id', $companyId)->distinct()->orderBy('event')->pluck('event'),
                'modules' => DB::table('audit_logs')->where('company_id', $companyId)->distinct()->orderBy('auditable_type')->pluck('auditable_type')
                    ->map(fn ($type) => ['value' => $type, 'label' => $this->moduleName($type)]),
                'users' => DB::table('users')->whereIn('id', DB::table('audit_logs')->where('company_id', $companyId)->select('user_id'))
                    ->orderBy('name')->get(['id as value', 'name as label']),
            ],
            'pagination' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
        ]);
    }

    /** Everything deleted, newest first. For reading only: nothing here can be put back. */
    public function trash(Request $request)
    {
        $companyId = $this->companyId($request);
        $seesSalary = WorkWeek::salariesVisibleTo($request->user());

        $rows = DB::table('deleted_records')->where('company_id', $companyId)->orderByDesc('deleted_at')->orderByDesc('id')->limit(1000)->get()
            ->map(fn ($row) => [
                'id' => (string) $row->id,
                'record_id' => (string) $row->record_id,
                'record_name' => $row->record_name,
                'module' => DeletedRecords::label($row->module),
                'reason' => $row->reason,
                'date' => $row->deleted_at,
                'user' => $row->deleted_by_name ?: 'System',
                'details' => $this->details($this->decodeValues($row->data), $this->decodeValues($row->names), $seesSalary),
                'parts' => collect($this->decodeValues($row->parts))
                    ->map(fn ($rows, $table) => ['label' => DeletedRecords::label($table), 'count' => count($rows)])->values(),
            ]);

        return response()->json(['data' => $rows]);
    }

    /** The record's filled fields as people read them: linked records by name, no internal ids. */
    private function details(array $data, array $names, bool $seesSalary): array
    {
        return collect($data)
            ->reject(fn ($value, $field) => $value === null || $value === '' || is_array($value)
                || in_array($field, ['id', 'company_id', 'updated_at', 'deleted_at', 'image_url', 'profile_image'], true)
                || (! $seesSalary && str_starts_with($field, 'salary_'))
                || (preg_match('/(_id|_by)$/', $field) && ! isset($names[$field])))
            ->map(fn ($value, $field) => [
                'label' => Str::headline(preg_replace('/_id$/', '', $field)),
                'value' => $names[$field] ?? (str_starts_with($field, 'is_') ? ($value ? 'Yes' : 'No') : (string) $value),
            ])->values()->all();
    }

    private function companyId(Request $request): int
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }

    private function decodeValues(mixed $values): array
    {
        if (is_array($values)) {
            return $values;
        }

        $decoded = json_decode((string) $values, true);

        return is_array($decoded) ? $decoded : [];
    }

    /** The name the page has in the menu. */
    private function moduleName(?string $table): string
    {
        return DeletedRecords::label((string) $table);
    }
}
