<?php

namespace Database\Seeders;

use Carbon\Carbon;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

class OneMonthFullSeeder extends Seeder
{
    public function run(): void
    {
        $companyId = (int) DB::table('companies')->where('code', 'DEFAULT')->value('id');
        if ($companyId < 1) {
            throw new \RuntimeException('Run ConstructionSeeder and ConstructionDemoSeeder first.');
        }

        $today = Carbon::today();
        $monthStart = $today->copy()->startOfMonth();

        DB::transaction(function () use ($companyId, $today, $monthStart): void {
            $users = DB::table('users')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $projects = DB::table('projects')->where('company_id', $companyId)->orderBy('id')->get();
            $workCategories = DB::table('work_categories')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $materials = DB::table('materials')->where('company_id', $companyId)->orderBy('id')->get();
            $employees = DB::table('employees')->where('company_id', $companyId)->orderBy('id')->get();
            $suppliers = DB::table('suppliers')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $warehouses = DB::table('warehouses')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $equipment = DB::table('equipment')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $subcontractors = DB::table('subcontractors')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $cashAccounts = DB::table('cash_accounts')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $bankAccounts = DB::table('bank_accounts')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $expenseCategories = DB::table('expense_categories')->where('company_id', $companyId)->orderBy('id')->pluck('id')->all();
            $coaExpense = (int) DB::table('chart_of_accounts')->where('company_id', $companyId)->where('account_type', 'expense')->value('id');
            $coaBank = (int) DB::table('chart_of_accounts')->where('company_id', $companyId)->where('account_type', 'asset')->value('id');

            $adminId = (int) ($users[0] ?? 1);
            $activeProjects = $projects->take(6)->values();

            // 1. Customers
            $customerNames = [
                'Wasaaradda Waxbarashada', 'Maamulka Gobolka Banaadir', 'Shirkadda Isgaarsiinta Somtel',
                'Al-Noor Real Estate Group', 'Horizon Holdings Ltd.', 'Eastgate Healthcare',
                'Maritime Cargo Co.', 'Benadir Commercial Bank', 'Jubba Logistics', 'Dhamays Properties',
            ];
            foreach ($customerNames as $i => $name) {
                $code = sprintf('SOM-CUS-%03d', $i + 1);
                DB::table('customers')->updateOrInsert(
                    ['company_id' => $companyId, 'customer_code' => $code],
                    [
                        'name' => $name,
                        'contact_name' => 'Eng. Cabdiraxmaan Maxamed',
                        'email' => sprintf('client%02d@dhamays.test', $i + 1),
                        'phone' => sprintf('+25261%07d', 5000000 + $i * 1234),
                        'tax_number' => sprintf('TAX-CUS-%04d', $i + 1),
                        'address' => 'Muqdisho, Soomaaliya',
                        'status' => 'active',
                        'image_url' => sprintf('/assets/img/profiles/avatar-%02d.jpg', ($i % 6) + 1),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
            }

            // 2. Project Members, Budgets & Work Activities
            $activityIds = [];
            foreach ($activeProjects as $pIdx => $project) {
                // Project Members
                foreach (array_slice($users, 0, 4) as $uIdx => $uid) {
                    DB::table('project_members')->updateOrInsert(
                        ['project_id' => $project->id, 'user_id' => $uid],
                        [
                            'project_role' => ['Project Manager', 'Site Engineer', 'Quantity Surveyor', 'Safety Officer'][$uIdx],
                            'joined_at' => $monthStart->toDateString(),
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                }

                // Project Budget
                $budgetAmount = (float) ($project->contract_amount ?: 120000) * 0.78;
                DB::table('project_budgets')->updateOrInsert(
                    ['project_id' => $project->id, 'version' => 1],
                    [
                        'currency_code' => 'USD',
                        'total_amount' => $budgetAmount,
                        'status' => 'approved',
                        'created_by' => $adminId,
                        'approved_by' => $adminId,
                        'approved_at' => $monthStart->copy()->addDays(1),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $budgetId = (int) DB::table('project_budgets')->where('project_id', $project->id)->where('version', 1)->value('id');

                $wcId = (int) $workCategories[$pIdx % count($workCategories)];
                DB::table('category_budgets')->updateOrInsert(
                    ['project_budget_id' => $budgetId, 'work_category_id' => $wcId],
                    ['allocated_amount' => round($budgetAmount * 0.45, 2), 'updated_at' => now(), 'created_at' => now()]
                );
                $catBudgetId = (int) DB::table('category_budgets')->where('project_budget_id', $budgetId)->where('work_category_id', $wcId)->value('id');

                // Work Activities + Progress
                for ($a = 1; $a <= 3; $a++) {
                    $actCode = sprintf('ACT-%d-%02d', $project->id, $a);
                    $actNames = ['Site Preparation & Excavation', 'Reinforced Concrete & Steel', 'Finishing & MEP Works'];
                    DB::table('work_activities')->updateOrInsert(
                        ['project_id' => $project->id, 'code' => $actCode],
                        [
                            'work_category_id' => $wcId,
                            'name' => $actNames[$a - 1],
                            'description' => "Monthly work package {$a} for {$project->name}",
                            'unit' => ['m3', 'm2', 'lot'][$a - 1],
                            'planned_quantity' => 250 * $a,
                            'planned_start_date' => $monthStart->copy()->addDays(($a - 1) * 7)->toDateString(),
                            'planned_end_date' => $monthStart->copy()->addDays($a * 10)->toDateString(),
                            'status' => $a === 1 ? 'completed' : 'in_progress',
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                    $actId = (int) DB::table('work_activities')->where('project_id', $project->id)->where('code', $actCode)->value('id');
                    $activityIds[] = $actId;

                    DB::table('activity_budgets')->updateOrInsert(
                        ['project_budget_id' => $budgetId, 'work_activity_id' => $actId],
                        ['category_budget_id' => $catBudgetId, 'allocated_amount' => round($budgetAmount * 0.15, 2), 'updated_at' => now(), 'created_at' => now()]
                    );

                    // Weekly progress in the month
                    for ($w = 1; $w <= 3; $w++) {
                        $pDate = $monthStart->copy()->addDays($w * 7);
                        if ($pDate->gt($today)) {
                            $pDate = $today->copy();
                        }
                        DB::table('activity_progress')->updateOrInsert(
                            ['work_activity_id' => $actId, 'progress_date' => $pDate->toDateString()],
                            [
                                'quantity_completed' => 45 * $w,
                                'percent_complete' => min(100, $a === 1 ? 100 : 25 * $w),
                                'notes' => "Week {$w} site inspection completed.",
                                'reported_by' => $adminId,
                                'updated_at' => now(),
                                'created_at' => now(),
                            ]
                        );
                    }
                }
            }

            // 3. Employee Wages, Assignments, 1-Month Attendance & Payroll
            $currentPeriodId = (int) DB::table('payroll_periods')
                ->where('company_id', $companyId)
                ->orderByDesc('start_date')
                ->value('id');

            if ($currentPeriodId > 0) {
                DB::table('payroll_periods')->where('id', $currentPeriodId)->update([
                    'status' => 'approved',
                    'payment_date' => $today->toDateString(),
                    'updated_at' => now(),
                ]);
            }

            foreach ($employees as $eIdx => $emp) {
                $proj = $activeProjects[$eIdx % $activeProjects->count()];
                $rate = 450 + ($eIdx * 65);

                DB::table('employee_wages')->updateOrInsert(
                    ['employee_id' => $emp->id, 'effective_from' => $monthStart->toDateString()],
                    [
                        'wage_type' => 'monthly',
                        'rate' => $rate,
                        'overtime_multiplier' => 1.5,
                        'currency_code' => 'USD',
                        'approved_by' => $adminId,
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );

                DB::table('employee_assignments')->updateOrInsert(
                    ['employee_id' => $emp->id, 'project_id' => $proj->id],
                    [
                        'assignment_role' => 'Site Operations',
                        'start_date' => $monthStart->toDateString(),
                        'status' => 'active',
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );

                if ($currentPeriodId > 0) {
                    $basic = $rate;
                    $allowances = 50 + ($eIdx % 4) * 25;
                    $deductions = ($eIdx % 3) * 15;
                    $net = $basic + $allowances - $deductions;

                    DB::table('payroll_records')->updateOrInsert(
                        ['payroll_period_id' => $currentPeriodId, 'employee_id' => $emp->id],
                        [
                            'project_id' => $proj->id,
                            'regular_hours' => 176,
                            'overtime_hours' => ($eIdx % 5) * 4,
                            'basic_amount' => $basic,
                            'allowances' => $allowances,
                            'deductions' => $deductions,
                            'net_amount' => $net,
                            'status' => 'paid',
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                    $prId = (int) DB::table('payroll_records')->where('payroll_period_id', $currentPeriodId)->where('employee_id', $emp->id)->value('id');

                    $payNo = sprintf('PAY-PR-%04d', $prId);
                    DB::table('payments')->updateOrInsert(
                        ['company_id' => $companyId, 'payment_no' => $payNo],
                        [
                            'bank_account_id' => $bankAccounts[0] ?? null,
                            'payment_date' => $today->toDateString(),
                            'amount' => $net,
                            'currency_code' => 'USD',
                            'payment_method' => 'bank_transfer',
                            'reference' => $payNo,
                            'status' => 'completed',
                            'created_by' => $adminId,
                            'approved_by' => $adminId,
                            'approved_at' => now(),
                            'notes' => 'Monthly staff payroll payment',
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                    $paymentId = (int) DB::table('payments')->where('company_id', $companyId)->where('payment_no', $payNo)->value('id');

                    DB::table('payroll_payments')->updateOrInsert(
                        ['payroll_record_id' => $prId, 'payment_id' => $paymentId],
                        [
                            'amount' => $net,
                            'paid_at' => now(),
                            'reference' => $payNo,
                            'paid_by' => $adminId,
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                }
            }

            // 20 days of attendance for active projects
            for ($d = 0; $d < 20; $d++) {
                $attDate = $monthStart->copy()->addDays($d);
                if ($attDate->gt($today)) {
                    break;
                }
                $proj = $activeProjects[$d % $activeProjects->count()];
                DB::table('attendance')->updateOrInsert(
                    ['company_id' => $companyId, 'project_id' => $proj->id, 'attendance_date' => $attDate->toDateString()],
                    [
                        'status' => 'approved',
                        'recorded_by' => $adminId,
                        'approved_by' => $adminId,
                        'approved_at' => now(),
                        'notes' => 'Daily site roll call',
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $attId = (int) DB::table('attendance')->where('company_id', $companyId)->where('project_id', $proj->id)->where('attendance_date', $attDate->toDateString())->value('id');

                foreach ($employees->take(5) as $eIdx => $emp) {
                    DB::table('attendance_details')->updateOrInsert(
                        ['attendance_id' => $attId, 'employee_id' => $emp->id],
                        [
                            'work_activity_id' => $activityIds[$eIdx % max(1, count($activityIds))] ?? null,
                            'status' => 'present',
                            'regular_hours' => 8,
                            'overtime_hours' => $d % 4 === 0 ? 2 : 0,
                            'updated_at' => now(),
                            'created_at' => now(),
                        ]
                    );
                }
            }

            // 4. Extra 1-Month Construction Expenses (12 more expenses within the last 30 days)
            for ($x = 1; $x <= 12; $x++) {
                $expNo = sprintf('MON-EXP-%04d', $x);
                $proj = $activeProjects[$x % $activeProjects->count()];
                $expDate = $today->copy()->subDays($x * 2)->toDateString();
                DB::table('construction_expenses')->updateOrInsert(
                    ['company_id' => $companyId, 'expense_no' => $expNo],
                    [
                        'project_id' => $proj->id,
                        'expense_category_id' => $expenseCategories[$x % count($expenseCategories)],
                        'submitted_by' => $adminId,
                        'description' => "Monthly site expense #{$x} - {$proj->name}",
                        'amount' => 320 + ($x * 145),
                        'currency_code' => 'USD',
                        'expense_date' => $expDate,
                        'status' => $x % 4 === 0 ? 'pending' : 'approved',
                        'approved_by' => $x % 4 === 0 ? null : $adminId,
                        'approved_at' => $x % 4 === 0 ? null : now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
            }

            // 5. Procurement & Inventory (Material Requests, POs, Goods Receipts, Stock, Issues, Invoices)
            foreach ($activeProjects->take(4) as $i => $proj) {
                $mat = $materials[$i % $materials->count()];
                $supId = $suppliers[$i % count($suppliers)];
                $whId = $warehouses[$i % count($warehouses)];
                $actId = $activityIds[$i % max(1, count($activityIds))] ?? null;
                $qty = 80 + ($i * 25);
                $unitCost = (float) ($mat->default_unit_cost ?: 15);
                $subtotal = round($qty * $unitCost, 2);

                // Material Request
                $mrNo = sprintf('MR-MON-%04d', $i + 1);
                DB::table('material_requests')->updateOrInsert(
                    ['company_id' => $companyId, 'request_no' => $mrNo],
                    [
                        'project_id' => $proj->id,
                        'requested_by' => $adminId,
                        'work_activity_id' => $actId,
                        'required_date' => $today->copy()->subDays(12 - $i)->toDateString(),
                        'status' => 'approved',
                        'purpose' => "Monthly material restock for {$proj->name}",
                        'approved_by' => $adminId,
                        'approved_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $mrId = (int) DB::table('material_requests')->where('company_id', $companyId)->where('request_no', $mrNo)->value('id');
                DB::table('material_request_items')->updateOrInsert(
                    ['material_request_id' => $mrId, 'material_id' => $mat->id],
                    ['quantity_requested' => $qty, 'quantity_approved' => $qty, 'updated_at' => now(), 'created_at' => now()]
                );

                // Purchase Order
                $poNo = sprintf('PO-MON-%04d', $i + 1);
                DB::table('purchase_orders')->updateOrInsert(
                    ['company_id' => $companyId, 'po_no' => $poNo],
                    [
                        'project_id' => $proj->id,
                        'supplier_id' => $supId,
                        'material_request_id' => $mrId,
                        'warehouse_id' => $whId,
                        'created_by' => $adminId,
                        'approved_by' => $adminId,
                        'order_date' => $today->copy()->subDays(15 - $i)->toDateString(),
                        'expected_date' => $today->copy()->subDays(10 - $i)->toDateString(),
                        'currency_code' => 'USD',
                        'subtotal' => $subtotal,
                        'tax_amount' => 0,
                        'total_amount' => $subtotal,
                        'status' => 'received',
                        'approved_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $poId = (int) DB::table('purchase_orders')->where('company_id', $companyId)->where('po_no', $poNo)->value('id');
                DB::table('purchase_order_items')->updateOrInsert(
                    ['purchase_order_id' => $poId, 'material_id' => $mat->id],
                    ['quantity_ordered' => $qty, 'quantity_received' => $qty, 'unit_price' => $unitCost, 'line_total' => $subtotal, 'updated_at' => now(), 'created_at' => now()]
                );
                $poItemId = (int) DB::table('purchase_order_items')->where('purchase_order_id', $poId)->where('material_id', $mat->id)->value('id');

                // Goods Receipt + Inventory Balance
                $grnNo = sprintf('GRN-MON-%04d', $i + 1);
                DB::table('goods_receipts')->updateOrInsert(
                    ['company_id' => $companyId, 'receipt_no' => $grnNo],
                    [
                        'purchase_order_id' => $poId,
                        'warehouse_id' => $whId,
                        'received_by' => $adminId,
                        'received_date' => $today->copy()->subDays(10 - $i)->toDateString(),
                        'status' => 'posted',
                        'posted_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $grnId = (int) DB::table('goods_receipts')->where('company_id', $companyId)->where('receipt_no', $grnNo)->value('id');
                DB::table('goods_receipt_items')->updateOrInsert(
                    ['goods_receipt_id' => $grnId, 'purchase_order_item_id' => $poItemId],
                    ['quantity_received' => $qty, 'unit_cost' => $unitCost, 'updated_at' => now(), 'created_at' => now()]
                );

                DB::table('inventory_balances')->updateOrInsert(
                    ['warehouse_id' => $whId, 'material_id' => $mat->id],
                    ['quantity_on_hand' => $qty - 20, 'average_unit_cost' => $unitCost, 'updated_at' => now(), 'created_at' => now()]
                );

                // Material Issue
                $issNo = sprintf('ISS-MON-%04d', $i + 1);
                DB::table('material_issues')->updateOrInsert(
                    ['company_id' => $companyId, 'issue_no' => $issNo],
                    [
                        'project_id' => $proj->id,
                        'warehouse_id' => $whId,
                        'work_activity_id' => $actId,
                        'issued_by' => $adminId,
                        'issue_date' => $today->copy()->subDays(5 - $i)->toDateString(),
                        'status' => 'posted',
                        'purpose' => 'Site consumption',
                        'posted_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $issId = (int) DB::table('material_issues')->where('company_id', $companyId)->where('issue_no', $issNo)->value('id');
                DB::table('material_issue_items')->updateOrInsert(
                    ['material_issue_id' => $issId, 'material_id' => $mat->id],
                    ['quantity' => 20, 'unit_cost' => $unitCost, 'updated_at' => now(), 'created_at' => now()]
                );

                // Supplier Invoice
                $invNo = sprintf('SINV-MON-%04d', $i + 1);
                DB::table('supplier_invoices')->updateOrInsert(
                    ['company_id' => $companyId, 'invoice_no' => $invNo],
                    [
                        'supplier_id' => $supId,
                        'purchase_order_id' => $poId,
                        'supplier_invoice_no' => 'SUP-' . $invNo,
                        'invoice_date' => $today->copy()->subDays(8 - $i)->toDateString(),
                        'due_date' => $today->copy()->addDays(22)->toDateString(),
                        'currency_code' => 'USD',
                        'subtotal' => $subtotal,
                        'tax_amount' => 0,
                        'total_amount' => $subtotal,
                        'status' => 'approved',
                        'approved_by' => $adminId,
                        'approved_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
            }

            // 6. Subcontractor Contracts & Equipment Assignments
            foreach ($activeProjects->take(4) as $i => $proj) {
                $scNo = sprintf('SC-MON-%04d', $i + 1);
                DB::table('subcontractor_contracts')->updateOrInsert(
                    ['contract_no' => $scNo],
                    [
                        'subcontractor_id' => $subcontractors[$i % count($subcontractors)],
                        'project_id' => $proj->id,
                        'scope_of_work' => 'Electrical, plumbing & structural steel installation',
                        'contract_amount' => 14500 + ($i * 3500),
                        'start_date' => $monthStart->toDateString(),
                        'end_date' => $monthStart->copy()->addMonths(2)->toDateString(),
                        'status' => 'active',
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );

                DB::table('equipment_assignments')->updateOrInsert(
                    ['equipment_id' => $equipment[$i % count($equipment)], 'project_id' => $proj->id],
                    [
                        'assigned_to' => $employees[$i % $employees->count()]->id,
                        'assigned_at' => $monthStart->toDateString(),
                        'status' => 'active',
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
            }

            // 7. Journal Entry for Monthly Summary
            $openFiscalId = (int) DB::table('fiscal_periods')->where('company_id', $companyId)->where('status', 'open')->value('id');
            if ($openFiscalId > 0 && $coaExpense > 0 && $coaBank > 0) {
                $jeNo = 'JE-MON-0001';
                DB::table('journal_entries')->updateOrInsert(
                    ['company_id' => $companyId, 'entry_no' => $jeNo],
                    [
                        'fiscal_period_id' => $openFiscalId,
                        'entry_date' => $today->toDateString(),
                        'description' => 'Monthly construction expenses & payroll summary',
                        'source_type' => 'manual',
                        'status' => 'posted',
                        'created_by' => $adminId,
                        'posted_by' => $adminId,
                        'posted_at' => now(),
                        'updated_at' => now(),
                        'created_at' => now(),
                    ]
                );
                $jeId = (int) DB::table('journal_entries')->where('company_id', $companyId)->where('entry_no', $jeNo)->value('id');
                DB::table('journal_lines')->updateOrInsert(
                    ['journal_entry_id' => $jeId, 'chart_of_account_id' => $coaExpense],
                    ['project_id' => $activeProjects[0]->id, 'description' => 'Monthly direct project costs', 'debit' => 12500, 'credit' => 0, 'updated_at' => now(), 'created_at' => now()]
                );
                DB::table('journal_lines')->updateOrInsert(
                    ['journal_entry_id' => $jeId, 'chart_of_account_id' => $coaBank],
                    ['project_id' => $activeProjects[0]->id, 'description' => 'Bank disbursement', 'debit' => 0, 'credit' => 12500, 'updated_at' => now(), 'created_at' => now()]
                );
            }
        });

        $this->command?->info('One-month full construction ERP data seeded across all operational tables.');
    }
}
