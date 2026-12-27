<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class DatabaseUpdatesTest extends TestCase
{
    use RefreshDatabase;

    /** Safe to run twice: it only adds what is missing. */
    private const LAST = '2026_12_27_000011_open_materials_list';

    public function test_an_administrator_runs_pending_updates_after_typing_migrate(): void
    {
        Sanctum::actingAs(User::factory()->create(['status' => 'active']));
        $this->getJson('/api/v1/system/status')->assertOk()->assertJsonPath('data.can_update', false);
        $this->postJson('/api/v1/system/migrate', ['confirm' => 'MIGRATE'])->assertForbidden();
        $this->postJson('/api/v1/system/clear-cache')->assertForbidden();

        $admin = User::factory()->create(['status' => 'active']);
        $admin->givePermissionTo(Permission::findOrCreate('manage settings', 'web'));
        Sanctum::actingAs($admin);
        $ran = DB::table('migrations')->count();
        $this->getJson('/api/v1/system/status')->assertOk()->assertJsonPath('data.pending_migrations', [])
            ->assertJsonPath('data.ran_count', $ran)->assertJsonPath('data.ui_migrate', true)->assertJsonPath('data.can_update', true);

        DB::table('migrations')->where('migration', self::LAST)->delete();
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.pending_migrations', [self::LAST]);
        foreach ([[], ['confirm' => 'migrate'], ['confirm' => 'yes']] as $wrong) {
            $this->postJson('/api/v1/system/migrate', $wrong)->assertUnprocessable()->assertJsonValidationErrors(['confirm']);
        }
        config(['app.ui_migrate' => false]);
        $this->getJson('/api/v1/system/status')->assertJsonPath('data.can_update', false);
        $this->postJson('/api/v1/system/migrate', ['confirm' => 'MIGRATE'])->assertForbidden();
        config(['app.ui_migrate' => true]);
        $this->assertSame($ran - 1, DB::table('migrations')->count());

        $this->postJson('/api/v1/system/migrate', ['confirm' => 'MIGRATE'])->assertOk()->assertJsonPath('data.ran', [self::LAST]);
        $this->assertSame($ran, DB::table('migrations')->count());
        $this->postJson('/api/v1/system/migrate', ['confirm' => 'MIGRATE'])->assertOk()->assertJsonPath('data.ran', []);
        $this->assertSame(1, DB::table('activity_log')->where('description', 'Database updated')->where('causer_id', $admin->id)->count());
        $this->postJson('/api/v1/system/clear-cache')->assertOk();
    }
}
