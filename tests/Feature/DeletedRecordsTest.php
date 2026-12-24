<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class DeletedRecordsTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';

    private const REASON = ['reason' => 'Entered twice by mistake'];

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Deleting Co', 'code' => 'DEL-TEST']);
        $this->signIn(['view trash items', 'edit projects', 'delete projects', 'delete employees', 'edit employees', 'delete customers', 'delete construction expenses', 'delete users', 'delete roles']);
    }

    public function test_a_deleted_record_leaves_its_table_and_is_listed_with_who_and_why(): void
    {
        $department = $this->row('departments', ['code' => 'D1', 'name' => 'Masonry']);
        $id = $this->row('employees', ['department_id' => $department, 'employee_no' => 'EMP-0001', 'first_name' => 'Hodan', 'last_name' => 'Ali', 'salary_type' => 'daily', 'salary_amount' => 12]);

        $this->deleteJson(self::API . "employees/{$id}")->assertStatus(422);
        $this->assertDatabaseHas('employees', ['id' => $id]);
        $this->deleteJson(self::API . "employees/{$id}", self::REASON)->assertNoContent();
        $this->assertDatabaseMissing('employees', ['id' => $id]);

        $listed = $this->getJson('/api/v1/system/trash')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.record_name', 'Hodan Ali')->assertJsonPath('data.0.reason', self::REASON['reason'])
            ->assertJsonPath('data.0.user', auth()->user()->name)->json('data.0');
        $this->assertContains(['label' => 'Department', 'value' => 'Masonry'], $listed['details']);
        $this->assertContains('Salary Amount', array_column($listed['details'], 'label'));
        $this->postJson("/api/v1/system/trash/{$listed['id']}/restore")->assertNotFound();

        // Salaries stay hidden from someone who may not see them, and another company sees nothing.
        $this->signIn(['view trash items']);
        $this->assertNotContains('Salary Amount', array_column($this->getJson('/api/v1/system/trash')->json('data.0.details'), 'label'));
        $this->company = Company::create(['name' => 'Other Co', 'code' => 'DEL-OTHER']);
        $this->signIn(['view trash items']);
        $this->getJson('/api/v1/system/trash')->assertJsonCount(0, 'data');
        $this->signIn([]);
        $this->getJson('/api/v1/system/trash')->assertForbidden();
    }

    public function test_a_record_in_use_is_not_deleted(): void
    {
        $customer = $this->row('customers', ['customer_code' => 'CUS-0001', 'name' => 'Hormuud']);
        $project = $this->row('projects', ['reference' => 'PRJ-0001', 'name' => 'Tower', 'customer_id' => $customer]);
        $this->deleteJson(self::API . "customers/{$customer}", self::REASON)->assertStatus(409)
            ->assertJsonPath('message', 'This record cannot be deleted because it is used by 1 project. Make it inactive instead.');
        $this->assertDatabaseHas('projects', ['id' => $project, 'customer_id' => $customer]);

        // Its own parts go with it, once nothing else uses it.
        $category = $this->row('expense_categories', ['code' => 'S', 'name' => 'Site']);
        $expense = $this->row('construction_expenses', ['project_id' => $project, 'expense_category_id' => $category, 'expense_no' => 'EXP-0001', 'description' => 'Sand', 'amount' => 5, 'expense_date' => '2026-12-01']);
        $image = DB::table('project_images')->insertGetId(['project_id' => $project, 'title' => 'Front', 'image_url' => '/assets/images/website/project-highway.jpg']);
        $this->deleteJson(self::API . "projects/{$project}", self::REASON)->assertStatus(409);
        $this->assertDatabaseHas('project_images', ['id' => $image]);

        $payment = $this->row('payments', ['payment_no' => 'PAY-0001', 'payment_date' => '2026-12-01', 'payment_method' => 'cash', 'amount' => 5]);
        DB::table('payment_allocations')->insert(['payment_id' => $payment, 'target_type' => 'construction_expense', 'target_id' => $expense, 'amount' => 5]);
        $this->deleteJson(self::API . "construction-expenses/{$expense}", self::REASON)->assertStatus(409);
        DB::table('payment_allocations')->delete();

        $this->deleteJson(self::API . "construction-expenses/{$expense}", self::REASON)->assertNoContent();
        $this->deleteJson(self::API . "projects/{$project}", self::REASON)->assertNoContent();
        $this->assertDatabaseMissing('projects', ['id' => $project]);
        $this->assertDatabaseMissing('project_images', ['id' => $image]);
        $this->assertContains(['label' => 'Project Images', 'count' => 1], $this->getJson('/api/v1/system/trash')->assertJsonPath('data.0.record_name', 'Tower')->json('data.0.parts'));
        $this->deleteJson(self::API . "customers/{$customer}", self::REASON)->assertNoContent();
    }

    public function test_users_and_roles_follow_the_same_rule_and_no_password_is_kept(): void
    {
        $role = Role::create(['name' => 'Storekeeper', 'guard_name' => 'web']);
        $user = User::factory()->create(['company_id' => $this->company->id, 'status' => 'active', 'user_type' => 'admin']);
        $user->assignRole($role);
        $this->deleteJson("/api/v1/roles/{$role->id}", self::REASON)->assertStatus(409);

        $this->deleteJson("/api/v1/users/{$user->id}", self::REASON)->assertNoContent();
        $this->assertDatabaseMissing('users', ['id' => $user->id]);
        $this->deleteJson("/api/v1/roles/{$role->id}", self::REASON)->assertNoContent();
        $this->assertDatabaseMissing('roles', ['id' => $role->id]);
        $this->assertStringNotContainsString('password', DB::table('deleted_records')->where('module', 'users')->value('data'));

        // Someone who has done work in the system stays, so the work keeps their name.
        $worker = User::factory()->create(['company_id' => $this->company->id, 'status' => 'active', 'user_type' => 'admin']);
        DB::table('audit_logs')->insert(['company_id' => $this->company->id, 'user_id' => $worker->id, 'event' => 'created', 'auditable_type' => 'projects', 'auditable_id' => 1, 'created_at' => now()]);
        $this->deleteJson("/api/v1/users/{$worker->id}", self::REASON)->assertStatus(409);
        $this->assertDatabaseHas('users', ['id' => $worker->id]);
    }

    private function row(string $table, array $values): int
    {
        return DB::table($table)->insertGetId($values + ['company_id' => $this->company->id, 'created_at' => now(), 'updated_at' => now()]);
    }

    private function signIn(array $permissions): void
    {
        foreach ($permissions as $permission) {
            Permission::findOrCreate($permission, 'web');
        }
        $user = User::factory()->create(['company_id' => $this->company->id, 'status' => 'active', 'user_type' => 'admin']);
        $user->givePermissionTo($permissions);
        Sanctum::actingAs($user);
    }
}
