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
- All data lives in the single collection `appdata`. Each document is shaped `{ data: <array|object> }`:
  - One document each for `materials`, `descriptions`, `employees`, `recipes` and `workorders`, plus `ticketCounter` (`{next}`).
  - **Production entries are split into one document per calendar month:** `entries-YYYY-MM`, plus `entries-undated` for entries with a bad date. `entryDocKey(date)` gives an entry's document. `entryMonths` holds the per-month arrays, and the flat `entries` global is rebuilt from it (`rebuildEntries()`). The rest of the UI only reads `entries`.
  - Month documents are loaded with one query on the document-ID range `"entries-"` ≤ id < `"entries."`. **Don't name any other document with the `entries-` prefix**, or it will be loaded as a month.
  - The old single `appdata/entries` document is legacy. `sweepLegacyEntries()` moves anything found in it into the month documents and empties it, which also catches saves from devices still running the old page. The first sweep keeps an untouched copy in `legacyEntriesBackup`.
- The `DATASETS` table (everything except entries) maps each doc key to its in-memory global (`get`/`set`), its default `seed`, and a `render()` that redraws whatever depends on it. On unlock the app signs in anonymously, then `attachFirestoreListeners()` puts an `onSnapshot` on every key in `DATASETS`. It updates the global and `serverData[key]` (the last state the cloud confirmed), then calls `render()`. A missing doc is seeded.
- The app shell is revealed once, after **every** key in `firstLoadDone` has loaded (`checkFirstLoadComplete`, guarded by `appRevealed`). Adding a dataset means a global, a `DATASETS` entry and a `firstLoadDone` key. `datasetFor(key)` resolves both `DATASETS` keys and month keys.
- **All writes go through `commit({key: cur => newValue, ...}, successMsg)`. Never assign the globals and `.set()` a doc directly.** Several devices edit at once, so a whole-list overwrite would erase other devices' changes. `commit` applies each change function to the local copy right away, then reruns it inside a Firestore transaction on the latest cloud copy. Keys in one call save together, all or nothing. If the save fails, the local state rolls back to `serverData`.
  - For entries, key changes by month document. `addEntriesChanges(list)` builds the changes for adding entries. Editing an entry's date into a different month must remove it from the old month and add it to the new one in the same commit (see `submitEntry`).
  - Change functions may be rerun on retry. They must work only on their argument and on values captured beforehand, not on the globals. Find items by id or name, never by array position.
  - `throw new CommitAbort("message")` inside a change function cancels the save and shows the message. Use it when the target was deleted or closed on another device (see `confirmCloseWorkOrder`).
  - The success toast appears only after the cloud confirms the save. Callers still re-render right away, because the local copy is already updated.
  - Transactions need a connection: an offline save fails and is rolled back. They aren't queued.
- Ticket numbers come from their own transaction (`getNextTicketNumber()`, 6 digits with leading zeros).
- For testing without touching production, load the page in Playwright and use `page.route` to replace the Firebase CDN scripts with an in-memory fake of `firebase.auth()` / `firestore()` that supports `collection().doc().onSnapshot/set`, `collection().where(...).where(...).onSnapshot` (document-ID range), `firebase.firestore.FieldPath.documentId()` and `runTransaction`.
- Firestore security rules are not in this repo (configured in the Firebase console for project `wood-crating-tracker`); they rely on anonymous auth.

### Data model
- **entry**: `{id, date (YYYY-MM-DD), employees: [1–2 names], material, description, qty}`. IDs are `Date.now()-random`. It's stored in the month document for its `date`.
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
