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

class ProjectEngineersTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/';

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Engineers Co', 'code' => 'ENG-TEST']);
        $this->signIn($this->company, ['view projects', 'create projects', 'edit projects']);
    }

    public function test_project_district_must_be_a_known_district_with_a_flag(): void
    {
        $districts = $this->getJson(self::API . 'districts')->assertOk()->assertJsonCount(24, 'data')->json('data');
        foreach ($districts as $district) {
            $this->assertFileExists(public_path($district['flag']));
        }

        $this->postJson(self::API . 'projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge', 'district' => 'Xamar Weyne'])->assertCreated()->assertJsonPath('data.district', 'Xamar Weyne');
        $this->postJson(self::API . 'projects', ['building_type' => 'Dabaq', 'floors' => 1, 'name' => 'Road'])->assertCreated();
        $this->postJson(self::API . 'projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Wrong', 'district' => 'Atlantis'])->assertStatus(422)->assertJsonValidationErrors('district');
        $this->getJson(self::API . 'projects?search=Weyne')->assertOk()->assertJsonPath('total', 1);
    }

    public function test_engineers_can_be_added_changed_and_removed(): void
    {
        $url = self::API . "projects/{$this->project()}/engineers";
        $ahmed = $this->employee('Ahmed');
        $this->employee('Inactive', ['status' => 'inactive']);
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data.engineers')->assertJsonCount(1, 'data.available')->assertJsonPath('data.available.0.id', $ahmed);

        $id = $this->postJson($url, ['employee_id' => $ahmed, 'role' => 'Site engineer'])->assertCreated()->json('data.id');
        $this->postJson($url, ['employee_id' => $ahmed])->assertStatus(422)->assertJsonValidationErrors('employee_id');
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data.available')
            ->assertJsonPath('data.engineers.0.id', $id)->assertJsonPath('data.engineers.0.name', 'Ahmed Ali')
            ->assertJsonPath('data.engineers.0.assigned_date', now()->toDateString())->assertJsonPath('data.engineers.0.who_action', 'assigned');

        $this->patchJson(self::API . "project-engineers/{$id}", ['role' => null, 'assigned_date' => '2026-01-02'])->assertOk()->assertJsonPath('data.assigned_date', '2026-01-02');
        $this->deleteJson(self::API . "project-engineers/{$id}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data.engineers')->assertJsonCount(1, 'data.available');
    }

    public function test_engineers_are_company_scoped_and_need_edit_permission(): void
    {
        $url = self::API . "projects/{$this->project()}/engineers";
        $ahmed = $this->employee('Ahmed');
        $id = $this->postJson($url, ['employee_id' => $ahmed])->assertCreated()->json('data.id');

        $other = Company::create(['name' => 'Other', 'code' => 'ENG-OTHER']);
        $this->postJson($url, ['employee_id' => $this->employee('Foreign', ['company_id' => $other->id])])->assertStatus(422);

        $this->signIn($this->company, ['view projects']);
        $this->getJson($url)->assertOk()->assertJsonCount(1, 'data.engineers')->assertJsonCount(0, 'data.available');
        $this->postJson($url, ['employee_id' => $ahmed])->assertForbidden();

        $this->signIn($other, ['view projects', 'edit projects']);
        $this->getJson($url)->assertNotFound();
        $this->patchJson(self::API . "project-engineers/{$id}", ['role' => 'x'])->assertNotFound();
        $this->deleteJson(self::API . "project-engineers/{$id}", ['reason' => 'Entered twice by mistake'])->assertNotFound();
    }

    private function project(): int
    {
        return $this->postJson(self::API . 'projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])->assertCreated()->json('data.id');
    }

    private function employee(string $name, array $extra = []): int
    {
        return DB::table('employees')->insertGetId($extra + [
            'company_id' => $this->company->id, 'employee_no' => "T-{$name}", 'first_name' => $name, 'last_name' => 'Ali', 'status' => 'active',
        ]);
    }

    private function signIn(Company $company, array $permissions): void
    {
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $company->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);
    }
}
