import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import authorize from '../../../api/authorize';

type Online = typeof import('../online');
type Db = typeof import('../db');

const realFetch = globalThis.fetch;
let online: Online;
let db: Db;

const reply = (body: unknown, status = 200) => Response.json(body, { status });
const nonceOf = (init?: RequestInit) => (JSON.parse(String(init?.body)) as { nonce: string }).nonce;
const grant = vi.fn(async (_url: unknown, init?: RequestInit) => reply({ authorized: true, nonce: nonceOf(init) }));
const down = async () => { throw new TypeError('Failed to fetch'); };
const setFetch = (fn: unknown) => { globalThis.fetch = fn as typeof fetch; };
const write = (key = 'probe') => db.withTx(['meta'], 'readwrite', (tx) => tx.put('meta', { key, value: 1 }));
const read = () => db.dbAll('meta');

beforeEach(async () => {
  vi.resetModules();
  // Only the clocks and timers the lease uses; fake-indexeddb needs real setImmediate.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  grant.mockClear();
  setFetch(grant);
  online = await import('../online');
  db = await import('../db');
});

afterEach(() => {
  vi.useRealTimers();
  setFetch(realFetch);
});

describe('online lease', () => {
  it('refuses reads and writes when the server has never authorized the tab', async () => {
    setFetch(down);
    await expect(read()).rejects.toBeInstanceOf(online.OnlineRequiredError);
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
    expect(online.getPhase()).toBe('locked');
  });

  it('does not contact the server again for operations inside the lease', async () => {
    await write();
    await read();
    await write();
    expect(grant).toHaveBeenCalledTimes(1);
    expect(online.getPhase()).toBe('authorized');
  });

  it('locks 10 seconds after the last authorization, and refuses operations from then on', async () => {
    await write();
    setFetch(down);
    await vi.advanceTimersByTimeAsync(9_900);
    await expect(write()).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(online.getPhase()).toBe('locked');
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('refuses an expired lease even if no timer ever ran', async () => {
    await write();
    setFetch(down);
    vi.setSystemTime(Date.now() + 60_000); // e.g. the machine slept
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('is not extended by moving the system clock back', async () => {
    await write();
    setFetch(down);
    vi.setSystemTime(Date.now() - 3_600_000);
    await vi.advanceTimersByTimeAsync(10_100);
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('ignores a replayed response carrying another nonce', async () => {
    setFetch(async () => reply({ authorized: true, nonce: 'from-an-earlier-request' }));
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('ignores a 200 that is not from the authorization endpoint', async () => {
    setFetch(async () => new Response('<!doctype html><title>Wi-Fi login</title>'));
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('counts the lease from when the request was sent, not when it was answered', async () => {
    let answer = () => {};
    setFetch((_u: unknown, init?: RequestInit) => new Promise((resolve) => {
      answer = () => resolve(reply({ authorized: true, nonce: nonceOf(init) }));
    }));
    const result = online.validate();
    vi.setSystemTime(Date.now() + 11_000);
    answer();
    await expect(result).resolves.toBe(false);
  });

  it('gives up on a hanging server', async () => {
    setFetch((_u: unknown, init?: RequestInit) => new Promise((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }));
    const result = online.validate();
    await vi.advanceTimersByTimeAsync(4_100);
    await expect(result).resolves.toBe(false);
  });

  it('drops the lease at once when the server explicitly refuses', async () => {
    await write();
    setFetch(async (_u: unknown, init?: RequestInit) => reply({ authorized: false, nonce: nonceOf(init) }, 403));
    await online.validate();
    expect(online.getPhase()).toBe('locked');
    await expect(write()).rejects.toBeInstanceOf(online.OnlineRequiredError);
  });

  it('shares one request between concurrent operations', async () => {
    await Promise.all([write(), read(), write(), online.validate()]);
    expect(grant).toHaveBeenCalledTimes(1);
  });

  it('resumes after the server returns, without replaying the refused write', async () => {
    setFetch(down);
    await expect(write('resume')).rejects.toBeInstanceOf(online.OnlineRequiredError);
    let resumed = false;
    void online.whenOnline().then(() => { resumed = true; });
    setFetch(grant);
    await online.validate();
    await Promise.resolve();
    expect(resumed).toBe(true);
    expect(await db.dbGet('meta', 'resume')).toBeUndefined();
    await write('resume');
    expect(await db.dbGet('meta', 'resume')).toBeDefined();
  });
});

describe('POST /api/authorize', () => {
  const NONCE = 'nonce-12345678';
  const call = (host = 'shop.example') => authorize(new Request(`https://${host}/api/authorize`, {
    method: 'POST', headers: { host }, body: JSON.stringify({ nonce: NONCE })
  }));

  afterEach(() => { delete process.env.VERCEL_PROJECT_PRODUCTION_URL; });

  it('echoes the nonce and forbids caching', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(await res.json()).toEqual({ authorized: true, nonce: NONCE });
  });

  it('rejects other methods and malformed bodies', async () => {
    expect((await authorize(new Request('https://x/api/authorize'))).status).toBe(405);
    expect((await authorize(new Request('https://x/api/authorize', { method: 'POST', body: '{}' }))).status).toBe(400);
    expect((await authorize(new Request('https://x/api/authorize', { method: 'POST', body: 'nope' }))).status).toBe(400);
  });

  it('on a preview host, follows the state of the production deployment', async () => {
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'shop.example';
    const production = vi.fn(async () => new Response('ok'));
    setFetch(production);
    expect((await call('shop.example')).status).toBe(200);
    expect(production).not.toHaveBeenCalled();

    expect((await call('shop-git-x.vercel.app')).status).toBe(200);
    expect(production).toHaveBeenCalledTimes(1);

    setFetch(async () => new Response('DEPLOYMENT_PAUSED', { status: 503 }));
    const paused = await call('shop-git-x.vercel.app');
    expect(paused.status).toBe(403);
    expect(await paused.json()).toEqual({ authorized: false, nonce: NONCE });

    setFetch(down);
    expect((await call('shop-git-x.vercel.app')).status).toBe(503);
  });
});
