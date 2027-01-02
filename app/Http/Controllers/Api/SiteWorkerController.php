<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\KnowsEngineers;
use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Support\SiteWages;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** The people who work on the buildings. Their engineer registers them by name, phone and department; the office sets what one day is paid. */
class SiteWorkerController extends Controller
{
    use ApiResponseTrait, KnowsEngineers, ResolvesWho, WorksOnProjects;

    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view site workers');
        $seesWages = $this->seesWages($request);
        $own = $this->ownEngineer($request);
        $days = SiteWages::marks($companyId)->where('mark.status', 'present')->groupBy('mark.engineer_worker_id')->selectRaw('mark.engineer_worker_id as id, COUNT(*) as days')->pluck('days', 'id');
        $balances = $seesWages ? SiteWages::weeks($companyId)->groupBy('worker_id')->map(fn ($weeks) => round($weeks->sum('balance'), 2)) : collect();
        $workers = $this->workers($companyId)->when($own, fn ($query) => $query->where('worker.engineer_id', $own))->orderBy('worker.name')->get()->each(function ($worker) use ($days, $balances, $seesWages) {
            $worker->days_worked = (int) ($days[$worker->id] ?? 0);
            if (! $seesWages) {
                $this->withoutPay($worker);
            } else {
                $worker->balance = $balances[$worker->id] ?? 0;
            }
        });

        return $this->successResponse(['workers' => $this->attachWho($companyId, 'engineer_workers', $workers), 'wages_visible' => $seesWages] + $this->choices($request, $companyId));
    }

    public function store(Request $request)
    {
        $companyId = $this->authorizeCompany($request, $request->user()?->can('create site reports') ? 'create site reports' : 'create site workers');
        $data = $request->validate(['engineer_id' => ['required', 'integer']] + $this->rules($request, $companyId, 'required'));
        $engineerId = (int) $data['engineer_id'];
        $this->engineer($request, $companyId, $engineerId);
        $values = $this->values($data) + ['company_id' => $companyId, 'engineer_id' => $engineerId];
        $id = DB::transaction(function () use ($request, $companyId, $engineerId, $values) {
            DB::table('engineers')->where('id', $engineerId)->lockForUpdate()->value('id');
            $this->abortIfPhoneIsTaken($engineerId, $values['phone']);
            $id = DB::table('engineer_workers')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'engineer_workers', $id, [], $values);

            return $id;
        });

        return $this->createdResponse($this->worker($request, $companyId, $id), 'Worker added.');
    }

    /** Someone who no longer works for the engineer is made inactive, so the days they worked stay. */
    public function update(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, $request->user()?->can('create site reports') ? 'create site reports' : 'edit site workers');
        $worker = $this->find($request, $companyId, $id);
        $data = $request->validate($this->rules($request, $companyId, 'sometimes') + [
            'is_active' => ['sometimes', 'boolean'],
            // From which day a changed daily pay counts; days before it keep what they were worth.
            'pay_from' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:' . WorkWeek::today()],
        ]);
        $values = $this->values($data);
        abort_if($values === [], 422, 'No editable fields were provided.');
        DB::transaction(function () use ($request, $companyId, $id, $values, $data) {
            DB::table('engineers')->where('id', DB::table('engineer_workers')->where('id', $id)->value('engineer_id'))->lockForUpdate()->value('id');
            $worker = DB::table('engineer_workers')->where('id', $id)->lockForUpdate()->first();
            abort_if(! $worker, 404, 'Worker not found.');
            if (isset($values['phone'])) {
                $this->abortIfPhoneIsTaken((int) $worker->engineer_id, $values['phone'], $id);
            }
            DB::table('engineer_workers')->where('id', $id)->update($values + ['updated_at' => now()]);
            if (isset($values['day_pay']) && (float) $values['day_pay'] !== (float) $worker->day_pay) {
                $from = $data['pay_from'] ?? WorkWeek::today();
                // Days worked before the first daily pay was set have no worth yet, so they get it too.
                DB::table('site_report_workers')->where('engineer_worker_id', $id)->where('status', 'present')
                    ->where(fn ($days) => $days->whereNull('amount')->orWhereIn('site_report_id', DB::table('site_reports')->where('company_id', $companyId)->where('report_date', '>=', $from)->select('id')))
                    ->update(['amount' => $values['day_pay'], 'updated_at' => now()]);
                SiteWages::abortIfPaidMore($companyId, [$id]);
                $values['pay_from'] = $from;
            }
            $this->audit($companyId, $request, 'updated', 'engineer_workers', $id, array_intersect_key((array) $worker, $values), $values);
        });

        return $this->successResponse($this->worker($request, $companyId, (int) $worker->id), 'Worker updated.');
    }

    /** Only for one entered by mistake: a worker with days or payments is made inactive instead. */
    public function destroy(Request $request, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'delete site workers');
        $this->find($request, $companyId, $id);
        DB::transaction(function () use ($request, $companyId, $id) {
            $worker = DB::table('engineer_workers')->where('id', $id)->lockForUpdate()->first();
            abort_if(! $worker, 404, 'Worker not found.');
            DeletedRecords::remove($request, 'engineer_workers', $worker);
            $this->audit($companyId, $request, 'deleted', 'engineer_workers', $id, (array) $worker, $request->only('reason'));
        });

        return $this->noContentResponse('Worker deleted.');
    }

    /** The engineers and departments a worker can be given. */
    private function choices(Request $request, int $companyId): array
    {
        $own = $this->ownEngineer($request);

        return [
            'engineers' => DB::table('engineers')->where('company_id', $companyId)->when($own, fn ($query) => $query->where('id', $own))->orderBy('name')->get(['id', 'name', 'phone']),
            'departments' => self::departments($companyId),
        ];
    }

    /** The kinds of work on a building: the same departments the projects use. */
    public static function departments(int $companyId)
    {
        return DB::table('work_categories')->where('company_id', $companyId)->where('is_active', true)->whereNull('deleted_at')->orderBy('name')->get(['id', 'name']);
    }

    private function rules(Request $request, int $companyId, string $presence): array
    {
        return [
            'name' => [$presence, 'required', 'string', 'max:180'],
            'phone' => [$presence, 'required', 'string', 'max:40', 'phone'],
            'work_category_id' => [$presence, 'required', 'integer', Rule::exists('work_categories', 'id')->where('company_id', $companyId)->whereNull('deleted_at')],
        ] + ($this->seesWages($request) ? ['day_pay' => ['sometimes', 'nullable', 'numeric', 'decimal:0,2', 'gt:0', 'max:99999']] : []);
    }

    private function values(array $data): array
    {
        $values = array_map(fn ($value) => is_string($value) ? trim($value) : $value, array_intersect_key($data, array_flip(['name', 'phone', 'work_category_id', 'day_pay', 'is_active'])));

        // An empty daily pay means it is not set yet; one that is set is changed, not taken away.
        return array_filter($values, fn ($value) => $value !== null);
    }

    private function engineer(Request $request, int $companyId, int $engineerId): void
    {
        $own = $this->ownEngineer($request);
        abort_unless(($own === null || $own === $engineerId) && DB::table('engineers')->where('company_id', $companyId)->where('id', $engineerId)->exists(), 404, 'Engineer not found.');
    }

    private function find(Request $request, int $companyId, int $id): object
    {
        $worker = DB::table('engineer_workers')->where('company_id', $companyId)->where('id', $id)->first();
        abort_if(! $worker, 404, 'Worker not found.');
        $this->engineer($request, $companyId, (int) $worker->engineer_id);

        return $worker;
    }

    /** The same person twice under one engineer would be paid twice. */
    private function abortIfPhoneIsTaken(int $engineerId, string $phone, ?int $exceptId = null): void
    {
        $name = DB::table('engineer_workers')->where('engineer_id', $engineerId)->when($exceptId, fn ($query) => $query->where('id', '!=', $exceptId))
            ->whereRaw("REPLACE(phone, ' ', '') = ?", [str_replace(' ', '', $phone)])->value('name');
        abort_if($name !== null, 422, "{$name} is already registered with this phone number.");
    }

    private function workers(int $companyId)
    {
        return DB::table('engineer_workers as worker')->join('engineers', 'engineers.id', '=', 'worker.engineer_id')->leftJoin('work_categories as department', 'department.id', '=', 'worker.work_category_id')
            ->where('worker.company_id', $companyId)->select(['worker.id', 'worker.engineer_id', 'engineers.name as engineer', 'worker.name', 'worker.phone', 'worker.work_category_id', 'department.name as department',
                'worker.day_pay', 'worker.is_active', 'worker.created_at']);
    }

    private function worker(Request $request, int $companyId, int $id): object
    {
        $worker = $this->workers($companyId)->where('worker.id', $id)->first();

        return $this->seesWages($request) ? $worker : $this->withoutPay($worker);
    }

    private function withoutPay(object $worker): object
    {
        unset($worker->day_pay);

        return $worker;
    }
}
