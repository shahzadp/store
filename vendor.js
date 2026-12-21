/* ==========================================================================
   Alex Store - Vendor page
   One vendor's profile card and every product tagged with their name.
   The profile is optional: without a `vendors` row the page still works from
   the products that carry the name.
   ========================================================================== */

async function start() {
  await Store.init();

  const requested = (new URLSearchParams(window.location.search).get('name') || '').trim();
  const card = document.getElementById('vendor-card');
  const box = document.getElementById('products');
  const crumb = document.getElementById('vendor-crumb');

  const vendor = requested
    ? Catalog.listVendors().find((v) => v.name.toLowerCase() === requested.toLowerCase())
    : null;

  const name = vendor ? vendor.name : requested;

  const products = name
    ? Catalog.listProducts().filter((p) => (p.vendor || '').toLowerCase() === name.toLowerCase())
    : [];

  crumb.textContent = name || 'Vendor';
  card.setAttribute('aria-busy', 'false');
  box.setAttribute('aria-busy', 'false');

  if (!name) {
    card.innerHTML = '<p class="catalog-status">Pick a vendor from a product page or the shop.</p>';
    box.innerHTML = '';
    document.getElementById('count').textContent = '';
    return;
  }

  document.title = `${name} — ${document.title}`;

  // Trust card: the vendor's image (or initial), who they are, what they
  // carry, and how to reach them.
  const media = vendor && vendor.image_url
    ? `<img class="vendor-card__img" src="${Store.escapeHtml(vendor.image_url)}" alt="${Store.escapeHtml(name)}">`
    : `<div class="vendor-card__img vendor-card__img--initial" aria-hidden="true">${Store.escapeHtml(name.charAt(0).toUpperCase())}</div>`;

  // No category here: a vendor can sell across categories, and listing them
  // would turn this card into a taxonomy that has to be maintained.
  const stats = `${products.length} ${products.length === 1 ? 'product' : 'products'}`;

  const whatsapp = vendor && vendor.whatsapp
    ? `<a class="btn btn-solid" href="https://wa.me/${encodeURIComponent(vendor.whatsapp)}" target="_blank" rel="noopener">Contact on WhatsApp</a>`
    : '';

  card.innerHTML = `
    ${media}
    <div class="vendor-card__body">
      <h1 class="vendor-card__name">${Store.escapeHtml(name)}</h1>
      <div class="vendor-card__meta">${Store.escapeHtml(stats)}</div>
      ${vendor && vendor.description ? `<p class="vendor-card__desc">${Store.escapeHtml(vendor.description)}</p>` : ''}
      ${whatsapp}
    </div>`;

  box.innerHTML = products.length
    ? products.map(Store.productCard).join('')
    : '<li class="catalog-status">No products from this vendor yet.</li>';

  const noun = products.length === 1 ? 'item' : 'items';
  document.getElementById('count').textContent = `${products.length} ${noun}`;
}

start().catch((err) => {
  console.error('Vendor failed to load:', err);
  const card = document.getElementById('vendor-card');
  card.setAttribute('aria-busy', 'false');
  card.innerHTML = `<p class="catalog-status">Catalog unavailable: ${Store.escapeHtml(err.message)}</p>`;
});

initDrawer();
searchDialog();
Search.prefetch();
