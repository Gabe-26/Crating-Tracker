# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**AII Crating Production Tracker** is an internal web app for Amendola Industries' crating and skid shop. Workers log daily production: date, material and quantity. Supervisors use the dashboard, issue printable Work Order "Crating Tickets", and manage the material list. The app stopped tracking employees in December 2026 (see Data model).

## Structure and workflow

- The entire app is **one file, `index.html`**, with an inline `<style>` and an inline `<script>`. There is no build step and no package manager.
- External dependencies load from CDNs in `<head>`: Chart.js 4.4.4 and supabase-js 2.120.0. supabase-js is the UMD build: its global is `supabase`, and the app's client is `sb`.
- The backend is **Supabase** (Postgres). `supabase/schema.sql` holds the schema, row-level security, database functions and realtime publication; it was run once by hand in the Supabase SQL Editor. Any schema change must be written as SQL for the user to run there, and `schema.sql` updated to match.
- The app used Firebase/Firestore until December 2026. A one-time migration page (`migrate.html`, now deleted but still in git history) found no data to copy, so the shop started fresh in Supabase. `supabase/seed.sql` loads the starting employee and material lists (the employee list is no longer used). The old Firestore project, `wood-crating-tracker`, is no longer used, but its data was never deleted.
- To run locally, run `python3 -m http.server 8000` in the repo root and open `http://localhost:8000`. It talks to the **live production database**: anything you create there is real and visible to the shop floor.
- The lock-screen passcode is the password of a shared Supabase user, the "shop login" (`SHOP_EMAIL` in `index.html`). It is **not** in the code. To change it, the user edits that user's password in Supabase (Authentication → Users), or runs `update auth.users set encrypted_password = extensions.crypt('NEW', extensions.gen_salt('bf')) where email = '<SHOP_EMAIL>';` in the SQL Editor.

## Deployment and current state

- **Hosting:** GitHub Pages serves the `main` branch, so pushing to `main` puts changes live for the whole shop. Do the work on a branch and only push to `main` when the user says to. After a deploy, shop devices need a reload.
- **Supabase project:** `https://kouxljwnncvsmckptubt.supabase.co` (the publishable key is in `index.html`; it's meant to be public). The user runs all SQL by hand in the dashboard's SQL Editor. Cloud sessions usually can't reach Supabase or github.io, so changes are verified with the tests and a local Postgres, then confirmed by the user on the live site.
- **Shop login:** the user is `crating-shop@example.com`, auto-confirmed. It deliberately uses `example.com`, a reserved domain that never receives mail: a real address could receive "forgot password" links and give a stranger access. Don't change it to a real inbox the shop doesn't own.
- **Started fresh in December 2026:** the Firestore migration found no data, and the starting lists came from `supabase/seed.sql`. Ticket numbers started at #000001.
- **Open follow-ups** (confirm with the user before assuming they're done):
  - In Supabase, `shop-login.sql` has been run, and both "Allow anonymous sign-ins" and "Allow new users to sign up" are off.
  - Firestore rules are set to `allow write: if false;` so a stale old tab can't save there.
  - A design check flagged one low-contrast text style in the old CSS. The December 2026 redesign replaced that stylesheet; it hasn't been re-checked.
  - Saving needs a connection. Offline entries aren't queued; they show an error.
  - `supabase/material-kinds.sql` (adds `descriptions.kind`) has been run (December 2026). Every category started as cut material; the user marks the skid ones on the Manage tab.
  - `supabase/remove-employees.sql` has been run (December 2026), so entries no longer need an employee. A database rebuilt from an older `schema.sql` would need it again.

## Tests

The browser tests run the page in headless Chromium (Playwright). They use `page.route` to swap the CDN scripts for in-memory fakes, so they never touch the real databases:

```bash
node tests/app.test.js          # every save path, live updates, paging, failures (prints JSON checks; all should be true)
node tests/no-realtime.test.js  # the app still opens (after ~8s) when live updates can't connect
node tests/login.test.js        # lock screen: wrong/right passcode, staying signed in, old anonymous sessions
```

`tests/fake-supabase.js` imitates the parts of supabase-js the app uses:
- `from().select/insert/update/delete/upsert` with `eq/gte/order/range/select`
- `rpc`
- `channel().on('postgres_changes').subscribe`
- `auth.getSession/signInWithPassword/signOut/onAuthStateChange` (the shop password is `window.__shopPassword`, default `Crating2026`)

It also reproduces error codes 23505, 23503 and P0001, and sends realtime events. It replaces `window.Chart` with a stub, so the tests never draw real charts. The fake re-implements both database functions in JS, so if you change them in `schema.sql`, update the fake too.

You can check the SQL itself against a throwaway local Postgres 16 (`/usr/lib/postgresql/16/bin`). First create stand-in roles `anon` and `authenticated` and a `supabase_realtime` publication.

## Architecture

### Data layer (Supabase)
- **Tables:** `descriptions`, `materials`, `entries`, `recipe_components` and `work_orders`, one row per item. The `employees` table still exists in the database but the app no longer loads or subscribes to it. Ticket numbers come from the sequence `work_order_ticket_seq`, which is the column default of `work_orders.ticket_no`.
- **Access:** the lock screen calls `sb.auth.signInWithPassword({email: SHOP_EMAIL, password: <typed passcode>})`. The session persists in the browser, so each device enters the passcode once. If the browser is signed out, the app reloads to the lock screen. Row-level security only lets in signed-in users who aren't anonymous (`auth.jwt() ->> 'is_anonymous'`); `anon` and anonymous sign-ins see nothing. In Supabase's Authentication settings, "Allow new users to sign up" and "Allow anonymous sign-ins" are both off, so the shop login is the only way in. `supabase/shop-login.sql` is the change that switched an existing project from anonymous access to this.
- **Globals:** the rest of the UI only reads plain globals: `entries`, `materials`, `descriptions`, `recipes` and `workOrders`, in camelCase shapes (see Data model). The `TABLES` config gives each table:
  - its primary key
  - `rebuild(rows)`, which converts rows into the global
  - `render()`, which redraws whatever depends on it
- **Local copy:** `rowsByTable[table]` is a `Map(pk → row)` of the latest database rows. A load (`loadTables`, 1000 rows per request) replaces the whole map. Live updates and saves change single rows (`storeRows`, `dropRow`), then call `rebuildAndRender(table)`.
- **Live sync:** one realtime channel subscribes to `postgres_changes` on every table. Each time the channel reaches `SUBSCRIBED` (first connect and every reconnect), the app reloads all tables, so changes made while disconnected aren't missed. Events that arrive during a load are held in `heldEvents` and replayed afterward. If realtime never connects, the app still loads after 8 seconds and tells the user live updates are off.
- **Saving:** write with `sb` directly, wrapped in `run(request, {duplicate, failed})`. On error, `run` shows a toast and returns `null`:
  - 23505 shows the duplicate message
  - 23503 shows "removed on another device"
  - P0001 shows the database function's own message

  On success, put the returned rows into the local copy so the screen updates without waiting for the realtime echo: use `.select()` on inserts and updates and pass the rows to `storeRows(table, data)`, or call `dropRow` after a delete. Update and delete by primary key. An update that returns 0 rows means another device deleted the row.
- **All-or-nothing operations** live in the database as functions called with `sb.rpc`. `close_work_order` closes an open ticket and inserts its production entry, and refuses if the ticket is already closed. `merge_employee` (no longer called by the app) moves all of one employee's entries to another name. Add new all-or-nothing operations the same way rather than chaining several client requests.
- **Batches:** all rows sent in one insert or upsert must have the same keys. supabase-js fills missing keys with null instead of the column default.

### Data model (shapes in the app)
- **entry:** `{id, date (YYYY-MM-DD, or "" if unknown), material, description, qty, createdAt}`. Recent Entries sorts by date, then `createdAt`.
- **material:** `{name, description, requiresWorkOrder}`. A material's `description` is a category from `descriptions`. The Entry form groups materials by it (optgroups) and fills in the description automatically. `MISC` is a special material that allows a free-text description.
- **Cut material vs skids:** each description has a `kind`, `"cut"` or `"skid"` (global `descriptionKinds`, set on the Manage tab's "Cut material or skids" card). An entry takes the kind of its material's current description, or of its own stored description if the material is gone, and MISC entries follow the MISC description (`entryKindGetter()`). The two are never added together: the Entry page (hero, week strip, Recent Entries; state `entryKind`) and the Dashboard (`getFilteredEntries`, filter options, tiles; state `dashboardKind`) each show one kind, picked with a switch (`kindSwitch()`). The unit word follows the kind ("pieces" / "skids").
- Materials flagged `requiresWorkOrder` are **hidden from the Entry form**. They can only be logged by closing out a Work Order.
- **recipes:** `{ [materialName]: [{id, itemCode, itemDescription, uom, qtyPerUnit}] }`, built from `recipe_components` rows. It's the list of components used to prefill a work order. Deleting a material also deletes its components.
- **workOrder:** `{id, ticketNo, itemCode, description, qty, workTicketDate, startDate, dueDate, components:[{itemCode,itemDescription,uom,qtyActual}], status: "open"|"closed", createdAt, closeDate, closedEntryId}`. The produced quantity and due date are collected at **close-out** (in the modal), not at creation.
- Entries store material names as plain text, not foreign keys, so history survives deleting a material.
- **No employees:** the database columns `entries.employees` and `work_orders.employees` remain (older rows keep the names they were logged with), but the app neither reads nor shows them. New entries are inserted with `employees: []`, `close_work_order` gets `p_employees: []`, and editing an entry leaves its stored names alone. CSV import ignores an `EMPLOYEES` column and CSV export has none.

### UI
- There are four tab panels (`panel-entry`, `panel-dashboard`, `panel-workorders`, `panel-manage`). `switchTab(name)` toggles them and triggers that tab's render. Rendering is imperative: functions build HTML strings and assign `innerHTML`, and buttons use inline `onclick="fn('...')"`.
- **Layout:** a green "frosted glass" look: a fixed `.backdrop` (CSS gradients, no images) behind frosted panels (`backdrop-filter`). The four tab buttons sit in a left `.sidebar` (a top bar under 900px), and `renderPageHead()` fills the title, subtitle and buttons above the active tab.
- **Entry hero:** `renderHero()` draws the top row of the Entry tab: today's count against the average of the last 30 production days (the ring), the material made most today, this week, and the oldest open work orders. It shows one kind (cut material or skids) at a time and runs whenever entries, work orders or descriptions change.
- Always pass user-supplied strings through `escapeHtml()` for HTML, and through `attrSafe()` (which URI-encodes) for values put into inline `onclick` handlers or ids. The handler then decodes them with `decodeURIComponent`.
- **Entry form** lives in a pop-up (`#entry-modal`), opened by `openEntryModal()` from the "+ Log production" header button, the hero button and each entry's Edit. A successful save closes it. A failed save leaves it open with the input kept. `closeEntryModal()` (Cancel, ×, Escape, clicking outside) also clears the form. The submit button is `#entry-submit-btn` and reads "Save changes" while editing.
- `refreshFormOptions()` keeps the Entry form's current selections when the lists change on another device. Keep that behavior if you change it.
- **Dashboard:** filters feed `getFilteredEntries()`, which feeds the summary cards, aggregate tables and two Chart.js charts (by material, daily). The charts have switchable chart types and open a detail modal when clicked. Call `destroyChart` on a chart before re-creating it.
- **Theming** uses CSS custom properties on `:root` and `:root[data-theme="dark"]` (`--glass*`, `--coral*`, `--ink*`; despite the name, `--coral`/`--coral-deep` now hold the green accent, and the old `--amber`/`--steel` names are kept as aliases). The theme is saved in localStorage (`aii_crating_theme`). Prefer the variables over hard-coded colors. Chart colors come from `getChartPalette()` and `CHART_SWATCH`.
- **Printing:** `printWorkOrder()` fills `#ticket-print-area` and adds the `body.printing-ticket` class; `@media print` rules hide everything else. Elements with the `no-print` class are hidden when printing.

### Manage tab utilities
- Add and delete materials, toggle the "Work Order?" flag, and edit recipes.
- **Cut material or skids** card: sets each description's `kind` (`setDescriptionKind`).
- **CSV import** (the last card on the Manage tab) loads legacy Notion exports. It needs `Date` and `QTY` columns; `MATERIAL*` and `DESCRIPTION` are optional, and `EMPLOYEES` is ignored. It normalizes descriptions with `DESCRIPTION_ALIASES` and dates with `parseLegacyDate`, and saves with `insertInChunks`.
- **CSV export** downloads the filtered dashboard data (`exportFilteredCsv`).
