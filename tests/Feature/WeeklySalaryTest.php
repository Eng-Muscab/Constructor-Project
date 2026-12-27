<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

/** Attendance is present or absent only; every present day is charged and the week is paid from the balance. */
class WeeklySalaryTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';
    private const ALL = ['view attendance', 'create attendance', 'view payroll periods', 'pay payroll', 'view employees', 'edit employees'];

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        // A Friday, the last day of the week that began on Saturday 19 December.
        $this->travelTo('2026-12-25 09:00:00');
        $this->company = Company::create(['name' => 'Week Co', 'code' => 'WEEK']);
        $this->signIn(self::ALL);
    }

    public function test_attendance_is_present_or_absent_and_can_be_corrected(): void
    {
        [$bridge, $road] = [$this->project('Bridge'), $this->project('Road')];
        $ali = $this->employee('Ali', 'daily', 10);
        $this->mark($bridge, '2026-12-25', [$ali => 'late'])->assertUnprocessable();
        foreach (['2026-12-24', '2026-12-26'] as $notToday) {
            $this->postJson(self::API . 'attendance', ['project_id' => $bridge, 'date' => $notToday, 'employees' => [['employee_id' => $ali, 'status' => 'present']]])
                ->assertUnprocessable()->assertJsonValidationErrors(['date']);
        }
        $this->getJson(self::API . "attendance?project_id={$bridge}")->assertOk()->assertJsonPath('data.date', '2026-12-25')
            ->assertJsonPath('data.taken', false)->assertJsonPath('data.employees.0.status', null);

        $this->mark($bridge, '2026-12-25', [$ali => 'present'])->assertOk()->assertJsonPath('data.employees.0.status', 'present');
        $this->mark($road, '2026-12-25', [$ali => 'present'])->assertUnprocessable();
        $this->getJson(self::API . 'attendance?date=2026-12-25')->assertOk()->assertJsonCount(1, 'data.marks')->assertJsonPath('data.marks.0.project', 'Bridge')->assertJsonPath('data.marks.0.status', 'present');
        $this->getJson(self::API . 'attendance?date=2026-12-24')->assertJsonCount(0, 'data.marks');
        $this->getJson(self::API . "attendance?project_id={$road}")->assertJsonPath('data.employees.0.present_at', 'Bridge');
        $this->mark($bridge, '2026-12-25', [$ali => 'absent'])->assertOk()->assertJsonPath('data.employees.0.status', 'absent');
        $this->assertSame(0.0, $this->row($ali)['total'] + 0.0);
        $this->assertSame(1, DB::table('attendance_details')->count());

        $other = Company::create(['name' => 'Other', 'code' => 'WEEK-2']);
        $this->mark($bridge, '2026-12-25', [$this->employee('Theirs', 'daily', 5, $other->id) => 'present'])->assertUnprocessable();
        $this->mark($this->project('Theirs', $other->id), '2026-12-25', [$ali => 'present'])->assertNotFound();
        $this->signIn(['view attendance']);
        $this->mark($bridge, '2026-12-25', [$ali => 'present'])->assertForbidden();
        $this->getJson(self::API . 'weekly-salaries')->assertForbidden();
    }

    public function test_each_present_day_earns_its_share_of_the_salary(): void
    {
        $project = $this->project('Bridge');
        $people = [$this->employee('Daily', 'daily', 10), $this->employee('Weekly', 'weekly', 100), $this->employee('Monthly', 'monthly', 260), $none = $this->employee('None')];
        foreach (['19', '20', '21', '22', '23', '24'] as $day) {
            $this->mark($project, "2026-12-{$day}", array_fill_keys($people, 'present'))->assertOk();
        }
        $this->mark($project, '2026-12-25', array_fill_keys($people, 'absent'))->assertOk();

        $sheet = $this->getJson(self::API . 'weekly-salaries?date=2026-12-22')->assertOk()
            ->assertJsonPath('data.week_start', '2026-12-19')->assertJsonPath('data.week_end', '2026-12-25')->json('data.employees');
        $this->assertEquals([60, 100, 60, 0], array_map(fn ($id) => collect($sheet)->firstWhere('employee_id', $id)['total'], $people));
        $weekly = collect($sheet)->firstWhere('employee_id', $people[1]);
        $this->assertSame([6, 1, 'present', 'absent'], [$weekly['present'], $weekly['absent'], $weekly['days']['2026-12-19'], $weekly['days']['2026-12-25']]);

        // A first salary charges the days already worked; a raise leaves them alone.
        $this->assertSame(6, $this->row($none)['without_salary']);
        $this->patchJson(self::API . "employees/{$none}", ['salary_type' => 'daily', 'salary_amount' => 5])->assertOk();
        $this->assertEquals(30, $this->row($none)['total']);
        $this->patchJson(self::API . "employees/{$none}", ['salary_amount' => 50])->assertOk();
        $this->assertEquals(30, $this->row($none)['total']);
        $this->assertEquals(30, $this->row($none, '2026-12-26')['earlier_balance']);
        $this->patchJson(self::API . "employees/{$none}", ['salary_type' => 'hourly'])->assertUnprocessable();

        $this->signIn(['view employees']);
        $this->assertArrayNotHasKey('salary_amount', $this->getJson(self::API . 'employees')->assertOk()->json('data.0'));
    }

    public function test_the_week_is_paid_from_the_balance(): void
    {
        $project = $this->project('Bridge');
        $ali = $this->employee('Ali', 'daily', 10);
        $omar = $this->employee('Omar', 'daily', 20);
        foreach (['19', '20', '21'] as $day) {
            $this->mark($project, "2026-12-{$day}", [$ali => 'present', $omar => 'present'])->assertOk();
        }
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'EVC Plus', 'method_type' => 'mobile']);
        $pay = fn (array $lines, array $extra = []) => $this->postJson(self::API . 'weekly-salaries/payments', $extra + [
            'week_start' => '2026-12-19', 'payment_date' => '2026-12-25', 'payment_method_id' => $method,
            'employees' => array_map(fn ($id, $amount) => ['employee_id' => $id, 'amount' => $amount], array_keys($lines), $lines),
        ]);

        $pay([$ali => 30.01])->assertConflict();
        $pay([$ali => 10], ['week_start' => '2026-12-20'])->assertUnprocessable();
        $pay([$ali => 10])->assertCreated()->assertJsonPath('data.payment_no', 'PAY-0001');
        $this->assertEquals([30, 10, 20], array_values(array_intersect_key($this->row($ali), ['total' => 1, 'paid' => 1, 'balance' => 1])));
        $pay([$ali => 20, $omar => 60])->assertCreated()->assertJsonPath('data.amount', '80.00');
        $this->assertEquals(0, $this->row($ali)['balance']);
        $pay([$ali => 1])->assertConflict();
        $this->assertSame(3, DB::table('payment_allocations')->where('target_type', 'weekly_salary')->count());

        // A paid day stays; another day can still be added.
        $this->mark($project, '2026-12-21', [$ali => 'absent'])->assertConflict();
        $this->assertSame('present', $this->row($ali)['days']['2026-12-21']);
        $this->mark($project, '2026-12-22', [$ali => 'present'])->assertOk();
        $this->assertEquals(10, $this->row($ali)['balance']);
        $this->mark($project, '2026-12-22', [$ali => 'absent'])->assertOk();

        $this->getJson(self::API . "employees/{$ali}/details")->assertOk()->assertJsonCount(2, 'data.payments')
            ->assertJsonPath('data.payments.0.payment_method', 'EVC Plus')->assertJsonCount(4, 'data.attendance');
        // Cancelling the 80 paid to both leaves only the first 10, and the days can be changed again.
        $payment = self::API . 'payments/' . DB::table('payments')->where('payment_no', 'PAY-0002')->value('id');
        $why = ['reason' => 'Paid to the wrong people today'];
        $this->deleteJson($payment, $why)->assertForbidden();
        $this->signIn([...self::ALL, 'manage cancelled payments']);
        $this->deleteJson($payment, $why)->assertOk();
        $this->assertEquals([20, 60], [$this->row($ali)['balance'], $this->row($omar)['balance']]);
        $this->getJson(self::API . "employees/{$ali}/details")->assertJsonCount(1, 'data.payments');
        $this->mark($project, '2026-12-21', [$ali => 'absent'])->assertOk();

        $this->signIn(['view payroll periods']);
        $pay([$ali => 1])->assertForbidden();
    }

    public function test_transactions_list_all_money_in_and_out(): void
    {
        $this->signIn(['view transactions', 'create revenues', 'view construction expenses', 'pay construction expenses', 'pay payroll', 'view payroll periods', 'create attendance', 'view attendance']);
        $project = $this->project('Bridge');
        $waafi = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'Waafi', 'method_type' => 'mobile']);
        $cash = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-2', 'name' => 'Office cash', 'method_type' => 'cash']);
        $this->getJson(self::API . 'payment-method-options')->assertOk()->assertJsonPath('data.*.name', ['Office cash', 'Waafi']);

        $this->postJson(self::API . 'revenues', ['project_id' => $project, 'amount' => 500, 'currency_code' => 'USD', 'revenue_date' => '2026-12-24', 'payment_method_id' => $waafi])->assertCreated();
        $this->postJson(self::API . 'revenues', ['project_id' => $project, 'amount' => 90, 'currency_code' => 'USD', 'revenue_date' => '2026-11-30', 'payment_method_id' => $cash])->assertCreated();
        $category = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'EC-1', 'name' => 'Fuel']);
        $expense = DB::table('construction_expenses')->insertGetId(['company_id' => $this->company->id, 'project_id' => $project, 'expense_category_id' => $category, 'expense_no' => 'EXP-1', 'description' => 'Diesel', 'amount' => 1000, 'currency_code' => 'SOS', 'expense_date' => '2026-12-20', 'status' => 'approved']);
        $this->postJson(self::API . "construction-expenses/{$expense}/payments", ['payment_date' => '2026-12-25', 'amount' => 1001, 'payment_method_id' => $cash])->assertUnprocessable();
        $this->postJson(self::API . "construction-expenses/{$expense}/payments", ['payment_date' => '2026-12-25', 'amount' => 400, 'payment_method_id' => $cash, 'reference' => 'R-77'])
            ->assertCreated()->assertJsonPath('data.currency_code', 'SOS');
        $this->getJson(self::API . 'construction-expenses')->assertOk()->assertJsonPath('data.0.balance', 600)->assertJsonPath('data.0.status', 'partially_paid');
        $ali = $this->employee('Ali', 'daily', 10);
        $this->mark($project, '2026-12-25', [$ali => 'present'])->assertOk();
        $this->postJson(self::API . 'weekly-salaries/payments', ['week_start' => '2026-12-19', 'payment_date' => '2026-12-25', 'payment_method_id' => $waafi, 'employees' => [['employee_id' => $ali, 'amount' => 10]]])->assertCreated();
        // Another company's money never shows.
        $other = Company::create(['name' => 'Other', 'code' => 'WEEK-2']);
        DB::table('payments')->insert(['company_id' => $other->id, 'payment_no' => 'X', 'payment_date' => '2026-12-25', 'amount' => 9, 'payment_method' => 'cash', 'status' => 'posted']);

        $list = self::API . 'transactions';
        $all = $this->getJson($list)->assertOk()->assertJsonPath('total', 4)->json();
        $this->assertEquals([['currency_code' => 'USD', 'in' => 590, 'out' => 10, 'net' => 580], ['currency_code' => 'SOS', 'in' => 0, 'out' => 400, 'net' => -400]], $all['totals']);
        $this->assertSame(['2026-12', '2026-11'], array_column($all['months'], 'month'));
        foreach (['direction=in' => 2, 'type=salary' => 1, 'type=expense' => 1, "payment_method_id={$waafi}" => 2, 'user_id=' . auth()->id() => 4, 'month=2026-11' => 1, 'date_from=2026-12-25' => 2, 'search=R-77' => 1, 'search=Ali' => 1, 'search=Diesel' => 1] as $filter => $count) {
            $this->getJson("{$list}?{$filter}")->assertOk()->assertJsonPath('total', $count);
        }
        $this->getJson("{$list}?type=salary")->assertJsonPath('data.0.details', 'Ali')->assertJsonPath('data.0.payment_method', 'Waafi')->assertJsonPath('data.0.who', auth()->user()->name);
        $this->signIn(['view payroll periods']);
        $this->getJson($list)->assertForbidden();
        $this->getJson(self::API . 'payment-method-options')->assertForbidden();
    }

    public function test_search_finds_a_row_by_any_of_its_columns(): void
    {
        $this->signIn(['view employees', 'view departments', 'view construction expenses', 'view revenues', 'view users', 'view payroll periods', 'create departments', 'view payment methods', 'view transactions']);
        $department = $this->postJson(self::API . 'departments', ['name' => 'Engineering'])->assertCreated()->json('data.id');
        $title = DB::table('positions')->insertGetId(['company_id' => $this->company->id, 'title' => 'Surveyor']);
        DB::table('employees')->where('id', $this->employee('Ali', 'weekly', 125))->update(['department_id' => $department, 'position_id' => $title, 'phone' => '+252617', 'hire_date' => '2024-03-09']);
        DB::table('employees')->where('id', $this->employee('Omar'))->update(['status' => 'inactive']);
        $project = $this->project('Bridge');
        DB::table('projects')->where('id', $project)->update(['client_name' => 'Hodan Trading']);
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'Waafi', 'method_type' => 'mobile']);
        DB::table('revenues')->insert(['company_id' => $this->company->id, 'project_id' => $project, 'revenue_no' => 'REV-1', 'amount' => 2500, 'currency_code' => 'USD', 'revenue_date' => '2026-12-24', 'payment_method_id' => $method]);
        $category = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'EC-1', 'name' => 'Fuel']);
        DB::table('construction_expenses')->insert(['company_id' => $this->company->id, 'project_id' => $project, 'expense_category_id' => $category, 'expense_no' => 'EXP-1', 'description' => 'Diesel', 'amount' => 40, 'expense_date' => '2026-12-20', 'status' => 'partially_paid']);

        $searches = [
            'employees' => ['Ali', 'ali engineering', 'surveyor', '252617', '09 Mar 2024', 'weekly', '$125', 'active', 'E-Ali'],
            'departments' => ['engineering', 'ali', auth()->user()->name],
            'revenues' => ['bridge', 'hodan', 'waafi', '2,500', 'REV-1 bridge', '24 Dec'],
            'construction-expenses' => ['bridge', 'fuel', 'partially paid', 'diesel', 'System'],
            'payment-methods' => ['mobile money'],
            'transactions' => ['waafi', 'revenue', 'bridge 2500'],
        ];
        foreach ($searches as $list => $words) {
            foreach ($words as $word) {
                $this->getJson(self::API . $list . '?' . http_build_query(['search' => $word]))->assertOk()->assertJsonPath('total', 1, "{$list}: {$word}");
            }
            $this->getJson(self::API . "{$list}?search=100%25nothing")->assertOk()->assertJsonPath('total', 0);
        }
        auth()->user()->forceFill(['phone' => '0619998'])->save();
        $this->getJson('/api/v1/users?search=0619998')->assertOk()->assertJsonPath('total', 1);

        $this->signIn(['view employees']);
        $this->getJson(self::API . 'employees?search=125')->assertOk()->assertJsonPath('total', 0);
    }

    public function test_the_overview_loads_every_list_in_one_request_and_respects_permissions(): void
    {
        $this->signIn(['view projects', 'view employees', 'view equipment']);
        $project = $this->project('Bridge');
        $this->employee('Ali', 'weekly', 125);
        DB::table('equipment')->insert(['company_id' => $this->company->id, 'asset_no' => 'E-1', 'name' => 'Crane']);

        $data = $this->getJson(self::API . 'overview?resources=projects,employees,equipment,revenues,unknown')->assertOk()->json('data');

        $this->assertSame($project, $data['projects']['rows'][0]['id']);
        $this->assertSame(1, $data['employees']['total']);
        $this->assertArrayNotHasKey('salary_amount', $data['employees']['rows'][0]);
        $this->assertSame(['rows' => [], 'total' => 1], $data['equipment']);
        $this->assertCount(3, $data);
        $this->assertArrayNotHasKey('revenues', $data);
    }

    /** Attendance is only taken on the day itself, so this goes to that day and back. */
    private function mark(int $project, string $date, array $marks)
    {
        $now = now();
        $this->travelTo("{$date} 09:00:00");
        $response = $this->postJson(self::API . 'attendance', ['project_id' => $project, 'date' => $date,
            'employees' => array_map(fn ($id, $status) => ['employee_id' => $id, 'status' => $status], array_keys($marks), $marks)]);
        $this->travelTo($now);

        return $response;
    }

    private function row(int $employee, string $date = '2026-12-25'): array
    {
        return collect($this->getJson(self::API . "weekly-salaries?date={$date}")->assertOk()->json('data.employees'))->firstWhere('employee_id', $employee);
    }

    private function project(string $name, ?int $company = null): int
    {
        return DB::table('projects')->insertGetId(['company_id' => $company ?? $this->company->id, 'reference' => "P-{$name}", 'name' => $name]);
    }

    private function employee(string $name, ?string $type = null, ?float $salary = null, ?int $company = null): int
    {
        return DB::table('employees')->insertGetId(['company_id' => $company ?? $this->company->id, 'employee_no' => "E-{$name}", 'first_name' => $name, 'last_name' => '', 'phone' => '61', 'hire_date' => '2026-01-01', 'salary_type' => $type, 'salary_amount' => $salary]);
    }

    private function signIn(array $permissions): void
    {
        foreach ($permissions as $permission) {
            Permission::findOrCreate($permission, 'web');
        }
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $this->company->id])->save();
        $user->givePermissionTo($permissions);
        Sanctum::actingAs($user);
    }
}
