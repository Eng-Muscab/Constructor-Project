<?php

namespace App\Http\Controllers\Api;

use Illuminate\Routing\Controller;
use Illuminate\Http\Request;
use App\Traits\ApiFilterTrait;
use App\Support\DeletedRecords;
use App\Traits\ApiResponseTrait;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Spatie\Activitylog\Models\Activity;
use Spatie\Activitylog\ActivityLogger;

class BaseController extends Controller
{
    use ApiFilterTrait, ApiResponseTrait;

    protected $model;
    protected $searchableFields = [];
    protected $sortableFields = [];
    protected $defaultSortField = 'created_at';
    protected $defaultSortDirection = 'desc';
    protected $relationships = [];
    protected $validationRules = [];

    public function index(Request $request)
    {
        $query = $this->model::query();

        // Apply filters, search, and sorting
        $query = $this->applyApiFilters(
            $query,
            $request,
            $this->searchableFields,
            $this->sortableFields,
            $this->defaultSortField,
            $this->defaultSortDirection
        );

        // Load relationships if specified
        if (!empty($this->relationships)) {
            $query->with($this->relationships);
        }

        // Return paginated response
        return $this->paginateResponse($query, $request);
    }

    public function search(Request $request)
    {
        $request->validate([
            'q' => 'required|string|min:1',
            'per_page' => 'nullable|integer|min:1|max:100',
            'sort_by' => 'nullable|string|in:' . implode(',', $this->sortableFields),
            'sort_direction' => 'nullable|string|in:asc,desc'
        ]);

        $query = $this->model::query();

        // Load relationships if specified
        if (!empty($this->relationships)) {
            $query->with($this->relationships);
        }

        // Apply search
        $query = $this->applySearch($query, $request, $this->searchableFields);

        // Apply sorting if requested, otherwise use relevance sorting
        if ($request->has('sort_by')) {
            $query = $this->applySorting(
                $query,
                $request,
                $this->sortableFields,
                $this->defaultSortField,
                $this->defaultSortDirection
            );
        } else {
            // Use relevance-based sorting on the first searchable field
            $primaryField = !empty($this->searchableFields) ? $this->searchableFields[0] : 'id';
            $query = $this->applyRelevanceSorting($query, $request->q, $primaryField);
        }

        // Return paginated response
        return $this->paginateResponse($query, $request);
    }

    public function store(Request $request)
    {
        $validated = $request->validate($this->validationRules['store'] ?? []);
        $model = $this->model::create($validated);
        $this->logActivity(
            class_basename($this->model) . ' was created',
            $model,
            ['attributes' => $model->getAttributes()],
            'created'
        );
        return $this->createdResponse($model);
    }

    public function show($id)
    {
        $model = $this->model::with($this->relationships)->find($id);
        if (!$model) {
            return $this->notFoundResponse();
        }
        return $this->successResponse($model);
    }

    public function update(Request $request, $id)
    {
        $model = $this->model::find($id);
        if (!$model) {
            return $this->notFoundResponse();
        }
        $validated = $request->validate($this->validationRules['update'] ?? []);
        $old = $model->getOriginal();
        $model->update($validated);
        $this->logActivity(
            class_basename($this->model) . ' was updated',
            $model,
            ['old' => $old, 'attributes' => $model->getAttributes()],
            'updated'
        );
        return $this->successResponse($model, 'Resource updated successfully');
    }

    public function destroy($id)
    {
        $model = $this->model::find($id);
        if (!$model) {
            return $this->notFoundResponse();
        }
        DB::transaction(function () use ($model) {
            $table = $model->getTable();
            DeletedRecords::remove(request(), $table, DB::table($table)->where('id', $model->getKey())->lockForUpdate()->first(), $model);
            $this->logActivity(
                class_basename($this->model) . ' was deleted',
                $model,
                ['old' => $model->getOriginal(), 'reason' => request()->input('reason')],
                'deleted'
            );
        });
        return $this->noContentResponse('Resource deleted successfully');
    }

    protected function logActivity(string $description, $subject = null, array $properties = [], string $event = null)
    {
        $logName = $subject ? strtolower(class_basename($subject)) : strtolower(class_basename($this->model));
        $logger = activity($logName)
            ->causedBy(request()->user())
            ->withProperties($properties);
        if ($subject) {
            $logger->performedOn($subject);
        }
        if ($event) {
            $logger->event($event);
        }
        $logger->log($description);
    }
}
