<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Customers saved before this column existed count as companies; the edit form can move them.
        Schema::table('customers', function (Blueprint $table) {
            $table->string('customer_type', 20)->default('company')->after('customer_code');
            $table->index(['company_id', 'customer_type']);
        });
    }

    public function down(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            // Added first: the company_id foreign key needs an index at all times.
            $table->index('company_id');
            $table->dropIndex(['company_id', 'customer_type']);
            $table->dropColumn('customer_type');
        });
    }
};
