<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\GeneratesCodes;
use App\Http\Controllers\Api\Concerns\TakesPayments;
use App\Http\Controllers\Api\Concerns\WorksOnProjects;
use App\Support\ProjectPayments;
use App\Support\SiteWages;
use App\Traits\ApiResponseTrait;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;

/** Pays an engineer for the work on a floor, something rented, or a material invoice: all of it or a part. */
class ProjectPaymentController extends Controller
{
    use ApiResponseTrait, GeneratesCodes, TakesPayments, WorksOnProjects;

    public function payWork(Request $request, int $itemId)
    {
        return $this->pay($request, ProjectPayments::WORK, 'project_items', $itemId);
    }

    public function payInvoice(Request $request, int $invoiceId)
    {
        return $this->pay($request, ProjectPayments::INVOICE, 'project_material_invoices', $invoiceId);
    }

    private function pay(Request $request, string $type, string $table, int $id)
    {
        $companyId = $this->authorizeCompany($request, 'pay construction expenses');
        [$data, $method] = $this->paymentFields($request, $companyId, ['amount' => ['required', 'numeric', 'decimal:0,2', 'gt:0', 'max:999999999999']]);
        $projectId = (int) ProjectPayments::projectIds($type, [$id])->first();

        $paymentId = DB::transaction(function () use ($request, $companyId, $projectId, $type, $table, $id, $data, $method) {
            // Locking the project first makes a payment and a change to the same project wait for each other.
            $project = DB::table('projects')->where('id', $projectId)->where('company_id', $companyId)->whereNull('deleted_at')->lockForUpdate()->first();
            $record = $project ? DB::table($table)->where('id', $id)->first() : null;
            abort_if(! $record || ($type === ProjectPayments::WORK && ($record->parent_id === null || ! in_array($record->type, ProjectPayments::PAID_ITEMS, true))), 404, 'Item not found.');

            $total = $type === ProjectPayments::WORK ? (float) $record->planned_amount : ProjectPayments::invoiceTotal($record);
            $left = round($total - (float) (ProjectPayments::paid($type, [$id])[$id] ?? 0), 2);
            abort_if($left <= 0, 409, 'This is already paid in full.');
            abort_if(round((float) $data['amount'], 2) > $left, 422, 'The amount is more than what is left to pay (' . number_format($left, 2) . ').');

            if ($type === ProjectPayments::WORK && $record->engineer_id) {
                // The salaries of the engineer's workers come out of the same money, so what they are still owed is kept for them.
                $owed = SiteWages::owed($companyId, $projectId, (int) $record->engineer_id);
                $most = round(SiteWages::engineerLines($projectId, (int) $record->engineer_id)->sum() - $owed, 2);
                abort_if($owed > 0 && round((float) $data['amount'], 2) > $most, 409, 'The workers of this engineer are still owed ' . number_format($owed, 2) . ' from this money. '
                    . ($most > 0 ? 'Pay at most ' . number_format($most, 2) . ', or pay' : 'Pay') . ' the workers first in Weekly Salaries.');
            }
            $paymentId = $this->postPayment($request, $companyId, $data, $method, $project->currency_code, $type, $id);
            if ($type === ProjectPayments::WORK) {
                ProjectPayments::matchWork($id);
            }
            $this->audit($companyId, $request, 'paid', $table, $id, ['outstanding_amount' => $left], ['payment_id' => $paymentId, 'amount' => $data['amount']]);

            return $paymentId;
        });

        return $this->createdResponse(DB::table('payments')->find($paymentId), 'Payment saved.');
    }
}
