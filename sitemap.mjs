/* ==========================================================================
   Sitemap generator (zero dependencies, Node standard library only).

   Writes sitemap.xml for search engines: the public static pages plus one
   URL per product (product.html?slug=...) read from the committed catalog.
   The `saved` page and `admin.html` are intentionally excluded, and
   `robots.txt` keeps `/src/` out of the index.

   Usage:  node sitemap.mjs
   Run after `node build.mjs` and after any catalog change (once catalog.json
   has been regenerated + committed). Canonical base comes from
   build.config.json `siteUrl`.
   ========================================================================== */

import { readFileSync, writeFileSync } from 'node:fs';

const rawConfig = readFileSync('build.config.json', 'utf8').replace(/^\uFEFF/, '');
const config = JSON.parse(rawConfig);
const SITE_URL = (config.siteUrl || '').replace(/\/+$/, '');
if (!SITE_URL) throw new Error('build.config.json needs siteUrl for sitemap URLs');

const catalog = JSON.parse(readFileSync('catalog.json', 'utf8').replace(/^\uFEFF/, ''));
const products = Array.isArray(catalog.products) ? catalog.products : [];

// Public, indexable pages. `saved.html` (on-device) and `admin.html` excluded.
const STATIC_PAGES = [
  '', // home
  'shop.html',
  'collections.html',
  'journal.html',
  'about.html',
];

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function urlEntry(loc, lastmod) {
  const lm = lastmod ? `\n    <lastmod>${xmlEscape(lastmod)}</lastmod>` : '';
  return `  <url>\n    <loc>${xmlEscape(loc)}</loc>${lm}\n  </url>`;
}

const generatedAt = typeof catalog.generated_at === 'string' ? catalog.generated_at.slice(0, 10) : undefined;

const urls = [];

for (const page of STATIC_PAGES) {
  urls.push(urlEntry(SITE_URL + '/' + page));
}

for (const product of products) {
  if (!product || !product.slug) continue;
  const loc = `${SITE_URL}/product.html?slug=${encodeURIComponent(product.slug)}`;
  urls.push(urlEntry(loc, generatedAt));
}

const xml =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.join('\n') +
  '\n</urlset>\n';

writeFileSync('sitemap.xml', xml, 'utf8');
console.log(`sitemap.xml written: ${STATIC_PAGES.length} static + ${products.length} product URLs`);
