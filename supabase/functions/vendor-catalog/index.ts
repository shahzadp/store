// Supabase Edge Function: receives catalog webhooks from vendor projects.
//
// The vendor's Supabase Database Webhook posts here whenever their
// catalog_files table changes:
//
//   POST /functions/v1/vendor-catalog
//   x-vendor-secret: <that vendor's shared secret>
//   { "type": "UPDATE", "table": "catalog_files",
//     "record": { "name": "catalog.sql", "content": "..." } }
//
// The secret identifies the vendor (it is stored as a SHA-256 hash in
// vendor_secrets), so a payload cannot claim to be someone else, and one
// vendor's leaked secret cannot touch another's row.
//
// Deploy with:
//   supabase functions deploy vendor-catalog --no-verify-jwt --project-ref <ref>
//
// `--no-verify-jwt` is required: the caller is a webhook, not a signed-in user.
// Access control is the shared secret, checked below.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const secret = req.headers.get('x-vendor-secret') ?? '';
  if (!secret) return json({ error: 'missing x-vendor-secret' }, 401);

  const authHeaders = {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
  };

  // Who is this? The hash lookup is the authentication.
  const hash = await sha256(secret);
  const who = await fetch(
    `${SUPABASE_URL}/rest/v1/vendor_secrets?select=vendor&secret_hash=eq.${hash}`,
    { headers: authHeaders },
  );
  const rows = await who.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return json({ error: 'unknown vendor' }, 401);
  }
  const vendor = rows[0].vendor as string;

  let payload: {
    type?: string;
    table?: string;
    record?: Record<string, unknown>;
    old_record?: Record<string, unknown>;
  };
  try {
    payload = await req.json();
  } catch {
    return json({ error: 'invalid JSON' }, 400);
  }

  const record = payload.record ?? {};
  const old = payload.old_record ?? {};

  // ── Shape 1: a catalog_files row (a vendor running the same admin as the
  //    store). Only catalog.sql matters; catalog.json arrives on the same
  //    table and is ignored.
  const catalogSql = record.content;
  if (record.name === 'catalog.sql' && typeof catalogSql === 'string') {
    // A half-written row must not replace a good catalog with nonsense.
    if (!catalogSql.includes('CREATE TABLE')) {
      return json({ error: 'content is not a catalog' }, 400);
    }

    const saved = await fetch(`${SUPABASE_URL}/rest/v1/vendor_catalogs`, {
      method: 'POST',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify([
        { vendor, catalog_sql: catalogSql, updated_at: new Date().toISOString() },
      ]),
    });
    if (!saved.ok) return json({ error: `store failed (${saved.status})` }, 502);

    return json({ ok: true, vendor, kind: 'catalog' });
  }

  // ── Shape 2: a product row from the simple products schema (Mughal Pakwan's
  //    shop). The vendor's project stays the source of truth; this mirrors one
  //    row per product so the store can merge them whenever it likes.
  const productId = String((payload.type === 'DELETE' ? old.id : record.id) ?? '');
  if (!productId) return json({ ignored: 'not a row we mirror' }, 202);

  if (payload.type === 'DELETE') {
    await fetch(
      `${SUPABASE_URL}/rest/v1/vendor_products?vendor=eq.${encodeURIComponent(vendor)}&source_id=eq.${encodeURIComponent(productId)}`,
      { method: 'DELETE', headers: authHeaders },
    );
    return json({ ok: true, vendor, deleted: productId });
  }

  // The simple schema stores rupees; the store keeps whole paisa.
  const rupees = Number(record.price ?? Number(record.price_cents ?? 0) / 100);

  const mirrored = await fetch(`${SUPABASE_URL}/rest/v1/vendor_products`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify([
      {
        vendor,
        source_id: productId,
        name: String(record.name ?? ''),
        pieces: String(record.pieces ?? ''),
        price_paisa: Math.round((Number.isFinite(rupees) ? rupees : 0) * 100),
        photo_url: (record.photo_url ?? record.image_url ?? null) as string | null,
        in_stock: !(record.in_stock === false || record.in_stock === 0),
        updated_at: new Date().toISOString(),
      },
    ]),
  });
  if (!mirrored.ok) return json({ error: `mirror failed (${mirrored.status})` }, 502);

  return json({ ok: true, vendor, product: productId });
});
