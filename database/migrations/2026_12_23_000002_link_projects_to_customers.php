<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('customers', function (Blueprint $table) {
            $table->string('contact_phone', 40)->nullable()->after('contact_name');
            $table->date('register_date')->nullable()->after('contact_phone');
        });
        DB::table('customers')->update(['register_date' => DB::raw('DATE(created_at)')]);

        // projects.client_name stays as a copy of the customer's name for search and reports.
        Schema::table('projects', function (Blueprint $table) {
            $table->foreignId('customer_id')->nullable()->after('client_name')->constrained()->nullOnDelete();
        });

        // Client names typed on existing projects become customers, so those projects stay linked.
        $clients = DB::table('projects')->whereNotNull('client_name')->where('client_name', '<>', '')
            ->groupBy('company_id', 'client_name')
            ->get(['company_id', 'client_name', DB::raw('DATE(MIN(created_at)) as first_used')]);
        foreach ($clients as $client) {
            $customerId = DB::table('customers')->where('company_id', $client->company_id)
                ->where('name', $client->client_name)->whereNull('deleted_at')->value('id');
            if (! $customerId) {
                $last = (int) DB::table('customers')->where('company_id', $client->company_id)
                    ->where('customer_code', 'regexp', '^CUS-[0-9]{1,9}$')
                    ->max(DB::raw('CAST(SUBSTRING(customer_code, 5) AS UNSIGNED)'));
                $customerId = DB::table('customers')->insertGetId([
                    'company_id' => $client->company_id,
                    'customer_code' => sprintf('CUS-%04d', $last + 1),
                    'name' => $client->client_name,
                    'register_date' => $client->first_used ?? now()->toDateString(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
            DB::table('projects')->where('company_id', $client->company_id)
                ->where('client_name', $client->client_name)->update(['customer_id' => $customerId]);
        }
    }

    public function down(): void
    {
        Schema::table('projects', function (Blueprint $table) {
            $table->dropConstrainedForeignId('customer_id');
        });
        Schema::table('customers', function (Blueprint $table) {
            $table->dropColumn(['contact_phone', 'register_date']);
        });
    }
};
