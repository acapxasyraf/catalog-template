// End-to-end walkthrough + screenshots of every page (desktop and mobile).
// Usage: start `npm run dev` on a fresh seeded DB, then: node scripts/screenshots.cjs
const { chromium, devices } = require('playwright');
const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const OUT = path.join(__dirname, '..', 'screenshots');
const ADMIN = { email: 'owner@example.com', password: 'demo-password-123' };
const SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token-123'; // matches .dev.vars
const OPTIONS_SLUG = 'celadon-cushion-cover';
const log = (...a) => console.log(...a);
const assert = (c, m) => { if (!c) { console.error('ASSERTION FAILED:', m); process.exitCode = 1; } else log('  ok -', m); };

async function shot(page, dir, name, { full = true } = {}) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  // Fixed bars would float mid-page in a full-page capture; pin them to the end of the page instead.
  const style = full ? await page.addStyleTag({ content: '.tabbar,.contactbar{position:relative!important} body{padding-bottom:0!important} .admin .side{position:relative!important;height:auto!important} @media (max-width:860px){.admin .side{order:2}} .sticky-actions,.subnav{position:static!important}' }) : null;
  fs.mkdirSync(path.join(OUT, dir), { recursive: true });
  await page.screenshot({ path: path.join(OUT, dir, name + '.png'), fullPage: full });
  if (style) await style.evaluate((el) => el.remove());
  log(`  shot ${dir}/${name}.png`);
}

async function makeImage(browser, svgUrl, size, file) {
  const p = await browser.newPage({ viewport: { width: size, height: size } });
  await p.goto(svgUrl.replace(/\/ph\/.*/, '/offline'));
  await p.setContent(`<img src="${svgUrl}" style="width:${size}px;height:${size}px;display:block">`);
  await p.waitForTimeout(300);
  await p.screenshot({ path: file });
  await p.close();
}

(async () => {
  const browser = await chromium.launch();
  const tmp = fs.mkdtempSync('/tmp/shots-');
  const photo = path.join(tmp, 'photo.png');
  await makeImage(browser, `${BASE}/ph/lamp-9001.svg`, 2000, photo);
  const logo = path.join(tmp, 'logo.png');
  {
    const p = await browser.newPage({ viewport: { width: 600, height: 600 } });
    await p.setContent(`<div style="width:600px;height:600px;display:grid;place-items:center;background:#fff">
      <svg width="460" height="460" viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#1F4E79"/>
      <path d="M20 58c10-8 20-8 30 0s20 8 30 0" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round"/>
      <path d="M50 22v26M38 30h24" stroke="#F2C14E" stroke-width="6" stroke-linecap="round"/></svg></div>`);
    await p.screenshot({ path: logo });
    await p.close();
  }

  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
  const mobile = await browser.newContext({ ...devices['iPhone 13'] });

  const publicPages = [
    ['01-home', '/'],
    ['02-all-products', '/products'],
    ['03-search-results', '/products?q=vase'],
    ['03b-search-typo-corrected', '/products?q=vaze'],
    ['03c-search-price-filters', '/products?q=vases&min=80&max=250&stock=1'],
    ['04-category-page-2', '/products?category=lighting&page=2&sort=price_asc'],
    ['05-product-detail', '/p/crackle-tall-vase'],
    ['05e-product-with-options', `/p/${OPTIONS_SLUG}`],
    ['06-about-seller', '/about'],
    ['07-search-no-results', '/products?q=zzxq'],
    ['08-offline', '/offline'],
    ['09-not-found', '/p/does-not-exist'],
  ];

  for (const [ctx, dir] of [[desktop, 'desktop'], [mobile, 'mobile']]) {
    log(`\n# Public site (${dir})`);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.error('  pageerror:', e.message));
    for (const [name, url] of publicPages) {
      await page.goto(BASE + url, { waitUntil: 'networkidle' });
      await shot(page, dir, name);
      if (dir === 'mobile') assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: no sideways scrolling on a phone`);
    }
    if (dir === 'mobile') {
      // A product with many photos: the thumbnail strip scrolls, the page does not widen.
      await page.goto(BASE + `/p/${OPTIONS_SLUG}`, { waitUntil: 'networkidle' });
      const wide = await page.evaluate(() => {
        const strip = document.querySelector('.gallery-thumbs');
        for (let i = 0; i < 20; i++) strip.append(strip.firstElementChild.cloneNode(true));
        return document.documentElement.scrollWidth <= innerWidth && strip.scrollWidth > strip.clientWidth;
      });
      assert(wide, 'Product with 20+ photos fits a phone screen (thumbnails scroll sideways)');
      await page.goto(BASE + '/p/crackle-tall-vase', { waitUntil: 'networkidle' });
      await shot(page, dir, '05b-product-detail-screen', { full: false });
      await page.goto(BASE + '/', { waitUntil: 'networkidle' });
      await shot(page, dir, '01b-home-screen', { full: false });
    }
    await page.close();
  }

  // ---------- Contact links carry the product link ----------
  log('\n# Contact links');
  {
    const page = await desktop.newPage();
    await page.goto(BASE + '/p/crackle-tall-vase');
    const hrefs = await page.$$eval('.ask-buttons a', (as) => as.map((a) => a.getAttribute('href')));
    const productUrl = `${BASE}/p/crackle-tall-vase`;
    const wa = hrefs.find((h) => h.startsWith('https://wa.me/'));
    const mail = hrefs.find((h) => h.startsWith('mailto:'));
    const sms = hrefs.find((h) => h.startsWith('sms:'));
    const tel = hrefs.find((h) => h.startsWith('tel:'));
    log('  WhatsApp:', decodeURIComponent(wa));
    log('  Email:   ', decodeURIComponent(mail));
    assert(wa && decodeURIComponent(wa).includes(productUrl), 'WhatsApp message includes product link');
    assert(mail && decodeURIComponent(mail).includes(productUrl), 'Email body includes product link');
    assert(sms && decodeURIComponent(sms).includes(productUrl), 'SMS body includes product link');
    assert(!!tel, 'Call link present');
    assert(wa.startsWith('https://wa.me/60300004178?'), `Local number 03-0000 4178 becomes +60 3-0000 4178 for WhatsApp (${wa.split('?')[0]})`);
    assert(tel === 'tel:+60300004178', `Call link uses the international number (${tel})`);
    assert(/RM\s[\d,]+(\.\d\d)?\b/.test(decodeURIComponent(wa)), 'Message shows the price in ringgit');
    await page.close();
  }

  // ---------- Product options ----------
  log('\n# Product options');
  {
    const page = await desktop.newPage();
    page.on('pageerror', (e) => console.error('  pageerror:', e.message));
    await page.goto(`${BASE}/p/${OPTIONS_SLUG}`, { waitUntil: 'networkidle' });
    const before = await page.textContent('[data-v="price"]');
    await page.evaluate(() => (window.__noReload = true));
    await page.click('.opt-btn[data-value="60 × 60 cm"]');
    await page.waitForFunction(() => location.search.startsWith('?v='));
    const after = await page.textContent('[data-v="price"]');
    const still = await page.evaluate(() => window.__noReload === true);
    const wa = decodeURIComponent(await page.getAttribute('.ask-buttons a[data-track="whatsapp"]', 'href'));
    const vid = await page.evaluate(() => location.search);
    log(`  price ${before} -> ${after}; WhatsApp: ${wa}`);
    assert(still, 'Picking an option updates the page without reloading');
    assert(before !== after, 'Price changes with the size');
    assert(wa.includes(`/p/${OPTIONS_SLUG}${vid}`) && wa.includes('60 × 60 cm'), 'WhatsApp message names the option and links to it (?v=)');
    await page.goto(`${BASE}/p/${OPTIONS_SLUG}${vid}`, { waitUntil: 'networkidle' });
    assert((await page.textContent('[data-v="price"]')) === after, 'Opening the ?v= link shows the same option');
    await shot(page, 'desktop', '05f-product-option-picked', { full: false });
    await page.close();
  }

  // ---------- Search ----------
  log('\n# Search');
  {
    const page = await desktop.newPage();
    const count = async (u) => { await page.goto(BASE + u, { waitUntil: 'domcontentloaded' }); return page.locator('.grid .card').count(); };
    for (const q of ['vases', 'lighting', 'ceramic', 'cushions']) assert((await count(`/products?q=${q}`)) > 0, `"${q}" finds products (plurals and stems)`);
    await count('/products?q=vaze');
    assert(!!(await page.$('.corrected')), '"vaze" is corrected to "vase"');
    const all = await count('/products?q=vase');
    const filtered = await count('/products?q=vase&min=80&max=250&stock=1');
    assert(filtered > 0 && filtered < all, `Price and stock filters narrow results (${all} -> ${filtered})`);
    await page.goto(BASE + '/products?q=vase', { waitUntil: 'domcontentloaded' });
    const chipSum = (await page.$$eval('.chip-n', (els) => els.map((e) => Number(e.textContent)))).reduce((a, b) => a + b, 0);
    const total = Number((await page.textContent('.listing-head')).match(/(\d+)\s+product/)?.[1]);
    assert(chipSum === total, `Category counts follow the search (${chipSum} = ${total})`);
    assert(!!(await page.$('meta[name=robots][content*=noindex]')), 'Search result pages are noindex');
    await page.close();
  }

  // ---------- SEO ----------
  log('\n# Sitemap and link previews');
  {
    const page = await desktop.newPage();
    const robots = await (await page.request.get(BASE + '/robots.txt')).text();
    assert(/Disallow: \/admin/.test(robots) && /Sitemap: .*\/sitemap\.xml/.test(robots), 'robots.txt blocks /admin and names the sitemap');
    const index = await (await page.request.get(BASE + '/sitemap.xml')).text();
    assert(index.includes('sitemap-products-1.xml'), 'Sitemap index lists product sitemaps');
    const prod = await (await page.request.get(BASE + '/sitemap-products-1.xml')).text();
    const n = (prod.match(/<loc>[^<]*\/p\//g) || []).length;
    assert(n > 150, `Product sitemap lists ${n} products`);
    await page.goto(BASE + '/p/crackle-tall-vase');
    const og = await page.getAttribute('meta[property="og:image"]', 'content');
    assert(og && !og.endsWith('.svg') && og.startsWith('http'), `og:image is an absolute raster image (${og})`);
    await page.goto(BASE + '/products?category=lighting&page=2');
    const canon = await page.getAttribute('link[rel=canonical]', 'href');
    assert(canon.includes('category=lighting') && canon.includes('page=2'), `Canonical keeps category and page (${canon})`);
    await page.close();
  }

  // ---------- PWA installability (Chrome DevTools Protocol) ----------
  log('\n# PWA');
  {
    const page = await desktop.newPage();
    await page.goto(BASE + '/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 10000 });
    const sw = await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()));
    assert(sw, 'Service worker registered');
    const cdp = await desktop.newCDPSession(page);
    const manifest = await cdp.send('Page.getAppManifest');
    assert(manifest.errors.length === 0, `Manifest parses without errors (${manifest.url})`);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    log('  installability errors:', JSON.stringify(inst.installabilityErrors));
    assert(inst.installabilityErrors.length === 0, 'Chrome reports the app as installable');
    // Offline: reload a visited page with the network cut.
    await page.reload({ waitUntil: 'networkidle' });
    await desktop.setOffline(true);
    await page.goto(BASE + '/products?q=never-visited', { waitUntil: 'domcontentloaded' }).catch(() => {});
    const offlineTitle = await page.title();
    assert(/offline/i.test(offlineTitle), `Unvisited page while offline shows the offline page ("${offlineTitle}")`);
    await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' }).catch(() => {});
    assert(/Teak|Homeware/.test(await page.title()), 'Visited page still opens offline');
    await desktop.setOffline(false);
    await page.close();
  }

  // ---------- Admin (desktop): first-run setup ----------
  log('\n# Admin (desktop)');
  const a = await desktop.newPage();
  a.on('pageerror', (e) => console.error('  pageerror:', e.message));
  await a.goto(BASE + '/admin', { waitUntil: 'networkidle' });
  assert(a.url().endsWith('/admin/setup'), 'First visit redirects to account setup');
  await shot(a, 'desktop', '10-admin-setup');
  await a.fill('input[name=token]', 'not-the-token');
  await a.fill('input[name=email]', ADMIN.email);
  await a.fill('input[name=password]', ADMIN.password);
  await Promise.all([a.waitForNavigation(), a.click('button[type=submit]')]);
  assert((await a.textContent('.alert-err')).includes('setup token is not correct'), 'Wrong setup token is refused');
  await shot(a, 'desktop', '10b-admin-setup-wrong-token', { full: false });
  await a.fill('input[name=token]', SETUP_TOKEN);
  await a.fill('input[name=email]', ADMIN.email);
  await a.fill('input[name=password]', ADMIN.password);
  await Promise.all([a.waitForNavigation(), a.click('button[type=submit]')]);
  assert(new URL(a.url()).pathname === '/admin', 'Setup logs in and opens the overview');

  // ---------- Admin tour: mandatory on the first login ----------
  log('\n# Admin tour');
  const tourInfo = () => a.evaluate(() => {
    const d = JSON.parse(document.getElementById('tour-data')?.textContent || 'null');
    return {
      steps: d?.steps ?? [], card: !!document.querySelector('.tour-card'),
      title: document.querySelector('#tour-title')?.textContent ?? '', count: document.querySelector('.tour-count')?.textContent ?? '',
      exit: !!document.querySelector('.tour-exit'), spot: getComputedStyle(document.querySelector('.tour-spot') || document.body).display !== 'none',
    };
  });
  let ti = await tourInfo();
  assert(ti.card && ti.title.includes('Welcome'), `The tour starts on the first login (“${ti.title}”)`);
  assert(ti.count === `Step 1 of ${ti.steps.length}` && ti.steps.length >= 17, `Tour shows its progress (${ti.count})`);
  assert(!ti.exit, 'The first tour has no exit button');
  await shot(a, 'desktop', '27-admin-tour-welcome', { full: false });
  await a.keyboard.press('Escape');
  assert((await tourInfo()).card, 'Escape does not close the first tour');
  await a.goto(BASE + '/admin/products', { waitUntil: 'networkidle' });
  assert(new URL(a.url()).pathname === '/admin', 'Other admin pages lead back to the tour step');
  const blocked = await a.evaluate(() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight - 40); return !!e?.closest('.tour'); });
  assert(blocked, 'The page under the tour cannot be clicked');
  const seen = [];
  for (let k = 0; k < 40; k++) {
    ti = await tourInfo();
    if (!ti.card) break;
    const n = Number(ti.count.match(/\d+/)?.[0]) - 1;
    const st = ti.steps[n];
    seen.push(st.id);
    if (st.id === 'add') {
      assert(ti.spot, 'A step highlights its part of the page');
      await shot(a, 'desktop', '27b-admin-tour-spotlight', { full: false });
    }
    if (st.id === 'list') {
      // A reload continues from the same step.
      await a.reload({ waitUntil: 'networkidle' });
      assert((await tourInfo()).count === ti.count, 'A reload continues the tour where it was');
    }
    if (n === ti.steps.length - 1) {
      await Promise.all([a.waitForNavigation(), a.click('.tour-actions .btn-brand')]);
      break;
    }
    const next = ti.steps[n + 1];
    const moves = next.page !== new URL(a.url()).pathname;
    if (st.click) {
      assert(moves, `Step “${st.id}” leads to another page`);
      // The highlighted link itself is the way on.
      await Promise.all([a.waitForURL((u) => u.pathname === next.page), a.click(`[data-tour="${st.id}"]`)]);
      await a.waitForLoadState('networkidle');
    } else if (moves) {
      await Promise.all([a.waitForURL((u) => u.pathname === next.page), a.click('.tour-actions .btn-brand')]);
      await a.waitForLoadState('networkidle');
    } else {
      await a.click('.tour-actions .btn-brand');
    }
  }
  assert(seen.length === ti.steps.length && seen.includes('support'), `Every tour step was shown (${seen.length})`);
  assert(new URL(a.url()).pathname === '/admin' && (await a.textContent('.alert-ok')).includes('Tour finished'), 'Finishing the tour opens the overview');
  assert(!(await a.$('#tour-data')), 'The tour does not come back after it is finished');
  await a.goto(BASE + '/admin/products', { waitUntil: 'networkidle' });
  assert(new URL(a.url()).pathname === '/admin/products', 'Admin pages open normally after the tour');
  await a.click('.help-link');
  await a.waitForLoadState('networkidle');
  assert(a.url().endsWith('/admin/guide#listings'), 'Help on a page opens its part of the guide');
  await shot(a, 'desktop', '28-admin-guide', { full: false });
  await a.fill('[data-guide-search]', 'whatsapp');
  const visibleArticles = await a.$$eval('article.guide-article', (els) => els.filter((e) => !e.hidden).map((e) => e.id));
  assert(visibleArticles.includes('enquiries') && !visibleArticles.includes('texts'), `Guide search filters the articles (${visibleArticles.join(', ')})`);
  await a.fill('[data-guide-search]', 'zzzqqq');
  assert(await a.isVisible('[data-guide-none]'), 'Guide search says when nothing matches');
  // Taking the tour again: optional, and it can be left.
  await a.fill('[data-guide-search]', '');
  await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/guide/restart"] button')]);
  ti = await tourInfo();
  assert(ti.card && ti.count.startsWith('Step 1 ') && ti.exit, 'The tour can be taken again, with an exit button');
  await Promise.all([a.waitForNavigation(), a.click('.tour-exit')]);
  assert(!(await a.$('#tour-data')), 'Leaving the tour again ends it');
  await a.goto(BASE + '/admin/account', { waitUntil: 'networkidle' });
  assert((await a.textContent('.activity')).includes('Finished the admin tour'), 'Activity lists the finished tour');

  // Contact taps are counted (mobile context has a normal browser user agent; headless ones are ignored as bots).
  const enqTotal = async () => { await a.goto(BASE + '/admin', { waitUntil: 'networkidle' }); return Number(await a.textContent('.enq-total strong')); };
  const t0 = await enqTotal();
  {
    const v = await mobile.newPage();
    await v.goto(BASE + '/p/crackle-tall-vase', { waitUntil: 'networkidle' });
    // Stop the browser from following wa.me / mailto, the page's own click handler still runs.
    await v.evaluate(() => window.addEventListener('click', (e) => e.target.closest('a[data-track]') && e.preventDefault()));
    await v.click('.ask-buttons a[data-track="whatsapp"]');
    await v.waitForTimeout(800);
    await v.click('.ask-buttons a[data-track="whatsapp"]');
    await v.click('.ask-buttons a[data-track="email"]');
    await v.waitForTimeout(1200);
    await v.close();
  }
  const t1 = await enqTotal();
  assert(t1 === t0 + 2, `Taps are counted, a quick repeat is not (${t0} -> ${t1})`);
  await shot(a, 'desktop', '12-admin-dashboard');
  await a.hover('.chart-col:last-child');
  await shot(a, 'desktop', '12b-admin-dashboard-chart-tooltip', { full: false });

  // Bulk edit: hide two products, check, then show them again.
  await a.goto(BASE + '/admin/products?q=lamp&status=published', { waitUntil: 'networkidle' });
  const picked = await a.$$eval('[data-bulk-item]', (els) => els.slice(0, 2).map((e) => e.value));
  for (const id of picked) await a.check(`[data-bulk-item][value="${id}"]`);
  await a.selectOption('[data-bulk-action]', 'unpublish');
  await shot(a, 'desktop', '13c-admin-products-bulk-selected', { full: false });
  await Promise.all([a.waitForNavigation(), a.click('form[data-bulk] button[type=submit]')]);
  assert((await a.textContent('.alert-ok')).includes('2'), 'Bulk edit reports 2 products changed');
  const hidden = await Promise.all(picked.map(async (id) => (await a.request.get(`${BASE}/admin/products/${id}`)).text()));
  assert(hidden.every((h) => /name="published" value="1"(?![^>]*checked)/.test(h)), 'Both products are now hidden');
  await a.goto(BASE + '/admin/products?status=draft', { waitUntil: 'networkidle' });
  for (const id of picked) await a.check(`[data-bulk-item][value="${id}"]`);
  await a.selectOption('[data-bulk-action]', 'publish');
  await Promise.all([a.waitForNavigation(), a.click('form[data-bulk] button[type=submit]')]);
  await a.goto(BASE + '/admin/products', { waitUntil: 'networkidle' });
  await shot(a, 'desktop', '13-admin-products');
  await a.goto(BASE + '/admin/products?q=lamp&status=published', { waitUntil: 'networkidle' });
  await shot(a, 'desktop', '13b-admin-products-search');

  // Create a product with a photo.
  await a.goto(BASE + '/admin/products/new', { waitUntil: 'networkidle' });
  await a.fill('input[name=title]', 'Harbour rattan pendant lamp');
  await a.fill('input[name=summary]', 'Hand-woven rattan shade on a brass ceiling cup.');
  await a.fill('textarea[name=description]', 'Woven by Sungai Weavers from sustainably harvested rattan.\n\nCasts a warm, patterned light. Supplied with 1.2 m of fabric cable.');
  await a.fill('textarea[name=specs]', 'Material: Rattan and brass\nShade: 45 cm across\nBulb: E27, not included');
  await a.fill('input[name=price]', '729.00');
  await a.fill('input[name=sku]', 'LIG-NEW1');
  await a.selectOption('select[name=category_id]', { label: 'Lighting' });
  await a.check('input[name=featured]');
  await a.check('[data-variants-toggle]');
  await a.fill('[data-opt1-name]', 'Shade size');
  await a.click('details.generate summary');
  await a.fill('[data-gen1]', '45 cm, 60 cm');
  await a.click('[data-generate]');
  const vrows = a.locator('[data-variant-body] tr');
  assert((await vrows.count()) === 2, 'Generator adds one row per value');
  await vrows.nth(1).locator('[name=v_price]').fill('889.00');
  await a.setInputFiles('input[name=images]', photo);
  await a.waitForSelector('[data-preview] li');
  await a.waitForFunction(() => !document.querySelector('.form-product button[type=submit]').disabled);
  const sizes = await a.$eval('input[name=images]', (i) => [...i.files].map((f) => `${f.type} ${Math.round(f.size / 1024)}KB`));
  log('  photo prepared for upload:', sizes.join(', '));
  await shot(a, 'desktop', '15-admin-add-product');
  await Promise.all([a.waitForNavigation(), a.click('.form-product button[type=submit]')]);
  assert(/\/admin\/products\/\d+/.test(a.url()), 'Product created');
  await shot(a, 'desktop', '14-admin-edit-product');
  const newId = a.url().match(/products\/(\d+)/)[1];

  // ---------- CSV export and import ----------
  log('\n# CSV');
  {
    const res = await a.request.get(BASE + '/admin/products/export.csv');
    const csv = await res.text();
    assert(res.ok() && res.headers()['content-type'].includes('text/csv'), 'Export downloads a CSV');
    assert(csv.split('\n')[0].includes('option1_name') && csv.includes(OPTIONS_SLUG) && csv.includes('45 × 45 cm / '), 'Export includes options');
    const tpl = await a.request.get(BASE + '/admin/products/template.csv');
    assert(tpl.ok(), 'Template downloads');
    const file = path.join(tmp, 'import.csv');
    fs.writeFileSync(file, [
      'slug,title,price,category,option1_name,option2_name,variants,images',
      'crackle-tall-vase,Crackle tall vase,399.00,Ceramics,,,,ph:vase-500',
      ',Tidal glaze espresso cup,65.00,Kitchen & dining,Glaze,,"White; ; in_stock; ESP-W | Ink; 72.00; low_stock; ESP-I",ph:mug-77|ph:mug-78',
      ',Driftwood wall hook,24,Wall decor,,,,ph:basket-31',
      ',,abc,Ceramics,,,,',
    ].join('\n'));
    await a.goto(BASE + '/admin/import', { waitUntil: 'networkidle' });
    await shot(a, 'desktop', '19-admin-import');
    await a.setInputFiles('input[name=file]', file);
    await Promise.all([a.waitForNavigation(), a.click('.import-grid button[type=submit]')]);
    const counts = await a.textContent('.import-counts');
    assert(/2\s*new/.test(counts) && /1\s*update/.test(counts) && /1\s*row with problems/.test(counts), `Preview counts rows (${counts.replace(/\s+/g, ' ').trim()})`);
    await shot(a, 'desktop', '20-admin-import-preview');
    await a.click('[data-import-start]');
    await a.waitForSelector('[data-import-result]:not([hidden])', { timeout: 30000 });
    const done = await a.textContent('[data-import-result]');
    assert(/2 added, 1 updated, 1 skipped/.test(done.replace(/\s+/g, ' ')), `Import applied (${done.replace(/\s+/g, ' ').trim().slice(0, 60)})`);
    await shot(a, 'desktop', '21-admin-import-done');
    const p1 = await a.request.get(BASE + '/p/tidal-glaze-espresso-cup');
    const h1 = await p1.text();
    assert(p1.ok() && h1.includes('data-value="Ink"') && /RM\s65(?!\.)/.test(h1), 'Imported product has its options and price');
    assert((await (await a.request.get(BASE + '/p/crackle-tall-vase')).text()).match(/RM\s399(?![.\d])/), 'Imported update changed the price');
    assert((await (await a.request.get(BASE + '/products?category=wall-decor')).text()).includes('Driftwood wall hook'), 'Import created the new category');
  }

  await a.goto(BASE + '/admin/categories', { waitUntil: 'networkidle' });
  await shot(a, 'desktop', '16-admin-categories');
  await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
  await shot(a, 'desktop', '17-admin-settings');
  await a.goto(BASE + '/admin/account', { waitUntil: 'networkidle' });
  await shot(a, 'desktop', '18-admin-account');

  // New product is live and searchable.
  const pub = await desktop.newPage();
  await pub.goto(BASE + '/products?q=rattan pendant', { waitUntil: 'networkidle' });
  assert((await pub.textContent('.grid')).includes('Harbour rattan pendant lamp'), 'New product appears in search');
  assert(/From RM\s729(?![.\d])/.test(await pub.textContent('.grid')), 'Card shows the lowest option price in ringgit ("From RM 729"; whole amounts drop .00)');
  await pub.click('text=Harbour rattan pendant lamp');
  await pub.waitForLoadState('networkidle');
  assert((await pub.locator('.opt-btn').count()) === 2, 'Product page shows the two shade sizes');
  const img = await pub.getAttribute('.gallery-slide img', 'src');
  assert(img.startsWith('/media/products/'), `Uploaded photo is served from R2 (${img})`);
  await shot(pub, 'desktop', '05c-new-product-detail');

  // ---------- Branding: upload logo + change theme ----------
  log('\n# Branding');
  await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
  await a.setInputFiles('[data-logo-input]', logo);
  await a.waitForFunction(() => document.querySelector('[data-icon="512"]').files.length === 1);
  await shot(a, 'desktop', '17b-admin-settings-branding-preview', { full: false });
  await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
  assert(a.url().includes('/admin/settings'), 'Settings saved');
  // The theme colour lives on the Appearance page.
  await a.goto(BASE + '/admin/appearance', { waitUntil: 'networkidle' });
  await a.click('[data-swatch="#1F4E79"]');
  await Promise.all([a.waitForNavigation(), a.click('.look-form button[type=submit]')]);
  assert((await a.textContent('.alert')).includes('Appearance saved'), 'Theme colour saved on the Appearance page');
  await pub.goto(BASE + '/', { waitUntil: 'networkidle' });
  const brand = await pub.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--brand').trim());
  assert(brand.toLowerCase() === '#1f4e79', `Store uses the new theme colour (${brand})`);
  assert(!!(await pub.$('.brand img.brand-logo')), 'Store shows the uploaded logo');
  const mf = await (await pub.request.get(BASE + '/manifest.webmanifest')).json();
  assert(mf.theme_color === '#1F4E79' && mf.icons[0].src.startsWith('/media/brand/'), 'Manifest uses new colour and logo icons');
  await shot(pub, 'desktop', '01c-home-after-rebrand');

  // ---------- Wording: the store can call its items cars, properties… ----------
  log('\n# Wording');
  await a.goto(BASE + '/admin/settings#wording', { waitUntil: 'networkidle' });
  assert((await a.inputValue('[data-wording-preset]')) === 'products', 'Settings show the "Products" wording preset');
  await a.selectOption('[data-wording-preset]', 'cars');
  assert((await a.inputValue('input[name=itemPlural]')) === 'cars' && (await a.inputValue('input[name=avail_out_of_stock]')) === 'Sold', 'Picking "Cars" fills in the words and labels');
  await a.locator('#wording').scrollIntoViewIfNeeded();
  await shot(a, 'desktop', '17c-admin-settings-wording', { full: false });
  await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
  await pub.goto(BASE + '/p/crackle-tall-vase', { waitUntil: 'networkidle' });
  assert((await pub.textContent('.topnav')).includes('All cars'), 'Store menu says "All cars"');
  assert((await pub.textContent('#ask-h')) === 'Ask about this car', 'Product page says "Ask about this car"');
  assert((await pub.textContent('[data-v="stock"]')) === 'Ready stock', 'Availability uses the store label ("Ready stock")');
  await pub.goto(BASE + '/products?stock=1', { waitUntil: 'networkidle' });
  assert((await pub.textContent('.filterbar')).includes('Hide sold cars'), 'Filter reads "Hide sold cars"');
  await a.goto(BASE + '/admin/products', { waitUntil: 'networkidle' });
  assert((await a.textContent('.admin-head h1')) === 'Cars' && (await a.textContent('.side-nav')).includes('Cars'), 'Admin calls them cars too');
  // Without JavaScript a picked preset still applies.
  const noJs = await browser.newContext({ viewport: { width: 1366, height: 900 }, javaScriptEnabled: false });
  await noJs.addCookies(await desktop.cookies());
  const nj = await noJs.newPage();
  await nj.goto(BASE + '/admin/settings', { waitUntil: 'load' });
  await nj.selectOption('[data-wording-preset]', 'properties');
  await Promise.all([nj.waitForNavigation(), nj.click('.form-settings button[type=submit]')]);
  await pub.goto(BASE + '/', { waitUntil: 'networkidle' });
  assert((await pub.textContent('.topnav')).includes('All properties'), 'Preset applies without JavaScript ("All properties")');
  await noJs.close();
  // Back to products for the rest of the run.
  await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
  await a.selectOption('[data-wording-preset]', 'products');
  await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
  await pub.goto(BASE + '/', { waitUntil: 'networkidle' });
  assert((await pub.textContent('.topnav')).includes('All products'), 'Switching back restores "All products"');
  await pub.close();

  // ---------- Bahasa Melayu ----------
  log('\n# Bahasa Melayu');
  {
    const p = await desktop.newPage();
    await p.goto(BASE + '/ms', { waitUntil: 'networkidle' });
    assert((await p.getAttribute('html', 'lang')) === 'ms', 'Malay home page is marked lang="ms"');
    assert((await p.textContent('.topnav')).includes('Semua produk'), 'Malay menu reads "Semua produk"');
    const alt = await p.$$eval('link[rel=alternate][hreflang]', (els) => els.map((e) => `${e.hreflang} ${new URL(e.href).pathname}`));
    assert(alt.includes('en /') && alt.includes('ms /ms') && alt.includes('x-default /'), `Pages list both languages for search engines (${alt.join(', ')})`);
    assert((await p.getAttribute('link[rel=canonical]', 'href')).endsWith('/ms'), 'Malay page is its own canonical address');
    assert((await p.textContent('.lang-switch')).trim() === 'EN', 'Malay pages offer an EN switch');
    await shot(p, 'desktop', '01d-home-malay');
    await p.goto(BASE + '/ms/products?q=vase', { waitUntil: 'networkidle' });
    assert((await p.textContent('main')).includes('Hasil untuk'), 'Search results are in Malay ("Hasil untuk")');
    const links = await p.$$eval('.grid a[href*="/p/"]', (els) => els.map((e) => e.getAttribute('href')));
    assert(links.length > 0 && links.every((h) => h.startsWith('/ms/p/')), 'Product links stay in Malay (/ms/p/…)');
    await shot(p, 'desktop', '03d-search-malay');
    await p.goto(BASE + '/ms/p/crackle-tall-vase', { waitUntil: 'networkidle' });
    assert((await p.textContent('#ask-h')) === 'Tanya tentang produk ini', 'Product page asks "Tanya tentang produk ini"');
    const wa = decodeURIComponent(await p.getAttribute('.ask-buttons a[data-track="whatsapp"]', 'href'));
    assert(wa.includes('/ms/p/crackle-tall-vase'), 'WhatsApp message links the Malay page');
    await shot(p, 'desktop', '05h-product-malay');
    await Promise.all([p.waitForNavigation(), p.click('.lang-switch')]);
    assert(new URL(p.url()).pathname === '/p/crackle-tall-vase' && (await p.textContent('#ask-h')) === 'Ask about this product', 'EN switch opens the same page in English');
    const m404 = await p.goto(BASE + '/ms/p/no-such-thing');
    assert(m404.status() === 404 && (await p.textContent('main')).includes('tidak lagi disenaraikan'), 'Missing product page is in Malay too');
    const mm = await mobile.newPage();
    await mm.goto(BASE + '/ms/p/' + OPTIONS_SLUG, { waitUntil: 'networkidle' });
    assert(await mm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'Malay product page fits the phone width');
    await shot(mm, 'mobile', '05h-product-malay', { full: false });
    await mm.close();

    // Main language Malay, admin in Malay, then the switch turned off.
    await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
    await a.selectOption('select[name=language]', 'ms');
    await a.selectOption('select[name=adminLanguage]', 'ms');
    await a.click('#language details summary');
    await a.fill('input[name=sec_tagline]', 'Handmade homeware from small workshops (English)');
    await a.fill('textarea[name=sec_messageTemplate]', 'Hello {store}, is {product} still available? {link}');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    assert((await a.textContent('.alert-ok')).includes('Tetapan disimpan'), 'Admin switches to Malay right after saving');
    assert((await a.textContent('.side-nav')).includes('Pertanyaan') && (await a.textContent('.admin-head h1')) === 'Tetapan kedai', 'Admin menu and titles are in Malay');
    await shot(a, 'desktop', '17d-admin-settings-malay');
    await a.goto(BASE + '/admin', { waitUntil: 'networkidle' });
    await shot(a, 'desktop', '12c-admin-dashboard-malay');
    await p.goto(BASE + '/', { waitUntil: 'networkidle' });
    assert((await p.getAttribute('html', 'lang')) === 'ms' && (await p.textContent('.topnav')).includes('Semua produk'), 'With Malay as main language, / is Malay');
    await p.goto(BASE + '/en', { waitUntil: 'networkidle' });
    assert((await p.textContent('.topnav')).includes('All products') && (await p.textContent('body')).includes('(English)'), 'English lives at /en and uses the English tagline');
    await p.goto(BASE + '/en/p/crackle-tall-vase', { waitUntil: 'networkidle' });
    const waEn = decodeURIComponent(await p.getAttribute('.ask-buttons a[data-track="whatsapp"]', 'href'));
    assert(waEn.includes('is Crackle tall vase still available?') && waEn.includes('/en/p/crackle-tall-vase'), 'Second-language pages use the second-language message');
    await p.goto(BASE + '/ms/products');
    assert(new URL(p.url()).pathname === '/products', '/ms/… redirects to the plain address when Malay is the main language');
    await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
    await a.selectOption('select[name=language]', 'en');
    await a.uncheck('input[name=languageSwitch]');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    await p.goto(BASE + '/ms/products');
    assert(new URL(p.url()).pathname === '/products' && !(await p.$('.lang-switch')), 'With the switch off, /ms/… redirects and no switch shows');
    await a.goto(BASE + '/admin/settings', { waitUntil: 'networkidle' });
    await a.check('input[name=languageSwitch]');
    await a.selectOption('select[name=adminLanguage]', 'en');
    await a.fill('input[name=sec_tagline]', '');
    await a.fill('textarea[name=sec_messageTemplate]', '');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    assert((await a.textContent('.admin-head h1')) === 'Store settings', 'Admin back in English');
    await p.close();
  }

  // ---------- Enquiry inbox ----------
  log('\n# Enquiry inbox');
  {
    await a.goto(BASE + '/admin/enquiries?status=new', { waitUntil: 'networkidle' });
    const before = await a.locator('.inbox-row').count();
    assert(before >= 2, `Inbox lists the new taps (${before})`);
    assert(/\d/.test(await a.textContent('.side-nav .nav-count')), 'Menu shows how many are new');
    await shot(a, 'desktop', '22-admin-inbox');
    const first = a.locator('.inbox-row').first();
    await first.locator('input[name=note]').fill('Aisyah, asked about delivery to Penang');
    await Promise.all([a.waitForNavigation(), first.locator('.inbox-note button').click()]);
    assert((await a.inputValue('.inbox-row >> nth=0 >> input[name=note]')) === 'Aisyah, asked about delivery to Penang', 'A note can be saved on an enquiry');
    await Promise.all([a.waitForNavigation(), a.locator('.inbox-row').first().locator('.inbox-status button').click()]);
    assert((await a.locator('.inbox-row').count()) === before - 1, 'Marking one handled removes it from the New list');
    const csv = await (await a.request.get(BASE + '/admin/enquiries/export.csv?days=0')).text();
    assert(csv.replace(/^\uFEFF/, '').startsWith('Time (UTC),Method,Title') && csv.includes('Aisyah, asked about delivery to Penang'), 'Inbox exports to CSV with notes');
    await Promise.all([a.waitForNavigation(), a.click('.inbox-bar button')]);
    assert((await a.locator('.inbox-row').count()) === 0 && (await a.textContent('.alert-ok')).includes('handled'), 'Mark all as handled empties the New list');
    await a.goto(BASE + '/admin/enquiries?days=0', { waitUntil: 'networkidle' });
    await shot(a, 'desktop', '22b-admin-inbox-all');
  }

  // ---------- Duplicate a listing ----------
  log('\n# Duplicate');
  let copyId;
  {
    await a.goto(BASE + `/admin/products/${newId}`, { waitUntil: 'networkidle' });
    const photosBefore = await a.locator('.img-manage li').count();
    await Promise.all([a.waitForNavigation(), a.click('form[action$="/duplicate"] button')]);
    copyId = a.url().match(/products\/(\d+)/)[1];
    assert(copyId !== newId && (await a.inputValue('input[name=title]')) === 'Harbour rattan pendant lamp (copy)', 'Duplicate opens a copy named "(copy)"');
    assert(!(await a.isChecked('input[name=published]')), 'The copy starts hidden');
    assert((await a.locator('.img-manage li').count()) === photosBefore && (await a.locator('[data-variant-body] tr').count()) === 2, 'The copy has the same photos and options');
    await shot(a, 'desktop', '14b-admin-duplicated', { full: false });
    // Deleting the copy must not delete the original's photo files.
    const src = await a.getAttribute('.img-manage img', 'src');
    a.once('dialog', (d) => d.accept());
    await Promise.all([a.waitForNavigation(), a.click('.danger-zone button')]);
    assert((await a.request.get(BASE + src)).ok(), "Deleting the copy keeps the original's photos");
  }

  // ---------- Photo watermark ----------
  log('\n# Watermark');
  {
    const plain = path.join(tmp, 'plain.png');
    const pp = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await pp.setContent('<div style="width:1200px;height:900px;background:#335577"></div>');
    await pp.screenshot({ path: plain });
    await pp.close();
    await a.goto(BASE + '/admin/settings#photos', { waitUntil: 'networkidle' });
    await a.check('input[name=wm_enabled]');
    await a.fill('input[name=wm_text]', 'Teak & Tide');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    await a.goto(BASE + `/admin/products/${newId}`, { waitUntil: 'networkidle' });
    assert((await a.textContent('.dropzone')).includes('watermark'), 'Product form says new photos get the watermark');
    await a.setInputFiles('input[name=images]', plain);
    await a.waitForFunction(() => !document.querySelector('.form-product button[type=submit]').disabled);
    await Promise.all([a.waitForNavigation(), a.click('.form-product button[type=submit]')]);
    const srcs = await a.$$eval('.img-manage img', (els) => els.map((e) => e.getAttribute('src')));
    const stamped = await a.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const corner = ctx.getImageData(c.width * 0.6, c.height * 0.85, c.width * 0.38, c.height * 0.13).data;
      const centre = ctx.getImageData(c.width * 0.2, c.height * 0.2, 100, 100).data;
      const light = (d) => { let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] > 200 && d[i + 2] > 200) n++; return n; };
      return { corner: light(corner), centre: light(centre) };
    }, srcs[srcs.length - 1]);
    assert(stamped.corner > 200 && stamped.centre === 0, `Uploaded photo carries the name in the bottom-right corner (${stamped.corner} light pixels there, ${stamped.centre} elsewhere)`);
    await a.goto(BASE + '/admin/settings#photos', { waitUntil: 'networkidle' });
    await a.uncheck('input[name=wm_enabled]');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
  }

  // ---------- Free-tier usage guard ----------
  log('\n# Usage guard');
  {
    const { execFileSync } = require('child_process');
    const d1 = (sql) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', sql], { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
    await a.goto(BASE + '/admin/usage', { waitUntil: 'networkidle' });
    await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/usage/check"] button')]);
    const meters = await a.locator('.meter').count();
    assert(meters >= 2 && (await a.textContent('.meters')).includes('10 GB'), `Usage page shows the free limits (${meters} meters)`);
    await shot(a, 'desktop', '23-admin-usage');
    // Pretend the account is nearly out of free photo storage.
    const snap = { checkedAt: new Date().toISOString(), store: { r2Bytes: 9.7e9, r2Objects: 40000, d1Bytes: 2e6 }, account: null };
    d1(`INSERT INTO settings (key, value) VALUES ('usage', '${JSON.stringify(snap)}') ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
    await a.goto(BASE + '/admin', { waitUntil: 'networkidle' });
    assert((await a.textContent('.alert-err')).includes('97 %'), 'Every admin page warns at 97 % of the free photo storage');
    await shot(a, 'desktop', '23b-admin-usage-warning', { full: false });
    await a.goto(BASE + `/admin/products/${newId}`, { waitUntil: 'networkidle' });
    assert(!(await a.$('input[name=images]')) && (await a.textContent('.form-product')).includes('paused'), 'Photo uploads pause near the limit');
    const blocked = await a.request.post(BASE + `/admin/products/${newId}`, {
      headers: { Origin: BASE },
      multipart: { title: 'Harbour rattan pendant lamp', price: '729.00', images: { name: 'x.png', mimeType: 'image/png', buffer: fs.readFileSync(photo) } },
    });
    assert(blocked.status() === 400 && (await blocked.text()).includes('paused'), 'The server refuses uploads too, not just the form');
    await a.goto(BASE + '/admin/usage', { waitUntil: 'networkidle' });
    await a.uncheck('input[name=usageGuard]');
    await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/usage"] button')]);
    await a.goto(BASE + `/admin/products/${newId}`, { waitUntil: 'networkidle' });
    assert(!!(await a.$('input[name=images]')), 'With the guard off, uploads are allowed (warning stays)');
    d1("DELETE FROM settings WHERE key = 'usage'");
    await a.goto(BASE + '/admin/usage', { waitUntil: 'networkidle' });
    await a.check('input[name=usageGuard]');
    await Promise.all([a.waitForNavigation(), a.click('form[action="/admin/usage"] button')]);
    const media = await a.request.get(BASE + (await (async () => { await a.goto(BASE + `/admin/products/${newId}`); return a.getAttribute('.img-manage img', 'src'); })()));
    assert(media.ok() && media.headers()['cache-control'].includes('immutable'), 'Photos are served with a long cache lifetime');
  }

  log('\n# Appearance');
  const pub2 = await desktop.newPage();
  {
    const pub = pub2;
    const { execFileSync } = require('child_process');
    const d1 = (sql) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', sql], { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
    const frameAttr = (k) => a.evaluate((k) => document.querySelector('[data-preview]').contentDocument.documentElement.getAttribute(k), k);
    await a.goto(BASE + '/admin/appearance', { waitUntil: 'networkidle' });
    await a.waitForFunction(() => document.querySelector('[data-preview]').contentDocument?.querySelector('.hero'));
    await shot(a, 'desktop', '24-admin-appearance', { full: false });
    await a.click('button:has-text("Showroom (dark)")');
    await a.waitForTimeout(300);
    assert((await frameAttr('data-bg')) === 'dark' && (await frameAttr('data-hero')) === 'banner', 'A style changes the preview at once, before saving');
    const before = await (await pub.request.get(BASE + '/')).text();
    assert(before.includes('data-bg="light"'), 'Visitors still see the saved look while choosing');
    // Sections: About the seller first, Featured hidden.
    await a.click('[data-sections] li[data-id="seller"] [data-move="-1"]');
    await a.click('[data-sections] li[data-id="seller"] [data-move="-1"]');
    await a.uncheck('[data-sections] input[type=checkbox][value="featured"]');
    await a.waitForTimeout(200);
    const previewOrder = await a.evaluate(() => [...document.querySelector('[data-preview]').contentDocument.querySelectorAll('[data-section]')].map((e) => e.dataset.section + (e.hidden ? '-' : '')).join(' '));
    assert(previewOrder === 'seller featured- latest', `Preview reorders and hides sections (${previewOrder})`);
    await a.setInputFiles('[data-banner-input]', photo);
    await a.waitForTimeout(400);
    await shot(a, 'desktop', '24b-admin-appearance-preview', { full: false });
    await a.click('[data-preview-device="computer"]');
    await a.waitForTimeout(400);
    await shot(a, 'desktop', '24c-admin-appearance-computer', { full: false });
    await Promise.all([a.waitForNavigation(), a.click('.look-form button[type=submit]')]);
    assert((await a.textContent('.alert')).includes('Appearance saved'), 'Appearance saved');
    await pub.goto(BASE + '/', { waitUntil: 'networkidle' });
    const look = await pub.evaluate(() => ({
      bg: document.documentElement.dataset.bg, hero: document.documentElement.dataset.hero,
      banner: document.querySelector('.hero-banner')?.getAttribute('src') || '',
      order: [...document.querySelectorAll('[data-section]')].map((e) => e.dataset.section + (e.hidden ? '-' : '')).join(' '),
      body: getComputedStyle(document.body).backgroundColor, font: getComputedStyle(document.querySelector('h1')).fontFamily,
    }));
    assert(look.bg === 'dark' && look.body === 'rgb(18, 22, 21)', `Store uses the dark background (${look.body})`);
    assert(look.hero === 'banner' && look.banner.startsWith('/media/brand/'), `Home page top shows the uploaded banner (${look.banner})`);
    assert(look.order === 'seller featured- latest', `Home sections follow the chosen order (${look.order})`);
    assert(look.font.includes('Barlow Condensed'), `Headings use the chosen fonts (${look.font})`);
    const preloads = await pub.$$eval('link[rel=preload][as=font]', (l) => l.map((x) => x.getAttribute('href')));
    assert(preloads.every((h) => h.includes('barlow')), `Only the chosen fonts are preloaded (${preloads.join(', ')})`);
    await shot(pub, 'desktop', '01e-home-showroom', { full: false });
    await pub.goto(BASE + '/products', { waitUntil: 'networkidle' });
    const ratio = await pub.$eval('.card-img', (e) => (e.getBoundingClientRect().width / e.getBoundingClientRect().height).toFixed(2));
    assert(ratio === '1.78', `Listing photos use the wide shape (${ratio})`);
    await shot(pub, 'desktop', '03e-products-showroom', { full: false });
    const mp = await mobile.newPage();
    await mp.goto(BASE + '/', { waitUntil: 'networkidle' });
    assert(!(await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'Dark banner home page fits a phone screen');
    await shot(mp, 'mobile', '01e-home-showroom', { full: false });
    // A second look: Boutique with the compact list, one per row on phones.
    await a.goto(BASE + '/admin/appearance', { waitUntil: 'networkidle' });
    await a.click('button:has-text("Boutique")');
    await a.check('input[name=card][value=list]');
    await a.check('input[name=colsMobile][value="1"]');
    await Promise.all([a.waitForNavigation(), a.click('.look-form button[type=submit]')]);
    await pub.goto(BASE + '/products', { waitUntil: 'networkidle' });
    const cols = await pub.$eval('.grid', (g) => getComputedStyle(g).gridTemplateColumns.split(' ').length);
    const row = await pub.$eval('.grid .card', (c) => getComputedStyle(c).flexDirection);
    assert(cols === 2 && row === 'row', `Compact list: two columns of rows on a computer (${cols}, ${row})`);
    await shot(pub, 'desktop', '03f-products-list', { full: false });
    await mp.goto(BASE + '/products', { waitUntil: 'networkidle' });
    assert(!(await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'Compact list fits a phone screen');
    await shot(mp, 'mobile', '03f-products-list', { full: false });
    await mp.close();
    // Back to the standard look for the remaining screenshots.
    d1("UPDATE settings SET value = json_remove(value, '$.appearance') WHERE key = 'store'");
    const plain = await (await pub.request.get(BASE + '/')).text();
    assert(plain.includes('data-hero="photos"') && plain.includes('data-bg="light"'), 'Removing the appearance falls back to the standard look');
  }

  log('\n# Texts');
  {
    const pub = pub2;
    await a.goto(BASE + '/admin/texts?q=just+added', { waitUntil: 'networkidle' });
    assert((await a.locator('.text-row').count()) === 1, 'Search finds the "Just added" heading');
    await a.fill('.text-row input[name^="en_"]', 'Fresh arrivals');
    await a.fill('.text-row input[name^="ms_"]', 'Baru masuk');
    await Promise.all([a.waitForNavigation(), a.click('button:has-text("Save texts")')]);
    assert((await a.textContent('.alert')).includes('Texts saved'), 'Texts saved');
    await a.goto(BASE + '/admin/texts?q=Browse+all', { waitUntil: 'networkidle' });
    await a.fill('.text-row input[name^="en_"]', 'See all {cars}');
    await a.click('button:has-text("Save texts")');
    await a.waitForLoadState('networkidle');
    assert((await a.textContent('.alert-err')).includes('{cars}'), 'A {word} the text cannot fill in is refused');
    const en = await (await pub.request.get(BASE + '/')).text();
    const ms = await (await pub.request.get(BASE + '/ms')).text();
    assert(en.includes('Fresh arrivals') && !en.includes('>Just added<'), 'Store shows the new English wording');
    assert(ms.includes('Baru masuk'), 'Malay pages show the new Malay wording');
    await a.goto(BASE + '/admin/texts?changed=1', { waitUntil: 'networkidle' });
    assert((await a.locator('.text-row').count()) === 1, '"Only changed" lists the changed text');
    await shot(a, 'desktop', '25-admin-texts');
    await a.goto(BASE + '/admin/appearance', { waitUntil: 'networkidle' });
    assert((await a.textContent('[data-sections]')).includes('Just added'), 'Admin pages keep the standard wording');
    await a.goto(BASE + '/admin/texts', { waitUntil: 'networkidle' });
    a.once('dialog', (d) => d.accept());
    await Promise.all([a.waitForNavigation(), a.click('.texts-reset button')]);
    assert((await (await pub.request.get(BASE + '/')).text()).includes('>Just added<'), 'Reset puts the standard wording back');
  }

  // ---------- Listing types, structured data, search engines and AI (1.7) ----------
  log('\n# Listing types');
  {
    const pub = pub2;
    const ld = async (url) => {
      const html = await (await pub.request.get(BASE + url)).text();
      const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      return m ? JSON.parse(m[1])['@graph'] : [];
    };
    const ofType = (graph, type) => graph.find((n) => [].concat(n['@type']).includes(type));
    // A category of cars, with an introduction.
    await a.goto(BASE + '/admin/categories', { waitUntil: 'networkidle' });
    await a.fill('.inline-form input[name=name]', 'Used cars');
    await a.selectOption('.inline-form select[name=kind]', 'vehicle');
    await Promise.all([a.waitForNavigation(), a.click('button:has-text("Add category")')]);
    const row = a.locator('.cat-form', { has: a.locator('input[name=name][value="Used cars"]') });
    assert((await row.locator('select[name=kind]').inputValue()) === 'vehicle', 'A new category can be a car category');
    await row.locator('.cat-more summary').click();
    await row.locator('textarea[name=description]').fill('Inspected recond and used cars.\n\nEvery car comes with a report.');
    await Promise.all([a.waitForNavigation(), row.locator('button[type=submit]').first().click()]);
    await shot(a, 'desktop', '26-admin-categories-types', { full: false });

    // Two cars, typed the way owners write them.
    const addCar = async (title, fields, faqs, price) => {
      await a.goto(BASE + '/admin/products/new', { waitUntil: 'networkidle' });
      await a.fill('input[name=title]', title);
      await a.fill('input[name=summary]', `${title}, one careful owner, full service history.`);
      await a.fill('input[name=price]', price);
      await a.selectOption('select[name=category_id]', { label: 'Used cars' });
      for (const [k, v] of Object.entries(fields)) await a.fill(`input[name=attr_vehicle_${k}]`, v);
      if (faqs) await a.fill('textarea[name=faqs]', faqs);
      await Promise.all([a.waitForNavigation(), a.click('.form-product .form-actions button[type=submit]')]);
      return a.url().match(/products\/(\d+)/)[1];
    };
    await a.goto(BASE + '/admin/products/new', { waitUntil: 'networkidle' });
    await a.selectOption('select[name=category_id]', { label: 'Used cars' });
    assert(await a.isVisible('[data-kind-fields="vehicle"] input[name=attr_vehicle_mileage]'), 'Choosing a car category shows the car fields (mileage…)');
    await a.fill('input[name=attr_vehicle_make]', 'Toyota');
    await shot(a, 'desktop', '27-admin-listing-details', { full: false });
    const car1 = await addCar('Toyota Vios 1.5 G', { make: 'Toyota', model: 'Vios', year: '2019', mileage: '45000', transmission: 'Auto', fuel: 'Petrol' },
      'Is the price negotiable?\nA little, for cash buyers.\n\nCan I test drive it?\nYes, book a time on WhatsApp.', '62000');
    const car2 = await addCar('Honda City Hybrid', { make: 'honda', year: '2021', mileage: '12,500', transmission: 'Manual', fuel: 'hybrid' }, '', '78000');
    await a.goto(BASE + `/admin/products/${car1}`, { waitUntil: 'networkidle' });
    assert((await a.inputValue('input[name=attr_vehicle_transmission]')) === 'Auto', 'Details keep the wording the owner typed');
    assert((await a.textContent('.readiness')).includes('questions'), 'The form shows a search readiness checklist');

    // The car's page: key facts, questions, and structured data search engines read.
    await pub.goto(BASE + '/p/toyota-vios-1-5-g', { waitUntil: 'networkidle' });
    const facts = await pub.textContent('.keyfacts');
    assert(facts.includes('Automatic') && facts.includes('45,000 km') && facts.includes('2019'), `Key facts show in standard wording (${facts.replace(/\s+/g, ' ').trim()})`);
    assert((await pub.locator('.product-faq details').count()) === 2, 'Questions and answers show on the page');
    await shot(pub, 'desktop', '28-car-page');
    const g = await ld('/p/toyota-vios-1-5-g');
    const car = ofType(g, 'Car');
    assert(car && car.vehicleTransmission === 'Automatic' && car.mileageFromOdometer?.unitCode === 'KMT' && car.mileageFromOdometer?.value === 45000 && car.brand?.name === 'Toyota',
      'Structured data describes a Car: make, transmission, mileage in km');
    assert(car.offers?.price === '62000.00' && car.offers?.seller?.['@id']?.endsWith('/#store'), 'Its offer has the price and the store as seller');
    assert(ofType(g, 'FAQPage')?.mainEntity?.length === 2 && ofType(g, 'BreadcrumbList')?.itemListElement?.length === 4, 'Questions and breadcrumbs are in the structured data');
    assert(!!(await pub.$('link[rel=alternate][type="text/markdown"]')), 'The page links to its Markdown version');
    const md = await (await pub.request.get(BASE + '/p/toyota-vios-1-5-g.md')).text();
    assert(md.startsWith('# Toyota Vios 1.5 G') && md.includes('- Transmission: Automatic') && md.includes('### Can I test drive it?'), 'Markdown version has the details and questions');

    // The category page: introduction, detail filters, card facts.
    await pub.goto(BASE + '/products?category=used-cars', { waitUntil: 'networkidle' });
    assert((await pub.textContent('.listing-intro')).includes('Inspected recond'), 'The category page shows its introduction');
    assert((await pub.locator('.card-facts').first().textContent()).match(/20(19|21)/), 'Cards show key facts');
    const makes = await pub.$$eval('select[name=make] option', (o) => o.map((x) => x.textContent));
    assert(makes.length === 3 && makes.includes('Honda (1)'), `Make filter offers both makes (${makes.join(', ')})`);
    const trans = await pub.$$eval('select[name=transmission] option', (o) => o.map((x) => x.textContent));
    assert(trans.includes('Automatic (1)') && trans.includes('Manual (1)'), `Transmission filter uses standard wording (${trans.join(', ')})`);
    await pub.click('.filters > summary');
    await shot(pub, 'desktop', '29-category-filters', { full: false });
    const cg = await ld('/products?category=used-cars');
    assert(ofType(cg, 'CollectionPage')?.mainEntity?.numberOfItems === 2, 'The category page lists its cars in structured data');
    await pub.goto(BASE + '/products?category=used-cars&transmission=manual', { waitUntil: 'networkidle' });
    assert((await pub.locator('.grid .card').count()) === 1 && (await pub.textContent('.grid')).includes('Honda City'), 'Filtering by transmission leaves the manual car');
    await pub.goto(BASE + '/products?q=hybrid', { waitUntil: 'networkidle' });
    assert((await pub.textContent('.grid')).includes('Honda City'), 'Search finds a listing by a detail ("hybrid")');

    // Search & AI settings.
    log('\n# Search & AI');
    await a.goto(BASE + '/admin/seo', { waitUntil: 'networkidle' });
    assert(await a.isHidden('[data-cf-robots]'), "No Cloudflare robots.txt warning when robots.txt is the store's own");
    await a.fill('input[name=city]', 'Kota Bharu');
    await a.fill('input[name=postcode]', '15000');
    await a.fill('input[name=lat]', '6.1254');
    await a.fill('input[name=lng]', '102.2381');
    await a.selectOption('select[name=h_mo]', 'open');
    await a.click('[data-hours-copy]');
    await a.selectOption('select[name=h_su]', 'closed');
    await a.fill('textarea[name=faq]', 'Do you deliver?\nYes, anywhere in Malaysia.\n\nCan I pay by card?\nYes.');
    await a.check('input[name=ai][value=search]');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    assert((await a.textContent('.alert')).includes('Search and AI settings saved'), 'Search & AI settings save');
    await shot(a, 'desktop', '30-admin-search-ai');
    const robots = await (await pub.request.get(BASE + '/robots.txt')).text();
    assert(/User-agent: GPTBot[\s\S]*Disallow: \//.test(robots) && !robots.includes('OAI-SearchBot') && robots.includes('ai-train=no'), '"Answers only" blocks AI training crawlers, not AI search');
    const ab = await ld('/about');
    const store = ab.find((n) => n['@id']?.endsWith('/#store'));
    assert(store?.address?.addressLocality === 'Kota Bharu' && store?.geo?.latitude === 6.1254 && store?.openingHoursSpecification?.[0]?.dayOfWeek?.length === 5, 'The store has address, map position and hours in structured data');
    assert(ofType(ab, 'FAQPage')?.mainEntity?.length === 2, "The store's questions are in the about page's structured data");
    await pub.goto(BASE + '/about', { waitUntil: 'networkidle' });
    assert((await pub.locator('table.hours tr').count()) === 6 && (await pub.locator('.about-faq details').count()) === 2, 'About page shows opening hours and questions');
    const home = await ld('/');
    assert(ofType(home, 'WebSite')?.potentialAction?.target?.urlTemplate?.includes('/products?q='), 'Home page tells search engines how to search the store');
    const llms = await (await pub.request.get(BASE + '/llms.txt')).text();
    assert(llms.startsWith('# Teak & Tide') && llms.includes('/p/toyota-vios-1-5-g.md') && llms.includes('### Do you deliver?'), 'llms.txt summarises the store, its listings and questions');
    const feed = await pub.request.get(BASE + '/feeds/products.xml');
    assert(feed.ok() && (await feed.text()).includes('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">'), 'Product feed is served');
    await a.check('input[name=ai][value=none]');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);
    assert((await pub.request.get(BASE + '/llms.txt')).status() === 404 && (await (await pub.request.get(BASE + '/robots.txt')).text()).includes('User-agent: OAI-SearchBot'), '"Block AI" blocks AI search too and hides llms.txt');
    await a.check('input[name=ai][value=all]');
    await Promise.all([a.waitForNavigation(), a.click('.form-settings button[type=submit]')]);

    // Clean up: remove the cars and their category.
    for (const id of [car1, car2]) {
      await a.goto(BASE + `/admin/products/${id}`, { waitUntil: 'networkidle' });
      a.once('dialog', (d) => d.accept());
      await Promise.all([a.waitForNavigation(), a.click('.danger-zone button')]);
    }
    await a.goto(BASE + '/admin/categories', { waitUntil: 'networkidle' });
    a.once('dialog', (d) => d.accept());
    await Promise.all([a.waitForNavigation(), a.locator('.cat-form', { has: a.locator('input[name=name][value="Used cars"]') }).locator('button.danger').click()]);
    assert(!(await a.textContent('.cat-list')).includes('Used cars'), 'Test cars and their category removed');
  }

  // ---------- Admin (mobile) ----------
  log('\n# Visits and the hub');
  {
    const crypto = require('crypto');
    // A visitor's page views are counted; the logged-in admin's are not.
    const vc = await browser.newContext({ viewport: { width: 390, height: 800 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148 Safari/604.1' });
    const vp = await vc.newPage();
    const before = await (async () => { await a.goto(BASE + '/admin', { waitUntil: 'networkidle' }); return Number((await a.textContent('.enq-total >> nth=1')).match(/\d+/)?.[0] ?? 0); })();
    await vp.goto(BASE + '/', { waitUntil: 'networkidle' });
    await vp.goto(BASE + `/p/${OPTIONS_SLUG}`, { waitUntil: 'networkidle' });
    await pub2.goto(BASE + '/about', { waitUntil: 'networkidle' }); // the admin's own browser
    await vp.waitForTimeout(600);
    await a.goto(BASE + '/admin', { waitUntil: 'networkidle' });
    const after = Number((await a.textContent('.enq-total >> nth=1')).match(/\d+/)?.[0] ?? 0);
    assert(after - before === 2, `Overview counts the visitor's 2 page views, not the admin's (${before} → ${after})`);
    assert((await a.textContent('.toplist-plain')).includes('Celadon'), 'Most viewed lists the listing');
    await shot(a, 'desktop', '12d-admin-dashboard-visits');
    // Forgot password, and the signed hub API.
    await vp.goto(BASE + '/admin/login');
    assert(!!(await vp.$('a[href="/admin/forgot"]')), 'Login page links to “Forgot password?”');
    const unsigned = await vp.request.get(BASE + '/api/hub/status');
    assert([401, 404].includes(unsigned.status()), `Hub addresses refuse unsigned requests (${unsigned.status()})`);
    const secret = process.env.HUB_SECRET || 'local-hub-secret-0123456789abcdefghij';
    const sign = (method, p, body = '') => {
      const time = String(Math.floor(Date.now() / 1000));
      const hash = crypto.createHash('sha256').update(body).digest('hex');
      return { 'x-hub-time': time, 'x-hub-signature': crypto.createHmac('sha256', secret).update(`${time}\n${method}\n${p}\n${hash}`).digest('hex') };
    };
    if (unsigned.status() === 401) {
      const st = await (await vp.request.get(BASE + '/api/hub/status?since=0', { headers: sign('GET', '/api/hub/status?since=0') })).json();
      assert(st.version && st.visits.length === 30 && st.listings.published > 0, `Signed status answers (template ${st.version}, ${st.listings.published} listings)`);
      assert(st.activity.some((x) => x.action === 'enquiry') && st.activity.some((x) => x.action === 'appearance'), 'Status carries the activity log');
      const stale = await vp.request.get(BASE + '/api/hub/status', { headers: { ...sign('GET', '/api/hub/status'), 'x-hub-time': String(Math.floor(Date.now() / 1000) - 900) } });
      assert(stale.status() === 401, 'An old signature is refused');
      const body = JSON.stringify({ by: 'Support' });
      const link = await (await vp.request.post(BASE + '/api/hub/login-link', { headers: { ...sign('POST', '/api/hub/login-link', body), 'content-type': 'application/json' }, data: body })).json();
      await vp.goto(link.url);
      assert(vp.url() === BASE + '/admin' && (await vp.textContent('.alert-support')).includes('Support'), 'A support link signs in once, with a banner');
      await shot(vp, 'mobile', '26-admin-support-banner', { full: false });
      await vc.clearCookies();
      await vp.goto(link.url);
      assert((await vp.textContent('.alert-err')).includes('expired'), 'The support link does not work twice');
    }
    await a.goto(BASE + '/admin/account', { waitUntil: 'networkidle' });
    assert((await a.textContent('.activity')).includes('Changed the appearance'), 'Account lists recent activity');
    await shot(a, 'desktop', '18b-admin-account-activity');
    await vc.close();
  }

  log('\n# Admin (mobile)');
  const m = await mobile.newPage();
  await m.goto(BASE + '/admin', { waitUntil: 'networkidle' });
  assert(m.url().includes('/admin/login'), 'Logged-out visit goes to login');
  await shot(m, 'mobile', '11-admin-login');
  await m.fill('input[name=email]', ADMIN.email);
  await m.fill('input[name=password]', 'wrong-password');
  await Promise.all([m.waitForNavigation(), m.click('button[type=submit]')]);
  assert((await m.textContent('.alert-err')).includes('do not match'), 'Wrong password is rejected');
  await m.fill('input[name=email]', ADMIN.email);
  await m.fill('input[name=password]', ADMIN.password);
  await Promise.all([m.waitForNavigation(), m.click('button[type=submit]')]);
  for (const [name, url] of [
    ['12-admin-dashboard', '/admin'],
    ['13-admin-products', '/admin/products'],
    ['14-admin-edit-product', `/admin/products/${newId}`],
    ['15-admin-add-product', '/admin/products/new'],
    ['16-admin-categories', '/admin/categories'],
    ['19-admin-import', '/admin/import'],
    ['17-admin-settings', '/admin/settings'],
    ['18-admin-account', '/admin/account'],
    ['22-admin-inbox', '/admin/enquiries?days=0'],
    ['23-admin-usage', '/admin/usage'],
    ['24-admin-appearance', '/admin/appearance'],
    ['25-admin-texts', '/admin/texts'],
  ]) {
    await m.goto(BASE + url, { waitUntil: 'networkidle' });
    await shot(m, 'mobile', name);
  }
  for (const [name, url] of [['01c-home-after-rebrand', '/'], ['05d-product-after-rebrand', '/p/crackle-tall-vase'], ['05g-options-after-rebrand', `/p/${OPTIONS_SLUG}`]]) {
    await m.goto(BASE + url, { waitUntil: 'networkidle' });
    await shot(m, 'mobile', name, { full: false });
  }

  // Desktop login page (needs a logged-out context).
  const anon = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const l = await anon.newPage();
  await l.goto(BASE + '/admin/login', { waitUntil: 'networkidle' });
  await shot(l, 'desktop', '11-admin-login');

  await browser.close();
  log(process.exitCode ? '\nSome checks failed.' : '\nAll checks passed.');
})();
