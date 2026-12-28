<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;
use Illuminate\Contracts\Debug\ExceptionHandler;
use App\Exceptions\Handler;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        // Bind our custom exception handler
        $this->app->singleton(ExceptionHandler::class, Handler::class);

    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Activity entries retain the client IP.
        \Spatie\Activitylog\Models\Activity::creating(function ($activity) {
            $activity->ip_address ??= request()?->ip();
        });

        // A new version can bring new permissions; they are saved whenever the database is updated or checked.
        \Illuminate\Support\Facades\Event::listen([
            \Illuminate\Database\Events\MigrationsEnded::class,
            \Illuminate\Database\Events\NoPendingMigrations::class,
        ], function ($event) {
            if (($event->method ?? 'up') === 'up') {
                \App\Support\Permissions::sync();
            }
        });

        // Database updates run on the command line are remembered too.
        \Illuminate\Support\Facades\Event::listen(\Illuminate\Database\Events\MigrationEnded::class, function ($event) {
            if ($event->method === 'up') {
                \App\Support\MigrationHistory::migrationEnded($event->migration);
            }
        });
        \Illuminate\Support\Facades\Event::listen(\Illuminate\Database\Events\MigrationsEnded::class, fn () => \App\Support\MigrationHistory::runEnded());

        // Digits and spaces, with an optional + in front; not only zeros.
        \Illuminate\Support\Facades\Validator::extend('phone', fn ($attribute, $value) => is_string($value) && preg_match('/^\+?[0-9 ]*[1-9][0-9 ]*$/', $value) === 1,
            'The :attribute can only have numbers, with + in front if needed.');
    }
}
