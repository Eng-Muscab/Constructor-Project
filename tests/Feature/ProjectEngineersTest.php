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

    public function test_engineers_are_registered_by_name_and_phone_and_are_not_employees(): void
    {
        $url = self::API . "projects/{$this->project()}/engineers";
        DB::table('employees')->insert(['company_id' => $this->company->id, 'employee_no' => 'T-1', 'first_name' => 'Office', 'last_name' => 'Cleaner', 'status' => 'active']);
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data.engineers')->assertJsonCount(0, 'data.available');
        $this->freezeSecond();

        $this->postJson($url, [])->assertUnprocessable()->assertJsonValidationErrors(['name', 'phone']);
        $this->postJson($url, ['name' => 'Ahmed Ali', 'phone' => '-061'])->assertUnprocessable()->assertJsonValidationErrors(['phone']);
        $id = $this->postJson($url, ['name' => ' Ahmed Ali ', 'phone' => '061 5000000'])->assertCreated()->json('data.id');
        $this->getJson($url)->assertOk()->assertJsonPath('data.engineers.0.name', 'Ahmed Ali')
            ->assertJsonPath('data.engineers.0.created_at', now()->toDateTimeString())->assertJsonPath('data.engineers.0.who_action', 'assigned');
        $this->assertSame(1, DB::table('employees')->count());
        // The same phone is the same person.
        $this->postJson($url, ['name' => 'Ahmed A.', 'phone' => '0615000000'])->assertUnprocessable()
            ->assertJsonPath('errors.phone.0', 'Ahmed Ali is already registered with this phone number.');

        // A new name or phone also changes on the work already entered.
        $engineer = DB::table('project_engineers')->where('id', $id)->value('engineer_id');
        $section = DB::table('project_sections')->insertGetId(['company_id' => $this->company->id, 'project_id' => DB::table('project_engineers')->value('project_id'), 'code' => 'structural', 'name' => 'Structural', 'budget_percent' => 40, 'sort_order' => 1]);
        $line = DB::table('project_items')->insertGetId(['project_section_id' => $section, 'type' => 'labour', 'name' => 'Ahmed Ali', 'worker_name' => 'Ahmed Ali', 'worker_phone' => '061 5000000', 'engineer_id' => $engineer]);
        $this->patchJson(self::API . "project-engineers/{$id}", ['name' => 'Ahmed Cali', 'phone' => '0616'])->assertOk();
        $this->assertDatabaseHas('project_items', ['id' => $line, 'name' => 'Ahmed Cali', 'worker_name' => 'Ahmed Cali', 'worker_phone' => '0616']);

        // Removing keeps someone who has work; without work or another project they are deleted.
        $reason = ['reason' => 'Entered twice by mistake'];
        $this->deleteJson(self::API . "project-engineers/{$id}", $reason)->assertNoContent();
        $this->getJson($url)->assertOk()->assertJsonCount(0, 'data.engineers')->assertJsonPath('data.available.0.name', 'Ahmed Cali');
        $id = $this->postJson($url, ['engineer_id' => $engineer])->assertCreated()->json('data.id');
        $this->postJson($url, ['engineer_id' => $engineer])->assertUnprocessable()->assertJsonValidationErrors(['engineer_id']);
        DB::table('project_items')->delete();
        $this->deleteJson(self::API . "project-engineers/{$id}", $reason)->assertNoContent();
        $this->assertSame(0, DB::table('engineers')->count());
        $this->assertDatabaseHas('deleted_records', ['module' => 'engineers', 'record_name' => 'Ahmed Cali']);
    }

    public function test_engineers_are_company_scoped_and_need_edit_permission(): void
    {
        $url = self::API . "projects/{$this->project()}/engineers";
        $ahmed = ['name' => 'Ahmed Ali', 'phone' => '0615000000'];
        $id = $this->postJson($url, $ahmed)->assertCreated()->json('data.id');

        $other = Company::create(['name' => 'Other', 'code' => 'ENG-OTHER']);
        $this->postJson($url, ['engineer_id' => DB::table('engineers')->insertGetId(['company_id' => $other->id, 'name' => 'Foreign', 'phone' => '0619'])])->assertStatus(422);

        $this->signIn($this->company, ['view projects']);
        $this->getJson($url)->assertOk()->assertJsonCount(1, 'data.engineers')->assertJsonCount(0, 'data.available');
        $this->postJson($url, $ahmed)->assertForbidden();

        $this->signIn($other, ['view projects', 'edit projects']);
        $this->getJson($url)->assertNotFound();
        $this->patchJson(self::API . "project-engineers/{$id}", ['name' => 'x'])->assertNotFound();
        $this->deleteJson(self::API . "project-engineers/{$id}", ['reason' => 'Entered twice by mistake'])->assertNotFound();
    }

    private function project(): int
    {
        return $this->postJson(self::API . 'projects', ['building_type' => 'Sar', 'floors' => 3, 'name' => 'Bridge'])->assertCreated()->json('data.id');
    }

    private function signIn(Company $company, array $permissions): void
    {
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $company->id])->save();
        $user->givePermissionTo(array_map(fn ($name) => Permission::findOrCreate($name, 'web'), $permissions));
        Sanctum::actingAs($user);
    }
}
