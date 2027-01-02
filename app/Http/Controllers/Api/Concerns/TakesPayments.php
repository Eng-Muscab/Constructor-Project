<?php

namespace App\Http\Controllers\Api\Concerns;

use App\Support\LocalTime;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

trait TakesPayments
{
    /** The fields every payment form sends, and the chosen payment method. */
    private function paymentFields(Request $request, int $companyId, array $rules = []): array
    {
        $data = $request->validate([
            'payment_date' => ['required', 'date'],
            'payment_method_id' => [
                'required', 'integer',
                Rule::exists('payment_methods', 'id')->where('company_id', $companyId)->where('is_active', true)->whereNull('deleted_at'),
            ],
            'reference' => ['nullable', 'string', 'max:120'],
        ] + $rules, ['payment_method_id.exists' => 'This payment method is not active. Choose another one.']);

        $data['payment_date'] = LocalTime::from($data['payment_date']);

        return [$data, DB::table('payment_methods')->find($data['payment_method_id'])];
    }

    /** Saves the payment of one record, or of several at once as id => amount. Call inside the transaction that locked the record; needs GeneratesCodes. */
    private function postPayment(Request $request, int $companyId, array $data, object $method, string $currency, string $type, int|array $ids): int
    {
        $now = now();
        $paymentId = DB::table('payments')->insertGetId([
            'company_id' => $companyId,
            'payment_method_id' => $method->id,
            'payment_no' => $this->nextCode($companyId, 'payments', 'payment_no', 'PAY'),
            'payment_date' => $data['payment_date'],
            'amount' => $data['amount'],
            'currency_code' => $currency,
            'payment_method' => $method->method_type,
            'reference' => $data['reference'] ?? null,
            'status' => 'posted',
            'created_by' => $request->user()->id,
            'approved_by' => $request->user()->id,
            'approved_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        foreach (is_array($ids) ? $ids : [$ids => $data['amount']] as $id => $amount) {
            DB::table('payment_allocations')->insert(['payment_id' => $paymentId, 'target_type' => $type, 'target_id' => $id, 'amount' => $amount, 'created_at' => $now, 'updated_at' => $now]);
        }

        return $paymentId;
    }
}
