<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Employees assigned to a project as its engineers. */
class ProjectEngineerController extends Controller
{
    use ApiResponseTrait, ResolvesWho, WorksOnProjects;

    public function index(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        $this->project($companyId, $projectId);
        $engineers = $this->employees($companyId)
            ->join('project_engineers', 'project_engineers.employee_id', '=', 'employees.id')
            ->where('project_engineers.project_id', $projectId)
            ->orderBy('project_engineers.id')
            ->addSelect('project_engineers.id', 'project_engineers.employee_id', 'project_engineers.role', 'project_engineers.assigned_date', 'employees.phone')
            ->get();

        // People who can still be assigned, only for users who may assign them.
        $available = $request->user()->can('edit projects')
            ? $this->employees($companyId)
                ->where('employees.status', 'active')
                ->whereNotIn('employees.id', DB::table('project_engineers')->where('project_id', $projectId)->select('employee_id'))
                ->orderBy('employees.first_name')->orderBy('employees.last_name')
                ->addSelect('employees.id')
                ->get()
            : [];

        return $this->successResponse([
            'engineers' => $this->attachWho($companyId, 'project_engineers', $engineers),
            'available' => $available,
        ]);
    }

    public function store(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $this->project($companyId, $projectId);
        $data = $request->validate([
            'employee_id' => [
                'required', 'integer',
                Rule::exists('employees', 'id')->where('company_id', $companyId)->where('status', 'active')->whereNull('deleted_at'),
                Rule::unique('project_engineers')->where('project_id', $projectId),
            ],
            'role' => ['nullable', 'string', 'max:80'],
            'assigned_date' => ['nullable', 'date'],
        ], ['employee_id.unique' => 'This engineer is already on the project.']);
        $data['assigned_date'] ??= now()->toDateString();

        $id = DB::transaction(function () use ($companyId, $projectId, $data, $request) {
            $id = DB::table('project_engineers')->insertGetId($data + ['project_id' => $projectId, 'created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'assigned', 'project_engineers', $id, [], $data + ['project_id' => $projectId]);

            return $id;
        });

        return $this->createdResponse(DB::table('project_engineers')->find($id), 'Engineer added.');
    }

    public function update(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->validate([
            'role' => ['sometimes', 'nullable', 'string', 'max:80'],
            'assigned_date' => ['sometimes', 'required', 'date'],
        ]);
        abort_if($data === [], 422, 'No editable fields were provided.');

        DB::transaction(function () use ($companyId, $id, $data, $request) {
            $old = $this->lockAssignment($companyId, $id);
            DB::table('project_engineers')->where('id', $id)->update($data + ['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'project_engineers', $id, (array) $old, $data);
        });

        return $this->successResponse(DB::table('project_engineers')->find($id), 'Engineer updated.');
    }

    public function destroy(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->only('reason');

        DB::transaction(function () use ($companyId, $id, $data, $request) {
            $old = $this->lockAssignment($companyId, $id);
            DeletedRecords::keep($request, 'project_engineers', (array) $old);
            DB::table('project_engineers')->where('id', $id)->delete();
            $this->audit($companyId, $request, 'removed', 'project_engineers', $id, (array) $old, $data);
        });

        return $this->noContentResponse('Engineer removed.');
    }

    private function employees(int $companyId)
    {
        return DB::table('employees')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('employees.company_id', $companyId)->whereNull('employees.deleted_at')
            ->select('employees.employee_no', 'positions.title as position')
            ->selectRaw("TRIM(CONCAT(employees.first_name, ' ', employees.last_name)) as name");
    }

    private function lockAssignment(int $companyId, int $id): object
    {
        $assignment = DB::table('project_engineers')
            ->join('projects', 'projects.id', '=', 'project_engineers.project_id')
            ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')
            ->where('project_engineers.id', $id)
            ->select('project_engineers.*')->lockForUpdate()->first();
        abort_if(! $assignment, 404, 'Engineer not found on this project.');

        return $assignment;
    }
}
