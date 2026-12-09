<?php

namespace Tests\Feature;

use App\Models\Organization;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class OrganizationBrandingTest extends TestCase
{
    use RefreshDatabase;

    public function test_public_branding_uses_the_organization_without_exposing_contact_details(): void
    {
        Organization::create([
            'name' => 'Construction Organization',
            'tagline' => 'Project Management',
            'brand_display_mode' => 'logo',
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
            ->assertJsonPath('data.brand_display_mode', 'logo')
            ->assertJsonPath('data.brand_colors.primary', '#123456')
            ->assertJsonMissingPath('data.email');
    }
}
