/* ==========================================================================

   Alex Store — catalog admin

   Edits a local SQLite copy (db.js) and exports catalog.sql to publish.

   ========================================================================== */






const $ = (sel) => document.querySelector(sel);

/** The catalog's tints were chosen for the old light theme. Blend a hint of
 *  the product's hue into the dark surface instead of painting a pastel block. */
function darkTint(tint) {
  const hex = typeof tint === 'string' && /^#[0-9a-fA-F]{6}$/.test(tint)
    ? tint
    : '#2c2c2e';
  const channel = (at) =>
    Math.round(parseInt(hex.slice(at, at + 2), 16) * 0.14 + 0x1d * 0.86);
  return `rgb(${channel(1)}, ${channel(3)}, ${channel(5)})`;
}

// The cache-buster of this very script, shown in the bar so a stale page is
// obvious at a glance instead of being debugged from symptoms.
const ADMIN_VERSION = (() => {
  try {
    return new URL(document.currentScript.src).searchParams.get('v') || '';
  } catch (err) {
    return '';
  }
})();



// Tint is no longer edited in the panel: an existing product or collection
// keeps the tint it has (it only shows when there is no image) and a new one
// starts blank, which the storefront renders with its default placeholder.
let editingTint = '';
let editingCollectionTint = '';
// The sort value of the item being edited; 0 means "new item - append".
let editingSort = 0;
let editingCollectionSort = 0;

/** Sort value that puts a new item at the end of the list. */
function nextSort(items) {
  return items.length ? Number(items[items.length - 1].sort_order) + 10 : 0;
}

/** Keeps an edited item's place; appends a new one. */
function sortForSubmit(items, id, editing) {
  return id ? editing : nextSort(items);
}

/** Rebuilds the category selector from the catalog, keeping the selection. */
function fillCategoryOptions() {
  if (!Catalog.isReady()) return;
  const select = $('#f-category');
  const current = select.value;
  const categories = [...new Set(Catalog.listProducts().map((p) => p.category || 'General'))];
  if (!categories.includes('General')) categories.unshift('General');
  categories.sort((a, b) => a.localeCompare(b));
  select.innerHTML = categories
    .map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`)
    .join('');
  if (current && categories.includes(current)) select.value = current;
}

/** The chosen category, or the one typed into the "new category" box. */
function selectedCategory() {
  const box = $('#f-category-new');
  const typed = box.hidden ? '' : box.value.trim();
  return typed || $('#f-category').value || 'General';
}

/** Rebuilds the vendor selector; "No vendor" is always the first option. */
function fillVendorOptions() {
  if (!Catalog.isReady()) return;
  const select = $('#f-vendor');
  const current = select.value;
  const vendors = [...new Set([
    ...Catalog.listVendors().map((v) => v.name),
    ...Catalog.listProducts().map((p) => p.vendor || ''),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  select.innerHTML = [''].concat(vendors)
    .map((s) => `<option value="${escapeHtml(s)}">${s ? escapeHtml(s) : 'No vendor'}</option>`)
    .join('');
  if (vendors.includes(current)) select.value = current;
}

/** The chosen vendor, or the one typed into the "new vendor" box. */
function selectedVendor() {
  const box = $('#f-vendor-new');
  const typed = box.hidden ? '' : box.value.trim();
  return typed || $('#f-vendor').value || '';
}

function escapeHtml(value) {

  return String(value ?? '').replace(/[&<>"']/g, (c) => ({

    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',

  }[c]));

}



/** The store trades in PKR only. */

function formatPrice(paisa) {

  try {

    return new Intl.NumberFormat('en-PK', {

      style: 'currency',

      currency: 'PKR',

      maximumFractionDigits: 2,

    }).format(paisa / 100);

  } catch {

    return `Rs ${(paisa / 100).toFixed(2)}`;

  }

}



/** "7800.00" / "Rs 7,800" / "7800" -> 780000. Returns null when unparseable. */

function parsePriceToCents(input) {

  const cleaned = String(input).replace(/[^0-9.]/g, '');

  if (!cleaned || (cleaned.match(/\./g) || []).length > 1) return null;

  const value = Number(cleaned);

  if (!Number.isFinite(value) || value < 0) return null;

  return Math.round(value * 100);

}



function status(message, kind = '') {

  const el = $('#status');

  el.textContent = message;

  el.className = `status ${kind}`;

}



/* ---------------------------------------------------------------- listing */



function renderList(products) {

  const list = $('#product-list');



  if (!products.length) {

    list.innerHTML = '<p class="muted">No products yet. Add the first one above.</p>';

    return;

  }



  list.innerHTML = products

    .map((p) => {

      const price = formatPrice(p.price_cents);

      const thumb = p.image_url

        ? `<img class="row__thumb" src="${escapeHtml(p.image_url)}" alt="">`

        : `<div class="row__thumb" style="background:${darkTint(p.tint)}"></div>`;

      const badge = p.in_stock

        ? '<span class="badge">In stock</span>'

        : '<span class="badge badge--out">Sold out</span>';



      return `

        <div class="row" data-id="${p.id}">

          ${thumb}

          <div class="row__main">

            <div class="row__name">${escapeHtml(p.name)}</div>

            ${p.description ? `<div class="row__desc">${escapeHtml(p.description)}</div>` : ''}

            <div class="row__meta">${escapeHtml(p.category)} · ${escapeHtml(price)} · /${escapeHtml(p.slug)}</div>

          </div>

          ${badge}

          <div class="row__actions">

            <button class="btn btn-ghost btn-icon" type="button" data-move="-1" data-id="${p.id}" aria-label="Move up">↑</button>

            <button class="btn btn-ghost btn-icon" type="button" data-move="1" data-id="${p.id}" aria-label="Move down">↓</button>

            <button class="btn btn-ghost" type="button" data-edit="${p.id}">Edit</button>

            <button class="btn btn-danger" type="button" data-delete="${p.id}">Delete</button>

          </div>

        </div>`;

    })

    .join('');

}



function refresh() {

  renderList(Catalog.listProducts());

  updateDraftNote();

  fillCategoryOptions();

  fillVendorOptions();

}



function updateDraftNote() {

  const note = $('#draft-note');

  // Only the warning is shown: "in sync" on every visit is noise.
  note.hidden = !Catalog.hasDraft();

  note.textContent = note.hidden ? '' : 'You have unpublished local edits.';

  note.className = note.hidden ? 'draft-note' : 'draft-note draft-note--active';

}



/* ------------------------------------------------------------------ form */



function resetForm() {

  $('#product-form').reset();

  $('#f-id').value = '';

  $('#f-stock').checked = true;

  editingSort = 0;

  $('#f-category-new').hidden = true;

  $('#f-vendor-new').hidden = true;

  $('#form-title').textContent = 'Add Product';

  $('#submit-btn').textContent = 'Add Product';

  $('#cancel-btn').hidden = true;

  editingTint = '';

}



$('#product-form').addEventListener('submit', async (event) => {

  event.preventDefault();



  const priceCents = parsePriceToCents($('#f-price').value);

  if (priceCents === null) {

    status('Price must be a number like 7800.00', 'err');

    return;

  }



  const payload = {
    name: $('#f-name').value,
    description: $('#f-description').value,
    details: $('#f-details').value,
    specs: $('#f-specs').value,
    options: $('#f-options').value,
    category: selectedCategory(),

    vendor: selectedVendor(),

    price_cents: priceCents,

    slug: $('#f-slug').value,

    image_url: $('#f-image').value,

    tint: editingTint,

    in_stock: $('#f-stock').checked,

    sort_order: sortForSubmit(Catalog.listProducts(), $('#f-id').value, editingSort),

  };



  const id = $('#f-id').value;

  const result = id ? Catalog.updateProduct(Number(id), payload) : Catalog.createProduct(payload);



  if (!result.ok) {

    status(Object.entries(result.errors).map(([k, v]) => `${k}: ${v}`).join('; '), 'err');

    return;

  }



  const isNew = !id;

  resetForm();

  refresh();

  indexNote();

  // Adding or editing a product changes the text that search matches, so the
  // index is rebuilt here instead of waiting for the manual button. A brand
  // new product is then published straight away - but only if the index
  // succeeded: publishing without the new vector breaks search site-wide
  // (see MEMORY.md).
  try {

    status('Building search index…');

    await buildIndex();

    if (isNew) {

      status('Publishing catalog…');

      await Cloud.publish(Catalog.toSql(), Catalog.toJson());

      Catalog.clearDraft();

      updateDraftNote();

      loadHistory();

      status('Product added, index rebuilt and catalog published', 'ok');

    } else {

      status('Saved and search index rebuilt', 'ok');

    }

  } catch (err) {

    status(`Saved, but ${err.message}`, 'err');

  }

});



$('#cancel-btn').addEventListener('click', resetForm);

// Rarely needed: reveal an empty box to type a category that does not exist yet.
$('#add-category').addEventListener('click', () => {

  const box = $('#f-category-new');

  box.hidden = !box.hidden;

  if (!box.hidden) box.focus();

});

// Same for vendors - most products come from a vendor already in the list.
$('#add-vendor').addEventListener('click', () => {

  const box = $('#f-vendor-new');

  box.hidden = !box.hidden;

  if (!box.hidden) box.focus();

});

// Removing a vendor clears it from every product that uses it - the products
// themselves are never deleted.
$('#remove-vendor').addEventListener('click', () => {

  const vendor = $('#f-vendor').value;

  if (!vendor) { status('Choose a vendor to remove first', 'err'); return; }

  const count = Catalog.listProducts().filter((p) => p.vendor === vendor).length;

  if (!confirm(`Remove "${vendor}" from ${count} product(s)? They will show "No vendor".`)) return;

  Catalog.clearVendor(vendor);

  refresh();

  status('Vendor removed', 'ok');

});



/* ------------------------------------------------------------ collections */



function renderCollections() {

  const list = document.getElementById('collection-list');

  const items = Catalog.listCollections();

  $('#collection-count').textContent = items.length ? String(items.length) : '';



  if (!items.length) {

    list.innerHTML = '<p class="muted">No collections yet. Add the first one above.</p>';

    return;

  }



  list.innerHTML = items

    .map((c) => {

      const thumb = c.image_url

        ? `<img class="row__thumb" src="${escapeHtml(c.image_url)}" alt="">`

        : `<div class="row__thumb" style="background:${darkTint(c.tint)}"></div>`;

      return `

        <div class="row" data-cid="${c.id}">

          ${thumb}

          <div class="row__main">

            <div class="row__name">${escapeHtml(c.title)}</div>

            <div class="row__meta">/${escapeHtml(c.slug)}</div>

          </div>

          <div class="row__actions">

            <button class="btn btn-ghost btn-icon" type="button" data-cmove="-1" data-id="${c.id}" aria-label="Move up">↑</button>

            <button class="btn btn-ghost btn-icon" type="button" data-cmove="1" data-id="${c.id}" aria-label="Move down">↓</button>

            <button class="btn btn-ghost" type="button" data-cedit="${c.id}">Edit</button>

            <button class="btn btn-danger" type="button" data-cdelete="${c.id}">Delete</button>

          </div>

        </div>`;

    })

    .join('');

}



function resetCollectionForm() {

  $('#collection-form').reset();

  $('#c-id').value = '';

  editingCollectionSort = 0;

  $('#c-title').textContent = 'Add Collection';

  $('#c-submit').textContent = 'Add Collection';

  $('#c-cancel').hidden = true;

  editingCollectionTint = '';

}



$('#collection-form').addEventListener('submit', (event) => {

  event.preventDefault();



  const payload = {

    title: $('#c-title-field').value,

    description: $('#c-description').value,

    slug: $('#c-slug').value,

    image_url: $('#c-image').value,

    tint: editingCollectionTint,

    sort_order: sortForSubmit(Catalog.listCollections(), $('#c-id').value, editingCollectionSort),

  };



  const id = $('#c-id').value;

  const result = id

    ? Catalog.updateCollection(Number(id), payload)

    : Catalog.createCollection(payload);



  if (!result.ok) {

    status(Object.entries(result.errors).map(([k, v]) => `${k}: ${v}`).join('; '), 'err');

    return;

  }



  status(id ? 'Collection saved' : 'Collection added', 'ok');

  resetCollectionForm();

  renderCollections();

  updateDraftNote();

});



$('#c-cancel').addEventListener('click', resetCollectionForm);



$('#collection-list').addEventListener('click', (event) => {

  const moveBtn = event.target.closest('[data-cmove]');

  if (moveBtn) {

    if (Catalog.moveCollection(Number(moveBtn.dataset.id), Number(moveBtn.dataset.cmove))) renderCollections();

    return;

  }

  const editId = event.target.dataset.cedit;

  const deleteId = event.target.dataset.cdelete;

  if (!editId && !deleteId) return;



  const id = Number(editId || deleteId);



  if (deleteId) {

    const title = event.target.closest('.row').querySelector('.row__name').textContent;

    if (!confirm(`Delete "${title}"? This only affects your local copy until you publish.`)) return;

    Catalog.deleteCollection(id);

    status('Deleted', 'ok');

    renderCollections();

    updateDraftNote();

    return;

  }



  const collection = Catalog.listCollections().find((c) => c.id === id);

  if (!collection) return;



  $('#c-id').value = collection.id;

  $('#c-title-field').value = collection.title;

  $('#c-description').value = collection.description || '';

  $('#c-slug').value = collection.slug;

  $('#c-image').value = collection.image_url || '';

  editingCollectionTint = collection.tint || '';

  editingCollectionSort = collection.sort_order;



  $('#c-title').textContent = `Edit "${collection.title}"`;

  $('#c-submit').textContent = 'Save changes';

  $('#c-cancel').hidden = false;

  window.scrollTo({ top: 0, behavior: 'smooth' });

});



/* -------------------------------------------------------- product list ops */



$('#product-list').addEventListener('click', async (event) => {

  const moveBtn = event.target.closest('[data-move]');

  if (moveBtn) {

    if (Catalog.moveProduct(Number(moveBtn.dataset.id), Number(moveBtn.dataset.move))) refresh();

    return;

  }

  const editId = event.target.dataset.edit;

  const deleteId = event.target.dataset.delete;

  if (!editId && !deleteId) return;



  const id = Number(editId || deleteId);



  if (deleteId) {

    const name = event.target.closest('.row').querySelector('.row__name').textContent;

    if (!confirm(`Delete "${name}"? It disappears from the live site too.`)) return;

    Catalog.deleteProduct(id);

    refresh();

    indexNote();

    // Deleting changes the catalog the index was built from: rebuild it and
    // republish so the live site and the app see the removal at once. An
    // empty catalog is never published - the storefront cannot render one.
    if (!Catalog.listProducts().length) {

      status('Deleted. The catalog is empty now - add a product before it can be published.');

      return;

    }

    try {

      status('Building search index…');

      await buildIndex();

      status('Publishing catalog…');

      await Cloud.publish(Catalog.toSql(), Catalog.toJson());

      Catalog.clearDraft();

      updateDraftNote();

      loadHistory();

      status('Deleted, index rebuilt and catalog published', 'ok');

    } catch (err) {

      status(`Deleted, but ${err.message}`, 'err');

    }

    return;

  }



  const product = Catalog.listProducts().find((p) => p.id === id);

  if (!product) return;



  $('#f-id').value = product.id;

  $('#f-name').value = product.name;

  $('#f-description').value = product.description || '';
  $('#f-details').value = product.details || '';
  $('#f-specs').value = Catalog.specPairs(product.specs)
    .map(([label, value]) => `${label}: ${value}`)
    .join('\n');
  // One add-on per line: "Label | size | rupees". Trailing empty columns are
  // dropped, so a plain option stays a single word on its line.
  $('#f-options').value = Catalog.optionPairs(product.options)
    .map((option) => {
      const parts = [option.label, option.desc || ''];
      if (option.price_cents > 0) parts.push(String(option.price_cents / 100));
      while (parts.length > 1 && parts[parts.length - 1] === '') parts.pop();
      return parts.join(' | ');
    })
    .join('\n');
  $('#f-category').value = product.category || 'General';

  $('#f-vendor').value = product.vendor || '';

  $('#f-price').value = (product.price_cents / 100).toFixed(2);

  $('#f-slug').value = product.slug;

  editingSort = product.sort_order;

  $('#f-image').value = product.image_url || '';

  editingTint = product.tint || '';

  $('#f-stock').checked = Boolean(product.in_stock);



  $('#form-title').textContent = `Edit "${product.name}"`;

  $('#submit-btn').textContent = 'Save changes';

  $('#cancel-btn').hidden = false;

  // Straight to the form being edited, not the top of the page.
  window.scrollTo({ top: 0, behavior: 'smooth' });

});



/* -------------------------------------------------------------- settings */



$('#save-settings').addEventListener('click', () => {
  // store_name and whatsapp are fixed for this store and no longer edited here.
  // A blank delivery charge means "show no delivery pricing", stored as 0 so
  // the readers never have to treat an empty string as a number.
  Catalog.setSetting('delivery_percent', String(Number($('#s-delivery').value) || 0));
  Catalog.setSetting('delivery_percent_low', String(Number($('#s-delivery-low').value) || 0));
  Catalog.setSetting('delivery_threshold_paisa', String(Number($('#s-delivery-threshold').value) || 0));
  Catalog.setSetting('voucher_title', $('#s-voucher-title').value.trim());
  Catalog.setSetting('voucher_code', $('#s-voucher-code').value.trim());
  Catalog.setSetting('voucher_description', $('#s-voucher-description').value.trim());
  Catalog.setSetting('voucher_terms', $('#s-voucher-terms').value.trim());
  status('Details saved locally', 'ok');
  updateDraftNote();
});



/* --------------------------------------------------------------- publish */



/** Downloads a generated file and clicks it, with the right MIME type. */

function downloadFile(name, contents, type) {

  const blob = new Blob([contents], { type });

  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');

  link.href = url;

  link.download = name;

  link.click();

  URL.revokeObjectURL(url);

}



$('#export').addEventListener('click', () => {

  downloadFile('catalog.sql', Catalog.toSql(), 'text/plain;charset=utf-8');

  status('Downloaded catalog.sql — replace the repo copy and push', 'ok');

});



// The Android app fetches this file, so it must be committed next to

// catalog.sql or the app has nothing to read.

$('#export-json').addEventListener('click', () => {

  downloadFile('catalog.json', Catalog.toJson(), 'application/json');

  status('Downloaded catalog.json — replace the repo copy and push', 'ok');

});



$('#discard').addEventListener('click', async () => {

  if (!confirm('Discard local edits and reload the published catalog?')) return;

  Catalog.clearDraft();

  status('Reloading…');

  window.location.reload();

});





/* ------------------------------------------------------- search index */

function indexNote() {
  const note = $('#index-note');
  const count = Catalog.listProducts().length;

  if (Catalog.indexIsComplete()) {
    note.textContent = `Index is current — ${count} products embedded. Download catalog.sql to publish it.`;
    note.className = 'draft-note';
  } else {
    note.textContent = `No current index — ${count} products need embedding before semantic search can run.`;
    note.className = 'draft-note draft-note--active';
  }
}

/** Embeds every product and stores the vectors. Throws on failure. */
async function buildIndex() {

  const out = $('#index-status');

  const products = Catalog.listProducts();

  if (!products.length) throw new Error('No products to index.');

  out.className = 'status';

  const texts = products.map((p) => `${p.name}. ${p.category}. ${p.description || ''}`.trim());

  out.textContent = 'Loading engine (one time)';

  const vectors = await Search.embed(texts, (message) => {

    if (message) out.textContent = `${message}…`;

  });

  out.textContent = `Embedding ${products.length} products…`;

  Catalog.replaceVectors(products.map((p, i) => ({ slug: p.slug, vector: vectors[i] })));

  out.textContent = `Indexed ${products.length} products.`;

  out.className = 'status ok';

  indexNote();

  updateDraftNote();

  return products.length;

}

$('#build-index').addEventListener('click', async () => {

  const button = $('#build-index');

  const out = $('#index-status');

  button.disabled = true;

  try {

    await buildIndex();

  } catch (err) {

    console.error(err);

    out.textContent = `Could not build index: ${err.message}`;

    out.className = 'status err';

  } finally {

    button.disabled = false;

  }

});

$('#refresh').addEventListener('click', () => {
  refresh();
  renderCollections();
  indexNote();
});


/* ------------------------------------------------------- cloud publishing */
/* Keeps the published catalog in Supabase (see supabase-setup.sql) so a
   publish from this panel goes live without a redeploy. The download buttons
   above stay as the offline and git backup path. */

/** Re-encodes a photo to a sane web size; falls back to the original file. */
async function shrinkImage(file, maxDim = 1600, quality = 0.85) {
  if (!file.type || !file.type.startsWith('image/')) return file;
  try {
    const url = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    URL.revokeObjectURL(url);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && file.size < 800 * 1024) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return blob || file;
  } catch (err) {
    return file;
  }
}

const Cloud = (() => {
  const SESSION_KEY = 'alexstore.adminSession.v1';
  let session = null;

  const base = () => (typeof SUPABASE_URL === 'string' ? SUPABASE_URL.replace(/\/+$/, '') : '');
  const key = () => (typeof SUPABASE_KEY === 'string' ? SUPABASE_KEY : '');
  const ready = () => /^https:\/\//.test(base()) && key().length > 20;

  async function request(path, { method = 'GET', body, token, headers = {} } = {}) {
    // A request that never settles would leave the panel on "Loading…"
    // forever - the exact bug this timeout exists to prevent.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let res;
    try {
      res = await fetch(base() + path, {
        method,
        headers: {
          apikey: key(),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error('The request timed out - check your connection.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = text; } }
    if (!res.ok) {
      const message = (data && (data.msg || data.message || data.error_description || data.error)) || `Request failed (${res.status})`;
      const err = new Error(message);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function load() {
    try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; }
  }
  function save(s) { session = s; localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }
  function clear() { session = null; localStorage.removeItem(SESSION_KEY); }

  /** The stored session, refreshed if it has expired. */
  async function valid() {
    if (!session) return null;
    if (Date.now() < (session.expires_at || 0)) return session;
    try {
      const data = await request('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token } });
      save({ ...session, access_token: data.access_token, refresh_token: data.refresh_token || session.refresh_token, expires_at: Date.now() + ((data.expires_in || 3600) - 120) * 1000 });
      return session;
    } catch (err) { clear(); return null; }
  }

  async function signIn(email, password) {
    const data = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    save({ access_token: data.access_token, refresh_token: data.refresh_token, expires_at: Date.now() + ((data.expires_in || 3600) - 120) * 1000, email: (data.user && data.user.email) || email });
    return session;
  }

  const upsert = (token, rows) =>
    request('/rest/v1/catalog_files', { method: 'POST', token, headers: { Prefer: 'resolution=merge-duplicates' }, body: rows });

  /** Publishes both catalog files, then records the version (best effort). */
  async function publish(sqlText, jsonText) {
    const s = await valid();
    if (!s) throw new Error('Please sign in first.');
    const now = new Date().toISOString();
    const rows = [{ name: 'catalog.sql', content: sqlText, updated_at: now }];
    if (jsonText) rows.push({ name: 'catalog.json', content: jsonText, updated_at: now });
    await upsert(s.access_token, rows);
    // A failed history insert must never undo a good publish.
    await request('/rest/v1/catalog_history', { method: 'POST', token: s.access_token, body: [{ catalog_sql: sqlText, catalog_json: jsonText || null }] }).catch(() => {});
    return now;
  }

  async function history() {
    const s = await valid();
    if (!s) throw new Error('Please sign in first.');
    return request('/rest/v1/catalog_history?select=id,published_at&order=published_at.desc&limit=10', { token: s.access_token });
  }

  async function restore(id) {
    const s = await valid();
    if (!s) throw new Error('Please sign in first.');
    const rows = await request(`/rest/v1/catalog_history?select=catalog_sql,catalog_json&id=eq.${encodeURIComponent(id)}`, { token: s.access_token });
    if (!rows || !rows.length) throw new Error('That version no longer exists.');
    const row = rows[0];
    const now = new Date().toISOString();
    const out = [{ name: 'catalog.sql', content: row.catalog_sql, updated_at: now }];
    if (row.catalog_json) out.push({ name: 'catalog.json', content: row.catalog_json, updated_at: now });
    await upsert(s.access_token, out);
    return now;
  }

    /** Uploads a photo to the public product-images bucket, returns its URL. */
  async function uploadImage(file) {
    const s = await valid();
    if (!s) throw new Error('Please sign in first.');
    const blob = await shrinkImage(file);
    const ext = /png/.test(blob.type) ? 'png' : 'jpg';
    const path = `products/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const res = await fetch(`${base()}/storage/v1/object/product-images/${path}`, {
      method: 'POST',
      headers: {
        apikey: key(),
        Authorization: `Bearer ${s.access_token}`,
        'Content-Type': blob.type || 'image/jpeg',
        'x-upsert': 'false'
      },
      body: blob
    });
    if (!res.ok) {
      let message = `Upload failed (${res.status})`;
      try {
        const data = await res.json();
        message = data.message || data.error || message;
      } catch (err) { /* plain-text error body */ }
      throw new Error(message);
    }
    return `${base()}/storage/v1/object/public/product-images/${path}`;
  }

  async function remove(id) {
    const s = await valid();
    if (!s) throw new Error('Please sign in first.');
    await request(`/rest/v1/catalog_history?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', token: s.access_token });
  }

  return { ready, load, save, clear, valid, signIn, publish, history, restore, remove, uploadImage, get session() { return session; } };
})();

const ADMIN_PANELS = ['products-card', 'collections-card', 'vendors-card', 'traffic-card', 'advanced'];

function selectPanel(id) {

  ADMIN_PANELS.forEach((key) => {

    const panel = document.getElementById(key);

    panel.hidden = key !== id;

    // A folded section is pointless once it is the only thing on screen.
    if (key === id && panel.tagName === 'DETAILS') panel.open = true;

  });

  document.querySelectorAll('#admin-nav [data-jump]').forEach((button) => {

    button.setAttribute('aria-current', String(button.dataset.jump === id));

  });

  // The stats cost a network round trip, so they load when the panel is
  // opened rather than on every page load.
  if (id === 'traffic-card') loadTraffic();

  window.scrollTo({ top: 0 });

}

function renderCloud() {
  const signedIn = Boolean(Cloud.session);
  // The editor only exists after sign-in: the sign-in card is the whole page
  // until there is a session.
  $('#editor').hidden = !signedIn;
  $('#cloud-card').hidden = signedIn;
  $('#admin-nav').hidden = !signedIn;
  if (signedIn) selectPanel('products-card');
  $('#cloud-who').textContent = signedIn ? Cloud.session.email : '';
  if (signedIn) loadHistory();
  else $('#cloud-history').innerHTML = '<p class="muted">Loading…</p>';
}

async function loadHistory() {
  const box = $('#cloud-history');
  box.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const rows = await Cloud.history();
    box.innerHTML = rows.length
      ? rows.map((row) => `
        <div class="row">
          <div class="row__main">
            <div class="row__name">${escapeHtml(new Date(row.published_at).toLocaleString())}</div>
          </div>
          <div class="row__actions">
            <button class="btn btn-ghost" type="button" data-restore="${escapeHtml(row.id)}">Restore</button>
            <button class="btn btn-danger btn-icon" type="button" data-remove="${escapeHtml(row.id)}" aria-label="Remove this version from history">×</button>
          </div>
        </div>`).join('')
      : '<p class="muted">Nothing published from the cloud yet.</p>';
  } catch (err) {
    box.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;
  }
}

$('#cloud-history').addEventListener('click', async (event) => {
  const removeBtn = event.target.closest('[data-remove]');
  if (removeBtn) {
    if (!confirm('Remove this version from the history? It cannot be restored afterwards.')) return;
    removeBtn.disabled = true;
    try {
      await Cloud.remove(removeBtn.dataset.remove);
      status('Removed an old publish from the history', 'ok');
      loadHistory();
    } catch (err) {
      status(`Remove failed: ${err.message}`, 'err');
      removeBtn.disabled = false;
    }
    return;
  }
  const button = event.target.closest('[data-restore]');
  if (!button) return;
  if (!confirm('Restore this published version to the live catalog?')) return;
  button.disabled = true;
  try {
    await Cloud.restore(button.dataset.restore);
    Catalog.clearDraft();
    updateDraftNote();
    status('Restored an earlier catalog to the live site', 'ok');
    loadHistory();
  } catch (err) {
    status(`Restore failed: ${err.message}`, 'err');
    button.disabled = false;
  }
});

$('#cloud-signin').addEventListener('click', async () => {
  const email = $('#cloud-email').value.trim();
  const password = $('#cloud-password').value;
  if (!email || !password) { status('Type your email and password', 'err'); return; }
  const button = $('#cloud-signin');
  button.disabled = true;
  try {
    await Cloud.signIn(email, password);
    $('#cloud-password').value = '';
    renderCloud();
    status('Signed in', 'ok');
  } catch (err) {
    status(`Sign in failed: ${err.message}`, 'err');
  } finally {
    button.disabled = false;
  }
});

$('#cloud-signout').addEventListener('click', () => {
  Cloud.clear();
  renderCloud();
  status('Signed out');
});

$('#cloud-publish').addEventListener('click', async () => {
  const button = $('#cloud-publish');
  button.disabled = true;
  try {
    // A publish always carries a current index: the products' text is what
    // search matches, so embedding first is the only correct order.
    status('Building search index…');
    await buildIndex();
    status('Publishing catalog…');
    const at = await Cloud.publish(Catalog.toSql(), Catalog.toJson());
    // The published copy now holds everything, so the local draft is no longer
    // "unpublished edits" - clear it so the note stays honest.
    Catalog.clearDraft();
    updateDraftNote();
    status(`Published at ${new Date(at).toLocaleTimeString()} - visitors see it now`, 'ok');
    loadHistory();
  } catch (err) {
    status(`Publish failed: ${err.message}`, 'err');
  } finally {
    button.disabled = false;
  }
});

$('#admin-version').textContent = ADMIN_VERSION ? 'v' + ADMIN_VERSION : '';

Cloud.load();
renderCloud();
if (!Cloud.ready()) {
  $('#cloud-status').textContent = 'Cloud publishing is not configured yet (see supabase-config.js).';
  $('#cloud-signin').disabled = true;
}

// The admin is installable (admin-manifest.json). Scope /admin keeps the
// worker away from the storefront; it only makes the panel itself work offline.
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker
    .register('./admin-sw.js', { scope: './admin' })
    .then((registration) => {
      // Ask for a new worker on every load, and reload once it has taken
      // over: otherwise an installed app can sit on an old page for weeks.
      registration.update().catch(() => {});
    })
    .catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) window.location.reload();
  });

/* ------------------------------------------------------- image uploads */
// One helper for each image field: paste a URL, or upload a file which is
// stored in Supabase and fills the URL field.
function wireUpload(fileId, urlId, statusId, previewId) {
  const input = document.getElementById(fileId);
  const urlField = document.getElementById(urlId);
  const statusEl = document.getElementById(statusId);
  const preview = document.getElementById(previewId);
  const previewImg = preview.querySelector('img');

  function showPreview() {
    const value = urlField.value.trim();
    const ok = /^https?:\/\//i.test(value);
    preview.hidden = !ok;
    if (ok) previewImg.src = value;
    else previewImg.removeAttribute('src');
  }

  urlField.addEventListener('input', showPreview);
  showPreview();

  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    statusEl.textContent = 'Uploading…';
    statusEl.className = 'status';
    try {
      urlField.value = await Cloud.uploadImage(file);
      showPreview();
      statusEl.textContent = 'Uploaded';
      statusEl.className = 'status ok';
    } catch (err) {
      statusEl.textContent = err.message;
      statusEl.className = 'status err';
    } finally {
      input.value = '';
    }
  });
}

wireUpload('f-image-file', 'f-image', 'upload-status', 'image-preview');
wireUpload('c-image-file', 'c-image', 'c-upload-status', 'c-image-preview');
wireUpload('v-image-file', 'v-image', 'v-upload-status', 'v-image-preview');

}

/* --------------------------------------------------------------- vendors */
function renderVendors() {

  const list = $('#vendor-list');

  // A vendor exists as soon as a product names one; the profile is optional.
  const byName = new Map();

  Catalog.listVendors().forEach((v) => byName.set(v.name, { ...v, products: 0 }));

  Catalog.listProducts().forEach((p) => {
    const name = p.vendor || '';
    if (!name) return;
    if (!byName.has(name)) {
      byName.set(name, { id: null, name, description: '', image_url: null, whatsapp: '', link_url: null, portfolio_url: null, verified: null, sort_order: 0, products: 0 });
    }
    byName.get(name).products += 1;
  });

  const vendors = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));

  $('#vendor-count').textContent = vendors.length ? String(vendors.length) : '';

  if (!vendors.length) {
    list.innerHTML = '<p class="muted">No vendors yet. Tag a product with one, or add a profile above.</p>';
    return;
  }

  list.innerHTML = vendors
    .map((v) => {
      const thumb = v.image_url
        ? `<img class="row__thumb" src="${escapeHtml(v.image_url)}" alt="">`
        : '<div class="row__thumb" aria-hidden="true" style="display:grid;place-items:center">🏪</div>';
      const meta = [
        v.whatsapp ? '+' + v.whatsapp : '',
        v.verified ? v.verified + ' check' : '',
        `${v.products} ${v.products === 1 ? 'product' : 'products'}`,
        v.id ? '' : 'no profile yet',
      ].filter(Boolean).join(' · ');
      return `
        <div class="row">
          ${thumb}
          <div class="row__main">
            <div class="row__name">${escapeHtml(v.name)}</div>
            ${v.description ? `<div class="row__desc">${escapeHtml(v.description)}</div>` : ''}
            <div class="row__meta">${escapeHtml(meta)}</div>
          </div>
          <div class="row__actions">
            <button class="btn btn-ghost" type="button" data-vedit="${v.id || ''}" data-vname="${escapeHtml(v.name)}">${v.id ? 'Edit' : 'Add profile'}</button>
            ${v.id ? `<button class="btn btn-danger" type="button" data-vdelete="${v.id}">Delete</button>` : ''}
          </div>
        </div>`;
    })
    .join('');

}

function resetVendorForm() {

  $('#vendor-form').reset();

  $('#v-id').value = '';

  $('#v-title').textContent = 'Add Vendor';

  $('#v-submit').textContent = 'Add Vendor';

  $('#v-cancel').hidden = true;

}

function fillVendorForm(vendor) {

  $('#v-id').value = vendor.id;

  $('#v-name').value = vendor.name;

  $('#v-wa').value = vendor.whatsapp || '';

  $('#v-link').value = vendor.link_url || '';

  $('#v-portfolio').value = vendor.portfolio_url || '';

  $('#v-verified').value = vendor.verified || '';

  $('#v-description').value = vendor.description || '';

  $('#v-image').value = vendor.image_url || '';

  $('#v-title').textContent = `Edit "${vendor.name}"`;

  $('#v-submit').textContent = 'Save changes';

  $('#v-cancel').hidden = false;

  window.scrollTo({ top: 0, behavior: 'smooth' });

}

$('#vendor-form').addEventListener('submit', (event) => {

  event.preventDefault();

  const id = $('#v-id').value;

  const payload = {

    name: $('#v-name').value,

    description: $('#v-description').value,

    image_url: $('#v-image').value,

    whatsapp: $('#v-wa').value,

    link_url: $('#v-link').value,

    portfolio_url: $('#v-portfolio').value,

    verified: $('#v-verified').value,

  };

  const result = id ? Catalog.updateVendor(Number(id), payload) : Catalog.createVendor(payload);

  if (!result.ok) {

    status(Object.entries(result.errors).map(([k, v]) => `${k}: ${v}`).join('; '), 'err');

    return;

  }

  status(id ? 'Vendor saved' : 'Vendor added', 'ok');

  updateDraftNote();

  resetVendorForm();

  renderVendors();

  fillVendorOptions();

});

$('#v-cancel').addEventListener('click', resetVendorForm);

// The bar's links are tabs now: one section at a time, so the page stays
// short no matter how much the catalog grows.
$('#admin-nav').addEventListener('click', (event) => {

  const button = event.target.closest('[data-jump]');

  if (button) selectPanel(button.dataset.jump);

});

$('#vendor-list').addEventListener('click', (event) => {

  const editBtn = event.target.closest('[data-vedit]');

  const deleteBtn = event.target.closest('[data-vdelete]');

  if (!editBtn && !deleteBtn) return;

  if (deleteBtn) {

    const id = Number(deleteBtn.dataset.vdelete);

    const vendor = Catalog.listVendors().find((v) => v.id === id);

    if (!vendor) return;

    if (!confirm(`Delete the profile for "${vendor.name}"? Products tagged with it keep the name and still show under it.`)) return;

    Catalog.deleteVendor(id);

    status('Vendor profile deleted', 'ok');

    updateDraftNote();

    renderVendors();

    fillVendorOptions();

    return;

  }

  const id = editBtn.dataset.vedit;

  if (id) {

    const vendor = Catalog.listVendors().find((v) => v.id === Number(id));

    if (vendor) fillVendorForm(vendor);

    return;

  }

  // No profile yet: start one prefilled with the name the products use.
  resetVendorForm();

  $('#v-name').value = editBtn.dataset.vname;

  $('#v-title').textContent = `Add a profile for "${editBtn.dataset.vname}"`;

  $('#v-cancel').hidden = false;

  $('#v-description').focus();

});

/* ---------------------------------------------------------------- traffic */
/* GoatCounter stats. The API token is a secret: it is kept in this browser's
   localStorage and sent only to the two GoatCounter sites below. */

const GC_TOKEN_KEY = 'alex-store.goatcounter-token';

// The two GoatCounter sites this admin reads. They are separate sites - the
// portfolio's numbers are not inside the store's - so each gets its own block.
const GC_SITES = [
  { host: 'https://mystore.goatcounter.com', box: '#gc-stats-store' },
  { host: 'https://sikander.goatcounter.com', box: '#gc-stats-portfolio' },
];

// Stats go through the Supabase Edge Function rather than straight to
// GoatCounter: an ad blocker that stops the analytics domain looks exactly
// like a dead network, and Supabase is already required for this page.
const GC_PROXY = `${SUPABASE_URL.replace(/\/+$/, '')}/functions/v1/goatcounter-stats`;

const GC_RANGE_KEY = 'alex-store.goatcounter-range';

const GC_CACHE_PREFIX = 'alex-store.goatcounter-cache:';

let gcRange = (() => {

  try { return localStorage.getItem(GC_RANGE_KEY) || 'week'; } catch (_) { return 'week'; }

})();

function gcToken() {

  try { return localStorage.getItem(GC_TOKEN_KEY) || ''; } catch (_) { return ''; }

}

function gcSaveToken(value) {

  try {

    if (value) localStorage.setItem(GC_TOKEN_KEY, value);

    else localStorage.removeItem(GC_TOKEN_KEY);

  } catch (_) { /* private mode: the field still works for this visit */ }

}

function gcCacheKey(site, range) {

  return `${GC_CACHE_PREFIX}${new URL(site.host).hostname}:${range}`;

}

function gcReadCache(site, range) {

  try {

    const saved = JSON.parse(localStorage.getItem(gcCacheKey(site, range)) || 'null');

    if (!saved || typeof saved.at !== 'number' || !saved.total || !saved.hits) return null;

    return saved;

  } catch (_) { return null; }

}

function gcWriteCache(site, range, total, hits, details) {

  try {

    localStorage.setItem(gcCacheKey(site, range), JSON.stringify({ at: Date.now(), total, hits, details }));

  } catch (_) { /* full or private: the live request still works */ }

}

function gcStart(range) {

  const date = new Date();

  if (range === 'today') date.setHours(0, 0, 0, 0);

  else date.setDate(date.getDate() - (range === 'month' ? 30 : 7));

  return date;

}

async function gcFetch(host, path) {

  const token = gcToken();

  if (!token) throw new Error('Add a GoatCounter API token first.');

  let response;

  for (let attempt = 0; ; attempt++) {

    try {

      response = await fetch(GC_PROXY, {

        method: 'POST',

        headers: { 'Content-Type': 'application/json', 'x-goatcounter-token': token },

        body: JSON.stringify({ host: new URL(host).hostname, path }),

      });

    } catch (_) {

      throw new Error('Could not reach the stats service. Check your connection and try again.');

    }

    // GoatCounter allows four requests a second. Back off rather than
    // dropping a whole section when the panel asks for several at once.
    if (response.status !== 429 || attempt >= 2) break;

    await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));

  }

  if (response.status === 401) throw new Error('Token not accepted - check it in GoatCounter under your username > API.');

  if (response.status === 403) throw new Error(`This token cannot read ${new URL(host).hostname}.`);

  if (!response.ok) {

    const detail = await response.json().catch(() => null);

    throw new Error(detail && detail.error ? detail.error : `Stats service answered ${response.status}.`);

  }

  return response.json();

}

/** Runs several stats requests one after another, staying under the rate limit. */
async function gcSeries(host, paths) {

  const out = [];

  for (const path of paths) out.push(await gcFetch(host, path));

  return out;

}

/** One small list of a GoatCounter breakdown (country, browser, referrer). */
function trafficDetail(title, rows) {

  const items = (Array.isArray(rows) ? rows : []).slice(0, 6).map((row) => `
    <div class="traffic__page">
      <span class="traffic__path">${escapeHtml(row.name || 'Unknown')}</span>
      <span class="traffic__count">${Number(row.count) || 0}</span>
    </div>`).join('');

  return `<div class="traffic__detail">
    <h4 class="traffic__detail-title">${escapeHtml(title)}</h4>
    ${items || '<p class="muted">Nothing in this range.</p>'}
  </div>`;

}

function renderTraffic(box, total, hits, details = {}, stamp = '') {

  const days = Array.isArray(total.stats) ? total.stats : [];

  const max = Math.max(1, ...days.map((day) => Number(day.daily) || 0));

  const bars = days.map((day) => {

    const count = Number(day.daily) || 0;

    const height = Math.max(3, Math.round((count / max) * 100));

    return `<span class="traffic__bar" style="height:${height}%" title="${escapeHtml(day.day || '')}: ${count}"></span>`;

  }).join('');

  const pages = (Array.isArray(hits.hits) ? hits.hits : []).map((hit) => `
    <div class="traffic__page">
      <span class="traffic__path" title="${escapeHtml(hit.path || '')}">${escapeHtml(hit.path || '/')}</span>
      <span class="traffic__count">${Number(hit.count) || 0}</span>
    </div>`).join('');

  box.innerHTML = `
    <div class="traffic__tiles">
      <div class="traffic__tile"><span class="traffic__num">${Number(total.total) || 0}</span><span class="traffic__label">Visits</span></div>
      <div class="traffic__tile"><span class="traffic__num">${Number(total.total_events) || 0}</span><span class="traffic__label">Events</span></div>
      <div class="traffic__tile"><span class="traffic__num">${Number(hits.total) || 0}</span><span class="traffic__label">Visits on listed pages</span></div>
    </div>
    ${bars ? `<div class="traffic__chart" aria-hidden="true">${bars}</div>` : ''}
    <h3 class="subhead">Top pages</h3>
    ${pages || '<p class="muted">No pageviews in this range.</p>'}
    <div class="traffic__details">
      ${trafficDetail('Countries', details.locations && details.locations.stats)}
      ${trafficDetail('Browsers', details.browsers && details.browsers.stats)}
      ${trafficDetail('Referrers', details.referrers && details.referrers.stats)}
    </div>
    ${stamp ? `<p class="traffic__stamp">${escapeHtml(stamp)}</p>` : ''}`;

}

async function loadTraffic() {

  $('#gc-token').value = gcToken();

  const boxes = GC_SITES.map((site) => $(site.box));

  if (!gcToken()) {

    boxes.forEach((box) => { box.innerHTML = '<p class="muted">Paste a token to load the stats.</p>'; });

    $('#gc-status').textContent = '';

    return;

  }

  const start = gcStart(gcRange).toISOString();

  const end = new Date().toISOString();

  const query = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`;

  $('#gc-status').textContent = 'Loading…';

  let loaded = 0;

  let shownSaved = 0;

  await Promise.all(GC_SITES.map(async (site) => {

    const box = $(site.box);

    const saved = gcReadCache(site, gcRange);

    if (saved) {

      // Show the last good numbers at once, then refresh them behind the
      // same view. A dead network no longer leaves the panel blank.
      renderTraffic(box, saved.total, saved.hits, saved.details || {}, `Saved ${new Date(saved.at).toLocaleString()}`);

      shownSaved++;

    } else {

      box.innerHTML = '<p class="muted">Loading…</p>';

    }

    try {

      const [total, hits, locations, browsers, referrers] = await gcSeries(site.host, [
        `/stats/total?${query}`,
        `/stats/hits?${query}&limit=8`,
        `/stats/locations?${query}&limit=6`,
        `/stats/browsers?${query}&limit=6`,
        `/stats/toprefs?${query}&limit=6`,
      ]);

      const details = { locations, browsers, referrers };

      gcWriteCache(site, gcRange, total, hits, details);

      renderTraffic(box, total, hits, details, `Updated ${new Date().toLocaleTimeString()}`);

      loaded++;

    } catch (err) {

      if (saved) {

        box.insertAdjacentHTML('beforeend', `<p class="traffic__stamp traffic__stamp--err">Could not refresh: ${escapeHtml(err.message)}</p>`);

      } else {

        box.innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;

      }

    }

  }));

  $('#gc-status').textContent = loaded
    ? `Updated ${new Date().toLocaleTimeString()}`
    : shownSaved ? 'Showing saved stats' : 'Could not load';

}

$('#gc-save').addEventListener('click', () => {

  gcSaveToken($('#gc-token').value.trim());

  loadTraffic();

});

$('#gc-token').addEventListener('keydown', (event) => {

  if (event.key !== 'Enter') return;

  event.preventDefault();

  $('#gc-save').click();

});

$('#gc-clear').addEventListener('click', () => {

  gcSaveToken('');

  $('#gc-token').value = '';

  loadTraffic();

});

document.querySelectorAll('#traffic-card [data-range]').forEach((button) => {

  button.classList.toggle('is-on', button.dataset.range === gcRange);

  button.addEventListener('click', () => {

    gcRange = button.dataset.range;

    try { localStorage.setItem(GC_RANGE_KEY, gcRange); } catch (_) { /* private mode */ }

    document.querySelectorAll('#traffic-card [data-range]').forEach((other) => {

      other.classList.toggle('is-on', other === button);

    });

    loadTraffic();

  });

});

// The token and range are already on this device: fill the field before the
// panel is opened, so it never looks like it was forgotten.
$('#gc-token').value = gcToken();

/* ------------------------------------------------------------------- boot */



(async function init() {

  status('Loading catalog…');

  try {

    // A hanging fetch must not leave the panel on "Loading…" forever.
    await Promise.race([
      Catalog.init({ preferCache: false }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('The catalog did not load - check your connection')), 20000)),
    ]);
    $('#s-delivery').value = Catalog.getSetting('delivery_percent') || '';
    $('#s-delivery-low').value = Catalog.getSetting('delivery_percent_low') || '';
    $('#s-delivery-threshold').value = Catalog.getSetting('delivery_threshold_paisa') || '';
    $('#s-voucher-title').value = Catalog.getSetting('voucher_title') || '';
    $('#s-voucher-code').value = Catalog.getSetting('voucher_code') || '';
    $('#s-voucher-description').value = Catalog.getSetting('voucher_description') || '';
    $('#s-voucher-terms').value = Catalog.getSetting('voucher_terms') || '';

    refresh();
    renderCollections();
    renderVendors();
    indexNote();
    status(Catalog.hasDraft() ? 'Loaded local draft' : 'Loaded published catalog', 'ok');
  } catch (err) {

    status(`Could not load: ${err.message}`, 'err');

    $('#product-list').innerHTML = `<p class="muted">${escapeHtml(err.message)}</p>`;

  }

})();


