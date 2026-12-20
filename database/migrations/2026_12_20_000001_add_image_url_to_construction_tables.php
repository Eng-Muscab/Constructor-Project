<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    private array $tables = [
        'projects',
        'employees',
        'departments',
        'customers',
        'suppliers',
        'subcontractors',
        'equipment',
        'materials',
        'warehouses',
    ];

    public function up(): void
    {
        foreach ($this->tables as $tableName) {
            if (Schema::hasTable($tableName) && ! Schema::hasColumn($tableName, 'image_url')) {
                Schema::table($tableName, function (Blueprint $table) {
                    $table->string('image_url', 255)->nullable();
                });
            }
        }
    }

    public function down(): void
    {
        foreach ($this->tables as $tableName) {
            if (Schema::hasTable($tableName) && Schema::hasColumn($tableName, 'image_url')) {
                Schema::table($tableName, function (Blueprint $table) {
                    $table->dropColumn('image_url');
                });
            }
        }
    }
};
