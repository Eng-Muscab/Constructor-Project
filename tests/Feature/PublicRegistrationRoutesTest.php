<?php

namespace Tests\Feature;

use Tests\TestCase;

class PublicRegistrationRoutesTest extends TestCase
{
    public function test_public_self_registration_endpoints_are_not_exposed(): void
    {
        $this->postJson('/api/v1/auth/register')->assertNotFound();
        $this->postJson('/api/v1/auth/verify')->assertNotFound();
        $this->postJson('/api/v1/auth/resend-verification')->assertNotFound();
    }
}
