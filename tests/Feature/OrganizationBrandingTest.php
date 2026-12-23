<?php

namespace Tests\Feature;

use App\Models\Organization;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Tests\TestCase;

class OrganizationBrandingTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_branding_uses_the_organization_without_exposing_contact_details(): void
    {
        Organization::create([
            'name' => 'Construction Organization',
            'tagline' => 'Project Management',
            'email' => 'private@example.test',
            'brand_colors' => [
                'primary' => '#123456',
                'secondary' => '#234567',
                'sidebar_active_bg' => '#345678',
                'sidebar_active_text' => '#456789',
            ],
        ]);
        $this->getJson('/api/v1/organizations/branding')
            ->assertOk()
            ->assertJsonPath('data.name', 'Construction Organization')
            ->assertJsonPath('data.tagline', 'Project Management')
            ->assertJsonPath('data.brand_colors.primary', '#123456')
            ->assertJsonMissingPath('data.email');
    }

    public function test_the_organization_name_is_optional(): void
    {
        Organization::create(['name' => 'Construction Organization']);
        Sanctum::actingAs(tap(User::factory()->create(['status' => 'active']))->givePermissionTo(Permission::findOrCreate('edit organizations', 'web')));

        $this->postJson('/api/v1/organizations/profile', ['name' => '', 'tagline' => 'Builders'])->assertOk()->assertJsonPath('data.name', null);
        $this->getJson('/api/v1/organizations/branding')->assertOk()
            ->assertJsonPath('data.name', null)->assertJsonPath('data.tagline', 'Builders');
    }
}
