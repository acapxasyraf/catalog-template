// Sales team (template 1.8) end-to-end checks. Start the store on a fresh seeded DB (as for
// screenshots.cjs), then: node scripts/team.cjs [section…]. Sections run in order and build on each other.
const { chromium } = require('playwright');
const crypto = require('crypto');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const SECRET = process.env.HUB_SECRET || 'local-hub-secret-0123456789abcdefghij'; // matches .dev.vars
const SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token-123';
const OWNER = { email: 'owner@example.com', password: 'demo-password-123' };
const ALI = { name: 'Ali Rahman', email: 'ali@example.com', whatsapp: '012-345 6789', password: 'ali-password-123' };
const log = (...a) => console.log(...a);
const ok = (c, m) => { if (!c) { console.error('ASSERTION FAILED:', m); process.exitCode = 1; } else log('  ok -', m); };

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function signed(method, path, body) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const time = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', SECRET).update(`${time}\n${method}\n${path}\n${sha(text)}`).digest('hex');
  const res = await fetch(BASE + path, { method, headers: { 'x-hub-time': time, 'x-hub-signature': sig, 'content-type': 'application/json' }, body: text || undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const features = (team) => signed('POST', '/api/hub/features', { features: { team }, by: 'Test hub' });

/** A form POST from a signed-in page (same-origin, like the browser). */
async function post(page, path, form) {
  return page.request.post(BASE + path, { form, headers: { origin: BASE }, maxRedirects: 0 });
}

async function signIn(ctx, who) {
  const p = await ctx.newPage();
  await p.goto(BASE + '/admin/login');
  await p.fill('input[name=email]', who.email);
  await p.fill('input[name=password]', who.password);
  await Promise.all([p.waitForLoadState('networkidle'), p.click('form button[type=submit]')]);
  return p;
}

const sections = {};
const state = {};

sections.features = async (browser) => {
  log('# Feature switches');
  const unsigned = await fetch(BASE + '/api/hub/features', { method: 'POST', body: '{}' });
  ok(unsigned.status === 401, 'Unsigned feature change is refused');
  let st = await signed('GET', '/api/hub/status');
  ok(st.json.features && st.json.features.team.on === false, 'Sales team is off by default');
  ok(st.json.team && st.json.team.members === 0, 'Status reports the team size');
  const r = await features({ on: true, max: -3 });
  ok(r.status === 200 && r.json.features.team.on === true && r.json.features.team.max === null, 'Hub switches Sales team on; a bad cap means no cap');
  st = await signed('GET', '/api/hub/status');
  ok(st.json.features.team.on === true, 'Status shows the feature as applied');
  ok(st.json.activity.some((a) => a.action === 'feature_on'), 'Switching on is in the activity log');

  // The owner account for later sections; the first-login tour is finished through its own route.
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(BASE + '/admin/setup');
  if (p.url().endsWith('/admin/setup')) {
    await p.fill('input[name=token]', SETUP_TOKEN);
    await p.fill('input[name=email]', OWNER.email);
    await p.fill('input[name=password]', OWNER.password);
    await Promise.all([p.waitForLoadState('networkidle'), p.click('form button[type=submit]')]);
    await post(p, '/admin/guide/done', {});
  }
  await ctx.close();
};

sections.team = async (browser) => {
  log('# Team page (owner)');
  const ctx = await browser.newContext();
  const o = await signIn(ctx, OWNER);
  state.owner = o;
  await o.goto(BASE + '/admin/team');
  ok(o.url().endsWith('/admin/team'), 'Owner opens Sales team');
  ok(await o.isVisible('.side-nav a[href="/admin/team"]'), 'Sales team is in the menu');
  // A listing with owner-only fields, then hidden from the store.
  await o.goto(BASE + '/admin/products');
  const ids = await o.$$eval('.ptable-row', (as) => as.map((a) => Number(a.getAttribute('href').split('/').pop())));
  state.hiddenId = ids[0];
  state.shownId = ids[1];
  await o.goto(`${BASE}/admin/products/${state.hiddenId}`);
  ok(await o.isVisible('[data-team-only]'), 'Listing form has the "Only for your team" box');
  await o.fill('input[name=lowest_price]', '95000');
  await o.fill('textarea[name=private_note]', 'Reserved for Encik Zul, deposit paid');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('.form-product .form-actions button[type=submit]')]);
  ok((await o.inputValue('input[name=lowest_price]')) === '95000.00', 'Lowest price saved');
  state.hiddenSlug = await o.inputValue('input[name=slug]');
  await post(o, '/admin/products/bulk', { action: 'unpublish', ids: String(state.hiddenId) });
  await o.goto(`${BASE}/admin/products/${state.shownId}`);
  state.shownSlug = await o.inputValue('input[name=slug]');
  await o.fill('input[name=lowest_price]', '1');
  await o.fill('textarea[name=private_note]', 'NOTE-SHOWN-SECRET');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('.form-product .form-actions button[type=submit]')]);

  // Add Ali.
  await o.goto(BASE + '/admin/team');
  await o.fill('#add input[name=name]', ALI.name);
  await o.fill('#add input[name=email]', 'not-an-email');
  await o.$eval('#add form', (f) => { f.noValidate = true; });
  await o.fill('#add input[name=whatsapp]', ALI.whatsapp);
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#add button[type=submit]')]);
  ok((await o.textContent('.alert-err')).includes('valid login email'), 'A bad email is refused, and the form keeps what was typed');
  ok((await o.inputValue('#add input[name=name]')) === ALI.name, 'Typed name kept');
  await o.fill('#add input[name=email]', ALI.email);
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#add button[type=submit]')]);
  const link = await o.inputValue('[data-new-link] input');
  ok(/\/admin\/reset\?token=/.test(link), 'Owner gets a set-password link');
  const wa = await o.getAttribute('[data-wa-send]', 'href');
  ok(wa.startsWith('https://wa.me/60123456789?text='), 'Send on WhatsApp goes to Ali’s number in international form');
  ok(await o.isVisible('[data-member="ali-rahman"]'), 'Ali is listed with link code ali-rahman');
  ok((await o.textContent('[data-team-count]')).includes('1'), 'Team count shows 1');
  // Same email again.
  await o.fill('#add input[name=name]', 'Ali Two');
  await o.fill('#add input[name=email]', ALI.email);
  await o.fill('#add input[name=whatsapp]', '0129999999');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#add button[type=submit]')]);
  ok((await o.textContent('.alert-err')).includes('already has a login'), 'Duplicate email refused');

  // Ali sets his password from the link.
  const actx = await browser.newContext();
  const a = await actx.newPage();
  await a.goto(link);
  await a.fill('input[name=password]', ALI.password);
  await Promise.all([a.waitForLoadState('networkidle'), a.click('form button[type=submit]')]);
  ok(a.url().includes('/admin'), 'Ali is signed in after setting a password');
  const tour = JSON.parse(await a.$eval('#tour-data', (x) => x.textContent));
  ok(tour.mandatory && tour.steps.map((x) => x.id).join() === 'sales-welcome,sales-link,sales-share,sales-done', 'His first login starts the salesperson tour, not the owner’s');
  await a.goto(BASE + '/admin/stock');
  ok(a.url() === BASE + '/admin', 'Until he finishes it, admin pages lead back to the tour');
  await post(a, '/admin/guide/done', {});
  await a.goto(BASE + '/admin/guide');
  const arts = await a.$$eval('article.guide-article', (xs) => xs.map((x) => x.id));
  ok(arts.join() === 'sales-link,sales-leads', `His guide has the salesperson articles only (${arts.join()})`);
  state.ali = a;
  state.aliCtx = actx;
  const st = await signed('GET', '/api/hub/status');
  ok(st.json.team.members === 1 && st.json.team.active === 1 && st.json.admins === 1, 'Hub status: 1 salesperson, owners counted apart');
};

sections.access = async (browser) => {
  log('# What a salesperson may open');
  const a = state.ali;
  const nav = await a.$$eval('.side-nav a', (as) => as.map((x) => x.getAttribute('href')));
  ok(JSON.stringify(nav) === JSON.stringify(['/admin', '/admin/stock', '/admin/enquiries', '/admin/account', '/admin/guide']), `Salesperson menu is Overview, Stock, Leads, Account, Guide (${nav.join(' ')})`);
  for (const path of ['/admin/settings', '/admin/team', '/admin/products', '/admin/products/export.csv', '/admin/appearance', '/admin/usage', `/admin/products/${state.shownId}`]) {
    const r = await a.request.get(BASE + path, { maxRedirects: 0 });
    ok(r.status() === 302 && r.headers().location === '/admin', `GET ${path} sends a salesperson back to their overview`);
  }
  for (const [path, form] of [['/admin/products/bulk', { action: 'publish', ids: String(state.hiddenId) }], [`/admin/products/${state.shownId}/delete`, {}], ['/admin/settings', { storeName: 'Hacked' }], ['/admin/team', { name: 'X', email: 'x@x.co', whatsapp: '0123456789' }], ['/admin/enquiries/done-all', {}]]) {
    const r = await post(a, path, form);
    ok(r.status() === 403, `POST ${path} is refused (${r.status()})`);
  }
  // Forgot password goes to the owner.
  const f = await browser.newPage();
  await f.goto(BASE + '/admin/forgot');
  await f.fill('input[name=email]', ALI.email);
  await Promise.all([f.waitForLoadState('networkidle'), f.click('form button[type=submit]')]);
  await f.close();
  const st = await signed('GET', '/api/hub/status');
  ok(!st.json.resets.some((r) => r.email === ALI.email), 'A salesperson’s forgotten password never reaches the hub');
  const hubLink = await signed('POST', '/api/hub/reset-link', { by: 'Test hub' });
  ok(hubLink.json.email === OWNER.email, 'Hub reset links are for the owner only');
  await state.owner.goto(BASE + '/admin/team');
  ok(await state.owner.isVisible('[data-asked]'), 'Owner sees that Ali asked for a new password');
};

sections.stock = async () => {
  log('# Stock as a salesperson');
  const a = state.ali;
  const o = state.owner;
  await a.goto(BASE + '/admin');
  ok((await a.inputValue('.rep-link input')).endsWith('/s/ali-rahman'), 'Overview shows his personal link');
  ok(!!(await a.$('[data-qr] svg path')), 'QR code is there');
  state.qrSvg = await a.$eval('[data-qr]', (d) => d.innerHTML);
  await a.goto(BASE + '/admin/stock');
  let html = await a.content();
  ok(await a.isVisible(`[data-stock="${state.hiddenSlug}"] [data-not-on-site]`), 'Hidden listing is shown, marked "Not on the site" (default permission)');
  ok(!html.includes('95,000') && !html.includes('95000') && !html.includes('Encik Zul') && !html.includes('NOTE-SHOWN-SECRET'), 'No lowest price or private note anywhere in the page source');
  const share = await a.getAttribute(`[data-stock="${state.shownSlug}"] [data-share-wa]`, 'href');
  ok(decodeURIComponent(share).includes(`/p/${state.shownSlug}?s=ali-rahman`), 'Share on WhatsApp carries his link to the listing');
  ok(!(await a.isVisible(`[data-stock="${state.hiddenSlug}"] [data-share-wa]`)), 'A hidden listing cannot be shared');
  await a.goto(`${BASE}/admin/stock/${state.hiddenId}`);
  html = await a.content();
  ok(await a.isVisible('[data-not-on-site]') && !html.includes('Encik Zul'), 'He can open the hidden listing, still without the note');

  // Owner changes his permissions: no hidden listings, lowest price and notes on, all leads.
  const setPerms = async (perms) => {
    await o.goto(BASE + '/admin/team');
    const m = '[data-member="ali-rahman"]';
    await o.click(`${m} summary`);
    for (const k of ['hidden', 'lowest', 'notes', 'edit']) await o.setChecked(`${m} input[name=perm_${k}]`, !!perms[k]);
    await o.selectOption(`${m} select[name=perm_leads]`, perms.leads);
    await Promise.all([o.waitForLoadState('networkidle'), o.click(`${m} .form-actions button`)]);
  };
  state.setPerms = setPerms;
  await setPerms({ hidden: false, lowest: true, notes: true, edit: false, leads: 'none' });
  await a.goto(BASE + '/admin/stock');
  ok(!(await a.isVisible(`[data-stock="${state.hiddenSlug}"]`)), 'Without "hidden", the hidden listing is gone');
  ok((await a.request.get(`${BASE}/admin/stock/${state.hiddenId}`)).status() === 404, '…and its address answers 404');
  ok(/\b1\b/.test(await a.textContent(`[data-stock="${state.shownSlug}"] [data-lowest]`)), 'With "lowest price", he sees it');
  await a.goto(`${BASE}/admin/stock/${state.shownId}`);
  ok((await a.textContent('[data-private-note]')).includes('NOTE-SHOWN-SECRET'), 'With "private notes", he sees the note');
  const nav = await a.$$eval('.side-nav a', (as) => as.map((x) => x.getAttribute('href')));
  ok(!nav.includes('/admin/enquiries'), 'Leads "none": no Leads in the menu');
  const r = await a.request.get(BASE + '/admin/enquiries', { maxRedirects: 0 });
  ok(r.status() === 302, 'Leads "none": the leads page is closed');

  // Editing.
  await setPerms({ hidden: false, lowest: false, notes: false, edit: true, leads: 'own' });
  await a.goto(`${BASE}/admin/products/${state.shownId}`);
  ok(await a.isVisible('[data-visibility-note]') && !(await a.isVisible('input[name=published]')), 'Edit form: no Show in store / Feature switches for a salesperson');
  ok(!(await a.isVisible('[data-team-only]')) && !(await a.isVisible('.danger-zone')), 'Edit form: no owner-only box, no delete');
  // A crafted save that tries to change what is not his.
  const form = await a.$eval('form.form-product', (f) => Object.fromEntries(new FormData(f).entries()));
  form.price = '4321';
  form.published = '';
  form.featured = '1';
  form.lowest_price = '1';
  form.private_note = 'changed by sales';
  delete form.images;
  const res = await post(a, `/admin/products/${state.shownId}`, form);
  ok(res.status() === 302, 'His save goes through');
  await o.goto(`${BASE}/admin/products/${state.shownId}`);
  ok((await o.inputValue('input[name=price]')) === '4321.00', 'The price he changed is saved');
  ok(await o.isChecked('input[name=published]') && !(await o.isChecked('input[name=featured]')), 'Visibility and featuring are unchanged');
  ok((await o.inputValue('textarea[name=private_note]')) === 'NOTE-SHOWN-SECRET' && (await o.inputValue('input[name=lowest_price]')) === '1.00', 'Owner-only fields are unchanged');
  // A listing he adds starts hidden, and he still sees it.
  await a.goto(BASE + '/admin/products/new');
  await a.fill('input[name=title]', 'Honda Civic 1.5 TC 2019');
  await a.fill('input[name=price]', '99000');
  await Promise.all([a.waitForLoadState('networkidle'), a.click('.form-product .form-actions button[type=submit]')]);
  state.aliAddedId = Number(a.url().match(/products\/(\d+)/)[1]);
  await a.goto(BASE + '/admin/stock?q=civic');
  ok((await a.textContent('.stock-list')).includes('Added by you'), 'His new listing is hidden, marked as waiting for the owner, and he still sees it');
  const pub = await fetch(BASE + '/products?q=civic').then((x) => x.text());
  ok(!pub.includes('Honda Civic 1.5 TC 2019'), 'It is not on the public site');
  await setPerms({ hidden: true, lowest: false, notes: false, edit: false, leads: 'own' });
};

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const tap = (page, method = 'whatsapp') => page.evaluate(async (m) => {
  const a = document.querySelector('article[data-product-id]');
  await fetch('/api/enquiry', { method: 'POST', body: JSON.stringify({ product_id: a ? Number(a.dataset.productId) : null, method: m, lang: 'en' }) });
}, method);

sections.routing = async (browser) => {
  log('# Personal links (buyers)');
  const ctx = await browser.newContext({ userAgent: UA });
  const b = await ctx.newPage();
  const r = await b.request.get(BASE + '/s/ali-rahman', { maxRedirects: 0 });
  ok(r.status() === 302 && r.headers().location === '/' && /rep=ali-rahman/.test(r.headers()['set-cookie'] || ''), '/s/ali-rahman remembers Ali and opens the home page');
  await b.goto(BASE + '/s/ali-rahman');
  ok(await b.isVisible('[data-rep="ali-rahman"]'), 'Pages show "Your salesperson: Ali Rahman"');
  await b.goto(`${BASE}/p/${state.shownSlug}`);
  const wa = await b.getAttribute('.contactbar a[data-track=whatsapp], a[data-track=whatsapp]', 'href');
  ok(wa.startsWith('https://wa.me/60123456789?'), 'Listing WhatsApp button goes to Ali');
  const ld = await b.$$eval('script[type="application/ld+json"]', (xs) => xs.map((x) => x.textContent).join(''));
  ok(!ld.includes('60123456789') && !ld.includes('345 6789'), 'Structured data keeps the store’s own number');
  await tap(b);
  await b.goto(`${BASE}/p/${state.shownSlug}?s=ali-rahman`);
  ok(b.url() === `${BASE}/p/${state.shownSlug}`, '?s= is dropped from the address after it is remembered');
  // The lead is his.
  const o = state.owner;
  await o.goto(BASE + '/admin/enquiries');
  ok((await o.textContent('.inbox, main')).includes('Ali Rahman'), 'Owner inbox names Ali on the lead');
  await state.ali.goto(BASE + '/admin/enquiries');
  ok((await state.ali.$$('.inbox-row')).length === 1, 'Ali sees his one lead');
  // A buyer without a link, and an unknown code.
  const plain = await (await browser.newContext({ userAgent: UA.replace('17_0', '17_4') })).newPage(); // another visitor
  await plain.goto(`${BASE}/p/${state.shownSlug}?s=nobody`);
  ok(!(await plain.isVisible('.rep-bar')), 'An unknown code is ignored');
  const wa2 = await plain.getAttribute('a[data-track=whatsapp]', 'href');
  ok(!wa2.includes('60123456789'), 'Without a link, WhatsApp goes to the store');
  await tap(plain);
  await state.ali.goto(BASE + '/admin/enquiries');
  ok((await state.ali.$$('.inbox-row')).length === 1, 'Store leads are not in Ali’s list');
  state.buyer = b;
};

sections.private = async () => {
  log('# Owner-only fields never reach buyers');
  const pages = [`/p/${state.shownSlug}`, `/p/${state.shownSlug}.md`, '/llms.txt', '/feeds/products.xml', '/sitemap.xml', '/products', '/'];
  for (const p of pages) {
    const txt = await fetch(BASE + p).then((x) => x.text());
    ok(!txt.includes('NOTE-SHOWN-SECRET') && !txt.includes('Encik Zul') && !/lowest/i.test(txt), `${p} has no private note or lowest price`);
  }
  const found = await fetch(BASE + '/products?q=NOTE-SHOWN-SECRET').then((x) => x.text());
  ok(!found.includes(`/p/${state.shownSlug}`), 'Searching for words in a private note finds nothing');
  // Owner CSV keeps them; a salesperson cannot export.
  const csv = await (await state.owner.request.get(BASE + '/admin/products/export.csv')).text();
  ok(/lowest_price/.test(csv.split('\n')[0]) && /private_note/.test(csv.split('\n')[0]) && csv.includes('NOTE-SHOWN-SECRET'), 'Owner CSV export has lowest_price and private_note');
};

sections.reporting = async () => {
  log('# Owner reports');
  const o = state.owner;
  await o.goto(BASE + '/admin');
  const card = await o.textContent('[data-team-leads]');
  ok(/Ali Rahman\s*1(?!\d)/.test(card) && /No salesperson \(the store\)\s*\d+/.test(card), 'Overview: leads by salesperson (Ali 1, then the store’s own)');
  await o.goto(BASE + '/admin/enquiries?rep=-1');
  ok((await o.$$('.inbox-row')).length > 0 && !(await o.$('[data-rep-name]')), 'Inbox filter: the store’s own leads, none of Ali’s');
  const csv = await (await o.request.get(BASE + '/admin/enquiries/export.csv')).text();
  ok(/Salesperson/.test(csv.split('\n')[0]) && csv.includes('Ali Rahman'), 'Enquiries CSV has a Salesperson column');
  await o.goto(BASE + '/admin/products?q=civic');
  ok((await o.textContent('[data-added-by]')).includes('Ali Rahman'), 'Owner list: "Added by Ali Rahman: waiting for you"');
  await o.goto(BASE + '/admin/account');
  ok((await o.textContent('main')).includes('Added a salesperson'), 'Activity log names the team changes');
};

sections.lifecycle = async (browser) => {
  log('# Cap, switching off and removing');
  const o = state.owner;
  await features({ on: true, max: 1 });
  await o.goto(BASE + '/admin/team');
  ok((await o.textContent('[data-team-count]')).includes('1 of 1'), 'Count shows the cap');
  ok((await o.textContent('#add')).includes('allows 1'), 'At the cap, adding is closed with the reason');
  const r = await post(o, '/admin/team', { name: 'Bob', email: 'bob@example.com', whatsapp: '0131111111' });
  ok(r.status() === 400, 'Adding over the cap is refused by the server too');
  // Switch Ali off: signed out, his link goes to the store.
  await o.click('[data-member="ali-rahman"] summary');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-member="ali-rahman"] form[action$="/active"] button')]);
  await state.ali.goto(BASE + '/admin/stock');
  ok(state.ali.url().includes('/admin') && (await state.ali.isVisible('input[name=password]')), 'Switched off: Ali is signed out');
  await state.buyer.goto(`${BASE}/p/${state.shownSlug}`);
  ok(!(await state.buyer.isVisible('.rep-bar')) && !(await state.buyer.getAttribute('a[data-track=whatsapp]', 'href')).includes('60123456789'), 'Switched off: his buyers reach the store');
  const login = await browser.newPage();
  await login.goto(BASE + '/admin/login');
  await login.fill('input[name=email]', ALI.email);
  await login.fill('input[name=password]', ALI.password);
  await Promise.all([login.waitForLoadState('networkidle'), login.click('form button[type=submit]')]);
  ok((await login.textContent('.alert-err, .alert')).includes('switched off'), 'Switched off: login refused with the reason');
  // Lower the cap below the active count: nobody is switched off, switching on is refused.
  await o.goto(BASE + '/admin/team');
  await o.click('[data-member="ali-rahman"] summary');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-member="ali-rahman"] form[action$="/active"] button')]);
  ok((await o.textContent('[data-member="ali-rahman"] .chip')).includes('Active'), 'Switched back on');
  await features({ on: true, max: null });
  await post(o, '/admin/team', { name: 'Bob Tan', email: 'bob@example.com', whatsapp: '0131111111', perm_leads: 'own' });
  await features({ on: true, max: 1 });
  await o.goto(BASE + '/admin/team');
  ok((await o.textContent('[data-team-count]')).includes('2 of 1'), 'Cap lowered below the team: both stay active');
  await o.click('[data-member="bob-tan"] summary');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-member="bob-tan"] form[action$="/active"] button')]);
  await o.click('[data-member="bob-tan"] summary');
  ok(await o.isDisabled('[data-member="bob-tan"] form[action$="/active"] button'), 'Over the cap, switching someone back on is not offered');
  const on = await post(o, `/admin/team/${await o.getAttribute('[data-member="bob-tan"] form[action$="/active"]', 'action').then((x) => x.split('/')[3])}/active`, { active: '1' });
  ok(on.status() === 409, 'Over the cap, switching on is refused by the server');
  // Feature off: Team page gone, Ali signed out, buyers reach the store; nothing deleted.
  await features({ on: true, max: null });
  state.ali = await signIn(await browser.newContext(), ALI);
  await features({ on: false, max: null });
  await o.goto(BASE + '/admin/team');
  ok(o.url().endsWith('/admin') && !(await o.isVisible('.side-nav a[href="/admin/team"]')), 'Feature off: no Team page');
  await state.ali.goto(BASE + '/admin/stock');
  ok(await state.ali.isVisible('input[name=password]'), 'Feature off: salespeople signed out');
  await state.buyer.goto(BASE + '/s/ali-rahman');
  ok(!(await state.buyer.isVisible('.rep-bar')), 'Feature off: personal links go to the store');
  await features({ on: true, max: null });
  await o.goto(BASE + '/admin/team');
  ok(await o.isVisible('[data-member="ali-rahman"]') && await o.isVisible('[data-member="bob-tan"]'), 'Feature back on: the team is still there');
  // Remove Bob: login gone, past leads keep the name.
  await o.click('[data-member="bob-tan"] summary');
  o.once('dialog', (d) => d.accept());
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-member="bob-tan"] form[action$="/remove"] button')]);
  ok(!(await o.isVisible('[data-member="bob-tan"]')), 'Removed from the list');
  const st = await signed('GET', '/api/hub/status');
  ok(st.json.team.members === 1, 'Hub status counts 1 member after removing');
  await o.goto(BASE + '/admin/enquiries');
  ok((await o.textContent('main')).includes('Ali Rahman'), 'Past leads keep the salesperson’s name');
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
  log(process.exitCode ? 'Some checks FAILED' : 'All team checks passed');
})();
