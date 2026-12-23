/* ==========================================================================
   Alex Store — homepage
   Catalog rendering lives in common.js; the drawer lives in drawer.js.
   ========================================================================== */

initDrawer();
searchDialog();
Search.prefetch();

/** The vendor strip: two identical groups, so the marquee can loop seamlessly. */
function renderVendors() {
  const section = document.getElementById('vendor-section');
  const track = document.getElementById('vendor-track');
  if (!section || !track) return;

  const vendors = Catalog.listVendors();
  if (!vendors.length) return;

  const pill = (vendor) => {
    const name = Store.escapeHtml(vendor.name);
    const face = vendor.image_url
      ? `<img class="home-vendor__face" src="${Store.escapeHtml(vendor.image_url)}" alt="">`
      : `<span class="home-vendor__face home-vendor__face--initial" aria-hidden="true">${Store.escapeHtml((vendor.name || '?').charAt(0).toUpperCase())}</span>`;
    const check = vendor.verified === 'gold' || vendor.verified === 'blue'
      ? `<span class="home-vendor__check home-vendor__check--${vendor.verified}" role="img" aria-label="${vendor.verified === 'gold' ? 'Gold verified' : 'Verified'}">&#10003;</span>`
      : '';
    return `<a class="home-vendor" href="./vendor.html?name=${encodeURIComponent(vendor.name)}">${face}<span>${name}</span>${check}</a>`;
  };

  // Two identical groups make the -50% loop seamless. Repeat the vendors
  // inside each group when there are only a few, or the strip is narrower
  // than the screen and the loop shows a gap.
  const repeat = Math.max(1, Math.ceil(6 / vendors.length));
  const pills = Array.from({ length: repeat }, () => vendors.map(pill).join('')).join('');
  const group = `<div class="home-track__group">${pills}</div>`;
  track.innerHTML = group + group.replace('class="home-track__group"', 'class="home-track__group" aria-hidden="true"');
  // The clone is decoration; its links must not become a second tab stop.
  track.querySelectorAll('[aria-hidden="true"] a').forEach((a) => { a.tabIndex = -1; });
  section.removeAttribute('hidden');
}

async function start() {
  await Store.init();

  renderVendors();

  const list = document.getElementById('products');
  const products = Catalog.listProducts();
  // The home page is a shop window, not the whole shop: four picks, and the
  // shop page holds everything.
  const featured = products.slice(0, 4);

  list.setAttribute('aria-busy', 'false');
  list.innerHTML = featured.length
    ? featured.map(Store.productCard).join('')
    : '<li class="catalog-status">No products in the catalog yet.</li>';

  // Fresh arrival: the newest product row, not an editorial placeholder.
  const latest = Catalog.latestProduct();
  const season = document.getElementById('season-card');
  if (latest && season) {
    season.href = Store.productUrl(latest);
    const media = document.getElementById('season-media');
    if (media) {
      media.innerHTML = latest.image_url
        ? `<img src="${Store.escapeHtml(latest.image_url)}" alt="">`
        : `<span class="home-season__initial" aria-hidden="true">${Store.escapeHtml((latest.name || '?').charAt(0).toUpperCase())}</span>`;
    }
    const title = document.getElementById('season-title');
    if (title) title.textContent = latest.name;
    const price = document.getElementById('season-price');
    if (price) price.innerHTML = Store.priceHtml(latest.price_cents);
    const link = document.getElementById('season-link');
    if (link) link.textContent = 'View product \u203a';
  }


  // Recently viewed — only once the shopper has actually opened something.
  const recentSection = document.getElementById('recently');
  const recentRow = document.getElementById('recent-row');
  if (recentSection && recentRow) {
    const recent = Store.recentlyViewedProducts();
    if (recent.length) {
      recentRow.innerHTML = recent.map(Store.productCard).join('');
      recentSection.removeAttribute('hidden');
    }
  }

  // Collections are editorial and independent of the catalog.
  const strip = document.getElementById('home-collections');
  if (strip) {
    const collections = Catalog.listCollections();
    strip.setAttribute('aria-busy', 'false');
    strip.innerHTML = collections
      .slice(0, 3)
      .map(Store.collectionCard)
      .join('');
  }

  if (Catalog.hasDraft()) {
    console.info('Showing a local draft catalog — published catalog.sql is unchanged.');
  }

  Store.initShare();
}

start().catch((err) => {
  console.error('Catalog failed to load:', err);
  const list = document.getElementById('products');
  list.setAttribute('aria-busy', 'false');
  list.innerHTML = `<li class="catalog-status">Catalog unavailable: ${Store.escapeHtml(err.message)}</li>`;
});