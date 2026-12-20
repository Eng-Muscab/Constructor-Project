<?php

use App\Http\Controllers\Api\ConstructionResourceController;
use App\Http\Controllers\Api\ConstructionRecordDetailsController;
use App\Http\Controllers\Api\ConstructionCompanyController;
use App\Http\Controllers\Api\ConstructionWorkflowController;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session'])->group(function () {
    Route::get('/company', [ConstructionCompanyController::class, 'show']);
    Route::patch('/company', [ConstructionCompanyController::class, 'update']);

    Route::post('/material-requests', [ConstructionWorkflowController::class, 'createMaterialRequest']);
    Route::post('/material-requests/{materialRequestId}/approve', [ConstructionWorkflowController::class, 'approveMaterialRequest']);
    Route::post('/material-requests/{materialRequestId}/purchase-orders', [ConstructionWorkflowController::class, 'createPurchaseOrder']);

    Route::post('/project-budgets', [ConstructionWorkflowController::class, 'createProjectBudget']);
    Route::post('/project-budgets/{budgetId}/approve', [ConstructionWorkflowController::class, 'approveProjectBudget']);
    Route::post('/project-budgets/{budgetId}/revisions', [ConstructionWorkflowController::class, 'requestBudgetRevision']);
    Route::post('/budget-revisions/{revisionId}/approve', [ConstructionWorkflowController::class, 'approveBudgetRevision']);
    Route::post('/projects/{projectId}/status', [ConstructionWorkflowController::class, 'changeProjectStatus']);
    Route::post('/work-activities/{activityId}/progress', [ConstructionWorkflowController::class, 'recordActivityProgress']);

    Route::post('/purchase-orders/{purchaseOrderId}/approve', [ConstructionWorkflowController::class, 'approvePurchaseOrder']);
    Route::post('/purchase-orders/{purchaseOrderId}/goods-receipts', [ConstructionWorkflowController::class, 'receivePurchaseOrder']);
    Route::post('/supplier-invoices', [ConstructionWorkflowController::class, 'createSupplierInvoice']);
    Route::post('/supplier-invoices/{invoiceId}/approve', [ConstructionWorkflowController::class, 'approveSupplierInvoice']);
    Route::post('/supplier-invoices/{invoiceId}/payments', [ConstructionWorkflowController::class, 'paySupplierInvoice']);
    Route::post('/construction-expenses/{expenseId}/decision', [ConstructionWorkflowController::class, 'decideExpense']);
    Route::post('/construction-expenses/{expenseId}/payments', [ConstructionWorkflowController::class, 'payExpense']);

    Route::post('/inventory/issues', [ConstructionWorkflowController::class, 'issueMaterials']);
    Route::post('/inventory/transfers', [ConstructionWorkflowController::class, 'transferMaterials']);
    Route::post('/inventory/returns', [ConstructionWorkflowController::class, 'returnMaterials']);
    Route::post('/inventory/adjustments', [ConstructionWorkflowController::class, 'adjustStock']);
    Route::post('/attendance', [ConstructionWorkflowController::class, 'recordAttendance']);
    Route::post('/attendance/{attendanceId}/approve', [ConstructionWorkflowController::class, 'approveAttendance']);
    Route::get('/payroll-records', [ConstructionWorkflowController::class, 'listPayrollRecords']);
    Route::post('/payroll-periods/{periodId}/records', [ConstructionWorkflowController::class, 'recordPayroll']);
    Route::post('/payroll-periods/{periodId}/generate', [ConstructionWorkflowController::class, 'generatePayroll']);
    Route::post('/payroll-periods/{periodId}/approve', [ConstructionWorkflowController::class, 'approvePayroll']);
    Route::post('/payroll-periods/{periodId}/pay-all', [ConstructionWorkflowController::class, 'payAllPayrollRecords']);
    Route::post('/payroll-records/{recordId}/payments', [ConstructionWorkflowController::class, 'payPayrollRecord']);
    Route::post('/journal-entries', [ConstructionWorkflowController::class, 'postJournalEntry']);

    Route::get('/{resource}/{id}/details', [ConstructionRecordDetailsController::class, 'show'])->whereNumber('id');
    Route::post('/{resource}/{id}/image', [ConstructionResourceController::class, 'uploadImage'])->whereNumber('id');
    Route::delete('/{resource}/{id}/image', [ConstructionResourceController::class, 'removeImage'])->whereNumber('id');
    Route::get('/{resource}', [ConstructionResourceController::class, 'index']);
    Route::post('/{resource}', [ConstructionResourceController::class, 'store']);
    Route::get('/{resource}/{id}', [ConstructionResourceController::class, 'show'])->whereNumber('id');
    Route::patch('/{resource}/{id}', [ConstructionResourceController::class, 'update'])->whereNumber('id');
    Route::delete('/{resource}/{id}', [ConstructionResourceController::class, 'destroy'])->whereNumber('id');
});
