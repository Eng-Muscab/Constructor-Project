<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureJsonResponse
{
    /**
     * Handle an incoming request.
     *
     * @param  \Closure(\Illuminate\Http\Request): (\Symfony\Component\HttpFoundation\Response)  $next
     */
    public function handle(Request $request, Closure $next): Response
    {
        // Force JSON requests for API routes, but allow multipart/form-data for file uploads
        if ($request->is('api/*')) {
            $request->headers->set('Accept', 'application/json');

            // A form keeps its own type even without a file in it (e.g. an invoice row edited without a new file);
            // calling it JSON would throw its fields away.
            $isForm = str_contains((string) $request->headers->get('Content-Type'), 'multipart/form-data')
                || str_contains((string) $request->headers->get('Content-Type'), 'application/x-www-form-urlencoded');
            if (empty($request->allFiles()) && ! $isForm) {
                $request->headers->set('Content-Type', 'application/json');
            }

            // Ensure the request expects JSON
            $request->server->set('HTTP_ACCEPT', 'application/json');
        }

        $response = $next($request);

        // Ensure JSON content type for API responses
        if ($request->is('api/*')) {
            $response->headers->set('Content-Type', 'application/json');
        }

        return $response;
    }
}
