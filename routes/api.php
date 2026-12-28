<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/ping', function () {
    return response()->json([
        'message' => 'API is working ✅',
        'time' => now(),
    ]);
});

// API Version 1 Routes
Route::prefix('v1')->group(function () {
    // Auth routes
    Route::prefix('auth')->group(base_path('routes/api/v1/auth.php'));

    // Settings routes
    Route::prefix('settings')->group(base_path('routes/api/v1/settings.php'));

    // Users routes
    Route::prefix('users')->group(base_path('routes/api/v1/users.php'));

    // Roles routes
    Route::prefix('roles')->group(base_path('routes/api/v1/roles.php'));

    // Database version check / one-click update
    Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])->get('/system/status', [\App\Http\Controllers\Api\SystemController::class, 'status']);
    Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])->get('/system/migrations', [\App\Http\Controllers\Api\SystemController::class, 'history']);
    Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])->post('/system/migrate', [\App\Http\Controllers\Api\SystemController::class, 'migrate']);
    Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])->post('/system/clear-cache', [\App\Http\Controllers\Api\SystemController::class, 'clearCache'])->middleware('throttle:10,1');
    Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])
        ->prefix('system')
        ->group(function () {
            Route::get('/activity', [\App\Http\Controllers\Api\SystemOperationsController::class, 'activity'])
                ->middleware('permission:view logs');
            Route::get('/trash', [\App\Http\Controllers\Api\SystemOperationsController::class, 'trash'])
                ->middleware('permission:view trash items');
        });

    // Construction ERP resources and transactional workflows.
    Route::prefix('construction')->group(base_path('routes/api/v1/construction.php'));

    // Organizations routes
    Route::prefix('organizations')->group(base_path('routes/api/v1/organizations.php'));

});
