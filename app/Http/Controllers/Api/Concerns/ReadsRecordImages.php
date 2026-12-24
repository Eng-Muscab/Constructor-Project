<?php

namespace App\Http\Controllers\Api\Concerns;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/** Photos shown on the Images tab of a record's details page. */
trait ReadsRecordImages
{
    private function imageTable(string $resource): string
    {
        return $resource === 'projects' ? 'project_images' : 'record_images';
    }

    /** The columns that tie an image to its record. */
    private function imageOwner(string $resource, object $record): array
    {
        return $resource === 'projects'
            ? ['project_id' => $record->id]
            : ['company_id' => $record->company_id, 'resource' => $resource, 'record_id' => $record->id];
    }

    private function imageQuery(string $resource, object $record): Builder
    {
        return DB::table($this->imageTable($resource) . ' as images')
            ->leftJoin('users', 'users.id', '=', 'images.uploaded_by')
            ->where(collect($this->imageOwner($resource, $record))->mapWithKeys(fn ($value, $column) => ["images.{$column}" => $value])->all())
            ->select('images.id', 'images.title', 'images.image_url', 'images.created_at', 'users.name as who');
    }

    /** The address of the primary image, kept on the record itself. */
    private function primaryUrl(string $resource, object $record, bool $lock = false): ?string
    {
        return DB::table(config("construction.resources.{$resource}.table"))->where('id', $record->id)
            ->when($lock, fn ($query) => $query->lockForUpdate())
            ->value('image_url');
    }

    /** The primary image, then the newest. An employee's profile photo comes last and is managed from the user account, so it cannot be deleted here. */
    private function recordImages(string $resource, object $record): Collection
    {
        $primary = $this->primaryUrl($resource, $record);
        $images = $this->imageQuery($resource, $record)->orderByDesc('images.id')->get()
            ->each(function ($image) use ($primary) {
                $image->can_delete = true;
                $image->is_primary = $image->image_url === $primary;
            })
            ->sortByDesc('is_primary')->values();

        if ($resource === 'employees' && ! empty($record->user_id)) {
            $path = DB::table('users')->where('id', $record->user_id)->where('company_id', $record->company_id)->value('profile_image');
            if (is_string($path) && $path !== '') {
                $images->push((object) [
                    'id' => "employee-{$record->id}",
                    'title' => 'Employee photo',
                    'image_url' => preg_match('#^(https?://|data:|/)#i', $path) ? $path : Storage::disk('public')->url($path),
                    'created_at' => null,
                    'who' => null,
                    'can_delete' => false,
                    'is_primary' => false,
                ]);
            }
        }

        return $images;
    }
}
