# Servixa — Auto Workshop Management POS

**Version 1.1.0** · Online-only workshop management: POS billing, job cards, inventory, purchasing,
returns, warranty, cash shifts, staff and reporting.

Every record is stored in **IndexedDB on this device**, but the app only operates while its server is
reachable and authorizes it (§4). There is no account to create on a server, no telemetry, and no record
leaves the machine unless you export a backup.

---

## 1. What it does

| Module | Capability |
| --- | --- |
| **Dashboard** | Today/month totals, sales line chart, service donut, monthly bars, recent jobs/invoices, audit feed, low-stock strip |
| **POS Billing** | Scan/search items, split payments (cash/card/bank/online), change, partial payment, idempotent checkout |
| **Job Cards** | Draft → awaiting approval → approved → in progress / on hold → ready → completed, mechanic assignment, conversion to invoice |
| **Invoices** | Filters, date range, payment recording, void, CSV export, A4/80 mm/58 mm print |
| **Cash Shifts** | Opening float, cash in/out, expenses, expected vs counted drawer, closing variance |
| **Customers / Vehicles** | Owners, balances, vehicle history, warranty and invoice drill-down |
| **Inventory / Parts / Services / Labor** | Stock ledger, reorder levels, adjustments with reasons, price lists |
| **Purchases / Suppliers** | Purchase orders; stock increases **only** when received; supplier balances |
| **Returns** | Line-level returns, per-line restock choice, refund by cash/card/bank/credit, balance correction |
| **Warranty** | Registration against invoice lines, claims, expiry alerts |
| **Expenses** | Categorised, dated, approve workflow, shift-linked cash expenses |
| **Mechanics & Staff** | Staff records, mechanic assignment, workload |
| **Reports / Analytics** | P&L, sales register, expense/purchase/return registers, revenue trend, payment mix, mechanic performance |
| **Users & Roles** | Five roles with granular permissions, per-role matrix editing |
| **Settings** | Business profile, documents & prefixes, appearance (logo/login art/hero), security, notifications, data management |

Keyboard: `Ctrl/Cmd+K` global search · `Ctrl/Cmd+N` new record in the current module (POS sale by default) ·
`Ctrl/Cmd+P` print · `Esc` close · `Alt+1/2/3` Dashboard / POS / Job cards.

---

## 2. Quick start

```bash
npm ci
npm run dev        # http://localhost:5173
```

First run opens the illustrated setup screen: workshop name, owner account, currency and (optionally)
branding. The owner account is always an administrator and cannot be disabled.

```bash
npm run typecheck  # tsc --noEmit
npm test           # vitest (money, sales, jobs, returns, shifts, backup, auth, online authorization)
npm run build      # type-check + production bundle
npm run preview    # serve dist/ and /api/authorize locally
```

### Windows

Requirements: Node.js 20 LTS (or 18+) from nodejs.org. No database, no Docker, nothing else.

1. Extract the ZIP anywhere writable (for example `C:\Servixa`). Avoid running it from inside the ZIP.
2. Open **Command Prompt** or **PowerShell** in that folder.
3. `npm ci` — installs the exact versions from `package-lock.json`.
4. `npm run build` then `npm run preview` — opens the production build at <http://localhost:4173>.
   For day-to-day use `npm run dev` is also fine.
5. Open the address in Chrome or Edge and complete the one-time setup. You can install it as an app
   (address-bar install icon, or Edge → Apps → Install this site as an app) so it opens in its own window.

If PowerShell blocks `npm.ps1`, run `cmd` first or use `npm.cmd ci`. Data is stored per browser profile, so
always open the app in the same browser on the same Windows user account. To move to another machine use
**Settings → Data management → Download backup** and restore it there.

### Loading demo data

Settings → **Data management** → **Load sample data** builds a fictional workshop through the real
transaction pipeline (24 POS sales across five months, six job cards, purchases, a restocked return,
warranties, expenses). It is refused as soon as a real invoice or job card exists, so sample records can
never mix with live books.

---

## 3. Data, money and numbering

- **Money is integer paisa.** Rupees are only produced for display; no floating-point currency arithmetic
  is persisted. `formatMoney(…, { decimals: false })` rounds to whole units for headline figures.
- **Sequences are independent per document type:** `INV-000001`, `JC-0001`, `PO-0001`, `RTN-0001`,
  `SH-0001`, `WR-0001`, plus customer/supplier/payment series. Invoices always start at `000001`.
- **Formulas** (also shown in-app under Reports → Definitions):
  - `gross = Σ(qty × rate − line discount)`
  - `net = gross − invoice discount`
  - `total = net + tax`
  - `net revenue = net sales − returns`
  - `COGS = parts cost sold − cost of returned parts`
  - `gross profit = net revenue − COGS`
  - `operating result = gross profit − approved expenses`
  - `expected drawer = opening + cash sales − cash refunds − cash expenses + cash in − cash out`

  Sales figures are **revenue, not profit**; profit always subtracts parts cost and is labelled as such.
- **Stock rules:** a POS sale deducts immediately; an open job card does not touch stock; invoicing a job
  deducts exactly once (guarded by `job.invoiceId`); purchases add stock only on receipt; returns restock
  only the lines you mark for restock.
- Every mutating call carries an `opId`; retries and double-clicks return the original document instead of
  creating a duplicate.

---

## 4. Online-only operation and limits

- The app works only while the server authorizes it. Each tab checks `POST /api/authorize` every 5 seconds;
  10 seconds without a fresh answer locks it, and every database read and write is refused until the server
  answers again. Pausing the deployment therefore stops all open tabs. No service worker, no offline cache.
- Design, rollout steps, costs and limits: [`docs/ONLINE-ONLY.md`](docs/ONLINE-ONLY.md).
- **No background sync.** Records stay on the device until you export a backup. Two devices do not share
  data, and clearing site data deletes the workshop unless you have an export.
- Browsers may evict IndexedDB under storage pressure; use **Settings → Data → Download backup** regularly.
- Printing uses the browser dialog — "Save as PDF" gives an archival copy. Each document declares
  its own `@page` size (A4 with 12 mm margins, 80 mm/58 mm thermal with 3/2 mm margins) and the app shell,
  sidebar and dialogs are suppressed, so only the document reaches the sheet.

---

## 5. Backups

`Settings → Data management` exports a single versioned JSON file containing business records, settings,
sequences and staff accounts **with passwords excluded**.

Restoring is validation-first: format marker, version, checksum (SHA-256), referential integrity and value
sanity are checked before anything is written. The restore itself runs in one IndexedDB transaction and
replaces the workspace atomically; it requires an administrator that exists inside the file **and a new
password** for that account, because credentials are not in the backup.

---

## 6. Security — honest scope

Accounts are local. Passwords are stored as **PBKDF2-SHA-256** hashes with a per-user random salt and
150,000 iterations, are never written to logs, and are stripped from backups and from every object that
reaches the UI. Failed sign-ins are audited, with an optional lockout.

This is **not** server-grade security. Anyone with access to the browser profile or the operating-system
account can read the database, and HTTPS cannot protect a local file store. Servixa v1.1.0 is designed for
a single workshop workstation; do not treat it as multi-tenant or tamper-proof.

---

## 7. `/api` authorizes, but stores nothing

There is **no database and no synchronization** in this release. The server only decides whether the app may
operate.

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/authorize` | `200 { authorized: true, nonce }`, never cached — see §4 |
| `GET /api/health` | `200 { ok, mode: "local-only", syncConfigured: false }` |
| `GET /api/sync` | `200 { available: false, mode: "local-only", message }` |
| `POST /api/sync` | Always `501 SYNC_NOT_AVAILABLE`, `accepted: 0` — never acknowledges data |

The endpoints exist so a browser or monitor gets an honest answer instead of a 404. They must not be wired to
a queue that pretends records were stored remotely.

**Moving data between devices is done with backups**, not sync: *Settings → Data management → Download
backup* on the source device, then *Restore* on the target. See §5.

---

## 8. Deployment (Vercel)

`vercel.json` is included: Vite framework preset, SPA rewrites that leave `/api` and `/assets` alone, immutable caching
for `/assets`, `no-store` for the page and `sw.js`, and basic security headers. A plain static host is not
enough: without `/api/authorize` the app stays locked.

```bash
npm i -g vercel
vercel            # preview
vercel --prod     # production
```

No environment variables are required. `VITE_HEARTBEAT_MS` is optional (see `.env.example`). Because data
lives in the visitor's browser, two people opening the same deployed URL see two independent workshops; that
is a property of local-only storage, not a bug.

---

## 9. Project layout

```
src/
  lib/          money, ids, db (IndexedDB), repo (CRUD/rules), transactions (sales, jobs,
                purchases, returns, shifts, expenses), analytics, queries, backup, auth, sound
  state/        AppContext — session, settings, permissions, toasts, notifications
  components/   ui kit, charts, shell, POS billing, invoice detail, item picker, print templates
  pages/        21 modules + setup, login, help, privacy
  styles/       theme, ui, layout, pages, print  (Manrope + IBM Plex Mono, Lucide icons)
api/            health.ts, sync.ts  (Edge functions; honest 501 stub), authorize.ts
public/         artwork, icons, notification chime
```

### Browser support

Chromium, Firefox and Safari (desktop) plus Chromium-based Android and iOS Safari 16+. Requires IndexedDB
and WebCrypto; private windows may block storage.

---

## 10. Licence and attribution

Bundled fonts: Manrope and IBM Plex Mono (SIL Open Font License, via `@fontsource`). Icons: Lucide (ISC).
