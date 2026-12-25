<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A part with floors (Faryamo, Feyrole, the Finishing trades and every part added by name) gets one line per floor of the
 * project, and its table lists the workers paid per m² on those floors.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->boolean('has_floors')->default(false)->after('floor_no');
        });

        foreach (config('construction.project_parts', []) as $sectionCode => $parts) {
            $codes = collect($parts)->where('floors', true)->pluck('code')->all();
            DB::table('project_items')
                ->whereNull('parent_id')
                ->whereIn('code', $codes)
                ->whereIn('project_section_id', DB::table('project_sections')->where('code', $sectionCode)->select('id'))
                ->update(['has_floors' => true]);
        }
    }

    public function down(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->dropColumn('has_floors');
        });
    }
};
