<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\KnowsEngineers;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Support\ProjectPayments;
use App\Support\SiteWages;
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
    use ApiResponseTrait, KnowsEngineers, ResolvesWho, WorksOnProjects;

    public function index(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        $this->project($companyId, $projectId);
        $engineers = DB::table('project_engineers')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')
            ->where('project_engineers.project_id', $projectId)->orderBy('project_engineers.id')
            ->leftJoin('users', 'users.id', '=', 'engineers.user_id')
            ->get(['project_engineers.id', 'engineer_id', 'engineers.name', 'engineers.phone', 'sends_reports', 'engineers.user_id', 'users.name as account', 'project_engineers.created_at'])
            ->each(fn ($engineer) => $engineer->sends_reports = (bool) $engineer->sends_reports);

        return $this->successResponse([
            'engineers' => $this->attachWho($companyId, 'project_engineers', $engineers),
            // Registered on another project before, so they need not be typed again.
            'available' => $request->user()->can('edit projects')
                ? DB::table('engineers')->where('company_id', $companyId)->whereNotIn('id', $engineers->pluck('engineer_id'))->orderBy('name')->get(['id', 'name', 'phone'])
                : [],
            // The accounts an engineer can sign in with, for those who may see the users.
            'accounts' => $request->user()->can('edit projects') && $request->user()->can('view users')
                ? DB::table('users')->where('company_id', $companyId)->where('status', 'active')->whereNull('deleted_at')->orderBy('name')->get(['id', 'name', 'email'])
                : [],
        ]);
    }

    /** Everything about one engineer on this project: the work and its money, every payment, the workers and their days. */
    public function show(Request $request, int $projectId, int $engineerId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        $project = $this->project($companyId, $projectId);
        $own = $this->ownEngineer($request);
        $engineer = DB::table('project_engineers')->join('engineers', 'engineers.id', '=', 'project_engineers.engineer_id')->where('project_id', $projectId)->where('engineer_id', $engineerId)
            ->first(['project_engineers.id', 'engineer_id', 'engineers.name', 'engineers.phone', 'sends_reports', 'project_engineers.created_at']);
        abort_if(! $engineer || ($own !== null && $own !== $engineerId), 404, 'Engineer not found on this project.');
        $engineer->sends_reports = (bool) $engineer->sends_reports;

        $lines = DB::table('project_items as line')->join('project_items as floor', 'floor.id', '=', 'line.parent_id')->leftJoin('project_items as part', 'part.id', '=', 'floor.parent_id')
            ->join('project_sections as section', 'section.id', '=', 'line.project_section_id')->where('section.project_id', $projectId)->where('line.engineer_id', $engineerId)->where('line.type', 'labour')
            ->orderBy('section.sort_order')->orderBy('line.id')
            ->get(['line.id', 'section.name as section', 'part.name as part', 'floor.name as floor', 'line.quantity', 'line.unit_price', 'line.planned_amount as total']);
        $paid = ProjectPayments::paid(ProjectPayments::WORK, $lines->pluck('id'));
        $lines->each(function ($line) use ($paid) {
            $line->total = (float) $line->total;
            $line->paid = (float) ($paid[$line->id] ?? 0);
            $line->left = round($line->total - $line->paid, 2);
            $line->status = ProjectPayments::status($line->total, $line->paid);
        });
        // One payment can be for several work lines.
        $payments = ProjectPayments::list(ProjectPayments::WORK, $lines->pluck('id'))->flatten(1)->groupBy('id')->map(function ($parts) {
            $payment = clone $parts[0];
            unset($payment->target_id);
            $payment->amount = round($parts->sum('amount'), 2);

            return $payment;
        })->sortBy([['payment_date', 'desc'], ['id', 'desc']])->values();

        $marks = SiteWages::marks($companyId)->join('engineer_workers as worker', 'worker.id', '=', 'mark.engineer_worker_id')->where('report.project_id', $projectId)->where('report.engineer_id', $engineerId)
            ->orderByDesc('report.report_date')->orderBy('worker.name')->get(['mark.engineer_worker_id', 'worker.name', 'mark.status', 'report.report_date']);
        $seesWages = $this->seesWages($request);
        $weeks = $seesWages ? SiteWages::weeks($companyId, $projectId, $engineerId) : collect();
        $workers = DB::table('engineer_workers as worker')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')->where('worker.engineer_id', $engineerId)->orderBy('worker.name')
            ->get(['worker.id', 'worker.name', 'worker.phone', 'department.name as department', 'worker.is_active', 'worker.day_pay'])
            ->map(function ($worker) use ($marks, $weeks, $seesWages) {
                $days = $marks->where('engineer_worker_id', $worker->id);
                $wages = $weeks->where('worker_id', $worker->id);
                $money = $seesWages ? ['day_pay' => $worker->day_pay, 'earned' => round($wages->sum('earned'), 2), 'paid' => round($wages->sum('paid'), 2), 'balance' => round($wages->sum('balance'), 2)] : [];
                unset($worker->day_pay);

                return (array) $worker + ['present' => $days->where('status', 'present')->count(), 'absent' => $days->where('status', 'absent')->count()] + $money;
            });

        return $this->successResponse([
            'engineer' => $this->attachWho($companyId, 'project_engineers', collect([$engineer]))->first(),
            'currency_code' => $project->currency_code,
            'wages_visible' => $seesWages,
            'totals' => ['work' => round($lines->sum('total'), 2), 'paid' => round($lines->sum('paid'), 2), 'left' => round($lines->sum('left'), 2),
                'paid_to_workers' => round($payments->where('for_workers', true)->sum('amount'), 2)] + ($seesWages ? ['owed_to_workers' => round($workers->sum('balance'), 2)] : []),
            'work' => $lines,
            'payments' => $payments,
            'workers' => $workers,
            'days' => $marks->groupBy('report_date')->map(fn ($day, $date) => ['date' => $date, 'present' => $day->where('status', 'present')->pluck('name')->values(), 'absent' => $day->where('status', 'absent')->pluck('name')->values()])->values(),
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
            'sends_reports' => ['sometimes', 'boolean'],
            'user_id' => $this->accountRules($companyId),
        ], ['engineer_id.unique' => 'This engineer is already on the project.']);
        $this->authorizeAccount($request, $data);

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
            $this->saveAccount($companyId, $request, $engineerId, $data);
            $values = ['project_id' => $projectId, 'engineer_id' => $engineerId, 'sends_reports' => (bool) ($data['sends_reports'] ?? false)];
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
            'sends_reports' => ['sometimes', 'boolean'],
            'user_id' => $this->accountRules($companyId),
        ]);
        $this->authorizeAccount($request, $data);
        abort_if($data === [], 422, 'No editable fields were provided.');

        DB::transaction(function () use ($companyId, $id, $data, $request) {
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->value('id');
            $old = $this->lockAssignment($companyId, $id);
            DB::table('project_engineers')->where('id', $id)->update(array_intersect_key($data, ['sends_reports' => 1]) + ['updated_at' => now()]);
            $this->saveAccount($companyId, $request, (int) $old->engineer_id, $data);
            $this->audit($companyId, $request, 'updated', 'project_engineers', $id, (array) $old, $data);

            $engineer = DB::table('engineers')->where('id', $old->engineer_id)->lockForUpdate()->first();
            $person = array_filter(
                array_map(fn ($value) => trim($value), array_intersect_key($data, ['name' => 1, 'phone' => 1])),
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
            // One with an account stays: that account would otherwise stop being an engineer's, and see every site report.
            if ($engineer->user_id === null && DeletedRecords::usedBy('engineers', $engineer->id)->isEmpty()) {
                DeletedRecords::remove($request, 'engineers', $engineer);
                $this->audit($companyId, $request, 'deleted', 'engineers', $engineer->id, (array) $engineer, $data);
            }
        });

        return $this->noContentResponse('Engineer removed.');
    }

    private function accountRules(int $companyId): array
    {
        return ['sometimes', 'nullable', 'integer', Rule::exists('users', 'id')->where('company_id', $companyId)->whereNull('deleted_at')];
    }

    /** The account decides what someone sees of the site reports, so it takes the permission to see the users too. */
    private function authorizeAccount(Request $request, array $data): void
    {
        if (array_key_exists('user_id', $data)) {
            $this->authorizeCompany($request, 'view users');
        }
    }

    /** The account the engineer signs in with. It then shows only their own site reports. */
    private function saveAccount(int $companyId, Request $request, int $engineerId, array $data): void
    {
        $old = DB::table('engineers')->where('id', $engineerId)->value('user_id');
        if (! array_key_exists('user_id', $data) || (int) $old === (int) $data['user_id']) {
            return;
        }
        $taken = $data['user_id'] ? DB::table('engineers')->where('user_id', $data['user_id'])->value('name') : null;
        if ($taken !== null) {
            throw ValidationException::withMessages(['user_id' => "This account already belongs to {$taken}."]);
        }
        DB::table('engineers')->where('id', $engineerId)->update(['user_id' => $data['user_id'], 'updated_at' => now()]);
        $this->audit($companyId, $request, 'updated', 'engineers', $engineerId, ['user_id' => $old], ['user_id' => $data['user_id']]);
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
