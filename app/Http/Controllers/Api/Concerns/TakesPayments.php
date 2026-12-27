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
}
