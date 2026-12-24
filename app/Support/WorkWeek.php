<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/** The company's working week and what one day of a salary is worth. */
class WorkWeek
{
    /** Saturday, so Friday closes the week. */
    private const FIRST_DAY = CarbonImmutable::SATURDAY;

    public static function start(string $date): CarbonImmutable
    {
        return CarbonImmutable::parse($date)->startOfWeek(self::FIRST_DAY);
    }

    /** Salaries are only for those who manage employees or payroll. */
    public static function salariesVisibleTo($user): bool
    {
        return $user->can('edit employees') || $user->can('view payroll periods');
    }

    public static function today(): string
    {
        return now(config('construction.timezone'))->toDateString();
    }

    /** Four decimals, so six days of a weekly salary add up to exactly that salary. */
    public static function dayRate(?string $type, string|float|null $salary): ?float
    {
        $days = config('construction.salary_days')[$type] ?? null;

        return $days && $salary !== null ? round((float) $salary / $days, 4) : null;
    }
}
