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
use Illuminate\Validation\ValidationException;

/**
 * The engineers of a project: people from outside the company who take work as a subcontract, paid per m², and manage
 * their own workers. They are registered here, not as employees or users, and can work on many projects.
 */
class ProjectEngineerController extends Controller
{
    use ApiResponseTrait, ResolvesWho, WorksOnProjects;

    public function index(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        $this->project($companyId, $projectId);
        $engineers = DB::table('project_engineers')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')
            ->where('project_engineers.project_id', $projectId)->orderBy('project_engineers.id')
            ->get(['project_engineers.id', 'engineer_id', 'name', 'phone', 'project_engineers.created_at']);

        return $this->successResponse([
            'engineers' => $this->attachWho($companyId, 'project_engineers', $engineers),
            // Registered on another project before, so they need not be typed again.
            'available' => $request->user()->can('edit projects')
                ? DB::table('engineers')->where('company_id', $companyId)->whereNotIn('id', $engineers->pluck('engineer_id'))->orderBy('name')->get(['id', 'name', 'phone'])
                : [],
        ]);
    }

    /** Registers a new engineer by name and phone, or takes one registered before by engineer_id. */
    public function store(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $this->project($companyId, $projectId);
        $data = $request->validate([
            'engineer_id' => [
                'nullable', 'integer',
                Rule::exists('engineers', 'id')->where('company_id', $companyId),
                Rule::unique('project_engineers')->where('project_id', $projectId),
            ],
            'name' => ['required_without:engineer_id', 'nullable', 'string', 'max:180'],
            'phone' => ['required_without:engineer_id', 'nullable', 'string', 'max:40', 'phone'],
        ], ['engineer_id.unique' => 'This engineer is already on the project.']);

        $id = DB::transaction(function () use ($companyId, $projectId, $data, $request) {
            // Two people registering the same engineer at the same moment wait for each other.
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->value('id');
            $engineerId = $data['engineer_id'] ?? null;
            if (! $engineerId) {
                $engineer = ['company_id' => $companyId, 'name' => trim($data['name']), 'phone' => trim($data['phone'])];
                $this->abortIfPhoneIsTaken($companyId, $engineer['phone']);
                $engineerId = DB::table('engineers')->insertGetId($engineer + ['created_at' => now(), 'updated_at' => now()]);
                $this->audit($companyId, $request, 'created', 'engineers', $engineerId, [], $engineer);
            }
            $values = ['project_id' => $projectId, 'engineer_id' => $engineerId];
            $id = DB::table('project_engineers')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'assigned', 'project_engineers', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_engineers')->find($id), 'Engineer added.');
    }

    /** A changed name or phone is changed everywhere the engineer works. */
    public function update(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->validate([
            'name' => ['sometimes', 'required', 'string', 'max:180'],
            'phone' => ['sometimes', 'required', 'string', 'max:40', 'phone'],
        ]);
        abort_if($data === [], 422, 'No editable fields were provided.');

        DB::transaction(function () use ($companyId, $id, $data, $request) {
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->value('id');
            $old = $this->lockAssignment($companyId, $id);
            DB::table('project_engineers')->where('id', $id)->update(['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'project_engineers', $id, (array) $old, $data);

            $engineer = DB::table('engineers')->where('id', $old->engineer_id)->lockForUpdate()->first();
            $person = array_filter(
                array_map(fn ($value) => trim($value), $data),
                fn ($value, $key) => $value !== $engineer->$key,
                ARRAY_FILTER_USE_BOTH,
            );
            if ($person === []) {
                return;
            }
            if (isset($person['phone'])) {
                $this->abortIfPhoneIsTaken($companyId, $person['phone'], $engineer->id);
            }
            DB::table('engineers')->where('id', $engineer->id)->update($person + ['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'engineers', $engineer->id, (array) $engineer, $person);
            DB::table('project_items')->where('engineer_id', $engineer->id)->update(
                (isset($person['name']) ? ['name' => $person['name'], 'worker_name' => $person['name']] : [])
                + (isset($person['phone']) ? ['worker_phone' => $person['phone']] : [])
            );
        });

        return $this->successResponse(DB::table('project_engineers')->find($id), 'Engineer updated.');
    }

    /** Takes the engineer off this project. Someone who has no work and no other project is deleted from the engineers too. */
    public function destroy(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->only('reason');

        DB::transaction(function () use ($companyId, $id, $data, $request) {
            $old = $this->lockAssignment($companyId, $id);
            DeletedRecords::keep($request, 'project_engineers', (array) $old);
            DB::table('project_engineers')->where('id', $id)->delete();
            $this->audit($companyId, $request, 'removed', 'project_engineers', $id, (array) $old, $data);

            $engineer = DB::table('engineers')->where('id', $old->engineer_id)->lockForUpdate()->first();
            if (DeletedRecords::usedBy('engineers', $engineer->id)->isEmpty()) {
                DeletedRecords::remove($request, 'engineers', $engineer);
                $this->audit($companyId, $request, 'deleted', 'engineers', $engineer->id, (array) $engineer, $data);
            }
        });

        return $this->noContentResponse('Engineer removed.');
    }

    /** One person is registered once, so their work on every project stays together. */
    private function abortIfPhoneIsTaken(int $companyId, string $phone, ?int $exceptId = null): void
    {
        $name = DB::table('engineers')->where('company_id', $companyId)->when($exceptId, fn ($query) => $query->where('id', '!=', $exceptId))
            ->whereRaw("REPLACE(phone, ' ', '') = ?", [str_replace(' ', '', $phone)])->value('name');
        if ($name !== null) {
            throw ValidationException::withMessages(['phone' => "{$name} is already registered with this phone number."]);
        }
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
