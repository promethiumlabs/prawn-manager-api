# Tenant isolation audit

This audit covers the API and Web application. PostgreSQL verification used disposable client fixtures against a database migrated through the existing migration history.

## Roles and trust boundary

- SUPER_ADMIN provisions clients, lists and updates Master Accounts, and performs the existing owner-administration operations. The separate context endpoint accepts an explicit active client or farmer target. Ordinary hierarchy details stay in the authenticated tenant. The expenditure workspace requires a MASTER session.
- MASTER accounts manage their own tenant. The API validates the signed session and reloads the user, tenant, role, active state and token version from PostgreSQL. Client-supplied IDs can narrow queries or identify a requested relationship only after ownership validation.
- FARM_USER remains a tenant member. Farmer profiles, farm and pond data, operational records, movements and configuration assignments obey the existing farmer scope. Tenant product availability and configuration catalog reads are available within the tenant. Expenditure access is denied.

## Reviewed boundaries

| Area | Verification and result |
| --- | --- |
| Authentication and provisioning | Reviewed login, refresh, JWT verification, server-derived scope, revocation checks, role middleware and SUPER_ADMIN-only tenant provisioning. New clients receive a distinct tenant and five categories. Globally unique usernames use a generic conflict response. |
| Farmers, farms and ponds | Lists, searches and mutations already used tenant scope. Detail reads now apply tenant scope before loading any nested rows. Valid foreign and missing identifiers return the same response. Creation and assignment use composite tenant ownership. |
| Platform context | Preserved explicit authorized context access. Both explicit tenant and farmer-derived selection now reject inactive clients. Lifecycle administration stays on the existing platform routes. |
| Feed, tray and sampling | Reviewed reads, pagination counts, save and update scopes, farmer checks and pond ownership. Newly linked feed applications now require an active, applicable configuration in the same tenant. Existing stored selections are retained when unchanged. |
| Inventory, products and stock movements | Product, balance verification, summary, movements and ledger updates use the authenticated tenant. Farmer movement history is additionally filtered by farmer. Product availability and inventory aggregates are tenant-wide as before. |
| Configuration and master data | Configuration lookups, mutation targets and assignment targets use the tenant. FARM_USER assignment lists now return only assignments to that farmer or their ponds. Operational resolution uses the owned pond or the signed-in farmer. No other defaults were introduced. |
| Dashboard and reports | Operational dashboards and reports derive figures and exports from tenant-scoped API data. Expenditure lists, counts, summaries, analytics, printable data and CSV use the authenticated tenant. |
| Audit logs | Reviewed authenticated tenant and actor metadata and composite database relationships. The API has no general-purpose audit-log browsing route. Operational mutations continue to write audit records where implemented. |
| Expenditure | Read and write scopes, category ownership, active-category checks, category search, title and payee suggestions, all aggregates and exports are regression-tested across independent clients. Soft-deleted expenses are excluded. |
| Web state | Tenant and actor are part of operational cache keys. Authentication transitions clear cached queries, the workspace snapshot and operational context, and remount authenticated views. Earlier responses and token refreshes cannot be applied to the new session. The old shared local-storage snapshot is retired. |

Authenticated responses prohibit shared caching. Unexpected production errors use a generic response while retaining server-side diagnostics.

## Verification scope

The regression suite covers successful authorized operations and denial of representative GET, POST, PATCH, PUT and DELETE requests across tenants. Existing tests cover role handling, record operations and database constraints. The audit covers this code and the isolated runtime. Deployed infrastructure and direct database credentials are outside that verification scope.
