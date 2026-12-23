<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Photos of employees, customers, suppliers and materials. Projects have their own project_images table. */
    public function up(): void
    {
        Schema::create('record_images', function (Blueprint $table) {
            $table->id();
            $table->foreignId('company_id')->constrained()->cascadeOnDelete();
            $table->string('resource', 40);
            $table->unsignedBigInteger('record_id');
            $table->foreignId('uploaded_by')->nullable()->constrained('users')->nullOnDelete();
            $table->string('title', 180);
            $table->string('image_url', 500);
            $table->timestamps();
            $table->index(['resource', 'record_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('record_images');
    }
};
