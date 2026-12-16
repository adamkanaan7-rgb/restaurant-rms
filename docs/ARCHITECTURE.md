# Restaurant Management System: Architecture

Plain-language overview of how the system is built and why. Updated as each phase lands.

## 1. The three pieces and how they talk

```
 Tablet / PC / phone / kitchen screen  (browser)
        │  HTTPS
        ▼
 Next.js app  (hosted on Vercel)          ← screens + server actions
        │  Supabase client, acting AS the signed-in employee
        ▼
 Supabase  (hosted PostgreSQL + Auth + Realtime, EU region)
   • Auth: logins and sessions
   • PostgreSQL: all data, plus the rules (RLS) on who may read/change what
   • Realtime: pushes new orders to the kitchen screen instantly (phase 3)
```

- **Frontend (what staff see)**: React pages rendered by Next.js. Buttons submit to *server actions*, small functions that run on the server, never in the browser.
- **Backend**: those server actions plus the database itself. Business rules that protect money and stock (totals, payments, stock deductions) live **inside the database** as SQL functions that run in a single transaction. That way two tablets pressing "pay" at the same moment cannot both succeed, and no screen can skip a rule.
- **Database security (RLS)**: every table has row-level security. Each query runs as the logged-in employee, and PostgreSQL itself refuses anything their role doesn't allow. Hiding a button in the UI is convenience; the database is the real lock.
- **Secret key**: the Supabase *secret* key (full access) is used only on the server, only to create logins. A `server-only` import makes the build fail if it ever ends up in browser code. It lives in `.env.local` / Vercel settings, never in Git.

## 2. Folder structure

```
restaurant-rms/
├─ src/
│  ├─ app/                    screens (one folder per URL)
│  │  ├─ login/               sign-in page
│  │  ├─ (app)/               everything behind login, with the sidebar layout
│  │  │  ├─ page.tsx          home / dashboard
│  │  │  ├─ employees/        employee management
│  │  │  └─ pos/ menu/ kitchen/ inventory/ expenses/ reports/   (added phase by phase)
│  │  └─ actions.ts           sign in/out, language switch
│  ├─ lib/
│  │  ├─ supabase/            database clients (server.ts = as employee, admin.ts = secret key)
│  │  ├─ auth.ts              current employee + permission checks
│  │  ├─ i18n.ts              Georgian / English texts
│  │  └─ nav.ts               sidebar menu
│  └─ proxy.ts                runs before each page: refresh session, redirect to login
├─ supabase/
│  ├─ migrations/             database changes, numbered, applied in order (never edited after release)
│  └─ tests/                  database security tests
├─ scripts/                   one-off tools (create first owner, run DB tests)
├─ integrations/fiscal/       (later) adapter to a certified Georgian fiscal provider
└─ docs/                      this file and other notes
```

A new module = a new folder under `src/app/(app)/` + a new migration + its tests. Nothing else has to move.

## 3. Database design

Rules applied to every table:

| Rule | How |
|---|---|
| Money is exact | `numeric(12,2)` in GEL, never floating point |
| Time zone | stored as `timestamptz` (UTC); displayed and grouped by `restaurant_settings.timezone` (Asia/Tbilisi). A "business day" is computed in that zone |
| Nothing financial disappears | no DELETE on orders, payments, stock movements, expenses; they get `status = void/cancelled` with reason, who and when |
| Audit trail | a trigger writes every insert/update/delete on sensitive tables to `audit_logs` (who, when, before, after). The audit log itself cannot be edited or deleted, even by the database owner |
| No overwrites between devices | money/stock changes run as single database functions with row locks; editable records carry a `version` number so a stale tablet's save is rejected instead of silently overwriting |
| No double stock deduction | stock is deducted by one function per paid order, guarded by a unique constraint on (order, movement type): a second attempt is refused by the database |
| Prices frozen at sale | `order_items` copies name, unit price and tax at the moment of ordering |

### Phase 1 tables (built and tested)

| Table | Purpose |
|---|---|
| `restaurant_settings` | name, timezone, currency (GEL), default language. One row |
| `roles` | owner, admin, manager, cashier, waiter, kitchen, each with a rank |
| `permissions` | fine-grained rights, e.g. `orders.discount`, `payments.refund` |
| `role_permissions` | which rights each role has by default |
| `employees` | one per login: name, role, phone, language, active. Linked to Supabase `auth.users`. Deactivated, never deleted |
| `employee_permission_overrides` | individual rights added/removed for one person |
| `audit_logs` | append-only history |

Security rules enforced by the database (see `supabase/tests/foundation.test.sql`):
nobody changes their own role, status or permissions; you manage only people ranked below you (owners manage anyone);
you cannot grant a right you don't have; deactivated staff lose all rights instantly; visitors who aren't signed in see nothing.

Supabase `auth.users` keeps email and password hash; we store no other personal data than name and an optional phone.

### Phase 2a menu tables (built and tested)

| Table | Purpose |
|---|---|
| `menu_categories` | name, sort order, active |
| `products` | category, name, price (GEL, VAT included), active. Never deleted: deactivate |

Every active employee reads the menu; only `menu.manage` changes it; price changes are audited (`supabase/tests/menu.test.sql`, browser test `scripts/e2e-menu.mjs`).
Not built yet: portion sizes (`product_variants`). For now a size is its own product (e.g. "Adjaruli large"). Extras: see Phase 2c.

### Phase 2b table tables (built and tested)

| Table | Purpose |
|---|---|
| `dining_areas` | hall, terrace...: name, sort order, active |
| `restaurant_tables` | area, name/number, seats, shape (square/round), `pos_x`/`pos_y` (% of the floor box), active. Never deleted: deactivate. Busy/free comes from open orders |

Every active employee reads them; only `tables.manage` changes them (`supabase/tests/tables.test.sql`, `scripts/e2e-tables.mjs`). Floor plan: on the Tables page a manager drags each table to its place (or arrow keys); the POS shows the same plan per area, colored free / mine (with total) / busy. Tables without a spot get an automatic grid spot (`src/lib/floor.ts`).

Simple waiter mode: staff without the dashboard land straight on the POS (or the kitchen screen); the order page has category tabs and big product buttons.

### Phase 2c POS tables (built and tested)

| Table | Purpose |
|---|---|
| `orders` | number, table (none = takeaway), status open → closed / void, who opened, void reason. One open order per table |
| `order_items` | product, **name and price copied at sale**, quantity, status active / void with reason |
| `payments` | cash or card, amount, status completed / void with reason |
| `order_totals` (view) | total and paid, computed from items and payments |

Staff never write these tables directly. Each step is one database function that checks the right, locks the order row and computes the total:
`open_order`, `add_order_item`, `void_order_item` (orders.void), `pay_order` (payments.take; closes the order when fully paid, refuses overpay), `void_order` (orders.void, or anyone for an empty order), `void_payment` (payments.refund; reopens a closed order), `busy_tables`.
Waiters see only their own orders; `orders.view_all` (cashier, manager, admin, owner) sees all. Split bill = several payments (e.g. part cash, part card).
Tests: `supabase/tests/pos.test.sql`, browser `scripts/e2e-pos.mjs`.
Discounts (`order_discounts`): one active per order, percent or fixed ₾, with reason, needs `orders.discount` (manager+). Total = items − discount; a fixed discount never exceeds the items; a discount can't push the total below what is already paid. Replace/remove = old row voided. Tests: `supabase/tests/pos_discounts.test.sql`.
Move order (`move_order`, needs `orders.transfer`: waiter and up): open order to a free active table; the audit log keeps the old table. Tests: `supabase/tests/pos_move.test.sql`.
Extras (`modifiers`, `order_item_modifiers`): an extra (e.g. "Extra cheese" +2 ₾) belongs to a menu category and can be added to any item of that category; name and price frozen on the order; line = (item + extras) × quantity; a line with extras doesn't stack with plain taps. Removing an extra needs `orders.void` + reason. Tests: `supabase/tests/pos_extras.test.sql`.
Separate bills: `split_item` moves one portion to a separate bill (`orders.split_from`, no table), paid and printed on its own; refused if the main bill would be left with less than already paid. Join tables: `merge_orders` moves all items of one unpaid, undiscounted bill onto another table's bill and voids the empty one ("Merged into #N"). Sizes are entered as extras (e.g. "Large +2.00"). Not built: required choices (e.g. "pick 1 sauce"), cash change calculator. Tests: `pos_split.test.sql`, `scripts/e2e-split.mjs`.

### Phase 3 kitchen (built and tested)

| Table / column | Purpose |
|---|---|
| `kitchen_stations` | Kitchen, Grill, Bar...: name, active. Managed on the Menu page (`menu.manage`) |
| `products.station_id` | where the product is cooked; empty = not cooked (e.g. bottled drinks), never sent |
| `order_items.kitchen_status` | null = not sent, then new → preparing → ready → served, with `sent_at`, `ready_at`, `served_at` |

Simpler than the planned separate ticket tables: a "ticket" is the sent items of one order. Functions: `send_to_kitchen` (waiter), `set_kitchen_status` (forward only, one step; kitchen does preparing/ready, waiter or kitchen does served; two screens can't do the same step twice), `kitchen_queue` (what the screen shows; kitchen staff can't read orders, prices or payments). Sent lines never change: new taps make a new line, extras can't be added after sending. Cancelled sent items show as CANCELLED for 30 minutes.
The kitchen screen (`/kitchen`, station filter) refreshes every 5 seconds (shortcut instead of Realtime). Tests: `supabase/tests/pos_kitchen.test.sql`, `scripts/e2e-kitchen.mjs`.

### Phase 4 stock (built and tested)

| Table | Purpose |
|---|---|
| `ingredients` | name, unit (kg/g/l/ml/pcs), warn level, active. Never deleted: deactivate |
| `recipe_items` | how much of each ingredient one portion of a product uses |
| `stock_movements` | purchase (+, with price per unit), waste (-), count (the difference to what was counted), sale (-). Never changed or deleted; only written by functions |
| `stock_levels` (view) | current stock = sum of movements |

`move_stock` records buy/waste/count (inventory.manage). Sales: a trigger on `orders.status` makes an order's sale movements match its active items x recipe when closed, and zero when reopened or void. It writes only the difference, so stock is never deducted twice, and a refund + change + re-pay ends right. Not built: suppliers, stock used by extras, cost reports (phase 5). Tests: `supabase/tests/pos_stock.test.sql`, `scripts/e2e-inventory.mjs`.

### Phase 5 money and people (built and tested)

| Table | Purpose |
|---|---|
| `expense_categories` | rent, salaries, utilities... (expenses.manage) |
| `expenses` | category, date (not in the future), amount, cash/card/bank, note. Insert only as yourself; never edited or deleted, `void_expense` cancels with reason |
| `employee_shifts` | clock in/out. One open shift per person. Everyone uses the Start/End shift button in the header; a manager (shifts.manage) can end someone's shift on Reports |

`money_report(from, to)` (reports.view) returns revenue (completed payments, cash/card), paid orders, expenses by category, goods cost (stock sold x average purchase price, an estimate), top items, hours worked. Days are Tbilisi days. The page shows gross profit = revenue - goods cost and net = gross - expenses. The home page shows today's numbers. Tests: `supabase/tests/pos_money.test.sql`, `scripts/e2e-money.mjs`.

### Planned tables (added in their phase)

| Phase | Tables | Key points |
|---|---|---|
| 2 Menu, tables, POS | `menu_categories`, `products`, `product_variants` (portion sizes), `modifier_groups`, `modifiers` (extras), `product_modifier_groups`, `dining_areas`, `restaurant_tables`, `orders`, `order_items`, `order_item_modifiers`, `order_discounts`, `payments` | `orders.status`: open → closed / void. `payments.status`: completed / void, method cash/card. A bill split = several payments or child orders linked by `split_from_order_id`. Transfers/merges are logged order events. Totals are computed by a DB function, never trusted from the browser |
| 3 Kitchen | `kitchen_stations`, `products.station_id`, `kitchen_tickets`, `kitchen_ticket_items` (status: new → preparing → ready → served, with timestamps) | Each item routes to its product's station; stations see only their own tickets. Realtime subscription per station |
| 4 Inventory | `units`, `ingredients`, `suppliers`, `purchases`, `purchase_items`, `recipes`, `recipe_ingredients`, `inventory_movements` (type: purchase, sale, waste, transfer, count_adjustment), `stock_counts`, `stock_count_items` | Current stock = sum of movements (one source of truth). Sale deductions created once per paid order, unique-protected. Theoretical vs counted stock report |
| 5 Money and people | `expense_categories`, `expenses`, `employee_shifts` (clock in/out) | Reports read only recorded payments/expenses. Revenue, expenses, gross and net profit shown separately |
| 6 Hardware, fiscal | `fiscal_documents` (link order → fiscal receipt id/status from provider) | See section 5 |

## 4. Phase 1 milestone: "A working, secure shell"

Done when:
1. Staff can sign in and out (email + password) in Georgian or English. ✔ built
2. Each role sees only its own menu items, and the database refuses anything outside the role. ✔ built, database tested
3. Owner/admin can add employees, change roles, deactivate them. ✔ built
4. Every change to staff and rights is in the audit log. ✔ built, tested
5. Home dashboard shows date in restaurant time, the employee's role and available modules. ✔ built
6. Running against a real Supabase project, tested end to end in a browser. ⏳ waiting on Supabase
7. Deployed to Vercel for testing on a tablet. ⏳ after 6

Known simplifications to revisit:
- Login is email + password. Waiters on a shared tablet may prefer a quick PIN; proposed for phase 2 once the POS flow is clear.
- Individual permission overrides exist in the database but have no screen yet.
- Offline mode is **not** implemented. If the internet drops, the app shows an error and nothing half-saved is kept; work resumes when the connection returns.

## 5. Georgian fiscal receipts

An ordinary printed receipt from this software is **not** a fiscal receipt. In Georgia, sales must be registered through a certified cash register / fiscal device or an approved online provider connected to the Revenue Service (rs.ge). Requirements and approved providers will be researched and confirmed before phase 6; the POS will call a separate `integrations/fiscal` adapter so any approved provider can be plugged in without changing the POS. No tax or legal compliance is claimed until verified. Research so far and next steps: `docs/fiscal-georgia.md`. Phase 6 built a printable 80 mm receipt (shown after full payment, also from the order page) marked "Not a fiscal receipt".

## 6. Backups

Supabase includes daily backups on paid plans, not on the free plan (check supabase.com/pricing for current terms). Before real use, upgrade to Pro or set up a scheduled `pg_dump` to storage we control.
