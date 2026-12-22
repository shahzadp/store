// A tiny proxy for the GoatCounter API.
//
// The browser can call GoatCounter directly - it sends CORS headers - but
// analytics domains are exactly what ad blockers block, and a blocked request
// looks like "could not reach". Supabase is already required for the admin to
// work at all, so the call goes through here instead.
//
// The API token is never stored: it arrives in x-goatcounter-token and is
// forwarded to GoatCounter for this one request. A custom header, not
// Authorization, so the Supabase gateway never mistakes it for a JWT. Only the
// two sites below can be reached, so this is not an open proxy.
//
// Deploy with:
//   supabase functions deploy goatcounter-stats --no-verify-jwt --remote=<ref>

const SITES = new Set(['mystore.goatcounter.com', 'sikander.goatcounter.com']);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'x-goatcounter-token, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const token = (req.headers.get('x-goatcounter-token') || '').trim();
  if (!token) return json({ error: 'missing token' }, 401);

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
