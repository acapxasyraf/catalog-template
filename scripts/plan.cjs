// Plan state from the hub (template 1.13, self-serve part 2) end-to-end checks. Start the store on a
// fresh seeded DB (as for screenshots.cjs), then: node scripts/plan.cjs
const { chromium } = require('playwright');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787';
const SECRET = process.env.HUB_SECRET || 'local-hub-secret-0123456789abcdefghij'; // matches .dev.vars
const SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token-123';
const OWNER = { email: 'owner@example.com', password: 'demo-password-123' };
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
function sql(command) {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', command], { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  const res = JSON.parse(out);
  return res[res.length - 1].results;
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const inDays = (n) => new Date(Date.now() + n * 86400_000 - 60_000).toISOString().replace(/\.\d+Z$/, 'Z');

async function signIn(browser, who) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(BASE + '/admin/login');
  await p.fill('input[name=email]', who.email);
  await p.fill('input[name=password]', who.password);
  await Promise.all([p.waitForLoadState('networkidle'), p.click('form button[type=submit]')]);
  return { ctx, p };
}

(async () => {
  const browser = await chromium.launch();
  try {
    log('# Plan state from the hub');
    // The owner (setup) and a salesperson.
    {
      const ctx = await browser.newContext();
      const p = await ctx.newPage();
      await p.goto(BASE + '/admin/setup');
      if (p.url().endsWith('/admin/setup')) {
        await p.fill('input[name=token]', SETUP_TOKEN);
        await p.fill('input[name=email]', OWNER.email);
        await p.fill('input[name=password]', OWNER.password);
        await Promise.all([p.waitForLoadState('networkidle'), p.click('form button[type=submit]')]);
        await p.request.post(BASE + '/admin/guide/done', { form: {}, headers: { origin: BASE } });
      }
      await ctx.close();
    }
    await signed('POST', '/api/hub/features', { features: { team: { on: true } }, by: 'test' });
    const salt = crypto.randomBytes(16);
    const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync('ali-password-123', salt, 100000, 32, 'sha256').toString('base64')}`;
    sql(`INSERT INTO admin_users (email, password_hash, role, guide_done_at) VALUES ('ali@example.com', ${q(hash)}, 'sales', '2026-01-01T00:00:00Z')`);
    const uid = sql("SELECT id FROM admin_users WHERE email = 'ali@example.com'")[0].id;
    sql(`INSERT INTO team_members (user_id, name, email, code, active, perms) VALUES (${uid}, 'Ali', 'ali@example.com', 'ali', 1, '{}')`);

    const unsigned = await fetch(BASE + '/api/hub/plan', { method: 'POST', body: '{}' });
    ok(unsigned.status === 401, 'An unsigned plan call is refused');
    let st = await signed('GET', '/api/hub/status');
    ok(st.json.plan && st.json.plan.state === 'managed', `A store starts as "managed" (got ${JSON.stringify(st.json.plan)})`);

    const bad = await signed('POST', '/api/hub/plan', { state: 'free-forever' });
    ok(bad.status === 400, 'A state that does not exist is refused');
    ok((await signed('GET', '/api/hub/status')).json.plan.state === 'managed', 'and nothing is saved');

    const set = await signed('POST', '/api/hub/plan', { state: 'trial', trialEnds: inDays(5) });
    ok(set.status === 200 && set.json.plan.state === 'trial', 'The hub puts the store on its trial');
    st = await signed('GET', '/api/hub/status');
    ok(st.json.plan.state === 'trial' && st.json.plan.trialEnds === set.json.plan.trialEnds, 'Status reports it back');
    ok(sql("SELECT COUNT(*) AS n FROM activity WHERE action = 'plan_changed'")[0].n === 1, 'The change is in the activity log');

    const o = await signIn(browser, OWNER);
    await o.p.goto(BASE + '/admin/products');
    let banner = await o.p.textContent('[data-trial]', { timeout: 2000 }).catch(() => '');
    ok(/5 days left in your free trial/.test(banner || ''), `The owner sees "5 days left" on admin pages (got "${banner}")`);
    sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'ms') WHERE key = 'store'`);
    await o.p.goto(BASE + '/admin');
    banner = await o.p.textContent('[data-trial]', { timeout: 2000 }).catch(() => '');
    ok(/5 hari lagi/.test(banner || ''), `…in Malay too (got "${banner}")`);
    sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'en') WHERE key = 'store'`);

    await signed('POST', '/api/hub/plan', { state: 'trial', trialEnds: inDays(0.5) });
    await o.p.goto(BASE + '/admin');
    banner = await o.p.textContent('[data-trial]', { timeout: 2000 }).catch(() => '');
    ok(/Last day of your free trial/.test(banner || ''), `On the last day it says so (got "${banner}")`);

    const a = await signIn(browser, { email: 'ali@example.com', password: 'ali-password-123' });
    await a.p.goto(BASE + '/admin');
    ok(new URL(a.p.url()).pathname === '/admin' && !(await a.p.$('[data-trial]')), 'A salesperson does not see it');
    await a.ctx.close();

    await signed('POST', '/api/hub/plan', { state: 'managed' });
    await o.p.goto(BASE + '/admin');
    ok(!(await o.p.$('[data-trial]')), 'A managed store shows no banner');
    await signed('POST', '/api/hub/plan', { state: 'active', plan: 'pro', paidUntil: inDays(30) });
    st = await signed('GET', '/api/hub/status');
    ok(st.json.plan.state === 'active' && st.json.plan.plan === 'pro' && !(await (async () => { await o.p.goto(BASE + '/admin'); return o.p.$('[data-trial]'); })()), 'An active plan is kept and shows no trial banner');
    // Nothing is locked in this part: the store still works.
    await signed('POST', '/api/hub/plan', { state: 'trial', trialEnds: inDays(-2) });
    await o.p.goto(BASE + '/admin/products');
    ok(new URL(o.p.url()).pathname === '/admin/products' && (await fetch(BASE + '/')).status === 200, 'An ended trial locks nothing yet (part 3)');
    await o.ctx.close();
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  log(process.exitCode ? 'FAILED' : 'All plan checks passed');
})();
