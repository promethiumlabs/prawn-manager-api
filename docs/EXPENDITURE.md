# Expenditure Tracker API

Expenditure is a tenant-level module for recording and reporting INR expenses. It uses the existing Express authentication, role checks and audit log. It has no business connections to operational records, inventory or the mobile API.

See the [tenant isolation audit](./TENANT_ISOLATION.md) for the reviewed boundaries and regression coverage.

## Access and storage

- MASTER uses the tenant assigned to the authenticated user. SUPER_ADMIN provisions client workspaces through the existing tenant administration API. FARM_USER and unauthenticated sessions are denied expenditure access.
- `ExpenseCategory` maps to `expense_categories`. Names are trimmed, spaces are collapsed, and case-insensitive uniqueness is enforced within each tenant. A nullable `system_key` identifies protected tenant-local copies of Direct Expenses, Indirect Expenses, Capital Expenses, Financial Expenses, and Other Expenses.
- The database provisions the five copies for existing and newly inserted tenants. Provisioning is idempotent. Protected rows cannot be updated or individually deleted, and custom rows cannot reserve the same names or be converted to defaults. Normal category administration only manages custom categories.
- `Expense` maps to `expenses`. A composite foreign key enforces tenant ownership of the category in PostgreSQL. Amounts are `DECIMAL(14,2)`, must be positive, and are accepted and returned as decimal strings. Dates are calendar dates (`YYYY-MM-DD`). The service stores actor IDs, writes to the existing audit log and soft-deletes expenses.
- Deactivated categories remain attached to historical expenses. An existing expense may retain its deactivated category when edited. Normal counts, reports and suggestions exclude soft-deleted expenses.

## Endpoints

All endpoints are under `/api/v1/expenditure` and require a bearer token.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/expenses` | Filtered list with count, page, page size and total across all matching rows |
| POST | `/expenses` | Record an expense |
| GET, PATCH, DELETE | `/expenses/:id` | Retrieve, edit or soft-delete a tenant expense |
| GET, POST | `/categories` | Search categories and usage counts, or create a category |
| PATCH | `/categories/:id` | Rename, deactivate or reactivate a category |
| GET | `/summary` | Fixed workspace totals, selected total/count and comparison |
| GET | `/analytics` | Trend, category totals and percentages, highest categories and payment totals |
| GET | `/suggestions` | Search by `kind=category\|title\|paidTo` and optional `q` |
| GET | `/export` | All matches as CSV or as printable report data via `format=report` |

The history, summary, analytics and export accept `range=today\|yesterday\|thisWeek\|lastWeek\|thisMonth\|lastMonth\|thisYear\|all\|custom`. Use inclusive `from` and `to` with `custom`. Optional `q` searches name, payee and reference. Optional `categoryId` and `paymentMethod` narrow results. `UNSPECIFIED` filters expenses with no payment method. History accepts one-based `page` and `pageSize`. History and export accept `sort=date\|amount` and `direction=asc\|desc`.

Current calendar ranges use Asia/Kolkata and Monday-start weeks. The four fixed cards describe whole workspace periods. Selected totals, comparison, analytics and export share the active filters. The comparison uses the immediately preceding interval of the same length in calendar days. If its total is zero, the percentage is omitted. All Time has no preceding period.

Required expense fields are `expenseDate`, `title`, `categoryId` and `amount`. Optional fields are `paymentMethod`, `paidTo`, `referenceNumber` and `notes`. Payment values are `CASH`, `UPI`, `BANK_TRANSFER`, `CARD`, `CHEQUE` and `OTHER`.

Title and payee completions use prior non-deleted expenses from the current tenant, ranking prefix matches, usage frequency, and recency. A title completion may include the most recently used category if it is active.

## Local development and deployment

Use the existing API environment, including `DATABASE_URL`, `JWT_SECRET` and `CORS_ORIGIN`. No new dependencies or environment variables are required.

On a local development database:

```sh
npm ci
npm run prisma:generate
npm run prisma:migrate
npm run dev
```

For validation, run the [isolated test database workflow](../README.md#isolated-integration-test-database-workflow). The new suite is `npm exec -- vitest run tests/expenditure.test.ts`. The full suite is `npm test` and includes operational integration tests.

DevOps applies `prisma/migrations/0004_protect_expenditure_defaults/migration.sql` using **`npm run prisma:migrate`**. Use the approved target `DATABASE_URL` and the normal release process.

```sh
npm ci
npm run prisma:validate
npm run prisma:generate
npm run build
npm run prisma:migrate
npm start
```

The migration adds the system key, a tenant-scoped uniqueness index, the category protection rules and the tenant provisioning trigger. If a custom category's normalized name matches a new default, the existing row becomes the protected default under the canonical name and is reactivated. Its ID and all expense links are retained. Other custom categories and expenditure rows are preserved. The database can clean up default-only categories during a whole-tenant deletion. Existing custom categories and expenses still block that deletion. The platform's normal tenant workflow uses deactivation.

Deploy the API before the Web bundle. Existing mobile versions continue to use the same operational API shapes. New feed application links are checked for tenant ownership and applicability using the IDs the APK already sends. Existing stored selections can remain in place when editing a record.
