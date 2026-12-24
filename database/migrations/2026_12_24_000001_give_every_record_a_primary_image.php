<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Pictures now live only on the Images tab, and the primary one is the record's image_url.
     * Covers chosen on the old project form join the tab, and records with images but no cover get their first image.
     */
    public function up(): void
    {
        foreach (['projects', 'employees', 'customers', 'suppliers', 'materials'] as $resource) {
            if (! Schema::hasColumn($resource, 'image_url')) {
                continue;
            }
            $images = $resource === 'projects' ? 'project_images' : 'record_images';
            $owner = fn (object $record) => $resource === 'projects'
                ? ['project_id' => $record->id]
                : ['company_id' => $record->company_id, 'resource' => $resource, 'record_id' => $record->id];

            foreach (DB::table($resource)->orderBy('id')->get(['id', 'company_id', 'image_url']) as $record) {
                if ($record->image_url) {
                    $key = $owner($record) + ['image_url' => $record->image_url];
                    if (DB::table($images)->where($key)->doesntExist()) {
                        DB::table($images)->insert($key + ['title' => 'Cover image', 'created_at' => now(), 'updated_at' => now()]);
                    }
                } elseif ($first = DB::table($images)->where($owner($record))->orderBy('id')->value('image_url')) {
                    DB::table($resource)->where('id', $record->id)->update(['image_url' => $first]);
                }
            }
        }
    }

    /** Nothing to undo: no column was added and no picture was removed. */
    public function down(): void
    {
    }
};
