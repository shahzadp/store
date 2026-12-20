/* ==========================================================================
   Alex Store — single product
   Reads ?slug= and renders that product's details. The URL is the canonical,
   shareable address: pasting it anywhere loads the same product.
   ========================================================================== */

const view = document.getElementById('product-view');
const crumbs = document.getElementById('crumbs');

function currentSlug() {
  return new URLSearchParams(window.location.search).get('slug');
}

/**
 * Keeps the document metadata in step with the product so that a pasted
 * link previews sensibly in WhatsApp, Slack or a browser tab. og:* tags are
 * created on demand — the static HTML only carries the generic pair.
 */
function syncMeta(product) {
  const price = Store.formatPrice(product.price_cents);
  const summary = [product.name, product.category, price, product.description]
    .filter(Boolean)
    .join(' — ');

  const url = Store.shareUrl(product);

  document.title = `${product.name} — ${Store.formatPrice(product.price_cents)} · Alex Store`;

  // og:* / twitter:* tags are created on demand; the static HTML only ships a
  // generic default.
  const setMeta = (attr, key, content) => {
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);

    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, key);
      document.head.appendChild(el);
    }

    el.setAttribute('content', content);
  };

  // Keep the canonical link pointing at this product's clean shareable URL,
  // stripping any tracking/query noise. Created if absent.
  let canonicalEl = document.head.querySelector('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement('link');
    canonicalEl.setAttribute('rel', 'canonical');
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.setAttribute('href', url);

  setMeta('name', 'description', summary);
  setMeta('name', 'robots', 'index,follow');
  setMeta('property', 'og:site_name', 'Alex Store');
  setMeta('property', 'og:title', product.name);
  setMeta('property', 'og:description', summary);
  setMeta('property', 'og:type', 'product');
  setMeta('property', 'og:url', url);
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', product.name);
  setMeta('name', 'twitter:description', summary);

  // Only advertise an image when the catalog actually has one; a placeholder
  // tint is not a URL and would produce a broken preview. The sitewide default
  // share image (og-default.png) stays in place otherwise.
  if (product.image_url) {
    const image = new URL(product.image_url, window.location.href).href;
    setMeta('property', 'og:image', image);
    setMeta('name', 'twitter:image', image);
  }

  syncProductJsonLd(product, url);
}

/**
 * schema.org Product + Offer as JSON-LD. Only verifiable catalog fields; no
 * ratings or reviews invented. `<` is escaped so a stray `</script>` in any
 * field can never break out of the block. CSP: inline non-executable JSON-LD is
 * not blocked by this site's strict script-src (verified in Chromium).
 */
function syncProductJsonLd(product, url) {
  const ID = 'product-jsonld';
  document.getElementById(ID)?.remove();

  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    url,
    sku: product.slug,
    category: product.category || undefined,
    description: product.description || undefined,
    image: product.image_url ? new URL(product.image_url, window.location.href).href : undefined,
    brand: { '@type': 'Brand', name: 'Alex Store' },
    offers: {
      '@type': 'Offer',
      url,
      price: (Number(product.price_cents) / 100).toFixed(2),
      priceCurrency: 'PKR',
      availability: product.in_stock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      seller: { '@type': 'Store', name: 'Alex Store' },
    },
  };

  const el = document.createElement('script');
  el.type = 'application/ld+json';
  el.id = ID;
  el.textContent = JSON.stringify(data, (k, v) => (v === undefined ? undefined : v)).replace(/</g, '\\u003c');
  document.head.appendChild(el);
}

function renderCrumbs(product) {
  crumbs.innerHTML = `
    <a href="./">Home</a>
    <span aria-hidden="true">&gt;</span>
    <a href="./shop.html">Products</a>
    ${product
      ? `<span aria-hidden="true">&gt;</span><span aria-current="page">${Store.escapeHtml(product.name)}</span>`
      : ''}`;
}

function renderNotFound() {
  renderCrumbs(null);
  // Unknown slug: don't let it be indexed, drop any product structured data,
  // reset the canonical to the bare product page, and give it an honest title.
  document.title = 'Product not found · Alex Store';
  let metaRobots = document.head.querySelector('meta[name="robots"]');
  if (!metaRobots) {
    metaRobots = document.createElement('meta');
    metaRobots.setAttribute('name', 'robots');
    document.head.appendChild(metaRobots);
  }
  metaRobots.setAttribute('content', 'noindex,follow');
  document.getElementById('product-jsonld')?.remove();
  const canonicalEl = document.head.querySelector('link[rel="canonical"]');
  if (canonicalEl) canonicalEl.setAttribute('href', new URL('./product.html', window.location.href).href);
  view.innerHTML = `
    <div class="product-detail product-detail--missing">
      <h1 class="product-detail__name">We couldn&rsquo;t find that product</h1>
      <p class="product-detail__desc">
        The link may be out of date, or the product may have been removed
        from the catalog.
      </p>
      <p><a class="btn btn-solid" href="./shop.html">Browse all products</a></p>
    </div>`;
}

function render(product) {
  // Remember the view for the "Recently viewed" row on the home page.
  Store.recordProductView(product.slug);

  const media = product.image_url
    ? `<img class="product-detail__img" src="${Store.escapeHtml(product.image_url)}" alt="${Store.escapeHtml(product.name)}">`
    : `<div class="product-detail__img placeholder" style="background:${Store.escapeHtml(product.tint || '#D9CCEA')}" aria-hidden="true"></div>`;

  const specs = Catalog.specPairs(product.specs);

  // Selectable add-ons (e.g. a cold drink with a size and a surcharge). The
  // choice — and any surcharge — is carried into the WhatsApp message and never
  // changes the price shown on the page. Nothing is ticked to begin with, so
  // the buyer opts in rather than out.
  const options = Catalog.optionPairs(product.options);

  const optionsBox = options.length
    ? `<fieldset class="product-options">
         <legend class="product-options__legend">Add-ons</legend>
         ${options
           .map(
             (option) => `
           <label class="option">
             <input type="checkbox"
                    data-option-key="${Store.escapeHtml(option.key)}"
                    data-option-label="${Store.escapeHtml(option.label)}"
                    data-option-desc="${Store.escapeHtml(option.desc || '')}"
                    data-option-price="${Number(option.price_cents) || 0}">
             <span class="option__label">${Store.escapeHtml(option.label)}</span>
             ${optionMeta(option)}
           </label>`,
           )
           .join('')}
       </fieldset>`
    : '';

  const specsBox = specs.length
    ? `<aside class="product-detail__box product-detail__box--specs" aria-labelledby="specs-heading">
         <h2 class="product-detail__box-title" id="specs-heading">Specifications</h2>
         <dl class="specs">
           ${specs
             .map(
               ([label, value]) => `
             <div class="specs__row">
               <dt class="specs__label">${Store.escapeHtml(label)}</dt>
               <dd class="specs__value">${Store.escapeHtml(value)}</dd>
             </div>`,
             )
             .join('')}
         </dl>
       </aside>`
    : '';

  // The long-form copy when there is any, otherwise the one-line description,
  // so the box is never empty on a product that has not been given details.
  //
  // `stripRefundPolicy` first, because catalog.json carries the policy note on
  // the end of every product's `details` — db.js appends it there for the app,
  // which has no other place to show it. The site renders it from the same
  // constant instead, as its own line below the copy, so a shopper does not
  // read the same sentence twice and the note is not buried in the prose.
  const full = Catalog.stripRefundPolicy(product.details || product.description);
  // The refund condition, and nothing more than this sentence: it is a line of
  // small print under the copy, not a second description. The rest of the
  // policy - the refund window, who pays the return, how refunds are paid - is
  // on the About page, which is where a shopper goes when they care. This is the
  // same sentence db.js's toJson() appends to `details` for the app.
  const policyNote = Catalog.REFUND_POLICY.note
    ? `
      <p class="product-detail__policy">${Store.escapeHtml(Catalog.REFUND_POLICY.note)}</p>`
    : '';
  const fullBox = `
    <section class="product-detail__box product-detail__box--full" aria-labelledby="full-heading">
      <h2 class="product-detail__box-title" id="full-heading">Full description</h2>
      <div class="product-detail__copy">
        ${
          full
            ? `<p>${Store.escapeHtml(full)}</p>`
            : '<p class="product-detail__desc--empty">No description for this product yet.</p>'
        }
      </div>${policyNote}
    </section>`;

  view.innerHTML = `
    <div class="product-detail">
      <div class="product-detail__main">
        <div class="product-detail__media">${media}</div>

        <div class="product-detail__body">
          <div class="cat">
            <a class="cat__link" href="./shop.html?category=${encodeURIComponent(product.category)}">${Store.escapeHtml(product.category)}</a>
            ${product.supplier ? `<span class="cat__dot" aria-hidden="true">·</span><a class="cat__link" href="./shop.html?supplier=${encodeURIComponent(product.supplier)}">${Store.escapeHtml(product.supplier)}</a>` : ''}
          </div>
          <h1 class="product-detail__name">${Store.escapeHtml(product.name)}</h1>

          <div class="product-detail__price">${Store.priceHtml(product.price_cents)}</div>

          ${optionsBox}

          <div class="product-detail__actions">
            <a class="btn btn-solid" id="buy-link" href="${Store.escapeHtml(Store.productLink(product))}"
               target="_blank" rel="noopener" ${product.in_stock ? '' : 'aria-disabled="true"'}>
              <span class="btn__label">${product.in_stock ? Store.highlightWhatsApp('Buy on WhatsApp') : 'Sold out'}</span><span class="btn__total" id="buy-total" hidden></span>
            </a>
            ${Store.shareButton(product, 'share--lg')}
          </div>
        </div>
      </div>

      ${specsBox}
      ${fullBox}
      <section class="related" id="related" hidden aria-label="You may also like">
        <h2 class="product-detail__box-title">You may also like</h2>
        <ul class="recent__row" id="related-row"></ul>
      </section>
    </div>`;

  renderCrumbs(product);
  syncMeta(product);
  wireOptions(product);
  renderRelated(product);
  wireBuyBar(product);
}

/**
 * The small print beside an add-on's name: its size and any surcharge, e.g.
 * "500ml · + Rs 100". Empty when the option carries neither, so a plain add-on
 * looks exactly as it did before.
 */
function optionMeta(option) {
  const parts = [];
  if (option.desc) parts.push(Store.escapeHtml(option.desc));
  const cents = Number(option.price_cents) || 0;
  if (cents > 0) parts.push(`+ ${Store.escapeHtml(Store.formatPrice(cents))}`);
  return parts.length ? `<span class="option__meta">${parts.join(' · ')}</span>` : '';
}

/**
 * "You may also like" — same category first, then the rest of the catalog,
 * capped at four. Every card is a real, in-catalog product; nothing here is
 * invented or merchandised beyond that. Padding to four means the row never
 * looks thin because one category is small.
 */
function renderRelated(product) {
  const section = view.querySelector('#related');
  const row = view.querySelector('#related-row');
  if (!section || !row) return;

  const others = Catalog.listProducts().filter((p) => p.slug !== product.slug);
  const sameCategory = others.filter((p) => p.category === product.category);
  const sameSet = new Set(sameCategory);
  const related = [
    ...sameCategory,
    ...others.filter((p) => !sameSet.has(p)),
  ].slice(0, 4);

  if (!related.length) return;

  row.innerHTML = related.map(Store.productCard).join('');
  section.removeAttribute('hidden');
}

/**
 * The sticky buy bar under small viewports. It appears only once the page's
 * own buy button has scrolled out of view, and its link mirrors the page's —
 * add-ons included — through the same sync in wireOptions().
 */
function wireBuyBar(product) {
  const bar = document.getElementById('buybar');
  const price = document.getElementById('buybar-price');
  if (!bar || !price) return;

  if (!product.in_stock) return; // the page's disabled control is the story

  price.textContent = Store.formatPrice(product.price_cents);

  // Mirror the page's buy link even before any add-on is touched.
  const pageLink = document.getElementById('buy-link');
  const barLink = document.getElementById('buybar-link');
  if (pageLink && barLink) barLink.href = pageLink.getAttribute('href') || '#';

  const anchor = view.querySelector('.product-detail__actions');
  if (!anchor || typeof IntersectionObserver === 'undefined') {
    bar.hidden = false;
    document.body.classList.add('buybar-visible');
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const past = !entry.isIntersecting;
      bar.hidden = !past;
      document.body.classList.toggle('buybar-visible', past);
    }
  });
  observer.observe(anchor);
}

/**
 * Keeps the buy link's WhatsApp message and its running total in step with
 * the add-ons. Only chosen options are named in the message; a chosen
 * surcharge is stated on its line. The button shows the total (base price plus
 * every ticked add-on) so the extra rupees are visible without adding them up
 * from the message - the price on the page stays the base price. The link
 * stays a real anchor whose href is merely updated, so middle-click and
 * copy-link still behave. The sticky buy bar's price and link are kept in step
 * too - it is the same action in a smaller box.
 */
function wireOptions(product) {
  const box = view.querySelector('.product-options');
  const link = view.querySelector('#buy-link');
  if (!box || !link) return;

  const barLink = document.getElementById('buybar-link');
  const totalLabel = document.getElementById('buy-total');

  const sync = () => {
    const selections = [...box.querySelectorAll('input[data-option-key]')].map((input) => ({
      label: input.dataset.optionLabel,
      on: input.checked,
      desc: input.dataset.optionDesc || '',
      price_cents: Number(input.dataset.optionPrice) || 0,
    }));
    link.href = Store.productLink(product, selections);
    if (barLink) barLink.href = link.href;

    if (!product.in_stock) return;

    const extra = selections.reduce((sum, s) => (s.on ? sum + s.price_cents : sum), 0);
    const total = Number(product.price_cents) + extra;
    if (totalLabel) {
      totalLabel.textContent = extra > 0 ? ` · ${Store.formatPrice(total)}` : '';
      totalLabel.hidden = extra === 0;
    }
    const barPrice = document.getElementById('buybar-price');
    if (barPrice) barPrice.textContent = Store.formatPrice(total);
  };

  box.addEventListener('change', sync);
  sync();
}

async function start() {
  await Store.init();

  const slug = currentSlug();
  const product = slug
    ? Catalog.listProducts().find((p) => p.slug === slug)
    : null;

  if (!product) renderNotFound();
  else render(product);

  Store.initShare();
}

start().catch((err) => {
  console.error('Product failed to load:', err);
  view.innerHTML = `<p class="catalog-status">Catalog unavailable: ${Store.escapeHtml(err.message)}</p>`;
});

initDrawer();
searchDialog();
Search.prefetch();