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
            'material-categories' => ['name' => 'Steel'],
            'materials' => ['name' => 'Cement', 'unit' => 'bag'],
            'suppliers' => ['name' => 'Supplier', 'phone' => '0615000000'],
            'customers' => $this->customer(),
            'warehouses' => ['name' => 'Main'],
            'equipment' => ['name' => 'Crane'],
            'subcontractors' => ['name' => 'Sub'],
            'chart-of-accounts' => ['name' => 'Cash', 'account_type' => 'asset'],
            'cash-accounts' => ['name' => 'Till'],
            'bank-accounts' => ['bank_name' => 'Bank', 'account_name' => 'Main'],
            'construction-expenses' => ['description' => 'Diesel', 'amount' => 10, 'expense_date' => '2026-12-01', 'expense_category_id' => $category],
        ];
        foreach ($samples as $resource => $data) {
            ['column' => $column, 'prefix' => $prefix] = config("construction.resources.{$resource}.code");
            $this->assertSame("{$prefix}-0001", $this->create($resource, $data + [$column => 'TYPED'])[$column], $resource);
        }
    }

    public function test_numbers_skip_old_styles_and_are_never_reused_or_changed(): void
    {
        DB::table('suppliers')->insert(['company_id' => $this->company->id, 'supplier_code' => 'SOM-SUP-900', 'name' => 'Old']);
        $this->create('suppliers', ['name' => 'One', 'phone' => '0615000000']);
        $second = $this->create('suppliers', ['name' => 'Two', 'phone' => '0615000000']);
        $this->deleteJson(self::API . "suppliers/{$second['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $third = $this->create('suppliers', ['name' => 'Three', 'phone' => '0615000000']);
        $this->assertSame('SUP-0003', $third['supplier_code']);

        $this->patchJson(self::API . "suppliers/{$third['id']}", ['name' => 'Renamed', 'supplier_code' => 'HACK'])->assertOk()
            ->assertJsonPath('data.supplier_code', 'SUP-0003');

        $this->signIn('Other', Company::create(['name' => 'Other', 'code' => 'RULES-OTHER']));
        $this->assertSame('SUP-0001', $this->create('suppliers', ['name' => 'Theirs', 'phone' => '0615000000'])['supplier_code']);
    }

    public function test_employee_needs_name_phone_department_and_salary(): void
    {
        $department = $this->create('departments', ['name' => 'Engineering'])['id'];
        $this->postJson(self::API . 'employees', [])->assertStatus(422)->assertJsonValidationErrors(['full_name', 'phone', 'department_id', 'salary_type', 'salary_amount']);

        $data = ['full_name' => 'Ahmed Hassan Ali', 'phone' => '61', 'department_id' => $department, 'salary_type' => 'monthly', 'salary_amount' => 260];
        $employee = $this->create('employees', $data);
        $this->assertSame(['EMP-0001', 'Ahmed Hassan Ali', now()->toDateString(), null], [$employee['employee_no'], $employee['full_name'], $employee['hire_date'], $employee['user_id']]);
        $this->assertSame('2020-01-05', $this->create('employees', ['full_name' => 'Ayaan', 'hire_date' => '2020-01-05'] + $data)['hire_date']);

        $this->patchJson(self::API . "employees/{$employee['id']}", ['full_name' => 'Ahmed Yusuf'])->assertOk()
            ->assertJsonPath('data.full_name', 'Ahmed Yusuf')->assertJsonPath('data.hire_date', now()->toDateString());
        $this->getJson(self::API . 'employees?search=' . urlencode('Ahmed Yusuf'))->assertOk()->assertJsonPath('total', 1);
    }

    public function test_customer_fields_are_all_required_and_register_date_defaults_to_today(): void
    {
        $this->postJson(self::API . 'customers', [])->assertStatus(422)->assertJsonValidationErrors(['customer_type', 'name', 'phone', 'contact_name', 'contact_phone']);
        $this->assertSame(now()->toDateString(), $this->create('customers', $this->customer())['register_date']);
        $this->assertSame('2025-03-04', $this->create('customers', $this->customer() + ['register_date' => '2025-03-04'])['register_date']);
    }

    public function test_supplier_needs_name_and_phone_and_keeps_notes(): void
    {
        $this->postJson(self::API . 'suppliers', [])->assertUnprocessable()->assertJsonValidationErrors(['name', 'phone']);
        $supplier = $this->create('suppliers', ['name' => 'Steel Co', 'phone' => '0615000000', 'notes' => 'Delivers on Sundays']);
        $this->assertSame('Delivers on Sundays', $supplier['notes']);
        $this->patchJson(self::API . "suppliers/{$supplier['id']}", ['phone' => ''])->assertUnprocessable()->assertJsonValidationErrors(['phone']);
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
        $this->create('materials', ['name' => 'Cement', 'unit' => 'bag', 'reorder_level' => null, 'default_unit_cost' => null]);
        $this->create('cash-accounts', ['name' => 'Till', 'currency_code' => null, 'opening_balance' => null]);
    }

    public function test_who_shows_the_user_behind_the_latest_action(): void
    {
        DB::table('suppliers')->insert(['company_id' => $this->company->id, 'supplier_code' => 'OLD', 'name' => 'Seeded']);
        $supplier = $this->create('suppliers', ['name' => 'One', 'phone' => '0615000000']);
        $this->assertSame(['Amina', 'created'], [$supplier['who'], $supplier['who_action']]);

        $this->signIn('Bashir');
        $this->patchJson(self::API . "suppliers/{$supplier['id']}", ['name' => 'Two'])->assertOk();
        $rows = collect($this->getJson(self::API . 'suppliers')->assertOk()->json('data'))->keyBy('name');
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
        foreach (['employees' => $records[0]['employee_id'], 'suppliers' => $this->create('suppliers', ['name' => 'One', 'phone' => '0615000000'])['id'], 'projects' => $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])['id'], 'materials' => $this->create('materials', ['name' => 'Cement', 'unit' => 'bag'])['id']] as $resource => $id) {
            $details = $this->getJson("/api/v1/construction/{$resource}/{$id}/details")->assertOk();
            $resource === 'employees' && $details->assertJsonPath('data.payments.0.who', 'Amina')->assertJsonPath('data.payments.0.payment_method', 'EVC Plus');
        }
    }

    public function test_material_request_and_budget_numbers_are_automatic(): void
    {
        $project = $this->create('projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])['id'];
        $material = $this->create('materials', ['name' => 'Cement', 'unit' => 'bag'])['id'];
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
