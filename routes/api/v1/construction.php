<?php

use App\Http\Controllers\Api\AttendanceController;
use App\Http\Controllers\Api\ConstructionResourceController;
use App\Http\Controllers\Api\ConstructionRecordDetailsController;
use App\Http\Controllers\Api\ConstructionCompanyController;
use App\Http\Controllers\Api\ConstructionWorkflowController;
use App\Http\Controllers\Api\PaymentCancelController;
use App\Http\Controllers\Api\ProjectBreakdownController;
use App\Http\Controllers\Api\ProjectEngineerController;
use App\Http\Controllers\Api\ProjectPaymentController;
use App\Http\Controllers\Api\RecordImageController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\StatementController;
use App\Http\Controllers\Api\TransactionController;
use App\Http\Controllers\Api\WaafiSettingsController;
use App\Http\Controllers\Api\SiteReportController;
use App\Http\Controllers\Api\SiteWorkerController;
use App\Http\Controllers\Api\WeeklySalaryController;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

Route::middleware(['auth:sanctum', 'active.user', 'unlocked.session', 'delete.reason'])->group(function () {
    Route::get('/company', [ConstructionCompanyController::class, 'show']);
    Route::patch('/company', [ConstructionCompanyController::class, 'update']);

    Route::get('/waafi-settings', [WaafiSettingsController::class, 'show']);
    Route::put('/waafi-settings', [WaafiSettingsController::class, 'update']);
    Route::post('/waafi-settings/test', [WaafiSettingsController::class, 'test'])->middleware('throttle:10,1');
    Route::get('/waafi-transactions', [WaafiSettingsController::class, 'transactions']);

    Route::get('/overview', [ConstructionResourceController::class, 'overview']);
    Route::get('/reports/profit-loss', [ReportController::class, 'profitLoss']);
    Route::get('/reports/employees', [ReportController::class, 'employees']);
    Route::get('/reports/projects', [ReportController::class, 'projects']);
    Route::get('/reports/income-statement', [ProjectBreakdownController::class, 'incomeStatement']);
    Route::get('/reports/statements/customers', [StatementController::class, 'customer']);
    Route::get('/reports/statements/employees', [StatementController::class, 'employee']);
    Route::get('/reports/statements/expenses', [ProjectBreakdownController::class, 'expenseStatement']);
    Route::get('/reports/customers', [ReportController::class, 'customers']);
    Route::get('/reports/payroll', [ReportController::class, 'payroll']);
    Route::get('/transactions', [TransactionController::class, 'index']);
    Route::delete('/payments/{paymentId}', PaymentCancelController::class)->whereNumber('paymentId');
    // What can be picked in a payment form, for people who may record payments but not manage the methods.
    Route::get('/payment-method-options', function (Request $request) {
        abort_unless($request->user()->canAny(['pay payroll', 'pay construction expenses', 'create construction expenses', 'create revenues', 'edit revenues', 'view payment methods']), 403);

        return response()->json(['data' => DB::table('payment_methods')->where('company_id', $request->user()->company_id)->where('is_active', true)
            ->whereNull('deleted_at')->orderBy('name')->get(['id', 'name', 'method_type', 'account_number'])]);
    });

    Route::post('/material-requests', [ConstructionWorkflowController::class, 'createMaterialRequest']);
    Route::post('/material-requests/{materialRequestId}/approve', [ConstructionWorkflowController::class, 'approveMaterialRequest']);
    Route::post('/material-requests/{materialRequestId}/purchase-orders', [ConstructionWorkflowController::class, 'createPurchaseOrder']);

    Route::post('/project-budgets', [ConstructionWorkflowController::class, 'createProjectBudget']);
    Route::post('/project-budgets/{budgetId}/approve', [ConstructionWorkflowController::class, 'approveProjectBudget']);
    Route::post('/project-budgets/{budgetId}/revisions', [ConstructionWorkflowController::class, 'requestBudgetRevision']);
    Route::post('/budget-revisions/{revisionId}/approve', [ConstructionWorkflowController::class, 'approveBudgetRevision']);
    Route::get('/projects/{projectId}/open-work', [ConstructionWorkflowController::class, 'openProjectWork']);
    Route::post('/projects/{projectId}/status', [ConstructionWorkflowController::class, 'changeProjectStatus']);
    Route::post('/work-activities/{activityId}/progress', [ConstructionWorkflowController::class, 'recordActivityProgress']);

    Route::post('/purchase-orders/{purchaseOrderId}/approve', [ConstructionWorkflowController::class, 'approvePurchaseOrder']);
    Route::post('/purchase-orders/{purchaseOrderId}/goods-receipts', [ConstructionWorkflowController::class, 'receivePurchaseOrder']);
    Route::post('/supplier-invoices', [ConstructionWorkflowController::class, 'createSupplierInvoice']);
    Route::post('/supplier-invoices/{invoiceId}/approve', [ConstructionWorkflowController::class, 'approveSupplierInvoice']);
    Route::post('/supplier-invoices/{invoiceId}/payments', [ConstructionWorkflowController::class, 'paySupplierInvoice']);
    Route::post('/construction-expenses/{expenseId}/payments', [ConstructionWorkflowController::class, 'payExpense']);

    Route::post('/inventory/issues', [ConstructionWorkflowController::class, 'issueMaterials']);
    Route::post('/inventory/transfers', [ConstructionWorkflowController::class, 'transferMaterials']);
    Route::post('/inventory/returns', [ConstructionWorkflowController::class, 'returnMaterials']);
    Route::post('/inventory/adjustments', [ConstructionWorkflowController::class, 'adjustStock']);
    Route::get('/attendance', [AttendanceController::class, 'index']);
    Route::get('/site-reports', [SiteReportController::class, 'index']);
    Route::get('/site-reports/options', [SiteReportController::class, 'options']);
    Route::get('/site-reports/today', [SiteReportController::class, 'today']);
    Route::post('/site-reports', [SiteReportController::class, 'store']);
    Route::get('/site-reports/{id}', [SiteReportController::class, 'show'])->whereNumber('id');
    Route::delete('/site-reports/{id}', [SiteReportController::class, 'destroy'])->whereNumber('id');
    Route::post('/site-reports/{id}/images', [SiteReportController::class, 'storeImage'])->whereNumber('id');
    Route::delete('/site-reports/{id}/images/{imageId}', [SiteReportController::class, 'destroyImage'])->whereNumber(['id', 'imageId']);
    Route::get('/site-workers', [SiteWorkerController::class, 'index']);
    Route::post('/site-workers', [SiteWorkerController::class, 'store']);
    Route::patch('/site-workers/{id}', [SiteWorkerController::class, 'update'])->whereNumber('id');
    Route::delete('/site-workers/{id}', [SiteWorkerController::class, 'destroy'])->whereNumber('id');
    Route::get('/weekly-salaries', [WeeklySalaryController::class, 'index']);
    Route::post('/weekly-salaries/payments', [WeeklySalaryController::class, 'pay']);
    Route::get('/payroll-records', [ConstructionWorkflowController::class, 'listPayrollRecords']);
    Route::post('/payroll-charges', [ConstructionWorkflowController::class, 'chargePayroll']);
    Route::get('/payroll-payments', [ConstructionWorkflowController::class, 'listPayrollPayments']);
    Route::get('/expense-payments', [ConstructionWorkflowController::class, 'listExpensePayments']);
    Route::post('/payroll-periods/{periodId}/records', [ConstructionWorkflowController::class, 'recordPayroll']);
    Route::post('/payroll-periods/{periodId}/approve', [ConstructionWorkflowController::class, 'approvePayroll']);
    Route::post('/payroll-periods/{periodId}/pay-all', [ConstructionWorkflowController::class, 'payAllPayrollRecords']);
    Route::post('/payroll-records/{recordId}/payments', [ConstructionWorkflowController::class, 'payPayrollRecord']);
    Route::post('/journal-entries', [ConstructionWorkflowController::class, 'postJournalEntry']);

    Route::get('/projects/{projectId}/breakdown', [ProjectBreakdownController::class, 'show'])->whereNumber('projectId');
    Route::get('/projects/{projectId}/summary', [ProjectBreakdownController::class, 'summary'])->whereNumber('projectId');
    Route::get('/projects/{projectId}/expenses', [ProjectBreakdownController::class, 'expenses'])->whereNumber('projectId');
    Route::put('/projects/{projectId}/sections', [ProjectBreakdownController::class, 'updateSections'])->whereNumber('projectId');
    Route::put('/projects/{projectId}/structure', [ProjectBreakdownController::class, 'updateStructure'])->whereNumber('projectId');
    Route::post('/projects/{projectId}/contract-additions', [ProjectBreakdownController::class, 'storeContractAddition'])->whereNumber('projectId');
    Route::delete('/project-contract-additions/{additionId}', [ProjectBreakdownController::class, 'destroyContractAddition'])->whereNumber('additionId');
    Route::post('/projects/{projectId}/contract-files', [ProjectBreakdownController::class, 'storeContractFiles'])->whereNumber('projectId');
    Route::delete('/project-contract-files/{fileId}', [ProjectBreakdownController::class, 'destroyContractFile'])->whereNumber('fileId');
    Route::post('/projects/{projectId}/budget-extras', [ProjectBreakdownController::class, 'storeBudgetExtra'])->whereNumber('projectId');
    Route::delete('/project-budget-extras/{extraId}', [ProjectBreakdownController::class, 'destroyBudgetExtra'])->whereNumber('extraId');
    Route::post('/projects/{projectId}/items', [ProjectBreakdownController::class, 'storeItem'])->whereNumber('projectId');
    Route::post('/projects/{projectId}/material-invoices', [ProjectBreakdownController::class, 'storeMaterialInvoice'])->whereNumber('projectId');
    Route::patch('/project-items/{itemId}', [ProjectBreakdownController::class, 'updateItem'])->whereNumber('itemId');
    Route::delete('/project-items/{itemId}', [ProjectBreakdownController::class, 'destroyItem'])->whereNumber('itemId');
    Route::post('/project-items/{itemId}/payments', [ProjectPaymentController::class, 'payWork'])->whereNumber('itemId');
    Route::post('/project-material-invoices/{invoiceId}/payments', [ProjectPaymentController::class, 'payInvoice'])->whereNumber('invoiceId');

    Route::get('/districts', fn () => response()->json(['data' => collect(config('construction.districts'))->map(fn ($flag, $name) => ['name' => $name, 'flag' => $flag])->values()]));
    Route::get('/projects/{projectId}/engineers', [ProjectEngineerController::class, 'index'])->whereNumber('projectId');
    Route::get('/projects/{projectId}/engineers/{engineerId}', [ProjectEngineerController::class, 'show'])->whereNumber(['projectId', 'engineerId']);
    Route::post('/projects/{projectId}/engineers', [ProjectEngineerController::class, 'store'])->whereNumber('projectId');
    Route::patch('/project-engineers/{id}', [ProjectEngineerController::class, 'update'])->whereNumber('id');
    Route::delete('/project-engineers/{id}', [ProjectEngineerController::class, 'destroy'])->whereNumber('id');

    Route::where(['resource' => 'projects|employees|customers', 'id' => '[0-9]+', 'imageId' => '[0-9]+'])->group(function () {
        Route::get('/{resource}/{id}/images', [RecordImageController::class, 'index']);
        Route::post('/{resource}/{id}/images', [RecordImageController::class, 'store']);
        Route::patch('/{resource}/{id}/images/{imageId}/primary', [RecordImageController::class, 'primary']);
        Route::delete('/{resource}/{id}/images/{imageId}', [RecordImageController::class, 'destroy']);
    });

    Route::get('/{resource}/{id}/details', [ConstructionRecordDetailsController::class, 'show'])->whereNumber('id');
    Route::get('/{resource}', [ConstructionResourceController::class, 'index']);
    Route::post('/{resource}', [ConstructionResourceController::class, 'store']);
    Route::get('/{resource}/{id}', [ConstructionResourceController::class, 'show'])->whereNumber('id');
    Route::patch('/{resource}/{id}', [ConstructionResourceController::class, 'update'])->whereNumber('id');
    Route::delete('/{resource}/{id}', [ConstructionResourceController::class, 'destroy'])->whereNumber('id');
});
