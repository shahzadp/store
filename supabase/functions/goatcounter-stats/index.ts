// A tiny proxy for the GoatCounter API.
//
// The browser can call GoatCounter directly - it sends CORS headers - but
// analytics domains are exactly what ad blockers block, and a blocked request
// looks like "could not reach". Supabase is already required for the admin to
// work at all, so the call goes through here instead.
//
// The API token is a Supabase Edge Function secret (GOATCOUNTER_API_TOKEN): it
// never reaches the browser, never sits in localStorage, and cannot be read
// from the published site. The admin authenticates this proxy with its normal
// signed-in JWT; this function verifies that JWT with Supabase Auth before
// forwarding anything. Only the two sites below can be reached, and only
// read-only /stats/ paths are allowed, so this is not an open proxy.
//
// Deploy with:
//   supabase functions deploy goatcounter-stats --no-verify-jwt --remote=<ref>

const SITES = new Set(['mystore.goatcounter.com', 'sikander.goatcounter.com']);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

/** Only a signed-in Supabase admin may ask this proxy for stats. */
async function isSignedInAdmin(req: Request): Promise<boolean> {
  const auth = req.headers.get('authorization') || '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY') ||
    Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (!jwt || !url || !anon) return false;
  try {
    const res = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { apikey: anon, Authorization: `Bearer ${jwt}` },
    });
    if (!res.ok) return false;
    const user = await res.json();
    return Boolean(user && user.id && user.role === 'authenticated');
  } catch (_) {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!(await isSignedInAdmin(req))) {
    return json({ error: 'admin sign-in required' }, 401);
  }

  const token = (Deno.env.get('GOATCOUNTER_API_TOKEN') || '').trim();
  if (!token) {
    return json({ error: 'stats token is not configured on the server' }, 503);
  }

  let body: { host?: string; path?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid JSON' }, 400);
  }

  const host = String(body.host || '').toLowerCase();
  const path = String(body.path || '');
  if (!SITES.has(host)) return json({ error: 'unknown site' }, 400);
  // Only the read-only stats endpoints, no path traversal into the rest of
  // the API (the token may be allowed to manage sites or users).
  if (!path.startsWith('/stats/') || path.includes('..')) {
    return json({ error: 'only stats paths' }, 400);
  }

  let response: Response;
  try {
    response = await fetch(`https://${host}/api/v0${path}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch (_) {
    return json({ error: `could not reach ${host}` }, 502);
  }

  const text = await response.text();
  return new Response(text, {
    status: response.status,
    headers: {
      ...cors,
      'Content-Type': response.headers.get('content-type') || 'application/json',
    },
  });
});
