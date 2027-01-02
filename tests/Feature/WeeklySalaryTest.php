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

/** Site workers: their engineer takes attendance, the office sets the daily pay and pays the week out of the engineer's money. */
class WeeklySalaryTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';
    private const ALL = ['view attendance', 'view site workers', 'create site workers', 'edit site workers', 'view site reports', 'create site reports', 'view payroll periods', 'pay payroll', 'view projects'];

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

    public function test_the_office_sees_the_attendance_that_engineers_take_and_who_did_not_send_it(): void
    {
        [$bridge, $road] = [$this->project('Bridge'), $this->project('Road')];
        $engineer = $this->engineer('Cali', [$bridge, $road]);
        $ali = $this->worker($engineer, 'Ali', 10);
        $this->mark($bridge, $engineer, '2026-12-25', [$ali => 'late'])->assertUnprocessable();
        $this->mark($bridge, $engineer, '2026-12-25', [$ali => 'present'])->assertOk();
        $this->mark($road, $engineer, '2026-12-25', [$ali => 'present'])->assertUnprocessable();
        $this->getJson(self::API . 'attendance')->assertOk()->assertJsonCount(1, 'data.marks')->assertJsonPath('data.marks.0.project', 'Bridge')->assertJsonPath('data.marks.0.engineer', 'Cali')
            ->assertJsonPath('data.marks.0.department', 'Masonry')->assertJsonPath('data.marks.0.status', 'present')->assertJsonPath('data.missing', [['project' => 'Road', 'engineer' => 'Cali']])->assertDontSee('day_pay');
        $this->getJson(self::API . 'attendance?date=2026-12-24')->assertJsonCount(0, 'data.marks')->assertJsonCount(0, 'data.missing');
        $this->mark($bridge, $engineer, '2026-12-25', [$ali => 'absent'])->assertOk();
        $this->assertEquals([0, 1], [$this->row($ali)['total'], $this->row($ali)['absent']]);

        // The account of another engineer sees none of it, and never a salary.
        $account = $this->signIn(self::ALL);
        DB::table('engineers')->where('id', $this->engineer('Axmed', [$road]))->update(['user_id' => $account->id]);
        $this->getJson(self::API . 'attendance')->assertOk()->assertJsonCount(0, 'data.marks')->assertJsonCount(1, 'data.missing');
        $this->getJson(self::API . 'weekly-salaries')->assertForbidden();
        $this->getJson(self::API . "projects/{$bridge}/engineers/{$engineer}")->assertNotFound();
        $workers = $this->getJson(self::API . 'site-workers')->assertOk()->assertJsonPath('data.wages_visible', false)->assertJsonCount(0, 'data.workers');
        $this->assertCount(1, $workers->json('data.engineers'));
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 99])->assertNotFound();
        $this->signIn(['view employees']);
        foreach (['attendance', 'weekly-salaries', 'site-workers'] as $page) {
            $this->getJson(self::API . $page)->assertForbidden();
        }
    }

    public function test_an_engineer_registers_workers_and_the_office_sets_the_daily_pay(): void
    {
        $bridge = $this->project('Bridge');
        $engineer = $this->engineer('Cali', [$bridge]);
        $office = auth()->user();
        $account = $this->signIn(['create site reports', 'view site reports', 'view site workers', 'edit employees']);
        DB::table('engineers')->where('id', $engineer)->update(['user_id' => $account->id]);
        $this->postJson(self::API . 'site-workers', ['engineer_id' => $engineer])->assertUnprocessable()->assertJsonValidationErrors(['name', 'phone', 'work_category_id']);
        $details = ['engineer_id' => $engineer, 'phone' => '0615 1', 'work_category_id' => $this->department()];
        // A daily pay sent by the engineer is left out.
        $ali = $this->postJson(self::API . 'site-workers', $details + ['name' => 'Ali', 'day_pay' => 500])->assertCreated()->assertJsonMissingPath('data.day_pay')->assertJsonPath('data.department', 'Masonry')->json('data.id');
        $this->assertNull(DB::table('engineer_workers')->value('day_pay'));
        $this->postJson(self::API . 'site-workers', ['phone' => '06151', 'name' => 'Again'] + $details)->assertStatus(422);

        Sanctum::actingAs($office);
        foreach (['23', '24', '25'] as $day) {
            $this->mark($bridge, $engineer, "2026-12-{$day}", [$ali => 'present'])->assertOk();
        }
        $this->assertSame(3, $this->row($ali)['without_pay']);
        // The first daily pay is for the days already worked too. A later one counts from the chosen day.
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 10])->assertOk();
        $this->assertEquals([30, 0], [$this->row($ali)['total'], $this->row($ali)['without_pay']]);
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 12])->assertOk();
        $this->assertEquals(32, $this->row($ali)['total']);
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 15, 'pay_from' => '2026-12-24'])->assertOk();
        $this->assertEquals(40, $this->row($ali)['total']);
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 9, 'pay_from' => '2026-12-26'])->assertUnprocessable();
        $this->patchJson(self::API . "site-workers/{$ali}", ['day_pay' => 0])->assertUnprocessable();

        // A worker with days is made inactive, not deleted.
        $why = ['reason' => 'Entered by mistake on this engineer'];
        $this->signIn([...self::ALL, 'delete site workers']);
        $this->deleteJson(self::API . "site-workers/{$ali}", $why)->assertConflict();
        $this->deleteJson(self::API . 'site-workers/' . $this->worker($engineer, 'Nur', 10), $why)->assertNoContent();
        $this->getJson(self::API . 'site-workers')->assertJsonCount(1, 'data.workers')->assertJsonPath('data.workers.0.days_worked', 3)->assertJsonPath('data.workers.0.balance', 40);
        $this->assertEquals(40, $this->row($ali, '2026-12-26')['earlier_balance']);
    }

    public function test_salaries_are_paid_out_of_the_engineers_money_and_never_counted_twice(): void
    {
        $bridge = $this->project('Bridge');
        $engineer = $this->engineer('Cali', [$bridge]);
        [$ali, $omar] = [$this->worker($engineer, 'Ali', 10), $this->worker($engineer, 'Omar', 20)];
        foreach (['19', '20', '21'] as $day) {
            $this->mark($bridge, $engineer, "2026-12-{$day}", [$ali => 'present', $omar => 'present'])->assertOk();
        }
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'EVC Plus', 'method_type' => 'mobile']);
        $pay = fn (array $lines, array $extra = []) => $this->postJson(self::API . 'weekly-salaries/payments', $extra + [
            'week_start' => '2026-12-19', 'payment_date' => '2026-12-25', 'payment_method_id' => $method,
            'workers' => array_map(fn ($id, $amount) => ['worker_id' => $id, 'project_id' => $bridge, 'amount' => $amount], array_keys($lines), $lines),
        ]);
        $spent = fn () => \App\Support\MoneyReport::rows($this->company->id)->where('kind', '!=', 'revenue')->sum('amount');

        // Without work of the engineer there is no money to pay from.
        $pay([$ali => 10])->assertConflict();
        $lines = [$this->work($bridge, $engineer, 50), $this->work($bridge, $engineer, 100)];
        $this->assertEquals(150, $spent());
        $pay([$ali => 30.01])->assertConflict();
        $pay([$ali => 10], ['week_start' => '2026-12-20'])->assertUnprocessable();
        $pay([$ali => 10])->assertCreated()->assertJsonPath('data.0.payment_no', 'PAY-0001');
        $pay([$ali => 20, $omar => 60])->assertCreated()->assertJsonPath('data.0.amount', '80.00');
        $this->assertEquals([0, 0], [$this->row($ali)['balance'], $this->row($omar)['balance']]);
        $pay([$ali => 1])->assertConflict();

        // 90 of the 150 is paid: the first line in full, the rest from the second. The project still costs 150.
        $this->assertSame(['paid', 'partially_paid'], DB::table('project_items')->whereIn('id', $lines)->orderBy('id')->pluck('payment_status')->all());
        $this->assertEquals(150, $spent());
        $this->assertEquals(90, DB::table('payments')->sum('amount'));
        $about = $this->getJson(self::API . "projects/{$bridge}/engineers/{$engineer}")->assertOk()->json('data');
        $this->assertEquals(['work' => 150, 'paid' => 90, 'left' => 60, 'paid_to_workers' => 90, 'owed_to_workers' => 0], $about['totals']);
        $this->assertEquals([['Ali', 3, 30, 30], ['Omar', 3, 60, 60]], array_map(fn ($row) => [$row['name'], $row['present'], $row['earned'], $row['paid']], $about['workers']));
        $this->assertSame([2, 2, 3], [count($about['work']), count($about['payments']), count($about['days'])]);

        // A paid day stays. What workers are owed is kept for them when the engineer is paid.
        $this->travelTo('2026-12-21 09:00:00');
        $this->postJson(self::API . 'site-reports', $this->report($bridge, $engineer, [$ali => 'absent']))->assertConflict();
        $report = DB::table('site_reports')->where('report_date', '2026-12-21')->value('id');
        $why = ['reason' => 'Paid to the wrong people today'];
        $this->signIn([...self::ALL, 'delete site reports', 'manage cancelled payments', 'pay construction expenses', 'view transactions', 'view projects']);
        $this->deleteJson(self::API . "site-reports/{$report}", $why)->assertConflict();
        $this->assertDatabaseHas('site_reports', ['id' => $report]);
        $this->travelTo('2026-12-25 09:00:00');
        $this->mark($bridge, $engineer, '2026-12-25', [$omar => 'present'])->assertOk();
        $engineerPay = fn (float $amount) => $this->postJson(self::API . "project-items/{$lines[1]}/payments", ['payment_date' => '2026-12-25', 'payment_method_id' => $method, 'amount' => $amount]);
        $engineerPay(41)->assertConflict();
        $engineerPay(40)->assertCreated();
        $pay([$omar => 20])->assertCreated();
        $this->assertSame('paid', DB::table('project_items')->where('id', $lines[1])->value('payment_status'));

        $list = $this->getJson(self::API . 'transactions?type=worker')->assertOk()->assertJsonPath('total', 3)->json('data');
        $this->assertContains('Ali, Omar — Bridge', array_column($list, 'details'));
        $this->getJson(self::API . 'transactions?type=engineer')->assertJsonPath('total', 1);

        // Cancelling the 80 gives the money back to the engineer's account and the days back to the workers.
        $this->deleteJson(self::API . 'payments/' . DB::table('payments')->where('payment_no', 'PAY-0002')->value('id'), $why)->assertOk();
        $this->assertEquals([20, 60], [$this->row($ali)['balance'], $this->row($omar)['balance']]);
        $this->assertEquals([80, 80], array_values(array_intersect_key($this->getJson(self::API . "projects/{$bridge}/engineers/{$engineer}")->json('data.totals'), ['left' => 1, 'owed_to_workers' => 1])));
        $this->assertEquals(150, $spent());

        $this->signIn(['view payroll periods']);
        $pay([$ali => 1])->assertForbidden();
    }

    public function test_transactions_list_all_money_in_and_out(): void
    {
        $this->signIn(['view transactions', 'create revenues', 'view construction expenses', 'pay construction expenses', ...self::ALL]);
        $project = $this->project('Bridge');
        $waafi = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'Waafi', 'method_type' => 'mobile']);
        $cash = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-2', 'name' => 'Office cash', 'method_type' => 'cash']);
        $this->getJson(self::API . 'payment-method-options')->assertOk()->assertJsonPath('data.*.name', ['Office cash', 'Waafi']);

        $this->postJson(self::API . 'revenues', ['project_id' => $project, 'amount' => 500, 'currency_code' => 'USD', 'revenue_date' => '2026-12-24', 'payment_method_id' => $waafi])->assertCreated();
        $this->postJson(self::API . 'revenues', ['project_id' => $project, 'amount' => 90, 'currency_code' => 'USD', 'revenue_date' => '2026-11-30', 'payment_method_id' => $cash])->assertCreated();
        $category = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'EC-1', 'name' => 'Fuel']);
        $expense = DB::table('construction_expenses')->insertGetId(['company_id' => $this->company->id, 'project_id' => $project, 'expense_category_id' => $category, 'expense_no' => 'EXP-1', 'description' => 'Diesel', 'amount' => 1000, 'currency_code' => 'SOS', 'expense_date' => '2026-12-20', 'status' => 'unpaid']);
        $this->postJson(self::API . "construction-expenses/{$expense}/payments", ['payment_date' => '2026-12-25', 'amount' => 1001, 'payment_method_id' => $cash])->assertUnprocessable();
        $this->postJson(self::API . "construction-expenses/{$expense}/payments", ['payment_date' => '2026-12-25', 'amount' => 400, 'payment_method_id' => $cash, 'reference' => 'R-77'])
            ->assertCreated()->assertJsonPath('data.currency_code', 'SOS');
        $this->getJson(self::API . 'construction-expenses')->assertOk()->assertJsonPath('data.0.balance', 600)->assertJsonPath('data.0.status', 'partially_paid');
        $engineer = $this->engineer('Cali', [$project]);
        $ali = $this->worker($engineer, 'Ali', 10);
        $this->work($project, $engineer, 100);
        $this->mark($project, $engineer, '2026-12-25', [$ali => 'present'])->assertOk();
        $this->postJson(self::API . 'weekly-salaries/payments', ['week_start' => '2026-12-19', 'payment_date' => '2026-12-25', 'payment_method_id' => $waafi, 'workers' => [['worker_id' => $ali, 'project_id' => $project, 'amount' => 10]]])->assertCreated();
        // Another company's money never shows.
        $other = Company::create(['name' => 'Other', 'code' => 'WEEK-2']);
        DB::table('payments')->insert(['company_id' => $other->id, 'payment_no' => 'X', 'payment_date' => '2026-12-25', 'amount' => 9, 'payment_method' => 'cash', 'status' => 'posted']);

        $list = self::API . 'transactions';
        $all = $this->getJson($list)->assertOk()->assertJsonPath('total', 4)->json();
        $this->assertEquals([['currency_code' => 'USD', 'in' => 590, 'out' => 10, 'net' => 580], ['currency_code' => 'SOS', 'in' => 0, 'out' => 400, 'net' => -400]], $all['totals']);
        $this->assertSame(['2026-12', '2026-11'], array_column($all['months'], 'month'));
        foreach (['direction=in' => 2, 'type=worker' => 1, 'type=expense' => 1, "payment_method_id={$waafi}" => 2, 'user_id=' . auth()->id() => 4, 'month=2026-11' => 1, 'date_from=2026-12-25' => 2, 'search=R-77' => 1, 'search=Ali' => 1, 'search=Diesel' => 1] as $filter => $count) {
            $this->getJson("{$list}?{$filter}")->assertOk()->assertJsonPath('total', $count);
        }
        $this->getJson("{$list}?type=worker")->assertJsonPath('data.0.details', 'Ali — Bridge')->assertJsonPath('data.0.payment_method', 'Waafi')->assertJsonPath('data.0.who', auth()->user()->name);
        $this->signIn(['view payroll periods']);
        $this->getJson($list)->assertForbidden();
        $this->getJson(self::API . 'payment-method-options')->assertForbidden();
    }

    public function test_search_finds_a_row_by_any_of_its_columns(): void
    {
        $this->signIn(['view employees', 'view departments', 'view construction expenses', 'view revenues', 'view users', 'view payroll periods', 'create departments', 'view payment methods', 'view transactions']);
        $this->postJson(self::API . 'departments', ['name' => 'Engineering'])->assertCreated();
        $title = DB::table('positions')->insertGetId(['company_id' => $this->company->id, 'title' => 'Surveyor']);
        DB::table('employees')->where('id', $this->employee('Ali', 'monthly', 125))->update(['position_id' => $title, 'phone' => '+252617', 'hire_date' => '2024-03-09']);
        DB::table('employees')->where('id', $this->employee('Omar'))->update(['status' => 'inactive']);
        $project = $this->project('Bridge');
        DB::table('projects')->where('id', $project)->update(['client_name' => 'Hodan Trading']);
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'Waafi', 'method_type' => 'mobile']);
        DB::table('revenues')->insert(['company_id' => $this->company->id, 'project_id' => $project, 'revenue_no' => 'REV-1', 'amount' => 2500, 'currency_code' => 'USD', 'revenue_date' => '2026-12-24', 'payment_method_id' => $method]);
        $category = DB::table('expense_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'EC-1', 'name' => 'Fuel']);
        DB::table('construction_expenses')->insert(['company_id' => $this->company->id, 'project_id' => $project, 'expense_category_id' => $category, 'expense_no' => 'EXP-1', 'description' => 'Diesel', 'amount' => 40, 'expense_date' => '2026-12-20', 'status' => 'partially_paid']);

        $searches = [
            'employees' => ['Ali', 'ali surveyor', '252617', '09 Mar 2024', '$125', 'active', 'E-Ali'],
            'departments' => ['engineering', auth()->user()->name],
            'revenues' => ['bridge', 'hodan', 'waafi', '2,500', 'REV-1 bridge', '24 Dec'],
            'construction-expenses' => ['bridge', 'fuel', 'partially paid', 'diesel', 'System'],
            'payment-methods' => ['mobile money'],
            'transactions' => ['waafi', 'receipt', 'bridge 2500'],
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

    /** A site report is only sent on the day itself, so this goes to that day and back. */
    private function mark(int $project, int $engineer, string $date, array $marks)
    {
        $now = now();
        $this->travelTo("{$date} 09:00:00");
        $response = $this->postJson(self::API . 'site-reports', $this->report($project, $engineer, $marks));
        $this->travelTo($now);

        return $response;
    }

    private function report(int $project, int $engineer, array $marks): array
    {
        return ['project_id' => $project, 'engineer_id' => $engineer, 'work_done' => 'Walls', 'workers' => array_map(fn ($id, $status) => compact('id', 'status'), array_keys($marks), $marks)];
    }

    private function row(int $worker, string $date = '2026-12-25'): array
    {
        return collect($this->getJson(self::API . "weekly-salaries?date={$date}")->assertOk()->json('data.workers'))->firstWhere('worker_id', $worker);
    }

    private function engineer(string $name, array $projects): int
    {
        $id = DB::table('engineers')->insertGetId(['company_id' => $this->company->id, 'name' => $name, 'phone' => "06-{$name}"]);
        foreach ($projects as $project) {
            DB::table('project_engineers')->insert(['project_id' => $project, 'engineer_id' => $id, 'sends_reports' => true]);
        }

        return $id;
    }

    private function department(): int
    {
        return DB::table('work_categories')->where('name', 'Masonry')->value('id') ?? DB::table('work_categories')->insertGetId(['company_id' => $this->company->id, 'code' => 'WC-1', 'name' => 'Masonry']);
    }

    private function worker(int $engineer, string $name, float $pay): int
    {
        return DB::table('engineer_workers')->insertGetId(['company_id' => $this->company->id, 'engineer_id' => $engineer, 'name' => $name, 'phone' => "07-{$name}", 'work_category_id' => $this->department(), 'day_pay' => $pay]);
    }

    /** Work of the engineer on a floor, worth this much. */
    private function work(int $project, int $engineer, float $total): int
    {
        $section = DB::table('project_sections')->where('project_id', $project)->value('id')
            ?? DB::table('project_sections')->insertGetId(['company_id' => $this->company->id, 'project_id' => $project, 'code' => 'finishing', 'name' => 'Finishing', 'budget_percent' => 50]);
        $item = fn (array $values) => DB::table('project_items')->insertGetId($values + ['project_section_id' => $section, 'name' => 'Plaster', 'type' => 'work']);

        return $item(['parent_id' => $item(['parent_id' => $item([])]), 'type' => 'labour', 'name' => 'Cali', 'engineer_id' => $engineer, 'planned_amount' => $total]);
    }

    private function project(string $name, ?int $company = null): int
    {
        return DB::table('projects')->insertGetId(['company_id' => $company ?? $this->company->id, 'reference' => "P-{$name}", 'name' => $name]);
    }

    private function employee(string $name, ?string $type = null, ?float $salary = null, ?int $company = null): int
    {
        return DB::table('employees')->insertGetId(['company_id' => $company ?? $this->company->id, 'employee_no' => "E-{$name}", 'first_name' => $name, 'last_name' => '', 'phone' => '61', 'hire_date' => '2026-01-01', 'salary_type' => $type, 'salary_amount' => $salary]);
    }

    private function signIn(array $permissions): User
    {
        foreach ($permissions as $permission) {
            Permission::findOrCreate($permission, 'web');
        }
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $this->company->id])->save();
        $user->givePermissionTo($permissions);
        Sanctum::actingAs($user);

        return $user;
    }
}
