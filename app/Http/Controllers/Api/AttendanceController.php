<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/** One present / absent mark per employee, project and day. Taken from the mobile app or the web. */
class AttendanceController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    /** With a project: everyone who can be marked there that day. Without one: every mark taken that day. */
    public function index(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view attendance');
        $data = $request->validate(['project_id' => ['nullable', 'integer'], 'date' => ['nullable', 'date_format:Y-m-d']]);
        $date = $data['date'] ?? WorkWeek::today();
        if (empty($data['project_id'])) {
            return $this->successResponse($this->day($companyId, $date));
        }

        return $this->successResponse($this->sheet($companyId, $this->project($companyId, (int) $data['project_id']), $date));
    }

    /** Attendance is taken for today only. Saves the marks that were sent; employees that were not sent keep theirs. */
    public function store(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create attendance');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'date' => ['nullable', 'date_format:Y-m-d', 'in:' . WorkWeek::today()],
            'employees' => ['required', 'array', 'min:1', 'max:1000'],
            'employees.*.employee_id' => ['required', 'integer', 'distinct'],
            'employees.*.status' => ['required', 'in:present,absent'],
        ], ['date.in' => 'Attendance can only be taken for today.']);
        $project = $this->project($companyId, (int) $data['project_id']);
        $date = $data['date'] ?? WorkWeek::today();
        $marks = collect($data['employees'])->pluck('status', 'employee_id');

        DB::transaction(function () use ($companyId, $project, $date, $marks, $request) {
            // One save or salary payment at a time, so nobody is charged twice for a day.
            DB::table('companies')->where('id', $companyId)->lockForUpdate()->first();
            $attendance = DB::table('attendance')->where('project_id', $project->id)->where('attendance_date', $date)->first();
            $old = $attendance ? DB::table('attendance_details')->where('attendance_id', $attendance->id)->get()->keyBy('employee_id') : collect();
            $employees = DB::table('employees')->where('company_id', $companyId)->whereIn('id', $marks->keys())
                ->where(fn ($query) => $query->where(fn ($active) => $active->where('status', 'active')->whereNull('deleted_at'))->orWhereIn('id', $old->keys()))
                ->get()->keyBy('id');
            abort_if($employees->count() !== $marks->count(), 422, 'An employee is not active or does not belong to your company.');

            $elsewhere = $this->presentElsewhere($companyId, $project->id, $date);
            foreach ($marks as $id => $status) {
                abort_if($status === 'present' && isset($elsewhere[$id]), 422, "{$this->name($employees[$id])} is already present at " . ($elsewhere[$id] ?? '') . ' on this day.');
            }

            $now = now();
            $attendanceId = $attendance?->id ?? DB::table('attendance')->insertGetId([
                'company_id' => $companyId, 'project_id' => $project->id, 'attendance_date' => $date, 'status' => 'recorded',
                'recorded_by' => $request->user()->id, 'created_at' => $now, 'updated_at' => $now,
            ]);
            $changes = [];
            foreach ($marks as $id => $status) {
                $before = $old[$id]->status ?? null;
                if ($before === $status) {
                    continue;
                }
                $changes[$id] = $status;
                DB::table('attendance_details')->updateOrInsert(
                    ['attendance_id' => $attendanceId, 'employee_id' => $id],
                    ['status' => $status, 'amount' => $status === 'present' ? WorkWeek::dayRate($employees[$id]->salary_type, $employees[$id]->salary_amount) : 0, 'updated_at' => $now] + ($before ? [] : ['created_at' => $now]),
                );
            }
            if ($changes === []) {
                return;
            }

            $this->keepPaidDays($companyId, $date, collect($changes)->filter(fn ($status, $id) => ($old[$id]->status ?? null) === 'present')->keys()->all(), $employees);
            DB::table('attendance')->where('id', $attendanceId)->update(['recorded_by' => $request->user()->id, 'updated_at' => $now]);
            $this->audit($companyId, $request, $attendance ? 'updated' : 'recorded', 'attendance', $attendanceId,
                $old->only(array_keys($changes))->map->status->all(), ['project_id' => $project->id, 'date' => $date, 'employees' => $changes]);
        });

        return $this->successResponse($this->sheet($companyId, $project, $date), 'Attendance saved.');
    }

    /** Everything taken on a day, on all projects. */
    private function day(int $companyId, string $date): array
    {
        $marks = DB::table('attendance_details')
            ->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
            ->join('projects', 'projects.id', '=', 'attendance.project_id')
            ->join('employees', 'employees.id', '=', 'attendance_details.employee_id')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->leftJoin('users', 'users.id', '=', 'attendance.recorded_by')
            ->where('attendance.company_id', $companyId)->where('attendance.attendance_date', $date)
            ->orderBy('projects.name')->orderBy('employees.first_name')->orderBy('employees.last_name')
            ->get(['attendance_details.id', 'attendance.project_id', 'projects.name as project', 'employees.employee_no', 'employees.first_name', 'employees.last_name',
                'employees.phone', 'departments.name as department', 'positions.title', 'attendance_details.status', 'users.name as who'])
            ->map(fn ($row) => ['name' => $this->name($row)] + (array) $row);

        return ['date' => $date, 'marks' => $marks];
    }

    /** A day that was already paid cannot be taken back. */
    private function keepPaidDays(int $companyId, string $date, array $employeeIds, $employees): void
    {
        $week = WorkWeek::start($date);
        foreach ($employeeIds as $id) {
            $paid = (float) CancelledPayments::leaveOut(DB::table('weekly_salary_payments'))->where('company_id', $companyId)->where('employee_id', $id)->where('week_start', $week->toDateString())->sum('amount');
            $earned = (float) DB::table('attendance_details')->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
                ->where('attendance.company_id', $companyId)->where('attendance_details.employee_id', $id)->where('attendance_details.status', 'present')
                ->whereBetween('attendance.attendance_date', [$week->toDateString(), $week->addDays(6)->toDateString()])
                ->sum('attendance_details.amount');
            abort_if($paid > round($earned, 2), 409, "{$this->name($employees[$id])} was already paid for this day, so it cannot be changed to absent.");
        }
    }

    private function sheet(int $companyId, object $project, string $date): array
    {
        $attendance = DB::table('attendance')->leftJoin('users', 'users.id', '=', 'attendance.recorded_by')
            ->where('project_id', $project->id)->where('attendance_date', $date)
            ->first(['attendance.id', 'attendance.updated_at', 'users.name as who']);
        $marks = DB::table('attendance_details')->where('attendance_id', $attendance?->id)->pluck('status', 'employee_id');
        $elsewhere = $this->presentElsewhere($companyId, $project->id, $date);

        $employees = DB::table('employees')
            ->leftJoin('departments', 'departments.id', '=', 'employees.department_id')
            ->leftJoin('positions', 'positions.id', '=', 'employees.position_id')
            ->where('employees.company_id', $companyId)
            ->where(fn ($query) => $query->where(fn ($active) => $active->where('employees.status', 'active')->whereNull('employees.deleted_at'))->orWhereIn('employees.id', $marks->keys()))
            ->orderBy('employees.first_name')->orderBy('employees.last_name')
            ->get(['employees.id', 'employees.employee_no', 'employees.first_name', 'employees.last_name', 'employees.phone', 'departments.name as department', 'positions.title'])
            ->map(fn ($row) => [
                'id' => $row->id,
                'employee_no' => $row->employee_no,
                'name' => $this->name($row),
                'phone' => $row->phone,
                'department' => $row->department,
                'title' => $row->title,
                'status' => $marks[$row->id] ?? null,
                'present_at' => $elsewhere[$row->id] ?? null,
            ]);

        return [
            'project' => ['id' => $project->id, 'name' => $project->name],
            'date' => $date,
            'taken' => $marks->isNotEmpty(),
            'who' => $attendance?->who,
            'updated_at' => $attendance?->updated_at,
            'employees' => $employees,
        ];
    }

    /** Employee id => name of the other project they are present at that day. */
    private function presentElsewhere(int $companyId, int $projectId, string $date)
    {
        return DB::table('attendance_details')
            ->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
            ->join('projects', 'projects.id', '=', 'attendance.project_id')
            ->where('attendance.company_id', $companyId)->where('attendance.attendance_date', $date)
            ->where('attendance.project_id', '!=', $projectId)->where('attendance_details.status', 'present')
            ->pluck('projects.name', 'attendance_details.employee_id');
    }

    private function name(object $employee): string
    {
        return trim("{$employee->first_name} {$employee->last_name}");
    }
}
