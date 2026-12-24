<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class PaymentMethodTest extends TestCase
{
    use RefreshDatabase;

    private const METHODS = '/api/v1/construction/payment-methods';
    private const WAAFI = '/api/v1/construction/waafi-settings';
    private const ALL = ['view payment methods', 'create payment methods', 'edit payment methods', 'delete payment methods', 'view waafi settings', 'edit waafi settings'];

    private Company $company;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $this->company = Company::create(['name' => 'Payment Co', 'code' => 'PAY-TEST']);
    }

    public function test_payment_methods_can_be_managed(): void
    {
        $this->signIn(self::ALL);
        $this->postJson(self::METHODS, [])->assertUnprocessable()->assertJsonValidationErrors(['name', 'method_type']);
        $this->postJson(self::METHODS, ['name' => 'X', 'method_type' => 'gold'])->assertUnprocessable()->assertJsonValidationErrors(['method_type']);

        $id = $this->method('EVC Plus');
        $this->getJson(self::METHODS)->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.code', 'PMT-0001');
        $this->patchJson(self::METHODS . "/{$id}", ['is_active' => false])->assertOk();
        $this->deleteJson(self::METHODS . "/{$id}", ['reason' => 'Entered twice by mistake'])->assertNoContent();
        $this->getJson(self::METHODS)->assertOk()->assertJsonPath('total', 0);
    }

    public function test_waafi_is_complete_before_it_is_turned_on_and_hides_its_key(): void
    {
        $this->signIn(self::ALL);
        $this->getJson(self::WAAFI)->assertOk()->assertJsonPath('data.enabled', false)->assertJsonPath('data.has_api_key', false);

        $base = ['enabled' => true, 'environment' => 'sandbox', 'currency_code' => 'USD', 'country_code' => '252'];
        $this->putJson(self::WAAFI, $base)->assertUnprocessable()->assertJsonValidationErrors(['merchant_uid', 'api_user_id', 'api_key', 'payment_method_id']);
        $this->putJson(self::WAAFI, ['enabled' => false] + $base)->assertOk();

        $method = $this->method('Waafi');
        $full = $base + ['merchant_uid' => 'M1', 'api_user_id' => 'U1', 'payment_method_id' => $method];
        $this->putJson(self::WAAFI, $full)->assertUnprocessable()->assertJsonValidationErrors(['api_key']);
        $saved = $this->putJson(self::WAAFI, $full + ['api_key' => 'top-secret'])->assertOk()->assertJsonPath('data.has_api_key', true);
        $this->assertStringNotContainsString('top-secret', $saved->getContent());
        $this->putJson(self::WAAFI, $full)->assertOk()->assertJsonPath('data.has_api_key', true);

        $stored = DB::table('system_settings')->where('key', 'waafi.api_key')->value('value');
        $this->assertSame('top-secret', Crypt::decryptString($stored));
        $this->assertFalse(DB::table('audit_logs')->where('new_values', 'like', '%top-secret%')->exists());

        // The method that receives the money cannot disappear while Waafi is on.
        $this->deleteJson(self::METHODS . "/{$method}", ['reason' => 'Entered twice by mistake'])->assertConflict();
        $this->patchJson(self::METHODS . "/{$method}", ['is_active' => false])->assertConflict();
        $this->patchJson(self::METHODS . "/{$method}", ['name' => 'Waafi USD'])->assertOk();
    }

    public function test_waafi_needs_permission_and_a_method_of_the_same_company(): void
    {
        $this->signIn(['view payment methods']);
        $this->getJson(self::WAAFI)->assertForbidden();
        $this->signIn(['view waafi settings']);
        $this->putJson(self::WAAFI, [])->assertForbidden();

        $other = Company::create(['name' => 'Other', 'code' => 'PAY-OTHER']);
        $foreign = DB::table('payment_methods')->insertGetId(['company_id' => $other->id, 'code' => 'PMT-0001', 'name' => 'Theirs', 'method_type' => 'cash']);
        $this->signIn(self::ALL);
        $this->putJson(self::WAAFI, ['enabled' => false, 'environment' => 'sandbox', 'currency_code' => 'USD', 'country_code' => '252', 'payment_method_id' => $foreign])
            ->assertUnprocessable()->assertJsonValidationErrors(['payment_method_id']);
    }

    public function test_waafi_only_uses_its_own_address_and_can_be_tested(): void
    {
        Http::preventStrayRequests();
        Http::fakeSequence()->push('', 405)->push('', 500)->pushFailedConnection();
        $this->signIn(self::ALL);
        $base = ['enabled' => false, 'environment' => 'production', 'currency_code' => 'USD', 'country_code' => '252'];
        $this->putJson(self::WAAFI, $base + ['timeout_seconds' => 60, 'allow_partial' => true, 'channel' => null])->assertOk()
            ->assertJsonPath('data.endpoint', 'https://api.waafipay.net/asm')->assertJsonPath('data.timeout_seconds', 60)
            ->assertJsonPath('data.allow_partial', true)->assertJsonPath('data.channel', 'WEB');

        foreach (['http://api.waafipay.net/asm', 'https://evil.test/asm', 'https://api.waafipay.net.evil.test', 'https://waafipay.net@evil.test/', 'https://evilwaafipay.net/asm'] as $address) {
            $this->putJson(self::WAAFI, $base + ['endpoint' => $address])->assertUnprocessable()->assertJsonValidationErrors(['endpoint']);
            $this->postJson(self::WAAFI . '/test', ['endpoint' => $address])->assertUnprocessable();
        }
        $good = ['endpoint' => 'https://api.waafipay.net/asm'];
        $this->postJson(self::WAAFI . '/test', $good)->assertOk();
        $this->postJson(self::WAAFI . '/test', $good)->assertStatus(502);
        $this->postJson(self::WAAFI . '/test', $good)->assertStatus(502);
        Http::assertSent(fn ($request) => $request->method() === 'GET' && $request->body() === '');

        $this->signIn(['view waafi settings']);
        $this->postJson(self::WAAFI . '/test', $good)->assertForbidden();
    }

    public function test_waafi_transactions_are_filtered_and_stay_in_the_company(): void
    {
        $list = '/api/v1/construction/waafi-transactions';
        $other = Company::create(['name' => 'Other', 'code' => 'PAY-OTHER']);
        foreach ([[$this->company->id, 'W-1', 'approved', '2026-12-01'], [$this->company->id, 'W-2', 'failed', '2026-12-20'], [$other->id, 'W-3', 'approved', '2026-12-20']] as [$company, $reference, $status, $date]) {
            DB::table('waafi_transactions')->insert(['company_id' => $company, 'reference' => $reference, 'wallet' => '252615000000', 'amount' => 5, 'status' => $status, 'created_at' => $date]);
        }
        $this->signIn(['view payment methods']);
        $this->getJson($list)->assertForbidden();
        $this->signIn(['view waafi settings']);
        $this->getJson($list)->assertOk()->assertJsonPath('total', 2);
        $this->getJson("{$list}?status=approved")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.reference', 'W-1');
        $this->getJson("{$list}?date_from=2026-12-02&date_to=2026-12-20")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.reference', 'W-2');
        $this->getJson("{$list}?search=W-3")->assertOk()->assertJsonPath('total', 0);
    }

    public function test_lists_filter_by_dropdown_and_date(): void
    {
        foreach ($extra = ['view customers', 'view users', 'view logs'] as $permission) {
            \Spatie\Permission\Models\Permission::findOrCreate($permission, 'web');
        }
        $this->signIn([...self::ALL, ...$extra]);
        $this->method('EVC Plus');
        DB::table('payment_methods')->insert(['company_id' => $this->company->id, 'code' => 'OLD', 'name' => 'Till', 'method_type' => 'cash', 'is_active' => false, 'created_at' => '2026-01-05']);
        foreach (['method_type=cash' => 'Till', 'is_active=0' => 'Till', 'is_active=1' => 'EVC Plus', 'date_to=2026-01-05' => 'Till', 'date_from=2026-01-06' => 'EVC Plus'] as $filter => $name) {
            $this->getJson(self::METHODS . "?{$filter}")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.name', $name);
        }
        // Customers go by their register date, not by when the record was typed in.
        DB::table('customers')->insert(['company_id' => $this->company->id, 'customer_code' => 'C1', 'name' => 'Ali', 'register_date' => '2025-03-01', 'created_at' => now()]);
        $this->getJson('/api/v1/construction/customers?date_to=2025-03-01')->assertOk()->assertJsonPath('total', 1);
        $this->getJson('/api/v1/construction/customers?date_from=2025-03-02')->assertOk()->assertJsonPath('total', 0);
        $this->getJson(self::METHODS . '?date_from=nonsense')->assertUnprocessable();
        $me = auth()->id();
        $role = \Spatie\Permission\Models\Role::findOrCreate('Clerk', 'web');
        User::factory()->create(['name' => 'Clerk one'])->assignRole($role)->forceFill(['company_id' => $this->company->id, 'created_at' => '2026-02-01'])->save();
        $this->getJson("/api/v1/users?role_id={$role->id}")->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.name', 'Clerk one');
        $this->getJson('/api/v1/users?date_to=2026-02-01')->assertOk()->assertJsonPath('total', 1);

        $activity = '/api/v1/system/activity';
        $this->getJson($activity)->assertOk()->assertJsonPath('filters.events', ['created'])->assertJsonPath('filters.modules.0.value', 'payment_methods')->assertJsonPath('filters.users.0.value', $me);
        $this->getJson("{$activity}?module=payment_methods&user_id={$me}")->assertOk()->assertJsonPath('pagination.total', 1);
        $this->getJson("{$activity}?module=customers")->assertOk()->assertJsonPath('pagination.total', 0);

        foreach (array_keys(config('construction.resources')) as $resource) {
            $definition = config("construction.resources.{$resource}");
            foreach ([...($definition['filters'] ?? []), $definition['date'] ?? 'created_at'] as $column) {
                $this->assertTrue(\Illuminate\Support\Facades\Schema::hasColumn($definition['table'], $column), "{$resource}.{$column}");
            }
        }
    }

    private function method(string $name): int
    {
        return $this->postJson(self::METHODS, ['name' => $name, 'method_type' => 'mobile', 'account_number' => '615000000'])->assertCreated()->json('data.id');
    }

    private function signIn(array $permissions): void
    {
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $this->company->id])->save();
        // The migration itself creates these permissions.
        $user->givePermissionTo($permissions);
        Sanctum::actingAs($user);
    }
}
