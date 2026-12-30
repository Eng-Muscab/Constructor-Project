<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\CancelledPayments;
use App\Support\ProjectPayments;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Takes back a payment that was entered wrongly, of any kind. What it paid is owed again. */
class PaymentCancelController extends Controller
{
    use ApiResponseTrait, WorksOnProjects;

    /** Sent as DELETE, so the reason is already required and checked like for every delete. */
    public function __invoke(Request $request, int $paymentId)
    {
        $companyId = $this->authorizeCompany($request, 'manage cancelled payments');
        abort_if(self::ofOtherExpenses(collect([$paymentId]))->isNotEmpty() && DB::table('payments')->where('company_id', $companyId)->where('id', $paymentId)->exists(), 409,
            'This paid an Other Expense of a project, which is always paid. If it is wrong, delete the expense in the project: its payment is then cancelled too.');

        return $this->cancel($request, $paymentId);
    }

    /** Which of these payments paid an Other Expense of a project: they are written down together, so they are only cancelled together. */
    public static function ofOtherExpenses(Collection $paymentIds): Collection
    {
        return DB::table('payment_allocations as paid')->join('construction_expenses as expense', 'expense.id', '=', 'paid.target_id')->join('project_sections as section', 'section.id', '=', 'expense.project_section_id')
            ->where('paid.target_type', 'construction_expense')->where('section.code', 'other')->whereNull('expense.deleted_at')->whereIn('paid.payment_id', $paymentIds)->pluck('paid.payment_id');
    }

    public function cancel(Request $request, int $paymentId)
    {
        $companyId = $this->authorizeCompany($request, 'manage cancelled payments');
        abort_unless(DB::table('payments')->where('company_id', $companyId)->where('id', $paymentId)->exists(), 404, 'Payment not found.');
        $targets = DB::table('payment_allocations')->where('payment_id', $paymentId)->get(['target_type', 'target_id'])
            ->groupBy('target_type')->map(fn ($rows) => $rows->pluck('target_id')->unique()->sort()->values());

        DB::transaction(function () use ($request, $companyId, $paymentId, $targets) {
            // The same rows a new payment locks, and first, so paying and cancelling at the same moment wait for each other.
            $targets->each(fn ($ids, $type) => $this->lock($companyId, $type, $ids));
            $payment = DB::table('payments')->where('id', $paymentId)->lockForUpdate()->first();
            abort_unless($payment->status === 'posted', 409, 'This payment is already cancelled.');

            DB::table('payments')->where('id', $paymentId)->update([
                'status' => CancelledPayments::STATUS,
                'cancelled_by' => $request->user()->id,
                'cancelled_at' => now(),
                'cancel_reason' => $request->input('reason'),
                'updated_at' => now(),
            ]);
            $targets->each(fn ($ids, $type) => $this->owedAgain($type, $ids));
            $this->audit($companyId, $request, 'cancelled', 'payments', $paymentId, ['status' => $payment->status, 'payment_no' => $payment->payment_no, 'amount' => $payment->amount],
                ['status' => CancelledPayments::STATUS, 'reason' => $request->input('reason')]);
        });

        return $this->successResponse(DB::table('payments')->find($paymentId), 'Payment cancelled.');
    }

    private function lock(int $companyId, string $type, Collection $ids): void
    {
        match ($type) {
            'construction_expense' => DB::table('construction_expenses')->whereIn('id', $ids)->lockForUpdate()->get('id'),
            'supplier_invoice' => DB::table('supplier_invoices')->whereIn('id', $ids)->lockForUpdate()->get('id'),
            'payroll_record' => DB::table('payroll_records')->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
                ->whereIn('payroll_records.id', $ids)->lockForUpdate()->get('payroll_records.id'),
            'weekly_salary' => DB::table('companies')->where('id', $companyId)->lockForUpdate()->get('id'),
            ProjectPayments::WORK, ProjectPayments::INVOICE => DB::table('projects')->whereIn('id', ProjectPayments::projectIds($type, $ids))->lockForUpdate()->get('id'),
            default => null,
        };
    }

    /** Puts the paid mark back. Weekly salaries and material invoices have none: their balance is always added up. */
    private function owedAgain(string $type, Collection $ids): void
    {
        if ($type === ProjectPayments::WORK) {
            $ids->each(fn ($id) => ProjectPayments::matchWork($id));
        }
        if ($type === 'payroll_record') {
            DB::table('payroll_records')->whereIn('id', $ids)->where('status', 'paid')->update(['status' => 'approved', 'updated_at' => now()]);
            DB::table('payroll_periods')->whereIn('id', DB::table('payroll_records')->whereIn('id', $ids)->pluck('payroll_period_id'))
                ->where('status', 'paid')->update(['status' => 'approved', 'updated_at' => now()]);
        }
        if ($type === 'construction_expense' || $type === 'supplier_invoice') {
            $paid = ProjectPayments::paid($type, $ids);
            foreach ($ids as $id) {
                $values = ['status' => ($paid[$id] ?? 0) > 0 ? 'partially_paid' : ($type === 'construction_expense' ? 'unpaid' : 'approved'), 'updated_at' => now()];
                if ($type === 'construction_expense') {
                    // The expense points at its latest payment.
                    $values['payment_id'] = ProjectPayments::list($type, [$id])->get($id)?->max('id');
                }
                DB::table($type . 's')->where('id', $id)->whereIn('status', ['paid', 'partially_paid'])->update($values);
            }
        }
    }
}
