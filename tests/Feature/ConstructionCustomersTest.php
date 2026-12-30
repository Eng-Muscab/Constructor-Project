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

    public function test_the_customers_table_shows_what_each_customer_still_has_to_pay(): void
    {
        $company = Company::create(['name' => 'Bosaso Builders', 'code' => 'BB']);
        $user = User::factory()->create(['company_id' => $company->id, 'status' => 'active']);
        $user->givePermissionTo('view customers');
        Sanctum::actingAs($user);
        $customer = fn (string $code) => DB::table('customers')->insertGetId(['company_id' => $company->id, 'customer_code' => $code, 'name' => $code, 'created_at' => now(), 'updated_at' => now()]);
        [$owes, $none] = [$customer('CUS-A'), $customer('CUS-B')];
        $project = fn (string $reference, float $contract, string $currency = 'USD', $deleted = null) => DB::table('projects')->insertGetId(['company_id' => $company->id, 'customer_id' => $owes, 'reference' => $reference, 'name' => $reference, 'contract_amount' => $contract, 'currency_code' => $currency, 'status' => 'active', 'deleted_at' => $deleted, 'created_at' => now(), 'updated_at' => now()]);
        $receipt = fn (int $projectId, float $amount, string $no, string $currency = 'USD', $deleted = null) => DB::table('revenues')->insert(['company_id' => $company->id, 'project_id' => $projectId, 'revenue_no' => $no, 'revenue_date' => '2026-12-01', 'amount' => $amount, 'currency_code' => $currency, 'deleted_at' => $deleted, 'created_at' => now(), 'updated_at' => now()]);
        $first = $project('P1', 1000);
        $receipt($first, 300.25, 'R1');
        $receipt($first, 100, 'R2');
        $receipt($first, 50, 'R3', 'USD', now());
        // Paid too much on one project does not lower what is owed on another; other money and deleted projects are left out.
        $receipt($project('P2', 200), 500, 'R4');
        $receipt($project('P3', 400), 70, 'R5', 'EUR');
        $project('P4', 9000, 'USD', now());
        $project('P5', 80, 'EUR');

        // Money is only for those who may see the receipts.
        $this->assertArrayNotHasKey('balances', $this->getJson('/api/v1/construction/customers')->assertOk()->json('data.0'));
        $user->givePermissionTo('view revenues');
        $rows = collect($this->getJson('/api/v1/construction/customers')->assertOk()->json('data'))->keyBy('id');
        $this->assertEquals([['currency_code' => 'EUR', 'balance' => 80], ['currency_code' => 'USD', 'balance' => 999.75]], $rows[$owes]['balances']);
        $this->assertSame([], $rows[$none]['balances']);
        // The customer's own page says the same.
        $totals = collect($this->getJson("/api/v1/construction/customers/{$owes}/details")->assertOk()->json('data.totals'))->sortBy('currency_code')->map(fn ($total) => collect($total)->only(['currency_code', 'balance'])->all())->values()->all();
        $this->assertEquals($rows[$owes]['balances'], $totals);
    }
}
