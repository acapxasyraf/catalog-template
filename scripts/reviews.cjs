// Reviews (template 1.9) end-to-end checks. Start the store on a fresh seeded DB (as for
// screenshots.cjs), then: node scripts/reviews.cjs [section…]. Sections run in order and build on each other.
const { chromium } = require('playwright');
const crypto = require('crypto');
const { execSync } = require('child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const SECRET = process.env.HUB_SECRET || 'local-hub-secret-0123456789abcdefghij'; // matches .dev.vars
const SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token-123';
const OWNER = { email: 'owner@example.com', password: 'demo-password-123' };
const ALI = { name: 'Ali Rahman', email: 'ali@example.com', whatsapp: '012-345 6789', password: 'ali-password-123' };
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const NOTE = 'PRIVATE-NOTE-7731 the gearbox was noisy';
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
const features = (f) => signed('POST', '/api/hub/features', { features: { team: { on: false }, reviews: { on: false }, ...f }, by: 'test' });

/** Runs SQL on the local store database (for states a browser cannot reach, such as an expired link). */
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const rows = (q) => JSON.parse(sql(q))[0].results;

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

sections.switch = async (browser) => {
  log('# Switch from the hub');
  let st = await signed('GET', '/api/hub/status');
  ok(st.json.features.reviews && st.json.features.reviews.on === false, 'Reviews are off by default');
  ok(st.json.reviews && st.json.reviews.total === 0 && st.json.reviews.average === null, 'Status reports review counts');
  ok((await fetch(BASE + '/reviews')).status === 404, 'Off: /reviews is not there');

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
  await p.goto(BASE + '/admin/reviews');
  ok(new URL(p.url()).pathname === '/admin', 'Off: /admin/reviews leads to the overview');

  const r = await features({ reviews: { on: true } });
  ok(r.status === 200 && r.json.features.reviews.on === true && r.json.features.team.on === false, 'Hub switches Reviews on');
  st = await signed('GET', '/api/hub/status');
  ok(st.json.features.reviews.on === true, 'Status shows Reviews on');
  ok(st.json.activity.some((a) => a.action === 'feature_on' && a.detail.startsWith('reviews · ')), 'Activity names the reviews feature');
  await p.goto(BASE + '/admin/reviews');
  ok(new URL(p.url()).pathname === '/admin/reviews', 'On: owner opens Reviews');
  ok(await p.isVisible('.side-nav a[href="/admin/reviews"]'), 'Reviews is in the menu');

  await features({ reviews: { on: false } });
  await p.goto(BASE + '/admin/reviews');
  ok(new URL(p.url()).pathname === '/admin', 'Switched off again: no Reviews page');
  await features({ reviews: { on: true }, team: { on: true } });
  await ctx.close();
};

sections.links = async (browser) => {
  log('# Review links');
  const octx = await browser.newContext();
  const o = await signIn(octx, OWNER);
  state.octx = octx;
  state.owner = o;
  // Ali, a salesperson (Sales team was switched on at the end of the previous section).
  await o.goto(BASE + '/admin/team');
  await o.fill('#add input[name=name]', ALI.name);
  await o.fill('#add input[name=email]', ALI.email);
  await o.fill('#add input[name=whatsapp]', ALI.whatsapp);
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#add button[type=submit]')]);
  const reset = await o.inputValue('[data-new-link] input');
  const actx = await browser.newContext();
  const a = await actx.newPage();
  await a.goto(reset);
  await a.fill('input[name=password]', ALI.password);
  await Promise.all([a.waitForLoadState('networkidle'), a.click('form button[type=submit]')]);
  await post(a, '/admin/guide/done', {});
  state.ali = a;
  state.aliId = rows("SELECT id FROM team_members WHERE email = 'ali@example.com' OR name = 'Ali Rahman'")[0].id;

  // Owner asks from the first enquiry that has a listing.
  await o.goto(BASE + '/admin/enquiries?status=all');
  const row = o.locator('.inbox-row', { has: o.locator('.inbox-product') }).first();
  const enquiryId = Number((await row.getAttribute('id')).slice(1));
  await Promise.all([o.waitForLoadState('networkidle'), row.locator('[data-ask-review]').click()]);
  const link1 = await o.inputValue('[data-review-link] input');
  ok(/\/r\/[A-Za-z0-9_-]{40,}$/.test(link1), 'Owner gets a one-time review link');
  const wa = await o.getAttribute('[data-wa-send]', 'href');
  ok(wa.startsWith('https://wa.me/?text=') && decodeURIComponent(wa).includes(link1), 'Send on WhatsApp carries the link');
  ok(rows('SELECT COUNT(*) AS n FROM review_links')[0].n === 1, 'Only the hash is stored, one link');
  ok(!sql('SELECT id FROM review_links').includes(link1.split('/r/')[1]), 'The token itself is not in the database');
  // Asking again for the same enquiry cancels the first link.
  await o.goto(BASE + '/admin/enquiries?status=all');
  await Promise.all([o.waitForLoadState('networkidle'), o.locator(`#e${enquiryId} [data-ask-review]`).click()]);
  state.link = await o.inputValue('[data-review-link] input');
  state.link1 = link1;
  state.enquiryId = enquiryId;
  ok(rows(`SELECT COUNT(*) AS n FROM review_links WHERE enquiry_id = ${enquiryId} AND cancelled_at IS NOT NULL`)[0].n === 1, 'Asking again cancels the earlier link');
  ok(rows("SELECT COUNT(*) AS n FROM activity WHERE action = 'review_link'")[0].n === 2, 'Each link is in the activity log');

  // Ali asks from his stock; a forged member id is ignored.
  await a.goto(BASE + '/admin/stock');
  ok(await a.isVisible('[data-ask-review]'), 'Salesperson sees Ask for a review on stock');
  const pid = Number(await a.locator('.stock-row form.ask-review input[name=product]').first().getAttribute('value'));
  state.productId = pid;
  const r = await post(a, '/admin/reviews/link', { product: String(pid), member: '999' });
  ok(r.status() === 200, 'Salesperson can make a link');
  ok(rows('SELECT team_member_id AS m FROM review_links ORDER BY created_at DESC, rowid DESC LIMIT 1')[0].m === state.aliId, 'The link is credited to Ali whatever the form says');
  state.aliLink = (await r.text()).match(/value="([^"]*\/r\/[^"]+)"/)[1];
  // A hidden listing he may not see (hidden listings not allowed): refused, its title never shown.
  const hiddenId = rows(`SELECT id FROM products WHERE id <> ${pid} ORDER BY id LIMIT 1`)[0].id;
  const hiddenTitle = rows(`SELECT title FROM products WHERE id = ${hiddenId}`)[0].title;
  sql(`UPDATE products SET published = 0 WHERE id = ${hiddenId}`);
  const perms = rows(`SELECT perms FROM team_members WHERE id = ${state.aliId}`)[0].perms;
  sql(`UPDATE team_members SET perms = json_set(COALESCE(NULLIF(perms, ''), '{}'), '$.hidden', json('false')) WHERE id = ${state.aliId}`);
  const linksBefore = rows('SELECT COUNT(*) AS n FROM review_links')[0].n;
  const hid = await post(a, '/admin/reviews/link', { product: String(hiddenId) });
  ok(hid.status() === 404 && !(await hid.text()).includes(hiddenTitle) && rows('SELECT COUNT(*) AS n FROM review_links')[0].n === linksBefore, 'Salesperson cannot ask about a hidden listing he may not see');
  sql(`UPDATE products SET published = 1 WHERE id = ${hiddenId}`);
  sql(`UPDATE team_members SET perms = '${perms}' WHERE id = ${state.aliId}`);
  // An enquiry that is not his (leads: own) is refused.
  const other = await post(a, '/admin/reviews/link', { enquiry: String(enquiryId) });
  ok(other.status() === 404, 'Salesperson cannot ask a buyer of someone else’s lead');
  // Owner-only parts stay closed to Ali.
  await a.goto(BASE + '/admin/reviews');
  ok(new URL(a.url()).pathname === '/admin', 'Salesperson has no Reviews page');
};

sections.buyer = async (browser) => {
  log('# Buyer reviews through a link');
  const bctx = await browser.newContext({ userAgent: PHONE, viewport: { width: 390, height: 800 } });
  const b = await bctx.newPage();
  let r = await b.goto(state.link1);
  ok(r.status() === 410 && (await b.textContent('h1')).includes('already been used or has expired'), 'A cancelled link says it cannot be used');
  r = await b.goto(state.link);
  ok(r.status() === 200 && (await b.getAttribute('meta[name=robots]', 'content')).includes('noindex'), 'The review page opens and is not indexed');
  ok(await b.isVisible('[data-review-product]'), 'It shows the listing the buyer asked about');
  // Missing rating: error, typed text kept.
  await b.fill('textarea[name=body]', 'Typed before the stars');
  await b.fill('input[name=name]', 'Siti');
  await b.evaluate(() => { document.querySelector('[data-review-form]').noValidate = true; });
  await Promise.all([b.waitForLoadState('networkidle'), b.click('[data-review-form] button[type=submit]')]);
  ok(await b.isVisible('[data-error=rating]') && (await b.inputValue('textarea[name=body]')) === 'Typed before the stars', 'No stars: asked again, text kept');
  // A real review, with markup that must stay text and a private note.
  await b.click('label[for=star-5]');
  ok(await b.isChecked('#star-5'), 'Tapping the fifth star picks 5');
  await b.fill('textarea[name=body]', 'Great car <b>bold</b><script>window.__pwned=1</script> and honest seller');
  await b.fill('input[name=name]', 'Siti <i>A</i>');
  await b.fill('textarea[name=note]', NOTE);
  await Promise.all([b.waitForLoadState('networkidle'), b.click('[data-review-form] button[type=submit]')]);
  ok(await b.isVisible('[data-review-thanks]'), 'Thank-you page');
  const rev = rows('SELECT * FROM reviews');
  ok(rev.length === 1 && rev[0].status === 'waiting' && rev[0].source === 'link' && rev[0].rating === 5 && rev[0].product_id, 'Stored, waiting for the owner, with the listing');
  ok(rev[0].private_note === NOTE && rev[0].body.includes('<script>'), 'Stored as typed (escaped when shown)');
  state.reviewId = rev[0].id;
  // The same link again (another tab, a double tap): refused, still one review.
  const again = await bctx.request.post(state.link, { form: { rating: '1', name: 'Again', body: '', note: '' }, maxRedirects: 0 });
  ok(again.status() === 410 && rows('SELECT COUNT(*) AS n FROM reviews')[0].n === 1, 'A link works once');
  ok(rows("SELECT COUNT(*) AS n FROM activity WHERE action = 'review_received'")[0].n === 1, 'Received review is in the activity log');
  // Ali's link credits him.
  await b.goto(state.aliLink);
  ok((await b.textContent('[data-review-member]')).includes('Ali Rahman'), 'Ali’s link names him');
  await b.click('label[for=star-4]');
  await b.fill('input[name=name]', 'Ahmad');
  await Promise.all([b.waitForLoadState('networkidle'), b.click('[data-review-form] button[type=submit]')]);
  const ali = rows('SELECT team_member_id AS m, team_member_name AS n FROM reviews WHERE name = \'Ahmad\'')[0];
  ok(ali && ali.m === state.aliId && ali.n === 'Ali Rahman', 'Review credited to Ali');
  // An expired link.
  const o = state.owner;
  // (Made without opening the Reviews page, which would mark the reviews as seen.)
  const old = (await (await post(o, '/admin/reviews/link', {})).text()).match(/value="([^"]*\/r\/[^"]+)"/)[1];
  sql('UPDATE review_links SET expires_at = 1 WHERE used_at IS NULL AND cancelled_at IS NULL');
  r = await b.goto(old);
  ok(r.status() === 410, 'An expired link says so');
  await bctx.close();
};

sections.owner = async (browser) => {
  log('# Owner Reviews page');
  const o = state.owner;
  await o.goto(BASE + '/admin');
  ok((await o.textContent('[data-reviews-count]')).trim() === '2', 'Menu counts 2 unseen reviews');
  await o.goto(BASE + '/admin/reviews');
  ok(new URL(o.url()).searchParams.get('f') === null && (await o.getAttribute('[data-tab=waiting]', 'aria-current')) === 'page', 'Opens on Waiting');
  const card = `[data-review="${state.reviewId}"]`;
  ok((await o.textContent(`${card} [data-private-note]`)).includes(NOTE), 'Owner reads the private note');
  ok((await o.textContent(`${card} .review-body`)).includes('<script>') && (await o.evaluate(() => window.__pwned)) === undefined, 'Markup in a review is shown as text');
  ok((await o.textContent(`${card} [data-source]`)).includes('review link'), 'Marked as from a review link');
  await o.goto(BASE + '/admin');
  ok(!(await o.isVisible('[data-reviews-count]')), 'After opening the page, nothing counts as new');
  // Show, reply, hide, show again.
  await o.goto(BASE + '/admin/reviews?f=waiting');
  await Promise.all([o.waitForLoadState('networkidle'), o.click(`${card} [data-show]`)]);
  ok(rows(`SELECT status FROM reviews WHERE id = ${state.reviewId}`)[0].status === 'shown', 'Show on the site');
  await o.goto(BASE + '/admin/reviews?f=shown');
  await o.fill(`${card} textarea[name=reply]`, 'Thank you Siti, drive safe!');
  await Promise.all([o.waitForLoadState('networkidle'), o.click(`${card} .review-reply button`)]);
  ok((await o.inputValue(`${card} textarea[name=reply]`)) === 'Thank you Siti, drive safe!', 'Reply saved and editable');
  await Promise.all([o.waitForLoadState('networkidle'), o.click(`${card} [data-hide]`)]);
  ok(rows(`SELECT status FROM reviews WHERE id = ${state.reviewId}`)[0].status === 'hidden', 'Hide from the site');
  await o.goto(BASE + '/admin/reviews?f=hidden');
  await Promise.all([o.waitForLoadState('networkidle'), o.click(`${card} [data-show]`)]);
  // Ali's review shown too.
  const aliReview = rows("SELECT id FROM reviews WHERE name = 'Ahmad'")[0].id;
  await post(o, `/admin/reviews/${aliReview}/show`, {});
  await o.goto(BASE + '/admin/reviews?f=shown');
  ok((await o.textContent('[data-review-averages]')).includes('4.5'), 'Average over the reviews: 4.5');
  // Settings save and come back.
  await o.goto(BASE + '/admin/reviews');
  await o.check('#review-settings input[name=auto]');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#review-settings button[type=submit]')]);
  ok(await o.isChecked('#review-settings input[name=auto]'), 'Settings saved');
  // With auto on, a new link review is shown at once but still counts as unseen once.
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-ask-general] button')]);
  const link = await o.inputValue('[data-review-link] input');
  const bctx = await browser.newContext({ userAgent: PHONE });
  const b = await bctx.newPage();
  await b.goto(link);
  await b.click('label[for=star-3]');
  await b.fill('input[name=name]', 'Auto Person');
  await Promise.all([b.waitForLoadState('networkidle'), b.click('[data-review-form] button[type=submit]')]);
  ok((await b.textContent('[data-review-thanks]')).includes('now on our site'), 'Buyer told the review is on the site');
  await bctx.close();
  const auto = rows("SELECT id, status, seen_at FROM reviews WHERE name = 'Auto Person'")[0];
  ok(auto.status === 'shown' && auto.seen_at === null, 'Auto: shown, still unseen');
  await o.goto(BASE + '/admin');
  ok((await o.textContent('[data-reviews-count]')).trim() === '1', 'Menu counts it once');
  // Delete it, and switch auto off again.
  await o.goto(BASE + '/admin/reviews?f=shown');
  o.once('dialog', (d) => d.accept());
  await Promise.all([o.waitForLoadState('networkidle'), o.click(`[data-review="${auto.id}"] [data-delete]`)]);
  ok(rows(`SELECT COUNT(*) AS n FROM reviews WHERE id = ${auto.id}`)[0].n === 0, 'Delete removes the review');
  await o.uncheck('#review-settings input[name=auto]');
  await Promise.all([o.waitForLoadState('networkidle'), o.click('#review-settings button[type=submit]')]);
  // Unused links: new link and cancel.
  await o.goto(BASE + '/admin/reviews?f=links');
  const before = await o.locator('.review-links li').count();
  await Promise.all([o.waitForLoadState('networkidle'), o.click('[data-ask-general] button')]);
  await o.goto(BASE + '/admin/reviews?f=links');
  ok((await o.locator('.review-links li').count()) === before + 1, 'An unused link is listed');
  await Promise.all([o.waitForLoadState('networkidle'), o.locator('.review-links li').first().locator('button', { hasText: 'New link' }).click()]);
  ok(await o.isVisible('[data-review-link] input'), 'New link shows a fresh link');
  await o.goto(BASE + '/admin/reviews?f=links');
  ok((await o.locator('.review-links li').count()) === before + 1, 'The old one was replaced, not added to');
  await Promise.all([o.waitForLoadState('networkidle'), o.locator('.review-links li').first().locator('button', { hasText: 'Cancel' }).click()]);
  ok((await o.locator('.review-links li').count()) === before, 'Cancel removes it');
  // Deleting the listing keeps its reviews.
  const pid = rows(`SELECT product_id FROM reviews WHERE id = ${state.reviewId}`)[0].product_id;
  state.reviewSlug = rows(`SELECT slug FROM products WHERE id = ${pid}`)[0].slug;
  state.reviewProduct = pid;
  const acts = rows("SELECT action FROM activity WHERE action LIKE 'review%' OR action = 'reviews_settings'").map((a) => a.action);
  ok(['review_shown', 'review_hidden', 'review_replied', 'review_deleted', 'reviews_settings'].every((a) => acts.includes(a)), 'Owner actions are in the activity log');
};

sections.public = async (browser) => {
  log('# What buyers see');
  const vctx = await browser.newContext({ userAgent: PHONE });
  const v = await vctx.newPage();
  const pages = ['/reviews', '/', '/about', `/p/${state.reviewSlug}`];
  await v.goto(BASE + '/reviews');
  ok((await v.textContent('main')).includes('Great car <b>bold</b><script>') && (await v.evaluate(() => window.__pwned)) === undefined, '/reviews shows the review, markup as text');
  ok((await v.textContent('[data-review-score]')).includes('4.5 from 2 reviews'), 'Average and count');
  ok((await v.textContent('main')).includes('Reply from'), 'The owner’s reply is shown');
  ok((await v.textContent('[data-served-by]')).includes('Ali Rahman'), 'Served by Ali on his buyer’s review');
  await v.goto(BASE + '/');
  ok(await v.isVisible('[data-section=reviews] [data-public-review]'), 'Home page Reviews section');
  ok(await v.isVisible('[data-footer-reviews]'), 'Footer links to the reviews');
  await v.goto(BASE + '/about');
  ok((await v.getAttribute('[data-review-score]', 'href')).endsWith('/reviews'), 'About page shows the average with a link');
  await v.goto(BASE + `/p/${state.reviewSlug}`);
  ok((await v.textContent('#reviews')).includes('Siti'), 'The listing shows its own review');
  // The private note never reaches buyers, crawlers or feeds.
  const leaks = [];
  for (const path of [...pages, `/p/${state.reviewSlug}.md`, '/llms.txt', '/sitemap-pages.xml', '/feeds/products.xml', '/ms/reviews']) {
    const body = await (await fetch(BASE + path, { headers: { 'user-agent': PHONE } })).text();
    if (body.includes('PRIVATE-NOTE-7731')) leaks.push(path);
  }
  ok(leaks.length === 0, `Private note appears on no public page (${leaks.join(', ') || 'none'})`);
  ok((await (await fetch(BASE + '/sitemap-pages.xml')).text()).includes('/reviews</loc>'), 'Sitemap lists /reviews');
  ok(!(await (await fetch(BASE + `/p/${state.reviewSlug}`)).text()).includes('"aggregateRating"'), 'No star markup for search engines');
  // Ali switched off: his name leaves the public card, stays in the admin.
  const o = state.owner;
  await post(o, `/admin/team/${state.aliId}/active`, { active: '0' });
  await v.goto(BASE + '/reviews');
  ok(!(await v.isVisible('[data-served-by]')), 'Switched-off salesperson is no longer named publicly');
  await o.goto(BASE + '/admin/reviews?f=shown');
  ok((await o.textContent('main')).includes('via Ali Rahman'), 'The admin still says who brought the buyer');
  await post(o, `/admin/team/${state.aliId}/active`, { active: '1' });
  // Show off: all gone; on again: back.
  await post(o, '/admin/reviews/settings', { auto: '0', average: '1' });
  ok((await fetch(BASE + '/reviews')).status === 404, 'Show off: /reviews is gone');
  await v.goto(BASE + '/');
  ok(!(await v.isVisible('[data-section=reviews]')) && !(await v.isVisible('[data-footer-reviews]')), 'Show off: no home section, no footer link');
  await v.goto(BASE + `/p/${state.reviewSlug}`);
  ok(!(await v.isVisible('#reviews')), 'Show off: no listing reviews');
  await post(o, '/admin/reviews/settings', { show: '1', average: '1' });
  ok((await fetch(BASE + '/reviews')).status === 200, 'Show on again: back as they were');
  // Average off: no score, reviews stay.
  await post(o, '/admin/reviews/settings', { show: '1' });
  await v.goto(BASE + '/reviews');
  ok(!(await v.isVisible('[data-review-score]')) && (await v.isVisible('[data-public-review]')), 'Average off: reviews without the score');
  await post(o, '/admin/reviews/settings', { show: '1', average: '1' });
  // The feature switched off from the hub: everything goes, buttons too; nothing is deleted.
  await features({ reviews: { on: false }, team: { on: true } });
  ok((await fetch(BASE + '/reviews')).status === 404 && (await fetch(BASE + state.link.replace(BASE, ''))).status === 404, 'Feature off: /reviews and review links are gone');
  await v.goto(BASE + '/');
  ok(!(await v.isVisible('[data-section=reviews]')), 'Feature off: no home section');
  await o.goto(BASE + '/admin/enquiries');
  ok(!(await o.isVisible('[data-ask-review]')), 'Feature off: no Ask for a review buttons');
  await features({ reviews: { on: true }, team: { on: true } });
  ok(rows('SELECT COUNT(*) AS n FROM reviews')[0].n === 2, 'Feature on again: the reviews are still there');
  // Deleting the listing keeps its review, without the listing.
  await post(o, `/admin/products/${state.reviewProduct}/delete`, {});
  const kept = rows(`SELECT product_id FROM reviews WHERE id = ${state.reviewId}`)[0];
  ok(kept && kept.product_id === null, 'A deleted listing’s review stays, without the listing');
  await v.goto(BASE + '/reviews');
  ok((await v.textContent('main')).includes('Siti'), 'and is still on /reviews');
  await vctx.close();
};

sections.open = async (browser) => {
  log('# Open review form');
  const o = state.owner;
  const vctx = await browser.newContext({ userAgent: PHONE.replace('17_0', '17_5') });
  const v = await vctx.newPage();
  await v.goto(BASE + '/reviews');
  ok(!(await v.isVisible('[data-open-review]')), 'No open form by default');
  ok((await fetch(BASE + '/reviews', { method: 'POST', headers: { 'user-agent': PHONE }, body: new URLSearchParams({ rating: '5', name: 'X' }) })).status === 404, 'Posting is refused while it is off');
  await post(o, '/admin/reviews/settings', { show: '1', average: '1', open: '1', auto: '1' });
  await v.goto(BASE + '/reviews');
  ok(await v.isVisible('[data-open-review]'), 'Owner switches the open form on');
  await v.click('[data-open-review] label[for=star-2]');
  await v.fill('[data-open-review] input[name=name]', 'Passer-by');
  await v.fill('[data-open-review] textarea[name=body]', 'Never bought, just saying');
  await Promise.all([v.waitForLoadState('networkidle'), v.click('[data-open-review] button[type=submit]')]);
  ok((await v.textContent('[data-review-thanks]')).includes('owner will read it'), 'Thanks: the owner reads it first');
  const open = rows("SELECT status, source, visitor FROM reviews WHERE name = 'Passer-by'")[0];
  ok(open && open.status === 'waiting' && open.source === 'open' && open.visitor, 'Saved as unverified, waiting, even with auto-publish on');
  // Same visitor again today.
  await v.goto(BASE + '/reviews');
  await v.click('[data-open-review] label[for=star-5]');
  await v.fill('[data-open-review] input[name=name]', 'Passer-by again');
  await Promise.all([v.waitForLoadState('networkidle'), v.click('[data-open-review] button[type=submit]')]);
  ok((await v.textContent('[data-open-review]')).includes('already wrote a review today') && rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Passer-by again'")[0].n === 0, 'One open review per visitor a day');
  // Honeypot and bots.
  const hp = await fetch(BASE + '/reviews', { method: 'POST', headers: { origin: BASE, 'user-agent': PHONE.replace('17_0', '16_1'), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '1', name: 'Spam', website: 'http://spam.example' }) });
  ok(hp.status === 200 && rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Spam'")[0].n === 0, 'Hidden field filled: pretends success, stores nothing');
  const bot = await fetch(BASE + '/reviews', { method: 'POST', headers: { origin: BASE, 'user-agent': 'python-requests/2.31', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '1', name: 'Bot' }) });
  ok(bot.status === 403 && rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Bot'")[0].n === 0, 'Bots are refused');
  // Another website cannot post the form from its visitors' browsers.
  const cross = await fetch(BASE + '/reviews', { method: 'POST', headers: { origin: 'https://elsewhere.example', 'user-agent': PHONE.replace('17_0', '14_4'), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '1', name: 'Cross-site' }) });
  const noOrigin = await fetch(BASE + '/reviews', { method: 'POST', headers: { 'user-agent': PHONE.replace('17_0', '14_3'), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '1', name: 'Cross-site' }) });
  ok(cross.status === 403 && noOrigin.status === 403 && rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Cross-site'")[0].n === 0, 'Posts from another site (or with no origin) are refused');
  // The store's daily cap: 20 open reviews a day, then everyone is asked to come back tomorrow.
  sql("INSERT INTO reviews (rating, name, source, status, visitor) SELECT 3, 'Filler', 'open', 'waiting', 'v' || value FROM json_each('[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19]')");
  const busy = await fetch(BASE + '/reviews', { method: 'POST', headers: { origin: BASE, 'user-agent': PHONE.replace('17_0', '15_2'), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '4', name: 'Twenty-first' }) });
  ok(busy.status === 429 && (await busy.text()).includes('many reviews today'), 'Past 20 open reviews a day, the form asks to come back tomorrow');
  sql("DELETE FROM reviews WHERE name = 'Filler'");
  // Shown by the owner: labelled unverified.
  const id = rows("SELECT id FROM reviews WHERE name = 'Passer-by'")[0].id;
  await post(o, `/admin/reviews/${id}/show`, {});
  await v.goto(BASE + '/reviews');
  ok((await v.textContent(`[data-public-review="${id}"]`)).includes('Unverified'), 'Shown open reviews say Unverified');
  await o.goto(BASE + '/admin/reviews?f=shown');
  ok((await o.textContent(`[data-review="${id}"] [data-source]`)).includes('Unverified'), 'The owner sees it as unverified too');
  // Show off closes the form too.
  await post(o, '/admin/reviews/settings', { average: '1', open: '1' });
  ok((await fetch(BASE + '/reviews', { method: 'POST', headers: { 'user-agent': PHONE }, body: new URLSearchParams({ rating: '5', name: 'X' }) })).status === 404, 'Show off: the open form is closed');
  await post(o, '/admin/reviews/settings', { show: '1', average: '1' });
  await vctx.close();
};

sections.sales = async (browser) => {
  log('# Salesperson: Your reviews');
  // Switching Ali off in the public section signed him out: sign in again.
  const a = await signIn(await browser.newContext(), ALI);
  const o = state.owner;
  sql(`UPDATE reviews SET private_note = 'ALI-SECRET-NOTE' WHERE name = 'Ahmad'`);
  sql(`INSERT INTO reviews (rating, name, source, status, team_member_id, team_member_name) VALUES (1, 'Waiting Wanda', 'link', 'waiting', ${state.aliId}, 'Ali Rahman')`);
  await a.goto(BASE + '/admin');
  const panel = await a.textContent('[data-my-reviews]');
  ok(panel.includes('Ahmad') && panel.includes('4.0 from 1 review on the site'), 'Ali sees his shown review and its average');
  ok(!panel.includes('Waiting Wanda') && !(await a.content()).includes('ALI-SECRET-NOTE'), 'Never waiting reviews or private notes');
  const ahmad = rows("SELECT id FROM reviews WHERE name = 'Ahmad'")[0].id;
  await post(o, `/admin/reviews/${ahmad}/hide`, {});
  await a.goto(BASE + '/admin');
  ok(!(await a.textContent('[data-my-reviews]')).includes('Ahmad'), 'Hidden reviews disappear from his view (and his average)');
  await post(o, `/admin/reviews/${ahmad}/show`, {});
  await features({ reviews: { on: false }, team: { on: true } });
  await a.goto(BASE + '/admin');
  ok(!(await a.isVisible('[data-my-reviews]')), 'Reviews off: no panel');
  await features({ reviews: { on: true }, team: { on: true } });
};

sections.guide = async () => {
  log('# Guide and Malay');
  const o = state.owner;
  await o.goto(BASE + '/admin/guide');
  ok(await o.isVisible('article#reviews'), 'Reviews on: the guide has the Reviews article');
  await o.goto(BASE + '/admin/reviews');
  ok((await o.getAttribute('a.help-link', 'href') || '').endsWith('/admin/guide#reviews'), 'Help on the Reviews page opens that article');
  await features({ reviews: { on: false }, team: { on: true } });
  await o.goto(BASE + '/admin/guide');
  ok(!(await o.isVisible('article#reviews')), 'Reviews off: no Reviews article');
  await features({ reviews: { on: true }, team: { on: true } });

  // Admin and site in Malay: no English left on the review pages.
  sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'ms') WHERE key = 'store'`);
  const english = ['Waiting', 'On the site', 'Review settings', 'Links not used yet', 'Ask for a review', 'Show reviews on the site', 'Reply', 'From a review link'];
  await o.goto(BASE + '/admin/reviews');
  // Buyers' own words (e.g. the name "Waiting Wanda") are not interface text.
  let text = (await o.textContent('main')).replace(/Waiting Wanda/g, '');
  ok(text.includes('Menunggu') && text.includes('Tetapan ulasan'), 'Admin Reviews page is in Malay');
  ok(english.every((w) => !text.includes(w)), 'No English left on the admin Reviews page: ' + english.filter((w) => text.includes(w)).join(', '));
  await o.goto(BASE + '/admin/guide');
  ok((await o.textContent('article#reviews h2')) === 'Ulasan', 'The Reviews article is in Malay');
  const notices = { saved: 'Tetapan ulasan disimpan.', shown: 'Ulasan kini di laman.', hidden: 'Ulasan disembunyikan.', deleted: 'Ulasan dipadam.', replied: 'Balasan disimpan.', cancelled: 'Pautan dibatalkan.' };
  const wrong = [];
  for (const [n, ms] of Object.entries(notices)) {
    await o.goto(BASE + '/admin/reviews?n=' + n);
    if (!((await o.textContent('.alert-ok').catch(() => '')) || '').includes(ms)) wrong.push(n);
  }
  ok(!wrong.length, 'Notices on the Reviews page are in Malay: ' + wrong.join(', '));
  const ms = await post(o, '/admin/reviews/link', {});
  const token = (await ms.text()).match(/\/r\/([A-Za-z0-9_-]+)/)[1];
  const buyer = await (await o.context().browser().newContext({ userAgent: PHONE })).newPage();
  await buyer.goto(BASE + '/ms/r/' + token);
  text = await buyer.textContent('main');
  ok(text.includes('Penilaian anda') && !/Your rating|Send review|Your name|private note|What would you/.test(text), 'Malay review-link page has no English');
  await buyer.context().close();
  await o.goto(BASE + '/ms/reviews');
  text = await o.textContent('main');
  ok(text.includes('Apa kata pembeli') && !/What buyers say|reviews on the site|Write a review|Reply from/.test(text), 'Malay public reviews page has no English');
  sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'en') WHERE key = 'store'`);
};

sections.fixes = async (browser) => {
  log('# 1.9.1 fixes');
  const o = state.owner;
  const form = (ua, extra = {}) => ({ method: 'POST', headers: { origin: BASE, 'user-agent': ua, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ rating: '4', name: 'Racer', ...extra }) });
  const newToken = async () => (await (await post(o, '/admin/reviews/link', {})).text()).match(/\/r\/([A-Za-z0-9_-]+)/)[1];

  // The service worker never keeps a review-link page (it is no-store).
  const sctx = await browser.newContext({ userAgent: PHONE });
  const sp = await sctx.newPage();
  await sp.goto(BASE + '/');
  await sp.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => null);
  if (!(await sp.evaluate(() => !!navigator.serviceWorker.controller))) await sp.reload();
  await sp.goto(BASE + '/about');
  await sp.goto(BASE + '/r/' + (await newToken()));
  await sp.waitForTimeout(800);
  const cached = await sp.evaluate(async () => { const out = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname); return out; });
  ok(cached.includes('/about') && !cached.some((p) => p.startsWith('/r/')), 'Service worker keeps pages but never a review link: ' + cached.filter((p) => p.startsWith('/r/')).join(','));
  await sctx.close();

  // Two submits of one link at the same moment: one review.
  const token = await newToken();
  const racers = await Promise.all([1, 2, 3, 4].map((i) => fetch(BASE + '/r/' + token, form(PHONE.replace('17_0', `13_${i}`), { name: 'Link racer' }))));
  ok(racers.filter((r) => r.status === 200).length === 1 && rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Link racer'")[0].n === 1, 'Same link sent four times at once: one review');
  ok(rows(`SELECT review_id FROM review_links WHERE review_id = (SELECT id FROM reviews WHERE name = 'Link racer')`).length === 1, 'The used link points at its review');

  // Open form: limits hold when posts arrive together, and the day is Malaysia's.
  await post(o, '/admin/reviews/settings', { show: '1', average: '1', open: '1' });
  const same = await Promise.all([1, 2, 3, 4, 5].map(() => fetch(BASE + '/reviews', form(PHONE.replace('17_0', '12_9'), { name: 'Same visitor' }))));
  ok(rows("SELECT COUNT(*) AS n FROM reviews WHERE name = 'Same visitor'")[0].n === 1 && same.filter((r) => r.status === 200).length === 1, 'One visitor posting five times at once: one review');
  const myStart = new Date(Date.UTC(...(() => { const m = new Date(Date.now() + 8 * 3600e3); return [m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate()]; })()) - 8 * 3600e3);
  const early = new Date(myStart.getTime() + 60e3).toISOString().slice(0, 19) + 'Z';
  const already = rows(`SELECT COUNT(*) AS n FROM reviews WHERE source = 'open' AND created_at >= '${myStart.toISOString().slice(0, 19)}Z'`)[0].n;
  sql(`INSERT INTO reviews (rating, name, source, status, visitor, created_at) SELECT 3, 'Filler', 'open', 'waiting', 'f' || value, '${early}' FROM json_each('[${Array.from({ length: Math.max(0, 18 - already) }, (_, i) => i + 1).join(',')}]')`);
  const burst = await Promise.all([1, 2, 3, 4, 5].map((i) => fetch(BASE + '/reviews', form(PHONE.replace('17_0', `11_${i}`), { name: 'Burst' }))));
  const today = rows(`SELECT COUNT(*) AS n FROM reviews WHERE source = 'open' AND created_at >= '${myStart.toISOString().slice(0, 19)}Z'`)[0].n;
  ok(today === 20 && burst.filter((r) => r.status === 429).length === 3, `Daily cap holds under a burst, counted from midnight in Malaysia (${today} today)`);
  sql("DELETE FROM reviews WHERE name IN ('Filler', 'Burst', 'Same visitor')");
  await post(o, '/admin/reviews/settings', { show: '1', average: '1' });

  // Unused links: paged like reviews, and old used, cancelled or expired links are cleared out.
  const old = Math.floor(Date.now() / 1000) - 40 * 86400;
  sql(`INSERT INTO review_links (id, expires_at, created_at, cancelled_at) VALUES ('old-cancelled', ${old + 86400 * 60}, '2020-01-01T00:00:00Z', '${new Date(Date.now() - 40 * 86400e3).toISOString().slice(0, 19)}Z')`);
  sql(`INSERT INTO review_links (id, expires_at, created_at) VALUES ('old-expired', ${old}, '2020-01-01T00:00:00Z')`);
  sql(`INSERT INTO review_links (id, expires_at, created_at, used_at) VALUES ('old-used', ${old + 86400 * 60}, '2020-01-01T00:00:00Z', '${new Date(Date.now() - 40 * 86400e3).toISOString().slice(0, 19)}Z')`);
  sql(`INSERT INTO review_links (id, expires_at, created_at, cancelled_at) VALUES ('new-cancelled', ${old + 86400 * 90}, '2026-01-01T00:00:00Z', '${new Date(Date.now() - 86400e3).toISOString().slice(0, 19)}Z')`);
  sql(`INSERT INTO review_links (id, expires_at) SELECT 'bulk-' || value, ${Math.floor(Date.now() / 1000) + 86400} FROM json_each('[${Array.from({ length: 25 }, (_, i) => i + 1).join(',')}]')`);
  await newToken();
  const left = rows("SELECT id FROM review_links WHERE id IN ('old-cancelled', 'old-expired', 'old-used', 'new-cancelled')").map((r) => r.id);
  ok(left.length === 1 && left[0] === 'new-cancelled', 'Links used, cancelled or expired over 30 days ago are cleared: ' + left.join(','));
  const unused = rows(`SELECT COUNT(*) AS n FROM review_links WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > ${Math.floor(Date.now() / 1000)}`)[0].n;
  await o.goto(BASE + '/admin/reviews?f=links');
  const p1 = await o.locator('.review-links li').count();
  await o.goto(BASE + '/admin/reviews?f=links&page=2');
  const p2 = await o.locator('.review-links li').count();
  ok(p1 === 20 && p2 === Math.min(20, unused - 20), `Unused links are paged 20 at a time (${p1} + ${p2} of ${unused})`);
  sql("DELETE FROM review_links WHERE id LIKE 'bulk-%'");

  // A salesperson's panel follows "Show reviews on the site".
  const a = await signIn(await browser.newContext(), ALI);
  await a.goto(BASE + '/admin');
  const before = await a.isVisible('[data-my-reviews]');
  await post(o, '/admin/reviews/settings', { average: '1' });
  await a.goto(BASE + '/admin');
  ok(before && !(await a.isVisible('[data-my-reviews]')), 'Show off: the salesperson panel goes too');
  await post(o, '/admin/reviews/settings', { show: '1', average: '1' });

  // Half stars, and "1 review" on the owner's page.
  sql("UPDATE reviews SET status = 'hidden'");
  const two = rows('SELECT id FROM reviews ORDER BY id LIMIT 2').map((r) => r.id);
  sql(`UPDATE reviews SET status = 'shown', rating = CASE id WHEN ${two[0]} THEN 4 ELSE 5 END WHERE id IN (${two.join(',')})`);
  await o.goto(BASE + '/reviews');
  const stars = await o.locator('[data-review-score] .stars').first();
  ok((await stars.getAttribute('aria-label')).startsWith('4.5') && (await stars.locator('.star-half').count()) === 1 && (await stars.evaluate((e) => e.firstChild.textContent)) === '★★★★', 'An average of 4.5 shows four and a half stars');
  sql(`DELETE FROM reviews WHERE id <> ${two[0]}`);
  sql(`UPDATE reviews SET status = 'shown' WHERE id = ${two[0]}`);
  await o.goto(BASE + '/admin/reviews?f=shown');
  const avg = await o.textContent('[data-review-averages]');
  ok(avg.includes('Average 4.0 from 1 review') && avg.includes('4.0 from 1 review on the site') && !avg.includes('1 reviews') && !avg.includes('the 1 on'), 'Owner averages say “1 review”: ' + avg.replace(/\s+/g, ' ').trim());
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
  log(process.exitCode ? 'Some checks FAILED' : 'All review checks passed');
})();
