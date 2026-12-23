/* ==========================================================================
   Alex Store - Vendor page
   One vendor's profile card and every product tagged with their name.
   The profile is optional: without a `vendors` row the page still works from
   the products that carry the name.
   ========================================================================== */

/** The badge glyph for a vendor's profile link. */
function socialIcon(platform) {
  if (platform === 'TikTok') {
    // The same single music note the app uses for TikTok.
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6Z"></path></svg>`;
  }
  if (platform === 'Portfolio') {
    return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2"></rect><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"></path><path d="M3 12h18"></path></svg>`;
  }
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="M3 12h18"></path><path d="M12 3a15 15 0 0 1 0 18a15 15 0 0 1 0-18Z"></path></svg>`;
}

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
    ? `<a class="btn btn-solid" href="${Store.escapeHtml(Store.vendorContactLink(vendor))}" target="_blank" rel="noopener">Contact on WhatsApp</a>`
    : '';

  // A vendor's public links, if set: never the raw URL, just the platform
  // and handle in a tappable pill beside the contact button.
  const links = vendor
    ? [vendor.link_url, vendor.portfolio_url].map(Store.vendorLinkMeta).filter(Boolean)
    : [];
  const social = links.map((item) => `
      <a class="vendor-card__social" href="${Store.escapeHtml(item.url)}" target="_blank" rel="noopener"
          aria-label="${Store.escapeHtml(`${name} on ${item.platform}${item.handle ? ` (${item.handle})` : ''}`)}">
        <span class="vendor-card__social-badge" aria-hidden="true">
          ${socialIcon(item.platform)}
        </span>
        <span class="vendor-card__social-copy">
          <span class="vendor-card__social-platform">${Store.escapeHtml(item.platform)}</span>
          ${item.handle ? `<span class="vendor-card__social-handle">${Store.escapeHtml(item.handle)}</span>` : ''}
        </span>
        <svg class="vendor-card__social-go" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"></path><path d="M8 7h9v9"></path></svg>
      </a>`).join('');

  const actions = whatsapp || social
    ? `<div class="vendor-card__actions">${whatsapp}${social}</div>`
    : '';

  // A check mark is a claim, so only the two tiers the admin can set render.
  const check = vendor && (vendor.verified === 'gold' || vendor.verified === 'blue')
    ? `<span class="vendor-check vendor-check--${vendor.verified}" role="img"
             aria-label="${vendor.verified === 'gold' ? 'Gold verified' : 'Verified'}">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="currentColor"></circle>
          <path d="m7.5 12 3 3 6-6" fill="none" stroke="#fff" stroke-width="2"
                stroke-linecap="round" stroke-linejoin="round"></path>
        </svg>
      </span>`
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
        <h1 class="vendor-card__name">${Store.escapeHtml(name)}${check}</h1>
        ${heart}
      </div>
      <div class="vendor-card__meta">${Store.escapeHtml(stats)}</div>
      ${vendor && vendor.description ? `<p class="vendor-card__desc">${Store.escapeHtml(vendor.description)}</p>` : ''}
      ${actions}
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
