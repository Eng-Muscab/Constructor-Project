<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\PermissionRegistrar;
use Tests\TestCase;

class UsersPresenceTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        app(PermissionRegistrar::class)->forgetCachedPermissions();
    }

    public function test_users_api_marks_recent_unexpired_tokens_online(): void
    {
        $company = Company::create(['name' => 'Presence Test', 'code' => 'PRESENCE-TEST']);
        $viewer = User::factory()->create(['status' => 'active', 'user_type' => 'admin']);
        $viewer->forceFill(['company_id' => $company->id])->save();
        $viewer->givePermissionTo(Permission::findOrCreate('view users', 'web'));

        $online = User::factory()->create(['status' => 'active']);
        $online->forceFill(['company_id' => $company->id])->save();
        $online->createToken('presence-test')->accessToken->forceFill([
            'last_used_at' => now()->subMinutes(3),
            'expires_at' => now()->addHour(),
        ])->save();

        $offline = User::factory()->create(['status' => 'active']);
        $offline->forceFill(['company_id' => $company->id])->save();
        $offline->createToken('presence-test')->accessToken->forceFill([
            'last_used_at' => now()->subMinutes(10),
            'expires_at' => now()->addHour(),
        ])->save();

        $expired = User::factory()->create(['status' => 'active']);
        $expired->forceFill(['company_id' => $company->id])->save();
        $expired->createToken('presence-test')->accessToken->forceFill([
            'last_used_at' => now()->subMinutes(2),
            'expires_at' => now()->subMinute(),
        ])->save();

        Sanctum::actingAs($viewer);
        $response = $this->getJson('/api/v1/users')->assertOk();
        $records = collect($response->json('data'))->keyBy('id');

        $this->assertSame(1, (int) $records[$online->id]['online_token_count']);
        $this->assertSame(0, (int) $records[$offline->id]['online_token_count']);
        $this->assertSame(0, (int) $records[$expired->id]['online_token_count']);
    }
}
