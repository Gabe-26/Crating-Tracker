# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**AII Crating Production Tracker** — an internal web app for Amendola Industries' crating/skid shop. Workers log daily production (date, employee(s), material, quantity); supervisors view a dashboard, issue printable Work Order "Crating Tickets", and manage the material/employee catalogs.

## Structure and workflow

- The entire app is **one file: `index.html`** (inline `<style>` + inline `<script>`, ~2200 lines). There is no build step, no package manager, no tests, no linter.
- External deps load from CDNs in `<head>`: Chart.js 4.4.4 and the Firebase 10.12.2 **compat** SDKs (app, auth, firestore) — use the `firebase.*` namespaced API, not modular imports.
- To run locally: `python3 -m http.server 8000` in the repo root and open `http://localhost:8000`. It talks to the **live production Firestore** — any data you create while testing is real and visible to the shop floor. Don't write test data without cleaning it up, and never trigger default-seeding or bulk imports against prod casually.
- Passcode for the lock screen is the `APP_PASSCODE` constant. The unlock flag is stored in localStorage (`aii_crating_unlocked`).
- History so far is mostly "Update index.html" commits made via the GitHub web UI; the file was originally uploaded as `crating_production_tracker (7).html`.

## Architecture

### Data layer (Firestore)
- All data lives in the single collection `appdata`, **one document per dataset**, each shaped `{ data: <array|object> }`:
  `entries`, `materials`, `descriptions`, `employees`, `recipes`, `workorders`, plus `ticketCounter` (`{next}`).
- On unlock, the app signs in anonymously (`auth.signInAnonymously()`), then `attachFirestoreListeners()` sets up `onSnapshot` on each doc. Each listener replaces the in-memory global (`entries`, `materials`, …) and re-renders whichever panel is active. If a doc is missing it is seeded from `DEFAULT_*` constants.
- The app shell is only revealed once **every** key in `firstLoadDone` has loaded (`checkFirstLoadComplete`). Adding a new dataset means: a global, a listener, a `firstLoadDone` key, and a `saveX()` function.
- Writes are whole-document overwrites: mutate the global array, then call `saveX()` (e.g. `saveEntries()`). This is last-write-wins across devices — concurrent edits to the same dataset can clobber each other. Only ticket numbers are transactional (`getNextTicketNumber()`, zero-padded 6 digits).
- Firestore security rules are not in this repo (configured in the Firebase console for project `wood-crating-tracker`); they rely on anonymous auth.

### Data model
- **entry**: `{id, date (YYYY-MM-DD), employees: [1–2 names], material, description, qty}`. IDs are `Date.now()-random`.
- **material**: `{name, description, requiresWorkOrder}`. A material's `description` is a category from `descriptions`; the Entry form groups materials by it (optgroups) and auto-fills the description. `MISC` is a special material allowing free-text description.
- Materials flagged `requiresWorkOrder` are **hidden from the Entry form** — they can only be logged by closing out a Work Order.
- **recipes**: `{ [materialName]: [{itemCode, itemDescription, uom, qtyPerUnit}] }` — bill of components used to prefill a work order.
- **workOrder**: `{id, ticketNo, itemCode, description, qty, workTicketDate, startDate, dueDate, employees, components:[{itemCode,itemDescription,uom,qtyActual}], status: "open"|"closed", createdAt, closeDate, closedEntryId}`. Employees and due date are collected at **close-out** (modal), not creation. Closing out creates a production `entry` and links it via `closedEntryId`.

### UI
- Four tab panels (`panel-entry`, `panel-dashboard`, `panel-workorders`, `panel-manage`) toggled by `switchTab(name)`, which also triggers that tab's render. Rendering is imperative: functions build HTML strings and assign `innerHTML`; buttons use inline `onclick="fn('...')"`.
- Always pass user-supplied strings through `escapeHtml()` for HTML and `attrSafe()` (URI-encodes) for values interpolated into inline `onclick`/ids; the handler then `decodeURIComponent`s them.
- Dashboard: filters → `getFilteredEntries()` → summary cards, aggregate tables, and three Chart.js charts (by employee, material, daily) with switchable chart types and click-to-drilldown modals. Charts must be `destroyChart`'d before re-creating.
- Theming via CSS custom properties on `:root` / `:root[data-theme="dark"]`; theme saved in localStorage (`aii_crating_theme`). Prefer variables over hard-coded colors.
- Printing: `printWorkOrder()` fills `#ticket-print-area` and adds `body.printing-ticket`; `@media print` rules hide everything else. Elements with class `no-print` are hidden in print.

### Manage tab utilities
- Add/delete materials and employees, toggle "Work Order?" flag, edit recipes.
- **Merge employee** rewrites all entries from one name to another (used to fix typos).
- **CSV import** for legacy Notion exports (needs `EMPLOYEES`, `Date`, `QTY` columns; `MATERIAL*`/`DESCRIPTION` optional). Uses `EMPLOYEE_ALIASES` / `DESCRIPTION_ALIASES` and `parseLegacyDate` to normalize.
- **Legacy local import** migrates pre-Firestore localStorage data (`LEGACY_*_KEY`) to the cloud; it replaces cloud catalog lists.
- CSV export of the filtered dashboard data (`exportFilteredCsv`).
