<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use App\Support\ProjectFinance;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class ReportsTest extends TestCase
{
    use RefreshDatabase;

    private const MONEY = ['view reports', 'view revenues', 'view construction expenses', 'view payroll periods', 'view employees'];

    private Company $company;

    private int $project;

    private int $asha;

    protected function setUp(): void
    {
        parent::setUp();
        $this->company = Company::create(['name' => 'Report Co', 'code' => 'REP']);
        $this->project = $this->row('projects', ['reference' => 'PRJ-1', 'name' => 'Zope', 'currency_code' => 'USD', 'contract_amount' => 9000, 'status' => 'active']);
        $this->row('revenues', ['project_id' => $this->project, 'revenue_no' => 'R1', 'amount' => 5000, 'currency_code' => 'USD', 'revenue_date' => '2026-11-30 23:50:00']);
        $this->row('revenues', ['project_id' => $this->project, 'revenue_no' => 'R2', 'amount' => 1000, 'currency_code' => 'USD', 'revenue_date' => '2026-12-05 10:00:00']);
        $fuel = $this->row('expense_categories', ['name' => 'Fuel', 'code' => 'F']);
        foreach ([[230, 'unpaid', $this->project], [70, 'partially_paid', $this->project], [900, 'rejected', $this->project], [40, 'paid', null]] as $index => [$amount, $status, $project]) {
            $this->row('construction_expenses', ['project_id' => $project, 'expense_category_id' => $fuel, 'expense_no' => "E{$index}", 'description' => 'x', 'amount' => $amount, 'currency_code' => 'USD', 'expense_date' => '2026-12-05 09:00:00', 'status' => $status]);
        }
        $section = $this->row('project_sections', ['project_id' => $this->project, 'code' => 'structural', 'name' => 'Structural', 'budget_percent' => 100, 'sort_order' => 1]);
        $item = fn (array $values) => DB::table('project_items')->insertGetId($values + ['project_section_id' => $section, 'name' => 'x', 'created_at' => '2026-12-05 08:00:00', 'updated_at' => now()]);
        $part = $item(['code' => 'material', 'type' => 'material']);
        // 22:30 in UTC is already the next day in Mogadishu.
        $item(['type' => 'labour', 'planned_amount' => 200, 'created_at' => '2026-12-05 22:30:00']);
        $item(['type' => 'rental', 'planned_amount' => 50, 'start_date' => '2026-12-05']);
        $item(['type' => 'material', 'parent_id' => $part, 'invoice_no' => 'INV-1', 'planned_amount' => 100]);
        DB::table('project_material_invoices')->insert(['part_id' => $part, 'invoice_no' => 'INV-1', 'invoice_date' => '2026-12-05', 'discount' => 10, 'tax' => 5]);

        $this->asha = $this->row('employees', ['employee_no' => 'EMP1', 'first_name' => 'Asha', 'last_name' => 'Nur', 'hire_date' => '2026-01-01', 'status' => 'active']);
        // Saturday 5 December starts a week; Friday 4 December is the end of the one before.
        foreach (['2026-12-04' => 'present', '2026-12-05' => 'present', '2026-12-06' => 'present', '2026-12-07' => 'absent'] as $date => $status) {
            $day = $this->row('attendance', ['project_id' => $this->project, 'attendance_date' => $date]);
            DB::table('attendance_details')->insert(['attendance_id' => $day, 'employee_id' => $this->asha, 'status' => $status, 'amount' => $status === 'present' ? 20 : 0]);
        }
        foreach (['posted' => 15, 'cancelled' => 25] as $status => $amount) {
            $payment = $this->row('payments', ['payment_no' => "P-{$status}", 'payment_date' => '2026-12-08 10:00:00', 'amount' => $amount, 'payment_method' => 'cash', 'status' => $status]);
            $this->row('weekly_salary_payments', ['employee_id' => $this->asha, 'payment_id' => $payment, 'week_start' => '2026-12-05', 'amount' => $amount]);
        }
    }

    public function test_profit_and_loss_is_limited_to_one_day_or_a_range(): void
    {
        $this->signIn(self::MONEY);
        $all = $this->report('profit-loss')->assertOk()->json('data');
        $this->assertSame(['2026-11', '2026-12'], $all['periods']);
        $statement = $all['statements'][0];
        // 200 work + 95 invoice + 50 rental + 340 expenses + 60 wages
        $this->assertEquals([6000, 745, 5255], [$statement['income']['amount'], $statement['costs']['amount'], $statement['profit']['amount']]);
        $this->assertSame(['Revenue', "Engineers' work", 'Materials', 'Rentals', 'Fuel', 'Wages'], array_column($statement['lines'], 'label'));
        $this->assertEquals(['2026-11' => 5000, '2026-12' => 255], $statement['profit']['periods']);

        $day = $this->report('profit-loss', ['date_from' => '2026-12-05', 'date_to' => '2026-12-05'])->assertOk()->json('data.statements.0');
        $this->assertEquals([1000, 505], [$day['income']['amount'], $day['costs']['amount']]);
        $next = $this->report('profit-loss', ['date_from' => '2026-12-06', 'date_to' => '2026-12-31'])->assertOk()->json('data.statements.0');
        $this->assertEquals([0, 220], [$next['income']['amount'], $next['costs']['amount']]);
        $this->assertSame([], $this->report('profit-loss', ['date_from' => '2027-01-01'])->assertOk()->json('data.statements'));

        // The contract does not follow the dates: 9000 agreed, 6000 paid so far, and all costs (745) come off the full amount.
        foreach ([[], ['date_from' => '2027-01-01']] as $dates) {
            $this->assertEquals([['currency_code' => 'USD', 'contract_amount' => 9000, 'received_amount' => 6000, 'left_amount' => 3000, 'result_amount' => 8255]], $this->report('profit-loss', $dates)->json('data.contracts'));
        }
        // Another customer paying too much does not lower what is left.
        $second = $this->row('projects', ['reference' => 'PRJ-2', 'name' => 'Paid', 'currency_code' => 'USD', 'contract_amount' => 100, 'status' => 'active']);
        $extra = $this->row('revenues', ['project_id' => $second, 'revenue_no' => 'R3', 'amount' => 150, 'currency_code' => 'USD', 'revenue_date' => '2026-12-05 10:00:00']);
        $this->assertEquals([9100, 6150, 3000, 8405], array_slice(array_values($this->report('profit-loss')->json('data.contracts.0')), 1));
        $this->assertEquals([9000, 6000, 3000, 8295], array_slice(array_values($this->report('profit-loss', ['project_id' => $this->project])->json('data.contracts.0')), 1));
        $this->assertSame([], $this->report('profit-loss', ['project_id' => 'none'])->json('data.contracts'));
        DB::table('revenues')->delete($extra);
        DB::table('projects')->delete($second);

        // A record without a date of its own counts on the day it was entered.
        DB::table('project_items')->where('type', 'rental')->update(['start_date' => null]);
        $this->assertSame(['2026-11', '2026-12'], $this->report('profit-loss')->json('data.periods'));

        // One project, or only what belongs to none.
        $this->assertEquals(705, $this->report('profit-loss', ['project_id' => $this->project])->json('data.statements.0.costs.amount'));
        $this->assertEquals([0, 40], [$this->report('profit-loss', ['project_id' => 'none'])->json('data.statements.0.income.amount'), $this->report('profit-loss', ['project_id' => 'none'])->json('data.statements.0.costs.amount')]);
        $this->report('profit-loss', ['date_from' => '2026-12-06', 'date_to' => '2026-12-05'])->assertUnprocessable();
        $this->report('profit-loss', ['date_from' => 'soon'])->assertUnprocessable();
    }

    public function test_projects_report_matches_the_project_page(): void
    {
        $this->signIn(self::MONEY);
        $data = $this->report('projects')->assertOk()->json('data');
        $finance = ProjectFinance::of(DB::table('projects')->find($this->project));
        $line = $data['projects'][0];
        $this->assertEquals([$finance['received_amount'], $finance['spent_amount'], $finance['profit_amount']], [$line['received_amount'], $line['spent_amount'], $line['profit_amount']]);
        $this->assertEquals([200, 95, 50, 300, 60], [$line['workers'], $line['materials'], $line['rentals'], $line['expenses'], $line['salaries']]);
        $this->assertEquals(40, $data['company_costs'][0]['spent_amount']);
        $day = $this->report('projects', ['date_from' => '2026-12-05', 'date_to' => '2026-12-05'])->json('data.projects.0');
        $this->assertEquals([1000, 465, 535], [$day['received_amount'], $day['spent_amount'], $day['profit_amount']]);
        // What is left of the contract does not follow the dates.
        $this->assertEquals([3000, 705], [$day['to_receive_amount'], $day['spent_ever_amount']]);
    }

    public function test_customers_report_shows_payments_and_balance(): void
    {
        $customer = $this->row('customers', ['customer_code' => 'CUS1', 'name' => 'Hodan', 'status' => 'active']);
        DB::table('projects')->where('id', $this->project)->update(['customer_id' => $customer]);
        $second = $this->row('projects', ['reference' => 'PRJ-2', 'name' => 'Annex', 'customer_id' => $customer, 'currency_code' => 'USD', 'contract_amount' => 100, 'status' => 'active']);
        $this->row('revenues', ['project_id' => $second, 'revenue_no' => 'R3', 'amount' => 150, 'currency_code' => 'USD', 'revenue_date' => '2026-12-01 10:00:00']);
        $this->signIn(['view reports', 'view customers', 'view revenues']);
        $this->assertCount(1, $rows = $this->report('customers')->assertOk()->json('data.customers'));
        // Paying 50 too much for one project does not pay the other one.
        $this->assertEquals(['Hodan', ['Annex', 'Zope'], 9100, 6150, 3000, ['R2', 'R3', 'R1']], [$rows[0]['customer'], $rows[0]['projects'], $rows[0]['contract_amount'], $rows[0]['paid_amount'], $rows[0]['balance'], array_column($rows[0]['payments'], 'revenue_no')]);
        $day = $this->report('customers', ['date_from' => '2026-12-05', 'date_to' => '2026-12-05'])->json('data.customers.0');
        $this->assertEquals([1000, 3000, ['R2']], [$day['paid_amount'], $day['balance'], array_column($day['payments'], 'revenue_no')]);
    }

    public function test_employees_report_counts_days_and_money_in_the_dates(): void
    {
        $this->signIn(self::MONEY);
        $row = $this->report('employees')->assertOk()->json('data.employees.0');
        $this->assertEquals([3, 1, ['Zope'], 60, 15, 45], [$row['days_worked'], $row['days_absent'], $row['projects'], $row['earned'], $row['paid'], $row['owed_now']]);
        $row = $this->report('employees', ['date_from' => '2026-12-06', 'date_to' => '2026-12-07'])->json('data.employees.0');
        $this->assertEquals([1, 1, 20, 0, 45], [$row['days_worked'], $row['days_absent'], $row['earned'], $row['paid'], $row['owed_now']]);

        // Without salary access only the days are shown.
        $this->signIn(['view reports', 'view employees']);
        $this->assertNull($this->report('employees')->assertOk()->assertJsonPath('data.salaries_visible', false)->json('data.employees.0.earned'));
    }

    public function test_payroll_report_lists_whole_weeks_and_months(): void
    {
        $period = $this->row('payroll_periods', ['name' => 'December', 'start_date' => '2026-12-01', 'end_date' => '2026-12-31', 'status' => 'approved']);
        DB::table('payroll_records')->insert(['payroll_period_id' => $period, 'employee_id' => $this->asha, 'basic_amount' => 400, 'net_amount' => 400, 'status' => 'approved']);
        $this->signIn(self::MONEY);
        $figures = fn (array $dates = []) => array_map(fn ($row) => [$row['type'], $row['start_date'], $row['earned'], $row['paid'], $row['balance'], $row['status']], $this->report('payroll', $dates)->assertOk()->json('data.salaries'));
        $this->assertEquals([['weekly', '2026-12-05', 40, 15, 25, 'partially_paid'], ['monthly', '2026-12-01', 400, 0, 400, 'unpaid'], ['weekly', '2026-11-28', 20, 0, 20, 'unpaid']], $figures());
        $this->assertSame(['weekly', 'monthly'], array_column($figures(['date_from' => '2026-12-11', 'date_to' => '2026-12-11']), 0));
        $this->assertSame([], $figures(['date_from' => '2027-01-01']));
    }

    public function test_reports_need_their_permissions_and_stay_in_the_company(): void
    {
        $this->signIn(array_diff(self::MONEY, ['view reports']));
        foreach (['profit-loss', 'projects', 'customers', 'employees', 'payroll'] as $name) {
            $this->report($name)->assertForbidden();
        }
        $this->signIn(['view reports']);
        foreach (['profit-loss', 'projects', 'customers', 'employees', 'payroll'] as $name) {
            $this->report($name)->assertForbidden();
        }
        $this->signIn(self::MONEY, Company::create(['name' => 'Else', 'code' => 'ELSE']));
        $this->signIn([...self::MONEY, 'view customers'], Company::create(['name' => 'Third', 'code' => 'THIRD']));
        $this->assertSame([], $this->report('customers')->assertOk()->json('data.customers'));
        $this->assertSame([[], [], [], []], [$this->report('profit-loss')->json('data.statements'), $this->report('projects')->json('data.projects'), $this->report('employees')->json('data.employees'), $this->report('payroll')->json('data.salaries')]);
        $this->report('profit-loss', ['project_id' => $this->project])->assertNotFound();
    }

    private function report(string $name, array $query = [])
    {
        return $this->getJson("/api/v1/construction/reports/{$name}?" . http_build_query($query));
    }

    private function row(string $table, array $values): int
    {
        return DB::table($table)->insertGetId($values + ['company_id' => $this->company->id, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function signIn(array $permissions, ?Company $company = null): void
    {
        $user = User::factory()->create(['status' => 'active', 'company_id' => ($company ?? $this->company)->id]);
        foreach ($permissions as $name) {
            $user->givePermissionTo(Permission::findOrCreate($name, 'web'));
        }
        Sanctum::actingAs($user);
    }
}
