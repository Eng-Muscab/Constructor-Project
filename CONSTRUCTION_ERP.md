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
- Employees, titles (`positions` in the API), project assignments, attendance, weekly salaries and payroll.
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

Resources include `projects`, `work-categories` (shown as "Departments" under Projects; `departments` are the employee departments), `revenues` (money received for a project), `materials`, `material-categories`, `employees`, `departments`, `positions`, `suppliers`, `warehouses`, `equipment`, `subcontractors`, `payment-methods`, `chart-of-accounts`, `cash-accounts`, `bank-accounts`, `expense-categories`, `construction-expenses`, `fiscal-periods` and `payroll-periods`. User CRUD is available under `/api/v1/users`; these endpoints are scoped to the signed-in user's company. `GET`/`PUT /api/v1/construction/waafi-settings` holds the WAAFI gateway settings; the API key is stored encrypted and never returned (`has_api_key` tells whether one is saved). `POST .../waafi-settings/test` only checks that WAAFI can be reached, and `GET /api/v1/construction/waafi-transactions` lists gateway payments; nothing creates them yet. Resource lists accept `date_from` and `date_to` plus the dropdown filters named in `config/construction.php`. Every payment (salaries, expenses, supplier invoices) and every revenue takes a `payment_method_id`; `GET /payment-method-options` lists the ones that can be picked. `GET /transactions` lists all money in and out with totals per month and currency.

Codes, references and document numbers are issued by the server, one sequence per company (`PRJ-0001`, `EMP-0001`, `CUS-0001`, `PAY-0001`, ...). This covers master data and every transactional endpoint below, including budget `version` and `revision_no`. Do not send them; any value sent is ignored. A supplier's own `supplier_invoice_no` is still entered by the user. Prefixes are set under `code` in `config/construction.php`.

Employees require `full_name`, `phone` and `department_id`; `hire_date` defaults to today. Customers require `customer_type` (`company` or `person`; filter the list with `?customer_type=person`), `name`, `phone`, `contact_name` and `contact_phone`; `register_date` defaults to today. Projects take a `customer_id`, and `client_name` is a read-only copy of that customer's name.

Every record returned by these endpoints has `who` (the user behind the latest logged action, or `System` when there is none) and `who_action` (`created`, `updated`, `approved`, ...).

Project breakdown endpoints (used by the web app and available to the mobile app). Every project has three sections, Structural, Other and Finishing, which share the contract amount 40/0/60 by default (`config/construction.php`, `project_sections`):

```text
GET    /projects/{id}/breakdown     sections with allocated, planned, spent and pending amounts, plus nested items
PUT    /projects/{id}/sections      {"sections": [{"id": 1, "budget_percent": 40}, ...]}; must total 100
POST   /projects/{id}/items         {"project_section_id", "parent_id", "type": "work|material", "name", ...}
PATCH  /project-items/{id}
DELETE /project-items/{id}
```

Project location and engineers. A project's `district` is optional and must be a name from `/districts`; add or rename districts in `config/construction.php`. Engineers are active employees:

```text
GET    /districts                   [{"name", "flag"}]; flag is an image path
GET    /projects/{id}/engineers     "engineers" on the project, plus "available" employees for users who can edit projects
POST   /projects/{id}/engineers     {"employee_id", "role", "assigned_date"}; assigned_date defaults to today
PATCH  /project-engineers/{id}      {"role", "assigned_date"}
DELETE /project-engineers/{id}
```

Every details page has an image gallery. `{resource}` is `projects`, `employees`, `customers`, `suppliers` or `materials`. Project images are stored in `project_images`, the others in `record_images`, newest first. Reading needs the "view" permission of that resource, adding and deleting the "edit" permission. Send one file per request (JPG, PNG, WEBP or GIF, up to 10 MB):

```text
GET    /{resource}/{id}/images            [{"id", "title", "image_url", "created_at", "who", "can_delete"}]
POST   /{resource}/{id}/images            multipart form: "image", optional "title" (defaults to the file name)
DELETE /{resource}/{id}/images/{imageId}
```

Spent amounts come from approved or paid `construction-expenses` that have a `project_section_id`. Supplier invoices and payroll are not included.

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
GET  /attendance?project_id=&date=
POST /attendance
GET  /weekly-salaries?date=
POST /weekly-salaries/payments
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

Goods receipt, supplier invoice and supplier payment are separate records. Stock posting is serialized with row locks and updates both the movement ledger and balance table. Attendance is only `present` or `absent`: `GET /attendance` lists the employees to mark on a project and day (without `project_id`: every mark taken that day), `POST /attendance` takes `{project_id, employees: [{employee_id, status}]}` and always counts for today (Africa/Mogadishu); another day is refused. A present day is charged at the employee's salary divided by the working days it covers (daily 1, weekly 6, monthly 26, set in `config/construction.php`) and keeps that amount after a raise. An employee can be present at one project a day. `GET /weekly-salaries` gives each employee's days (Saturday to Friday), total, paid and balance; `POST /weekly-salaries/payments` pays up to the balance. Journal posting rejects unbalanced entries and closed/out-of-period dates. Posted financial and stock events are retained in the audit log.

The schema covers additional areas that do not yet have dedicated workflow endpoints or frontend screens, including quotation capture, employee wage/assignment management, project/activity document uploads, equipment assignment and maintenance, subcontractor contracts/payments, reports and automatic journal generation from operational events. Journal entries can currently be posted manually. Treat these areas as schema foundations, not finished workflows.

## Migration compatibility

The existing `accounts` table and organization/branch schema are retained for compatibility with the earlier School ERP migrations. Construction workflows use the new company/project tables and do not infer a company from `X-Branch-Id`.
