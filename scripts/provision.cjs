// Self-serve setup from the hub (template 1.10): the hub creates the owner with starter content and
// runs the daily jobs. Start the store on a fresh seeded DB with no admin (as for screenshots.cjs), then:
//   node scripts/provision.cjs
const { chromium } = require('playwright');
const crypto = require('crypto');
const { execSync } = require('child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const SECRET = process.env.HUB_SECRET || 'local-hub-secret-0123456789abcdefghij';
const log = (...a) => console.log(...a);
const ok = (c, m) => { if (!c) { console.error('ASSERTION FAILED:', m); process.exitCode = 1; } else log('  ok -', m); };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
async function signed(method, path, body, secret = SECRET) {
  const text = body === undefined ? '' : JSON.stringify(body);
  const time = String(Math.floor(Date.now() / 1000));
  const sig = crypto.createHmac('sha256', secret).update(`${time}\n${method}\n${path}\n${sha(text)}`).digest('hex');
  const res = await fetch(BASE + path, { method, headers: { 'x-hub-time': time, 'x-hub-signature': sig, 'content-type': 'application/json' }, body: text || undefined });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const sql = (q) => execSync(`npx wrangler d1 execute DB --local --json --command ${JSON.stringify(q)}`, { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const rows = (q) => JSON.parse(sql(q))[0].results;

const OWNER = { email: 'Aminah@Example.com', name: 'Aminah Yusof', storeName: 'Kereta Aminah', language: 'ms', whatsapp: '012-777 8899', kind: 'vehicle', by: 'Support' };

(async () => {
  const browser = await chromium.launch();
  try {
    log('# Owner and starter content from the hub');
    ok(rows("SELECT COUNT(*) AS n FROM admin_users")[0].n === 0, 'Fresh store: no admin yet');
    ok((await signed('POST', '/api/hub/owner', OWNER, 'wrong-secret-wrong-secret-wrong-secret')).status === 401, 'Unsigned (wrong key): refused');
    const bad = await signed('POST', '/api/hub/owner', { ...OWNER, email: 'not-an-email' });
    ok(bad.status === 400 && bad.json.error === 'email', 'A bad email is refused');
    const first = await signed('POST', '/api/hub/owner', OWNER);
    ok(first.status === 200 && /\/admin\/reset\?token=[\w-]{20,}$/.test(first.json.url) && first.json.expiresAt, 'Gives a one-time set-password link');
    const owner = rows("SELECT email, role, password_hash FROM admin_users");
    ok(owner.length === 1 && owner[0].email === 'aminah@example.com' && owner[0].role === 'owner' && owner[0].password_hash === '!', 'One owner, email in lower case, no password yet');
    const store = JSON.parse(rows("SELECT value FROM settings WHERE key = 'store'")[0].value);
    ok(store.storeName === 'Kereta Aminah' && store.ownerName === 'Aminah Yusof' && store.language === 'ms' && store.adminLanguage === 'ms' && store.whatsapp === '012-777 8899' && store.defaultKind === 'vehicle', 'Store name, owner, language, WhatsApp and listing type saved');
    ok(store.contactMethods.whatsapp === true, 'WhatsApp button on');
    const starters = rows("SELECT slug, name, kind FROM categories WHERE kind = 'vehicle' ORDER BY sort");
    ok(starters.length >= 3 && starters.some((c) => /kereta|sedan/i.test(c.name)), 'Starter categories for cars, named in Malay: ' + starters.map((c) => c.name).join(', '));
    ok(store.appearance && store.appearance.font === 'sporty', 'Car stores start with the showroom look');
    ok(store.itemSingularMs === 'kereta' && store.itemSingular === 'car', 'Items are called cars');

    // The hub retries (e.g. after a timeout): a fresh link, still one owner, the first link stops working.
    const again = await signed('POST', '/api/hub/owner', OWNER);
    ok(again.status === 200 && again.json.url !== first.json.url, 'Asking again gives a new link');
    ok(rows("SELECT COUNT(*) AS n FROM admin_users")[0].n === 1 && rows("SELECT COUNT(*) AS n FROM categories WHERE kind = 'vehicle'")[0].n === starters.length, 'Still one owner, starters not added twice');
    const p = await (await browser.newContext()).newPage();
    ok((await p.goto(first.json.url)).status() === 410, 'The earlier link no longer works');
    ok((await p.goto(again.json.url)).status() === 200, 'The new link opens');
    await p.fill('input[name=password]', 'aminah-password-123');
    await Promise.all([p.waitForLoadState('networkidle'), p.click('form button[type=submit]')]);
    ok(new URL(p.url()).pathname.startsWith('/admin') && !p.url().includes('/reset'), 'Setting a password signs the owner in: ' + new URL(p.url()).pathname);
    const done = await signed('POST', '/api/hub/owner', OWNER);
    ok(done.status === 409 && done.json.error === 'owner_exists', 'Once the owner has a password, the hub cannot make another');
    ok((await signed('POST', '/api/hub/owner', { ...OWNER, email: 'other@example.com' })).status === 409, 'Nor a second owner');

    log('# Photos removed by the store itself (Delete store)');
    const fs = require('fs');
    const tmp = require('os').tmpdir() + '/wipe-test.jpg';
    fs.writeFileSync(tmp, 'not really a photo');
    for (const k of ['products/aa/1.jpg', 'products/bb/2.jpg', 'logo/x.png']) execSync(`npx wrangler r2 object put catalog-media/${k} --file ${tmp} --local`, { cwd: __dirname + '/..', stdio: 'ignore' });
    const noConfirm = await signed('POST', '/api/hub/wipe-media', {});
    ok(noConfirm.status === 400, 'Wiping photos needs confirm: wipe');
    const wipe = await signed('POST', '/api/hub/wipe-media', { confirm: 'wipe' });
    ok(wipe.status === 200 && wipe.json.deleted === 3 && wipe.json.left === 0, 'The store deletes its photos (keys with /): ' + JSON.stringify(wipe.json));
    let gone = true;
    try { execSync('npx wrangler r2 object get catalog-media/products/aa/1.jpg --local --pipe', { cwd: __dirname + '/..', stdio: 'pipe' }); gone = false; } catch { /* not found */ }
    ok(gone, 'Nothing is left in the bucket');

    log('# Daily jobs from the hub');
    sql("INSERT INTO visitor_days (day, visitor) VALUES (date('now', '-60 days'), 'old-visitor')");
    const daily = await signed('POST', '/api/hub/daily', {});
    ok(daily.status === 200 && daily.json.ok === true, 'Daily jobs run on request');
    ok(rows("SELECT COUNT(*) AS n FROM visitor_days WHERE visitor = 'old-visitor'")[0].n === 0, 'Old visit rows are cleared');
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  log(process.exitCode ? 'Some checks FAILED' : 'All provision checks passed');
})();
