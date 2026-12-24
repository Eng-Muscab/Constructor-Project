<?php

use App\Models\User;
use App\Support\DeletedRecords;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Deleted records used to stay hidden in their own table. They now move to one table that only tells what was deleted. */
return new class extends Migration
{
    public function up(): void
    {
        if (! Schema::hasTable('deleted_records')) {
            Schema::create('deleted_records', function (Blueprint $table) {
                $table->id();
                $table->unsignedBigInteger('company_id')->nullable();
                $table->string('module', 80);
                $table->unsignedBigInteger('record_id');
                $table->string('record_name');
                $table->json('data');
                $table->json('names');
                $table->json('parts');
                $table->text('reason')->nullable();
                // No link to users: this table must never stop or change because of another one.
                $table->unsignedBigInteger('deleted_by')->nullable();
                $table->string('deleted_by_name')->nullable();
                $table->timestamp('deleted_at')->useCurrent();
                $table->index(['company_id', 'deleted_at']);
                $table->index(['module', 'record_id']);
            });
        }

        $tables = collect(config('construction.resources'))->pluck('table')->merge(['users', 'roles'])->unique()
            ->filter(fn ($table) => Schema::hasColumn($table, 'deleted_at'));
        $moved = [];
        foreach ($tables as $table) {
            foreach (DB::table($table)->whereNotNull('deleted_at')->orderBy('id')->get() as $row) {
                $moved[] = [$table, $row];
                if ($this->known($table, $row->id)) {
                    continue;
                }
                $log = DB::table('audit_logs')->where('event', 'deleted')->where('auditable_type', $table)->where('auditable_id', $row->id)->orderByDesc('id')->first();
                DeletedRecords::store($table, ['deleted_at' => null] + (array) $row, DeletedRecords::parts($table, $row->id), $this->deletion($log, $row->company_id ?? null, $row->deleted_at));
            }
        }

        // One that old payments or attendance still name stays hidden, so those keep the name.
        foreach ($moved as [$table, $row]) {
            DB::transaction(function () use ($table, $row) {
                if (DeletedRecords::usedBy($table, $row->id)->isEmpty()) {
                    DeletedRecords::erase($table, $row->id, $table === 'users' ? User::withTrashed()->find($row->id) : null);
                }
            });
        }

        // Images, items and engineers were already really deleted; the activity log still has them.
        foreach (DB::table('audit_logs')->whereIn('event', ['deleted', 'removed'])->whereNotNull('old_values')->orderBy('id')->get() as $log) {
            $row = json_decode($log->old_values, true);
            if (isset($row['id']) && Schema::hasTable($log->auditable_type) && ! $this->known($log->auditable_type, $log->auditable_id)
                && ! DB::table($log->auditable_type)->where('id', $log->auditable_id)->exists()) {
                DeletedRecords::store($log->auditable_type, $row, [], $this->deletion($log, $log->company_id, $log->created_at));
            }
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('deleted_records');
    }

    private function known(string $table, int $id): bool
    {
        return DB::table('deleted_records')->where('module', $table)->where('record_id', $id)->exists();
    }

    private function deletion(?object $log, ?int $companyId, string $date): array
    {
        return [
            'company_id' => $companyId ?? $log?->company_id,
            'reason' => json_decode($log->new_values ?? '[]', true)['reason'] ?? null,
            'deleted_by' => $log?->user_id,
            'deleted_by_name' => $log?->user_id ? DB::table('users')->where('id', $log->user_id)->value('name') : null,
            'deleted_at' => $date,
        ];
    }
};
