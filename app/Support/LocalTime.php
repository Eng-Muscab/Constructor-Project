<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/** Dates people choose (payment, expense, revenue, register date...) are saved with their time, in the company's own time zone. */
class LocalTime
{
    /** The fields of the simple records that have a time; planned dates and periods are whole days. */
    public const FIELDS = ['expense_date', 'revenue_date', 'register_date', 'hire_date', 'purchase_date'];

    public static function now(): string
    {
        return now(config('construction.timezone'))->toDateTimeString();
    }

    /** A saved created_at or updated_at, which are kept in UTC. */
    public static function ofStamp(?string $stamp): ?string
    {
        return $stamp === null ? null : CarbonImmutable::parse($stamp, 'UTC')->setTimezone(config('construction.timezone'))->toDateTimeString();
    }

    /** A date that is a whole day, also when it was sent with a time. */
    public static function day(string $value): string
    {
        return substr(self::from($value), 0, 10);
    }

    /** A date sent without a time keeps the saved time when the day is the same, and otherwise gets the current time. */
    public static function from(string $value, ?string $saved = null): string
    {
        $zone = config('construction.timezone');
        $value = trim($value);
        if (preg_match('/\d:\d\d/', $value)) {
            return CarbonImmutable::parse($value, $zone)->setTimezone($zone)->toDateTimeString();
        }
        $day = CarbonImmutable::parse($value, $zone)->toDateString();

        return $saved !== null && str_starts_with($saved, $day) ? $saved : $day . substr(self::now(), 10);
    }
}
