// Supabase Edge Function: receives catalog webhooks from vendor projects and
// keeps the Store's published catalog in sync automatically.
//
// The vendor's Supabase Database Webhook posts here whenever their catalog
// changes:
//
//   POST /functions/v1/vendor-catalog
//   x-vendor-secret: <that vendor's shared secret>
//   { "type": "UPDATE", "table": "catalog_files",
//     "record": { "name": "catalog.sql", "content": "..." } }
//
// or, for a vendor on the simple products schema (Mughal Pakwan):
//
//   { "type": "INSERT|UPDATE|DELETE", "table": "products",
//     "record": { "id": 3, "name": "...", "pieces": "...", "price": 700 } }
//
// The secret identifies the vendor (it is stored as a SHA-256 hash in
// vendor_secrets), so a payload cannot claim to be someone else, and one
// vendor's leaked secret cannot touch another's row.
//
// For the simple schema the function:
//   1. mirrors the row into `vendor_products` (delete removes it), and
//   2. merges that product into the published `catalog_files`
//      (catalog.sql + catalog.json) tagged with the vendor's name.
// New/changed products are embedded with the same on-device ternlight model
// the admin panel uses, so semantic search stays complete. Deletions remove
// the imported product from the catalog. Publish goes through the
// `publish_catalog` RPC so both files and history update atomically and
// concurrent webhooks retry instead of overwriting each other.
//
// Deploy with:
//   supabase functions deploy vendor-catalog --no-verify-jwt --project-ref <ref>
//
// `--no-verify-jwt` is required: the caller is a webhook, not a signed-in user.
// Access control is the shared secret, checked below.

// @ts-ignore - vendored from @ternlight/base@0.1.1/pkg-web (MIT)
import initTernlight, { embed as ternEmbed } from './tern_engine.mjs';
import {
  generateCatalogJson,
  generateCatalogSql,
  float32ToBase64,
  importVendorProduct,
  mapVendorRow,
  parseCatalogJson,
  parseSettingsFromSql,
  removeVendorProduct,
  SEARCH_DIMS,
  type VendorProductRow,
  type VendorRowConfig,
} from './catalog-files.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const TERN_WASM_URL =
  'https://cdn.jsdelivr.net/npm/@ternlight/base@0.1.1/pkg-web/tern_engine_bg.wasm';

const authHeaders = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
};

/**
 * A vendor's field mapping, if the shopkeeper configured one. A missing row or
 * a failed read means the default simple schema, never a broken webhook.
 */
async function vendorRowConfig(vendor: string): Promise<Partial<VendorRowConfig>> {
  try {
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/vendor_sync_config?vendor=eq.${encodeURIComponent(vendor)}` +
        '&select=id_field,name_field,pieces_field,price_field,price_unit,photo_field,stock_field,default_category',
      { headers: authHeaders },
    );
    if (!response.ok) return {};
    const rows = await response.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : {};
  } catch (_) {
    return {};
  }
}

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

/* ------------------------------------------------------------- embeddings */

let enginePromise: Promise<void> | null = null;
const vectorCache = new Map<string, string>();

async function ensureEngine(): Promise<void> {
  if (!enginePromise) {
    enginePromise = initTernlight(TERN_WASM_URL)
      .then(() => undefined)
      .catch((err) => {
        enginePromise = null;
        throw err;
      });
  }
  await enginePromise;
}

async function embedOne(text: string): Promise<string> {
  const cached = vectorCache.get(text);
  if (cached) return cached;
  await ensureEngine();
  const vector = ternEmbed(text);
  if (!vector || vector.length !== SEARCH_DIMS) {
    throw new Error('Embedding engine returned the wrong dimensions');
  }
  const encoded = float32ToBase64(vector);
  if (vectorCache.size > 200) vectorCache.clear();
  vectorCache.set(text, encoded);
  return encoded;
}

/* ------------------------------------------------------- catalog publish */

type SyncResult = {
  changed: boolean;
  action?: string;
  slug?: string;
  embedded?: boolean;
};

/**
 * Merges one vendor product change into the published catalog. Returns
 * changed:false when the catalog already matches (e.g. a no-op update).
 * Retries if another webhook published in between.
 */
async function syncCatalog(options: {
  vendor: string;
  row?: VendorProductRow;
  deletedSourceId?: string;
  defaultCategory?: string;
}): Promise<SyncResult> {
  const { vendor, row, deletedSourceId, defaultCategory } = options;
  const base = SUPABASE_URL.replace(/\/+$/, '');

  for (let attempt = 0; attempt < 6; attempt++) {
    const loaded = await fetch(
      `${base}/rest/v1/catalog_files?select=name,content,updated_at`,
      { headers: authHeaders },
    );
    if (!loaded.ok) {
      throw new Error(`could not read published catalog (${loaded.status})`);
    }
    const files = await loaded.json();
    const sqlRow = Array.isArray(files)
      ? files.find((r) => r.name === 'catalog.sql')
      : null;
    const jsonRow = Array.isArray(files)
      ? files.find((r) => r.name === 'catalog.json')
      : null;
    if (!sqlRow || !jsonRow) {
      throw new Error('published catalog.sql or catalog.json is missing');
    }

    const catalog = parseCatalogJson(jsonRow.content);
    const settings = parseSettingsFromSql(sqlRow.content);

    let result: SyncResult;
    if (deletedSourceId !== undefined) {
      const removed = removeVendorProduct(catalog, vendor, deletedSourceId);
      result = { changed: removed.changed, action: removed.changed ? 'removed' : 'unchanged', slug: removed.slug };
    } else if (row) {
      result = await importVendorProduct(
        catalog,
        { ...row, vendor },
        embedOne,
        defaultCategory,
      );
    } else {
      return { changed: false, action: 'unchanged' };
    }

    if (!result.changed) return result;

    const sqlText = generateCatalogSql(catalog, settings);
    const jsonText = generateCatalogJson(catalog);

    const published = await fetch(`${base}/rest/v1/rpc/publish_catalog`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_sql: sqlText,
        p_json: jsonText,
        p_expected_sql_updated_at: sqlRow.updated_at,
        p_expected_json_updated_at: jsonRow.updated_at,
      }),
    });
    if (!published.ok) {
      const detail = await published.text().catch(() => '');
      throw new Error(`publish_catalog failed (${published.status}): ${detail.slice(0, 200)}`);
    }
    const accepted = await published.json();
    if (accepted === true) return result;
  }

  throw new Error('catalog changed concurrently too many times; try again');
}

/* ------------------------------------------------------------------ serve */

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const secret = req.headers.get('x-vendor-secret') ?? '';
  if (!secret) return json({ error: 'missing x-vendor-secret' }, 401);

  // Who is this? The hash lookup is the authentication. A new vendor's first
  // webhook also carries a one-time invite, which registers the secret - so the
  // onboarding SQL has no separate store-side step to run later.
  const hash = await sha256(secret);
  const who = await fetch(
    `${SUPABASE_URL}/rest/v1/vendor_secrets?select=vendor&secret_hash=eq.${hash}`,
    { headers: authHeaders },
  );
  const rows = await who.json();
  let vendor: string | null =
    Array.isArray(rows) && rows.length > 0 ? String(rows[0].vendor) : null;

  if (!vendor) {
    const invite = req.headers.get('x-vendor-invite') ?? '';
    if (!invite) return json({ error: 'unknown vendor' }, 401);

    const inviteHash = await sha256(invite);
    const claimed = await fetch(`${SUPABASE_URL}/rest/v1/rpc/claim_vendor_invite`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_code_hash: inviteHash, p_secret_hash: hash }),
    });
    if (!claimed.ok) {
      const detail = await claimed.text().catch(() => '');
      return json({
        error: `invite not accepted${detail ? `: ${detail.slice(0, 120)}` : ''}`,
      }, 401);
    }
    const claimedVendor = await claimed.json().catch(() => null);
    if (typeof claimedVendor !== 'string' || !claimedVendor) {
      return json({ error: 'unknown vendor' }, 401);
    }
    vendor = claimedVendor;
  }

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
  //    shop). The vendor's project stays the source of truth; each change is
  //    mirrored into vendor_products and merged into the store's live catalog.
  // Every vendor names its columns differently; the mapping is data, not a
  // fork of this function. Defaults match the first simple shop.
  const rowConfig = await vendorRowConfig(vendor);
  const mapped = mapVendorRow(payload.type === 'DELETE' ? old : record, rowConfig);
  const productId = mapped.source_id;
  if (!productId) return json({ ignored: 'not a row we mirror' }, 202);

  if (payload.type === 'DELETE') {
    const deleted = await fetch(
      `${SUPABASE_URL}/rest/v1/vendor_products?vendor=eq.${encodeURIComponent(vendor)}&source_id=eq.${encodeURIComponent(productId)}`,
      { method: 'DELETE', headers: authHeaders },
    );
    if (!deleted.ok) return json({ error: `unmirror failed (${deleted.status})` }, 502);

    try {
      const synced = await syncCatalog({
        vendor,
        deletedSourceId: productId,
        defaultCategory: rowConfig.default_category,
      });
      return json({ ok: true, vendor, deleted: productId, catalog: synced });
    } catch (err) {
      return json({ error: `catalog sync failed: ${err instanceof Error ? err.message : String(err)}` }, 502);
    }
  }

  const mirroredRow = { vendor, ...mapped };

  const mirrored = await fetch(`${SUPABASE_URL}/rest/v1/vendor_products`, {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify([{ ...mirroredRow, updated_at: new Date().toISOString() }]),
  });
  if (!mirrored.ok) return json({ error: `mirror failed (${mirrored.status})` }, 502);

  try {
    const synced = await syncCatalog({
      vendor,
      row: mirroredRow,
      defaultCategory: rowConfig.default_category,
    });
    return json({ ok: true, vendor, product: productId, catalog: synced });
  } catch (err) {
    return json({ error: `catalog sync failed: ${err instanceof Error ? err.message : String(err)}` }, 502);
  }
});
