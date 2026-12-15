// Listing location (template 1.11) end-to-end checks. Start the store on a fresh seeded DB (as for
// screenshots.cjs), then: node scripts/location.cjs [section…]. Sections run in order and build on each other.
const { chromium } = require('playwright');
const { execSync } = require('child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token-123';
const OWNER = { email: 'owner@example.com', password: 'demo-password-123' };
const log = (...a) => console.log(...a);
const ok = (c, m) => { if (!c) { console.error('ASSERTION FAILED:', m); process.exitCode = 1; } else log('  ok -', m); };
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const rows = (q) => JSON.parse(sql(q))[0].results;
const esc = (s) => s.replace(/'/g, "''");
async function post(page, path, form) {
  return page.request.post(BASE + path, { form, headers: { origin: BASE }, maxRedirects: 0 });
}
const searchSlugs = async (page, q, path = '/products') => {
  await page.goto(`${BASE}${path}?q=${encodeURIComponent(q)}`);
  return page.$$eval('.grid a.card[href*="/p/"], .grid .card a[href*="/p/"]', (as) => [...new Set(as.map((a) => a.getAttribute('href').split('/p/')[1].split('?')[0]))]);
};

const sections = {};
const state = {};

sections.data = async (browser) => {
  log('# Location columns and search');
  const two = rows('SELECT id, slug FROM products WHERE published = 1 ORDER BY id LIMIT 2');
  state.kb = two[0];
  state.gt = two[1];
  sql(`UPDATE products SET state = 'kel', town = 'Kota Bharu', place_text = 'Kota Bharu Kelantan' WHERE id = ${two[0].id}`);
  sql(`UPDATE products SET state = 'png', town = 'Georgetown', place_text = 'Georgetown Penang Pulau Pinang' WHERE id = ${two[1].id}`);
  const p = await (await browser.newContext()).newPage();
  ok((await searchSlugs(p, 'kota bharu')).includes(two[0].slug), 'Searching a town finds the listing there');
  const pp = await searchSlugs(p, 'pulau pinang');
  ok(pp.includes(two[1].slug) && !pp.includes(two[0].slug), 'Searching a state in Malay finds the listing there');
  // Back to no place of their own; later sections set places through the admin.
  sql(`UPDATE products SET state = '', town = '', place_text = '' WHERE id IN (${two[0].id}, ${two[1].id})`);
  await p.context().close();
};

sections.owner = async (browser) => {
  log('# Owner: listing form and bulk');
  const ctx = await browser.newContext();
  const o = await ctx.newPage();
  await o.goto(BASE + '/admin/setup');
  if (o.url().endsWith('/admin/setup')) {
    await o.fill('input[name=token]', SETUP_TOKEN);
    await o.fill('input[name=email]', OWNER.email);
    await o.fill('input[name=password]', OWNER.password);
    await Promise.all([o.waitForLoadState('networkidle'), o.click('form button[type=submit]')]);
    await post(o, '/admin/guide/done', {});
  }
  state.owner = o;
  // The store is in Kota Bharu, Kelantan (Search & AI).
  sql(`UPDATE settings SET value = json_set(value, '$.seo.city', 'Kota Bharu', '$.seo.region', 'Kelantan', '$.seo.country', 'MY') WHERE key = 'store'`);
  const ids = rows('SELECT id, slug FROM products WHERE published = 1 ORDER BY id LIMIT 5');
  state.ids = ids;
  const save = async (id, f) => {
    await o.goto(`${BASE}/admin/products/${id}`);
    if (f.state !== undefined) await o.selectOption('select[name=state]', f.state);
    for (const k of ['town', 'address', 'map_url']) if (f[k] !== undefined) await o.fill(`input[name=${k}]`, f[k]);
    await Promise.all([o.waitForLoadState('networkidle'), o.click('.form-product button.btn-brand[type=submit]')]);
  };
  const loc = (id) => rows(`SELECT state, town, address, map_url, place_text FROM products WHERE id = ${id}`)[0];

  await o.goto(`${BASE}/admin/products/${ids[0].id}`);
  ok((await o.textContent('select[name=state] option:first-child')).includes('Kota Bharu, Kelantan'), 'State starts on "Same as the store (Kota Bharu, Kelantan)"');
  await save(ids[0].id, { state: 'png', town: 'Georgetown', address: '1 Lebuh <b>Pantai</b>', map_url: 'https://maps.app.goo.gl/abc' });
  let l = loc(ids[0].id);
  ok(l.state === 'png' && l.town === 'Georgetown' && l.address === '1 Lebuh <b>Pantai</b>' && l.map_url === 'https://maps.app.goo.gl/abc', 'Saved state, town, address and map link');
  ok(l.place_text.includes('Pulau Pinang') && l.place_text.includes('Penang'), 'Search text has both state names');
  await save(ids[1].id, { state: '', town: 'Kota Bharu' });
  ok(loc(ids[1].id).state === 'kel', 'A town with "Same as the store" gets the store\'s state');
  await save(ids[2].id, { map_url: 'javascript:alert(1)', town: 'Ipoh' });
  ok((await o.textContent('.alert-err')).includes('https://') && loc(ids[2].id).town === '', 'A map link that is not https is refused, nothing saved');
  // Bulk: two listings to Johor Bahru.
  const r = await o.request.post(BASE + '/admin/products/bulk', { multipart: { action: 'location', state: 'jhr', town: 'Johor Bahru', ids: String(ids[3].id) }, headers: { origin: BASE }, maxRedirects: 0 });
  const r2 = await post(o, '/admin/products/bulk', { action: 'location', state: 'jhr', town: 'Johor Bahru', ids: String(ids[4].id) });
  ok(r.status() === 302 && r2.status() === 302 && loc(ids[3].id).town === 'Johor Bahru' && loc(ids[4].id).state === 'jhr' && loc(ids[4].id).place_text.includes('Johor'), 'Bulk "Set location" sets state and town');
  await o.goto(`${BASE}/admin/products`);
  ok((await o.$$eval('select[data-bulk-action] option', (os) => os.map((x) => x.value))).includes('location'), 'Bulk menu has "Set location…"');
  await o.goto(`${BASE}/admin/products/${ids[2].id}`);
  const towns = await o.$$eval('datalist#towns option', (os) => os.map((x) => x.value));
  ok(['Georgetown', 'Johor Bahru', 'Kota Bharu'].every((t) => towns.includes(t)), 'Town suggests the towns already used: ' + towns.join(', '));
};

(async () => {
  const browser = await chromium.launch();
  const only = process.argv.slice(2);
  try {
    for (const [name, fn] of Object.entries(sections)) if (!only.length || only.includes(name)) await fn(browser);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  log(process.exitCode ? 'Some checks FAILED' : 'All location checks passed');
})();
