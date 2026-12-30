<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class RevenueTest extends TestCase
{
    use RefreshDatabase;

    private const API = '/api/v1/construction/revenues';

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Revenue Co', 'code' => 'REV-TEST']);
    }

    public function test_revenue_is_recorded_for_a_project(): void
    {
        $this->signIn(['view revenues', 'create revenues', 'edit revenues', 'delete revenues']);
        $project = $this->project($this->company, 'SOS');
        $method = DB::table('payment_methods')->insertGetId(['company_id' => $this->company->id, 'code' => 'PMT-1', 'name' => 'Waafi', 'method_type' => 'mobile']);

        $this->postJson(self::API, [])->assertUnprocessable()->assertJsonValidationErrors(['project_id', 'amount', 'payment_method_id']);
        $this->postJson(self::API, ['project_id' => $project, 'amount' => 0])->assertUnprocessable()->assertJsonValidationErrors(['amount']);

        $row = $this->postJson(self::API, ['project_id' => $project, 'amount' => 250.5, 'payment_method_id' => $method])->assertCreated()->json('data');
        $this->assertSame(['REC-0001', 'SOS', 'Hodan Trading', \App\Support\WorkWeek::today()], [$row['revenue_no'], $row['currency_code'], $row['client_name'], substr($row['revenue_date'], 0, 10)]);

        $this->patchJson(self::API . "/{$row['id']}", ['amount' => 300])->assertOk()->assertJsonPath('data.currency_code', 'SOS')->assertJsonPath('data.revenue_no', 'REC-0001');
        $this->getJson(self::API)->assertOk()->assertJsonPath('total', 1);
        // A delete must say why.
        $this->deleteJson(self::API . "/{$row['id']}")->assertUnprocessable()->assertJsonValidationErrors('reason');
        $this->deleteJson(self::API . "/{$row['id']}", ['reason' => 'too short'])->assertUnprocessable();
        $this->deleteJson(self::API . "/{$row['id']}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->getJson(self::API)->assertOk()->assertJsonPath('total', 0);
    }

    public function test_revenue_needs_permission_and_a_project_of_the_same_company(): void
    {
        $other = $this->project(Company::create(['name' => 'Other', 'code' => 'REV-OTHER']), 'USD');

        $this->signIn(['view revenues']);
        $this->postJson(self::API, ['project_id' => $other, 'amount' => 10])->assertForbidden();
        $this->signIn(['create revenues']);
        $this->getJson(self::API)->assertForbidden();
        $this->postJson(self::API, ['project_id' => $other, 'amount' => 10])->assertUnprocessable();
    }

    private function signIn(array $permissions): void
    {
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $this->company->id])->save();
        // The migration itself creates these permissions.
        $user->givePermissionTo($permissions);
        Sanctum::actingAs($user);
    }

    private function project(Company $company, string $currency): int
    {
        return DB::table('projects')->insertGetId([
            'company_id' => $company->id, 'reference' => 'P1', 'name' => 'Bridge', 'client_name' => 'Hodan Trading',
            'currency_code' => $currency, 'status' => 'active', 'created_at' => now(), 'updated_at' => now(),
        ]);
    }
}
