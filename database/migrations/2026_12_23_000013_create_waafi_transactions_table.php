<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Every payment attempt through the WAAFI gateway, successful or not. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('waafi_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->restrictOnDelete();
            $table->string('reference', 60);
            $table->string('invoice_no', 60)->nullable();
            $table->string('wallet', 30);
            $table->decimal('amount', 18, 2);
            $table->string('currency_code', 3)->default('USD');
            $table->string('status', 20)->default('pending');
            $table->string('provider_id', 100)->nullable();
            $table->timestamps();
            $table->unique(['company_id', 'reference']);
            $table->index(['company_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('waafi_transactions');
    }
};
