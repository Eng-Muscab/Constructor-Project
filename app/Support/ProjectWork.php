<?php

namespace App\Support;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** What is not finished yet in the breakdown of a project. A project is completed only when nothing is left here. */
class ProjectWork
{
    /** Bought, paid for or rented, not built, so none of these has progress. */
    private const WITHOUT_PROGRESS = ['material', 'labour', 'rental'];

    /**
     * One row for each part with open work: how many of its floors (or work lines) have no engineer, and how many have one
     * but are not at 100%. Work on a floor is done by an engineer, so a floor without one is never done.
     */
    public static function open(int $projectId): Collection
    {
        $sections = ProjectBudget::sections($projectId);
        $items = DB::table('project_items')->whereIn('project_section_id', $sections->pluck('id'))->orderBy('id')
            ->get(['id', 'project_section_id', 'parent_id', 'type', 'name', 'floor_no', 'progress'])->keyBy('id');
        $work = $items->whereNotIn('type', self::WITHOUT_PROGRESS);
        $withWorkInside = $work->pluck('parent_id')->filter()->flip();
        $withEngineer = $items->where('type', 'labour')->pluck('parent_id')->filter()->flip();

        $rows = $work->reject(fn ($item) => $withWorkInside->has($item->id))
            ->map(function ($item) use ($items, $withEngineer) {
                $part = $item;
                while ($part->parent_id !== null && $items->has($part->parent_id)) {
                    $part = $items[$part->parent_id];
                }
                $notAssigned = $item->floor_no !== null && ! $withEngineer->has($item->id);

                return ['part' => $part, 'not_assigned' => $notAssigned, 'not_done' => ! $notAssigned && (float) $item->progress < 100];
            })
            ->filter(fn ($row) => $row['not_assigned'] || $row['not_done'])->groupBy(fn ($row) => $row['part']->id);

        return $sections->flatMap(fn ($section) => $rows->filter(fn ($lines) => $lines[0]['part']->project_section_id === $section->id)
            ->map(fn ($lines) => [
                'section' => $section->name,
                'part' => $lines[0]['part']->name,
                'not_assigned' => $lines->where('not_assigned', true)->count(),
                'not_done' => $lines->where('not_done', true)->count(),
            ])->values())->values();
    }

    /** Runs a change inside a transaction and undoes it when it opens new work on a project that is already completed. */
    public static function keepCompleted(int $projectId, callable $change): mixed
    {
        return DB::transaction(function () use ($projectId, $change) {
            if (DB::table('projects')->where('id', $projectId)->lockForUpdate()->value('status') !== 'completed') {
                return $change();
            }
            $count = fn () => self::open($projectId)->sum(fn ($row) => $row['not_assigned'] + $row['not_done']);
            $before = $count();
            $result = $change();
            abort_if($count() > $before, 409, 'This project is completed. Change its status to Active first, then add or reopen work.');

            return $result;
        });
    }
}
