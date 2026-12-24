<?php

namespace Tests\Feature;

use App\Models\Company;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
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

    public function test_an_account_needs_a_username_or_an_email_but_not_both(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();
        $company = Company::create(['name' => 'Accounts Co', 'code' => 'ACCOUNTS']);
        $admin = User::factory()->create(['company_id' => $company->id, 'username' => null]);
        foreach (['view users', 'create users', 'edit users'] as $name) {
            $admin->givePermissionTo(Permission::findOrCreate($name, 'web'));
        }
        Sanctum::actingAs($admin->fresh());
        $role = Role::findOrCreate('clerk', 'web')->id;
        $new = ['name' => 'Someone', 'role_id' => $role, 'password' => 'Only-For-Tests-1', 'password_confirmation' => 'Only-For-Tests-1'];

        $this->patchJson("/api/v1/users/{$admin->id}", ['name' => 'Renamed', 'email' => $admin->email, 'username' => ''])->assertOk();
        $this->assertNull($admin->fresh()->username);
        $this->postJson('/api/v1/users', $new + ['email' => 'only@example.test', 'username' => ''])->assertCreated();
        $this->postJson('/api/v1/users', $new + ['email' => '', 'username' => 'only.name'])->assertCreated()->assertJsonPath('data.email', 'only.name@users.invalid');
        $this->postJson('/api/v1/users', $new + ['email' => '', 'username' => ''])->assertStatus(422);
        $this->postJson('/api/v1/users', $new + ['email' => '', 'username' => 'Bad Name'])->assertStatus(422)->assertJsonValidationErrors('username');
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

    public function test_last_seen_is_saved_at_most_once_a_minute(): void
    {
        $company = Company::create(['name' => 'Seen Test', 'code' => 'SEEN-TEST']);
        $user = User::factory()->create(['status' => 'active']);
        $user->forceFill(['company_id' => $company->id])->save();
        $user->givePermissionTo(Permission::findOrCreate('view users', 'web'));
        $this->assertNull($user->fresh()->last_seen);

        $visit = function () use ($user) {
            Sanctum::actingAs($user->fresh());

            return $this->getJson('/api/v1/users')->assertOk()->json('data.0.last_seen');
        };

        $this->travelTo(now()->startOfMinute());
        $first = $visit();
        $this->assertNotNull($first);
        $this->travel(30)->seconds();
        $this->assertSame($first, $visit());
        $this->travel(2)->minutes();
        $this->assertNotSame($first, $visit());
    }
}
