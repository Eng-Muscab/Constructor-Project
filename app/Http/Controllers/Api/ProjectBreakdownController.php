<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\DeletedRecords;
use App\Support\ProjectFinance;
use App\Support\WorkWeek;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Every project is split into the sections in config('construction.project_sections').
 * Each section owns a share of the contract amount and a tree of work items and materials.
 * It starts with the parts in config('construction.project_parts'); those and their floors cannot be renamed or deleted.
 */
class ProjectBreakdownController extends Controller
{
    use ApiResponseTrait, ResolvesWho, WorksOnProjects;

    private const SPENT_STATUSES = ['approved', 'partially_paid', 'paid'];

    /** Whether the worker of a worker line has been paid its total. */
    private const PAYMENT_STATUSES = ['unpaid', 'partially_paid', 'paid'];

    /** Discount and tax of the invoices of each Material part, keyed by part id, while a breakdown is built. */
    private ?Collection $invoicesByPart = null;

    public function show(Request $request, int $projectId)
    {
        $project = $this->project($this->authorizeCompany($request, 'view projects'), $projectId);
        $this->ensureSections($project);
        $this->ensureParts($project);

        return $this->successResponse($this->breakdown($project));
    }

    /** How far the work is and, for those who may see all of the money, whether the project makes a profit. */
    public function summary(Request $request, int $projectId)
    {
        $project = $this->project($this->authorizeCompany($request, 'view projects'), $projectId);
        $this->ensureSections($project);
        $this->ensureParts($project);
        $user = $request->user();
        $seesMoney = $user->can('view revenues') && $user->can('view construction expenses') && WorkWeek::salariesVisibleTo($user);
        $breakdown = $this->breakdown($project);

        return $this->successResponse([
            'progress' => $breakdown['progress'],
            'sections' => array_map(fn ($section) => ['code' => $section['code'], 'name' => $section['name'], 'progress' => $section['progress']], $breakdown['sections']),
            'finance' => $seesMoney ? ProjectFinance::of($project) : null,
        ]);
    }

    /**
     * Every expense of the project, grouped by expense category with a subtotal for each and a total.
     * Rejected expenses are left out; expenses in another currency are listed but not added up.
     */
    public function expenses(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'view projects');
        abort_unless($request->user()->can('view construction expenses'), 403, 'You need the "view construction expenses" permission.');
        $project = $this->project($companyId, $projectId);
        $expenses = DB::table('construction_expenses')
            ->leftJoin('expense_categories', 'expense_categories.id', '=', 'construction_expenses.expense_category_id')
            ->leftJoin('project_sections', 'project_sections.id', '=', 'construction_expenses.project_section_id')
            ->where('construction_expenses.company_id', $companyId)
            ->where('construction_expenses.project_id', $project->id)
            ->whereNull('construction_expenses.deleted_at')
            ->where('construction_expenses.status', '!=', 'rejected')
            ->orderByDesc('construction_expenses.expense_date')->orderByDesc('construction_expenses.id')
            ->get([
                'construction_expenses.id', 'construction_expenses.expense_no', 'construction_expenses.description', 'construction_expenses.amount',
                'construction_expenses.currency_code', 'construction_expenses.expense_date', 'construction_expenses.status', 'construction_expenses.updated_at',
                'construction_expenses.expense_category_id', 'expense_categories.name as category', 'project_sections.name as section',
            ]);
        $expenses = $this->attachWho($companyId, 'construction_expenses', $expenses);
        $sameCurrency = fn ($expense) => $expense->currency_code === $project->currency_code;

        $categories = $expenses->groupBy(fn ($expense) => $expense->expense_category_id ?? 0)->map(fn (Collection $rows) => [
            'id' => $rows->first()->expense_category_id,
            'name' => $rows->first()->category ?? 'No category',
            'count' => $rows->count(),
            'subtotal' => round((float) $rows->filter($sameCurrency)->sum('amount'), 2),
            'pending_amount' => round((float) $rows->filter($sameCurrency)->where('status', 'pending')->sum('amount'), 2),
            'expenses' => $rows->map(fn ($expense) => [
                'id' => $expense->id,
                'expense_no' => $expense->expense_no,
                'description' => $expense->description,
                'section' => $expense->section,
                'amount' => (float) $expense->amount,
                'currency_code' => $expense->currency_code,
                'expense_date' => $expense->expense_date,
                'status' => $expense->status,
                'updated_at' => $expense->updated_at,
                'who' => $expense->who,
                'who_action' => $expense->who_action,
            ])->values()->all(),
        ])->sortByDesc('subtotal')->values();

        return $this->successResponse([
            'currency_code' => $project->currency_code,
            'categories' => $categories->all(),
            'total' => round((float) $categories->sum('subtotal'), 2),
            'pending_amount' => round((float) $categories->sum('pending_amount'), 2),
            'other_currency_count' => $expenses->reject($sameCurrency)->count(),
        ]);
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
        if ($request->input('type') === 'labour') {
            return $this->storeWorkerLine($request, $companyId, $project);
        }
        if (! $request->filled('parent_id')) {
            return $this->storePart($request, $companyId, $project);
        }
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'parent_id' => [
                'nullable', 'integer',
                Rule::exists('project_items', 'id')->where('project_section_id', $request->integer('project_section_id')),
            ],
        ] + $this->itemRules($companyId, true));

        $id = DB::transaction(function () use ($companyId, $data, $request) {
            $values = $this->withoutMaterialForWork($data, $data['type']);
            $parent = isset($data['parent_id']) ? DB::table('project_items')->where('id', $data['parent_id'])->lockForUpdate()->first() : null;
            if ($parent?->code === 'material') {
                abort_unless($data['type'] === 'material', 422, 'Only materials can be added here.');
                abort_if(
                    isset($data['material_id']) && DB::table('project_items')->where('parent_id', $parent->id)->where('material_id', $data['material_id'])->exists(),
                    409,
                    'This material is already in the list. Edit it instead.'
                );
            }
            $values['planned_amount'] = $values['planned_amount'] ?? 0;
            $id = DB::table('project_items')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Item added.');
    }

    /**
     * A part is added by its name only. Like Faryamo and Feyrole it gets one line per floor of the project,
     * and its workers are paid per m² on those floors.
     */
    private function storePart(Request $request, int $companyId, object $project)
    {
        $data = $request->validate([
            'project_section_id' => ['required', 'integer', Rule::exists('project_sections', 'id')->where('project_id', $project->id)],
            'name' => ['required', 'string', 'max:180'],
        ]);

        $id = DB::transaction(function () use ($companyId, $project, $data, $request) {
            DB::table('projects')->where('id', $project->id)->lockForUpdate()->value('id');
            $values = ['project_section_id' => $data['project_section_id'], 'parent_id' => null, 'type' => 'work', 'name' => trim($data['name']), 'has_floors' => true, 'planned_amount' => 0];
            $id = DB::table('project_items')->insertGetId($values + ['created_at' => now(), 'updated_at' => now()]);
            $this->matchFloors($data['project_section_id'], $id, (int) $project->floors);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Part added.');
    }

    public function updateItem(Request $request, int $itemId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $type = DB::table('project_items')->where('id', $itemId)->value('type');
        // A part with floors only has a name to change.
        if (DB::table('project_items')->where('id', $itemId)->whereNull('parent_id')->whereNull('code')->where('has_floors', true)->exists()) {
            $request->replace($request->only('name'));
        }
        if ($type === 'labour') {
            return $this->updateWorkerLine($request, $companyId, $itemId);
        }
        if ($type === 'material' && $this->isInvoiceRow($itemId)) {
            return $this->updateMaterialRow($request, $companyId, $itemId);
        }
        $data = $request->validate($this->itemRules($companyId, false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $item = DB::transaction(function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            if ($this->isFixed($item)) {
                $data = array_diff_key($data, array_flip(['type', 'name', 'material_id']));
                abort_if($data === [], 422, "{$item->name} cannot be renamed.");
            }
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
        $data = $request->only('reason');

        DB::transaction(function () use ($companyId, $itemId, $data, $request) {
            $item = $this->lockItem($companyId, $itemId);
            abort_if($this->isFixed($item), 409, "{$item->name} is a fixed part of the breakdown, so it cannot be deleted.");
            // The floor lines of a part added by name go with it, once nothing is entered on them.
            if ($item->parent_id === null && $item->has_floors) {
                $floors = DB::table('project_items')->where('parent_id', $itemId)->whereNotNull('floor_no')->pluck('id');
                abort_if(DB::table('project_items')->whereIn('parent_id', $floors)->exists(), 409, "Delete the lines entered in {$item->name} first.");
                DB::table('project_items')->whereIn('id', $floors)->delete();
            }
            abort_if(DB::table('project_items')->where('parent_id', $itemId)->exists(), 409, 'Delete the items inside this one first.');
            DeletedRecords::remove($request, 'project_items', $item);
            $this->audit($companyId, $request, 'deleted', 'project_items', $itemId, (array) $item, $data);
        });

        return $this->noContentResponse('Item deleted.');
    }

    /**
     * Adds the rows of one supplier invoice to a Material part. Every row keeps the invoice number and the uploaded invoice,
     * and costs quantity × price.
     */
    public function storeMaterialInvoice(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'edit projects');
        $project = $this->project($companyId, $projectId);
        $data = $request->validate([
            'parent_id' => ['required', 'integer'],
            'invoice_no' => ['required', 'string', 'max:80'],
            'invoice_file' => ['nullable', 'file', 'mimes:jpeg,png,jpg,webp,pdf', 'max:10240'],
            'rows' => ['required', 'array', 'min:1', 'max:200'],
            'rows.*.name' => ['required', 'string', 'max:180'],
            'rows.*.category' => ['nullable', 'string', 'max:120'],
            'rows.*.quantity' => ['required', 'numeric', 'gt:0', 'max:999999999'],
            'rows.*.unit_price' => ['required', 'numeric', 'min:0', 'max:999999999999'],
            'discount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'tax' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
        ]);
        $invoiceNo = trim($data['invoice_no']);
        $file = $this->saveInvoiceFile($data['invoice_file'] ?? null, $project->id);

        try {
            $ids = DB::transaction(function () use ($companyId, $project, $data, $request, $invoiceNo, $file) {
                $part = $this->lockItem($companyId, (int) $data['parent_id']);
                $section = DB::table('project_sections')->find($part->project_section_id);
                abort_unless($part->code === 'material' && $part->parent_id === null && (int) $section->project_id === (int) $project->id, 422, 'Choose a Material part of this project.');
                // More rows of an invoice that was already uploaded keep its file.
                $file ??= DB::table('project_items')->where('parent_id', $part->id)->where('invoice_no', $invoiceNo)->whereNotNull('invoice_file')->value('invoice_file');

                $ids = collect($data['rows'])->map(function ($row) use ($companyId, $part, $request, $invoiceNo, $file) {
                    $values = $this->materialValues($row) + [
                        'project_section_id' => $part->project_section_id,
                        'parent_id' => $part->id,
                        'type' => 'material',
                        'invoice_no' => $invoiceNo,
                        'invoice_file' => $file,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ];
                    $id = DB::table('project_items')->insertGetId($values);
                    $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

                    return $id;
                })->all();
                $this->saveInvoiceCharges($companyId, $request, $part->id, $invoiceNo, $data);

                return $ids;
            });
        } catch (\Throwable $error) {
            $this->forgetNewFile($data['invoice_file'] ?? null, $file);
            throw $error;
        }

        return $this->createdResponse(DB::table('project_items')->whereIn('id', $ids)->orderBy('id')->get(), 'Invoice added.');
    }

    /** One row of an invoice. Sent as POST with _method=PATCH when a new invoice file comes with it. */
    private function updateMaterialRow(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate([
            'invoice_no' => ['sometimes', 'string', 'max:80'],
            'invoice_file' => ['nullable', 'file', 'mimes:jpeg,png,jpg,webp,pdf', 'max:10240'],
            'name' => ['sometimes', 'string', 'max:180'],
            'category' => ['nullable', 'string', 'max:120'],
            'quantity' => ['sometimes', 'numeric', 'gt:0', 'max:999999999'],
            'unit_price' => ['sometimes', 'numeric', 'min:0', 'max:999999999999'],
            'discount' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
            'tax' => ['nullable', 'numeric', 'min:0', 'max:999999999999'],
        ]);
        abort_if($data === [], 422, 'No editable fields were provided.');
        $projectId = (int) DB::table('project_items')->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')->where('project_items.id', $itemId)->value('project_sections.project_id');
        $file = $this->saveInvoiceFile($data['invoice_file'] ?? null, $projectId);

        try {
            $row = DB::transaction(function () use ($companyId, $itemId, $data, $request, $file) {
                $row = $this->lockItem($companyId, $itemId);
                $values = $this->materialValues($data + ['quantity' => $row->quantity, 'unit_price' => $row->unit_price ?? 0]);
                if (isset($data['invoice_no'])) {
                    $values['invoice_no'] = trim($data['invoice_no']);
                }
                if ($file) {
                    $values['invoice_file'] = $file;
                }
                DB::table('project_items')->where('id', $itemId)->update($values + ['updated_at' => now()]);
                $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $row, $values);
                $this->saveInvoiceCharges($companyId, $request, (int) $row->parent_id, $values['invoice_no'] ?? $row->invoice_no, $data);

                return DB::table('project_items')->find($itemId);
            });
        } catch (\Throwable $error) {
            $this->forgetNewFile($data['invoice_file'] ?? null, $file);
            throw $error;
        }

        return $this->successResponse($row, 'Row updated.');
    }

    /** Column values for an invoice row; its total is quantity × price. */
    private function materialValues(array $row): array
    {
        $values = array_intersect_key($row, array_flip(['name', 'category', 'quantity', 'unit_price']));
        if (array_key_exists('category', $values)) {
            $values['category'] = trim((string) $values['category']) ?: null;
        }
        $values['planned_amount'] = round((float) $row['quantity'] * (float) $row['unit_price'], 2);

        return $values;
    }

    /**
     * Sets the discount and tax of an invoice when they are sent; otherwise an invoice keeps them (a new one starts at 0).
     * The discount cannot be more than what the invoice's rows cost.
     */
    private function saveInvoiceCharges(int $companyId, Request $request, int $partId, ?string $invoiceNo, array $data): void
    {
        if ($invoiceNo === null || $invoiceNo === '') {
            return;
        }
        $current = DB::table('project_material_invoices')->where('part_id', $partId)->where('invoice_no', $invoiceNo)->lockForUpdate()->first();
        $values = [
            'discount' => round((float) ($data['discount'] ?? $current->discount ?? 0), 2),
            'tax' => round((float) ($data['tax'] ?? $current->tax ?? 0), 2),
        ];
        $rows = round((float) DB::table('project_items')->where('parent_id', $partId)->where('invoice_no', $invoiceNo)->sum('planned_amount'), 2);
        if ($values['discount'] > $rows) {
            throw ValidationException::withMessages(['discount' => "The discount cannot be more than the invoice's rows ({$rows})."]);
        }
        if ($current) {
            if ((float) $current->discount !== $values['discount'] || (float) $current->tax !== $values['tax']) {
                DB::table('project_material_invoices')->where('id', $current->id)->update($values + ['updated_at' => now()]);
                $this->audit($companyId, $request, 'updated', 'project_material_invoices', $current->id, (array) $current, $values);
            }

            return;
        }
        $id = DB::table('project_material_invoices')->insertGetId($values + ['part_id' => $partId, 'invoice_no' => $invoiceNo, 'created_at' => now(), 'updated_at' => now()]);
        $this->audit($companyId, $request, 'created', 'project_material_invoices', $id, [], $values);
    }

    /** A row of a Material part that was entered from an invoice, or that has no materials-list link (new rows). */
    private function isInvoiceRow(int $itemId): bool
    {
        $item = DB::table('project_items')->find($itemId);
        $parent = $item?->parent_id ? DB::table('project_items')->find($item->parent_id) : null;

        return $parent?->code === 'material' && $item->material_id === null;
    }

    private function saveInvoiceFile(?UploadedFile $file, int $projectId): ?string
    {
        if (! $file) {
            return null;
        }
        $folder = "upload/construction/material-invoices/{$projectId}";
        $name = Str::uuid() . '.' . $file->extension();
        $file->move(public_path($folder), $name);

        return "/{$folder}/{$name}";
    }

    /** Removes a file saved for a request that then failed. A file that already belonged to the invoice stays. */
    private function forgetNewFile(?UploadedFile $uploaded, ?string $path): void
    {
        if ($uploaded && $path) {
            File::delete(public_path(ltrim($path, '/')));
        }
    }

    /** A worker line goes under one floor of Faryamo or Feyrole. Its total is m² × price. */
    private function storeWorkerLine(Request $request, int $companyId, object $project)
    {
        $data = $request->validate($this->workerRules(true));

        $id = DB::transaction(function () use ($companyId, $project, $data, $request) {
            $floor = $this->workerFloor($companyId, (int) $data['parent_id'], (int) $project->id);
            $values = $this->workerValues($data) + [
                'project_section_id' => $floor->project_section_id,
                'type' => 'labour',
                'created_at' => now(),
                'updated_at' => now(),
            ];
            $id = DB::table('project_items')->insertGetId($values);
            $this->audit($companyId, $request, 'created', 'project_items', $id, [], $values);

            return $id;
        });

        return $this->createdResponse(DB::table('project_items')->find($id), 'Line added.');
    }

    private function updateWorkerLine(Request $request, int $companyId, int $itemId)
    {
        $data = $request->validate($this->workerRules(false));
        abort_if($data === [], 422, 'No editable fields were provided.');

        $line = DB::transaction(function () use ($companyId, $itemId, $data, $request) {
            $line = $this->lockItem($companyId, $itemId);
            if (isset($data['parent_id']) && (int) $data['parent_id'] !== (int) $line->parent_id) {
                // It can move to another floor of the same part only.
                $floor = $this->workerFloor($companyId, (int) $data['parent_id']);
                $current = DB::table('project_items')->find($line->parent_id);
                abort_unless($floor->parent_id === $current?->parent_id, 422, 'Choose a floor of the same part.');
            }
            $values = $this->workerValues($data + ['quantity' => $line->quantity, 'unit_price' => $line->unit_price]) + ['updated_at' => now()];
            DB::table('project_items')->where('id', $itemId)->update($values);
            $this->audit($companyId, $request, 'updated', 'project_items', $itemId, (array) $line, $values);

            return DB::table('project_items')->find($itemId);
        });

        return $this->successResponse($line, 'Line updated.');
    }

    private function workerRules(bool $creating): array
    {
        $presence = $creating ? 'required' : 'sometimes';

        return [
            'parent_id' => [$presence, 'integer'],
            'worker_name' => [$presence, 'string', 'max:180'],
            'worker_phone' => [$presence, 'string', 'max:40'],
            'quantity' => [$presence, 'numeric', 'gt:0', 'max:999999999'],
            'unit_price' => [$presence, 'numeric', 'min:0', 'max:999999999999'],
            'payment_status' => [$presence, Rule::in(self::PAYMENT_STATUSES)],
        ];
    }

    /** Column values for a worker line; the name it is listed under is the worker's. */
    private function workerValues(array $data): array
    {
        $values = array_intersect_key($data, array_flip(['parent_id', 'worker_name', 'worker_phone', 'quantity', 'unit_price', 'payment_status']));
        if (isset($values['worker_name'])) {
            $values['name'] = $values['worker_name'];
        }
        $values['unit'] = 'm²';
        $values['planned_amount'] = round((float) $data['quantity'] * (float) $data['unit_price'], 2);

        return $values;
    }

    /** The floor a worker line goes under: a floor line of a part that has floors (Faryamo, Feyrole) in this company. */
    private function workerFloor(int $companyId, int $floorId, ?int $projectId = null): object
    {
        $floor = $this->lockItem($companyId, $floorId);
        $part = DB::table('project_items')->find($floor->parent_id);
        $section = DB::table('project_sections')->find($floor->project_section_id);
        abort_unless($floor->floor_no !== null && $part && $part->has_floors, 422, 'Choose one of the floors.');
        abort_if($projectId !== null && (int) $section->project_id !== $projectId, 422, 'Choose one of the floors.');

        return $floor;
    }

    private function breakdown(object $project): array
    {
        $sections = DB::table('project_sections')->where('project_id', $project->id)->orderBy('sort_order')->get();
        $items = DB::table('project_items')
            ->leftJoin('materials', 'materials.id', '=', 'project_items.material_id')
            ->whereIn('project_section_id', $sections->pluck('id'))
            // Floors from the ground up, and Material after the other parts.
            ->orderByRaw("COALESCE(project_items.code, '') = 'material', project_items.code IS NULL, project_items.floor_no IS NULL, project_items.floor_no, project_items.id")
            ->get(['project_items.*', 'materials.name as material_name']);
        $this->invoicesByPart = DB::table('project_material_invoices')->whereIn('part_id', $items->where('code', 'material')->pluck('id'))
            ->orderBy('invoice_no')->get()->groupBy('part_id');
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

        $breakdown = [
            'project_id' => $project->id,
            'currency_code' => $project->currency_code,
            'contract_amount' => (float) $project->contract_amount,
            'building_type' => $project->building_type,
            'floors' => $project->floors,
            'sections' => $sections->map(function ($section) use ($items, $comparable, $contractCents, &$percentSoFar, &$centsSoFar) {
                $percentSoFar += (float) $section->budget_percent;
                $upTo = (int) round($contractCents * $percentSoFar / 100);
                $allocated = ($upTo - $centsSoFar) / 100;
                $centsSoFar = $upTo;
                $byParent = $items->get($section->id, collect())->groupBy(fn ($item) => $item->parent_id ?? 0);
                // The parts follow config/construction.php (also ones added there later), then parts added by name, Material last.
                $position = array_flip(array_column(config("construction.project_parts.{$section->code}", []), 'code'));
                $byParent->put(0, $byParent->get(0, collect())->sortBy(fn ($part) => [
                    $part->code === 'material' ? 2 : ($part->code === null ? 1 : 0),
                    $position[$part->code] ?? PHP_INT_MAX,
                    $part->id,
                ])->values());
                $tree = $this->tree($byParent, 0);

                return [
                    'id' => $section->id,
                    'code' => $section->code,
                    'name' => $section->name,
                    'budget_percent' => (float) $section->budget_percent,
                    'allocated_amount' => $allocated,
                    'planned_amount' => round(array_sum(array_column($tree, 'planned_total')), 2),
                    'progress' => $this->averageProgress($tree),
                    'exact_progress' => $this->average($tree),
                    ...$this->expenseTotals($comparable->where('project_section_id', $section->id)),
                    'items' => $tree,
                ];
            })->all(),
            // Every material of the company, so the Material part can list them all.
            'materials' => request()->user()->can('view materials')
                ? DB::table('materials')->leftJoin('material_categories', 'material_categories.id', '=', 'materials.material_category_id')
                    ->where('materials.company_id', $project->company_id)->where('materials.is_active', true)->whereNull('materials.deleted_at')
                    ->orderBy('materials.name')->get(['materials.id', 'materials.code', 'materials.name', 'materials.unit', 'material_categories.name as category'])
                : [],
            'unassigned_expenses' => $this->expenseTotals($comparable->whereNull('project_section_id')),
            'other_currency_expense_count' => $otherCurrency->count(),
        ];

        // A section counts for its share of the budget. One without work yet counts as not started.
        $done = array_sum(array_map(fn ($section) => $section['budget_percent'] / 100 * ($section['exact_progress'] ?? 0), $breakdown['sections']));

        return $breakdown + ['progress' => $this->wholePercent($done)];
    }

    /** Materials are bought, not built, so only work counts. Null when there is no work. */
    private function average(array $items): ?float
    {
        $work = array_filter(array_column($items, 'exact_progress'), fn ($progress) => $progress !== null);

        return $work ? array_sum($work) / count($work) : null;
    }

    private function averageProgress(array $items): ?int
    {
        $progress = $this->average($items);

        return $progress === null ? null : $this->wholePercent($progress);
    }

    /** 100% only when everything really is done. */
    private function wholePercent(float $percent): int
    {
        return (int) floor(round($percent, 4));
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
            $inside = $this->average($children);
            // Materials are bought and worker lines are paid for, so neither has a progress of its own.
            $progress = in_array($item->type, ['material', 'labour'], true) ? null : ($inside ?? (float) $item->progress);
            // A Material part also pays the tax, and saves the discount, of the invoices its rows come from.
            $invoices = $item->code === 'material' && $item->parent_id === null ? $this->invoiceCharges($item->id, $children) : [];
            $charges = array_sum(array_map(fn ($invoice) => $invoice['tax'] - $invoice['discount'], $invoices));

            return [
                'id' => $item->id,
                'parent_id' => $item->parent_id,
                'code' => $item->code,
                'floor_no' => $item->floor_no,
                'has_floors' => (bool) $item->has_floors,
                'type' => $item->type,
                'name' => $item->name,
                'material_id' => $item->material_id,
                'material_name' => $item->material_name,
                'quantity' => $item->quantity === null ? null : (float) $item->quantity,
                'unit' => $item->unit,
                'planned_amount' => (float) $item->planned_amount,
                'planned_total' => $children
                    ? round(array_sum(array_column($children, 'planned_total')) + $charges, 2)
                    : (float) $item->planned_amount,
                'invoices' => $invoices,
                'progress' => $progress === null ? null : $this->wholePercent($progress),
                'exact_progress' => $progress,
                'progress_is_average' => $inside !== null,
                'notes' => $item->notes,
                'worker_name' => $item->worker_name,
                'worker_phone' => $item->worker_phone,
                'unit_price' => $item->unit_price === null ? null : (float) $item->unit_price,
                'payment_status' => $item->payment_status,
                'invoice_no' => $item->invoice_no,
                'category' => $item->category,
                'invoice_file' => $item->invoice_file,
                'updated_at' => $item->updated_at,
                'who' => $item->who,
                'who_action' => $item->who_action,
                'children' => $children,
            ];
        })->values()->all();
    }

    /** Discount and tax of the invoices that still have rows in a Material part. */
    private function invoiceCharges(int $partId, array $rows): array
    {
        $numbers = array_values(array_unique(array_filter(array_column($rows, 'invoice_no'))));

        return ($this->invoicesByPart ?? collect())->get($partId, collect())
            ->filter(fn ($invoice) => in_array($invoice->invoice_no, $numbers, true))
            ->map(fn ($invoice) => ['invoice_no' => $invoice->invoice_no, 'discount' => (float) $invoice->discount, 'tax' => (float) $invoice->tax])
            ->values()->all();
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

    /** Adds the parts a section starts with, and one line per floor. Follows the project when its number of floors changes. */
    private function ensureParts(object $project): void
    {
        DB::transaction(function () use ($project) {
            DB::table('projects')->where('id', $project->id)->lockForUpdate()->value('id');
            foreach (DB::table('project_sections')->where('project_id', $project->id)->get() as $section) {
                foreach (config("construction.project_parts.{$section->code}", []) as $part) {
                    DB::table('project_items')->where('project_section_id', $section->id)->whereNull('parent_id')->where('code', $part['code'])->exists()
                        || $this->addPart($section->id, null, $part['name'], $part['type'], ['code' => $part['code'], 'has_floors' => $part['floors']]);
                }
                // Every part with floors, also the ones added by name, follows the project's number of floors.
                foreach (DB::table('project_items')->where('project_section_id', $section->id)->whereNull('parent_id')->where('has_floors', true)->pluck('id') as $partId) {
                    $this->matchFloors($section->id, $partId, (int) $project->floors);
                }
            }
        });
    }

    private function matchFloors(int $sectionId, int $partId, int $floors): void
    {
        $have = DB::table('project_items')->where('parent_id', $partId)->whereNotNull('floor_no')->pluck('floor_no')->all();
        foreach ($floors > 0 ? array_diff(range(1, $floors), $have) : [] as $floor) {
            $this->addPart($sectionId, $partId, $this->ordinal($floor) . ' Floor', 'work', ['floor_no' => $floor]);
        }
        // A floor the project no longer has goes away, unless something was already entered on it.
        $extra = DB::table('project_items')->where('parent_id', $partId)->where('floor_no', '>', $floors)
            ->where('planned_amount', 0)->where('progress', 0)->whereNull('quantity')->whereNull('notes')->pluck('id');
        $used = DB::table('project_items')->whereIn('parent_id', $extra)->pluck('parent_id');
        DB::table('project_items')->whereIn('id', $extra->diff($used))->delete();
    }

    private function addPart(int $sectionId, ?int $parentId, string $name, string $type, array $mark): int
    {
        return DB::table('project_items')->insertGetId($mark + [
            'project_section_id' => $sectionId, 'parent_id' => $parentId, 'name' => $name, 'type' => $type, 'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    private function ordinal(int $number): string
    {
        $ending = in_array($number % 100, [11, 12, 13], true) ? 'th' : (['th', 'st', 'nd', 'rd'][$number % 10] ?? 'th');

        return $number . $ending;
    }

    private function isFixed(object $item): bool
    {
        return $item->code !== null || $item->floor_no !== null;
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
            'progress' => ['sometimes', 'required', 'integer', 'min:0', 'max:100'],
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
