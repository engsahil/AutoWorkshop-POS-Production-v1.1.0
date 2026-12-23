/**
 * Online authorization lease.
 *
 * The app may only operate while the server has recently said so. A successful
 * POST /api/authorize grants this tab a lease of LEASE_MS, measured from the
 * moment the request was SENT, so a slow or suspended response can never extend
 * it. The lease lives in memory only: nothing is read from or written to
 * browser storage, and each tab has to earn its own.
 *
 * Enforcement does not depend on the timers below. `requireOnline()` compares
 * clocks on every database access (see openDB in db.ts); the timers only keep
 * the lease fresh and drive the lock screen.
 */
export const LEASE_MS = 10_000;
const REQUEST_TIMEOUT_MS = 4_000;
const RETRY_MS = 1_000;

/** Must stay well inside the lease, or a healthy tab would lock between beats. */
export const HEARTBEAT_MS = Math.min(8_000, Math.max(2_000, Number(import.meta.env.VITE_HEARTBEAT_MS) || 5_000));

/**
 * checking   — no valid lease, validation under way (boot, or returning to a tab)
 * authorized — valid lease
 * locked     — the lease expired or the server refused
 */
export type OnlinePhase = 'checking' | 'authorized' | 'locked';

export class OnlineRequiredError extends Error {
  constructor() {
    super('An active online connection and server authorization are required. This action was not completed.');
    this.name = 'OnlineRequiredError';
  }
}

let phase: OnlinePhase = 'checking';
let lease: { wall: number; mono: number } | null = null;
let inflight: Promise<boolean> | null = null;
let beatTimer: ReturnType<typeof setTimeout> | undefined;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let monitoring = false;
const listeners = new Set<() => void>();

export const getPhase = (): OnlinePhase => phase;

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function setPhase(next: OnlinePhase): void {
  if (next === phase) return;
  phase = next;
  for (const l of [...listeners]) l();
}

/**
 * Two clocks: the monotonic one ignores changes to the system time, but on some
 * platforms it stops while the machine sleeps; the wall clock covers that.
 */
function leaseAge(): number {
  if (!lease) return Infinity;
  return Math.max(performance.now() - lease.mono, Date.now() - lease.wall);
}

const leaseValid = (): boolean => leaseAge() < LEASE_MS;
const isHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

async function requestLease(): Promise<void> {
  const sent = { wall: Date.now(), mono: performance.now() };
  const nonce = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16)).join('');
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch('/api/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nonce }),
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'error',
      signal: abort.signal
    });
    const data = (await res.json()) as { authorized?: unknown; nonce?: unknown };
    // Anything that does not echo this request's nonce is stale, cached or from
    // something that is not our server.
    if (data?.nonce !== nonce) return;
    if (res.ok && data.authorized === true) lease = sent;
    else if (res.status === 403) lease = null; // explicit refusal: no grace period
  } catch {
    /* unreachable: the current lease simply runs out */
  } finally {
    clearTimeout(timeout);
  }
}

function onLeaseTimer(): void {
  if (leaseValid()) return armExpiry();
  // A timer that fires late means the page was suspended (sleep, print dialog),
  // not that the server is gone. Ask before showing the lock screen.
  const suspended = leaseAge() > LEASE_MS + 1_000;
  if (isHidden() || suspended) {
    setPhase('checking');
    if (!isHidden()) void validate();
  } else {
    setPhase('locked');
  }
}

function armExpiry(): void {
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(onLeaseTimer, Math.max(0, LEASE_MS - leaseAge()));
}

function scheduleBeat(startedAt: number, ok: boolean): void {
  clearTimeout(beatTimer);
  // Hidden tabs send nothing; becoming visible validates immediately.
  if (!monitoring || isHidden()) return;
  const wait = !ok && leaseValid() ? RETRY_MS : HEARTBEAT_MS - (performance.now() - startedAt);
  beatTimer = setTimeout(() => void validate(), Math.max(250, wait));
}

/** One request at a time; concurrent callers share the same answer. */
export function validate(): Promise<boolean> {
  if (inflight) return inflight;
  if (!leaseValid() && phase === 'authorized') setPhase('checking');
  const startedAt = performance.now();
  const before = lease;
  inflight = requestLease().then(() => {
    inflight = null;
    const valid = leaseValid();
    if (valid) armExpiry();
    setPhase(valid ? 'authorized' : 'locked');
    scheduleBeat(startedAt, lease !== null && lease !== before);
    return valid;
  });
  return inflight;
}

/**
 * Gate for every protected operation. Costs a clock comparison while the lease
 * is valid; otherwise the caller waits for a fresh answer, and fails if it is
 * not a yes. Refused operations are never queued or replayed.
 */
export async function requireOnline(): Promise<void> {
  if (leaseValid() || (await validate())) return;
  throw new OnlineRequiredError();
}

/** Resolves once this tab is authorized (again). Used to resume loading, never to replay a write. */
export function whenOnline(): Promise<void> {
  if (phase === 'authorized' && leaseValid()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = subscribe(() => {
      if (phase !== 'authorized') return;
      stop();
      resolve();
    });
  });
}

/** Swallow input aimed at the app while it is not authorized, including global shortcuts. */
function blockInput(e: Event): void {
  if (phase === 'authorized') return;
  if (e.target instanceof Element && e.target.closest('.online-gate')) return;
  e.stopImmediatePropagation();
  // Leave browser shortcuts such as reload alone.
  if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Tab)$/.test(e.key))) return;
  e.preventDefault();
}

/** Call once, before React renders, so the input guard runs ahead of the app's own listeners. */
export function startOnlineMonitor(): void {
  if (monitoring) return;
  monitoring = true;
  for (const type of ['keydown', 'keypress', 'beforeinput', 'paste', 'click', 'submit']) {
    window.addEventListener(type, blockInput, true);
  }
  // Several of these fire together on boot and on return; one request is enough.
  const revalidate = () => { if (!isHidden() && leaseAge() > 1_000) void validate(); };
  document.addEventListener('visibilitychange', revalidate);
  for (const type of ['focus', 'pageshow', 'online', 'offline']) window.addEventListener(type, revalidate);
  void validate();
}

/**
 * Builds up to 1.1.0 installed a service worker that served the whole app from
 * cache. public/sw.js retires it; this clears anything it left behind. Business
 * data in IndexedDB is not touched.
 */
export function retireOfflineCaches(): void {
  void navigator.serviceWorker?.getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => undefined);
  if ('caches' in window) {
    void caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('workbox-')).map((k) => caches.delete(k))))
      .catch(() => undefined);
  }
}
