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

sections.buyers = async (browser) => {
  log('# Buyers: listing page, cards, filters');
  const p = await (await browser.newContext()).newPage();
  sql("UPDATE products SET state = '', town = '', address = '', map_url = '', place_text = ''");
  // Saving Search & AI makes the site re-check its places (as any owner save does).
  await state.owner.goto(`${BASE}/admin/seo`);
  await Promise.all([state.owner.waitForLoadState('networkidle'), state.owner.click('form[action="/admin/seo"] button[type=submit]')]);
  const all = rows('SELECT id, slug FROM products WHERE published = 1 ORDER BY id');
  const [A, B, C] = all;
  // One shop in Kota Bharu: the place shows on listings, but no filter and no town on cards.
  await p.goto(`${BASE}/p/${A.slug}`);
  ok((await p.textContent('[data-place]')).includes('Kota Bharu, Kelantan'), 'One shop: a listing shows the store\'s place');
  await p.goto(`${BASE}/products`);
  ok(!(await p.$('select[name=state]')) && !(await p.$('.card-place')), 'One shop: no place filter, no town on cards');

  // A town with no state (as a CSV import can leave it); then places set through the admin, which also
  // makes the site check again whether listings are in several places.
  sql(`UPDATE products SET town = 'Ipoh', place_text = 'Ipoh' WHERE id = ${C.id}`);
  await post(state.owner, '/admin/products/bulk', { action: 'location', state: 'png', town: 'Georgetown', ids: String(A.id) });
  await post(state.owner, '/admin/products/bulk', { action: 'location', state: 'jhr', town: 'Johor Bahru', ids: String(B.id) });
  sql(`UPDATE products SET address = '1 Lebuh <b>Pantai</b>', map_url = 'https://maps.app.goo.gl/abc' WHERE id = ${A.id}`);
  const rest = all.length - 3;
  await p.goto(`${BASE}/products`);
  const states = await p.$$eval('select[name=state] option', (os) => os.map((o) => [o.value, o.textContent.trim()]));
  const st = Object.fromEntries(states);
  ok(st.png === 'Penang (1)' && st.jhr === 'Johor (1)' && st.kel === `Kelantan (${rest})`, 'State filter with counts, the store\'s listings under Kelantan: ' + JSON.stringify(st));
  const towns = await p.$$eval('select[name=town] option', (os) => os.map((o) => o.value));
  ok(['Georgetown', 'Johor Bahru', 'Ipoh', 'Kota Bharu'].every((t) => towns.includes(t)), 'Town filter lists every town, a town without a state included');
  await p.goto(`${BASE}/products?state=png`);
  let slugs = await p.$$eval('.grid a.card', (as) => as.map((a) => a.getAttribute('href').split('/p/')[1]));
  ok(slugs.length === 1 && slugs[0] === A.slug, '?state=png shows the Penang listing only');
  ok((await p.$$eval('select[name=town] option', (os) => os.map((o) => o.value).filter(Boolean))).join() === 'Georgetown', 'With a state chosen, the Town list is that state\'s');
  ok((await p.getAttribute('meta[name=robots]', 'content')).includes('noindex'), 'Filtered pages are not indexed');
  ok((await p.textContent('.grid a.card .card-place')).includes('Georgetown'), 'Cards show the town');
  await p.goto(`${BASE}/products?town=Ipoh`);
  slugs = await p.$$eval('.grid a.card', (as) => as.map((a) => a.getAttribute('href').split('/p/')[1]));
  ok(slugs.length === 1 && slugs[0] === C.slug, '?town=Ipoh finds the listing that has only a town');
  await p.goto(`${BASE}/products?state=kel`);
  ok((await p.$$('.grid a.card')).length === Math.min(rest, 24), '?state=kel shows the listings at the store');
  await p.goto(`${BASE}/ms/products?state=png`);
  ok((await p.textContent('select[name=state] option[value=png]')).startsWith('Pulau Pinang') && (await p.$$('.grid a.card')).length === 1, 'Malay page: "Pulau Pinang", same filter value');
  // Listing pages.
  await p.goto(`${BASE}/p/${A.slug}`);
  ok((await p.textContent('[data-place]')).includes('Georgetown, Penang'), 'A listing shows its own place');
  ok((await p.textContent('[data-place-address]')).includes('1 Lebuh <b>Pantai</b>') && !(await p.$('[data-place-address] b')), 'The street address shows, as text');
  ok((await p.getAttribute('[data-place] a[data-maps]', 'href')) === 'https://maps.app.goo.gl/abc', 'Open in Maps uses the owner\'s map link');
  await p.goto(`${BASE}/p/${B.slug}`);
  ok(!(await p.$('[data-place-address]')) && (await p.getAttribute('[data-place] a[data-maps]', 'href')).includes(encodeURIComponent('Johor Bahru, Johor, Malaysia')), 'Without a map link, Open in Maps searches the town; no address line');
  state.A = A; state.B = B; state.C = C;
  await p.context().close();
};

sections.seo = async (browser) => {
  log('# Search engines and AI assistants');
  const p = await (await browser.newContext()).newPage();
  const listingLd = async (slug) => {
    await p.goto(`${BASE}/p/${slug}`);
    const graphs = await p.$$eval('script[type="application/ld+json"]', (ss) => ss.map((s) => JSON.parse(s.textContent)));
    const nodes = graphs.flatMap((g) => g['@graph'] ?? [g]);
    return nodes.find((n) => String(n['@id'] ?? '').endsWith('#listing'));
  };
  const { A, B } = state;
  let n = await listingLd(A.slug);
  const at = n.offers.availableAtOrFrom;
  ok(at['@type'] === 'Place' && at.address.addressLocality === 'Georgetown' && at.address.addressRegion === 'Penang' && at.address.addressCountry === 'MY' && at.address.streetAddress === '1 Lebuh <b>Pantai</b>', 'A listing with its own place: offers.availableAtOrFrom with its address');
  ok(!('address' in n), 'No address property on the Product');
  n = await listingLd(B.slug);
  ok(n.offers.availableAtOrFrom.address.addressLocality === 'Johor Bahru' && !('streetAddress' in n.offers.availableAtOrFrom.address), 'Without a street address, no streetAddress');
  const D = rows("SELECT slug FROM products WHERE published = 1 AND state = '' AND town = '' AND price_cents IS NOT NULL ORDER BY id LIMIT 1")[0];
  n = await listingLd(D.slug);
  ok(String(n.offers.availableAtOrFrom['@id']).endsWith('/#store'), 'A listing at the store points at the store');
  const E = rows("SELECT id, slug FROM products WHERE published = 1 AND state = '' AND town = '' ORDER BY id DESC LIMIT 1")[0];
  sql(`UPDATE products SET kind = 'service', state = 'trg', town = 'Kuala Terengganu', place_text = 'Kuala Terengganu Terengganu' WHERE id = ${E.id}`);
  n = await listingLd(E.slug);
  ok(n['@type'] === 'Service' && n.areaServed && n.areaServed.address && n.areaServed.address.addressLocality === 'Kuala Terengganu', 'A service: areaServed is its place');
  const md = await (await p.request.get(`${BASE}/p/${A.slug}.md`)).text();
  ok(md.includes('- Location: Georgetown, Penang') && md.includes('1 Lebuh <b>Pantai</b>'), 'Markdown page has a Location line');
  const llms = await (await p.request.get(`${BASE}/llms.txt`)).text();
  ok(/Kuala Terengganu/.test(llms) || /Georgetown/.test(llms), 'llms.txt listing lines mention the town');
  await p.context().close();
};

sections.csv = async (browser) => {
  log('# CSV');
  const fs = require('fs');
  const path = require('path');
  const o = state.owner;
  const { A } = state;
  const csv = await (await o.request.get(BASE + '/admin/products/export.csv')).text();
  const head = csv.split('\n')[0].split(',');
  ok(['state', 'town', 'address', 'map_link'].every((c) => head.includes(c)), 'Export has state, town, address and map_link columns');
  // A row can span several lines (descriptions keep their line breaks): take the text from its slug to the next row's id.
  const at = csv.indexOf(`,${A.slug},`);
  const line = at >= 0 ? csv.slice(at, csv.indexOf('\n' + (A.id + 1) + ',', at) > 0 ? csv.indexOf('\n' + (A.id + 1) + ',', at) : at + 4000) : '';
  ok(line && line.includes('Penang') && line.includes('Georgetown') && line.includes('https://maps.app.goo.gl/abc'), 'A listing\'s place is exported (state by name)');
  const file = path.join(require('os').tmpdir(), 'loc-import.csv');
  fs.writeFileSync(file, [
    'title,price,category,state,town,address,map_link,details',
    'Rumah Teres Pulau,450000,Ceramics,Pulau Pinang,Bayan Lepas,,,',
    'Kereta Atlantis,30000,Ceramics,Atlantis,Somewhere,,,',
    'Bad map link,10,Ceramics,Johor,Muar,,javascript:alert(1),',
    'Rumah Lama,300000,Ceramics,,,,,"Lokasi: No 5, Jalan Sultan, 15000 Kota Bharu, Kelantan | Brand: Teak"',
    'Bandar sahaja,100,Ceramics,,Ipoh,,,',
    'Kedai sendiri,100,Ceramics,,Kota Bharu,,,',
  ].join('\n'));
  await o.goto(BASE + '/admin/import', { waitUntil: 'networkidle' });
  await o.setInputFiles('input[name=file]', file);
  await Promise.all([o.waitForNavigation(), o.click('.import-grid button[type=submit]')]);
  const preview = (await o.textContent('main')).replace(/\s+/g, ' ');
  ok(/4\s*new/.test(await o.textContent('.import-counts')) && preview.includes('Atlantis') && preview.includes('https://'), 'Unknown state and a bad map link are row problems: ' + (await o.textContent('.import-counts')).replace(/\s+/g, ' ').trim());
  await o.click('[data-import-start]');
  await o.waitForSelector('[data-import-result]:not([hidden])', { timeout: 30000 });
  const got = (title) => rows(`SELECT state, town, address, specs FROM products WHERE title = '${esc(title)}'`)[0];
  let r = got('Rumah Teres Pulau');
  ok(r && r.state === 'png' && r.town === 'Bayan Lepas', 'Imported "Pulau Pinang" as Penang');
  r = got('Rumah Lama');
  ok(r && r.state === 'kel' && r.town === 'Kota Bharu' && r.address === 'No 5, Jalan Sultan, 15000 Kota Bharu' && !r.specs.includes('Lokasi'), 'A "Lokasi" detail line goes into the location, not specifications');
  r = got('Bandar sahaja');
  ok(r && r.state === '' && r.town === 'Ipoh', 'A town without a state stays a town only');
  r = got('Kedai sendiri');
  ok(r && r.state === 'kel' && r.town === 'Kota Bharu', "A CSV town that is the store's own town gets the store's state");
  // A service's "Location" line is its Area covered, not its town.
  fs.writeFileSync(file, ['title,price,type,details', 'Servis aircond,80,service,"Location: Kota Bharu and nearby"'].join('\n'));
  await o.goto(BASE + '/admin/import', { waitUntil: 'networkidle' });
  await o.setInputFiles('input[name=file]', file);
  await Promise.all([o.waitForNavigation(), o.click('.import-grid button[type=submit]')]);
  await o.click('[data-import-start]');
  await o.waitForSelector('[data-import-result]:not([hidden])', { timeout: 30000 });
  const sv = rows("SELECT town, attrs FROM products WHERE title = 'Servis aircond'")[0];
  ok(sv && sv.town === '' && JSON.parse(sv.attrs).area === 'Kota Bharu and nearby', "A service's Location line stays its Area covered");

};

sections.upgrade = async () => {
  log('# Property listings: the old Location detail, once');
  const o = state.owner;
  sql("INSERT INTO categories (name, slug, sort, kind) VALUES ('Rumah', 'rumah-test', 99, 'property')");
  const cat = rows("SELECT id FROM categories WHERE slug = 'rumah-test'")[0].id;
  const shapes = { 'Rumah A': 'Kota Bharu', 'Rumah B': 'Kota Bharu, Kelantan', 'Rumah C': 'No 5, Jalan Sultan, 15000 Kota Bharu, Kelantan', 'Rumah D': 'Penang', 'Rumah E': 'Seremban, N. Sembilan' };
  let i = 0;
  for (const [title, loc] of Object.entries(shapes)) {
    sql(`INSERT INTO products (slug, title, category_id, attrs, specs, published) VALUES ('rumah-${++i}', '${title}', ${cat}, '${esc(JSON.stringify({ location: loc, bedrooms: '3' }))}', '[]', 1)`);
  }
  // One that already has a town of its own keeps it.
  sql(`INSERT INTO products (slug, title, category_id, attrs, specs, published, state, town) VALUES ('rumah-6', 'Rumah F', ${cat}, '${esc(JSON.stringify({ location: 'Ipoh, Perak' }))}', '[]', 1, 'sgr', 'Shah Alam')`);
  const ids = rows("SELECT id FROM products WHERE slug LIKE 'rumah-%'").map((r) => String(r.id));
  // Moving them into their category refreshes them, as a version upgrade does for every listing.
  for (const id of ids) await o.request.post(BASE + '/admin/products/bulk', { form: { action: 'category', category_id: String(cat), ids: id }, headers: { origin: BASE }, maxRedirects: 0 });
  const got = (t) => rows(`SELECT state, town, address, attrs, specs, place_text FROM products WHERE title = '${t}'`)[0];
  let r = got('Rumah A');
  ok(r.state === 'kel' && r.town === 'Kota Bharu' && r.address === '', '"Kota Bharu" (the store\'s own town) → town, with the store\'s state');
  r = got('Rumah B');
  ok(r.state === 'kel' && r.town === 'Kota Bharu' && r.address === '' && r.place_text.includes('Kelantan'), '"Kota Bharu, Kelantan" → state and town, searchable');
  r = got('Rumah C');
  ok(r.state === 'kel' && r.town === 'Kota Bharu' && r.address === 'No 5, Jalan Sultan, 15000 Kota Bharu', 'A full address → state, town and street address');
  r = got('Rumah D');
  ok(r.state === 'png' && r.town === '', '"Penang" → state');
  r = got('Rumah E');
  ok(r.state === 'nsn' && r.town === 'Seremban', '"Seremban, N. Sembilan" → Negeri Sembilan');
  ok(['Rumah A', 'Rumah B', 'Rumah C', 'Rumah D', 'Rumah E'].every((t) => { const x = got(t); return !('location' in JSON.parse(x.attrs)) && JSON.parse(x.attrs).bedrooms === '3' && !/Location|Lokasi/.test(x.specs); }), 'The old detail is gone from details and never becomes a specification; other details stay');
  r = got('Rumah F');
  ok(r.state === 'sgr' && r.town === 'Shah Alam' && !('location' in JSON.parse(r.attrs)), 'A listing with a place of its own keeps it');
  const before = JSON.stringify(rows("SELECT state, town, address, attrs, specs FROM products WHERE slug LIKE 'rumah-%' ORDER BY id"));
  for (const id of ids) await o.request.post(BASE + '/admin/products/bulk', { form: { action: 'category', category_id: String(cat), ids: id }, headers: { origin: BASE }, maxRedirects: 0 });
  ok(JSON.stringify(rows("SELECT state, town, address, attrs, specs FROM products WHERE slug LIKE 'rumah-%' ORDER BY id")) === before, 'Running again changes nothing');
  await o.goto(`${BASE}/admin/products/${ids[1]}`);
  ok(!(await o.$('[name$="_location"]')), 'The property form has no Location detail any more');
};

sections.review = async (browser) => {
  log('# Fixes from the review');
  const o = state.owner;
  const loc = (id) => rows(`SELECT state, town, address, map_url, place_text FROM products WHERE id = ${id}`)[0];
  const { A } = state;
  sql(`UPDATE products SET state = 'png', town = 'Georgetown', address = '1 Lebuh Pantai', map_url = 'https://maps.app.goo.gl/abc', place_text = 'Georgetown Penang Pulau Pinang' WHERE id = ${A.id}`);
  // Duplicate keeps the place.
  await post(o, `/admin/products/${A.id}/duplicate`, {});
  const copy = rows(`SELECT id FROM products WHERE id <> ${A.id} AND title LIKE (SELECT title FROM products WHERE id = ${A.id}) || '%' ORDER BY id DESC LIMIT 1`)[0];
  const c = loc(copy.id);
  ok(c.state === 'png' && c.town === 'Georgetown' && c.address === '1 Lebuh Pantai' && c.map_url === 'https://maps.app.goo.gl/abc', 'Duplicate keeps the place');
  // Bulk Set location clears the old street address and map link.
  await post(o, '/admin/products/bulk', { action: 'location', state: 'jhr', town: 'Muar', ids: String(copy.id) });
  const b = loc(copy.id);
  ok(b.state === 'jhr' && b.town === 'Muar' && b.address === '' && b.map_url === '', 'Bulk Set location clears the old address and map link');
  // An address without a town shows, at the store's town.
  const X = rows("SELECT id, slug FROM products WHERE published = 1 AND state = '' AND town = '' ORDER BY id LIMIT 1")[0];
  sql(`UPDATE products SET address = 'Lot 3, Jalan Hamzah' WHERE id = ${X.id}`);
  const p = await (await browser.newContext()).newPage();
  await p.goto(`${BASE}/p/${X.slug}`);
  ok((await p.textContent('[data-place]')).includes('Kota Bharu, Kelantan') && (await p.textContent('[data-place-address]')).includes('Lot 3, Jalan Hamzah'), 'An address without a town shows, with the store\'s town');
  // Listings at the store's place are found by its town (after Search & AI is saved).
  await o.goto(`${BASE}/admin/seo`);
  await o.fill('input[name=city]', 'Kota Bharu');
  await o.fill('input[name=region]', 'Kelantan');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('form[action="/admin/seo"] button[type=submit]')]);
  const Y = rows("SELECT slug, place_text FROM products WHERE published = 1 AND state = '' AND town = '' ORDER BY id DESC LIMIT 1")[0];
  ok(Y.place_text.includes('Kelantan'), 'Listings at the store get the store\'s place in their search words');
  ok((await searchSlugs(p, 'kelantan')).includes(Y.slug), 'Searching the store\'s state finds listings at the store');
  await p.context().close();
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
