<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Spatie\Permission\PermissionRegistrar;

return new class extends Migration
{
    public function up(): void
    {
        Schema::dropIfExists('user_branch');
        Schema::dropIfExists('transfers');

        $this->dropForeignKeysToBranches();
        $this->dropBranchColumns();

        Schema::dropIfExists('branches');
        Schema::dropIfExists('addresses');
        $this->removeBranchPermissions();
    }

    private function dropForeignKeysToBranches(): void
    {
        foreach ($this->tablesInCurrentSchema() as $tableInfo) {
            $tableName = $tableInfo['name'];
            if ($tableName === 'branches') {
                continue;
            }

            foreach (Schema::getForeignKeys($tableName) as $foreignKey) {
                if (($foreignKey['foreign_table'] ?? null) !== 'branches') {
                    continue;
                }

                Schema::table($tableName, static function (Blueprint $table) use ($foreignKey): void {
                    $table->dropForeign($foreignKey['name']);
                });
            }
        }
    }

    private function dropBranchColumns(): void
    {
        foreach ($this->tablesInCurrentSchema() as $tableInfo) {
            $tableName = $tableInfo['name'];
            $branchColumns = array_values(array_filter(
                array_column(Schema::getColumns($tableName), 'name'),
                static fn (string $column): bool => $column === 'branch_id' || str_ends_with($column, '_branch_id')
            ));

            if ($branchColumns === []) {
                continue;
            }

            foreach (Schema::getIndexes($tableName) as $index) {
                if (($index['primary'] ?? false) || array_intersect($branchColumns, $index['columns']) === []) {
                    continue;
                }

                Schema::table($tableName, static function (Blueprint $table) use ($index): void {
                    $table->dropIndex($index['name']);
                });
            }

            Schema::table($tableName, static function (Blueprint $table) use ($branchColumns): void {
                $table->dropColumn($branchColumns);
            });
        }
    }

    private function tablesInCurrentSchema(): array
    {
        $connection = DB::connection();
        $driver = $connection->getDriverName();

        if ($driver === 'mysql') {
            return Schema::getTables($connection->getDatabaseName());
        }

        if ($driver === 'pgsql') {
            $searchPath = $connection->getConfig('search_path') ?: 'public';
            return Schema::getTables(trim(explode(',', $searchPath)[0]));
        }

        return Schema::getTables();
    }

    private function removeBranchPermissions(): void
    {
        $permissionConfig = config('permission.table_names');
        $permissionTable = $permissionConfig['permissions'] ?? 'permissions';
        if (! Schema::hasTable($permissionTable)) {
            return;
        }

        $permissionIds = DB::table($permissionTable)
            ->whereIn('name', ['manage branches', 'view all branches'])
            ->pluck('id');

        if ($permissionIds->isNotEmpty()) {
            foreach ([
                $permissionConfig['role_has_permissions'] ?? 'role_has_permissions',
                $permissionConfig['model_has_permissions'] ?? 'model_has_permissions',
            ] as $pivotTable) {
                if (Schema::hasTable($pivotTable)) {
                    DB::table($pivotTable)->whereIn('permission_id', $permissionIds)->delete();
                }
            }

            DB::table($permissionTable)->whereIn('id', $permissionIds)->delete();
        }

        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function down(): void
    {
        // Branch data and legacy transfers are intentionally not restored.
    }
};
