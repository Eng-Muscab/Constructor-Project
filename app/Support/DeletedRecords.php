<?php

namespace App\Support;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Every delete goes through here: the record is copied to the deleted_records table and then really leaves its own table.
 * A record that others still use is not deleted, so payments, attendance and totals never lose what they belong to.
 */
class DeletedRecords
{
    /** Rows the database would silently remove with the record, although they matter on their own. */
    private const NEVER_REMOVED_ALONG = ['model_has_roles', 'inventory_balances'];

    /** Payments point at what they paid by type and id, without a database link. */
    private const PAID_AS = ['construction_expenses' => 'construction_expense', 'supplier_invoices' => 'supplier_invoice',
        'project_items' => ProjectPayments::WORK, 'project_material_invoices' => ProjectPayments::INVOICE];

    /** Only what has another name than its page: the pages are named in config/permissions.php. */
    private const LABELS = [
        'model_has_roles' => 'Users',
        'payment_allocations' => 'Payments',
        'audit_logs' => 'Activity Logs',
        'record_images' => 'Images',
        'attendance_details' => 'Attendance Days',
        'project_contract_additions' => 'Contract Additions',
        'project_budget_extras' => 'Extra Money',
        'project_items' => 'Work Lines',
        'project_contract_files' => 'Contract Files',
        'site_report_images' => 'Site Report Photos',
        'site_report_workers' => 'Site Report Days',
        'engineer_workers' => 'Site Workers',
        'site_worker_payments' => 'Salary Payments',
    ];

    /** Records with an active/inactive switch, which is what to use instead of deleting. */
    private const CAN_BE_INACTIVE = ['users', 'employees', 'customers', 'suppliers', 'materials', 'engineer_workers'];

    private const NAME_FIELDS = ['name', 'title', 'reference', 'code', 'employee_no', 'supplier_code', 'customer_code', 'expense_no', 'asset_no', 'description'];

    /** Call inside the transaction that locked the row. */
    public static function remove(Request $request, string $table, object $row, ?Model $model = null): void
    {
        $used = self::usedBy($table, (int) $row->id);
        if ($used->isNotEmpty()) {
            $list = $used->take(3)->map(fn ($count, $label) => $count . ' ' . Str::lower($count === 1 ? Str::singular($label) : $label))->join(', ', ' and ');
            abort(409, "This record cannot be deleted because it is used by {$list}."
                . (in_array($table, self::CAN_BE_INACTIVE, true) ? ' Make it inactive instead.' : ''));
        }

        $parts = self::parts($table, (int) $row->id);
        self::keep($request, $table, (array) $row, $parts);
        self::erase($table, (int) $row->id, $model);

        $files = collect([$row, ...collect($parts)->flatten(1)->all()])->map(fn ($part) => $part->image_url ?? null);
        DB::afterCommit(fn () => $files->each(fn ($url) => self::deleteFile($url)));
    }

    /** Copies a record that its own screen is about to delete. */
    public static function keep(Request $request, string $table, array $row, array $parts = []): void
    {
        self::store($table, $row, $parts, [
            'company_id' => $row['company_id'] ?? $request->user()->company_id,
            'reason' => $request->input('reason'),
            'deleted_by' => $request->user()->id,
            'deleted_by_name' => $request->user()->name,
            'deleted_at' => now(),
        ]);
    }

    public static function store(string $table, array $row, array $parts, array $deletion): void
    {
        $row = self::withoutSecrets($row);
        $names = self::linkedNames($table, $row);
        DB::table('deleted_records')->insert($deletion + [
            'module' => $table,
            'record_id' => $row['id'],
            'record_name' => Str::limit(self::name($row, $names), 250),
            'data' => json_encode($row, JSON_THROW_ON_ERROR),
            'names' => json_encode((object) $names, JSON_THROW_ON_ERROR),
            'parts' => json_encode((object) $parts, JSON_THROW_ON_ERROR),
        ]);
    }

    public static function erase(string $table, int $id, ?Model $model = null): void
    {
        self::images($table, $id)?->delete();
        $model ? $model->forceDelete() : DB::table($table)->where('id', $id)->delete();
    }

    /** Only uploaded files, never the pictures that ship with the app. */
    public static function deleteFile(?string $url): void
    {
        if ($url && str_starts_with($url, '/upload/construction/') && ! str_contains($url, '..')) {
            File::delete(public_path(ltrim($url, '/')));
        }
    }

    /** What still uses the record: label => how many, most first. */
    public static function usedBy(string $table, int $id): Collection
    {
        $used = collect();
        $count = function (string $by, int $rows) use ($used) {
            if ($rows > 0) {
                $used[self::label($by)] = ($used[self::label($by)] ?? 0) + $rows;
            }
        };

        foreach (self::linksTo($table)->groupBy('table') as $by => $links) {
            $links = $links->reject(fn ($link) => self::goesAlong($link));
            if ($links->isEmpty()) {
                continue;
            }
            $query = DB::table($by)->where(fn ($any) => $links->each(fn ($link) => $any->orWhere($link->column, $id)));
            // A row deleted before this table existed no longer counts, unless the database itself insists.
            if ($links->every(fn ($link) => $link->rule === 'SET NULL') && Schema::hasColumn($by, 'deleted_at')) {
                $query->whereNull('deleted_at');
            }
            $count($by, $query->count());
        }

        if ($type = self::PAID_AS[$table] ?? null) {
            $count('payment_allocations', CancelledPayments::leaveOut(DB::table('payment_allocations'))->where('target_type', $type)->where('target_id', $id)->count());
        }

        // What would go along may itself be in use, e.g. a budget of the project.
        self::walk($table, [$id], function (string $part, array $ids) use ($count) {
            if ($type = self::PAID_AS[$part] ?? null) {
                $count('payment_allocations', CancelledPayments::leaveOut(DB::table('payment_allocations'))->where('target_type', $type)->whereIn('target_id', $ids)->count());
            }
            foreach (self::linksTo($part) as $link) {
                if (! self::goesAlong($link) && $link->rule !== 'SET NULL') {
                    $count($link->table, DB::table($link->table)->whereIn($link->column, $ids)->count());
                }
            }
        });

        return $used->sortDesc();
    }

    /** Rows that only exist as part of the record and are removed with it: table => rows. */
    public static function parts(string $table, int $id): array
    {
        $parts = [];
        self::walk($table, [$id], function (string $part, array $ids, Collection $rows) use (&$parts) {
            $parts[$part] = [...($parts[$part] ?? []), ...$rows->map(fn ($row) => (object) self::withoutSecrets((array) $row))->all()];
        });
        if (($images = self::images($table, $id)?->get()) && $images->isNotEmpty()) {
            $parts['record_images'] = $images->all();
        }

        return $parts;
    }

    public static function label(string $table): string
    {
        return self::LABELS[$table] ?? collect(config('permissions.menu'))->collapse()->get(str_replace('_', ' ', $table)) ?? Str::headline($table);
    }

    private static function walk(string $table, array $ids, callable $visit, array $seen = []): void
    {
        foreach (self::linksTo($table) as $link) {
            if (! self::goesAlong($link)) {
                continue;
            }
            // Rows can be reached twice, e.g. an item through its section and through the item it is inside.
            $rows = DB::table($link->table)->whereIn($link->column, $ids)->get()
                ->reject(fn ($row) => isset($row->id) && in_array($row->id, $seen[$link->table] ?? [], true))->values();
            $new = $rows->pluck('id')->filter()->values()->all();
            if ($rows->isEmpty()) {
                continue;
            }
            $visit($link->table, $new, $rows);
            if ($new !== []) {
                $seen[$link->table] = [...($seen[$link->table] ?? []), ...$new];
                self::walk($link->table, $new, $visit, $seen);
            }
        }
    }

    private static function goesAlong(object $link): bool
    {
        return $link->rule === 'CASCADE' && ! in_array($link->table, self::NEVER_REMOVED_ALONG, true);
    }

    private static function images(string $table, int $id): ?\Illuminate\Database\Query\Builder
    {
        $resource = collect(config('construction.resources'))->search(fn ($definition) => $definition['table'] === $table);

        return $resource ? DB::table('record_images')->where('resource', $resource)->where('record_id', $id) : null;
    }

    private static function linksTo(string $table): Collection
    {
        return self::links()->where('to', $table)->values();
    }

    /** Every link between tables, read from the database itself so a new table is never forgotten. */
    private static function links(): Collection
    {
        static $links = [];
        $database = DB::getDatabaseName();

        return $links[$database] ??= collect(DB::select(
            'SELECT k.table_name AS `table`, k.column_name AS `column`, k.referenced_table_name AS `to`, r.delete_rule AS `rule`
             FROM information_schema.key_column_usage k
             JOIN information_schema.referential_constraints r ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name AND r.table_name = k.table_name
             WHERE k.table_schema = ?',
            [$database],
        ));
    }

    /** The names behind the record's links, because those records can change or go later: column => name. */
    private static function linkedNames(string $table, array $row): array
    {
        $names = [];
        foreach (self::links()->where('table', $table) as $link) {
            $id = $row[$link->column] ?? null;
            if ($id && $link->column !== 'company_id' && ($linked = DB::table($link->to)->where('id', $id)->first())) {
                $names[$link->column] = self::name((array) $linked);
            }
        }

        return $names;
    }

    private static function name(array $row, array $names = []): string
    {
        if (! empty($row['first_name'])) {
            return trim($row['first_name'] . ' ' . ($row['last_name'] ?? ''));
        }
        foreach (self::NAME_FIELDS as $field) {
            if (isset($row[$field]) && is_scalar($row[$field]) && $row[$field] !== '') {
                return (string) $row[$field];
            }
        }

        return $names['employee_id'] ?? 'Record #' . $row['id'];
    }

    private static function withoutSecrets(array $row): array
    {
        return Arr::where($row, fn ($value, $key) => ! preg_match('/password|token|secret|api_key|_pin$|_code_hash|reset_code|verification_code/i', (string) $key));
    }
}
