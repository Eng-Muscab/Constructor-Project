<?php

namespace App\Http\Controllers\Api;

use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class ConstructionRecordDetailsController extends Controller
{
    use ApiResponseTrait;

    private const RESOURCES = ['employees', 'customers', 'suppliers', 'materials', 'projects'];

    public function show(Request $request, string $resource, int $id)
    {
        abort_unless(in_array($resource, self::RESOURCES, true), 404, 'Unknown construction resource.');

        $definition = config("construction.resources.{$resource}");
        abort_if(! $definition, 404, 'Unknown construction resource.');

        $permission = "view {$definition['permission']}";
        abort_unless($request->user()?->can($permission), 403, "You need the \"{$permission}\" permission.");

        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');

        $record = DB::table($definition['table'])
            ->where('company_id', $companyId)
            ->where('id', $id)
            ->when(Schema::hasColumn($definition['table'], 'deleted_at'), fn ($query) => $query->whereNull('deleted_at'))
            ->first();

        abort_if(! $record, 404, 'Record not found.');

        return $this->successResponse([
            'images' => $this->images($resource, $record),
            'invoices' => $this->invoices($resource, $id, $companyId),
            'payments' => $this->payments($resource, $id, $companyId),
            'attendance' => $resource === 'employees' ? $this->attendance($id, $companyId) : [],
        ]);
    }

    private function images(string $resource, object $record): array
    {
        if ($resource === 'employees' && ! empty($record->user_id)) {
            $path = DB::table('users')
                ->where('id', $record->user_id)
                ->where('company_id', $record->company_id)
                ->value('profile_image');

            if (is_string($path) && $path !== '') {
                return [['id' => "employee-{$record->id}", 'title' => 'Employee photo', 'url' => $this->publicUrl($path)]];
            }
        }

        if ($resource !== 'projects') {
            return [];
        }

        return DB::table('project_documents')
            ->where('project_id', $record->id)
            ->where(function ($query) {
                $query->where('mime_type', 'like', 'image/%')
                    ->orWhere('file_path', 'like', '%.jpg')
                    ->orWhere('file_path', 'like', '%.jpeg')
                    ->orWhere('file_path', 'like', '%.png')
                    ->orWhere('file_path', 'like', '%.gif')
                    ->orWhere('file_path', 'like', '%.webp');
            })
            ->orderByDesc('created_at')
            ->limit(100)
            ->get(['id', 'title', 'file_path', 'mime_type', 'created_at'])
            ->map(fn ($image) => [
                'id' => $image->id,
                'title' => $image->title,
                'url' => $this->publicUrl($image->file_path),
                'mime_type' => $image->mime_type,
                'created_at' => $image->created_at,
            ])
            ->all();
    }

    private function invoices(string $resource, int $id, int $companyId): array
    {
        if (! in_array($resource, ['suppliers', 'projects', 'materials'], true)) {
            return [];
        }

        $query = DB::table('supplier_invoices as invoices')
            ->join('suppliers', 'suppliers.id', '=', 'invoices.supplier_id')
            ->where('invoices.company_id', $companyId)
            ->where('suppliers.company_id', $companyId);

        if ($resource === 'suppliers') {
            $query->where('invoices.supplier_id', $id);
        } elseif ($resource === 'projects') {
            $query->join('purchase_orders', 'purchase_orders.id', '=', 'invoices.purchase_order_id')
                ->where('purchase_orders.company_id', $companyId)
                ->where('purchase_orders.project_id', $id);
        } else {
            $query->whereExists(function ($items) use ($id) {
                $items->selectRaw('1')
                    ->from('supplier_invoice_items')
                    ->leftJoin('purchase_order_items', 'purchase_order_items.id', '=', 'supplier_invoice_items.purchase_order_item_id')
                    ->whereColumn('supplier_invoice_items.supplier_invoice_id', 'invoices.id')
                    ->where(function ($material) use ($id) {
                        $material->where('supplier_invoice_items.material_id', $id)
                            ->orWhere('purchase_order_items.material_id', $id);
                    });
            });
        }

        return $query
            ->orderByDesc('invoices.invoice_date')
            ->limit(100)
            ->get([
                'invoices.id',
                'invoices.invoice_no',
                'invoices.supplier_invoice_no',
                'invoices.invoice_date',
                'invoices.due_date',
                'suppliers.name as supplier_name',
                'invoices.total_amount',
                'invoices.currency_code',
                'invoices.status',
            ])
            ->all();
    }

    private function payments(string $resource, int $id, int $companyId): array
    {
        if ($resource === 'employees') {
            return DB::table('payroll_payments')
                ->join('payroll_records', 'payroll_records.id', '=', 'payroll_payments.payroll_record_id')
                ->join('payroll_periods', 'payroll_periods.id', '=', 'payroll_records.payroll_period_id')
                ->leftJoin('payments', 'payments.id', '=', 'payroll_payments.payment_id')
                ->where('payroll_periods.company_id', $companyId)
                ->where('payroll_records.employee_id', $id)
                ->orderByDesc('payroll_payments.paid_at')
                ->limit(100)
                ->get([
                    'payroll_payments.id',
                    'payments.payment_no',
                    'payroll_payments.paid_at as payment_date',
                    'payroll_payments.amount',
                    'payments.payment_method',
                    'payroll_payments.reference',
                    'payments.status',
                ])
                ->all();
        }

        if (! in_array($resource, ['suppliers', 'projects', 'materials'], true)) {
            return [];
        }

        $query = DB::table('payments')->where('payments.company_id', $companyId);

        if ($resource === 'suppliers') {
            $query->where('payments.supplier_id', $id);
        } else {
            $query->where(function ($relatedPayments) use ($resource, $id, $companyId) {
                $relatedPayments->whereExists(function ($allocations) use ($resource, $id, $companyId) {
                    $allocations->selectRaw('1')
                        ->from('payment_allocations')
                        ->join('supplier_invoices', function ($join) {
                            $join->on('supplier_invoices.id', '=', 'payment_allocations.target_id')
                                ->where('payment_allocations.target_type', '=', 'supplier_invoice');
                        })
                        ->whereColumn('payment_allocations.payment_id', 'payments.id')
                        ->where('supplier_invoices.company_id', $companyId);

                    if ($resource === 'projects') {
                        $allocations->join('purchase_orders', 'purchase_orders.id', '=', 'supplier_invoices.purchase_order_id')
                            ->where('purchase_orders.company_id', $companyId)
                            ->where('purchase_orders.project_id', $id);
                    } else {
                        $allocations->whereExists(function ($items) use ($id) {
                            $items->selectRaw('1')
                                ->from('supplier_invoice_items')
                                ->leftJoin('purchase_order_items', 'purchase_order_items.id', '=', 'supplier_invoice_items.purchase_order_item_id')
                                ->whereColumn('supplier_invoice_items.supplier_invoice_id', 'supplier_invoices.id')
                                ->where(function ($material) use ($id) {
                                    $material->where('supplier_invoice_items.material_id', $id)
                                        ->orWhere('purchase_order_items.material_id', $id);
                                });
                        });
                    }
                });

                if ($resource === 'projects') {
                    $relatedPayments->orWhereExists(function ($allocations) use ($id, $companyId) {
                        $allocations->selectRaw('1')
                            ->from('payment_allocations')
                            ->join('construction_expenses', function ($join) {
                                $join->on('construction_expenses.id', '=', 'payment_allocations.target_id')
                                    ->where('payment_allocations.target_type', '=', 'construction_expense');
                            })
                            ->whereColumn('payment_allocations.payment_id', 'payments.id')
                            ->where('construction_expenses.company_id', $companyId)
                            ->where('construction_expenses.project_id', $id);
                    });
                }
            });
        }

        return $query
            ->orderByDesc('payments.payment_date')
            ->limit(100)
            ->get([
                'payments.id',
                'payments.payment_no',
                'payments.payment_date',
                'payments.amount',
                'payments.currency_code',
                'payments.payment_method',
                'payments.reference',
                'payments.status',
            ])
            ->all();
    }

    private function publicUrl(string $path): string
    {
        if (preg_match('#^(https?://|data:|/)#i', $path)) {
            return $path;
        }

        return Storage::disk('public')->url($path);
    }

    private function attendance(int $employeeId, int $companyId): array
    {
        return DB::table('attendance_details')
            ->join('attendance', 'attendance.id', '=', 'attendance_details.attendance_id')
            ->join('projects', 'projects.id', '=', 'attendance.project_id')
            ->where('attendance.company_id', $companyId)
            ->where('projects.company_id', $companyId)
            ->where('attendance_details.employee_id', $employeeId)
            ->orderByDesc('attendance.attendance_date')
            ->limit(100)
            ->get([
                'attendance.id',
                'attendance.attendance_date',
                'attendance.status as approval_status',
                'attendance_details.status',
                'attendance_details.regular_hours',
                'attendance_details.overtime_hours',
                'attendance_details.notes',
                'projects.name as project_name',
            ])
            ->all();
    }
}
