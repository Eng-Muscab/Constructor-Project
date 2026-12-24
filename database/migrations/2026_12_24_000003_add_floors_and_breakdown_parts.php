<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** A project says what building it is and how many floors it has; its breakdown starts with fixed parts, e.g. Faryamo and Material. */
return new class extends Migration
{
    private const ORDER = ['structural' => 1, 'finishing' => 2, 'other' => 3];

    public function up(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->string('building_type', 20)->nullable()->after('name');
            $table->unsignedSmallInteger('floors')->nullable()->after('building_type');
        });

        Schema::table('project_items', function (Blueprint $table) {
            // Set on the parts and floors the system adds itself, which people cannot rename or delete.
            $table->string('code', 40)->nullable()->after('parent_id');
            $table->unsignedSmallInteger('floor_no')->nullable()->after('code');
            // Deleting a project removes its whole tree; deleting one item is still refused while others are inside it.
            $table->dropForeign(['parent_id']);
            $table->foreign('parent_id')->references('id')->on('project_items')->cascadeOnDelete();
        });

        foreach (self::ORDER as $code => $order) {
            DB::table('project_sections')->where('code', $code)->update(['sort_order' => $order]);
        }
    }

    public function down(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->dropForeign(['parent_id']);
            $table->foreign('parent_id')->references('id')->on('project_items')->restrictOnDelete();
            $table->dropColumn(['code', 'floor_no']);
        });
        Schema::table('projects', fn (Blueprint $table) => $table->dropColumn(['building_type', 'floors']));
    }
};
