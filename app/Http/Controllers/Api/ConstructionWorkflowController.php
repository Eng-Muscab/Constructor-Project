<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class ConstructionWorkflowController extends BaseController
{
    public function createMaterialRequest(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create material requests');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'work_activity_id' => ['nullable', 'integer'],
            'request_no' => ['required', 'string', 'max:60'],
            'required_date' => ['nullable', 'date'],
            'purpose' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity_requested' => ['required', 'numeric', 'gt:0'],
            'items.*.notes' => ['nullable', 'string', 'max:255'],
        ]);

        $requestId = DB::transaction(function () use ($companyId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $data['project_id'])->first();
            abort_if(! $project, 422, 'Project not found in your company.');
            if (! empty($data['work_activity_id'])) {
                abort_if(! DB::table('work_activities')->where('project_id', $project->id)->where('id', $data['work_activity_id'])->exists(), 422, 'Activity must belong to the selected project.');
            }

            foreach ($data['items'] as $item) {
                abort_if(! DB::table('materials')->where('company_id', $companyId)->where('id', $item['material_id'])->exists(), 422, 'Select a material belonging to your company.');
            }

            $now = now();
            $requestId = DB::table('material_requests')->insertGetId([
                'company_id' => $companyId,
                'project_id' => $project->id,
                'requested_by' => $request->user()->id,
                'work_activity_id' => $data['work_activity_id'] ?? null,
                'request_no' => $data['request_no'],
                'required_date' => $data['required_date'] ?? null,
                'status' => 'submitted',
                'purpose' => $data['purpose'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            foreach ($data['items'] as $item) {
                DB::table('material_request_items')->insert([
                    'material_request_id' => $requestId,
                    'material_id' => $item['material_id'],
                    'quantity_requested' => $item['quantity_requested'],
                    'notes' => $item['notes'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            $this->audit($companyId, $request, 'submitted', 'material_requests', $requestId, [], ['project_id' => $project->id]);

            return $requestId;
        });

        return $this->createdResponse(DB::table('material_requests')->where('id', $requestId)->first(), 'Material request submitted for approval.');
    }

    public function createPurchaseOrder(Request $request, int $materialRequestId)
    {
        $companyId = $this->authorizeCompany($request, 'create purchase orders');
        $data = $request->validate([
            'supplier_id' => ['required', 'integer'],
            'warehouse_id' => ['nullable', 'integer'],
            'po_no' => ['required', 'string', 'max:60'],
            'order_date' => ['required', 'date'],
            'expected_date' => ['nullable', 'date', 'after_or_equal:order_date'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_request_item_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity_ordered' => ['required', 'numeric', 'gt:0'],
            'items.*.unit_price' => ['required', 'numeric', 'gte:0'],
        ]);

        $id = DB::transaction(function () use ($data, $companyId, $materialRequestId, $request) {
            $materialRequest = DB::table('material_requests')
                ->where('company_id', $companyId)->where('id', $materialRequestId)
                ->lockForUpdate()->first();
            abort_if(! $materialRequest, 404, 'Material request not found.');
            abort_unless($materialRequest->status === 'approved', 409, 'Only approved material requests can be converted to a purchase order.');

            $supplier = DB::table('suppliers')
                ->where('company_id', $companyId)->where('id', $data['supplier_id'])
                ->where('status', 'active')->first();
            abort_if(! $supplier, 422, 'Select an active supplier belonging to your company.');

            $warehouseId = $data['warehouse_id'] ?? null;
            if ($warehouseId) {
                $this->warehouse($companyId, $warehouseId, $materialRequest->project_id);
            }

            $requestItems = DB::table('material_request_items')
                ->where('material_request_id', $materialRequestId)->get()->keyBy('id');
            $subtotal = 0;
            $lines = [];
            foreach ($data['items'] as $item) {
                $requested = $requestItems->get($item['material_request_item_id']);
                abort_if(! $requested, 422, 'A purchase order item does not belong to this material request.');
                $approvedQuantity = (float) ($requested->quantity_approved ?? $requested->quantity_requested);
                abort_if((float) $item['quantity_ordered'] > $approvedQuantity, 422, 'A purchase order quantity exceeds the approved request quantity.');
                $material = DB::table('materials')->where('company_id', $companyId)->where('id', $requested->material_id)->first();
                abort_if(! $material, 422, 'A requested material does not belong to your company.');
                $lineTotal = round((float) $item['quantity_ordered'] * (float) $item['unit_price'], 2);
                $subtotal += $lineTotal;
                $lines[] = [
                    'material_id' => $material->id,
                    'quantity_ordered' => $item['quantity_ordered'],
                    'unit_price' => $item['unit_price'],
                    'line_total' => $lineTotal,
                ];
            }

            $now = now();
            $poId = DB::table('purchase_orders')->insertGetId([
                'company_id' => $companyId,
                'project_id' => $materialRequest->project_id,
                'supplier_id' => $supplier->id,
                'material_request_id' => $materialRequestId,
                'warehouse_id' => $warehouseId,
                'created_by' => $request->user()->id,
                'po_no' => $data['po_no'],
                'order_date' => $data['order_date'],
                'expected_date' => $data['expected_date'] ?? null,
                'subtotal' => $subtotal,
                'total_amount' => $subtotal,
                'status' => 'draft',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($lines as $line) {
                DB::table('purchase_order_items')->insert($line + [
                    'purchase_order_id' => $poId,
                    'quantity_received' => 0,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }

            $this->audit($companyId, $request, 'created', 'purchase_orders', $poId, [], ['material_request_id' => $materialRequestId]);

            return $poId;
        });

        return $this->createdResponse(DB::table('purchase_orders')->where('id', $id)->first());
    }

    public function approveMaterialRequest(Request $request, int $materialRequestId)
    {
        $companyId = $this->authorizeCompany($request, 'approve material requests');
        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_request_item_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity_approved' => ['required', 'numeric', 'gt:0'],
        ]);

        $materialRequest = DB::transaction(function () use ($companyId, $materialRequestId, $data, $request) {
            $materialRequest = DB::table('material_requests')
                ->where('company_id', $companyId)->where('id', $materialRequestId)
                ->lockForUpdate()->first();
            abort_if(! $materialRequest, 404, 'Material request not found.');
            abort_unless($materialRequest->status === 'submitted', 409, 'Only submitted material requests can be approved.');
            $requestItemCount = DB::table('material_request_items')->where('material_request_id', $materialRequestId)->count();
            abort_unless($requestItemCount === count($data['items']), 422, 'Approve or reject every item on the material request before completing approval.');

            foreach ($data['items'] as $item) {
                $requestItem = DB::table('material_request_items')
                    ->where('material_request_id', $materialRequestId)
                    ->where('id', $item['material_request_item_id'])
                    ->lockForUpdate()->first();
                abort_if(! $requestItem, 422, 'An approval item does not belong to this request.');
                abort_if((float) $item['quantity_approved'] > (float) $requestItem->quantity_requested, 422, 'Approved quantity cannot exceed the requested quantity.');
                DB::table('material_request_items')->where('id', $requestItem->id)->update([
                    'quantity_approved' => $item['quantity_approved'],
                    'updated_at' => now(),
                ]);
            }

            DB::table('material_requests')->where('id', $materialRequestId)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'approved', 'material_requests', $materialRequestId, ['status' => 'submitted'], ['status' => 'approved']);

            return DB::table('material_requests')->where('id', $materialRequestId)->first();
        });

        return $this->successResponse($materialRequest, 'Material request approved.');
    }

    public function approvePurchaseOrder(Request $request, int $purchaseOrderId)
    {
        $companyId = $this->authorizeCompany($request, 'approve purchase orders');

        $record = DB::transaction(function () use ($companyId, $purchaseOrderId, $request) {
            $po = DB::table('purchase_orders')->where('company_id', $companyId)->where('id', $purchaseOrderId)->lockForUpdate()->first();
            abort_if(! $po, 404, 'Purchase order not found.');
            abort_unless($po->status === 'draft', 409, 'Only draft purchase orders can be approved.');
            abort_unless(DB::table('purchase_order_items')->where('purchase_order_id', $po->id)->exists(), 422, 'A purchase order must have at least one item.');

            DB::table('purchase_orders')->where('id', $po->id)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'approved', 'purchase_orders', $po->id, ['status' => 'draft'], ['status' => 'approved']);

            return DB::table('purchase_orders')->where('id', $po->id)->first();
        });

        return $this->successResponse($record, 'Purchase order approved.');
    }

    public function createProjectBudget(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create project budgets');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'version' => ['required', 'integer', 'min:1'],
            'currency_code' => ['nullable', 'string', 'size:3'],
            'categories' => ['required', 'array', 'min:1', 'max:100'],
            'categories.*.work_category_id' => ['required', 'integer', 'distinct'],
            'categories.*.allocated_amount' => ['required', 'numeric', 'min:0'],
            'categories.*.activities' => ['nullable', 'array', 'max:500'],
            'categories.*.activities.*.work_activity_id' => ['required', 'integer', 'distinct'],
            'categories.*.activities.*.allocated_amount' => ['required', 'numeric', 'min:0'],
        ]);

        $budgetId = DB::transaction(function () use ($companyId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $data['project_id'])->first();
            abort_if(! $project, 422, 'Project not found in your company.');
            $total = 0;
            foreach ($data['categories'] as $category) {
                abort_if(! DB::table('work_categories')->where('company_id', $companyId)->where('id', $category['work_category_id'])->exists(), 422, 'A budget category does not belong to your company.');
                $total += (float) $category['allocated_amount'];
                foreach ($category['activities'] ?? [] as $activity) {
                    abort_if(! DB::table('work_activities')->where('project_id', $project->id)->where('work_category_id', $category['work_category_id'])->where('id', $activity['work_activity_id'])->exists(), 422, 'A budget activity must belong to the selected project and category.');
                    abort_if((float) $activity['allocated_amount'] > (float) $category['allocated_amount'], 422, 'Activity budget cannot exceed its category allocation.');
                }
            }

            $now = now();
            $budgetId = DB::table('project_budgets')->insertGetId([
                'project_id' => $project->id,
                'version' => $data['version'],
                'currency_code' => $data['currency_code'] ?? $project->currency_code,
                'total_amount' => round($total, 2),
                'status' => 'pending',
                'created_by' => $request->user()->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            foreach ($data['categories'] as $category) {
                $categoryBudgetId = DB::table('category_budgets')->insertGetId([
                    'project_budget_id' => $budgetId,
                    'work_category_id' => $category['work_category_id'],
                    'allocated_amount' => $category['allocated_amount'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                foreach ($category['activities'] ?? [] as $activity) {
                    DB::table('activity_budgets')->insert([
                        'project_budget_id' => $budgetId,
                        'category_budget_id' => $categoryBudgetId,
                        'work_activity_id' => $activity['work_activity_id'],
                        'allocated_amount' => $activity['allocated_amount'],
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
            }
            DB::table('budget_approvals')->insert([
                'project_budget_id' => $budgetId,
                'requested_by' => $request->user()->id,
                'status' => 'pending',
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $this->audit($companyId, $request, 'submitted', 'project_budgets', $budgetId, [], ['total_amount' => $total]);

            return $budgetId;
        });

        return $this->createdResponse(DB::table('project_budgets')->where('id', $budgetId)->first(), 'Project budget submitted for approval.');
    }

    public function requestBudgetRevision(Request $request, int $budgetId)
    {
        $companyId = $this->authorizeCompany($request, 'create project budgets');
        $data = $request->validate([
            'revision_no' => ['required', 'integer', 'min:1'],
            'revised_amount' => ['required', 'numeric', 'min:0'],
            'reason' => ['required', 'string', 'max:2000'],
        ]);

        $revisionId = DB::transaction(function () use ($companyId, $budgetId, $data, $request) {
            $budget = DB::table('project_budgets')
                ->join('projects', 'projects.id', '=', 'project_budgets.project_id')
                ->where('projects.company_id', $companyId)->where('project_budgets.id', $budgetId)
                ->select('project_budgets.*')->lockForUpdate()->first();
            abort_if(! $budget, 404, 'Project budget not found.');
            abort_unless($budget->status === 'approved', 409, 'Only an approved project budget can be revised.');
            abort_if(DB::table('budget_revisions')->where('project_budget_id', $budgetId)->where('status', 'pending')->exists(), 409, 'A budget revision is already awaiting approval.');

            $revisionId = DB::table('budget_revisions')->insertGetId([
                'project_budget_id' => $budgetId,
                'revision_no' => $data['revision_no'],
                'previous_amount' => $budget->total_amount,
                'revised_amount' => $data['revised_amount'],
                'reason' => $data['reason'],
                'status' => 'pending',
                'requested_by' => $request->user()->id,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            DB::table('budget_approvals')->insert([
                'project_budget_id' => $budgetId,
                'budget_revision_id' => $revisionId,
                'requested_by' => $request->user()->id,
                'status' => 'pending',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'requested', 'budget_revisions', $revisionId, [], ['project_budget_id' => $budgetId, 'revised_amount' => $data['revised_amount']]);

            return $revisionId;
        });

        return $this->createdResponse(DB::table('budget_revisions')->where('id', $revisionId)->first(), 'Budget revision submitted for approval.');
    }

    public function approveBudgetRevision(Request $request, int $revisionId)
    {
        $companyId = $this->authorizeCompany($request, 'approve project budgets');
        $revision = DB::transaction(function () use ($companyId, $revisionId, $request) {
            $revision = DB::table('budget_revisions')
                ->join('project_budgets', 'project_budgets.id', '=', 'budget_revisions.project_budget_id')
                ->join('projects', 'projects.id', '=', 'project_budgets.project_id')
                ->where('projects.company_id', $companyId)->where('budget_revisions.id', $revisionId)
                ->select('budget_revisions.*')->lockForUpdate()->first();
            abort_if(! $revision, 404, 'Budget revision not found.');
            abort_unless($revision->status === 'pending', 409, 'Only pending budget revisions can be approved.');
            $now = now();
            DB::table('budget_revisions')->where('id', $revisionId)->update([
                'status' => 'approved',
                'decided_by' => $request->user()->id,
                'decided_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('project_budgets')->where('id', $revision->project_budget_id)->update([
                'total_amount' => $revision->revised_amount,
                'updated_at' => $now,
            ]);
            DB::table('budget_approvals')->where('budget_revision_id', $revisionId)->where('status', 'pending')->update([
                'status' => 'approved',
                'approver_id' => $request->user()->id,
                'decided_at' => $now,
                'updated_at' => $now,
            ]);
            $this->audit($companyId, $request, 'approved', 'budget_revisions', $revisionId, ['total_amount' => $revision->previous_amount], ['total_amount' => $revision->revised_amount]);

            return DB::table('budget_revisions')->where('id', $revisionId)->first();
        });

        return $this->successResponse($revision, 'Budget revision approved and applied.');
    }

    public function approveProjectBudget(Request $request, int $budgetId)
    {
        $companyId = $this->authorizeCompany($request, 'approve project budgets');
        $budget = DB::transaction(function () use ($companyId, $budgetId, $request) {
            $budget = DB::table('project_budgets')
                ->join('projects', 'projects.id', '=', 'project_budgets.project_id')
                ->where('projects.company_id', $companyId)->where('project_budgets.id', $budgetId)
                ->select('project_budgets.*')->lockForUpdate()->first();
            abort_if(! $budget, 404, 'Project budget not found.');
            abort_unless($budget->status === 'pending', 409, 'Only pending project budgets can be approved.');
            $now = now();
            DB::table('project_budgets')->where('id', $budgetId)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('budget_approvals')->where('project_budget_id', $budgetId)->where('status', 'pending')->update([
                'status' => 'approved',
                'approver_id' => $request->user()->id,
                'decided_at' => $now,
                'updated_at' => $now,
            ]);
            $this->audit($companyId, $request, 'approved', 'project_budgets', $budgetId, ['status' => 'pending'], ['status' => 'approved']);

            return DB::table('project_budgets')->where('id', $budgetId)->first();
        });

        return $this->successResponse($budget, 'Project budget approved.');
    }

    public function receivePurchaseOrder(Request $request, int $purchaseOrderId)
    {
        $companyId = $this->authorizeCompany($request, 'receive materials');
        $data = $request->validate([
            'warehouse_id' => ['required', 'integer'],
            'receipt_no' => ['required', 'string', 'max:60'],
            'received_date' => ['required', 'date'],
            'notes' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.purchase_order_item_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity_received' => ['required', 'numeric', 'gt:0'],
            'items.*.unit_cost' => ['required', 'numeric', 'gte:0'],
        ]);

        $receiptId = DB::transaction(function () use ($data, $companyId, $purchaseOrderId, $request) {
            $po = DB::table('purchase_orders')->where('company_id', $companyId)->where('id', $purchaseOrderId)->lockForUpdate()->first();
            abort_if(! $po, 404, 'Purchase order not found.');
            abort_unless(in_array($po->status, ['approved', 'partially_received'], true), 409, 'Only approved purchase orders can receive goods.');
            $warehouse = $this->warehouse($companyId, $data['warehouse_id'], $po->project_id);

            $now = now();
            $receiptId = DB::table('goods_receipts')->insertGetId([
                'company_id' => $companyId,
                'purchase_order_id' => $po->id,
                'warehouse_id' => $warehouse->id,
                'received_by' => $request->user()->id,
                'receipt_no' => $data['receipt_no'],
                'received_date' => $data['received_date'],
                'status' => 'posted',
                'notes' => $data['notes'] ?? null,
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $receivedByItem = [];

            foreach ($data['items'] as $item) {
                $poItem = DB::table('purchase_order_items')
                    ->where('purchase_order_id', $po->id)->where('id', $item['purchase_order_item_id'])
                    ->lockForUpdate()->first();
                abort_if(! $poItem, 422, 'A received item does not belong to this purchase order.');
                $outstanding = round((float) $poItem->quantity_ordered - (float) $poItem->quantity_received, 4);
                abort_if((float) $item['quantity_received'] > $outstanding, 422, 'Received quantity exceeds the remaining purchase order quantity.');
                $material = DB::table('materials')->where('company_id', $companyId)->where('id', $poItem->material_id)->first();
                abort_if(! $material, 422, 'A purchase order material does not belong to your company.');

                DB::table('goods_receipt_items')->insert([
                    'goods_receipt_id' => $receiptId,
                    'purchase_order_item_id' => $poItem->id,
                    'quantity_received' => $item['quantity_received'],
                    'unit_cost' => $item['unit_cost'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                DB::table('purchase_order_items')->where('id', $poItem->id)->update([
                    'quantity_received' => round((float) $poItem->quantity_received + (float) $item['quantity_received'], 4),
                    'updated_at' => $now,
                ]);

                $balance = $this->lockOrCreateBalance($warehouse->id, $material->id);
                $oldQuantity = (float) $balance->quantity_on_hand;
                $addedQuantity = (float) $item['quantity_received'];
                $newQuantity = round($oldQuantity + $addedQuantity, 4);
                $averageCost = $newQuantity > 0
                    ? round((($oldQuantity * (float) $balance->average_unit_cost) + ($addedQuantity * (float) $item['unit_cost'])) / $newQuantity, 4)
                    : 0;
                DB::table('inventory_balances')->where('id', $balance->id)->update([
                    'quantity_on_hand' => $newQuantity,
                    'average_unit_cost' => $averageCost,
                    'updated_at' => $now,
                ]);
                $this->movement($companyId, $material->id, null, $warehouse->id, 'receipt', $addedQuantity, (float) $item['unit_cost'], 'goods_receipt', $receiptId, $request->user()->id, $now);
                $receivedByItem[$poItem->id] = true;
            }

            $remaining = DB::table('purchase_order_items')->where('purchase_order_id', $po->id)
                ->whereRaw('quantity_received < quantity_ordered')->exists();
            DB::table('purchase_orders')->where('id', $po->id)->update([
                'status' => $remaining ? 'partially_received' : 'received',
                'updated_at' => $now,
            ]);
            $this->audit($companyId, $request, 'posted', 'goods_receipts', $receiptId, [], ['purchase_order_id' => $po->id]);

            return $receiptId;
        });

        return $this->createdResponse(DB::table('goods_receipts')->where('id', $receiptId)->first(), 'Goods receipt posted; inventory updated.');
    }

    public function issueMaterials(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'issue materials');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'warehouse_id' => ['required', 'integer'],
            'work_activity_id' => ['nullable', 'integer'],
            'issue_no' => ['required', 'string', 'max:60'],
            'issue_date' => ['required', 'date'],
            'purpose' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
        ]);

        $issueId = DB::transaction(function () use ($companyId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $data['project_id'])->first();
            abort_if(! $project, 422, 'Project not found in your company.');
            $warehouse = $this->warehouse($companyId, $data['warehouse_id'], $project->id);
            if (! empty($data['work_activity_id'])) {
                abort_if(! DB::table('work_activities')->where('project_id', $project->id)->where('id', $data['work_activity_id'])->exists(), 422, 'Activity must belong to the selected project.');
            }

            $now = now();
            $issueId = DB::table('material_issues')->insertGetId([
                'company_id' => $companyId,
                'project_id' => $project->id,
                'warehouse_id' => $warehouse->id,
                'work_activity_id' => $data['work_activity_id'] ?? null,
                'issued_by' => $request->user()->id,
                'issue_no' => $data['issue_no'],
                'issue_date' => $data['issue_date'],
                'status' => 'posted',
                'purpose' => $data['purpose'] ?? null,
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['items'] as $item) {
                $material = DB::table('materials')->where('company_id', $companyId)->where('id', $item['material_id'])->first();
                abort_if(! $material, 422, 'Select a material belonging to your company.');
                $balance = DB::table('inventory_balances')
                    ->where('warehouse_id', $warehouse->id)->where('material_id', $material->id)
                    ->lockForUpdate()->first();
                abort_if(! $balance || (float) $balance->quantity_on_hand < (float) $item['quantity'], 422, "Insufficient stock for {$material->name}.");

                DB::table('material_issue_items')->insert([
                    'material_issue_id' => $issueId,
                    'material_id' => $material->id,
                    'quantity' => $item['quantity'],
                    'unit_cost' => $balance->average_unit_cost,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                DB::table('inventory_balances')->where('id', $balance->id)->update([
                    'quantity_on_hand' => round((float) $balance->quantity_on_hand - (float) $item['quantity'], 4),
                    'updated_at' => $now,
                ]);
                $this->movement($companyId, $material->id, $warehouse->id, null, 'issue', (float) $item['quantity'], (float) $balance->average_unit_cost, 'material_issue', $issueId, $request->user()->id, $now);
            }

            $this->audit($companyId, $request, 'posted', 'material_issues', $issueId, [], ['project_id' => $project->id]);

            return $issueId;
        });

        return $this->createdResponse(DB::table('material_issues')->where('id', $issueId)->first(), 'Materials issued and stock balances updated.');
    }

    public function transferMaterials(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'transfer materials');
        $data = $request->validate([
            'transfer_no' => ['required', 'string', 'max:60'],
            'transfer_date' => ['required', 'date'],
            'source_warehouse_id' => ['required', 'integer', 'different:destination_warehouse_id'],
            'destination_warehouse_id' => ['required', 'integer'],
            'notes' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_id' => ['required', 'integer', 'distinct'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
        ]);

        $transferId = DB::transaction(function () use ($companyId, $data, $request) {
            $source = $this->warehouse($companyId, $data['source_warehouse_id']);
            $destination = $this->warehouse($companyId, $data['destination_warehouse_id']);
            $now = now();
            $transferId = DB::table('inventory_transfers')->insertGetId([
                'company_id' => $companyId,
                'source_warehouse_id' => $source->id,
                'destination_warehouse_id' => $destination->id,
                'created_by' => $request->user()->id,
                'transfer_no' => $data['transfer_no'],
                'transfer_date' => $data['transfer_date'],
                'status' => 'posted',
                'notes' => $data['notes'] ?? null,
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['items'] as $item) {
                $material = DB::table('materials')->where('company_id', $companyId)->where('id', $item['material_id'])->first();
                abort_if(! $material, 422, 'Select a material belonging to your company.');
                $sourceBalance = DB::table('inventory_balances')->where('warehouse_id', $source->id)->where('material_id', $material->id)->lockForUpdate()->first();
                abort_if(! $sourceBalance || (float) $sourceBalance->quantity_on_hand < (float) $item['quantity'], 422, "Insufficient stock for {$material->name}.");

                DB::table('inventory_transfer_items')->insert([
                    'inventory_transfer_id' => $transferId,
                    'material_id' => $material->id,
                    'quantity' => $item['quantity'],
                    'unit_cost' => $sourceBalance->average_unit_cost,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                DB::table('inventory_balances')->where('id', $sourceBalance->id)->update([
                    'quantity_on_hand' => round((float) $sourceBalance->quantity_on_hand - (float) $item['quantity'], 4),
                    'updated_at' => $now,
                ]);

                $destinationBalance = $this->lockOrCreateBalance($destination->id, $material->id);
                $oldQuantity = (float) $destinationBalance->quantity_on_hand;
                $movedQuantity = (float) $item['quantity'];
                $newQuantity = $oldQuantity + $movedQuantity;
                $newCost = $newQuantity > 0
                    ? round((($oldQuantity * (float) $destinationBalance->average_unit_cost) + ($movedQuantity * (float) $sourceBalance->average_unit_cost)) / $newQuantity, 4)
                    : 0;
                DB::table('inventory_balances')->where('id', $destinationBalance->id)->update([
                    'quantity_on_hand' => round($newQuantity, 4),
                    'average_unit_cost' => $newCost,
                    'updated_at' => $now,
                ]);
                $this->movement($companyId, $material->id, $source->id, $destination->id, 'transfer', $movedQuantity, (float) $sourceBalance->average_unit_cost, 'inventory_transfer', $transferId, $request->user()->id, $now);
            }

            $this->audit($companyId, $request, 'posted', 'inventory_transfers', $transferId, [], ['source_warehouse_id' => $source->id, 'destination_warehouse_id' => $destination->id]);

            return $transferId;
        });

        return $this->createdResponse(DB::table('inventory_transfers')->where('id', $transferId)->first(), 'Inventory transfer posted.');
    }

    public function returnMaterials(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'return materials');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'warehouse_id' => ['required', 'integer'],
            'material_issue_id' => ['nullable', 'integer'],
            'return_no' => ['required', 'string', 'max:60'],
            'return_date' => ['required', 'date'],
            'reason' => ['nullable', 'string'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.material_id' => ['required', 'integer', 'distinct'],
            'items.*.material_issue_item_id' => ['nullable', 'integer'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
        ]);

        $returnId = DB::transaction(function () use ($companyId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $data['project_id'])->first();
            abort_if(! $project, 422, 'Project not found in your company.');
            $warehouse = $this->warehouse($companyId, $data['warehouse_id'], $project->id);
            if (! empty($data['material_issue_id'])) {
                abort_if(! DB::table('material_issues')->where('company_id', $companyId)->where('project_id', $project->id)->where('id', $data['material_issue_id'])->where('status', 'posted')->exists(), 422, 'Material issue must be posted and belong to this project.');
            }

            $now = now();
            $returnId = DB::table('material_returns')->insertGetId([
                'company_id' => $companyId,
                'project_id' => $project->id,
                'warehouse_id' => $warehouse->id,
                'material_issue_id' => $data['material_issue_id'] ?? null,
                'returned_by' => $request->user()->id,
                'return_no' => $data['return_no'],
                'return_date' => $data['return_date'],
                'status' => 'posted',
                'reason' => $data['reason'] ?? null,
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['items'] as $item) {
                $material = DB::table('materials')->where('company_id', $companyId)->where('id', $item['material_id'])->first();
                abort_if(! $material, 422, 'Select a material belonging to your company.');
                $unitCost = (float) $material->default_unit_cost;
                $issueItemId = $item['material_issue_item_id'] ?? null;
                if ($issueItemId) {
                    $issueItem = DB::table('material_issue_items')
                        ->join('material_issues', 'material_issues.id', '=', 'material_issue_items.material_issue_id')
                        ->where('material_issues.company_id', $companyId)
                        ->where('material_issue_items.id', $issueItemId)
                        ->where('material_issue_items.material_issue_id', $data['material_issue_id'] ?? 0)
                        ->where('material_issue_items.material_id', $material->id)
                        ->select('material_issue_items.*')->lockForUpdate()->first();
                    abort_if(! $issueItem, 422, 'Returned material must match an item on the selected issue.');
                    $previouslyReturned = (float) DB::table('material_return_items')
                        ->where('material_issue_item_id', $issueItemId)->sum('quantity');
                    abort_if((float) $item['quantity'] > (float) $issueItem->quantity - $previouslyReturned, 422, 'Returned quantity exceeds the unreturned issued quantity.');
                    $unitCost = (float) $issueItem->unit_cost;
                }

                DB::table('material_return_items')->insert([
                    'material_return_id' => $returnId,
                    'material_issue_item_id' => $issueItemId,
                    'material_id' => $material->id,
                    'quantity' => $item['quantity'],
                    'unit_cost' => $unitCost,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                $balance = $this->lockOrCreateBalance($warehouse->id, $material->id);
                $oldQuantity = (float) $balance->quantity_on_hand;
                $added = (float) $item['quantity'];
                $newQuantity = $oldQuantity + $added;
                $average = $newQuantity > 0
                    ? round((($oldQuantity * (float) $balance->average_unit_cost) + ($added * $unitCost)) / $newQuantity, 4)
                    : 0;
                DB::table('inventory_balances')->where('id', $balance->id)->update([
                    'quantity_on_hand' => round($newQuantity, 4),
                    'average_unit_cost' => $average,
                    'updated_at' => $now,
                ]);
                $this->movement($companyId, $material->id, null, $warehouse->id, 'return', $added, $unitCost, 'material_return', $returnId, $request->user()->id, $now);
            }

            $this->audit($companyId, $request, 'posted', 'material_returns', $returnId, [], ['project_id' => $project->id]);

            return $returnId;
        });

        return $this->createdResponse(DB::table('material_returns')->where('id', $returnId)->first(), 'Material return posted; inventory updated.');
    }

    public function adjustStock(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'adjust inventory');
        $data = $request->validate([
            'adjustment_no' => ['required', 'string', 'max:60'],
            'adjustment_date' => ['required', 'date'],
            'warehouse_id' => ['required', 'integer'],
            'material_id' => ['required', 'integer'],
            'quantity_delta' => ['required', 'numeric', 'not_in:0'],
            'unit_cost' => ['nullable', 'numeric', 'gte:0'],
            'reason' => ['required', 'string', 'max:2000'],
        ]);

        $adjustmentId = DB::transaction(function () use ($companyId, $data, $request) {
            $warehouse = $this->warehouse($companyId, $data['warehouse_id']);
            $material = DB::table('materials')->where('company_id', $companyId)->where('id', $data['material_id'])->first();
            abort_if(! $material, 422, 'Material not found in your company.');
            $balance = $this->lockOrCreateBalance($warehouse->id, $material->id);
            $delta = (float) $data['quantity_delta'];
            $newQuantity = round((float) $balance->quantity_on_hand + $delta, 4);
            abort_if($newQuantity < 0, 422, 'Stock adjustment cannot make the warehouse balance negative.');
            $unitCost = (float) ($data['unit_cost'] ?? $balance->average_unit_cost);

            $now = now();
            $adjustmentId = DB::table('stock_adjustments')->insertGetId([
                'company_id' => $companyId,
                'warehouse_id' => $warehouse->id,
                'material_id' => $material->id,
                'adjusted_by' => $request->user()->id,
                'adjustment_no' => $data['adjustment_no'],
                'adjustment_date' => $data['adjustment_date'],
                'quantity_delta' => $delta,
                'unit_cost' => $unitCost,
                'reason' => $data['reason'],
                'status' => 'posted',
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $oldQuantity = (float) $balance->quantity_on_hand;
            $newAverage = $delta > 0 && $newQuantity > 0
                ? round((($oldQuantity * (float) $balance->average_unit_cost) + ($delta * $unitCost)) / $newQuantity, 4)
                : (float) $balance->average_unit_cost;
            DB::table('inventory_balances')->where('id', $balance->id)->update([
                'quantity_on_hand' => $newQuantity,
                'average_unit_cost' => $newAverage,
                'updated_at' => $now,
            ]);
            $this->movement($companyId, $material->id, $delta < 0 ? $warehouse->id : null, $delta > 0 ? $warehouse->id : null, 'adjustment', abs($delta), $unitCost, 'stock_adjustment', $adjustmentId, $request->user()->id, $now);
            $this->audit($companyId, $request, 'posted', 'stock_adjustments', $adjustmentId, ['quantity_on_hand' => $oldQuantity], ['quantity_on_hand' => $newQuantity]);

            return $adjustmentId;
        });

        return $this->createdResponse(DB::table('stock_adjustments')->where('id', $adjustmentId)->first(), 'Stock adjustment posted.');
    }

    public function createSupplierInvoice(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create supplier invoices');
        $data = $request->validate([
            'supplier_id' => ['required', 'integer'],
            'purchase_order_id' => ['nullable', 'integer'],
            'invoice_no' => ['required', 'string', 'max:80'],
            'supplier_invoice_no' => ['required', 'string', 'max:100'],
            'invoice_date' => ['required', 'date'],
            'due_date' => ['nullable', 'date', 'after_or_equal:invoice_date'],
            'tax_amount' => ['nullable', 'numeric', 'min:0'],
            'items' => ['required', 'array', 'min:1', 'max:200'],
            'items.*.purchase_order_item_id' => ['nullable', 'integer'],
            'items.*.material_id' => ['nullable', 'integer'],
            'items.*.description' => ['required', 'string', 'max:255'],
            'items.*.quantity' => ['required', 'numeric', 'gt:0'],
            'items.*.unit_price' => ['required', 'numeric', 'gte:0'],
        ]);

        $invoiceId = DB::transaction(function () use ($companyId, $data, $request) {
            $supplier = DB::table('suppliers')->where('company_id', $companyId)->where('id', $data['supplier_id'])->first();
            abort_if(! $supplier, 422, 'Supplier not found in your company.');
            $purchaseOrder = null;
            if (! empty($data['purchase_order_id'])) {
                $purchaseOrder = DB::table('purchase_orders')->where('company_id', $companyId)->where('id', $data['purchase_order_id'])->lockForUpdate()->first();
                abort_if(! $purchaseOrder || (int) $purchaseOrder->supplier_id !== (int) $supplier->id, 422, 'Purchase order must belong to this supplier and company.');
                abort_unless(in_array($purchaseOrder->status, ['partially_received', 'received'], true), 409, 'Supplier invoices can only be recorded against received goods.');
            }

            $subtotal = 0;
            $invoiceLines = [];
            foreach ($data['items'] as $item) {
                $materialId = $item['material_id'] ?? null;
                if ($purchaseOrder) {
                    abort_if(empty($item['purchase_order_item_id']), 422, 'Each goods invoice line must reference a purchase-order item.');
                    $poItem = DB::table('purchase_order_items')
                        ->where('purchase_order_id', $purchaseOrder->id)
                        ->where('id', $item['purchase_order_item_id'])->lockForUpdate()->first();
                    abort_if(! $poItem, 422, 'An invoice line does not belong to the selected purchase order.');
                    $alreadyInvoiced = (float) DB::table('supplier_invoice_items')
                        ->join('supplier_invoices', 'supplier_invoices.id', '=', 'supplier_invoice_items.supplier_invoice_id')
                        ->where('supplier_invoice_items.purchase_order_item_id', $poItem->id)
                        ->whereNotIn('supplier_invoices.status', ['rejected', 'cancelled'])
                        ->sum('supplier_invoice_items.quantity');
                    $receivedUninvoiced = round((float) $poItem->quantity_received - $alreadyInvoiced, 4);
                    abort_if($receivedUninvoiced <= 0 || (float) $item['quantity'] > $receivedUninvoiced, 422, 'Invoice quantity cannot exceed received goods not already invoiced.');
                    abort_if($materialId !== null && (int) $materialId !== (int) $poItem->material_id, 422, 'Invoice material does not match its purchase-order item.');
                    $materialId = $poItem->material_id;
                } elseif ($materialId !== null) {
                    abort_if(! DB::table('materials')->where('company_id', $companyId)->where('id', $materialId)->exists(), 422, 'An invoice material does not belong to your company.');
                }
                $subtotal += round((float) $item['quantity'] * (float) $item['unit_price'], 2);
                $invoiceLines[] = [
                    'purchase_order_item_id' => $item['purchase_order_item_id'] ?? null,
                    'material_id' => $materialId,
                    'description' => $item['description'],
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'line_total' => round((float) $item['quantity'] * (float) $item['unit_price'], 2),
                ];
            }
            $tax = (float) ($data['tax_amount'] ?? 0);
            $now = now();
            $invoiceId = DB::table('supplier_invoices')->insertGetId([
                'company_id' => $companyId,
                'supplier_id' => $supplier->id,
                'purchase_order_id' => $purchaseOrder?->id,
                'invoice_no' => $data['invoice_no'],
                'supplier_invoice_no' => $data['supplier_invoice_no'],
                'invoice_date' => $data['invoice_date'],
                'due_date' => $data['due_date'] ?? null,
                'subtotal' => $subtotal,
                'tax_amount' => $tax,
                'total_amount' => round($subtotal + $tax, 2),
                'status' => 'pending',
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($invoiceLines as $item) {
                DB::table('supplier_invoice_items')->insert([
                    'supplier_invoice_id' => $invoiceId,
                    'purchase_order_item_id' => $item['purchase_order_item_id'],
                    'material_id' => $item['material_id'],
                    'description' => $item['description'],
                    'quantity' => $item['quantity'],
                    'unit_price' => $item['unit_price'],
                    'line_total' => $item['line_total'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            $this->audit($companyId, $request, 'created', 'supplier_invoices', $invoiceId, [], ['total_amount' => $subtotal + $tax]);

            return $invoiceId;
        });

        return $this->createdResponse(DB::table('supplier_invoices')->where('id', $invoiceId)->first(), 'Supplier invoice recorded separately from the purchase order and goods receipt.');
    }

    public function approveSupplierInvoice(Request $request, int $invoiceId)
    {
        $companyId = $this->authorizeCompany($request, 'approve supplier invoices');

        $invoice = DB::transaction(function () use ($companyId, $invoiceId, $request) {
            $invoice = DB::table('supplier_invoices')->where('company_id', $companyId)->where('id', $invoiceId)->lockForUpdate()->first();
            abort_if(! $invoice, 404, 'Supplier invoice not found.');
            abort_unless($invoice->status === 'pending', 409, 'Only pending supplier invoices can be approved.');
            DB::table('supplier_invoices')->where('id', $invoice->id)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'approved', 'supplier_invoices', $invoiceId, ['status' => 'pending'], ['status' => 'approved']);

            return DB::table('supplier_invoices')->where('id', $invoiceId)->first();
        });

        return $this->successResponse($invoice, 'Supplier invoice approved.');
    }

    public function decideExpense(Request $request, int $expenseId)
    {
        $companyId = $this->authorizeCompany($request, 'approve construction expenses');
        $data = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'reason' => ['nullable', 'string', 'max:2000'],
        ]);

        $expense = DB::transaction(function () use ($companyId, $expenseId, $data, $request) {
            $expense = DB::table('construction_expenses')->where('company_id', $companyId)->where('id', $expenseId)->lockForUpdate()->first();
            abort_if(! $expense, 404, 'Project expense not found.');
            abort_unless($expense->status === 'pending', 409, 'Only pending project expenses can be approved or rejected.');
            DB::table('construction_expenses')->where('id', $expenseId)->update([
                'status' => $data['decision'],
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, $data['decision'], 'construction_expenses', $expenseId, ['status' => 'pending'], ['status' => $data['decision'], 'reason' => $data['reason'] ?? null]);

            return DB::table('construction_expenses')->where('id', $expenseId)->first();
        });

        return $this->successResponse($expense, 'Project expense decision recorded.');
    }

    public function payExpense(Request $request, int $expenseId)
    {
        $companyId = $this->authorizeCompany($request, 'pay construction expenses');
        $data = $request->validate([
            'payment_no' => ['required', 'string', 'max:60'],
            'payment_date' => ['required', 'date'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'payment_method' => ['required', 'in:cash,bank,cheque,mobile'],
            'cash_account_id' => ['nullable', 'integer'],
            'bank_account_id' => ['nullable', 'integer'],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);
        abort_unless(((bool) ($data['cash_account_id'] ?? null)) !== ((bool) ($data['bank_account_id'] ?? null)), 422, 'Select exactly one cash or bank account.');

        $paymentId = DB::transaction(function () use ($companyId, $expenseId, $data, $request) {
            $expense = DB::table('construction_expenses')->where('company_id', $companyId)->where('id', $expenseId)->lockForUpdate()->first();
            abort_if(! $expense, 404, 'Project expense not found.');
            abort_unless(in_array($expense->status, ['approved', 'partially_paid'], true), 409, 'Only approved expenses can be paid.');
            $allocated = (float) DB::table('payment_allocations')
                ->join('payments', 'payments.id', '=', 'payment_allocations.payment_id')
                ->where('payments.company_id', $companyId)
                ->where('payment_allocations.target_type', 'construction_expense')
                ->where('payment_allocations.target_id', $expenseId)
                ->where('payments.status', 'posted')
                ->sum('payment_allocations.amount');
            $outstanding = round((float) $expense->amount - $allocated, 2);
            abort_if((float) $data['amount'] > $outstanding, 422, 'Payment exceeds the outstanding project expense balance.');

            $cashId = $data['cash_account_id'] ?? null;
            $bankId = $data['bank_account_id'] ?? null;
            if ($cashId) {
                abort_unless($data['payment_method'] === 'cash', 422, 'Cash payments must use a cash account.');
                abort_if(! DB::table('cash_accounts')->where('company_id', $companyId)->where('id', $cashId)->where('is_active', true)->exists(), 422, 'Cash account is inactive or belongs to another company.');
            } else {
                abort_unless($data['payment_method'] !== 'cash', 422, 'Select a cash account when the payment method is cash.');
                abort_if(! DB::table('bank_accounts')->where('company_id', $companyId)->where('id', $bankId)->where('is_active', true)->exists(), 422, 'Bank account is inactive or belongs to another company.');
            }

            $now = now();
            $paymentId = DB::table('payments')->insertGetId([
                'company_id' => $companyId,
                'cash_account_id' => $cashId,
                'bank_account_id' => $bankId,
                'payment_no' => $data['payment_no'],
                'payment_date' => $data['payment_date'],
                'amount' => $data['amount'],
                'payment_method' => $data['payment_method'],
                'reference' => $data['reference'] ?? null,
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('payment_allocations')->insert([
                'payment_id' => $paymentId,
                'target_type' => 'construction_expense',
                'target_id' => $expenseId,
                'amount' => $data['amount'],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('construction_expenses')->where('id', $expenseId)->update([
                'status' => (float) $data['amount'] + $allocated >= (float) $expense->amount ? 'paid' : 'partially_paid',
                'payment_id' => $paymentId,
                'updated_at' => $now,
            ]);
            $this->audit($companyId, $request, 'paid', 'construction_expenses', $expenseId, ['outstanding_amount' => $outstanding], ['payment_id' => $paymentId, 'amount' => $data['amount']]);

            return $paymentId;
        });

        return $this->createdResponse(DB::table('payments')->where('id', $paymentId)->first(), 'Project expense payment posted.');
    }

    public function paySupplierInvoice(Request $request, int $invoiceId)
    {
        $companyId = $this->authorizeCompany($request, 'pay supplier invoices');
        $data = $request->validate([
            'payment_no' => ['required', 'string', 'max:60'],
            'payment_date' => ['required', 'date'],
            'amount' => ['required', 'numeric', 'gt:0'],
            'payment_method' => ['required', 'in:cash,bank,cheque,mobile'],
            'cash_account_id' => ['nullable', 'integer'],
            'bank_account_id' => ['nullable', 'integer'],
            'reference' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string'],
        ]);
        abort_unless(((bool) ($data['cash_account_id'] ?? null)) !== ((bool) ($data['bank_account_id'] ?? null)), 422, 'Select exactly one cash or bank account.');

        $paymentId = DB::transaction(function () use ($companyId, $invoiceId, $data, $request) {
            $invoice = DB::table('supplier_invoices')->where('company_id', $companyId)->where('id', $invoiceId)->lockForUpdate()->first();
            abort_if(! $invoice, 404, 'Supplier invoice not found.');
            abort_unless(in_array($invoice->status, ['approved', 'partially_paid'], true), 409, 'Only approved unpaid invoices can be paid.');
            $allocated = (float) DB::table('payment_allocations')
                ->join('payments', 'payments.id', '=', 'payment_allocations.payment_id')
                ->where('payments.company_id', $companyId)
                ->where('payment_allocations.target_type', 'supplier_invoice')
                ->where('payment_allocations.target_id', $invoiceId)
                ->where('payments.status', 'posted')
                ->sum('payment_allocations.amount');
            $outstanding = round((float) $invoice->total_amount - $allocated, 2);
            abort_if((float) $data['amount'] > $outstanding, 422, 'Payment exceeds the outstanding supplier invoice balance.');

            if (! empty($data['cash_account_id'])) {
                abort_unless($data['payment_method'] === 'cash', 422, 'Cash payments must use a cash account.');
                abort_if(! DB::table('cash_accounts')->where('company_id', $companyId)->where('id', $data['cash_account_id'])->where('is_active', true)->exists(), 422, 'Cash account is inactive or belongs to another company.');
            } else {
                abort_unless($data['payment_method'] !== 'cash', 422, 'Select a cash account when the payment method is cash.');
                abort_if(! DB::table('bank_accounts')->where('company_id', $companyId)->where('id', $data['bank_account_id'])->where('is_active', true)->exists(), 422, 'Bank account is inactive or belongs to another company.');
            }

            $now = now();
            $paymentId = DB::table('payments')->insertGetId([
                'company_id' => $companyId,
                'supplier_id' => $invoice->supplier_id,
                'cash_account_id' => $data['cash_account_id'] ?? null,
                'bank_account_id' => $data['bank_account_id'] ?? null,
                'payment_no' => $data['payment_no'],
                'payment_date' => $data['payment_date'],
                'amount' => $data['amount'],
                'payment_method' => $data['payment_method'],
                'reference' => $data['reference'] ?? null,
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'notes' => $data['notes'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('payment_allocations')->insert([
                'payment_id' => $paymentId,
                'target_type' => 'supplier_invoice',
                'target_id' => $invoiceId,
                'amount' => $data['amount'],
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $newStatus = (float) $data['amount'] + $allocated >= (float) $invoice->total_amount ? 'paid' : 'partially_paid';
            DB::table('supplier_invoices')->where('id', $invoiceId)->update(['status' => $newStatus, 'updated_at' => $now]);
            $this->audit($companyId, $request, 'posted', 'payments', $paymentId, [], ['supplier_invoice_id' => $invoiceId, 'amount' => $data['amount']]);

            return $paymentId;
        });

        return $this->createdResponse(DB::table('payments')->where('id', $paymentId)->first(), 'Supplier payment posted and allocated.');
    }

    public function approveAttendance(Request $request, int $attendanceId)
    {
        $companyId = $this->authorizeCompany($request, 'approve attendance');

        $attendance = DB::transaction(function () use ($companyId, $attendanceId, $request) {
            $attendance = DB::table('attendance')->where('company_id', $companyId)->where('id', $attendanceId)->lockForUpdate()->first();
            abort_if(! $attendance, 404, 'Attendance record not found.');
            abort_unless($attendance->status === 'draft', 409, 'Only draft attendance can be approved.');
            abort_unless(DB::table('attendance_details')->where('attendance_id', $attendanceId)->exists(), 422, 'Attendance requires at least one employee entry.');
            DB::table('attendance')->where('id', $attendanceId)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'approved', 'attendance', $attendanceId, ['status' => 'draft'], ['status' => 'approved']);

            return DB::table('attendance')->where('id', $attendanceId)->first();
        });

        return $this->successResponse($attendance, 'Attendance approved.');
    }

    public function recordAttendance(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'create attendance');
        $data = $request->validate([
            'project_id' => ['required', 'integer'],
            'attendance_date' => ['required', 'date'],
            'notes' => ['nullable', 'string'],
            'employees' => ['required', 'array', 'min:1', 'max:500'],
            'employees.*.employee_id' => ['required', 'integer', 'distinct'],
            'employees.*.work_activity_id' => ['nullable', 'integer'],
            'employees.*.status' => ['required', 'in:present,absent,leave,holiday'],
            'employees.*.regular_hours' => ['required', 'numeric', 'min:0', 'max:24'],
            'employees.*.overtime_hours' => ['nullable', 'numeric', 'min:0', 'max:24'],
            'employees.*.notes' => ['nullable', 'string'],
        ]);

        $attendanceId = DB::transaction(function () use ($companyId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $data['project_id'])->first();
            abort_if(! $project, 422, 'Project not found in your company.');
            foreach ($data['employees'] as $employee) {
                abort_if(! DB::table('employees')->where('company_id', $companyId)->where('id', $employee['employee_id'])->where('status', 'active')->exists(), 422, 'An attendance employee is inactive or belongs to another company.');
                if (! empty($employee['work_activity_id'])) {
                    abort_if(! DB::table('work_activities')->where('project_id', $project->id)->where('id', $employee['work_activity_id'])->exists(), 422, 'An attendance activity does not belong to the selected project.');
                }
            }

            $now = now();
            $attendanceId = DB::table('attendance')->insertGetId([
                'company_id' => $companyId,
                'project_id' => $project->id,
                'attendance_date' => $data['attendance_date'],
                'status' => 'draft',
                'recorded_by' => $request->user()->id,
                'notes' => $data['notes'] ?? null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            foreach ($data['employees'] as $employee) {
                DB::table('attendance_details')->insert([
                    'attendance_id' => $attendanceId,
                    'employee_id' => $employee['employee_id'],
                    'work_activity_id' => $employee['work_activity_id'] ?? null,
                    'status' => $employee['status'],
                    'regular_hours' => $employee['regular_hours'],
                    'overtime_hours' => $employee['overtime_hours'] ?? 0,
                    'notes' => $employee['notes'] ?? null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            $this->audit($companyId, $request, 'created', 'attendance', $attendanceId, [], ['project_id' => $project->id, 'attendance_date' => $data['attendance_date']]);

            return $attendanceId;
        });

        return $this->createdResponse(DB::table('attendance')->where('id', $attendanceId)->first(), 'Attendance recorded as draft. Approval is required before payroll generation.');
    }

    public function recordActivityProgress(Request $request, int $activityId)
    {
        $companyId = $this->authorizeCompany($request, 'edit work activities');
        $data = $request->validate([
            'progress_date' => ['required', 'date'],
            'quantity_completed' => ['required', 'numeric', 'min:0'],
            'percent_complete' => ['required', 'numeric', 'between:0,100'],
            'notes' => ['nullable', 'string'],
        ]);

        $activity = DB::table('work_activities')
            ->join('projects', 'projects.id', '=', 'work_activities.project_id')
            ->where('projects.company_id', $companyId)
            ->where('work_activities.id', $activityId)
            ->select('work_activities.*')->first();
        abort_if(! $activity, 404, 'Work activity not found.');
        abort_if($activity->planned_quantity > 0 && (float) $data['quantity_completed'] > (float) $activity->planned_quantity, 422, 'Completed quantity cannot exceed the planned activity quantity.');

        $id = DB::table('activity_progress')->insertGetId([
            'work_activity_id' => $activity->id,
            'progress_date' => $data['progress_date'],
            'quantity_completed' => $data['quantity_completed'],
            'percent_complete' => $data['percent_complete'],
            'notes' => $data['notes'] ?? null,
            'reported_by' => $request->user()->id,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->audit($companyId, $request, 'reported', 'activity_progress', $id, [], ['work_activity_id' => $activity->id, 'percent_complete' => $data['percent_complete']]);

        return $this->createdResponse(DB::table('activity_progress')->where('id', $id)->first(), 'Activity progress recorded.');
    }

    public function changeProjectStatus(Request $request, int $projectId)
    {
        $companyId = $this->authorizeCompany($request, 'manage project status');
        $data = $request->validate([
            'status' => ['required', 'in:planning,active,on_hold,completed,cancelled'],
            'reason' => ['nullable', 'string', 'max:2000'],
        ]);

        $project = DB::transaction(function () use ($companyId, $projectId, $data, $request) {
            $project = DB::table('projects')->where('company_id', $companyId)->where('id', $projectId)->lockForUpdate()->first();
            abort_if(! $project, 404, 'Project not found.');
            $allowed = [
                'planning' => ['active', 'cancelled'],
                'active' => ['on_hold', 'completed', 'cancelled'],
                'on_hold' => ['active', 'cancelled'],
                'completed' => [],
                'cancelled' => [],
            ];
            abort_unless(in_array($data['status'], $allowed[$project->status] ?? [], true), 409, "Project cannot move from {$project->status} to {$data['status']}.");

            $now = now();
            $changes = ['status' => $data['status'], 'updated_at' => $now];
            if ($data['status'] === 'active' && ! $project->actual_start_date) {
                $changes['actual_start_date'] = $now->toDateString();
            }
            if (in_array($data['status'], ['completed', 'cancelled'], true)) {
                $changes['actual_end_date'] = $now->toDateString();
            }
            DB::table('projects')->where('id', $projectId)->update($changes);
            DB::table('project_status_history')->insert([
                'project_id' => $projectId,
                'from_status' => $project->status,
                'to_status' => $data['status'],
                'reason' => $data['reason'] ?? null,
                'changed_by' => $request->user()->id,
                'created_at' => $now,
            ]);
            $this->audit($companyId, $request, 'status_changed', 'projects', $projectId, ['status' => $project->status], ['status' => $data['status']]);

            return DB::table('projects')->where('id', $projectId)->first();
        });

        return $this->successResponse($project, 'Project status updated.');
    }

    public function generatePayroll(Request $request, int $periodId)
    {
        $companyId = $this->authorizeCompany($request, 'create payroll');

        $created = DB::transaction(function () use ($companyId, $periodId, $request) {
            $period = DB::table('payroll_periods')->where('company_id', $companyId)->where('id', $periodId)->lockForUpdate()->first();
            abort_if(! $period, 404, 'Payroll period not found.');
            abort_unless($period->status === 'draft', 409, 'Payroll can only be generated for a draft period.');

            $attendance = DB::table('attendance_details')
                ->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
                ->where('attendance.company_id', $companyId)
                ->where('attendance.status', 'approved')
                ->whereBetween('attendance.attendance_date', [$period->start_date, $period->end_date])
                ->select('attendance_details.employee_id')
                ->selectRaw('SUM(CASE WHEN attendance_details.status = ? THEN attendance_details.regular_hours ELSE 0 END) AS regular_hours', ['present'])
                ->selectRaw('SUM(CASE WHEN attendance_details.status = ? THEN attendance_details.overtime_hours ELSE 0 END) AS overtime_hours', ['present'])
                ->selectRaw('COUNT(DISTINCT CASE WHEN attendance_details.status = ? THEN attendance.attendance_date END) AS present_days', ['present'])
                ->selectRaw('COUNT(DISTINCT attendance.project_id) AS project_count')
                ->selectRaw('MAX(attendance.project_id) AS project_id')
                ->groupBy('attendance_details.employee_id')
                ->get();
            abort_if($attendance->isEmpty(), 422, 'No approved attendance exists in this payroll period.');

            $createdIds = [];
            foreach ($attendance as $row) {
                $employee = DB::table('employees')->where('company_id', $companyId)->where('id', $row->employee_id)->where('status', 'active')->first();
                if (! $employee) {
                    continue;
                }
                $wage = DB::table('employee_wages')->where('employee_id', $employee->id)
                    ->where('effective_from', '<=', $period->end_date)
                    ->where(function ($query) use ($period) {
                        $query->whereNull('effective_to')->orWhere('effective_to', '>=', $period->start_date);
                    })->orderByDesc('effective_from')->first();
                abort_if(! $wage, 422, "No effective wage is configured for employee {$employee->employee_no}.");

                $regularHours = (float) $row->regular_hours;
                $overtimeHours = (float) $row->overtime_hours;
                $basic = match ($wage->wage_type) {
                    'hourly' => round($regularHours * (float) $wage->rate, 2),
                    'daily' => round((int) $row->present_days * (float) $wage->rate, 2),
                    'monthly' => (float) $wage->rate,
                    default => throw ValidationException::withMessages(['wage' => ["Unsupported wage type {$wage->wage_type}."]]),
                };
                $overtime = round($overtimeHours * (float) $wage->rate * (float) $wage->overtime_multiplier, 2);
                $recordId = DB::table('payroll_records')->insertGetId([
                    'payroll_period_id' => $periodId,
                    'employee_id' => $employee->id,
                    'project_id' => (int) $row->project_count === 1 ? $row->project_id : null,
                    'regular_hours' => $regularHours,
                    'overtime_hours' => $overtimeHours,
                    'basic_amount' => $basic,
                    'allowances' => $overtime,
                    'deductions' => 0,
                    'net_amount' => round($basic + $overtime, 2),
                    'status' => 'draft',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
                $createdIds[] = $recordId;
            }

            abort_if($createdIds === [], 422, 'No active employee with approved attendance and an effective wage was found.');
            $this->audit($companyId, $request, 'generated', 'payroll_periods', $periodId, [], ['record_ids' => $createdIds]);

            return $createdIds;
        });

        return $this->createdResponse(['created' => count($created), 'payroll_record_ids' => $created], 'Payroll records generated from approved attendance.');
    }

    public function approvePayroll(Request $request, int $periodId)
    {
        $companyId = $this->authorizeCompany($request, 'approve payroll');

        $period = DB::transaction(function () use ($companyId, $periodId, $request) {
            $period = DB::table('payroll_periods')->where('company_id', $companyId)->where('id', $periodId)->lockForUpdate()->first();
            abort_if(! $period, 404, 'Payroll period not found.');
            abort_unless($period->status === 'draft', 409, 'Only draft payroll periods can be approved.');
            abort_unless(DB::table('payroll_records')->where('payroll_period_id', $periodId)->where('status', 'draft')->exists(), 422, 'There are no draft payroll records to approve.');
            DB::table('payroll_records')->where('payroll_period_id', $periodId)->where('status', 'draft')->update(['status' => 'approved', 'updated_at' => now()]);
            DB::table('payroll_periods')->where('id', $periodId)->update([
                'status' => 'approved',
                'approved_by' => $request->user()->id,
                'approved_at' => now(),
                'updated_at' => now(),
            ]);
            $this->audit($companyId, $request, 'approved', 'payroll_periods', $periodId, ['status' => 'draft'], ['status' => 'approved']);

            return DB::table('payroll_periods')->where('id', $periodId)->first();
        });

        return $this->successResponse($period, 'Payroll period approved.');
    }

    public function payPayrollRecord(Request $request, int $recordId)
    {
        $companyId = $this->authorizeCompany($request, 'pay payroll');
        $data = $request->validate([
            'payment_no' => ['required', 'string', 'max:60'],
            'payment_date' => ['required', 'date'],
            'payment_method' => ['required', 'in:cash,bank,cheque,mobile'],
            'cash_account_id' => ['nullable', 'integer'],
            'bank_account_id' => ['nullable', 'integer'],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);
        abort_unless(((bool) ($data['cash_account_id'] ?? null)) !== ((bool) ($data['bank_account_id'] ?? null)), 422, 'Select exactly one cash or bank account.');

        $paymentId = DB::transaction(function () use ($companyId, $recordId, $data, $request) {
            $record = DB::table('payroll_records')
                ->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
                ->where('payroll_periods.company_id', $companyId)
                ->where('payroll_records.id', $recordId)
                ->select('payroll_records.*', 'payroll_periods.status as period_status')
                ->lockForUpdate()->first();
            abort_if(! $record, 404, 'Payroll record not found.');
            abort_unless($record->status === 'approved' && $record->period_status === 'approved', 409, 'Only approved payroll records can be paid.');

            if (! empty($data['cash_account_id'])) {
                abort_unless($data['payment_method'] === 'cash', 422, 'Cash payments must use a cash account.');
                abort_if(! DB::table('cash_accounts')->where('company_id', $companyId)->where('id', $data['cash_account_id'])->where('is_active', true)->exists(), 422, 'Cash account is inactive or belongs to another company.');
            } else {
                abort_unless($data['payment_method'] !== 'cash', 422, 'Select a cash account when the payment method is cash.');
                abort_if(! DB::table('bank_accounts')->where('company_id', $companyId)->where('id', $data['bank_account_id'])->where('is_active', true)->exists(), 422, 'Bank account is inactive or belongs to another company.');
            }

            $now = now();
            $paymentId = DB::table('payments')->insertGetId([
                'company_id' => $companyId,
                'cash_account_id' => $data['cash_account_id'] ?? null,
                'bank_account_id' => $data['bank_account_id'] ?? null,
                'payment_no' => $data['payment_no'],
                'payment_date' => $data['payment_date'],
                'amount' => $record->net_amount,
                'payment_method' => $data['payment_method'],
                'reference' => $data['reference'] ?? null,
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('payroll_payments')->insert([
                'payroll_record_id' => $recordId,
                'payment_id' => $paymentId,
                'amount' => $record->net_amount,
                'paid_at' => $data['payment_date'],
                'reference' => $data['reference'] ?? null,
                'paid_by' => $request->user()->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('payment_allocations')->insert([
                'payment_id' => $paymentId,
                'target_type' => 'payroll_record',
                'target_id' => $recordId,
                'amount' => $record->net_amount,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            DB::table('payroll_records')->where('id', $recordId)->update(['status' => 'paid', 'updated_at' => $now]);
            $this->audit($companyId, $request, 'paid', 'payroll_records', $recordId, ['status' => 'approved'], ['status' => 'paid', 'payment_id' => $paymentId]);

            return $paymentId;
        });

        return $this->createdResponse(DB::table('payments')->where('id', $paymentId)->first(), 'Payroll payment posted.');
    }

    public function listPayrollRecords(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'view payroll periods');
        $query = DB::table('payroll_records')
            ->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
            ->join('employees', 'employees.id', '=', 'payroll_records.employee_id')
            ->where('payroll_periods.company_id', $companyId)
            ->when($request->filled('payroll_period_id'), fn ($q) => $q->where('payroll_records.payroll_period_id', (int) $request->input('payroll_period_id')))
            ->select(
                'payroll_records.*',
                'payroll_periods.name as period_name',
                'payroll_periods.payment_date',
                'employees.employee_no',
                DB::raw("CONCAT(employees.first_name, ' ', employees.last_name) as employee_name")
            )
            ->orderByDesc('payroll_records.id');

        return response()->json($query->paginate((int) $request->input('per_page', 100)));
    }

    public function recordPayroll(Request $request, int $periodId)
    {
        $companyId = $this->authorizeCompany($request, 'create payroll');
        $data = $request->validate([
            'mode' => ['required', 'in:single,all'],
            'employee_id' => ['required_if:mode,single', 'nullable', 'integer'],
            'project_id' => ['nullable', 'integer'],
            'basic_amount' => ['nullable', 'numeric', 'min:0'],
            'allowances' => ['nullable', 'numeric', 'min:0'],
            'deductions' => ['nullable', 'numeric', 'min:0'],
            'items' => ['nullable', 'array'],
            'items.*.employee_id' => ['required', 'integer'],
            'items.*.basic_amount' => ['required', 'numeric', 'min:0'],
            'items.*.allowances' => ['nullable', 'numeric', 'min:0'],
            'items.*.deductions' => ['nullable', 'numeric', 'min:0'],
        ]);

        $count = DB::transaction(function () use ($companyId, $periodId, $data, $request) {
            $period = DB::table('payroll_periods')->where('company_id', $companyId)->where('id', $periodId)->lockForUpdate()->first();
            abort_if(! $period, 404, 'Payroll period not found.');
            abort_if($period->status === 'paid', 409, 'This payroll period is already paid.');

            $rowsToSave = [];
            if ($data['mode'] === 'single') {
                $emp = DB::table('employees')->where('company_id', $companyId)->where('id', $data['employee_id'])->first();
                abort_if(! $emp, 422, 'Selected employee not found.');
                $rowsToSave[] = [
                    'employee_id' => (int) $emp->id,
                    'project_id' => $data['project_id'] ?? null,
                    'basic_amount' => round((float) ($data['basic_amount'] ?? 0), 2),
                    'allowances' => round((float) ($data['allowances'] ?? 0), 2),
                    'deductions' => round((float) ($data['deductions'] ?? 0), 2),
                ];
            } else {
                $items = $data['items'] ?? [];
                if ($items !== []) {
                    foreach ($items as $item) {
                        $empExists = DB::table('employees')->where('company_id', $companyId)->where('id', $item['employee_id'])->exists();
                        if (! $empExists) {
                            continue;
                        }
                        $rowsToSave[] = [
                            'employee_id' => (int) $item['employee_id'],
                            'project_id' => $data['project_id'] ?? null,
                            'basic_amount' => round((float) $item['basic_amount'], 2),
                            'allowances' => round((float) ($item['allowances'] ?? 0), 2),
                            'deductions' => round((float) ($item['deductions'] ?? 0), 2),
                        ];
                    }
                } else {
                    $activeEmployees = DB::table('employees')
                        ->where('company_id', $companyId)
                        ->where('status', 'active')
                        ->whereNull('deleted_at')
                        ->get();
                    abort_if($activeEmployees->isEmpty(), 422, 'No active employees found.');
                    $defaultBasic = round((float) ($data['basic_amount'] ?? 0), 2);
                    $defaultAllow = round((float) ($data['allowances'] ?? 0), 2);
                    $defaultDed = round((float) ($data['deductions'] ?? 0), 2);
                    foreach ($activeEmployees as $emp) {
                        $rowsToSave[] = [
                            'employee_id' => (int) $emp->id,
                            'project_id' => $data['project_id'] ?? null,
                            'basic_amount' => $defaultBasic,
                            'allowances' => $defaultAllow,
                            'deductions' => $defaultDed,
                        ];
                    }
                }
            }

            abort_if($rowsToSave === [], 422, 'No employee salary entries to record.');

            $now = now();
            $saved = 0;
            foreach ($rowsToSave as $entry) {
                $net = max(0, round($entry['basic_amount'] + $entry['allowances'] - $entry['deductions'], 2));
                $existing = DB::table('payroll_records')
                    ->where('payroll_period_id', $periodId)
                    ->where('employee_id', $entry['employee_id'])
                    ->first();

                if ($existing) {
                    if ($existing->status === 'paid') {
                        continue;
                    }
                    DB::table('payroll_records')->where('id', $existing->id)->update([
                        'project_id' => $entry['project_id'],
                        'basic_amount' => $entry['basic_amount'],
                        'allowances' => $entry['allowances'],
                        'deductions' => $entry['deductions'],
                        'net_amount' => $net,
                        'updated_at' => $now,
                    ]);
                } else {
                    DB::table('payroll_records')->insert([
                        'payroll_period_id' => $periodId,
                        'employee_id' => $entry['employee_id'],
                        'project_id' => $entry['project_id'],
                        'regular_hours' => 0,
                        'overtime_hours' => 0,
                        'basic_amount' => $entry['basic_amount'],
                        'allowances' => $entry['allowances'],
                        'deductions' => $entry['deductions'],
                        'net_amount' => $net,
                        'status' => $period->status === 'approved' ? 'approved' : 'draft',
                        'created_at' => $now,
                        'updated_at' => $now,
                    ]);
                }
                $saved++;
            }

            $this->audit($companyId, $request, 'recorded', 'payroll_periods', $periodId, [], ['mode' => $data['mode'], 'count' => $saved]);

            return $saved;
        });

        return $this->createdResponse(['recorded' => $count], "{$count} payroll record(s) saved.");
    }

    public function payAllPayrollRecords(Request $request, int $periodId)
    {
        $companyId = $this->authorizeCompany($request, 'pay payroll');
        $data = $request->validate([
            'payment_no' => ['required', 'string', 'max:60'],
            'payment_date' => ['required', 'date'],
            'payment_method' => ['required', 'in:cash,bank,cheque,mobile'],
            'cash_account_id' => ['nullable', 'integer'],
            'bank_account_id' => ['nullable', 'integer'],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);
        abort_unless(((bool) ($data['cash_account_id'] ?? null)) !== ((bool) ($data['bank_account_id'] ?? null)), 422, 'Select exactly one cash or bank account.');

        $result = DB::transaction(function () use ($companyId, $periodId, $data, $request) {
            $period = DB::table('payroll_periods')->where('company_id', $companyId)->where('id', $periodId)->lockForUpdate()->first();
            abort_if(! $period, 404, 'Payroll period not found.');

            if (! empty($data['cash_account_id'])) {
                abort_unless($data['payment_method'] === 'cash', 422, 'Cash payments must use a cash account.');
                abort_if(! DB::table('cash_accounts')->where('company_id', $companyId)->where('id', $data['cash_account_id'])->where('is_active', true)->exists(), 422, 'Cash account is inactive or belongs to another company.');
            } else {
                abort_unless($data['payment_method'] !== 'cash', 422, 'Select a cash account when the payment method is cash.');
                abort_if(! DB::table('bank_accounts')->where('company_id', $companyId)->where('id', $data['bank_account_id'])->where('is_active', true)->exists(), 422, 'Bank account is inactive or belongs to another company.');
            }

            $records = DB::table('payroll_records')
                ->where('payroll_period_id', $periodId)
                ->whereIn('status', ['draft', 'approved'])
                ->lockForUpdate()
                ->get();

            abort_if($records->isEmpty(), 422, 'No unpaid payroll records found in this period.');

            $now = now();
            $totalAmount = round((float) $records->sum('net_amount'), 2);
            $paymentId = DB::table('payments')->insertGetId([
                'company_id' => $companyId,
                'cash_account_id' => $data['cash_account_id'] ?? null,
                'bank_account_id' => $data['bank_account_id'] ?? null,
                'payment_no' => $data['payment_no'],
                'payment_date' => $data['payment_date'],
                'amount' => $totalAmount,
                'payment_method' => $data['payment_method'],
                'reference' => $data['reference'] ?? null,
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'approved_by' => $request->user()->id,
                'approved_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($records as $record) {
                DB::table('payroll_payments')->insert([
                    'payroll_record_id' => $record->id,
                    'payment_id' => $paymentId,
                    'amount' => $record->net_amount,
                    'paid_at' => $data['payment_date'],
                    'reference' => $data['reference'] ?? null,
                    'paid_by' => $request->user()->id,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                DB::table('payment_allocations')->insert([
                    'payment_id' => $paymentId,
                    'target_type' => 'payroll_record',
                    'target_id' => $record->id,
                    'amount' => $record->net_amount,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
                DB::table('payroll_records')->where('id', $record->id)->update(['status' => 'paid', 'updated_at' => $now]);
            }

            DB::table('payroll_periods')->where('id', $periodId)->update([
                'status' => 'paid',
                'approved_by' => $period->approved_by ?? $request->user()->id,
                'approved_at' => $period->approved_at ?? $now,
                'updated_at' => $now,
            ]);

            $this->audit($companyId, $request, 'paid_all', 'payroll_periods', $periodId, [], ['payment_id' => $paymentId, 'records' => $records->count(), 'total' => $totalAmount]);

            return ['payment_id' => $paymentId, 'paid_count' => $records->count(), 'total_amount' => $totalAmount];
        });

        return $this->createdResponse($result, "Paid {$result['paid_count']} employee salary record(s).");
    }

    public function postJournalEntry(Request $request)
    {
        $companyId = $this->authorizeCompany($request, 'post journal entries');
        $data = $request->validate([
            'entry_no' => ['required', 'string', 'max:60'],
            'entry_date' => ['required', 'date'],
            'description' => ['required', 'string', 'max:255'],
            'fiscal_period_id' => ['required', 'integer'],
            'lines' => ['required', 'array', 'min:2', 'max:200'],
            'lines.*.chart_of_account_id' => ['required', 'integer'],
            'lines.*.project_id' => ['nullable', 'integer'],
            'lines.*.description' => ['nullable', 'string'],
            'lines.*.debit' => ['required', 'numeric', 'min:0'],
            'lines.*.credit' => ['required', 'numeric', 'min:0'],
        ]);

        $entryId = DB::transaction(function () use ($companyId, $data, $request) {
            $period = DB::table('fiscal_periods')->where('company_id', $companyId)->where('id', $data['fiscal_period_id'])->lockForUpdate()->first();
            abort_if(! $period, 422, 'Fiscal period not found in your company.');
            abort_unless($period->status === 'open', 409, 'Journal entries can only be posted to an open fiscal period.');
            abort_unless($data['entry_date'] >= $period->start_date && $data['entry_date'] <= $period->end_date, 422, 'Entry date must be inside the selected fiscal period.');

            $debits = 0;
            $credits = 0;
            foreach ($data['lines'] as $line) {
                $debit = round((float) $line['debit'], 2);
                $credit = round((float) $line['credit'], 2);
                abort_unless(($debit > 0) !== ($credit > 0), 422, 'Each journal line must have either a positive debit or a positive credit, never both.');
                abort_if(! DB::table('chart_of_accounts')->where('company_id', $companyId)->where('id', $line['chart_of_account_id'])->where('is_active', true)->exists(), 422, 'A journal account is inactive or belongs to another company.');
                if (! empty($line['project_id'])) {
                    abort_if(! DB::table('projects')->where('company_id', $companyId)->where('id', $line['project_id'])->exists(), 422, 'A journal project belongs to another company.');
                }
                $debits += $debit;
                $credits += $credit;
            }
            abort_unless(round($debits, 2) === round($credits, 2) && $debits > 0, 422, 'Journal entry debits and credits must balance to the same positive amount.');

            $now = now();
            $entryId = DB::table('journal_entries')->insertGetId([
                'company_id' => $companyId,
                'fiscal_period_id' => $period->id,
                'entry_no' => $data['entry_no'],
                'entry_date' => $data['entry_date'],
                'description' => $data['description'],
                'status' => 'posted',
                'created_by' => $request->user()->id,
                'posted_by' => $request->user()->id,
                'posted_at' => $now,
                'created_at' => $now,
                'updated_at' => $now,
            ]);

            foreach ($data['lines'] as $line) {
                DB::table('journal_lines')->insert([
                    'journal_entry_id' => $entryId,
                    'chart_of_account_id' => $line['chart_of_account_id'],
                    'project_id' => $line['project_id'] ?? null,
                    'description' => $line['description'] ?? null,
                    'debit' => $line['debit'],
                    'credit' => $line['credit'],
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
            $this->audit($companyId, $request, 'posted', 'journal_entries', $entryId, [], ['debit_total' => $debits, 'credit_total' => $credits]);

            return $entryId;
        });

        return $this->createdResponse(DB::table('journal_entries')->where('id', $entryId)->first(), 'Balanced journal entry posted.');
    }

    private function authorizeCompany(Request $request, string $permission): int
    {
        abort_unless($request->user()?->can($permission), 403, "You need the \"{$permission}\" permission.");
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }

    private function warehouse(int $companyId, int $warehouseId, ?int $projectId = null): object
    {
        $warehouse = DB::table('warehouses')->where('company_id', $companyId)->where('id', $warehouseId)->where('is_active', true)->first();
        abort_if(! $warehouse, 422, 'Warehouse is inactive or belongs to another company.');
        if ($projectId !== null) {
            abort_unless($warehouse->project_id === null || (int) $warehouse->project_id === $projectId, 422, 'Warehouse does not serve the selected project.');
        }

        return $warehouse;
    }

    private function lockOrCreateBalance(int $warehouseId, int $materialId): object
    {
        DB::table('inventory_balances')->insertOrIgnore([
            'warehouse_id' => $warehouseId,
            'material_id' => $materialId,
            'quantity_on_hand' => 0,
            'average_unit_cost' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return DB::table('inventory_balances')
            ->where('warehouse_id', $warehouseId)
            ->where('material_id', $materialId)
            ->lockForUpdate()->first();
    }

    private function movement(int $companyId, int $materialId, ?int $sourceWarehouseId, ?int $destinationWarehouseId, string $type, float $quantity, float $unitCost, string $sourceType, int $sourceId, int $userId, $timestamp): void
    {
        DB::table('stock_movements')->insert([
            'company_id' => $companyId,
            'material_id' => $materialId,
            'source_warehouse_id' => $sourceWarehouseId,
            'destination_warehouse_id' => $destinationWarehouseId,
            'movement_type' => $type,
            'quantity' => $quantity,
            'unit_cost' => $unitCost,
            'source_type' => $sourceType,
            'source_id' => $sourceId,
            'recorded_by' => $userId,
            'posted_at' => $timestamp,
            'created_at' => $timestamp,
            'updated_at' => $timestamp,
        ]);
    }

    private function audit(int $companyId, Request $request, string $event, string $type, int $id, array $old, array $new): void
    {
        DB::table('audit_logs')->insert([
            'company_id' => $companyId,
            'user_id' => $request->user()->id,
            'event' => $event,
            'auditable_type' => $type,
            'auditable_id' => $id,
            'old_values' => $old ? json_encode($old, JSON_THROW_ON_ERROR) : null,
            'new_values' => $new ? json_encode($new, JSON_THROW_ON_ERROR) : null,
            'ip_address' => $request->ip(),
            'request_id' => $request->header('X-Request-Id'),
            'created_at' => now(),
        ]);
    }
}
