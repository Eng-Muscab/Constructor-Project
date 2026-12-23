<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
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
            'module' => Str::headline($log->auditable_type),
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
                    ->map(fn ($type) => ['value' => $type, 'label' => Str::headline($type)]),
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

    public function trash(Request $request)
    {
        $companyId = $this->companyId($request);
        $tables = $this->softDeleteTables();
        if ($tables === []) {
            return response()->json(['data' => []]);
        }

        $logs = DB::table('audit_logs as logs')
            ->leftJoin('users', 'users.id', '=', 'logs.user_id')
            ->where('logs.company_id', $companyId)
            ->where('logs.event', 'deleted')
            ->whereIn('logs.auditable_type', $tables)
            ->orderByDesc('logs.id')
            ->limit(1000)
            ->select([
                'logs.id',
                'logs.auditable_type',
                'logs.auditable_id',
                'logs.old_values',
                'logs.created_at',
                'users.name as user_name',
            ])
            ->get()
            ->unique(fn ($log) => $log->auditable_type . '#' . $log->auditable_id)
            ->groupBy('auditable_type');

        $rows = [];
        foreach ($logs as $table => $tableLogs) {
            $records = DB::table($table)
                ->where('company_id', $companyId)
                ->whereNotNull('deleted_at')
                ->whereIn('id', $tableLogs->pluck('auditable_id')->unique())
                ->get()
                ->keyBy('id');

            foreach ($tableLogs as $log) {
                $record = $records->get($log->auditable_id);
                if (! $record) {
                    continue;
                }

                $rows[] = [
                    'id' => (string) $log->id,
                    'record_id' => (string) $log->auditable_id,
                    'record_name' => $this->recordName((array) $record, $this->decodeValues($log->old_values)),
                    'module' => Str::headline($table),
                    'date' => $log->created_at,
                    'user' => $log->user_name ?: 'System',
                ];
            }
        }

        usort($rows, fn ($a, $b) => strcmp((string) $b['date'], (string) $a['date']));

        return response()->json(['data' => $rows]);
    }

    public function restore(Request $request, int $id)
    {
        $companyId = $this->companyId($request);
        $log = DB::table('audit_logs')
            ->where('company_id', $companyId)
            ->where('event', 'deleted')
            ->find($id);

        abort_if(! $log, 404, 'Trash item not found.');

        $tables = $this->softDeleteTables();
        abort_unless(in_array($log->auditable_type, $tables, true), 422, 'This record type cannot be restored.');

        DB::transaction(function () use ($request, $companyId, $log) {
            $table = $log->auditable_type;
            $record = DB::table($table)
                ->where('company_id', $companyId)
                ->where('id', $log->auditable_id)
                ->whereNotNull('deleted_at')
                ->lockForUpdate()
                ->first();

            abort_if(! $record, 409, 'This record is no longer in the trash.');
            $latestDeletionId = DB::table('audit_logs')
                ->where('company_id', $companyId)
                ->where('event', 'deleted')
                ->where('auditable_type', $table)
                ->where('auditable_id', $log->auditable_id)
                ->max('id');
            abort_unless((int) $latestDeletionId === (int) $log->id, 409, 'This trash entry has been superseded.');

            $updates = ['deleted_at' => null];
            if (Schema::hasColumn($table, 'updated_at')) {
                $updates['updated_at'] = now();
            }

            DB::table($table)
                ->where('company_id', $companyId)
                ->where('id', $log->auditable_id)
                ->update($updates);

            DB::table('audit_logs')->insert([
                'company_id' => $companyId,
                'user_id' => $request->user()->id,
                'event' => 'restored',
                'auditable_type' => $table,
                'auditable_id' => $log->auditable_id,
                'old_values' => $log->old_values,
                'new_values' => null,
                'ip_address' => $request->ip(),
                'request_id' => $request->header('X-Request-Id'),
                'created_at' => now(),
            ]);
        });

        return response()->json(['message' => 'Record restored.']);
    }

    private function companyId(Request $request): int
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }

    private function softDeleteTables(): array
    {
        return collect(config('construction.resources', []))
            ->pluck('table')
            ->unique()
            ->filter(fn ($table) => Schema::hasTable($table)
                && Schema::hasColumn($table, 'company_id')
                && Schema::hasColumn($table, 'deleted_at'))
            ->values()
            ->all();
    }

    private function decodeValues(mixed $values): array
    {
        if (is_array($values)) {
            return $values;
        }

        $decoded = json_decode((string) $values, true);

        return is_array($decoded) ? $decoded : [];
    }

    private function recordName(array $record, array $original): string
    {
        $values = array_merge($record, $original);
        if (! empty($values['first_name'])) {
            return trim($values['first_name'] . ' ' . ($values['last_name'] ?? ''));
        }

        foreach (['name', 'title', 'reference', 'code', 'employee_no', 'supplier_code', 'customer_code', 'expense_no', 'asset_no'] as $field) {
            if (isset($values[$field]) && is_scalar($values[$field]) && $values[$field] !== '') {
                return (string) $values[$field];
            }
        }

        return 'Record #' . ($record['id'] ?? '');
    }
}
