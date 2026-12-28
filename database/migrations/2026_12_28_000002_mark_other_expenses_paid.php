<?php

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Other Expenses are paid when they are registered. The ones still waiting get their payment, when the company has a
 * single active payment method; with more than one nobody can tell which was used, so those are paid in Expense Charges.
 */
return new class extends Migration
{
    use GeneratesCodes;

    public function up(): void
    {
        $waiting = DB::table('construction_expenses as expense')->join('project_sections as section', 'section.id', '=', 'expense.project_section_id')
            ->where('section.code', 'other')->whereIn('expense.status', ['pending', 'approved'])->whereNull('expense.deleted_at')->orderBy('expense.id')->get(['expense.*']);
        foreach ($waiting as $expense) {
            $methods = DB::table('payment_methods')->where('company_id', $expense->company_id)->where('is_active', true)->whereNull('deleted_at')->get();
            $hadPayment = DB::table('payment_allocations')->where('target_type', 'construction_expense')->where('target_id', $expense->id)->exists();
            if ($methods->count() !== 1 || $hadPayment) {
                continue;
            }
            DB::transaction(function () use ($expense, $methods) {
                $times = ['created_at' => now(), 'updated_at' => now()];
                $paymentId = DB::table('payments')->insertGetId($times + [
                    'company_id' => $expense->company_id, 'payment_method_id' => $methods[0]->id, 'payment_method' => $methods[0]->method_type,
                    'payment_no' => $this->nextCode($expense->company_id, 'payments', 'payment_no', 'PAY'), 'payment_date' => $expense->expense_date,
                    'amount' => $expense->amount, 'currency_code' => $expense->currency_code, 'status' => 'posted',
                    'created_by' => $expense->submitted_by, 'approved_by' => $expense->submitted_by, 'approved_at' => now(),
                ]);
                DB::table('payment_allocations')->insert($times + ['payment_id' => $paymentId, 'target_type' => 'construction_expense', 'target_id' => $expense->id, 'amount' => $expense->amount]);
                DB::table('construction_expenses')->where('id', $expense->id)->update([
                    'status' => 'paid', 'payment_id' => $paymentId, 'updated_at' => now(),
                    'approved_by' => $expense->approved_by ?? $expense->submitted_by, 'approved_at' => $expense->approved_at ?? now(),
                ]);
            });
        }
    }

    /** Payments are kept: which were made here is not recorded. */
    public function down(): void {}
};
