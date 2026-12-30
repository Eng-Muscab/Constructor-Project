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
        $floor = $item(['type' => 'work', 'floor_no' => 1, 'parent_id' => $item(['code' => 'faryamo', 'type' => 'work', 'has_floors' => true])]);
        $rentals = $item(['code' => 'rental', 'type' => 'rental']);
        // 22:30 in UTC is already the next day in Mogadishu.
        $item(['type' => 'labour', 'parent_id' => $floor, 'planned_amount' => 200, 'created_at' => '2026-12-05 22:30:00']);
        $item(['type' => 'rental', 'parent_id' => $rentals, 'planned_amount' => 50, 'start_date' => '2026-12-05']);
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
        $this->assertSame(['Receipts', "Engineers' work", 'Materials', 'Rentals', 'Fuel', 'Wages'], array_column($statement['lines'], 'label'));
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

    public function test_a_registered_project_charges_its_customer(): void
    {
        $customer = $this->row('customers', ['customer_code' => 'CUS1', 'name' => 'Hodan', 'status' => 'active']);
        $other = $this->row('customers', ['customer_code' => 'CUS2', 'name' => 'Ali', 'status' => 'active']);
        $this->signIn(['view reports', 'view customers', 'view revenues', 'view projects', 'create projects', 'edit projects', 'delete projects']);
        $account = fn (int $id, array $dates = []) => $this->report('statements/customers', ['id' => $id] + $dates)->assertOk()->json('data.accounts.0');
        $this->assertEquals([0, 0, []], [$account($customer)['charged_amount'], $account($customer)['balance'], $account($customer)['lines']]);

        $id = $this->postJson('/api/v1/construction/projects', ['name' => 'Villa', 'building_type' => 'Sar', 'floors' => 1, 'customer_id' => $customer, 'contract_amount' => 5000, 'currency_code' => 'USD'])->assertCreated()->json('data.id');
        $this->assertEquals([5000, 0, 5000, [['name' => 'Villa', 'amount' => 5000]]], [$account($customer)['charged_amount'], $account($customer)['paid_amount'], $account($customer)['balance'], $account($customer)['charges']]);
        $this->assertSame('Contract', $account($customer)['lines'][0]['details']);
        // Nobody is chosen for you.
        $this->report('statements/customers')->assertOk()->assertJsonPath('data.selected', null)->assertJsonPath('data.accounts', [])->assertJsonCount(2, 'data.choices');

        // More money on the contract is one more charge; the first one stays as it was.
        DB::table('projects')->where('id', $id)->update(['contract_amount' => 7000, 'created_at' => '2026-12-01 08:00:00']);
        $this->row('project_contract_additions', ['project_id' => $id, 'floors_added' => 1, 'amount' => 2000, 'addition_date' => '2026-12-10 09:00:00']);
        $receipt = $this->row('revenues', ['project_id' => $id, 'revenue_no' => 'R8', 'amount' => 1500, 'currency_code' => 'USD', 'revenue_date' => '2026-12-05 10:00:00']);
        $this->assertEquals([[5000, 0, 5000], [0, 1500, 3500], [2000, 0, 5500]], array_map(fn ($line) => [$line['charge'], $line['paid'], $line['balance']], $account($customer)['lines']));
        $late = $account($customer, ['date_from' => '2026-12-06', 'date_to' => '2026-12-31']);
        $this->assertEquals([3500, 2000, 0, 5500], [$late['opening'], $late['charged_amount'], $late['paid_amount'], $late['balance']]);
        $this->assertEquals([0, 5000, 1500, 3500], array_values(array_intersect_key($account($customer, ['date_to' => '2026-12-06']), array_flip(['opening', 'charged_amount', 'paid_amount', 'balance']))));
        // Paid before it was typed in: charged on the day of the first payment.
        DB::table('revenues')->where('id', $receipt)->update(['revenue_date' => '2026-11-20 10:00:00']);
        $this->assertSame(['Contract', '2026-11-20 10:00:00'], [$account($customer)['lines'][0]['details'], $account($customer)['lines'][0]['date']]);

        // The charge follows the project to another customer, and goes when the project is deleted.
        DB::table('projects')->where('id', $id)->update(['customer_id' => $other]);
        $this->assertEquals([0, 7000], [$account($customer)['charged_amount'], $account($other)['charged_amount']]);
        DB::table('projects')->where('id', $id)->update(['deleted_at' => now()]);
        $this->assertEquals(0, $account($other)['balance']);

        $this->signIn(['view reports', 'view customers', 'view revenues'], Company::create(['name' => 'Else', 'code' => 'ELSE']));
        $this->report('statements/customers', ['id' => $customer])->assertNotFound();
        $this->report('statements/customers')->assertOk()->assertJsonPath('data.selected', null);
        $this->signIn(['view reports', 'view customers']);
        $this->report('statements/customers')->assertForbidden();
    }

    public function test_employee_statement_shows_earned_paid_and_balance(): void
    {
        $period = $this->row('payroll_periods', ['name' => 'December', 'start_date' => '2026-12-01', 'end_date' => '2026-12-31', 'status' => 'approved']);
        DB::table('payroll_records')->insert(['payroll_period_id' => $period, 'employee_id' => $this->asha, 'basic_amount' => 400, 'net_amount' => 400, 'status' => 'approved']);
        $this->signIn(self::MONEY);
        $account = fn (array $dates = []) => $this->report('statements/employees', ['id' => $this->asha] + $dates)->assertOk()->json('data.accounts.0');
        // The cancelled payment of 25 is left out.
        $this->assertEquals([[20, 0, 20], [40, 0, 60], [0, 15, 45], [400, 0, 445]], array_map(fn ($line) => [$line['charge'], $line['paid'], $line['balance']], $account()['lines']));
        $this->assertEquals([['name' => 'Days worked', 'amount' => 60], ['name' => 'Monthly salary', 'amount' => 400]], $account()['charges']);
        // One day of a week that started before the dates.
        $part = $account(['date_from' => '2026-12-06', 'date_to' => '2026-12-07']);
        $this->assertEquals([40, 20, 0, 60], [$part['opening'], $part['charged_amount'], $part['paid_amount'], $part['balance']]);
        // Charged at 10:42:30 and paid at 10:42 of the same day: the charge is still first.
        $record = DB::table('payroll_records')->where('employee_id', $this->asha)->value('id');
        DB::table('payroll_records')->where('id', $record)->update(['charged_at' => '2026-12-20 10:42:30']);
        $payment = $this->row('payments', ['payment_no' => 'P9', 'payment_date' => '2026-12-20 10:42:00', 'amount' => 100, 'payment_method' => 'cash', 'status' => 'posted']);
        DB::table('payroll_payments')->insert(['payroll_record_id' => $record, 'payment_id' => $payment, 'amount' => 100, 'paid_at' => '2026-12-20 10:42:00']);
        $this->assertEquals([[400, 0, 445], [0, 100, 345]], array_map(fn ($line) => [$line['charge'], $line['paid'], $line['balance']], array_slice($account()['lines'], -2)));
        $this->signIn(['view reports', 'view employees']);
        $this->report('statements/employees')->assertForbidden();
    }

    public function test_expense_statement_has_only_the_expenses_of_the_company_itself(): void
    {
        $rent = $this->row('expense_categories', ['name' => 'Office rent', 'code' => 'R']);
        $this->row('construction_expenses', ['expense_category_id' => $rent, 'expense_no' => 'E9', 'description' => 'December', 'paid_to' => 'Owner', 'amount' => 300, 'currency_code' => 'USD', 'expense_date' => '2026-12-20 09:00:00', 'status' => 'paid']);
        $part = $this->row('construction_expenses', ['expense_category_id' => $rent, 'expense_no' => 'E10', 'description' => 'January', 'paid_to' => 'Owner', 'amount' => 200, 'currency_code' => 'USD', 'expense_date' => '2026-12-21 09:00:00', 'status' => 'partially_paid']);
        $this->row('expense_categories', ['name' => 'Water', 'code' => 'W']);
        $pay = function (string $no, float $amount, string $status = 'posted') {
            return $this->row('payments', ['payment_no' => $no, 'payment_date' => '2026-12-22 09:00:00', 'amount' => $amount, 'currency_code' => 'USD', 'payment_method' => 'cash', 'status' => $status]);
        };
        foreach ([[$pay('P1', 80), 80], [$pay('P2', 50, 'cancelled'), 50]] as [$payment, $amount]) {
            DB::table('payment_allocations')->insert(['payment_id' => $payment, 'target_type' => 'construction_expense', 'target_id' => $part, 'amount' => $amount]);
        }
        $period = $this->row('payroll_periods', ['name' => 'December', 'start_date' => '2026-12-01', 'end_date' => '2026-12-31', 'status' => 'approved']);
        DB::table('payroll_records')->insert([
            ['payroll_period_id' => $period, 'employee_id' => $this->asha, 'project_id' => null, 'basic_amount' => 400, 'net_amount' => 400, 'status' => 'approved'],
            ['payroll_period_id' => $period, 'employee_id' => $this->row('employees', ['employee_no' => 'EMP2', 'first_name' => 'Cali', 'last_name' => 'Nur', 'hire_date' => '2026-01-01', 'status' => 'active']), 'project_id' => $this->project, 'basic_amount' => 90, 'net_amount' => 90, 'status' => 'approved'],
        ]);
        $record = DB::table('payroll_records')->where('employee_id', $this->asha)->value('id');
        foreach ([[$pay('P3', 150), 150], [$pay('P4', 60, 'cancelled'), 60]] as [$payment, $amount]) {
            DB::table('payroll_payments')->insert(['payroll_record_id' => $record, 'payment_id' => $payment, 'amount' => $amount, 'paid_at' => '2026-12-22 09:00:00']);
        }
        $this->signIn(self::MONEY);
        $statement = fn (array $query) => $this->report('statements/expenses', $query)->assertOk()->json('data.statements.0');
        // Nothing is chosen for you.
        $this->report('statements/expenses')->assertOk()->assertJsonPath('data.statements', [])->assertJsonCount(3, 'data.categories');
        $groups = fn (array $query) => array_map(fn ($group) => [$group['name'], $group['amount'], $group['paid'], $group['balance']], $statement($query)['groups']);
        // Every category with what was charged, paid and is still to pay; cancelled payments do not count.
        $fuel = array_values(array_filter($groups(['expense' => 'all']), fn ($group) => $group[0] === 'Fuel'))[0];
        $this->assertEquals([['Office rent', 500, 380, 120], $fuel, ['Payroll', 400, 150, 250], ['Water', 0, 0, 0]], $groups(['expense' => 'all']));
        $this->assertEquals(40, $fuel[1]);
        $this->assertEquals([['Office rent', 500, 380, 120]], $groups(['expense' => $rent]));
        $this->assertEquals([['Payroll', 400, 150, 250]], $groups(['expense' => 'salaries']));
        $all = $statement(['expense' => 'all']);
        $this->assertEquals([$all['amount'] - $all['paid'], array_sum(array_column($all['groups'], 'paid'))], [$all['balance'], $all['paid']]);
        foreach ([[], ['date_from' => '2026-12-05', 'date_to' => '2026-12-05'], ['date_from' => '2026-12-06']] as $dates) {
            $this->assertEquals($this->report('profit-loss', $dates + ['project_id' => 'none'])->json('data.statements.0.costs.amount'), $statement($dates + ['expense' => 'all'])['amount']);
        }
        $this->assertEquals(0, $statement(['expense' => 'all', 'date_from' => '2027-01-01'])['amount']);
        $this->signIn(self::MONEY, Company::create(['name' => 'Else', 'code' => 'ELSE']));
        $this->assertEquals(0, $statement(['expense' => 'all'])['amount']);
        $this->report('statements/expenses', ['expense' => $rent])->assertNotFound();
        $this->signIn(['view reports', 'view construction expenses']);
        $this->report('statements/expenses')->assertForbidden();
    }

    public function test_expense_list_can_leave_out_the_expenses_of_projects(): void
    {
        foreach (['RENT' => null, 'PERMIT' => $this->project] as $number => $project) {
            $this->row('construction_expenses', ['project_id' => $project, 'expense_no' => $number, 'description' => 'Test', 'amount' => 10, 'currency_code' => 'USD', 'expense_date' => '2026-12-20 09:00:00', 'status' => 'unpaid']);
        }
        $this->signIn(self::MONEY);
        $numbers = fn (string $project) => array_column($this->getJson('/api/v1/construction/construction-expenses?per_page=100&project_id=' . $project)->assertOk()->json('data'), 'expense_no');
        $this->assertContains('RENT', $numbers('none'));
        $this->assertNotContains('PERMIT', $numbers('none'));
        $this->assertContains('PERMIT', $numbers((string) $this->project));
        $this->assertNotContains('RENT', $numbers((string) $this->project));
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

    public function test_details_of_a_customer_and_an_employee_match_the_reports_and_hide_money(): void
    {
        $customer = $this->row('customers', ['customer_code' => 'C5', 'name' => 'Hodan', 'phone' => '1']);
        DB::table('projects')->where('id', $this->project)->update(['customer_id' => $customer]);
        DB::table('employees')->where('id', $this->asha)->update(['department_id' => $this->row('departments', ['name' => 'Masonry', 'code' => 'M'])]);
        $details = fn (string $resource, int $id) => $this->getJson("/api/v1/construction/{$resource}/{$id}/details");

        $this->signIn([...self::MONEY, 'view customers']);
        $row = $this->report('customers')->json('data.customers.0');
        $this->assertEquals([['id' => $this->project, 'name' => 'Zope', 'contract_amount' => 9000, 'paid_amount' => 6000, 'balance' => 3000]], $row['project_rows']);
        $about = $details('customers', $customer)->assertOk()->json('data');
        $this->assertEquals([['currency_code' => 'USD', 'contract_amount' => $row['contract_amount'], 'paid_amount' => $row['paid_amount'], 'balance' => $row['balance']]], $about['totals']);
        $this->assertSame([['Zope'], ['R2', 'R1']], [array_column($about['projects'], 'name'), array_column($about['payments'], 'payment_no')]);

        $row = $this->report('employees')->json('data.employees.0');
        $about = $details('employees', $this->asha)->assertOk()->json('data');
        $this->assertEquals([['currency_code' => 'USD', 'earned' => $row['earned'], 'paid_amount' => $row['paid'], 'balance' => $row['owed_now']]], $about['totals']);
        $this->assertSame(['Masonry', $row['days_worked'], $row['days_absent'], '2026-12-06'], [$about['department'], $about['days_worked'], $about['days_absent'], $about['last_day']]);
        $this->assertEquals([['Zope', 3, 60]], array_map(fn ($project) => [$project['name'], $project['days'], $project['earned']], $about['projects']));
        $this->assertSame([2, 1], [count($about['salaries']), count($about['payments'])]);

        // Without the permission for the money only the names and days are sent.
        $this->signIn(['view customers', 'view employees']);
        $about = $details('customers', $customer)->assertOk()->json('data');
        $this->assertSame([[], [], false], [$about['totals'], $about['payments'], array_key_exists('contract_amount', $about['projects'][0])]);
        $about = $details('employees', $this->asha)->assertOk()->json('data');
        $this->assertSame([[], [], [], false, false], [$about['totals'], $about['payments'], $about['salaries'], array_key_exists('earned', $about['projects'][0]), array_key_exists('amount', $about['attendance'][0])]);
        $this->signIn(['view customers', 'view employees'], Company::create(['name' => 'Else', 'code' => 'ELSE3']));
        $details('customers', $customer)->assertNotFound();
        $details('employees', $this->asha)->assertNotFound();
    }

    /** The same money must be the same amount wherever it is shown. */
    public function test_all_reports_agree_with_each_other_and_with_the_project(): void
    {
        $this->signIn([...self::MONEY, 'view customers']);
        $customer = $this->row('customers', ['customer_code' => 'C9', 'name' => 'Hodan', 'phone' => '1']);
        DB::table('projects')->where('id', $this->project)->update(['customer_id' => $customer]);
        $second = $this->row('projects', ['reference' => 'PRJ-2', 'name' => 'Tower', 'currency_code' => 'USD', 'contract_amount' => 100.10, 'status' => 'active', 'customer_id' => $customer]);
        foreach ([0.1, 0.2, 33.33] as $index => $amount) {
            $this->row('revenues', ['project_id' => $second, 'revenue_no' => "S{$index}", 'amount' => $amount, 'currency_code' => 'USD', 'revenue_date' => '2026-12-0' . ($index + 4) . ' 23:59:59']);
            $this->row('construction_expenses', ['project_id' => $second, 'expense_no' => "T{$index}", 'description' => "Cost {$index}", 'amount' => $amount, 'currency_code' => 'USD', 'expense_date' => "2026-12-0" . ($index + 4) . ' 00:00:00', 'status' => 'paid']);
        }
        // Not counted anywhere: not approved, deleted, and the salary of a deleted month.
        $this->row('construction_expenses', ['project_id' => $second, 'expense_no' => 'T8', 'description' => 'x', 'amount' => 500, 'currency_code' => 'USD', 'expense_date' => '2026-12-05', 'status' => 'rejected']);
        $this->row('construction_expenses', ['project_id' => $second, 'expense_no' => 'T9', 'description' => 'x', 'amount' => 600, 'currency_code' => 'USD', 'expense_date' => '2026-12-05', 'status' => 'paid', 'deleted_at' => now()]);
        foreach ([[70.07, null], [800, now()]] as $index => [$amount, $deleted]) {
            $period = $this->row('payroll_periods', ['name' => "M{$index}", 'start_date' => '2026-12-0' . ($index + 1), 'end_date' => '2026-12-31', 'status' => 'approved', 'deleted_at' => $deleted]);
            DB::table('payroll_records')->insert(['payroll_period_id' => $period, 'employee_id' => $this->asha, 'project_id' => $second, 'basic_amount' => $amount, 'net_amount' => $amount, 'status' => 'approved', 'charged_at' => '2026-12-06 08:00:00']);
        }

        $cents = fn ($amount) => (int) round($amount * 100);
        $sum = fn (array $rows) => array_sum(array_map(fn ($row) => $cents($row['amount']), $rows));
        foreach ([[], ['date_from' => '2026-12-05', 'date_to' => '2026-12-05'], ['date_from' => '2026-12-06'], ['date_to' => '2026-12-04']] as $dates) {
            $total = $this->report('profit-loss', $dates)->assertOk()->json('data.statements.0');
            $list = $this->report('projects', $dates)->assertOk()->json('data');
            $spent = $received = 0;
            foreach ($list['projects'] as $project) {
                $own = $this->report('profit-loss', $dates + ['project_id' => $project['id']])->assertOk()->json('data.statements.0');
                $statement = $this->report('income-statement', $dates + ['project_id' => $project['id']])->assertOk()->json('data.statement');
                $this->assertSame([$cents($project['received_amount']), $cents($project['spent_amount'])], [$cents($own['income']['amount'] ?? 0), $cents($own['costs']['amount'] ?? 0)]);
                $this->assertSame([$cents($project['received_amount']), $cents($project['spent_amount']), $cents($project['profit_amount'])], [$cents($statement['received_amount']), $cents($statement['spent_amount']), $cents($statement['balance'])]);
                $this->assertSame([$sum($statement['receipts']), $sum($statement['costs'])], [$cents($statement['received_amount']), $cents($statement['spent_amount'])]);
                foreach ($statement['costs'] as $section) {
                    $this->assertSame([$cents($section['amount']), $cents($section['amount'])], [$sum($section['parts']), $sum($section['lines'])]);
                }
                if (! $dates) {
                    $page = ProjectFinance::of(DB::table('projects')->find($project['id']));
                    $this->assertEquals([$page['received_amount'], $page['spent_amount'], $page['to_receive_amount']], [$project['received_amount'], $project['spent_amount'], $project['to_receive_amount']]);
                }
                $received += $cents($project['received_amount']);
                $spent += $cents($project['spent_amount']);
            }
            $company = $this->report('statements/expenses', $dates + ['expense' => 'all'])->assertOk()->json('data.statements.0');
            $this->assertSame([$cents($total['income']['amount'] ?? 0), $cents($total['costs']['amount'] ?? 0)], [$received, $spent + $cents($company['amount'])]);
        }
        // What the customer paid and still has to pay: the report and the statement.
        $row = $this->report('customers')->assertOk()->json('data.customers.0');
        $account = $this->report('statements/customers', ['id' => $customer])->assertOk()->json('data.accounts.0');
        $this->assertEquals([$row['contract_amount'], $row['paid_amount'], $row['balance']], [$account['charged_amount'], $account['paid_amount'], $account['balance']]);
        // What the employee earned and is still owed: the reports and the statement.
        $person = $this->report('employees')->assertOk()->json('data.employees.0');
        $account = $this->report('statements/employees', ['id' => $this->asha])->assertOk()->json('data.accounts.0');
        $salaries = $this->report('payroll')->assertOk()->json('data.salaries');
        $this->assertEquals([$person['earned'], $person['paid'], $person['owed_now']], [$account['charged_amount'], $account['paid_amount'], $account['balance']]);
        $this->assertEquals([$person['earned'], $person['paid']], [round(array_sum(array_column($salaries, 'earned')), 2), round(array_sum(array_column($salaries, 'paid')), 2)]);
    }

    public function test_every_report_refuses_strangers_missing_permissions_other_companies_and_bad_input(): void
    {
        $needs = [
            'profit-loss' => ['view reports', 'view revenues', 'view construction expenses', 'view payroll periods'],
            'projects' => ['view reports', 'view revenues', 'view construction expenses', 'view payroll periods'],
            'income-statement' => ['view reports', 'view revenues', 'view construction expenses', 'view payroll periods'],
            'statements/expenses' => ['view reports', 'view construction expenses', 'view payroll periods'],
            'customers' => ['view reports', 'view customers', 'view revenues'],
            'statements/customers' => ['view reports', 'view customers', 'view revenues'],
            'employees' => ['view reports', 'view employees'],
            'statements/employees' => ['view reports', 'view employees', 'view payroll periods'],
            'payroll' => ['view reports', 'view payroll periods'],
        ];
        foreach (array_keys($needs) as $name) {
            $this->report($name)->assertUnauthorized();
        }
        foreach ($needs as $name => $permissions) {
            $this->signIn($permissions);
            $this->report($name)->assertOk();
            $this->report($name, ['date_from' => "2026-01-01' OR 1=1"])->assertUnprocessable();
            $this->report($name, ['date_from' => '2026-12-10', 'date_to' => '2026-12-01'])->assertUnprocessable();
            foreach ($permissions as $missing) {
                $this->signIn(array_diff($permissions, [$missing]));
                $this->report($name)->assertForbidden();
            }
        }
        // Without the salary permission the days show, but no money.
        $this->signIn(['view reports', 'view employees']);
        $person = $this->report('employees')->json('data.employees.0');
        $this->assertSame([null, null, null], [$person['earned'], $person['paid'], $person['owed_now']]);
        $this->assertArrayNotHasKey('salary_amount', $person);

        $customer = $this->row('customers', ['customer_code' => 'C1', 'name' => 'Hodan', 'phone' => '1']);
        $category = DB::table('expense_categories')->value('id');
        $this->signIn([...self::MONEY, 'view customers'], Company::create(['name' => 'Else', 'code' => 'ELSE2']));
        foreach ([['profit-loss', 'project_id', $this->project], ['income-statement', 'project_id', $this->project], ['statements/customers', 'id', $customer], ['statements/employees', 'id', $this->asha], ['statements/expenses', 'expense', $category]] as [$name, $key, $id]) {
            $this->report($name, [$key => $id])->assertNotFound();
            $this->report($name, [$key => "{$id} OR 1=1"])->assertUnprocessable();
        }
        $this->assertSame([[], [], []], [$this->report('income-statement')->json('data.projects'), $this->report('statements/customers')->json('data.choices'), $this->report('statements/employees')->json('data.choices')]);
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
