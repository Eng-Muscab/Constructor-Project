<?php

namespace App\Support;

use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/** Money paid to the engineers of a project for their work, for things it rented, and to suppliers for its material invoices. */
class ProjectPayments
{
    /** An engineer's work on a floor, or something rented: project_items. */
    public const WORK = 'project_work';

    /** The types of project_items that are paid on their own. */
    public const PAID_ITEMS = ['labour', 'rental'];

    /** A whole material invoice, not one of its rows: project_material_invoices. */
    public const INVOICE = 'material_invoice';

    /** What was paid so far: id => amount. */
    public static function paid(string $type, iterable $ids): Collection
    {
        return self::posted($type, $ids)->groupBy('payment_allocations.target_id')
            ->selectRaw('payment_allocations.target_id, SUM(payment_allocations.amount) as paid')->pluck('paid', 'target_id')
            ->map(fn ($paid) => round((float) $paid, 2));
    }

    /** Every payment, newest first: id => payments. */
    public static function list(string $type, iterable $ids): Collection
    {
        return self::posted($type, $ids)
            ->leftJoin('payment_methods', 'payment_methods.id', '=', 'payments.payment_method_id')
            ->leftJoin('users', 'users.id', '=', 'payments.created_by')
            ->orderByDesc('payments.payment_date')->orderByDesc('payments.id')
            ->get(['payment_allocations.target_id', 'payments.id', 'payments.payment_no', 'payments.payment_date', 'payment_allocations.amount',
                'payment_methods.name as payment_method', 'payments.reference', 'users.name as who',
                // It was the salary of the engineer's workers, paid out of the engineer's money.
                DB::raw('EXISTS (SELECT 1 FROM site_worker_payments wages WHERE wages.payment_id = payments.id) as for_workers')])
            ->each(function ($payment) {
                $payment->amount = (float) $payment->amount;
                $payment->for_workers = (bool) $payment->for_workers;
            })->groupBy('target_id');
    }

    /** The projects that work lines or invoices belong to. */
    public static function projectIds(string $type, iterable $ids): Collection
    {
        $items = $type === self::INVOICE ? DB::table('project_material_invoices')->whereIn('id', $ids)->pluck('part_id') : $ids;

        return DB::table('project_items')->join('project_sections', 'project_sections.id', '=', 'project_items.project_section_id')
            ->whereIn('project_items.id', $items)->distinct()->orderBy('project_sections.project_id')->pluck('project_sections.project_id');
    }

    public static function status(float $total, float $paid): string
    {
        return $paid <= 0 ? 'unpaid' : ($paid >= $total ? 'paid' : 'partially_paid');
    }

    /** What an invoice costs: its rows − discount + tax. */
    public static function invoiceTotal(object $invoice): float
    {
        $rows = DB::table('project_items')->where('parent_id', $invoice->part_id)->where('invoice_no', $invoice->invoice_no)->sum('planned_amount');

        return round((float) $rows - (float) $invoice->discount + (float) $invoice->tax, 2);
    }

    /** Keeps the paid mark of a work line or rental right after a payment or a new total, and refuses a total below what was paid. */
    public static function matchWork(int $itemId): void
    {
        $item = DB::table('project_items')->where('id', $itemId)->first(['type', 'planned_amount']);
        $total = (float) $item->planned_amount;
        $paid = (float) (self::paid(self::WORK, [$itemId])[$itemId] ?? 0);
        self::abortIfBelowPaid($total, $paid, $item->type === 'rental' ? 'This rental' : 'This work');
        DB::table('project_items')->where('id', $itemId)->update(['payment_status' => self::status($total, $paid)]);
    }

    /** Refuses a change that makes an invoice cost less than what was already paid for it. */
    public static function checkInvoice(int $partId, ?string $invoiceNo): void
    {
        $invoice = DB::table('project_material_invoices')->where('part_id', $partId)->where('invoice_no', $invoiceNo)->first();
        if ($invoice) {
            self::abortIfBelowPaid(self::invoiceTotal($invoice), (float) (self::paid(self::INVOICE, [$invoice->id])[$invoice->id] ?? 0), "Invoice {$invoice->invoice_no}");
        }
    }

    private static function abortIfBelowPaid(float $total, float $paid, string $what): void
    {
        abort_if($paid > 0 && $paid > round($total, 2), 409, "{$what} already has " . number_format($paid, 2) . ' paid, so its total cannot be less than that.');
    }

    private static function posted(string $type, iterable $ids): \Illuminate\Database\Query\Builder
    {
        return DB::table('payment_allocations')->join('payments', 'payments.id', '=', 'payment_allocations.payment_id')
            ->where('payments.status', 'posted')->where('payment_allocations.target_type', $type)->whereIn('payment_allocations.target_id', $ids);
    }
}
