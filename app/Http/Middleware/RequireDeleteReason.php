<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

/** Every delete must say why, on the web and on any other app that uses the API. */
class RequireDeleteReason
{
    public function handle(Request $request, Closure $next)
    {
        if ($request->isMethod('DELETE')) {
            $request->validate(
                ['reason' => ['required', 'string', 'min:20', 'max:2000']],
                [
                    'reason.required' => 'Please type the reason for deleting this.',
                    'reason.min' => 'Please explain the reason in at least 20 characters.',
                ],
            );
        }

        return $next($request);
    }
}
