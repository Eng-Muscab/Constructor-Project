<?php

namespace App\Support;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Who ran each database update and when. Laravel only keeps the name and the batch, so every run is written to the
 * activity log: by SystemController when an administrator runs it in the app, and here when it runs on the command line.
 */
class MigrationHistory
{
    public const EVENT = 'Database updated';

    /** @var string[] what the current command ran so far */
    private static array $ran = [];

    public static function migrationEnded(object $migration): void
    {
        self::$ran[] = basename((new \ReflectionClass($migration))->getFileName(), '.php');
    }

    public static function runEnded(): void
    {
        [$ran, self::$ran] = [self::$ran, []];
        // With a user signed in it runs from the app, which writes its own entry.
        if ($ran && app()->runningInConsole() && ! auth()->check() && Schema::hasTable('activity_log')) {
            activity('system')->withProperties(['migrations' => $ran])->event('updated')->log(self::EVENT);
        }
    }

    /**
     * Every migration, the ones still to run first and then the latest. ran_at and who are null when it ran before runs were logged.
     *
     * @param string[] $pending
     */
    public static function list(array $pending): Collection
    {
        $runs = [];
        $entries = DB::table('activity_log')->leftJoin('users', 'users.id', '=', 'activity_log.causer_id')->where('activity_log.description', self::EVENT)
            ->orderBy('activity_log.id')->get(['activity_log.properties', 'activity_log.created_at', 'activity_log.causer_id', 'users.name']);
        foreach ($entries as $entry) {
            foreach (json_decode($entry->properties ?? '[]', true)['migrations'] ?? [] as $name) {
                $runs[$name] = ['ran_at' => $entry->created_at, 'who' => $entry->name ?? ($entry->causer_id ? 'Deleted user' : 'Command line')];
            }
        }
        $row = fn (string $name, string $status, ?int $batch, array $run) => ['name' => $name, 'title' => ucfirst(str_replace('_', ' ', preg_replace('/^[\d_]+/', '', $name))), 'status' => $status, 'batch' => $batch] + $run;
        $none = ['ran_at' => null, 'who' => null];

        return collect($pending)->map(fn ($name) => $row($name, 'pending', null, $none))
            ->concat(DB::table('migrations')->orderByDesc('batch')->orderByDesc('id')->get()->map(fn ($ran) => $row($ran->migration, 'ran', (int) $ran->batch, $runs[$ran->migration] ?? $none)))
            ->values();
    }
}
