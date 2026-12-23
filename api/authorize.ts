/**
 * Online authorization.
 *
 *   POST /api/authorize  { nonce }  ->  200 { authorized: true, nonce }
 *
 * The browser may only operate while it holds a recent answer from here (see
 * src/lib/online.ts). Pausing the production deployment stops this function,
 * so no new answer can be obtained and every open tab locks.
 *
 * Existing preview deployments keep serving while a Vercel project is paused,
 * so any host other than the production domain also has to confirm that
 * production is still live before it authorizes anyone.
 */
export const config = { runtime: 'edge' };

declare const process: { env: Record<string, string | undefined> };

const NONCE = /^[\w-]{8,64}$/;

function json(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store, max-age=0', 'cdn-cache-control': 'no-store' }
  });
}

/** 200 live · 403 production answered but is not serving · 503 could not be determined. */
async function productionStatus(host: string | null): Promise<200 | 403 | 503> {
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (!production || host === production) return 200;
  try {
    const res = await fetch(`https://${production}/api/health`, { signal: AbortSignal.timeout(2500) });
    // 401 is Vercel Deployment Protection: production is up, just not public.
    return res.ok || res.status === 401 ? 200 : 403;
  } catch {
    return 503;
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json({ authorized: false, error: 'Method not allowed.' }, 405);

  const body = (await req.json().catch(() => null)) as { nonce?: unknown } | null;
  const nonce = body?.nonce;
  if (typeof nonce !== 'string' || !NONCE.test(nonce)) {
    return json({ authorized: false, error: 'A request nonce is required.' }, 400);
  }

  const status = await productionStatus(req.headers.get('host'));
  return json({ authorized: status === 200, nonce }, status);
}
