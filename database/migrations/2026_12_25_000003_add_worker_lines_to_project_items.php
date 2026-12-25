<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Faryamo and Feyrole are paid per square metre to the worker who does each floor.
 * A worker line (type "labour") sits under a floor: who did it, their phone, the m² (quantity), the price per m²
 * and whether they were paid. Its planned amount is m² × price.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->string('worker_name', 180)->nullable()->after('name');
            $table->string('worker_phone', 40)->nullable()->after('worker_name');
            $table->decimal('unit_price', 18, 2)->nullable()->after('unit');
            $table->string('payment_status', 20)->nullable()->after('progress');
        });
    }

    public function down(): void
    {
        Schema::table('project_items', function (Blueprint $table) {
            $table->dropColumn(['worker_name', 'worker_phone', 'unit_price', 'payment_status']);
        });
    }
};
