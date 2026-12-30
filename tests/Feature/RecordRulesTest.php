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

/** Automatic codes, the short employee and customer forms, project customers and the "Who" column. */
class RecordRulesTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Rules Co', 'code' => 'RULES-TEST']);
        $this->signIn('Amina');
    }

    public function test_every_resource_with_a_code_is_numbered_by_the_server(): void
    {
        $category = $this->create('expense-categories', ['name' => 'Fuel'])['id'];
        $samples = [
            'departments' => ['name' => 'Engineering'],
            'projects' => ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'],
            'work-categories' => ['name' => 'Concrete'],
            'customers' => $this->customer(),
            'materials' => ['name' => 'Cement', 'unit' => 'bag'],
            'equipment' => ['name' => 'Crane'],
            'chart-of-accounts' => ['name' => 'Cash', 'account_type' => 'asset'],
            'cash-accounts' => ['name' => 'Till'],
            'bank-accounts' => ['bank_name' => 'Bank', 'account_name' => 'Main'],
            'construction-expenses' => ['description' => 'Diesel', 'amount' => 10, 'expense_date' => '2026-12-01', 'expense_category_id' => $category],
        ];
        foreach ($samples as $resource => $data) {
            ['column' => $column, 'prefix' => $prefix] = config("construction.resources.{$resource}.code");
            $this->assertSame($prefix . (config("construction.resources.{$resource}.code.separator") ?? "-") . "0001", $this->create($resource, $data + [$column => 'TYPED'])[$column], $resource);
        }
    }

    public function test_numbers_skip_old_styles_and_are_never_reused_or_changed(): void
    {
        DB::table('equipment')->insert(['company_id' => $this->company->id, 'asset_no' => 'SOM-EQP-900', 'name' => 'Old']);
        $this->create('equipment', ['name' => 'Crane']);
        $second = $this->create('equipment', ['name' => 'Mixer']);
        $this->deleteJson(self::API . "equipment/{$second['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $third = $this->create('equipment', ['name' => 'Pump']);
        $this->assertSame('EQP-0003', $third['asset_no']);

        $this->patchJson(self::API . "equipment/{$third['id']}", ['name' => 'Renamed', 'asset_no' => 'HACK'])->assertOk()
            ->assertJsonPath('data.asset_no', 'EQP-0003');

        $this->signIn('Other', Company::create(['name' => 'Other', 'code' => 'RULES-OTHER']));
        $this->assertSame('EQP-0001', $this->create('equipment', ['name' => 'Loader'])['asset_no']);
    }

    public function test_employee_needs_name_phone_department_and_salary(): void
    {
        $department = $this->create('departments', ['name' => 'Engineering'])['id'];
        $this->postJson(self::API . 'employees', [])->assertStatus(422)->assertJsonValidationErrors(['full_name', 'phone', 'department_id', 'salary_type', 'salary_amount']);

        $data = ['full_name' => 'Ahmed Hassan Ali', 'phone' => '61', 'department_id' => $department, 'salary_type' => 'monthly', 'salary_amount' => 260];
        $employee = $this->create('employees', $data);
        $this->assertSame(['EMP0001', 'Ahmed Hassan Ali', \App\Support\WorkWeek::today(), null], [$employee['employee_no'], $employee['full_name'], substr($employee['hire_date'], 0, 10), $employee['user_id']]);
        $this->assertStringStartsWith('2020-01-05', $this->create('employees', ['full_name' => 'Ayaan', 'hire_date' => '2020-01-05'] + $data)['hire_date']);

        $this->patchJson(self::API . "employees/{$employee['id']}", ['full_name' => 'Ahmed Yusuf'])->assertOk()
            ->assertJsonPath('data.full_name', 'Ahmed Yusuf')->assertJsonPath('data.hire_date', $employee['hire_date']);
        $this->getJson(self::API . 'employees?search=' . urlencode('Ahmed Yusuf'))->assertOk()->assertJsonPath('total', 1);
    }

    public function test_customer_fields_are_all_required_and_register_date_defaults_to_today(): void
    {
        $this->postJson(self::API . 'customers', [])->assertStatus(422)->assertJsonValidationErrors(['customer_type', 'name', 'phone', 'contact_name', 'contact_phone']);
        $this->assertSame(\App\Support\WorkWeek::today(), substr($this->create('customers', $this->customer())['register_date'], 0, 10));
        $this->assertSame('2025-03-04', substr($this->create('customers', $this->customer() + ['register_date' => '2025-03-04'])['register_date'], 0, 10));
    }

    public function test_project_client_comes_from_customers(): void
    {
        $customer = $this->create('customers', $this->customer());
        $project = $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge', 'customer_id' => $customer['id']]);
        $this->assertSame('City Authority', $project['client_name']);

        $this->patchJson(self::API . "customers/{$customer['id']}", ['name' => 'New Authority'])->assertOk();
        $this->getJson(self::API . "projects/{$project['id']}")->assertOk()->assertJsonPath('data.client_name', 'New Authority');
        $this->patchJson(self::API . "projects/{$project['id']}", ['customer_id' => null])->assertOk()->assertJsonPath('data.client_name', null);

        $this->signIn('Other', Company::create(['name' => 'Other', 'code' => 'RULES-OTHER']));
        $this->postJson(self::API . 'projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Theft', 'customer_id' => $customer['id']])->assertStatus(422);
    }

    public function test_optional_numbers_can_be_left_blank(): void
    {
        $project = $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge', 'contract_amount' => null, 'currency_code' => null]);
        $this->assertSame(['0.00', 'USD'], [$project['contract_amount'], $project['currency_code']]);
        $this->patchJson(self::API . "projects/{$project['id']}", ['contract_amount' => null])->assertOk();
        $this->create('cash-accounts', ['name' => 'Till', 'currency_code' => null, 'opening_balance' => null]);
    }

    public function test_who_shows_the_user_behind_the_latest_action(): void
    {
        DB::table('equipment')->insert(['company_id' => $this->company->id, 'asset_no' => 'OLD', 'name' => 'Seeded']);
        $equipment = $this->create('equipment', ['name' => 'One']);
        $this->assertSame(['Amina', 'created'], [$equipment['who'], $equipment['who_action']]);

        $this->signIn('Bashir');
        $this->patchJson(self::API . "equipment/{$equipment['id']}", ['name' => 'Two'])->assertOk();
        $rows = collect($this->getJson(self::API . 'equipment')->assertOk()->json('data'))->keyBy('name');
        $this->assertSame(['Bashir', 'updated'], [$rows['Two']['who'], $rows['Two']['who_action']]);
        $this->assertSame(['System', null], [$rows['Seeded']['who'], $rows['Seeded']['who_action']]);
    }

    public function test_user_changes_show_who_and_never_log_the_password(): void
    {
        $target = User::factory()->create(['status' => 'active', 'name' => 'Target']);
        $target->forceFill(['company_id' => $this->company->id])->save();
        $this->patchJson("/api/v1/users/{$target->id}", ['phone' => '61', 'password' => 'fixture-only-1', 'password_confirmation' => 'fixture-only-1'])->assertOk();

        $row = collect($this->getJson('/api/v1/users')->assertOk()->json('data'))->firstWhere('id', $target->id);
        $this->assertSame(['Amina', 'updated'], [$row['who'], $row['who_action']]);
        $this->assertStringNotContainsString('password', (string) DB::table('audit_logs')->where('auditable_type', 'users')->value('new_values'));
    }

    public function test_payroll_numbers_payments_and_shows_who(): void
    {
        $department = $this->create('departments', ['name' => 'Engineering'])['id'];
        $period = $this->create('payroll-periods', ['name' => 'December', 'start_date' => '2026-12-01', 'end_date' => '2026-12-31'])['id'];
        $method = $this->create('payment-methods', ['name' => 'EVC Plus', 'method_type' => 'mobile'])['id'];
        $closed = $this->create('payment-methods', ['name' => 'Old till', 'method_type' => 'cash', 'is_active' => false])['id'];
        foreach (['Ahmed Ali', 'Ayaan Omar'] as $name) {
            $employee = $this->create('employees', ['full_name' => $name, 'phone' => '61', 'department_id' => $department, 'salary_type' => 'monthly', 'salary_amount' => 260])['id'];
            $this->postJson(self::API . "payroll-periods/{$period}/records", ['mode' => 'single', 'employee_id' => $employee, 'basic_amount' => 100])->assertCreated();
        }
        $this->postJson(self::API . "payroll-periods/{$period}/approve")->assertOk();
        $payment = ['payment_date' => '2026-12-23', 'payment_method_id' => $method];
        $records = $this->getJson(self::API . 'payroll-records')->assertOk()->assertJsonPath('data.0.who', 'Amina')->json('data');
        foreach ([[], ['payment_method_id' => $closed]] as $wrong) {
            $this->postJson(self::API . "payroll-records/{$records[0]['id']}/payments", $wrong + ['payment_date' => '2026-12-23'])->assertUnprocessable()->assertJsonValidationErrors(['payment_method_id']);
        }
        $this->postJson(self::API . "payroll-records/{$records[0]['id']}/payments", $payment)->assertCreated()->assertJsonPath('data.payment_no', 'PAY-0001')->assertJsonPath('data.payment_method', 'mobile')->assertJsonPath('data.payment_method_id', $method);
        $this->postJson(self::API . "payroll-periods/{$period}/pay-all", $payment)->assertCreated();
        $this->assertSame(['PAY-0001', 'PAY-0002'], DB::table('payments')->orderBy('id')->pluck('payment_no')->all());
        $this->getJson(self::API . 'payroll-records')->assertOk()->assertJsonPath('data.0.who_action', 'paid')->assertJsonPath('data.1.who_action', 'paid');
        foreach (['employees' => $records[0]['employee_id'], 'projects' => $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])['id']] as $resource => $id) {
            $details = $this->getJson("/api/v1/construction/{$resource}/{$id}/details")->assertOk();
            $resource === 'employees' && $details->assertJsonPath('data.payments.0.who', 'Amina')->assertJsonPath('data.payments.0.payment_method', 'EVC Plus');
        }
    }

    public function test_salary_is_charged_by_month_and_year_then_paid_and_listed(): void
    {
        $department = $this->create('departments', ['name' => 'Engineering'])['id'];
        $method = $this->create('payment-methods', ['name' => 'EVC Plus', 'method_type' => 'mobile'])['id'];
        $employee = $this->create('employees', ['full_name' => 'Ahmed Ali', 'phone' => '61', 'department_id' => $department, 'salary_type' => 'monthly', 'salary_amount' => 260])['id'];

        $this->postJson(self::API . 'payroll-charges', ['mode' => 'single', 'employee_id' => $employee, 'basic_amount' => 100])
            ->assertUnprocessable()->assertJsonValidationErrors(['month', 'year']);
        $this->postJson(self::API . 'payroll-charges', ['month' => 11, 'year' => 2026, 'charged_at' => '2026-11-30 09:15', 'mode' => 'single', 'employee_id' => $employee, 'basic_amount' => 100, 'allowances' => 20])->assertCreated();
        // A second charge for the same month reuses the month and updates the charge; the charge date defaults to now.
        $this->postJson(self::API . 'payroll-charges', ['month' => 11, 'year' => 2026, 'mode' => 'single', 'employee_id' => $employee, 'basic_amount' => 150])->assertCreated();

        $this->assertSame(['November 2026'], DB::table('payroll_periods')->pluck('name')->all());
        $charge = $this->getJson(self::API . 'payroll-records')->assertOk()->json('data.0');
        $this->assertSame(['November 2026', 'approved', 150.0], [$charge['period_name'], $charge['status'], (float) $charge['net_amount']]);
        $this->assertSame(substr(\App\Support\LocalTime::now(), 0, 10), substr($charge['charged_at'], 0, 10));

        $this->postJson(self::API . "payroll-records/{$charge['id']}/payments", ['payment_date' => '2026-12-01', 'payment_method_id' => $method])->assertCreated();
        // The employee's own page shows how the salary was made up and which month each payment was for.
        $about = $this->getJson(self::API . "employees/{$employee}/details")->assertOk()->json('data');
        $this->assertEquals([$charge['id'], 'November 2026', 150, 0, 150, 0, 'paid'], array_map(fn ($key) => $about['salaries'][0][$key], ['record_id', 'period', 'basic_amount', 'allowances', 'paid', 'balance', 'status']));
        $this->assertSame([['November 2026'], []], [array_column($about['payments'], 'period_name'), $about['attendance']]);
        $this->getJson(self::API . 'payroll-payments')->assertOk()
            ->assertJsonPath('data.0.employee_name', 'Ahmed Ali')->assertJsonPath('data.0.period_name', 'November 2026')
            ->assertJsonPath('data.0.payment_method', 'EVC Plus')->assertJsonPath('data.0.who', 'Amina');

        $category = $this->create('expense-categories', ['name' => 'Government'])['id'];
        $expense = $this->create('construction-expenses', ['description' => 'Permit', 'amount' => 80, 'expense_date' => '2026-12-01', 'expense_category_id' => $category])['id'];
        $this->postJson(self::API . "construction-expenses/{$expense}/payments", ['payment_date' => '2026-12-02', 'amount' => 30, 'payment_method_id' => $method])->assertCreated();
        $this->getJson(self::API . 'expense-payments')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.description', 'Permit')->assertJsonPath('data.0.category', 'Government')
            ->assertJsonPath('data.0.payment_method', 'EVC Plus')->assertJsonPath('data.0.who', 'Amina');
        $this->assertEquals(30, $this->getJson(self::API . 'expense-payments')->json('data.0.amount'));
        // What a project paid is not listed with the company's own expenses.
        $project = DB::table('projects')->insertGetId(['company_id' => DB::table('construction_expenses')->where('id', $expense)->value('company_id'), 'reference' => 'P-1', 'name' => 'Tower', 'currency_code' => 'USD', 'status' => 'active']);
        DB::table('construction_expenses')->where('id', $expense)->update(['project_id' => $project]);
        $this->getJson(self::API . 'expense-payments')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_expense_categories_and_charges_have_their_own_codes_and_a_charge_is_dated_by_the_server(): void
    {
        $this->travelTo('2026-12-27 22:30:00'); // already the 28th in Mogadishu
        $category = $this->create('expense-categories', ['name' => 'Fuel']);
        $this->assertSame(['EXP0001', 'EXP0002'], [$category['code'], $this->create('expense-categories', ['name' => 'Rent'])['code']]);
        $charge = $this->create('construction-expenses', ['description' => 'Diesel', 'amount' => 10, 'expense_date' => '2026-01-01', 'expense_category_id' => $category['id']]);
        $this->assertSame(['EXPCH0001', '2026-12-28 01:30:00'], [$charge['expense_no'], $charge['expense_date']]);
        $this->patchJson(self::API . "construction-expenses/{$charge['id']}", ['description' => 'Petrol', 'expense_date' => '2026-01-01'])->assertOk()
            ->assertJsonPath('data.description', 'Petrol')->assertJsonPath('data.expense_date', '2026-12-28 01:30:00');

        // Codes from before are renumbered in the order they were added.
        DB::table('expense_categories')->where('id', $category['id'])->update(['code' => 'SOM-EXC-01']);
        (require database_path('migrations/2026_12_27_000009_renumber_expense_codes.php'))->up();
        $this->assertSame(['EXP0003', 'EXP0002'], DB::table('expense_categories')->orderBy('id')->pluck('code')->all());
    }

    public function test_a_material_is_in_the_list_once_and_its_category_is_used_again(): void
    {
        $cement = $this->create('materials', ['name' => ' Cement  50 kg ', 'category' => 'Concrete', 'unit' => 'bag']);
        $this->assertSame(['MAT0001', 'Cement 50 kg', 'Concrete'], [$cement['code'], $cement['name'], $cement['category']]);
        $this->postJson(self::API . 'materials', ['name' => 'cement 50 KG', 'unit' => 'bag'])->assertUnprocessable()->assertJsonValidationErrors(['name']);
        $this->postJson(self::API . 'materials', ['name' => 'Sand'])->assertUnprocessable()->assertJsonValidationErrors(['unit']);
        $this->create('materials', ['name' => 'Gravel', 'category' => 'concrete', 'unit' => 'm3']);
        $this->assertSame(1, DB::table('material_categories')->count());
        // Saving it again with its own name is fine; an empty category is taken off.
        $this->patchJson(self::API . "materials/{$cement['id']}", ['name' => 'Cement 50 kg', 'category' => null])->assertOk()->assertJsonPath('data.category', null);
        $this->getJson(self::API . 'materials?search=concrete')->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.name', 'Gravel');
        $this->deleteJson(self::API . "materials/{$cement['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
    }

    public function test_dates_keep_their_time(): void
    {
        $this->travelTo('2026-12-27 09:15:00'); // 12:15 in Mogadishu
        $chosen = $this->create('customers', $this->customer() + ['register_date' => '2026-11-30 23:40']);
        $this->assertSame('2026-11-30 23:40:00', $chosen['register_date']);
        // Only a day: the current time is added, but a saved time on that same day stays.
        $this->assertSame('2026-11-20 12:15:00', $this->create('customers', $this->customer() + ['register_date' => '2026-11-20'])['register_date']);
        $this->patchJson(self::API . "customers/{$chosen['id']}", ['register_date' => '2026-11-30'])->assertOk()->assertJsonPath('data.register_date', '2026-11-30 23:40:00');
        // The last evening of a range is still inside it.
        $this->getJson(self::API . 'customers?date_from=2026-11-30&date_to=2026-11-30')->assertOk()->assertJsonPath('total', 1);
    }

    public function test_a_salary_charge_can_be_paid_in_parts_up_to_its_balance(): void
    {
        $department = $this->create('departments', ['name' => 'Engineering'])['id'];
        $method = $this->create('payment-methods', ['name' => 'EVC Plus', 'method_type' => 'mobile'])['id'];
        $ids = [];
        foreach (['Ahmed Ali' => 300, 'Ayaan Omar' => 200] as $name => $salary) {
            $ids[] = $employee = $this->create('employees', ['full_name' => $name, 'phone' => '615550000', 'department_id' => $department, 'salary_type' => 'monthly', 'salary_amount' => $salary])['id'];
            $this->postJson(self::API . 'payroll-charges', ['month' => 12, 'year' => 2026, 'mode' => 'single', 'employee_id' => $employee, 'basic_amount' => $salary])->assertCreated();
        }
        $charge = collect($this->getJson(self::API . 'payroll-records')->json('data'))->firstWhere('employee_id', $ids[0]);
        $this->assertSame(['615550000', '2026-12-01', 0.0], [$charge['phone'], substr($charge['period_start'], 0, 10), (float) $charge['paid_amount']]);
        $pay = fn (array $extra) => $this->postJson(self::API . "payroll-records/{$charge['id']}/payments", ['payment_date' => '2026-12-26', 'payment_method_id' => $method] + $extra);

        $pay(['amount' => 301])->assertStatus(422);
        $pay(['amount' => 100])->assertCreated();
        $charge = collect($this->getJson(self::API . 'payroll-records')->json('data'))->firstWhere('employee_id', $ids[0]);
        $this->assertSame(['approved', 100.0], [$charge['status'], (float) $charge['paid_amount']]);
        // Re-charging the month leaves a charge with payments as it is.
        $this->postJson(self::API . 'payroll-charges', ['month' => 12, 'year' => 2026, 'mode' => 'single', 'employee_id' => $ids[0], 'basic_amount' => 999])->assertCreated();
        $this->assertEquals(300, DB::table('payroll_records')->where('id', $charge['id'])->value('net_amount'));

        // Pay all pays what is left: 200 of the first charge and all 200 of the second.
        $this->postJson(self::API . "payroll-periods/{$charge['payroll_period_id']}/pay-all", ['payment_date' => '2026-12-26', 'payment_method_id' => $method])
            ->assertCreated()->assertJsonPath('data.total_amount', 400);
        $this->assertSame(['paid', 'paid'], DB::table('payroll_records')->orderBy('id')->pluck('status')->all());
        $this->assertEquals(300, DB::table('payroll_payments')->where('payroll_record_id', $charge['id'])->sum('amount'));
        $pay([])->assertStatus(409);

        // Cancelling that payment owes 200 to both again, and the charges can be paid once more.
        $all = DB::table('payments')->orderByDesc('id')->value('id');
        auth()->user()->givePermissionTo(Permission::findOrCreate('manage cancelled payments', 'web'));
        $this->deleteJson(self::API . "payments/{$all}", ['reason' => 'Paid from the wrong account'])->assertOk();
        $this->assertSame(['approved', 'approved'], DB::table('payroll_records')->orderBy('id')->pluck('status')->all());
        $charge = collect($this->getJson(self::API . 'payroll-records')->json('data'))->firstWhere('employee_id', $ids[0]);
        $this->assertEquals(100, $charge['paid_amount']);
        $this->assertCount(1, $this->getJson(self::API . 'payroll-payments')->json('data'));
        $pay(['amount' => 200])->assertCreated();
    }

    public function test_material_request_and_budget_numbers_are_automatic(): void
    {
        $project = $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])['id'];
        $material = DB::table('materials')->insertGetId(['company_id' => $this->company->id, 'code' => 'MAT-0001', 'name' => 'Cement', 'unit' => 'bag']);
        $category = $this->create('work-categories', ['name' => 'Concrete'])['id'];
        foreach ([1, 2] as $_) {
            $this->postJson(self::API . 'material-requests', [
                'project_id' => $project,
                'items' => [['material_id' => $material, 'quantity_requested' => 5]],
            ])->assertCreated();
            $this->postJson(self::API . 'project-budgets', [
                'project_id' => $project,
                'categories' => [['work_category_id' => $category, 'allocated_amount' => 100]],
            ])->assertCreated();
        }
        $this->assertSame(['MR-0001', 'MR-0002'], DB::table('material_requests')->orderBy('id')->pluck('request_no')->all());
        $this->assertSame([1, 2], DB::table('project_budgets')->orderBy('id')->pluck('version')->all());
    }

    public function test_a_department_in_use_cannot_be_deleted(): void
    {
        $parent = $this->create('work-categories', ['name' => 'Civil'])['id'];
        $child = $this->create('work-categories', ['name' => 'Concrete', 'parent_id' => $parent])['id'];
        $project = $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])['id'];

        $this->deleteJson(self::API . "work-categories/{$parent}", ['reason' => 'Entered twice by mistake'])->assertStatus(409);
        $this->deleteJson(self::API . "work-categories/{$child}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->deleteJson(self::API . "work-categories/{$parent}", ['reason' => 'Entered twice by mistake'])->assertNoContent();

        $budgeted = $this->create('work-categories', ['name' => 'Steel'])['id'];
        $this->postJson(self::API . 'project-budgets', [
            'project_id' => $project,
            'categories' => [['work_category_id' => $budgeted, 'allocated_amount' => 100]],
        ])->assertCreated();
        $this->deleteJson(self::API . "work-categories/{$budgeted}", ['reason' => 'Entered twice by mistake'])->assertStatus(409);
    }

    private function create(string $resource, array $data): array
    {
        return $this->postJson(self::API . $resource, $data)->assertCreated()->json('data');
    }

    private function customer(): array
    {
        return ['customer_type' => 'company', 'name' => 'City Authority', 'phone' => '61', 'contact_name' => 'Ayaan', 'contact_phone' => '62'];
    }

    private function signIn(string $name, ?Company $company = null): void
    {
        $user = User::factory()->create(['status' => 'active', 'user_type' => 'admin', 'name' => $name]);
        $user->forceFill(['company_id' => ($company ?? $this->company)->id])->save();
        $modules = [...array_column(config('construction.resources'), 'permission'), 'payroll', 'material requests', 'project budgets', 'users'];
        $user->givePermissionTo(collect($modules)->unique()->crossJoin(['view', 'create', 'edit', 'delete', 'approve', 'pay'])
            ->map(fn ($pair) => Permission::findOrCreate("{$pair[1]} {$pair[0]}", 'web')));
        Sanctum::actingAs($user);
    }
}
