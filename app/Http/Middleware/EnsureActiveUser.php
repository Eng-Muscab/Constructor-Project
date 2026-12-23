<?php

namespace App\Http\Middleware;

use App\Enums\UserStatus;
use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/** Deny every protected request once an administrator has deactivated or suspended the account. */
class EnsureActiveUser
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (! $user || $user->status === UserStatus::ACTIVE) {
            if ($user) {
                $this->rememberLastSeen($user);
            }

            return $next($request);
        }

        $request->user()->currentAccessToken()?->delete();

        return response()->json([
            'success' => false,
            'code' => 'account_inactive',
            'message' => 'This account has been deactivated. Please contact your organization administrator.',
        ], 403);
    }

    /** Written at most once a minute. Skipped until the database update that adds the column has run. */
    private function rememberLastSeen(User $user): void
    {
        if (! array_key_exists('last_seen', $user->getAttributes()) || $user->last_seen?->gt(now()->subMinute())) {
            return;
        }

        DB::table('users')->where('id', $user->id)->update(['last_seen' => now()]);
    }
}
