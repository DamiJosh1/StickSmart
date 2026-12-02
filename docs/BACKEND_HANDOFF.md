# StickSmart — Frontend Architecture & Backend Handoff Specification

> **Status:** Frontend Complete (Phases 1–6) | **Backend / Database Provisioning:** Deferred by specification until frontend verification passes.  
> **Brand Spelling Standard:** `StickSmart` (single compound word; never `"Stick Smart"`).

---

## 1. Complete Route Inventory (`src/routes/routes.ts`)

### Public Authentication
- `/login` — Email/password login + role-aware demo account switcher
- `/register` — Merchant & business registration
- `/forgot-password` — Recovery flow entry
- `/reset-password` — Password reset completion

### Setup
- `/onboarding` — Business setup wizard (starter items prefilling name + unit only, never fabricated quantities)

### Core & Daily Intelligence
- `/dashboard` — Overview & **Daily Business Calculator** (7 KPI tiles + drill-down modal)
- `/timeline` — Daily Activity Timeline across all 13 event types (filterable by date, type, staff, status, late-entry)
- `/reconciliation` — Cash Drawer Reconciliation + read-only Bank Transfers/POS summary + stock quick check
- `/closeout` — 10-step Guided End-of-Day Closeout Wizard & printable A4 Daily Summary Report *(Owner & Manager only)*

### Inventory, Stocktake & Physical Operations
- `/inventory` — Inventory catalogue with unit prices, stock states, confidence indicators, quick filters
- `/inventory/new` — Add product with optional opening stock certainty (`Counted`, `Estimated`, `Unknown`) & packaging conversion
- `/inventory/:productId` — Product detail, price/cost change history, multi-unit definitions (`ProductUnit`), quarantine count, movements
- `/inventory/:productId/edit` — Edit product, costs, packaging conversions, thresholds, aliases
- `/stock-losses` — Dedicated Stock Losses & Damage logger (`Damaged`, `Expired`, `Spoiled`, `Missing`, `Used internally`) with optional photo upload
- `/returns` — Customer Returns & Refunds + Supplier Returns & Credit/Refund tracking
- `/stock-movements` — Chronological immutable stock ledger
- `/stocktake` — Stocktake sessions list
- `/stocktake/new` — Guided Stocktake (Whole shop / Category / Shelf / Selected, Blind count toggle, explicit `Counted: 0`, Discrepancy Split Reasons, Adjustment Preview)

### Sales, Credit & Operating Expenses
- `/sales` — Sales ledger with cancellation & reversal support
- `/sales/new` — Record Sale (multi-unit selector, discount, Cash/Transfer/POS/Credit/Partial payment, due date, below-cost & negative-stock acknowledgements)
- `/sales/quick-entry` — AI natural-language Quick Sale parser with clarification & confirmation gate
- `/sales/catch-up` — Catch-Up Missed Sales (Late itemized entry or Unallocated cash/transfer turnover for later allocation)
- `/sales/:saleId` — Sale detail, payment summary, linked repayments, refund link, cancellation/reversal workflow
- `/credit` — Open Customer Credit balances, due dates, partial/full repayments (records `CustomerPayment` without duplicating revenue)
- `/expenses` — Operating Expenses ledger (`Transportation`, `Fuel`, `Electricity`, `Packaging`, `Rent`, `Staff-related operating costs`, `Repairs`, `Other`) with receipt attachment & monthly rent reference

### Purchasing & Suppliers
- `/purchases` — Purchases & awaiting-delivery invoices ledger
- `/purchases/new` — Receive Stock (against awaiting invoice or direct delivery, per-line outcomes, damaged qty, substitutes, inline unit conversion saving)
- `/purchases/:purchaseId` — Purchase detail, Invoice Lifecycle badge (`Invoice uploaded` -> `Invoice reviewed` -> `Awaiting delivery` -> `Partially received` -> `Fully received`), discrepancy resolution
- `/suppliers` — Supplier directory, shortage statistics (`X of Y deliveries had shortages`), duplicate merge workflow *(Owner & Manager only)*
- `/suppliers/:supplierId` — Supplier detail, `tel:` / `wa.me` actions, date-filtered invoices, discrepancy resolution, supplier returns/credits received, dated notes *(Owner & Manager only)*

### Intelligence, Reports, Notifications & Admin
- `/ai/shelf-review` — AI Shelf Photo / Video review (low-quality warning, uncertain-first ordering, side-by-side duplicate detection, alias saving, creates Draft Estimated stocktake)
- `/ai/invoice-scan` — AI Invoice Scanner (zoomable preview, duplicate invoice warning, line sum vs printed total check, Save as Awaiting Delivery or Confirm Delivery line-by-line)
- `/assistant` — StickSmart Assistant querying live calculator & inventory records with supporting links & honest "I cannot tell from the records" handling
- `/reports` — 10-report catalogue synced with `<DateRangeSelector />`, URL params, `includeUnconfirmed`, `<RecordListModal />` drill-down, CSV (integer kobo + decimal display), A4 print preview *(Owner & Manager only)*
- `/notifications` — Grouped operational alerts across all 6 alert categories
- `/team` — Team & role roster *(Owner & Manager only)*
- `/team/invite` — Invite staff/manager *(Owner only)*
- `/settings` — Business profile, inventory & calculation preferences (`weekStartsOn`, `stockLossReducesOperatingResult`, `monthlyRentAllocationNaira`), notifications, account security *(Owner only)*

---

## 2. Reusable Component Inventory (`src/components/`)

- `DateRangeSelector.tsx` — Presets (`Today`, `Yesterday`, `This week`, `Last 7 days`, `Custom` modal) in merchant timezone
- `MetricTile.tsx` — Clickable KPI card with tabular numerals and neutral status labels
- `RecordListModal.tsx` — Supporting records drill-down modal with search, sort, formula breakdown, missing-cost quick fix links, and excluded records section
- `DailyBusinessCalculator.tsx` — 7-KPI calculator panel shared across Overview & Reports
- `QuickStockLookupModal.tsx` — Global `Ctrl+K` / header instant lookup showing stock, prices, aliases, and quick actions
- `StatusIndicator.tsx` — `StockConfidenceIndicator`, `StockQuantityIndicator`, `ConnectionStatusIndicator`
- `DataTable.tsx`, `Card.tsx`, `Badge.tsx`, `Button.tsx`, `IconButton.tsx`, `Input.tsx`, `Select.tsx`, `Modal.tsx`, `ConfirmDialog.tsx`, `PageHeader.tsx`, `SearchInput.tsx`, `PermissionDenied.tsx`, `BrandWordmark.tsx`, `EmptyState.tsx`

---

## 3. Data Model, Money Arithmetic & Calculation Rules

### Money Precision (`src/utils/money.ts`)
- All monetary calculations execute in **integer Kobo** (`1 NGN = 100 Kobo`) via `nairaToKobo`, `koboToNaira`, and `formatKobo`.
- Missing costs/prices MUST remain `null` (displayed as `Incomplete` / `Cost unknown`) and MUST NEVER be coerced to `0`.

### Single Source of Truth (`src/calculations/dailyBusinessCalculator.ts`)
`calculateDailyBusiness(input)` accepts merchant, date range, and all 7 operational collections and outputs `DailyCalculatorResult`:
1. **Net Sales Revenue** = `Gross confirmed sales (incl. unallocated turnover) - Discounts - Confirmed customer refunds`. Excluded: cancelled/reversed sales, drafts, pending sync / failed sync (unless `includeUnconfirmed` is toggled).
2. **Money Collected** = `Cash + Transfer + POS/Other paid at sale + Unallocated turnover + Customer credit repayments - Cash/Transfer refund payouts`. Never counts unpaid credit; earlier credit repayments add to collected money without creating duplicate revenue.
3. **Cost of Goods Sold (COGS)** = `Sum(soldBaseUnitQty * unitCostSnapshot)` minus resalable confirmed return cost. Any missing `unitCostSnapshot` or unallocated turnover marks COGS (`cogsKobo`), Gross Profit (`grossProfitKobo`), and Estimated Operating Result (`estimatedOperatingResultKobo`) as `null` (`Incomplete`).
4. **Gross Profit** = `Net Sales Revenue - COGS` (if COGS is complete).
5. **Recorded Operating Expenses** = Confirmed records in `expenses` only. Never includes inventory purchases or stock losses.
6. **Estimated Operating Result** = `Gross Profit - Recorded Operating Expenses` (minus `Stock Losses` only if `merchant.preferences.stockLossReducesOperatingResult` is `true`). Always labeled `"Estimated operating result"`, never `"Net profit"`.
7. **Goods Bought** = Confirmed `Received` or `Partial` purchase deliveries only; `Awaiting delivery` invoices never enter inventory, COGS, or Goods Bought.
8. **Goods Sold** = Strictly grouped by `(productId, unit)` so unlike units never mix.
9. **Outstanding Customer Credit** = Confirmed sales up to `endDate` minus initial paid amounts and later `customerPayments` up to `endDate`.

### Canonical Backend Status Vocabularies (`src/types/index.ts`)
- UI `RecordStatus` (`Draft` | `Pending confirmation` | `Pending sync` | `Confirmed` | `Failed sync` | `Cancelled` | `Reversed`) maps 1:1 to backend snake_case `BackendRecordStatus` (`draft` | `pending_confirmation` | `pending_sync` | `confirmed` | `failed_sync` | `cancelled` | `reversed`).
- `StockConfidence`: `Verified` | `Estimated` | `Unknown`.
- Only `Verified` products below `lowStockThreshold` trigger Low Stock / Reorder notifications.

---

## 4. Role Permissions Matrix (Page 48)

| Capability / Area | Owner | Manager | Staff |
| :--- | :---: | :---: | :---: |
| Record sales, quick entry, catch-up, returns, credit repayments | Yes | Yes | Yes |
| View & log inventory, stock losses, receive deliveries, stocktakes | Yes | Yes | Yes |
| Record operating expenses & cash drawer reconciliation | Yes | Yes | Yes |
| Access AI Shelf Review, Invoice Scan & Assistant | Yes | Yes | Yes |
| Close the day (`/closeout` 10-step wizard & daily summary lock) | **Yes** | **Yes** | **No** |
| View Reports (`/reports`) & Profit/Loss figures | **Yes** | **Yes** | **No** |
| Manage Suppliers (`/suppliers`, `/suppliers/:id`) | **Yes** | **Yes** | **No** |
| View Team roster (`/team`) | **Yes** | **Yes** | **No** |
| Invite / change Team roles (`/team/invite`) | **Yes** | **No** | **No** |
| Modify Business & Calculation Settings (`/settings`) | **Yes** | **No** | **No** |

Backend Firestore/SQL authorization rules and REST endpoints MUST enforce these exact role boundaries server-side (UI route guards are not sufficient alone).

---

## 5. Offline Queue & Idempotency Contract (Page 49)

- All mutating client actions (`sales`, `unallocatedSales`, `customerPayments`, `purchases`, `expenses`, `refunds`, `stockLosses`, `stocktakes`, `supplierReturns`) attach a client-generated deterministic `idempotencyKey` and `localTimestamp`.
- When offline (`connectionStatus === 'Offline'`), records save locally with `syncState: 'Pending sync'`.
- On reconnect or manual retry, `settingsService.syncPendingTransactions()` processes pending/failed records across **all 7 collections** and checks `processedIdempotencyKeys`.
- **Backend Requirement:** Every mutating API endpoint/cloud function must store and deduplicate on `(merchantId, idempotencyKey)` within a database transaction so network retries return the previously committed document without double-adjusting stock quantities, cash totals, or ledgers.

---

## 6. AI Confirmation Boundary Contract (Page 49)

- AI modules (`interpretQuickSale`, `analyzeShelfPhoto`, `scanInvoice`, `askAssistant`) are strictly read-only proposals (`requiresConfirmation: true`).
- Shelf scans never mutate `Product.expectedQuantity`; accepted lines create a `Draft` stocktake (`Estimated` status) requiring physical/merchant confirmation.
- Invoice scans default to `Awaiting delivery` unless the merchant explicitly confirms line-by-line physical delivery (`ReceiveStockPage`).
- Quick-sale phrases with approximate words (`"around"`, `"about"`) mark lines `isEstimatedQuantity: true` and require explicit merchant review before saving.

---

## 7. Completed Frontend vs Deferred Backend Scope (Page 50)

### Completed in Frontend
- Integer Kobo calculation engine + unit tests (`src/calculations/dailyBusinessCalculator.test.ts` covering Scenarios A–E)
- Typed state store (`src/services/dataStore.ts`) & domain service interfaces (`src/services/*`)
- Full 33+ screen UI covering Sales, Catch-Up, Credit, Expenses, Suppliers, Purchases, Invoice Scan, Shelf Review, Stocktake, Reconciliation, 10-step Guided Closeout, 10 Reports + CSV + A4 Print, Notifications, Settings, and Role Guards

### Deferred to Backend Implementation Phase
- Real authentication & multi-tenant session tokens (Firebase Auth / JWT)
- Persistent server database (Firestore or PostgreSQL) & server-side enforcement of `BackendRecordStatus` + role permissions
- Server-side transactional stock & credit balance mutations with idempotency table
- Real Gemini / Vision OCR integration behind authenticated server proxy (`/api/*`) for invoice & shelf extraction and natural-language SQL/ledger assistant queries
- Real binary object storage (GCS / Firebase Storage) for invoice attachments, shelf photos, expense receipts, and stock-loss evidence photos
- Automated scheduled daily closeout reminders & email/WhatsApp team invitations

---

## 8. Unresolved Business Decisions Required Before Backend Schema Migration (Page 50)

1. **Backdated & Post-Closeout Amendments Policy:** Decide whether Manager/Owner edits to a closed `businessDate` overwrite historical snapshots with an audit trail (`amendedAfterClose: true`) or automatically generate balancing journal/reversal entries on the current open date.
2. **Default COGS Valuation Method:** Decide whether backend COGS uses Last Purchase Cost (`Product.currentCost` snapshot, as modeled currently) or Weighted Average Cost / FIFO lots per received batch.
3. **Quarantined Damaged Goods Disposal:** Define workflow & retention rules for `Product.quarantineQuantity` (supplier pickup credit vs scrap write-off) and how long inspection photos must be retained.
4. **Partial & Multi-Method Split Payments on a Single Sale:** Confirm whether POS + Cash + Transfer split payments on a single receipt require an array of payment tender lines (`tenders[]`) at checkout rather than single `paymentMethod` + `paidAmount`.
5. **Monthly Rent & Overhead Accrual Timing:** Confirm whether `monthlyRentAllocationNaira` remains an optional manual monthly expense template or should pro-rate daily in operating result estimates.
6. **Multi-Branch Stock Transfers:** Determine whether Phase 2 backend needs inter-store transfers (when `merchants[]` share products) or if each merchant store stays an isolated accounting entity.
