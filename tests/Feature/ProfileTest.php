<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class ProfileTest extends TestCase
{
    use RefreshDatabase;

    public function test_authenticated_user_can_remove_their_profile_picture(): void
    {
        $user = User::factory()->create([
            'profile_image' => 'https://example.test/profile.png',
            'status' => 'active',
        ]);
        Sanctum::actingAs($user);

        $this->deleteJson('/api/v1/auth/profile-picture')
            ->assertOk()
            ->assertJson(['success' => true, 'profile_image' => null]);

        $this->assertDatabaseHas('users', [
            'id' => $user->id,
            'profile_image' => null,
        ]);
    }
}
