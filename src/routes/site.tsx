import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import { REP_COOKIE, REP_DAYS, activeRep } from '../lib/team';
import { placeholderSvg } from '../lib/placeholder';
import {
  categoryCounts, correctQuery, facetCounts, featuredProducts, getProductBySlug, listCategories, listProducts, newestProducts,
  productImages, productVariants, relatedProducts,
} from '../lib/products';
import type { AppEnv, ProductRow } from '../lib/types';
import { clampInt, mediaUrl, parseMoney } from '../lib/util';
import { words } from '../lib/wording';
import { tr } from '../lib/i18n';
import { kindOf } from '../lib/kinds';
import { ensureListingsCurrent } from '../lib/listings';
import { llmsTxt, merchantFeed, productMarkdown, robotsTxt } from '../lib/aiseo';
import { AboutPage, MessagePage } from '../views/site/about';
import { HomePage } from '../views/site/home';
import { ProductPage } from '../views/site/product';
import { ProductsPage } from '../views/site/products';

export const site = new Hono<AppEnv>();

const publishedCount = (db: D1Database) => db.prepare('SELECT COUNT(*) AS n FROM products WHERE published = 1').first<{ n: number }>();

site.get('/', async (c) => {
  const s = c.get('settings');
  const db = c.env.DB;
  const [featured, latest, categories, total] = await Promise.all([
    featuredProducts(db, 10),
    newestProducts(db, 8, true),
    listCategories(db),
    publishedCount(db),
  ]);
  return c.html(<HomePage s={s} featured={featured} latest={latest} categories={categories} total={total?.n ?? 0} canonical={`${new URL(c.req.url).origin}/`} />);
});

site.get('/products', async (c) => {
  const s = c.get('settings');
  const db = c.env.DB;
  const url = new URL(c.req.url);
  let q = (c.req.query('q') ?? '').trim().slice(0, 100);
  const categories = await listCategories(db);
  const category = categories.find((x) => x.slug === c.req.query('category')) ?? null;
  const minCents = parseMoney(c.req.query('min'));
  const maxCents = parseMoney(c.req.query('max'));
  const inStock = c.req.query('stock') === '1';
  await ensureListingsCurrent(db, s);
  // Detail filters of the type shown: the category's, else the store's usual type ("?make=toyota&year=2021").
  const kind = kindOf({ kind: '', category_kind: category?.kind }, s.defaultKind);
  const facetFields = kind.fields.filter((f) => f.facet);
  const facets: Record<string, string> = {};
  for (const f of facetFields) {
    const v = (c.req.query(f.key) ?? '').trim().toLowerCase().slice(0, 60);
    if (v) facets[f.key] = v;
  }
  const pageSize = clampInt(c.env.PAGE_SIZE, 6, 96, 24);
  const page = clampInt(c.req.query('page'), 1, 10_000, 1);
  const opts = { q, categoryId: category?.id, sort: c.req.query('sort'), page, pageSize, minCents, maxCents, inStock, facets };
  let result = await listProducts(db, opts);

  // Nothing found: try correcting typos ("vaze" -> "vase") and say so.
  let correctedFrom: string | null = null;
  if (q && result.total === 0) {
    const fixed = await correctQuery(db, q);
    if (fixed) {
      const retry = await listProducts(db, { ...opts, q: fixed });
      if (retry.total > 0) {
        correctedFrom = q;
        q = fixed;
        result = retry;
      }
    }
  }
  if (page > result.pages && result.total > 0) {
    url.searchParams.set('page', String(result.pages));
    return c.redirect(url.pathname + url.search);
  }
  const [counts, facetValues] = await Promise.all([categoryCounts(db, { ...opts, q }), facetCounts(db, { ...opts, q }, facetFields.map((f) => f.key))]);
  return c.html(
    <ProductsPage
      s={s} url={url} q={q} correctedFrom={correctedFrom} category={category} categories={categories} counts={counts}
      filters={{ min: c.req.query('min') ?? '', max: c.req.query('max') ?? '', inStock, facets }}
      kind={kind} facetValues={facetValues}
      result={result} focus={c.req.query('focus') === 'search'}
    />,
  );
});

// Each listing as Markdown, for AI assistants (linked from the page with rel="alternate").
site.get('/p/:file{.+\\.md}', async (c) => {
  const s = c.get('settings');
  if (s.seo.ai === 'none') return c.notFound();
  const p = await getProductBySlug(c.env.DB, c.req.param('file').replace(/\.md$/, ''));
  if (!p) return c.notFound();
  const variants = await productVariants(c.env.DB, p.id);
  const origin = new URL(c.req.url).origin;
  return c.body(productMarkdown(s, p, variants, `${origin}${s.ui?.base ?? ''}/p/${p.slug}`), 200, {
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': 'public, max-age=600',
    'X-Robots-Tag': 'noindex',
  });
});

site.get('/p/:slug', async (c) => {
  const s = c.get('settings');
  const p = await getProductBySlug(c.env.DB, c.req.param('slug'));
  if (!p) return c.html(<MessagePage s={s} code={404} title={tr(s)('This {one} is no longer listed', words(s))} text={tr(s)('It may have been sold or renamed. Have a look at what else is available.')} />, 404);
  const [images, variants, related] = await Promise.all([
    productImages(c.env.DB, p.id),
    productVariants(c.env.DB, p.id),
    relatedProducts(c.env.DB, p, 4),
  ]);
  const url = `${new URL(c.req.url).origin}/p/${p.slug}`;
  c.set('viewedProduct', p.id);
  const selectedId = Number(c.req.query('v')) || null;
  return c.html(<ProductPage s={s} p={p} images={images} variants={variants} selectedId={selectedId} related={related} url={url} />);
});

site.get('/about', async (c) => {
  const s = c.get('settings');
  const [categories, total] = await Promise.all([listCategories(c.env.DB), publishedCount(c.env.DB)]);
  return c.html(<AboutPage s={s} categories={categories} total={total?.n ?? 0} canonical={`${new URL(c.req.url).origin}/about`} />);
});

site.get('/offline', (c) => {
  const s = c.get('settings');
  const t = tr(s);
  return c.html(<MessagePage s={s} title={t('You are offline')} text={t('Pages you have opened before still work. Reconnect to see the latest {many} and prices.', words(s))} />);
});

site.get('/manifest.webmanifest', (c) => {
  const s = c.get('settings');
  const icons = s.icon512Key
    ? [
        { src: mediaUrl(s.icon192Key), sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: mediaUrl(s.icon512Key), sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: mediaUrl(s.icon512Key), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ]
    : [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ];
  const manifest = {
    id: '/',
    name: s.storeName,
    short_name: s.storeName.length > 12 ? s.storeName.split(/\s+/)[0].slice(0, 12) : s.storeName,
    description: s.tagline,
    start_url: '/?source=pwa',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#F3F5F3',
    theme_color: s.themeColor,
    categories: ['shopping'],
    icons,
    shortcuts: [
      { name: tr(s)('Browse {many}', words(s)), url: '/products', icons: [{ src: icons[0].src, sizes: '192x192' }] },
      { name: tr(s)('Search'), url: '/products?focus=search', icons: [{ src: icons[0].src, sizes: '192x192' }] },
    ],
  };
  return c.body(JSON.stringify(manifest), 200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
});

// Uploaded images from R2. Keys contain a random id, so they can be cached forever.
site.get('/media/*', async (c) => {
  const key = c.req.path.slice('/media/'.length);
  // Serve from Cloudflare's edge cache when possible: every R2 read counts towards the free 10 million a month.
  const cache = (caches as unknown as { default: Cache }).default;
  const cacheKey = new Request(new URL(c.req.path, c.req.url).toString());
  const hit = await cache.match(cacheKey).catch(() => undefined);
  if (hit) {
    if (c.req.header('if-none-match') && c.req.header('if-none-match') === hit.headers.get('etag')) return new Response(null, { status: 304, headers: hit.headers });
    return hit;
  }
  const obj = await c.env.MEDIA.get(key);
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (c.req.header('if-none-match') === obj.httpEtag) return new Response(null, { status: 304, headers });
  const res = new Response(obj.body, { headers });
  c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
  return res;
});

site.get('/ph/:file', (c) => {
  const seed = c.req.param('file').replace(/\.svg$/, '').slice(0, 40);
  return c.body(placeholderSvg(seed), 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=604800' });
});

/* ---------------- Search engines ---------------- */

const SITEMAP_CHUNK = 5000;
const xml = (body: string) =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?>\n${body}`, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A salesperson's link (template 1.8): remembers them on this phone for 30 days, then opens the home page.
site.get('/s/:code{[a-z0-9-]{1,40}}', async (c) => {
  const s = c.get('settings');
  const rep = await activeRep(c.env, s, c.req.param('code'));
  if (rep) setCookie(c, REP_COOKIE, rep.code, { path: '/', maxAge: REP_DAYS * 86400, sameSite: 'Lax', httpOnly: true, secure: new URL(c.req.url).protocol === 'https:' });
  c.header('X-Robots-Tag', 'noindex');
  return c.redirect(`${s.ui?.base ?? ''}/`, 302);
});

site.get('/robots.txt', (c) => c.text(robotsTxt(c.get('settings'), new URL(c.req.url).origin), 200, { 'Cache-Control': 'public, max-age=3600' }));

// A summary of the store for AI assistants (https://llmstxt.org).
site.get('/llms.txt', async (c) => {
  const s = c.get('settings');
  if (s.seo.ai === 'none') return c.notFound();
  const db = c.env.DB;
  const [categories, list] = await Promise.all([listCategories(db), listProducts(db, { page: 1, pageSize: 200, sort: 'newest' })]);
  return c.body(llmsTxt(s, new URL(c.req.url).origin, categories, list.items, list.total), 200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
    'X-Robots-Tag': 'noindex',
  });
});

// Google Merchant Center feed (free listings in Google Shopping), physical products with a price and a photo.
site.get('/feeds/products.xml', async (c) => {
  const s = c.get('settings');
  const { results } = await c.env.DB.prepare(
    `SELECT p.*, c.name AS category_name, c.kind AS category_kind,
       (SELECT group_concat(key, char(10)) FROM (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 10)) AS images
     FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.published = 1 ORDER BY p.id LIMIT 5000`,
  ).all<ProductRow & { images: string }>();
  return new Response(merchantFeed(s, new URL(c.req.url).origin, results), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
});

// IndexNow ownership check: the key file at the site root.
site.get('/:file{[a-f0-9]{32}\\.txt}', (c) => {
  const key = c.get('settings').seo.indexNowKey;
  if (!key || c.req.param('file') !== `${key}.txt`) return c.notFound();
  return c.text(key, 200, { 'Cache-Control': 'public, max-age=86400' });
});

site.get('/sitemap.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const n = (await publishedCount(c.env.DB))?.n ?? 0;
  const files = ['/sitemap-pages.xml', ...Array.from({ length: Math.max(1, Math.ceil(n / SITEMAP_CHUNK)) }, (_, i) => `/sitemap-products-${i + 1}.xml`)];
  return xml(`<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((f) => `  <sitemap><loc>${esc(origin + f)}</loc></sitemap>`).join('\n')}\n</sitemapindex>`);
});

site.get('/sitemap-pages.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const cats = await listCategories(c.env.DB);
  const urls = ['/', '/products', '/about', ...cats.filter((x) => (x.count ?? 0) > 0).map((x) => `/products?category=${encodeURIComponent(x.slug)}`)];
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(origin + u)}</loc></url>`).join('\n')}\n</urlset>`);
});

site.get('/:file{sitemap-products-[0-9]+\\.xml}', async (c) => {
  const origin = new URL(c.req.url).origin;
  const n = Number(c.req.param('file').replace(/\D/g, ''));
  const { results } = await c.env.DB.prepare(
    `SELECT slug, updated_at,
       (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
     FROM products p WHERE published = 1 ORDER BY id LIMIT ? OFFSET ?`,
  )
    .bind(SITEMAP_CHUNK, (n - 1) * SITEMAP_CHUNK)
    .all<{ slug: string; updated_at: string; image_key: string | null }>();
  if (!results.length && n > 1) return c.notFound();
  const body = results
    .map((r) => {
      const img = r.image_key && !r.image_key.startsWith('ph:') ? `<image:image><image:loc>${esc(origin + mediaUrl(r.image_key))}</image:loc></image:image>` : '';
      return `  <url><loc>${esc(`${origin}/p/${r.slug}`)}</loc><lastmod>${r.updated_at.slice(0, 10)}</lastmod>${img}</url>`;
    })
    .join('\n');
  return xml(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${body}\n</urlset>`);
});
