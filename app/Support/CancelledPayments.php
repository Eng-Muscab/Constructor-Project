<?php

namespace App\Support;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;

/** Cancelled payments stay in the database, so everything that adds up or lists payments leaves them out with this. */
class CancelledPayments
{
    public const STATUS = 'cancelled';

    /** $column holds the payment's id in the query. */
    public static function leaveOut(Builder $query, string $column = 'payment_id'): Builder
    {
        return $query->whereNotExists(fn ($cancelled) => $cancelled->from('payments as cancelled')->whereColumn('cancelled.id', $column)->where('cancelled.status', self::STATUS));
    }
}
