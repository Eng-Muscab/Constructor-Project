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

class ConstructionCustomersTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function test_customer_permissions_are_available_after_migration(): void
    {
        foreach (['view customers', 'create customers', 'edit customers', 'delete customers'] as $permission) {
            $this->assertDatabaseHas('permissions', [
                'name' => $permission,
                'guard_name' => 'web',
            ]);
        }
    }

    public function test_customers_are_company_scoped_and_can_be_created_with_permission(): void
    {
        $company = Company::create(['name' => 'Somali Construction', 'code' => 'SOMALI-TEST']);
        $otherCompany = Company::create(['name' => 'Other Construction', 'code' => 'OTHER-TEST']);

        $user = User::factory()->create(['status' => 'active', 'user_type' => 'admin']);
        $user->forceFill(['company_id' => $company->id])->save();
        $user->givePermissionTo([
            Permission::findOrCreate('view customers', 'web'),
            Permission::findOrCreate('create customers', 'web'),
            Permission::findOrCreate('delete customers', 'web'),
            Permission::findOrCreate('view departments', 'web'),
            Permission::findOrCreate('create departments', 'web'),
            Permission::findOrCreate('delete departments', 'web'),
        ]);
        Sanctum::actingAs($user);

        $created = $this->postJson('/api/v1/construction/customers', [
            'customer_code' => 'MY-OWN-CODE',
            'customer_type' => 'company',
            'name' => 'Mogadishu Infrastructure Authority',
            'contact_name' => 'Ayaan Ahmed',
            'phone' => '+252 61 234 5678',
            'contact_phone' => '+252 61 000 0000',
        ])->assertCreated()->assertJsonPath('data.customer_code', 'CUS-0001')->json('data');

        DB::table('customers')->insert([
            'company_id' => $otherCompany->id,
            'customer_code' => 'CUS-OTHER',
            'name' => 'Other Company Customer',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->getJson('/api/v1/construction/customers')
            ->assertOk()
            ->assertJsonPath('total', 1)
            ->assertJsonPath('data.0.customer_code', 'CUS-0001');

        $person = ['name' => 'Hodan Ali', 'phone' => '061', 'contact_name' => 'Ali', 'contact_phone' => '062'];
        $this->postJson('/api/v1/construction/customers', $person)->assertJsonValidationErrors('customer_type');
        $this->postJson('/api/v1/construction/customers', $person + ['customer_type' => 'robot'])->assertJsonValidationErrors('customer_type');
        $personId = $this->postJson('/api/v1/construction/customers', $person + ['customer_type' => 'person'])->assertCreated()->json('data.id');
        $this->getJson('/api/v1/construction/customers?customer_type=person')
            ->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $personId);
        $this->getJson('/api/v1/construction/customers?customer_type=company')
            ->assertJsonPath('total', 1)->assertJsonPath('data.0.id', $created['id']);
        $this->deleteJson("/api/v1/construction/customers/{$personId}", ['reason' => 'Entered twice by mistake'])->assertNoContent();

        $this->deleteJson('/api/v1/construction/customers/' . $created['id'], ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->getJson('/api/v1/construction/customers')
            ->assertOk()
            ->assertJsonPath('total', 0);

        $department = $this->postJson('/api/v1/construction/departments', [
            'name' => 'Engineering',
            'is_active' => true,
        ])->assertCreated()->json('data');
        $this->deleteJson('/api/v1/construction/departments/' . $department['id'], ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->getJson('/api/v1/construction/departments')
            ->assertOk()
            ->assertJsonPath('total', 0);
    }
}
