<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('organizations', fn (Blueprint $table) => $table->string('name')->nullable()->change());
    }

    public function down(): void
    {
        DB::table('organizations')->whereNull('name')->update(['name' => 'Organization']);
        Schema::table('organizations', fn (Blueprint $table) => $table->string('name')->nullable(false)->change());
    }
};
