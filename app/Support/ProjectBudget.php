<?php

namespace App\Support;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The money each section of a project may use: its share of the contract plus the extra amounts approved for it.
 * Other Expenses are unexpected costs, so that section has no limit.
 */
class ProjectBudget
{
    private const WITHOUT_LIMIT = 'other';

    public const COUNTED_EXPENSES = ['unpaid', 'partially_paid', 'paid'];

    public static function hasLimit(object $section): bool
    {
        return $section->code !== self::WITHOUT_LIMIT;
    }

    /** Each section's share of the contract: section id => amount. $sections must be in their sort order. */
    public static function shares(object $project, Collection $sections): array
    {
        // Rounding the running total keeps the shares adding up to the contract exactly.
        $contractCents = (int) round((float) $project->contract_amount * 100);
        $percent = 0.0;
        $soFar = 0;
        $shares = [];
        foreach ($sections as $section) {
            $percent += (float) $section->budget_percent;
            $upTo = (int) round($contractCents * $percent / 100);
            $shares[$section->id] = ($upTo - $soFar) / 100;
            $soFar = $upTo;
        }

        return $shares;
    }

    /**
     * What each section already uses: section id => amount. Workers, rentals, material invoices (− discount + tax) and the section's
     * expenses. Expenses in another currency cannot be compared, so they are left out.
     */
    public static function used(object $project, Collection $sections): array
    {
        $ids = $sections->pluck('id');
        // An item with items inside costs what those cost, so only the innermost ones are added up.
        $items = DB::table('project_items as item')->whereIn('item.project_section_id', $ids)
            ->whereNotExists(fn ($inside) => $inside->from('project_items as inside')->whereColumn('inside.parent_id', 'item.id'))
            ->groupBy('item.project_section_id')->selectRaw('item.project_section_id as section_id, SUM(item.planned_amount) as amount')->pluck('amount', 'section_id');
        $charges = self::invoiceCharges($ids)->groupBy('part.project_section_id')
            ->selectRaw('part.project_section_id as section_id, SUM(invoice.tax - invoice.discount) as amount')->pluck('amount', 'section_id');
        $expenses = DB::table('construction_expenses')->whereIn('project_section_id', $ids)->where('project_id', $project->id)->whereNull('deleted_at')
            ->whereIn('status', self::COUNTED_EXPENSES)->where('currency_code', $project->currency_code)
            ->groupBy('project_section_id')->selectRaw('project_section_id, SUM(amount) as amount')->pluck('amount', 'project_section_id');

        return $ids->mapWithKeys(fn ($id) => [$id => round((float) ($items[$id] ?? 0) + (float) ($charges[$id] ?? 0) + (float) ($expenses[$id] ?? 0), 2)])->all();
    }

    /** Extra money approved for each section: section id => amount. */
    public static function extras(Collection $sections): array
    {
        return DB::table('project_budget_extras')->whereIn('project_section_id', $sections->pluck('id'))
            ->groupBy('project_section_id')->selectRaw('project_section_id, SUM(amount) as amount')->pluck('amount', 'project_section_id')
            ->map(fn ($amount) => (float) $amount)->all();
    }

    /**
     * Runs a change to a project's costs and undoes it when it makes a section use more than its limit.
     * Changes that add nothing to a section always pass, also when the section is already over its limit.
     * A completed project gets no new work.
     */
    public static function guard(?int $projectId, callable $original): mixed
    {
        return DB::transaction(function () use ($projectId, $original) {
            // Locking the project first makes two people saving at the same moment wait for each other.
            $project = $projectId ? DB::table('projects')->where('id', $projectId)->lockForUpdate()->first() : null;
            if (! $project) {
                return $original();
            }
            $change = fn () => ProjectWork::keepCompleted($projectId, $original);
            $sections = self::sections($projectId);
            $before = self::used($project, $sections);
            $result = $change();
            $after = self::used($project, $sections);
            $shares = self::shares($project, $sections);
            $extras = self::extras($sections);

            foreach ($sections->filter(fn ($section) => self::hasLimit($section)) as $section) {
                $added = round($after[$section->id] - $before[$section->id], 2);
                $limit = round($shares[$section->id] + ($extras[$section->id] ?? 0), 2);
                if ($added > 0 && $after[$section->id] > $limit) {
                    abort(422, self::refusal($project, $section->name, $limit, $before[$section->id], $added));
                }
            }

            return $result;
        });
    }

    /** Stops taking money away from a section (or any of them) that already uses it. Call inside the transaction that made the change. */
    public static function abortIfAlreadyUsed(int $projectId, string $message, ?int $sectionId = null): void
    {
        $project = DB::table('projects')->find($projectId);
        $sections = self::sections($projectId);
        $used = self::used($project, $sections);
        $shares = self::shares($project, $sections);
        $extras = self::extras($sections);
        foreach ($sections->filter(fn ($section) => self::hasLimit($section) && in_array($sectionId, [null, $section->id], true)) as $section) {
            $limit = round($shares[$section->id] + ($extras[$section->id] ?? 0), 2);
            abort_if($used[$section->id] > $limit, 409, sprintf('%s %s already uses %s and would have only %s.',
                $message, $section->name, self::money($used[$section->id], $project), self::money($limit, $project)));
        }
    }

    /** What the workers, the rentals and the material invoices of a project cost so far. */
    public static function work(int $projectId): array
    {
        $ids = DB::table('project_sections')->where('project_id', $projectId)->pluck('id');
        $items = fn () => DB::table('project_items')->whereIn('project_section_id', $ids);
        $workers = fn () => $items()->where('type', 'labour');

        return [
            'workers' => round((float) $workers()->sum('planned_amount'), 2),
            'workers_not_paid' => round((float) $workers()->sum('planned_amount') - ProjectPayments::paid(ProjectPayments::WORK, $workers()->pluck('id'))->sum(), 2),
            'rentals' => round((float) $items()->where('type', 'rental')->sum('planned_amount'), 2),
            'materials' => round((float) $items()->where('type', 'material')->whereNotNull('invoice_no')->sum('planned_amount')
                + (float) self::invoiceCharges($ids)->sum(DB::raw('invoice.tax - invoice.discount')), 2),
        ];
    }

    public static function sections(int $projectId): Collection
    {
        return DB::table('project_sections')->where('project_id', $projectId)->orderBy('sort_order')->get();
    }

    private static function refusal(object $project, string $section, float $limit, float $used, float $added): string
    {
        $money = fn (float $amount) => self::money($amount, $project);
        if ($limit <= 0 && (float) $project->contract_amount <= 0) {
            return "{$section} has no money yet, because this project has no contract amount. Enter the contract amount first.";
        }
        $left = max(0, round($limit - $used, 2));

        return $left > 0
            ? "{$section} has only {$money($left)} left of its {$money($limit)}. This adds {$money($added)}, which is {$money($added - $left)} too much. An admin must approve extra money first."
            : "{$section} has used all of its {$money($limit)}, so {$money($added)} more cannot be added. An admin must approve extra money first.";
    }

    private static function money(float $amount, object $project): string
    {
        $number = number_format($amount, fmod(round($amount, 2), 1.0) === 0.0 ? 0 : 2);

        return $project->currency_code === 'USD' ? "\${$number}" : "{$project->currency_code} {$number}";
    }

    /** Discount and tax of the invoices that still have rows. */
    private static function invoiceCharges(Collection $sectionIds): \Illuminate\Database\Query\Builder
    {
        return DB::table('project_material_invoices as invoice')->join('project_items as part', 'part.id', '=', 'invoice.part_id')
            ->whereIn('part.project_section_id', $sectionIds)
            ->whereExists(fn ($rows) => $rows->from('project_items as line')->whereColumn('line.parent_id', 'invoice.part_id')->whereColumn('line.invoice_no', 'invoice.invoice_no'));
    }
}
