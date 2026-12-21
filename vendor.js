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

  const hearted = Store.isVendorSaved(name);

  const heart = `
    <button class="vendor-heart${hearted ? ' vendor-heart--on' : ''}" type="button"
            data-vendor-heart="${Store.escapeHtml(name)}" aria-pressed="${hearted}"
            aria-label="${hearted ? 'Stop showing this seller first' : 'Show this seller first'}">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 20.3s-7.2-4.6-9.5-9.2A5.4 5.4 0 0 1 12 6.3a5.4 5.4 0 0 1 9.5 4.8C19.2 15.7 12 20.3 12 20.3Z"></path>
      </svg>
    </button>`;

  card.innerHTML = `
    ${media}
    <div class="vendor-card__body">
      <div class="vendor-card__top">
        <h1 class="vendor-card__name">${Store.escapeHtml(name)}</h1>
        ${heart}
      </div>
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

// The vendor heart is per browser: hearted vendors' products sort first.
document.addEventListener('click', (event) => {

  const button = event.target.closest('[data-vendor-heart]');

  if (!button) return;

  const on = Store.toggleSavedVendor(button.dataset.vendorHeart);

  button.classList.toggle('vendor-heart--on', on);

  button.setAttribute('aria-pressed', String(on));

  button.setAttribute('aria-label', on ? 'Stop showing this seller first' : 'Show this seller first');

});

initDrawer();
searchDialog();
Search.prefetch();
