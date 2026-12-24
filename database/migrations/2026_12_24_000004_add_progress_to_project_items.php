<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Percent of the work done. An item with others inside it shows their average instead.
        Schema::table('project_items', fn (Blueprint $table) => $table->unsignedTinyInteger('progress')->default(0)->after('planned_amount'));
    }

    public function down(): void
    {
        Schema::table('project_items', fn (Blueprint $table) => $table->dropColumn('progress'));
    }
};
