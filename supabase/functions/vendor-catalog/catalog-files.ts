// ============================================================================
// Catalog file helpers for the vendor-catalog Edge Function.
//
// The storefront and the Flutter app read the *published* catalog from
// Supabase (`catalog_files`: catalog.sql + catalog.json). When a vendor
// product changes, the Edge Function mirrors it into `vendor_products` and
// merges it into those published files directly - no admin panel needed.
//
// This module is a server-side mirror of the generators in `db.js`
// (`toSql` / `toJson`) so the files the function writes are byte-for-byte
// compatible with a publish from the admin panel. Kept dependency-free and
// erasable-TypeScript so it can also be imported and tested with Node.
// ============================================================================

export const SEARCH_MODEL = 'ternlight/base@0.1.1';
export const SEARCH_DIMS = 384;

export const REFUND_POLICY = {
  heading: 'Refunds and cancellations',
  note: 'Once an order has been dispatched, a cancellation fee applies.',
};

const REFUND_LEGACY =
  '\n\nRefund policy: Cancel free before dispatch; a cancellation fee applies after dispatch. ' +
  'Damaged or wrong items are replaced or refunded in full if reported within 7 days. ' +
  'Full policy is on the About page.';

export function refundBlock(): string {
  return '\n\n' + REFUND_POLICY.note;
}

export function stripRefundPolicy(text: unknown): string {
  const body = String(text ?? '')
    .split(refundBlock())
    .join('')
    .split(REFUND_LEGACY)
    .join('')
    .trim();
  return body === REFUND_POLICY.note ? '' : body;
}

export function withRefundPolicy(text: unknown): string {
  const body = stripRefundPolicy(text);
  return body ? body + refundBlock() : REFUND_POLICY.note;
}

export interface CatalogProduct {
  slug: string;
  name: string;
  category: string;
  vendor?: string;
  price_cents: number;
  in_stock: boolean;
  description: string;
  details?: string;
  specs?: Record<string, string>;
  image_url?: string | null;
  tint?: string | null;
  options?: Array<Record<string, unknown>>;
  vector?: string | null;
  [key: string]: unknown;
}

export interface CatalogData {
  generated_at?: string;
  store: Record<string, any>;
  products: CatalogProduct[];
  collections: Array<Record<string, any>>;
  vendors: Array<Record<string, any>>;
  search_model: string;
  [key: string]: unknown;
}

export interface VendorProductRow {
  vendor: string;
  source_id: string | number;
  name: string;
  pieces?: string | null;
  price_paisa: number | string;
  photo_url?: string | null;
  in_stock?: boolean | number | string | null;
}

/**
 * How one vendor's product row is shaped. Every vendor brings their own table:
 * different column names, nested JSON, rupees or paisa, a quantity instead of
 * a boolean. The defaults are Mughal Pakwan's simple schema; a vendor that
 * differs gets a row in `vendor_sync_config` rather than a fork of this code.
 */
export interface VendorRowConfig {
  id_field: string;
  name_field: string;
  pieces_field: string;
  price_field: string;
  price_unit: 'rupees' | 'paisa';
  photo_field: string;
  stock_field: string;
  default_category: string;
}

export const DEFAULT_VENDOR_ROW_CONFIG: VendorRowConfig = {
  id_field: 'id',
  name_field: 'name',
  pieces_field: 'pieces',
  price_field: 'price',
  price_unit: 'rupees',
  photo_field: 'photo_url',
  stock_field: 'in_stock',
  default_category: 'General',
};

/** Reads `a.b.c` out of a row, so a nested JSON column needs no special case. */
export function readVendorField(
  row: Record<string, unknown> | null | undefined,
  path: string,
): unknown {
  if (!row || !path) return undefined;
  return path.split('.').reduce<unknown>((value, key) => {
    if (value && typeof value === 'object' && key in (value as Record<string, unknown>)) {
      return (value as Record<string, unknown>)[key];
    }
    return undefined;
  }, row);
}

/**
 * Maps any vendor row to the store's shape.
 *
 * `price_cents` and `image_url` remain fallbacks when the configured field is
 * absent, because those are what the first simple shop used. A numeric stock
 * field means quantity, so 0 is out of stock and 3 is in stock.
 */
export function mapVendorRow(
  row: Record<string, unknown> | null | undefined,
  config: Partial<VendorRowConfig> = {},
): Omit<VendorProductRow, 'vendor'> {
  const c = { ...DEFAULT_VENDOR_ROW_CONFIG, ...config };

  const id = readVendorField(row, c.id_field);

  let price = readVendorField(row, c.price_field);
  let unit = c.price_unit;
  if (price === undefined || price === null || price === '') {
    price = readVendorField(row, 'price_cents');
    unit = 'paisa';
  }
  const number = Number(price);
  const pricePaisa = Number.isFinite(number)
    ? Math.round(unit === 'paisa' ? number : number * 100)
    : 0;

  let photo = readVendorField(row, c.photo_field);
  if ((photo === undefined || photo === null || photo === '') && c.photo_field === 'photo_url') {
    photo = readVendorField(row, 'image_url');
  }

  const stock = readVendorField(row, c.stock_field);
  const inStock = typeof stock === 'number'
    ? stock > 0
    : !(stock === false || stock === 0 || stock === 'false' || stock === '0');

  return {
    source_id: id === undefined || id === null ? '' : String(id),
    name: String(readVendorField(row, c.name_field) ?? '').trim(),
    pieces: String(readVendorField(row, c.pieces_field) ?? ''),
    price_paisa: pricePaisa,
    photo_url: photo ? String(photo) : null,
    in_stock: inStock,
  };
}

export function slugify(name: unknown): string {
  return String(name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80);
}

export function sourceKey(sourceId: unknown): string {
  return String(sourceId ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function unescapeSqlLiteral(value: string): string {
  return value.replace(/''/g, "'");
}

/** Parses the settings rows already present in a published catalog.sql. */
export function parseSettingsFromSql(sql: string): Array<{ key: string; value: string }> | null {
  if (typeof sql !== 'string') return null;
  const marker = 'INSERT OR IGNORE INTO settings (key, value) VALUES';
  const start = sql.indexOf(marker);
  if (start < 0) return null;
  const rest = sql.slice(start + marker.length);
  const semi = rest.indexOf(';');
  if (semi < 0) return null;
  const block = rest.slice(0, semi);
  const rows: Array<{ key: string; value: string }> = [];
  const re = /\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(block))) {
    rows.push({ key: unescapeSqlLiteral(match[1]), value: unescapeSqlLiteral(match[2]) });
  }
  if (!rows.length) return null;
  rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return rows;
}

function settingsFromStore(store: Record<string, any>): Array<{ key: string; value: string }> {
  const s = store || {};
  const v = s.voucher || {};
  const str = (value: unknown) => (value === null || value === undefined ? '' : String(value));
  const rows = [
    { key: 'delivery_percent', value: str(s.delivery_percent) },
    { key: 'delivery_percent_low', value: str(s.delivery_percent_low) },
    { key: 'delivery_threshold_paisa', value: str(s.delivery_threshold_paisa) },
    { key: 'free_delivery_over_paisa', value: str(s.free_delivery_over_paisa) },
    { key: 'store_name', value: str(s.name || 'Alex Store') },
    { key: 'voucher_code', value: str(v.code) },
    { key: 'voucher_description', value: str(v.description) },
    { key: 'voucher_terms', value: str(v.terms) },
    { key: 'voucher_title', value: str(v.title || 'Free delivery') },
    { key: 'whatsapp', value: str(s.whatsapp) },
  ];
  rows.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return rows;
}

function escapeSql(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

/**
 * Parses a published catalog.json into the internal shape: `details` is
 * stored raw (without the refund note toJson appends) so it can be written
 * back to catalog.sql the same way the admin's SQLite copy stores it.
 */
export function parseCatalogJson(jsonText: string): CatalogData {
  const data = JSON.parse(jsonText) as CatalogData;
  if (!data || !Array.isArray(data.products)) throw new Error('catalog.json has no products');
  data.products = data.products.map((p) => {
    const description = String(p.description ?? '');
    const stripped = stripRefundPolicy(p.details ?? '');
    const rawDetails = stripped === description ? '' : stripped;
    const specs: Record<string, string> = {};
    if (p.specs && typeof p.specs === 'object' && !Array.isArray(p.specs)) {
      for (const [k, v] of Object.entries(p.specs)) {
        if (k) specs[String(k)] = String(v ?? '');
      }
    }
    const options = Array.isArray(p.options) ? p.options : [];
    return {
      ...p,
      slug: String(p.slug ?? ''),
      name: String(p.name ?? ''),
      category: String(p.category || 'General'),
      vendor: String(p.vendor || ''),
      price_cents: Number(p.price_cents) || 0,
      in_stock: Boolean(p.in_stock),
      description,
      details: rawDetails,
      specs,
      image_url: p.image_url || null,
      tint: p.tint || null,
      options,
      vector: typeof p.vector === 'string' && p.vector ? p.vector : null,
    };
  });
  data.collections = Array.isArray(data.collections) ? data.collections : [];
  data.vendors = Array.isArray(data.vendors) ? data.vendors : [];
  data.store = data.store && typeof data.store === 'object' ? data.store : {};
  data.search_model = String(data.search_model || SEARCH_MODEL);
  return data;
}

/** Generates the same catalog.sql text `Catalog.toSql()` in db.js writes. */
export function generateCatalogSql(
  catalog: CatalogData,
  settings?: Array<{ key: string; value: string }> | null,
): string {
  const rows = catalog.products || [];
  const collections = catalog.collections || [];
  const vendorRows = catalog.vendors || [];
  const settingRows = settings && settings.length ? settings.slice().sort((a, b) =>
    a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : settingsFromStore(catalog.store);

  const productLines = rows
    .map((p, i) => {
      const specs = p.specs && Object.keys(p.specs).length ? JSON.stringify(p.specs) : null;
      const options = Array.isArray(p.options) && p.options.length ? JSON.stringify(p.options) : null;
      return (
        `  (${escapeSql(p.slug)}, ${escapeSql(p.name)}, ${escapeSql(p.description)}, ` +
        `${escapeSql(p.details ?? '')}, ${escapeSql(specs)}, ${escapeSql(options)}, ` +
        `${escapeSql(p.category || 'General')}, ${escapeSql(p.vendor || '')}, ` +
        `${p.price_cents}, ${escapeSql(p.image_url)}, ` +
        `${escapeSql(p.tint)}, ${p.in_stock ? 1 : 0}, ${(i + 1) * 10})`
      );
    })
    .join(',\n');

  const collectionLines = collections
    .map(
      (c, i) =>
        `  (${escapeSql(c.slug)}, ${escapeSql(c.title)}, ${escapeSql(c.description)}, ` +
        `${escapeSql(c.image_url ?? null)}, ${escapeSql(c.tint ?? null)}, ${(i + 1) * 10})`,
    )
    .join(',\n');

  // sort_order follows the order of the array, which is the order the vendor
  // row is drawn in. The Edge Function regenerates this file on every vendor
  // webhook, so a hardcoded 0 here would silently undo a reorder.
  const vendorLines = vendorRows
    .map(
      (v, i) =>
        `  (${escapeSql(v.name)}, ${escapeSql(v.description ?? '')}, ${escapeSql(v.image_url ?? null)}, ${escapeSql(v.whatsapp ?? '')}, ${escapeSql(v.link_url ?? null)}, ${escapeSql(v.portfolio_url ?? null)}, ${escapeSql(v.verified ?? null)}, ${(i + 1) * 10})`,
    )
    .join(',\n');

  const vendorBlock = vendorRows.length
    ? `INSERT INTO vendors (name, description, image_url, whatsapp, link_url, portfolio_url, verified, sort_order) VALUES
${vendorLines}
ON CONFLICT (name) DO UPDATE SET
  description   = excluded.description,
  image_url     = excluded.image_url,
  whatsapp      = excluded.whatsapp,
  link_url      = excluded.link_url,
  portfolio_url = excluded.portfolio_url,
  verified      = excluded.verified,
  sort_order    = excluded.sort_order;
`
    : '';

  const settingLines = settingRows
    .map((s) => `  (${escapeSql(s.key)}, ${escapeSql(s.value)})`)
    .join(',\n');

  const vectors = rows
    .filter((p) => typeof p.vector === 'string' && p.vector)
    .slice()
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const vectorLines = vectors
    .map((p) => {
      const chunks = String(p.vector).match(/.{1,72}/g) || [];
      const literal = chunks.map((chunk) => "'" + chunk + "'").join(' || ');
      return `  (${escapeSql(p.slug)},\n   ${literal},\n   ${escapeSql(catalog.search_model || SEARCH_MODEL)})`;
    })
    .join(',' + String.fromCharCode(10));

  return `-- Generated by admin.html — replace catalog.sql with this file and push.
-- Prices are whole paisa. Regenerated ${new Date().toISOString()}

CREATE TABLE IF NOT EXISTS products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT    NOT NULL UNIQUE,
  name        TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  category    TEXT    NOT NULL DEFAULT 'General',
  -- Who supplies it. Empty means "no vendor".
  vendor    TEXT    NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  -- Long-form copy for the product page. The description column stays the
  -- one-line version used on cards, in search and in the WhatsApp message.
  details     TEXT,
  -- JSON object of label -> value for the specifications box.
  specs       TEXT,
  -- JSON array of selectable add-ons, e.g.
  -- [{"key":"cold_drink","label":"Cold drink"}]. An add-on is a preference
  -- carried into the WhatsApp message; it never changes the price.
  options     TEXT,
  image_url   TEXT,
  tint        TEXT,
  in_stock    INTEGER NOT NULL DEFAULT 1 CHECK (in_stock IN (0, 1)),
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_products_sort ON products (sort_order, id);

-- Editorial groupings. No price, no stock, no link to products.
CREATE TABLE IF NOT EXISTS collections (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT    NOT NULL UNIQUE,
  title       TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  image_url   TEXT,
  tint        TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_collections_sort ON collections (sort_order, id);

-- Vendor profiles. Optional: a product can name a vendor with no profile.
CREATE TABLE IF NOT EXISTS vendors (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL UNIQUE,
  description TEXT    NOT NULL DEFAULT '',
  image_url   TEXT,
  whatsapp    TEXT,
  link_url    TEXT,
  portfolio_url TEXT,
  verified    TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_vendors_sort ON vendors (sort_order, name);

-- One embedding per product, for semantic search.
CREATE TABLE IF NOT EXISTS product_vectors (
  slug   TEXT PRIMARY KEY,
  vector TEXT NOT NULL,
  model  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

INSERT OR IGNORE INTO settings (key, value) VALUES
${settingLines};

INSERT INTO products (slug, name, description, details, specs, options, category, vendor, price_cents, image_url, tint, in_stock, sort_order) VALUES
${productLines}
ON CONFLICT (slug) DO UPDATE SET
  name        = excluded.name,
  description = excluded.description,
  category    = excluded.category,
  vendor    = excluded.vendor,
  price_cents = excluded.price_cents,
  image_url   = excluded.image_url,
  tint        = excluded.tint,
  in_stock    = excluded.in_stock,
  sort_order  = excluded.sort_order;

${vendorBlock}INSERT INTO collections (slug, title, description, image_url, tint, sort_order) VALUES
${collectionLines}
ON CONFLICT (slug) DO UPDATE SET
  title       = excluded.title,
  description = excluded.description,
  image_url   = excluded.image_url,
  tint        = excluded.tint,
  sort_order  = excluded.sort_order;
${vectors.length ? `\n-- Semantic search index.\nDELETE FROM product_vectors;\n\nINSERT INTO product_vectors (slug, vector, model) VALUES\n${vectorLines}\nON CONFLICT (slug) DO UPDATE SET\n  vector = excluded.vector,\n  model  = excluded.model;\n` : ''}`;
}

/** Generates the same catalog.json text `Catalog.toJson()` in db.js writes. */
export function generateCatalogJson(catalog: CatalogData): string {
  const products = (catalog.products || []).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    vendor: p.vendor || '',
    price_cents: p.price_cents,
    in_stock: Boolean(p.in_stock),
    description: p.description,
    details: withRefundPolicy(p.details || p.description || ''),
    specs: p.specs && Object.keys(p.specs).length ? p.specs : {},
    image_url: p.image_url || null,
    tint: p.tint || null,
    options: Array.isArray(p.options) ? p.options : [],
    vector: p.vector || null,
  }));
  const collections = (catalog.collections || []).map((c) => ({
    slug: c.slug,
    title: c.title,
    description: c.description,
    image_url: c.image_url || null,
    tint: c.tint || null,
  }));
  const vendors = (catalog.vendors || []).map((v) => ({
    name: v.name,
    description: v.description,
    image_url: v.image_url || null,
    whatsapp: v.whatsapp || '',
    link_url: v.link_url || null,
    portfolio_url: v.portfolio_url || null,
    verified: v.verified || null,
  }));
  return JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      store: catalog.store || {},
      products,
      collections,
      vendors,
      search_model: catalog.search_model || SEARCH_MODEL,
    },
    null,
    2,
  );
}

/** Finds the catalog product managed for a vendor's source product id. */
export function findVendorProduct(
  catalog: CatalogData,
  vendor: string,
  sourceId: string | number,
): CatalogProduct | undefined {
  const key = sourceKey(sourceId);
  if (!vendor || !key) return undefined;
  const suffix = '-' + key;
  return catalog.products.find(
    (p) => String(p.vendor || '') === vendor && String(p.slug || '').endsWith(suffix),
  );
}

export function embedTextForProduct(p: { name: string; category: string; description: string }): string {
  return `${p.name}. ${p.category}. ${p.description || ''}`.trim();
}

/**
 * Adds or updates one mirrored vendor row in the catalog. If only fields that
 * affect the embedding changed (or the product is new / lost its vector), the
 * supplied `embedOne` is called with the search text and must return base64.
 */
export async function importVendorProduct(
  catalog: CatalogData,
  row: VendorProductRow,
  embedOne: (text: string) => Promise<string>,
  defaultCategory = 'General',
): Promise<{ changed: boolean; action: 'added' | 'updated' | 'unchanged' | 'skipped'; slug?: string; embedded?: boolean }> {
  const vendor = String(row.vendor || '').trim();
  const name = String(row.name || '').trim();
  const key = sourceKey(row.source_id);
  const price = Number(row.price_paisa);
  if (!vendor || !name || !key || !Number.isFinite(price)) {
    return { changed: false, action: 'skipped' };
  }

  const existing = findVendorProduct(catalog, vendor, row.source_id);
  const pieces = row.pieces == null ? '' : String(row.pieces);
  const inStock = !(row.in_stock === false || row.in_stock === 0 || row.in_stock === 'false' || row.in_stock === '0');
  const photo = row.photo_url ? String(row.photo_url) : null;

  let slug: string;
  if (existing) {
    slug = existing.slug;
  } else {
    const base = slugify(name) || 'product';
    const suffix = '-' + key;
    slug = base + suffix;
    if (catalog.products.some((p) => p.slug === slug)) {
      slug = `${base}${suffix}-${slugify(vendor) || 'vendor'}`;
    }
    if (catalog.products.some((p) => p.slug === slug)) {
      slug = `${base}${suffix}-${Date.now().toString(36)}`;
      let n = 1;
      while (catalog.products.some((p) => p.slug === slug)) slug = `${base}${suffix}-${Date.now().toString(36)}-${n++}`;
    }
  }

  const category = existing ? existing.category || defaultCategory : defaultCategory;
  const description = pieces ? pieces : (existing ? existing.description || '' : '');
  const specs: Record<string, string> = pieces
    ? { Pieces: pieces }
    : (existing && existing.specs ? { ...existing.specs } : {});
  const details = existing ? existing.details || '' : '';
  const options = existing && Array.isArray(existing.options) ? existing.options : [];
  const tint = existing ? existing.tint || null : null;
  const imageUrl = photo || (existing ? existing.image_url || null : null);
  const priceCents = Math.round(price);

  const next: CatalogProduct = existing
    ? { ...existing }
    : {
        slug,
        name,
        category,
        vendor,
        price_cents: priceCents,
        in_stock: inStock,
        description,
        details,
        specs,
        image_url: imageUrl,
        tint,
        options,
        vector: null,
      };

  next.slug = slug;
  next.name = name;
  next.category = category;
  next.vendor = vendor;
  next.price_cents = priceCents;
  next.in_stock = inStock;
  next.description = description;
  next.details = details;
  next.specs = specs;
  next.image_url = imageUrl;
  next.tint = tint;
  next.options = options;

  const text = embedTextForProduct(next);
  const oldText = existing ? embedTextForProduct(existing) : '';
  const vectorValid = typeof existing?.vector === 'string' && existing.vector.length > 0;
  const needsEmbedding = !existing || !vectorValid || text !== oldText;

  const changed = !existing || JSON.stringify({
    slug: existing.slug, name: existing.name, category: existing.category,
    vendor: existing.vendor || '', price_cents: existing.price_cents,
    in_stock: Boolean(existing.in_stock), description: existing.description,
    details: existing.details || '', specs: existing.specs || {},
    image_url: existing.image_url || null, tint: existing.tint || null,
    options: Array.isArray(existing.options) ? existing.options : [],
  }) !== JSON.stringify({
    slug: next.slug, name: next.name, category: next.category,
    vendor: next.vendor, price_cents: next.price_cents,
    in_stock: Boolean(next.in_stock), description: next.description,
    details: next.details || '', specs: next.specs || {},
    image_url: next.image_url || null, tint: next.tint || null,
    options: Array.isArray(next.options) ? next.options : [],
  });

  if (!changed && !needsEmbedding) {
    return { changed: false, action: 'unchanged', slug, embedded: false };
  }

  let embedded = false;
  if (needsEmbedding) {
    next.vector = await embedOne(text);
    embedded = true;
  } else {
    next.vector = existing?.vector || null;
  }

  if (existing) {
    const index = catalog.products.indexOf(existing);
    catalog.products[index] = next;
  } else {
    catalog.products.push(next);
  }
  return { changed: true, action: existing ? 'updated' : 'added', slug, embedded };
}

/** Removes the catalog product managed for a deleted vendor row. */
export function removeVendorProduct(
  catalog: CatalogData,
  vendor: string,
  sourceId: string | number,
): { changed: boolean; slug?: string } {
  const existing = findVendorProduct(catalog, vendor, sourceId);
  if (!existing) return { changed: false };
  const index = catalog.products.indexOf(existing);
  catalog.products.splice(index, 1);
  return { changed: true, slug: existing.slug };
}

export function float32ToBase64(vector: Float32Array): string {
  const bytes = new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
