<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ReadsRecordImages;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/** Photos of a project, employee, customer, supplier or material. A record's single cover image stays on its image_url column. */
class RecordImageController extends Controller
{
    use ApiResponseTrait, ReadsRecordImages, WorksOnProjects;

    public function index(Request $request, string $resource, int $id)
    {
        return $this->successResponse($this->recordImages($resource, $this->record($request, $resource, $id, 'view')));
    }

    /** One file per request, so many photos never exceed the server's upload size limit. */
    public function store(Request $request, string $resource, int $id)
    {
        $record = $this->record($request, $resource, $id, 'edit');
        $data = $request->validate([
            'image' => ['required', 'file', 'mimes:jpeg,png,jpg,gif,webp', 'max:10240'],
            'title' => ['nullable', 'string', 'max:180'],
        ]);

        $file = $data['image'];
        $title = $data['title'] ?? (Str::limit(pathinfo($file->getClientOriginalName(), PATHINFO_FILENAME), 177) ?: 'Image');
        $folder = 'upload/construction/' . ($resource === 'projects' ? 'project' : $resource) . "-images/{$id}";
        $name = Str::uuid() . '.' . $file->extension();
        $file->move(public_path($folder), $name);

        try {
            $imageId = DB::transaction(function () use ($resource, $record, $request, $title, $folder, $name) {
                $table = $this->imageTable($resource);
                $values = $this->imageOwner($resource, $record) + ['title' => $title, 'image_url' => "/{$folder}/{$name}"];
                $imageId = DB::table($table)->insertGetId($values + ['uploaded_by' => $request->user()->id, 'created_at' => now(), 'updated_at' => now()]);
                $this->audit($record->company_id, $request, 'created', $table, $imageId, [], $values);

                return $imageId;
            });
        } catch (\Throwable $error) {
            File::delete(public_path("{$folder}/{$name}"));
            throw $error;
        }

        return $this->createdResponse($this->imageQuery($resource, $record)->where('images.id', $imageId)->first(), 'Image added.');
    }

    public function destroy(Request $request, string $resource, int $id, int $imageId)
    {
        $record = $this->record($request, $resource, $id, 'edit');
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:2000']]);

        $image = DB::transaction(function () use ($resource, $record, $imageId, $data, $request) {
            $table = $this->imageTable($resource);
            $image = DB::table($table)->where($this->imageOwner($resource, $record))->where('id', $imageId)->lockForUpdate()->first();
            abort_if(! $image, 404, 'Image not found.');
            DB::table($table)->where('id', $imageId)->delete();
            $this->audit($record->company_id, $request, 'deleted', $table, $imageId, (array) $image, $data);

            return $image;
        });
        File::delete(public_path(ltrim($image->image_url, '/')));

        return $this->noContentResponse('Image deleted.');
    }

    private function record(Request $request, string $resource, int $id, string $action): object
    {
        $definition = config("construction.resources.{$resource}");
        $companyId = $this->authorizeCompany($request, "{$action} {$definition['permission']}");
        $record = DB::table($definition['table'])->where('company_id', $companyId)->where('id', $id)
            ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();
        abort_if(! $record, 404, 'Record not found.');

        return $record;
    }
}
