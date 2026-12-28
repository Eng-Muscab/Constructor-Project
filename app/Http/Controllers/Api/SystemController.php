<?php

namespace App\Http\Controllers\Api;

use App\Support\MigrationHistory;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * Database updates from the app, for a server without SSH. When new code arrives before `php artisan migrate` was run,
 * screens fail with "table / column not found", so the app asks /system/status after login and sends an administrator
 * to Settings › Database Updates. Only pending migrations can be run here: never a refresh, a rollback or a wipe.
 */
class SystemController extends BaseController
{
    /** What an administrator types before the updates run. */
    private const CONFIRM = 'MIGRATE';

    /** @return array{0: string[], 1: int} the migrations still to run, and how many already ran */
    private function migrations(): array
    {
        $migrator = app('migrator');
        $files = array_keys($migrator->getMigrationFiles(array_merge($migrator->paths(), [database_path('migrations')])));
        $ran = $migrator->repositoryExists() ? $migrator->getRepository()->getRan() : [];

        return [array_values(array_diff($files, $ran)), count($ran)];
    }

    /** GET /system/status */
    public function status(Request $request)
    {
        [$pending, $ran] = $this->migrations();
        $isAdmin = $request->user()?->can('manage settings') ?? false;

        return $this->successResponse([
            'database_ok' => ! $pending,
            'pending_migrations' => $pending,
            'ran_count' => $ran,
            'ui_migrate' => (bool) config('app.ui_migrate'),
            'can_manage' => $isAdmin,
            'can_update' => $isAdmin && config('app.ui_migrate'),
        ]);
    }

    /** GET /system/migrations: every update, run or pending, with who ran it and when. */
    public function history(Request $request)
    {
        abort_unless($request->user()->can('manage settings'), 403, 'Only an administrator can see the database updates.');

        return $this->successResponse(MigrationHistory::list($this->migrations()[0]));
    }

    /** POST /system/migrate: runs the pending migrations, after the administrator typed MIGRATE. */
    public function migrate(Request $request)
    {
        abort_unless($request->user()->can('manage settings'), 403, 'Only an administrator can update the database.');
        abort_unless(config('app.ui_migrate'), 403, 'Updating the database from the app is turned off on this server.');
        $request->validate(['confirm' => ['required', 'in:' . self::CONFIRM]], ['confirm.*' => 'Type ' . self::CONFIRM . ' to confirm.']);

        // Two people pressing the button together would run the same update twice.
        $lock = 'migrate:' . DB::getDatabaseName();
        abort_unless((int) DB::scalar('SELECT GET_LOCK(?, 0)', [$lock]) === 1, 409, 'Someone else is updating the database now. Wait a moment and refresh.');
        try {
            [$before] = $this->migrations();
            if (! $before) {
                return $this->successResponse(['ran' => []], 'The database is already up to date.');
            }
            set_time_limit(0);
            $error = null;
            try {
                Artisan::call('migrate', ['--force' => true]);
            } catch (\Throwable $e) {
                report($e);
                $error = $e->getMessage();
            }
            [$left] = $this->migrations();
            $ran = array_values(array_diff($before, $left));
            if ($ran) {
                $this->clearCaches();
                activity('system')->causedBy($request->user())->withProperties(['migrations' => $ran])->event('updated')->log(MigrationHistory::EVENT);
            }
            if ($error !== null || $left) {
                return $this->errorResponse('The database update stopped after ' . count($ran) . ' of ' . count($before) . ': ' . ($error ?? implode(', ', $left)), [], 500);
            }

            return $this->successResponse(['ran' => $ran], count($ran) . ' database update(s) applied.');
        } finally {
            DB::select('SELECT RELEASE_LOCK(?)', [$lock]);
        }
    }

    /** POST /system/clear-cache: the saved copies of settings, routes, pages and permissions are made again. No records change. */
    public function clearCache(Request $request)
    {
        abort_unless($request->user()->can('manage settings'), 403, 'Only an administrator can clear the server cache.');
        $this->clearCaches();
        activity('system')->causedBy($request->user())->event('updated')->log('Server cache cleared');

        return $this->successResponse([], 'Server cache cleared.');
    }

    private function clearCaches(): void
    {
        Artisan::call('optimize:clear');
        if (function_exists('opcache_reset')) {
            @opcache_reset();
        }
    }
}
