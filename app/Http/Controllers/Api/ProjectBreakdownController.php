<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Every project is split into the sections in config('construction.project_sections').
 * Each section owns a share of the contract amount and a tree of work items and materials.
 */
class ProjectBreakdownController extends Controller
{
    use ApiResponseTrait, ResolvesWho, WorksOnProjects;

    private const SPENT_STATUSES = ['approved', 'partially_paid', 'paid'];

    public function show(Request $request, int $projectId)
    {
        $project = $this->project($this->authorizeCompany($request, 'view projects'), $projectId);
        $this->ensureSections($project);

        return $this->successResponse($this->breakdown($project));
    }

    public function updateSections(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $this->ensureSections($project);
        $data = $request->validate([
            'sections' => ['required', 'array'],
            'sections.*.id' => ['required', 'integer', 'distinct'],
            'sections.*.budget_percent' => ['required', 'numeric', 'min:0', 'max:100', 'decimal:0,2'],
        ]);

        DB::transaction(function () use ($companyId, $project, $data, $request) {
            $current = DB::table('project_sections')->where('project_id', $project->id)
                ->orderBy('id')->lockForUpdate()->pluck('budget_percent', 'id');
            $next = collect($data['sections'])->pluck('budget_percent', 'id');

            abort_unless(
                $current->keys()->sort()->values()->all() === $next->keys()->sort()->values()->all(),
                422,
                'Send a percentage for every section of this project.'
            );
            abort_unless(round((float) $next->sum(), 2) === 100.0, 422, 'Section percentages must add up to 100%.');

            foreach ($next as $id => $percent) {
                DB::table('project_sections')->where('id', $id)->update(['budget_percent' => $percent, 'updated_at' => now()]);
            }
            $this->audit($companyId, $request, 'updated', 'project_sections', $project->id, $current->all(), $next->all());
        });

        return $this->successResponse($this->breakdown($project), 'Budget split updated.');
    }

    public function storeItem(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'parent_id' => [
                'nullable', 'integer',
                Rule::exists('project_items', 'id')->where('project_section_id', $request->integer('project_section_id')),
            ],
        ] + $this->itemRules($companyId, true));

        $id = DB::transaction(function () use ($companyId, $data, $request) {
            $values = $this->withoutMaterialForWork($data, $data['type']);
            $values['planned_amount'] = $values['planned_amount'] ?? 0;
            $id = DB::table('project_items')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Item added.');
    }

    public function updateItem(Request $request, int $itemId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->validate($this->itemRules($companyId, false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $item = DB::transaction(function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            $values = $this->withoutMaterialForWork($data, $data['type'] ?? $item->type);
            if (array_key_exists('planned_amount', $values)) {
                $values['planned_amount'] = $values['planned_amount'] ?? 0;
            }
            DB::table('project_items')->where('id', $itemId)->update($values + ['updated_at' => now()]);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $item, $values);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($item, 'Item updated.');
    }

    public function destroyItem(Request $request, int $itemId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $data = $request->validate(['reason' => ['nullable', 'string', 'max:2000']]);

        DB::transaction(function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            abort_if(DB::table('project_items')->where('parent_id', $itemId)->exists(), 409, 'Delete the items inside this one first.');
            DB::table('project_items')->where('id', $itemId)->delete();
            $this->audit($companyId, $request, 'deleted', 'project_items', $itemId, (array) $item, $data);
        });

        return $this->noContentResponse('Item deleted.');
    }

    private function breakdown(object $project): array
    {
        $sections = DB::table('project_sections')->where('project_id', $project->id)->orderBy('sort_order')->get();
        $items = DB::table('project_items')
            ->leftJoin('materials', 'materials.id', '=', 'project_items.material_id')
            ->whereIn('project_section_id', $sections->pluck('id'))
            ->orderBy('project_items.id')
            ->get(['project_items.*', 'materials.name as material_name']);
        $items = $this->attachWho($project->company_id, 'project_items', $items)->groupBy('project_section_id');

        // Expenses in another currency cannot be compared with the contract, so they are only counted.
        $expenses = DB::table('construction_expenses')->where('project_id', $project->id)->whereNull('deleted_at')
            ->whereIn('status', ['pending', ...self::SPENT_STATUSES])
            ->get(['project_section_id', 'amount', 'currency_code', 'status']);
        [$comparable, $otherCurrency] = $expenses->partition(fn ($expense) => $expense->currency_code === $project->currency_code);

        // Rounding the running total keeps the section amounts adding up to the contract exactly.
        $contractCents = (int) round((float) $project->contract_amount * 100);
        $percentSoFar = 0.0;
        $centsSoFar = 0;

        return [
            'project_id' => $project->id,
            'currency_code' => $project->currency_code,
            'contract_amount' => (float) $project->contract_amount,
            'sections' => $sections->map(function ($section) use ($items, $comparable, $contractCents, &$percentSoFar, &$centsSoFar) {
                $percentSoFar += (float) $section->budget_percent;
                $upTo = (int) round($contractCents * $percentSoFar / 100);
                $allocated = ($upTo - $centsSoFar) / 100;
                $centsSoFar = $upTo;
                $tree = $this->tree($items->get($section->id, collect())->groupBy(fn ($item) => $item->parent_id ?? 0), 0);

                return [
                    'id' => $section->id,
                    'code' => $section->code,
                    'name' => $section->name,
                    'budget_percent' => (float) $section->budget_percent,
                    'allocated_amount' => $allocated,
                    'planned_amount' => round(array_sum(array_column($tree, 'planned_total')), 2),
                    ...$this->expenseTotals($comparable->where('project_section_id', $section->id)),
                    'items' => $tree,
                ];
            })->all(),
            'unassigned_expenses' => $this->expenseTotals($comparable->whereNull('project_section_id')),
            'other_currency_expense_count' => $otherCurrency->count(),
        ];
    }

    private function expenseTotals(Collection $expenses): array
    {
        [$pending, $spent] = $expenses->partition(fn ($expense) => $expense->status === 'pending');

        return [
            'spent_amount' => round((float) $spent->sum('amount'), 2),
            'pending_amount' => round((float) $pending->sum('amount'), 2),
        ];
    }

    /** An item with children costs what its children cost; otherwise it costs its own planned amount. */
    private function tree(Collection $byParent, int $parentId): array
    {
        return $byParent->get($parentId, collect())->map(function ($item) use ($byParent) {
            $children = $this->tree($byParent, $item->id);

            return [
                'id' => $item->id,
                'parent_id' => $item->parent_id,
                'type' => $item->type,
                'name' => $item->name,
                'material_id' => $item->material_id,
                'material_name' => $item->material_name,
                'quantity' => $item->quantity === null ? null : (float) $item->quantity,
                'unit' => $item->unit,
                'planned_amount' => (float) $item->planned_amount,
                'planned_total' => $children
                    ? round(array_sum(array_column($children, 'planned_total')), 2)
                    : (float) $item->planned_amount,
                'notes' => $item->notes,
                'who' => $item->who,
                'who_action' => $item->who_action,
                'children' => $children,
            ];
        })->values()->all();
    }

    private function ensureSections(object $project): void
    {
        if (DB::table('project_sections')->where('project_id', $project->id)->exists()) {
            return;
        }

        $rows = [];
        foreach (config('construction.project_sections') as $index => $section) {
            $rows[] = $section + [
                'company_id' => $project->company_id,
                'project_id' => $project->id,
                'sort_order' => $index + 1,
                'created_at' => now(),
                'updated_at' => now(),
            ];
        }
        DB::table('project_sections')->insertOrIgnore($rows);
    }

    private function itemRules(int $companyId, bool $creating): array
    {
        $presence = $creating ? 'required' : 'sometimes';

        return [
            'type' => [$presence, 'in:work,material'],
            'name' => [$presence, 'string', 'max:180'],
            'material_id' => ['nullable', 'integer', Rule::exists('materials', 'id')->where('company_id', $companyId)],
            'quantity' => ['nullable', 'numeric', 'min:0', 'max:999999999'],
            'unit' => ['nullable', 'string', 'max:30'],
            'planned_amount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    private function withoutMaterialForWork(array $values, string $type): array
    {
        return $type === 'work' ? array_merge($values, ['material_id' => null]) : $values;
    }

    private function lockItem(int $companyId, int $itemId): object
    {
        $item = DB::table('project_items')
            ->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')
            ->join('projects', 'projects.id', '=', 'project_sections.project_id')
            ->where('projects.company_id', $companyId)->whereNull('projects.deleted_at')
            ->where('project_items.id', $itemId)
            ->select('project_items.*')->lockForUpdate()->first();
        abort_if(! $item, 404, 'Item not found.');

        return $item;
    }
}
