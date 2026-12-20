/* ==========================================================================
   Alex Store — All Products page
   Lists the entire catalog with category filters, straight from SQLite.
   ========================================================================== */

let allProducts = [];
let categories = [];
let vendors = [];
let activeCategory = 'All';
let activeVendor = '';
let activeSort = 'featured';

const SORTERS = {
  'featured': null, // catalog order
  'price-asc': (a, b) => a.price_cents - b.price_cents,
  'price-desc': (a, b) => b.price_cents - a.price_cents,
  'name': (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
};

function visibleProducts() {
  let filtered = [...allProducts];
  if (activeCategory !== 'All') {
    filtered = filtered.filter((p) => p.category === activeCategory);
  }
  if (activeVendor) {
    filtered = filtered.filter((p) => p.vendor === activeVendor);
  }

  const sorter = SORTERS[activeSort];
  return sorter ? filtered.sort(sorter) : filtered;
}

function render() {
  const list = document.getElementById('products');
  const visible = visibleProducts();

  list.setAttribute('aria-busy', 'false');
  list.innerHTML = visible.length
    ? visible.map(Store.productCard).join('')
    : '<li class="catalog-status">Nothing matches these filters yet.</li>';

  const noun = visible.length === 1 ? 'item' : 'items';
  document.getElementById('count').textContent =
    `${visible.length} ${noun}`;
}

/** Builds the category pills, alphabetically for a stable order. */
function renderFilters() {
  categories = ['All', ...[...new Set(allProducts.map((p) => p.category))].sort((a, b) => a.localeCompare(b))];
  const box = document.getElementById('filters');

  box.innerHTML = categories
    .map(
      (category) =>
        `<button class="filter" type="button" data-category="${Store.escapeHtml(category)}"
                 aria-pressed="${category === activeCategory}">${Store.escapeHtml(category)}</button>`,
    )
    .join('');

  // Vendor pills: only the vendors that actually have products, and the
  // whole row disappears when none does - an empty filter row is noise.
  vendors = [...new Set(allProducts.map((p) => p.vendor).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const vendorBox = document.getElementById('vendor-filters');
  vendorBox.hidden = vendors.length === 0;
  vendorBox.innerHTML = ['', ...vendors]
    .map(
      (vendor) =>
        `<button class="filter" type="button" data-vendor="${Store.escapeHtml(vendor)}"
                 aria-pressed="${vendor === activeVendor}">${vendor ? Store.escapeHtml(vendor) : 'All vendors'}</button>`,
    )
    .join('');
}

/** Honours ?category= so a Collections card can deep-link into a filter. */
function readCategoryFromUrl() {
  const requested = new URLSearchParams(window.location.search).get('category');
  if (!requested) return 'All';

  const match = allProducts.find((p) => p.category === requested);
  return match ? match.category : 'All';
}

/** Honours ?vendor= so a product's vendor tag can deep-link into a filter. */
function readVendorFromUrl() {
  const requested = new URLSearchParams(window.location.search).get('vendor');
  if (!requested) return '';
  return allProducts.some((p) => p.vendor === requested) ? requested : '';
}

/** Honours ?sort= so a sorted view can be shared or reloaded. */
function readSortFromUrl() {
  const requested = new URLSearchParams(window.location.search).get('sort');
  return Object.prototype.hasOwnProperty.call(SORTERS, requested)
    ? requested
    : 'featured';
}

function writeUrlParams() {
  // Keep the address bar honest so the view can be shared or reloaded.
  const url = new URL(window.location);
  if (activeCategory === 'All') url.searchParams.delete('category');
  else url.searchParams.set('category', activeCategory);
  if (activeVendor) url.searchParams.set('vendor', activeVendor);
  else url.searchParams.delete('vendor');
  if (activeSort === 'featured') url.searchParams.delete('sort');
  else url.searchParams.set('sort', activeSort);
  history.replaceState(null, '', url);
}

document.getElementById('filters').addEventListener('click', (event) => {
  const button = event.target.closest('.filter');
  if (!button) return;

  activeCategory = button.dataset.category;
  writeUrlParams();

  document.querySelectorAll('#filters .filter').forEach((el) => {
    el.setAttribute('aria-pressed', String(el.dataset.category === activeCategory));
  });
  render();
});

document.getElementById('vendor-filters').addEventListener('click', (event) => {
  const button = event.target.closest('.filter');
  if (!button) return;

  activeVendor = button.dataset.vendor || '';
  writeUrlParams();

  document.querySelectorAll('#vendor-filters .filter').forEach((el) => {
    el.setAttribute('aria-pressed', String((el.dataset.vendor || '') === activeVendor));
  });
  render();
});

document.getElementById('sort').addEventListener('change', (event) => {
  activeSort = event.target.value;
  writeUrlParams();
  render();
});

async function start() {
  await Store.init();

  allProducts = Catalog.listProducts();
  activeCategory = readCategoryFromUrl();
  activeVendor = readVendorFromUrl();
  activeSort = readSortFromUrl();
  document.getElementById('sort').value = activeSort;
  renderFilters();
  render();
  Store.initShare();
}

start().catch((err) => {
  console.error('Catalog failed to load:', err);
  const list = document.getElementById('products');
  list.setAttribute('aria-busy', 'false');
  list.innerHTML = `<li class="catalog-status">Catalog unavailable: ${Store.escapeHtml(err.message)}</li>`;
});

initDrawer();
searchDialog();
Search.prefetch();