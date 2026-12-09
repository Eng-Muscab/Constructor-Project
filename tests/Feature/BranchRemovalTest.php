<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class BranchRemovalTest extends TestCase
{
    use RefreshDatabase;

    public function test_branch_tables_columns_and_api_are_removed(): void
    {
        $this->assertFalse(Schema::hasTable('branches'));
        $this->assertFalse(Schema::hasTable('user_branch'));
        $this->assertFalse(Schema::hasTable('addresses'));
        $this->assertFalse(Schema::hasTable('transfers'));
        $this->assertFalse(Schema::hasColumn('users', 'branch_id'));
        $this->assertFalse(Schema::hasColumn('activity_log', 'branch_id'));
        $this->assertFalse(Schema::hasColumn('expense_categories', 'branch_id'));

        $this->getJson('/api/v1/branches')->assertNotFound();
    }
}
