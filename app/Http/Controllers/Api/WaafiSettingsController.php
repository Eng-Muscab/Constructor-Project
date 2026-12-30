<?php

namespace App\Http\Controllers\Api;

use App\Support\TableSearch;
use App\Support\WaafiSettings;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\Rule;

class WaafiSettingsController extends Controller
{
    use ApiResponseTrait;

    /** The API key is sent to this address, so it can only be WAAFI's own. */
    private const ENDPOINT_RULES = ['required', 'string', 'max:200', 'regex:#^https://([a-z0-9-]+\.)*waafipay\.(net|com)(/[A-Za-z0-9._/-]*)?$#D'];
    private const ENDPOINT_MESSAGE = 'Use a secure WAAFI address, for example https://api.waafipay.net/asm.';
    private const STATUSES = ['pending', 'approved', 'failed', 'timeout', 'reversed'];

    public function show(Request $request)
    {
        return $this->successResponse($this->present($this->companyId($request, 'view waafi settings')));
    }

    public function update(Request $request)
    {
        $companyId = $this->companyId($request, 'edit waafi settings');
        $data = $request->validate([
            'enabled' => ['required', 'boolean'],
            'allow_partial' => ['sometimes', 'boolean'],
            'environment' => ['required', 'in:sandbox,production'],
            'endpoint' => ['sometimes', ...self::ENDPOINT_RULES],
            'merchant_uid' => ['nullable', 'required_if_accepted:enabled', 'string', 'max:100'],
            'api_user_id' => ['nullable', 'required_if_accepted:enabled', 'string', 'max:100'],
            'api_key' => ['nullable', Rule::requiredIf(fn () => $request->boolean('enabled') && ! WaafiSettings::hasKey($companyId)), 'string', 'max:255'],
            'payment_method_id' => [
                'nullable', 'required_if_accepted:enabled', 'integer',
                Rule::exists('payment_methods', 'id')->where('company_id', $companyId)->where('is_active', true)->whereNull('deleted_at'),
            ],
            'currency_code' => ['required', 'string', 'size:3'],
            'timeout_seconds' => ['sometimes', 'integer', 'min:10', 'max:180'],
            'country_code' => ['required', 'regex:/^\d{1,4}$/'],
            'schema_version' => ['nullable', 'string', 'max:10'],
            'channel' => ['nullable', 'string', 'max:30'],
            'service' => ['nullable', 'string', 'max:60'],
        ], [
            'endpoint.regex' => self::ENDPOINT_MESSAGE,
            'api_key.required' => 'Fill this in before turning Waafi on.',
            'required_if_accepted' => 'Fill this in before turning Waafi on.',
            'country_code.regex' => 'Use digits only, for example 252.',
        ]);
        $apiKey = $data['api_key'] ?? null;
        unset($data['api_key']);
        foreach (['schema_version', 'channel', 'service'] as $field) {
            if (array_key_exists($field, $data)) {
                $data[$field] ??= WaafiSettings::DEFAULTS[$field];
            }
        }

        DB::transaction(function () use ($companyId, $data, $apiKey, $request) {
            $old = WaafiSettings::config($companyId);
            // A client that does not send the address still gets the one of the chosen environment.
            $address = $data['environment'] === $old['environment'] ? [] : ['endpoint' => WaafiSettings::ENDPOINTS[$data['environment']]];
            $new = array_merge($old, $address, $data);
            $id = WaafiSettings::save($companyId, $new, $apiKey);
            // The key itself never reaches the log, only that it was replaced.
            DB::table('audit_logs')->insert([
                'company_id' => $companyId,
                'user_id' => $request->user()->id,
                'event' => 'updated',
                'auditable_type' => 'waafi_settings',
                'auditable_id' => $id,
                'old_values' => json_encode($old, JSON_THROW_ON_ERROR),
                'new_values' => json_encode($new + ($apiKey === null ? [] : ['api_key' => 'replaced']), JSON_THROW_ON_ERROR),
                'ip_address' => $request->ip(),
                'request_id' => $request->header('X-Request-Id'),
                'created_at' => now(),
            ]);
        });

        return $this->successResponse($this->present($companyId), 'Waafi settings saved.');
    }

    /** Checks that this server can reach WAAFI. Nothing is charged and no account detail is sent. */
    public function test(Request $request)
    {
        $this->companyId($request, 'edit waafi settings');
        $data = $request->validate(['endpoint' => self::ENDPOINT_RULES], ['endpoint.regex' => self::ENDPOINT_MESSAGE]);

        try {
            $response = Http::withoutRedirecting()
                // PHP on Windows ships without a certificate list; this uses the system's own. Certificates are still checked.
                ->withOptions(['curl' => [CURLOPT_SSL_OPTIONS => CURLSSLOPT_NATIVE_CA]])
                ->connectTimeout(5)->timeout(10)->get($data['endpoint']);
        } catch (ConnectionException $error) {
            abort_if(str_contains($error->getMessage(), 'cURL error 60'), 502, 'WAAFI answered, but this server could not verify its security certificate. Ask your administrator to update the server\'s certificates.');
            abort(502, 'WAAFI could not be reached. Check the API endpoint and the internet connection.');
        }
        abort_if($response->serverError(), 502, "WAAFI was reached but answered with an error ({$response->status()}). Try again later.");

        return $this->successResponse(['reachable' => true], 'WAAFI can be reached. Your Merchant UID, API User ID and API Key were not checked.');
    }

    public function transactions(Request $request)
    {
        $companyId = $this->companyId($request, 'view waafi settings');
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', Rule::in(self::STATUSES)],
            'date_from' => ['nullable', 'date'],
            'date_to' => ['nullable', 'date'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        return response()->json(DB::table('waafi_transactions')
            ->where('company_id', $companyId)
            ->when($filters['status'] ?? null, fn ($query, $status) => $query->where('status', $status))
            ->when($filters['date_from'] ?? null, fn ($query, $date) => $query->whereDate('created_at', '>=', $date))
            ->when($filters['date_to'] ?? null, fn ($query, $date) => $query->whereDate('created_at', '<=', $date))
            ->tap(fn ($query) => TableSearch::apply($query, $filters['search'] ?? null, [
                'text' => ['reference', 'invoice_no', 'wallet', 'provider_id', 'currency_code'], 'words' => ['status'], 'dates' => ['created_at'], 'amounts' => ['amount'],
            ]))
            ->orderByDesc('id')
            ->select(['id', 'reference', 'invoice_no', 'wallet', 'amount', 'currency_code', 'status', 'provider_id', 'created_at'])
            ->paginate((int) ($filters['per_page'] ?? 10)));
    }

    private function present(int $companyId): array
    {
        return WaafiSettings::config($companyId) + ['has_api_key' => WaafiSettings::hasKey($companyId)];
    }

    private function companyId(Request $request, string $permission): int
    {
        abort_unless($request->user()->can($permission), 403, \App\Support\Permissions::needed($permission));
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        return $companyId;
    }
}
