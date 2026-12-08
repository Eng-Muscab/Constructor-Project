# Construction ERP setup

The application now exposes the Construction ERP API under `/api/v1/construction`. It uses the existing Laravel authentication and Spatie role/permission tables; each signed-in user must have a `company_id`.

## Database setup

1. Create a MySQL database, for example `construction_erp`, using `utf8mb4`.
2. Set `DB_CONNECTION=mysql`, `DB_DATABASE`, `DB_USERNAME` and `DB_PASSWORD` in `.env`.
3. Run `php artisan migrate`.
4. Run `php artisan db:seed`.

The seeder creates the default company (`DEFAULT`), construction permissions and starter work categories. It assigns any existing users without a company to the default company, including the seeded `admin@example.com` account. Change the seeded account password before using a deployed environment.

Migrations are additive: existing School ERP tables and data are not dropped. The School API routes and frontend screens are no longer active, but the historical migrations remain so existing installations can upgrade without erasing records. Use a new database for a clean deployment; do not use `migrate:fresh` on a database that contains data.

To populate the active Construction ERP list pages with repeatable Somali demo data, run:

```text
php artisan db:seed --class=ConstructionDemoSeeder
```

The seeder adds 15 demo rows to each visible construction resource list, plus 15 sample users and role records. It uses reserved `example.test` email addresses, generated passwords, Somali locations, and USD amounts, and is safe to rerun. It does not clear existing data or seed the retired School ERP screens.

## Data areas

- Company, users, departments, project membership, project documents and status history.
- Projects, work categories, activities, assignments, progress and activity documents.
- Versioned project budgets, category/activity allocations, revisions and approvals.
- Employees, positions, project assignments, effective-dated wages, attendance and payroll.
- Suppliers, material requests, quotations, purchase orders, goods receipts and supplier invoices.
- Materials, warehouses, transfer/issue/return/adjustment documents, movement ledger and warehouse balances.
- Project expenses, cash/bank accounts, payments and allocations, fiscal periods and double-entry journals.
- Equipment, subcontractors/contracts, approval history, audit logs and system settings.

The existing School ERP `accounts` table is a cash/bank account table, so the construction general ledger uses `chart_of_accounts`. Construction project costs use `construction_expenses`; the existing `expense_categories` table is extended with company-aware fields rather than recreated.

## API

All routes require a valid Sanctum token and an active, unlocked user. Generic master-data endpoints are company-scoped:

```text
GET|POST       /api/v1/construction/{resource}
GET|PATCH|DELETE /api/v1/construction/{resource}/{id}
```

Resources include `projects`, `work-categories`, `materials`, `material-categories`, `employees`, `departments`, `positions`, `suppliers`, `warehouses`, `equipment`, `subcontractors`, `chart-of-accounts`, `cash-accounts`, `bank-accounts`, `expense-categories`, `construction-expenses`, `fiscal-periods` and `payroll-periods`. User CRUD is available under `/api/v1/users`; these endpoints are scoped to the signed-in user's company.

Transactional endpoints enforce approvals and database transactions:

```text
POST /material-requests
POST /material-requests/{id}/approve
POST /material-requests/{id}/purchase-orders
POST /purchase-orders/{id}/approve
POST /purchase-orders/{id}/goods-receipts
POST /supplier-invoices
POST /supplier-invoices/{id}/approve
POST /supplier-invoices/{id}/payments
POST /inventory/issues
POST /inventory/transfers
POST /inventory/returns
POST /inventory/adjustments
POST /attendance
POST /attendance/{id}/approve
POST /payroll-periods/{id}/generate
POST /payroll-periods/{id}/approve
POST /payroll-records/{id}/payments
POST /project-budgets
POST /project-budgets/{id}/approve
POST /project-budgets/{id}/revisions
POST /budget-revisions/{id}/approve
POST /projects/{id}/status
POST /work-activities/{id}/progress
POST /construction-expenses/{id}/decision
POST /construction-expenses/{id}/payments
POST /journal-entries
```

Goods receipt, supplier invoice and supplier payment are separate records. Stock posting is serialized with row locks and updates both the movement ledger and balance table. Payroll generation reads approved attendance and effective-dated wage records. Journal posting rejects unbalanced entries and closed/out-of-period dates. Posted financial and stock events are retained in the audit log.

The schema covers additional areas that do not yet have dedicated workflow endpoints or frontend screens, including quotation capture, employee wage/assignment management, project/activity document uploads, equipment assignment and maintenance, subcontractor contracts/payments, reports and automatic journal generation from operational events. Journal entries can currently be posted manually. Treat these areas as schema foundations, not finished workflows.

## Migration compatibility

The existing `accounts` table and organization/branch schema are retained for compatibility with the earlier School ERP migrations. Construction workflows use the new company/project tables and do not infer a company from `X-Branch-Id`.
