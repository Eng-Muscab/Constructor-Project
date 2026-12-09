<?php

use Illuminate\Database\Migrations\Migration;
return new class extends Migration {
    public function up(): void
    {
        // Legacy resource permissions were retired; construction permissions are
        // provisioned by ConstructionSeeder.
    }

    public function down(): void
    {
    }
};
