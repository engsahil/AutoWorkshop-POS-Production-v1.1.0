# Online-only operation

The app operates only while its server is reachable and authorizes it. Pausing the Vercel project locks every
open tab within 10 seconds.

## How it works

| Part | Role |
| --- | --- |
| `api/authorize.ts` | Answers `POST { nonce }` with `{ authorized, nonce }`, `no-store`. Runs on the deployment, so it stops when the deployment is paused. |
| `src/lib/online.ts` | Holds a 10-second lease in memory, renewed every 5 seconds. Never stored; each tab earns its own. |
| `openDB()` in `src/lib/db.ts` | The only way into the database. Refuses every read and write without a valid lease. |
| `src/components/OnlineGate.tsx` | Mounts the app after the first authorization and covers it with the lock screen when the lease lapses. |
| `public/sw.js` | Replaces and removes the offline service worker installed by earlier builds. **Never delete it.** |

- The lease is measured from when the request was *sent*, and the answer must echo that request's nonce, so slow,
  cached or replayed answers do not extend it.
- Enforcement compares clocks at the moment of each operation. Timers only renew the lease and drive the screen.
- A refused operation fails; it is never queued or replayed. Work in progress stays on screen underneath the lock
  and is usable again after recovery. No stored record is changed.
- Hidden tabs send nothing. Their lease lapses, and they validate again when shown.

## Does the check need separate infrastructure?

No. The app fails closed: it needs a positive answer, so a paused deployment (Vercel returns
`503 DEPLOYMENT_PAUSED` for everything, functions included) is itself the lock signal. An *independent* endpoint
used alone would be worse, because it would keep answering "yes" while the deployment is paused.

There is one gap, and it is handled: Vercel keeps serving **existing preview deployments** while a project is
paused. On any host other than `VERCEL_PROJECT_PRODUCTION_URL`, `/api/authorize` therefore first asks production's
`/api/health` and refuses if production is not serving. This needs Vercel's "system environment variables" setting
to stay enabled.

A separate control plane is only worth adding to revoke access *without* pausing, or per customer. It would be a
second service to host and must be required in addition to `/api/authorize`, not instead of it.

## Rollout — order matters

Browsers that visited an earlier build hold a complete offline copy. They only drop it when they next reach a
**live** deployment that serves the new `sw.js`.

1. Resume the project if it is paused (Vercel blocks new deployments while paused), then deploy.
2. Leave it running long enough for existing users to open the app once. The old copy removes itself and the tab
   reloads into the new build; records and sign-in are kept.
3. Delete, or protect with Vercel Authentication, **older deployments**. Their own URLs still serve the old
   offline build, with no online check.
4. Pause whenever you like.

Offline copies are kept per web address. This repository has been deployed to more than one Vercel project
(`autoworkshop-demo` and `auto-workshop-pos-production-v1-1-0`); steps 1-3 apply to **every** address people have
used. Updating one does nothing for copies installed from another.

In rare automated runs (2 observed) an open tab stayed on the old version while its worker was being replaced, and
reloading it hung; the cause was not found. If a device shows this, close all of the app's tabs and reopen it.

A device that never reconnects after step 1 keeps its old offline copy. No server-side change can reach it.

## Cost

One small function call every 5 seconds per *visible* tab: 720 per hour. Vercel Hobby includes 1,000,000 function
invocations and 1,000,000 CDN requests per month, which is about 1,390 visible-tab hours, or roughly six people at
8 hours a day. **Exceeding a Hobby limit can pause the whole team.** On Pro, extra invocations are $0.60 per
million (plus small CPU, memory and request charges). `VITE_HEARTBEAT_MS=8000` cuts usage by about 40%. Preview
hosts use one additional call per check. Prices as documented by Vercel in December 2026.

## Limits

- **Records and business rules run in the browser.** There is no server database, so the server authorizes *use of
  the app*, not each invoice, and it cannot verify the local user account. Someone who edits the JavaScript with
  developer tools, or reads IndexedDB directly, can get around any check made in the browser. Closing that requires
  moving data and transactions to a server, which is a different architecture.
- Up to 10 seconds of use remain after the deployment stops.
- Local records cannot be exported while the app is locked. Take backups before a long pause.
- If a user refreshes while the deployment is paused they see Vercel's own 503 page, or the browser's offline page,
  and must refresh again after it is restored. Tabs left open recover by themselves.
- `npm run dev` and `npm run preview` serve `/api/authorize` themselves, so anyone running the source locally is
  their own server.

## Verification

Run on 23 December 2026 in Chromium 158 against a local server that applies this repository's `vercel.json`, runs
the real function, and can be switched to live, paused (503), stopped, hanging or failing. **The branch builds on
Vercel, but its behaviour was not tested there, nor in Firefox or Safari.** Unit tests: `src/lib/__tests__/online.test.ts`.

| # | Test | Result |
| --- | --- | --- |
| – | Previous build, paused, full reload | Still completed a sale (problem reproduced) |
| 1 | Normal use | All 21 modules open, sale completes, checks every 5.0 s |
| 2 | Disconnected | Locked; sale refused even when its handler was called directly |
| 3 | Server stopped / hanging / returning 500 | Locked in each case, 10,001 ms after the last good request for hanging and 500 |
| 4 | Paused (simulated) | Open tabs locked, sale refused |
| 5 | Refresh, deep link and Back while paused | 503 page; app did not load |
| 6 | App code available but no authorization; replayed old answer | Nothing mounted; stayed locked |
| 7 | Upgrade from the previous build | Worker and caches gone, tab moved to the new build, records and session kept |
| 8 | Forged session in localStorage / sessionStorage | Stayed locked |
| – | Open dialog and printing while locked | Dialog hidden and restored afterwards; printed page contains no app content |
| 9 | Three tabs | Each locked by itself |
| 10 | Restored | Unlocked by itself with the open bill intact; refused sale not replayed |
| 11 | Performance | First screen 187 ms vs 205 ms before on localhost; one server round trip is added to startup (268 ms with 80 ms latency). JavaScript 681 KB vs 683 KB. Lease check about 0.2 µs per database call |
| – | Appearance | Same layout as the previous build on all 21 modules, apart from random sample-data IDs |
