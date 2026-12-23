<?php

namespace App\Support;

use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

/** A company's WAAFI gateway settings. The API key is stored encrypted, apart from the rest. */
class WaafiSettings
{
    private const CONFIG = 'waafi';
    private const API_KEY = 'waafi.api_key';

    public const ENDPOINTS = [
        'sandbox' => 'https://sandbox.waafipay.net/asm',
        'production' => 'https://api.waafipay.net/asm',
    ];

    public const DEFAULTS = [
        'enabled' => false,
        'allow_partial' => false,
        'environment' => 'sandbox',
        'endpoint' => self::ENDPOINTS['sandbox'],
        'merchant_uid' => null,
        'api_user_id' => null,
        'payment_method_id' => null,
        'currency_code' => 'USD',
        'timeout_seconds' => 30,
        'country_code' => '252',
        'schema_version' => '1.0',
        'channel' => 'WEB',
        'service' => 'API_PURCHASE',
    ];

    public static function config(int $companyId): array
    {
        $saved = json_decode((string) self::row($companyId, self::CONFIG)?->value, true) ?: [];
        // Settings saved before the address was editable follow their environment.
        $endpoint = self::ENDPOINTS[$saved['environment'] ?? 'sandbox'];

        return array_merge(self::DEFAULTS, ['endpoint' => $endpoint], $saved);
    }

    public static function hasKey(int $companyId): bool
    {
        return self::row($companyId, self::API_KEY) !== null;
    }

    /** Returns the id of the settings row, for the audit log. */
    public static function save(int $companyId, array $config, ?string $apiKey): int
    {
        self::put($companyId, self::CONFIG, json_encode($config, JSON_THROW_ON_ERROR), false);
        if ($apiKey !== null) {
            self::put($companyId, self::API_KEY, Crypt::encryptString($apiKey), true);
        }

        return (int) self::row($companyId, self::CONFIG)->id;
    }

    /** Payments received through an enabled gateway go to this method, so it has to stay. */
    public static function receivesInto(int $companyId, int $paymentMethodId): bool
    {
        $config = self::config($companyId);

        return $config['enabled'] && (int) $config['payment_method_id'] === $paymentMethodId;
    }

    private static function row(int $companyId, string $key): ?object
    {
        return DB::table('system_settings')->where('company_id', $companyId)->where('key', $key)->first();
    }

    private static function put(int $companyId, string $key, string $value, bool $encrypted): void
    {
        DB::table('system_settings')->upsert(
            [['company_id' => $companyId, 'key' => $key, 'value' => $value, 'is_encrypted' => $encrypted, 'created_at' => now(), 'updated_at' => now()]],
            ['company_id', 'key'],
            ['value', 'is_encrypted', 'updated_at'],
        );
    }
}
