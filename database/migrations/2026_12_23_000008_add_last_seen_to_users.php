<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->timestamp('last_seen')->nullable()->after('last_login_at'));

        // Start from what is already known: the last login, or later activity of a current session.
        DB::table('users')->whereNotNull('last_login_at')->update(['last_seen' => DB::raw('last_login_at')]);
        DB::table('personal_access_tokens')->where('tokenable_type', 'App\\Models\\User')->whereNotNull('last_used_at')
            ->groupBy('tokenable_id')->selectRaw('tokenable_id, MAX(last_used_at) as seen')->get()
            ->each(fn ($token) => DB::table('users')->where('id', $token->tokenable_id)
                ->where(fn ($query) => $query->whereNull('last_seen')->orWhere('last_seen', '<', $token->seen))
                ->update(['last_seen' => $token->seen]));
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('last_seen'));
    }
};
