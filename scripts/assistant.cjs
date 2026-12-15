// AI assistant through MCP (template 1.12) end-to-end checks. Start the store on a fresh seeded DB
// (as for screenshots.cjs), then: node scripts/assistant.cjs [section…]. Sections run in order and
// build on each other; with no names, all run.
const { chromium } = require('playwright');
const crypto = require('crypto');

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
const setFeatures = (f) => signed('POST', '/api/hub/features', { features: f, by: 'Test hub' });

const ASSISTANT_PATHS = ['/mcp', '/authorize', '/oauth/token', '/register', '/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp'];

const sections = {};
const state = {};

sections.gate = async (browser) => {
  log('# Closed while off, open when the hub switches it on');
  for (const p of ASSISTANT_PATHS) {
    const r = await fetch(BASE + p, { method: p === '/register' || p === '/oauth/token' ? 'POST' : 'GET', redirect: 'manual' });
    ok(r.status === 404, `Off: ${p} answers 404 (got ${r.status})`);
  }
  const st = await signed('GET', '/api/hub/status');
  ok(st.json.features && st.json.features.assistant && st.json.features.assistant.on === false, 'Status lists the assistant feature, off by default');
  const r = await setFeatures({ assistant: { on: true } });
  ok(r.status === 200 && r.json.features.assistant.on === true, 'Hub switches the assistant on');
  const meta = await fetch(BASE + '/.well-known/oauth-authorization-server');
  const mj = await meta.json().catch(() => ({}));
  ok(meta.status === 200 && /\/register$/.test(mj.registration_endpoint || '') && /\/authorize$/.test(mj.authorization_endpoint || ''), 'On: authorization server metadata lists sign-in and registration');
  const pr = await fetch(BASE + '/.well-known/oauth-protected-resource/mcp');
  ok(pr.status === 200, 'On: protected resource metadata for /mcp');
  const mcp = await fetch(BASE + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
  ok(mcp.status === 401 && /resource_metadata=/.test(mcp.headers.get('www-authenticate') || ''), '/mcp without a token: 401 with a resource-metadata challenge');
  const home = await fetch(BASE + '/');
  ok(home.status === 200, 'Store pages are unaffected');
  const adm = await fetch(BASE + '/admin/login');
  ok(adm.status === 200, 'Admin sign-in is unaffected');
  // Switching other features keeps the assistant setting (features are saved whole).
  const keep = await setFeatures({ assistant: { on: true }, team: { on: true } });
  ok(keep.json.features.assistant.on === true && keep.json.features.team.on === true, 'Team and assistant switch independently');
  state.gate = true;
};

/* ---------------- An AI app, as the tests play it ---------------- */

const CALLBACK = 'http://127.0.0.1:9999/callback';
const b64url = (buf) => Buffer.from(buf).toString('base64url');

async function register(name = 'Test AI', ip) {
  const headers = { 'content-type': 'application/json' };
  if (ip) headers['cf-connecting-ip'] = ip;
  const r = await fetch(BASE + '/register', { method: 'POST', headers, body: JSON.stringify({ client_name: name, redirect_uris: [CALLBACK], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }) });
  return { status: r.status, json: await r.json().catch(() => null) };
}

function authUrl(client, pkce, state = 'st-' + Math.random().toString(36).slice(2)) {
  const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: pkce.challenge, code_challenge_method: 'S256', state, scope: 'listings', resource: BASE + '/mcp' });
  return { url: `${BASE}/authorize?${q}`, state };
}
function newPkce() {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
}

/** Notes where the store sends the browser back to the app (the redirect itself; nothing listens there). */
function watchCallback(page, set) {
  page.on('response', (r) => { const to = r.headers().location || ''; if (to.startsWith(CALLBACK)) set(to); });
}

/** Signs in on the store's login page, if it shows. */
async function login(page, who) {
  if (!new URL(page.url()).pathname.startsWith('/admin/login')) return;
  await page.fill('input[name=email]', who.email);
  await page.fill('input[name=password]', who.password);
  await Promise.all([page.waitForLoadState('networkidle'), page.click('form button[type=submit]')]);
}

/** The browser part of connecting: sign in if needed, then press Allow or Deny. Answers the callback URL (or null) and the page. */
async function consent(ctx, client, pkce, who, button = 'allow') {
  const page = await ctx.newPage();
  let callback = null;
  watchCallback(page, (u) => { callback = u; });
  const { url, state } = authUrl(client, pkce);
  await page.goto(url);
  await login(page, who);
  if (!callback && (await page.$(`button[name=action][value=${button}]`))) {
    await Promise.all([page.waitForResponse((r) => (r.headers().location || '').startsWith(CALLBACK), { timeout: 10000 }).catch(() => null), page.click(`button[name=action][value=${button}]`)]);
  }
  return { callback: callback ? new URL(callback) : null, page, state };
}

async function token(params) {
  const r = await fetch(BASE + '/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  return { status: r.status, json: await r.json().catch(() => null) };
}

/** A full connection: register, consent, code for tokens. */
async function connect(browser, who, name = 'Test AI') {
  clearCounters(); // the registration limits are checked in the oauth section; here they would get in the way
  const client = (await register(name)).json;
  const pkce = newPkce();
  const ctx = await browser.newContext();
  const { callback } = await consent(ctx, client, pkce, who);
  await ctx.close();
  const code = callback && callback.searchParams.get('code');
  const t = await token({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK, client_id: client.client_id, code_verifier: pkce.verifier });
  return { client, ...t.json };
}

let rpcId = 0;
/** One MCP JSON-RPC call. */
async function rpc(access, method, params = {}) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
  if (access) headers.authorization = `Bearer ${access}`;
  const r = await fetch(BASE + '/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { const m = text.match(/^data: (.*)$/m); if (m) json = JSON.parse(m[1]); }
  return { status: r.status, json, text, calls: Number(r.headers.get('x-assistant-calls') ?? NaN) };
}
const initialize = (access) => rpc(access, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'assistant.cjs', version: '1' } });
/** A tool call: answers the parsed JSON result (or the error text) and whether it is an error. */
async function tool(access, name, args = {}) {
  const r = await rpc(access, 'tools/call', { name, arguments: args });
  const c = r.json && r.json.result && r.json.result.content && r.json.result.content[0];
  let data = null;
  try { data = c ? JSON.parse(c.text) : null; } catch { data = c ? c.text : null; }
  return { status: r.status, isError: !!(r.json && r.json.result && r.json.result.isError) || !!(r.json && r.json.error), data, raw: r };
}

/** Resets the local limit counters, so later sections can register apps again. */
function clearCounters() {
  const { execFileSync } = require('child_process');
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', "DELETE FROM assistant_counts WHERE key LIKE 'register%' OR key LIKE 'changes:%'"], { cwd: __dirname + '/..', stdio: 'ignore' });
}

/** KV keys in the local OAuth store. */
function kvKeys() {
  const { execFileSync } = require('child_process');
  const out = execFileSync('npx', ['wrangler', 'kv', 'key', 'list', '--binding', 'OAUTH_KV', '--local'], { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  return JSON.parse(out).length;
}

async function ensureOwner(browser) {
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

/** A one-time support sign-in, as the hub makes it. Answers a signed-in browser context. */
async function supportContext(browser) {
  const r = await signed('POST', '/api/hub/login-link', { by: 'Test hub' });
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(r.json.url.replace(/^https?:\/\/[^/]+/, BASE));
  await p.close();
  return ctx;
}

sections.oauth = async (browser) => {
  log('# Sign in and consent');
  if (!state.gate) await setFeatures({ assistant: { on: true } });
  await ensureOwner(browser);
  const reg = await register('Claude');
  ok(reg.status === 201 && reg.json.client_id, 'An AI app registers itself (201)');
  const pkce = newPkce();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  let callback = null;
  watchCallback(page, (u) => { callback = u; });
  const { url, state: st } = authUrl(reg.json, pkce);
  await page.goto(url);
  ok(new URL(page.url()).pathname === '/admin/login', 'Not signed in: the store login shows first');
  await login(page, OWNER);
  ok(new URL(page.url()).pathname === '/authorize', 'After login it comes back to the approval page');
  const title = await page.title();
  ok(/Catalogger · Teak & Tide/.test(title), `The approval page is "Catalogger · Teak & Tide" (got "${title}")`);
  const text = await page.textContent('main');
  ok(/Claude/.test(text), 'It names the app asking');
  await Promise.all([page.waitForResponse((r) => (r.headers().location || '').startsWith(CALLBACK), { timeout: 10000 }).catch(() => null), page.click('button[name=action][value=allow]')]);
  const cb = callback ? new URL(callback) : null;
  ok(cb && cb.searchParams.get('code') && cb.searchParams.get('state') === st, 'Allow sends the app back with a code and its state');
  const t = await token({ grant_type: 'authorization_code', code: cb.searchParams.get('code'), redirect_uri: CALLBACK, client_id: reg.json.client_id, code_verifier: pkce.verifier });
  ok(t.status === 200 && t.json.access_token && t.json.refresh_token, 'The code is exchanged for an access and a refresh token');
  ok(t.json.expires_in === 86400, `Access tokens last a day (got ${t.json.expires_in})`);
  state.owner = { access: t.json.access_token, refresh: t.json.refresh_token, client: reg.json };
  const init = await initialize(t.json.access_token);
  ok(init.status === 200 && init.json.result && init.json.result.serverInfo.name === 'Catalogger: Teak & Tide', `/mcp initialize answers as "Catalogger: Teak & Tide" (got ${init.status} ${init.text.slice(0, 120)})`);
  const bad = await initialize('nope:nope:nope');
  ok(bad.status === 401, 'A made-up token is refused');
  // Signed in already: the approval page shows straight away; Deny tells the app no.
  const deny = await consent(ctx, reg.json, newPkce(), OWNER, 'deny');
  ok(deny.callback && deny.callback.searchParams.get('error') === 'access_denied' && !deny.callback.searchParams.get('code'), 'Deny sends the app back with access_denied');
  await ctx.close();
  // Support sign-ins from the hub cannot approve.
  const sctx = await supportContext(browser);
  const sp = await sctx.newPage();
  await sp.goto(authUrl(reg.json, newPkce()).url);
  ok(!(await sp.$('button[name=action][value=allow]')) && /own login/i.test(await sp.textContent('main')), 'A support sign-in sees a refusal, no Allow button');
  await sctx.close();
  // A bad request (unknown app) is refused on the page, not sent anywhere.
  const unk = await fetch(`${BASE}/authorize?response_type=code&client_id=nope&redirect_uri=${encodeURIComponent(CALLBACK)}&code_challenge=x&code_challenge_method=S256`, { redirect: 'manual' });
  ok(unk.status === 400, `An unknown app gets 400 (got ${unk.status})`);
  // Registration limits: 10 a day per store, 3 an hour per address. Over the limit: 429, nothing stored.
  const a = await register('IP test', '203.0.113.9'), b = await register('IP test', '203.0.113.9'), c3 = await register('IP test', '203.0.113.9');
  const before = kvKeys();
  const d = await register('IP test', '203.0.113.9');
  ok(a.status === 201 && b.status === 201 && c3.status === 201 && d.status === 429, `The 4th registration in an hour from one address gets 429 (got ${[a, b, c3, d].map((x) => x.status)})`);
  ok(kvKeys() === before, 'Nothing is stored for a refused registration');
  // So far today: Claude and 3 from one address. Six more from other addresses make 10; the next is refused.
  const rest = [];
  for (let i = 0; i < 7; i++) rest.push((await register('Day test', `198.51.100.${i}`)).status);
  ok(rest.slice(0, 6).every((s) => s === 201) && rest[6] === 429, `The 11th registration in a day gets 429 (got ${rest})`);
  clearCounters();

  // The approval page says where the app is sent back to, and warns when that is not a known AI app.
  const c2 = (await register('Claude')).json;
  const cctx = await browser.newContext();
  const cp = await cctx.newPage();
  await cp.goto(authUrl(c2, newPkce()).url);
  await login(cp, OWNER);
  const shown = await cp.textContent('main');
  ok(/127\.0\.0\.1:9999/.test(shown), 'The approval page shows the address the app is sent back to');
  ok(await cp.isVisible('[data-unknown-return]'), 'and warns that it is not a known AI app');
  // The same app approved twice (reconnecting, or a double tap): one connection is listed, not two.
  const r1 = await consent(cctx, c2, newPkce(), OWNER);
  const r2 = await consent(cctx, c2, newPkce(), OWNER);
  ok(r1.callback && r2.callback, 'Approved twice');
  ok(sql(`SELECT COUNT(*) AS n FROM assistant_grants WHERE client_id = ${q(c2.client_id)} AND revoked_at IS NULL`)[0].n === 1, 'Reconnecting the same app replaces its connection');
  await cctx.close();
  // A sign-in started at another address of the store (localhost here, workers.dev in real life) does
  // not break the next one at the usual address.
  const c4 = (await register('Other address')).json;
  const other = await fetch(`http://localhost:${new URL(BASE).port}/authorize?response_type=code&client_id=${c4.client_id}&redirect_uri=${encodeURIComponent(CALLBACK)}&code_challenge=${newPkce().challenge}&code_challenge_method=S256&scope=listings`, { redirect: 'manual' }).catch((e) => ({ status: String(e) }));
  ok(other.status === 302, `A sign-in started at another address (got ${other.status})`);
  const after = await connect(browser, OWNER, 'After other address');
  ok(after.access_token && (await initialize(after.access_token)).status === 200, 'Then a connection at the usual address still works');
};

/** Runs SQL on the local store database; answers the rows of the last statement. */
function sql(command) {
  const { execFileSync } = require('child_process');
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--json', '--command', command], { cwd: __dirname + '/..', stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  const res = JSON.parse(out);
  return res[res.length - 1].results;
}
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** A salesperson with a password and the given permissions (team feature must be on). */
function makeSales(name, email, password, perms) {
  const salt = crypto.randomBytes(16);
  const hash = `pbkdf2$100000$${salt.toString('base64')}$${crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('base64')}`;
  const code = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  sql(`INSERT INTO admin_users (email, password_hash, role, guide_done_at) VALUES (${q(email)}, ${q(hash)}, 'sales', '2026-01-01T00:00:00Z')`);
  const uid = sql(`SELECT id FROM admin_users WHERE email = ${q(email)}`)[0].id;
  sql(`INSERT INTO team_members (user_id, name, email, code, active, perms) VALUES (${uid}, ${q(name)}, ${q(email)}, ${q(code)}, 1, ${q(JSON.stringify(perms))})`);
  const mid = sql(`SELECT id FROM team_members WHERE user_id = ${uid}`)[0].id;
  return { email, password, userId: uid, memberId: mid, name };
}

sections.read = async (browser) => {
  log('# Read tools');
  if (!state.owner) { await setFeatures({ assistant: { on: true } }); await ensureOwner(browser); state.owner = { access: (await connect(browser, OWNER)).access_token }; }
  const A = state.owner.access;
  const list = await rpc(A, 'tools/list');
  const names = (list.json.result.tools || []).map((t) => t.name);
  ok(['store_summary', 'find_listings', 'get_listing'].every((n) => names.includes(n)), `Read tools are listed (${names.join(', ')})`);
  const sum = await tool(A, 'store_summary');
  ok(!sum.isError && sum.data.name === 'Teak & Tide' && sum.data.listings.total > 100 && sum.data.categories.some((c) => c.name === 'Ceramics'), 'store_summary: name, counts and categories');
  const found = await tool(A, 'find_listings', { q: 'vase' });
  ok(!found.isError && found.data.total > 0 && found.data.items.every((i) => /vase|jug/i.test(i.title + i.category)) && found.data.items.length <= 20, `find_listings finds vases (${found.data && found.data.total})`);
  const it = found.data.items[0];
  ok(/^https?:\/\//.test(it.url) && /\/admin\/products\/\d+$/.test(it.adminUrl), 'Results link to the listing and its admin page');
  const cat = await tool(A, 'find_listings', { category: 'lighting', maxPrice: 'RM 500' });
  ok(!cat.isError && cat.data.items.length > 0 && cat.data.items.every((i) => i.category === 'Lighting' && i.price <= 500), 'Category by name and a price limit in "RM" both work');
  const badCat = await tool(A, 'find_listings', { category: 'Spaceships' });
  ok(badCat.isError && /Ceramics/.test(JSON.stringify(badCat.data)), 'An unknown category is refused with the list of categories');
  // A listing with options, a lowest price and a private note, and some views and enquiries.
  const p = sql("SELECT p.id, p.slug FROM products p WHERE EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id) AND p.published = 1 ORDER BY p.id LIMIT 1")[0];
  sql(`UPDATE products SET lowest_cents = 9900, private_note = 'Supplier owes us two' WHERE id = ${p.id}`);
  sql(`INSERT OR REPLACE INTO product_views (product_id, day, views) VALUES (${p.id}, date('now'), 7), (${p.id}, date('now', '-3 days'), 5), (${p.id}, date('now', '-40 days'), 99)`);
  sql(`INSERT INTO enquiries (product_id, method, visitor) VALUES (${p.id}, 'whatsapp', 'v1'), (${p.id}, 'call', 'v2')`);
  const g = await tool(A, 'get_listing', { id: p.id });
  ok(!g.isError && g.data.id === p.id && Array.isArray(g.data.options) && g.data.options.length > 0 && 'price' in g.data.options[0], 'get_listing: options with their own prices');
  ok(g.data.views30 === 12 && g.data.enquiries30 === 2, `get_listing: views and enquiries for 30 days (got ${g.data.views30}, ${g.data.enquiries30})`);
  ok(g.data.lowestPrice === 99 && g.data.privateNote === 'Supplier owes us two', 'The owner sees the lowest price and private note');
  ok('location' in g.data && g.data.location === null && Array.isArray(g.data.photos) && g.data.photos.length > 0, 'Photos are included; no location when neither the listing nor the store has one');
  sql(`UPDATE products SET state = 'sgr', town = 'Shah Alam' WHERE id = ${p.id}`);
  const gl = await tool(A, 'get_listing', { id: p.id });
  ok(gl.data.location && gl.data.location.state === 'Selangor' && gl.data.location.town === 'Shah Alam' && gl.data.location.fromStore === false, 'A listing\'s own place is included');
  const inTown = await tool(A, 'find_listings', { state: 'Selangor', town: 'shah alam' });
  ok(inTown.data.items.length === 1 && inTown.data.items[0].id === p.id, 'find_listings by state name and town');
  const bySlug = await tool(A, 'get_listing', { slug: p.slug });
  ok(!bySlug.isError && bySlug.data.id === p.id, 'get_listing by slug');
  const none = await tool(A, 'get_listing', { id: 999999 });
  ok(none.isError, 'An unknown listing is an error result');
  // A hidden listing.
  const hidden = sql("SELECT id, title FROM products WHERE published = 1 ORDER BY id DESC LIMIT 1")[0];
  sql(`UPDATE products SET published = 0 WHERE id = ${hidden.id}`);
  state.hiddenId = hidden.id;
  state.optionsId = p.id;
  const ownerHidden = await tool(A, 'find_listings', { shown: false });
  ok(ownerHidden.data.items.some((i) => i.id === hidden.id && i.shown === false), 'The owner finds hidden listings (shown: false)');
  // A salesperson without "hidden", "lowest" or "notes".
  await setFeatures({ assistant: { on: true }, team: { on: true } });
  const ali = makeSales('Ali Rahman', 'ali@example.com', 'ali-password-123', { hidden: false, lowest: false, notes: false, leads: 'own', edit: true, assistant: true });
  state.ali = ali;
  const at = await connect(browser, ali, 'Ali AI');
  ok(at.access_token, 'A salesperson the owner allows can connect');
  state.aliAccess = at.access_token;
  const af = await tool(at.access_token, 'find_listings', { q: hidden.title.split(' ').slice(-1)[0] });
  ok(!af.isError && !af.data.items.some((i) => i.id === hidden.id), 'A salesperson without "hidden" does not find a hidden listing');
  const ag = await tool(at.access_token, 'get_listing', { id: hidden.id });
  ok(ag.isError, 'and cannot open it');
  const ap = await tool(at.access_token, 'get_listing', { id: p.id });
  ok(!ap.isError && !('lowestPrice' in ap.data) && !('privateNote' in ap.data), 'A salesperson without "lowest"/"notes" gets neither');
  ok(/\/admin\/products\/\d+$/.test(ap.data.adminUrl), 'With "edit", the admin link is the listing form');
  // A salesperson the owner has not allowed: the approval page refuses.
  const siti = makeSales('Siti Aminah', 'siti@example.com', 'siti-password-123', { hidden: true, lowest: false, notes: false, leads: 'own', edit: false, assistant: false });
  const sctx = await browser.newContext();
  const sc = await consent(sctx, (await register('Siti AI')).json, newPkce(), siti);
  ok(!sc.callback && /ask the owner/i.test(await sc.page.textContent('main')), 'A salesperson without the AI permission is asked to ask the owner');
  await sctx.close();
  // Ending a connection, a grant the store does not know, a changed person.
  const extra = await connect(browser, OWNER, 'Spare');
  ok((await tool(extra.access_token, 'store_summary')).status === 200, 'A second connection works');
  sql(`UPDATE assistant_grants SET revoked_at = datetime('now') WHERE client_name = 'Spare'`);
  ok((await tool(extra.access_token, 'store_summary')).status === 401, 'Once ended (revoked in the store), its token is refused (401)');
  const extra2 = await connect(browser, OWNER, 'Spare 2');
  sql(`DELETE FROM assistant_grants WHERE client_name = 'Spare 2'`);
  ok((await tool(extra2.access_token, 'store_summary')).status === 401, 'A token for a connection the store does not list is refused');
  sql(`UPDATE team_members SET perms = json_set(perms, '$.assistant', json('false')) WHERE id = ${ali.memberId}`);
  ok((await tool(at.access_token, 'store_summary')).status === 401, 'A salesperson whose AI permission was taken away is refused');
  sql(`UPDATE team_members SET perms = json_set(perms, '$.assistant', json('true')) WHERE id = ${ali.memberId}`);
  await setFeatures({ assistant: { on: true }, team: { on: false } });
  ok((await tool(at.access_token, 'store_summary')).status === 401, 'Salespeople are refused while the Sales team is off');
  await setFeatures({ assistant: { on: true }, team: { on: true } });
  ok((await tool(at.access_token, 'store_summary')).status === 401, '…and their connections stay ended when it is back on: they connect again');
  const lu = sql(`SELECT last_used_at FROM assistant_grants WHERE client_name = 'Ali AI'`)[0];
  ok(lu && lu.last_used_at, '"Last used" is recorded');
  state.aliAccess = (await connect(browser, ali, 'Ali AI')).access_token;
  clearCounters();
};

sections.write = async (browser) => {
  log('# Change tools');
  if (!state.owner) { await setFeatures({ assistant: { on: true }, team: { on: true } }); await ensureOwner(browser); state.owner = { access: (await connect(browser, OWNER)).access_token }; }
  const A = state.owner.access;
  const names = ((await rpc(A, 'tools/list')).json.result.tools || []);
  const del = names.find((t) => t.name === 'delete_listing');
  ok(['add_listing', 'update_listing', 'set_availability', 'show_or_hide', 'delete_listing'].every((n) => names.some((t) => t.name === n)), 'Change tools are listed');
  ok(del && del.annotations && del.annotations.destructiveHint === true, 'delete_listing is marked destructive, so apps ask first');
  // Add: a new category is created for the owner; the listing starts hidden.
  const photo = `${BASE}/icons/icon-192.png`;
  const add = await tool(A, 'add_listing', { title: 'Myvi 2019', price: 'RM 35,000', category: 'Kereta', availability: 'in_stock', summary: 'One owner', details: { colour: 'Red' }, location: { state: 'Selangor', town: 'Klang' }, photos: [photo] });
  ok(!add.isError && add.data.id && add.data.shown === false && add.data.price === 35000 && add.data.category === 'Kereta', `add_listing: created hidden at RM 35,000 in a new category (${add.isError ? JSON.stringify(add.data) : ''})`);
  ok(add.data.photos && add.data.photos.length === 1 && add.data.location && add.data.location.town === 'Klang', 'Photo from a link and location saved');
  const id = add.data.id;
  ok(sql("SELECT COUNT(*) AS n FROM categories WHERE name = 'Kereta'")[0].n === 1, 'The category exists');
  ok(sql(`SELECT action, detail FROM activity WHERE action = 'assistant_add_listing'`).some((r) => /Myvi 2019/.test(r.detail) && /Test AI|Claude/.test(r.detail)), 'The activity log says it came through the AI app');
  const searchable = await tool(A, 'find_listings', { q: 'myvi' });
  ok(searchable.data.items.some((i) => i.id === id), 'The new listing is in search at once');
  // Update only the price: nothing else changes.
  const before = sql(`SELECT title, summary, description, category_id, availability, attrs, state, town, published FROM products WHERE id = ${id}`)[0];
  const up = await tool(A, 'update_listing', { id, price: 33000 });
  const after = sql(`SELECT title, summary, description, category_id, availability, attrs, state, town, published, price_cents FROM products WHERE id = ${id}`)[0];
  ok(!up.isError && after.price_cents === 3300000 && Object.keys(before).every((k) => before[k] === after[k]), 'update_listing with only a price changes only the price');
  ok(sql(`SELECT COUNT(*) AS n FROM product_images WHERE product_id = ${id}`)[0].n === 1, 'Photos are kept');
  const badPrice = await tool(A, 'update_listing', { id, price: 'lots' });
  ok(badPrice.isError, 'A price that is not a number is refused');
  // Options: availability and price apply to every option.
  const vid = state.optionsId || sql('SELECT product_id AS id FROM product_variants LIMIT 1')[0].id;
  const sa = await tool(A, 'set_availability', { ids: [vid], availability: 'out_of_stock' });
  ok(!sa.isError && sql(`SELECT COUNT(*) AS n FROM product_variants WHERE product_id = ${vid} AND availability <> 'out_of_stock'`)[0].n === 0 && sql(`SELECT availability FROM products WHERE id = ${vid}`)[0].availability === 'out_of_stock', 'set_availability marks the listing and every option sold');
  const optId = sql(`SELECT id FROM product_variants WHERE product_id = ${vid} ORDER BY id LIMIT 1`)[0].id;
  const own = await tool(A, 'update_listing', { id: vid, options: [{ id: optId, price: 'RM 130' }] });
  ok(!own.isError && own.data.options.find((o) => o.id === optId).price === 130, 'One option gets its own price');
  const flat = await tool(A, 'update_listing', { id: vid, price: 'RM 120' });
  ok((flat.data.warnings || []).some((w) => /option/i.test(w) && /130/.test(w)), `A new listing price warns that it replaced the options' own prices (${JSON.stringify(flat.data.warnings)} ${flat.isError ? JSON.stringify(flat.data) : ''})`);
  ok(sql(`SELECT COUNT(*) AS n FROM product_variants WHERE product_id = ${vid} AND price_cents IS NOT NULL`)[0].n === 0 && sql(`SELECT price_min_cents AS a, price_max_cents AS b FROM products WHERE id = ${vid}`)[0].a === 12000, 'A new price applies to every option');
  // Show, then delete.
  const sh = await tool(A, 'show_or_hide', { ids: [id], show: true });
  ok(!sh.isError && sql(`SELECT published FROM products WHERE id = ${id}`)[0].published === 1, 'show_or_hide shows it');
  const key = sql(`SELECT key FROM product_images WHERE product_id = ${id}`)[0].key;
  const d = await tool(A, 'delete_listing', { id });
  ok(!d.isError && sql(`SELECT COUNT(*) AS n FROM products WHERE id = ${id}`)[0].n === 0, 'delete_listing deletes it');
  const mres = await fetch(`${BASE}/media/${key}`);
  ok(mres.status === 404, `and its photo (got ${mres.status}, rows ${sql(`SELECT COUNT(*) AS n FROM product_images WHERE key = '${key}'`)[0].n}, cache ${mres.headers.get('cf-cache-status') ?? mres.headers.get('cache-control')})`);
  {
    const { ctx: actx, p: ap } = await signIn(browser, OWNER);
    await ap.goto(BASE + '/admin/account');
    const act = await ap.textContent('.activity');
    ok(/Added via AI assistant: Myvi 2019/.test(act) && !/assistant_/.test(act), 'Account → Activity says "Added via AI assistant"');
    await actx.close();
  }
  // A salesperson with "edit".
  let ali = state.ali;
  let S = state.aliAccess;
  if (!S) {
    ali = makeSales('Ali Rahman', 'ali@example.com', 'ali-password-123', { hidden: false, lowest: false, notes: false, leads: 'own', edit: true, assistant: true });
    S = (await connect(browser, ali, 'Ali AI')).access_token;
  }
  const sadd = await tool(S, 'add_listing', { title: 'Axia 2020', price: 25000, category: 'Kereta', show: true });
  ok(sadd.isError, 'A salesperson cannot show a listing they add');
  const sadd2 = await tool(S, 'add_listing', { title: 'Axia 2020', price: 25000, category: 'Kereta' });
  ok(!sadd2.isError && sadd2.data.shown === false, 'A salesperson\'s new listing stays hidden');
  ok(sql(`SELECT added_by FROM products WHERE id = ${sadd2.data.id}`)[0].added_by === ali.memberId, '…and is theirs');
  const snew = await tool(S, 'add_listing', { title: 'Bezza', price: 30000, category: 'Motorsikal' });
  ok(snew.isError && /Kereta/.test(JSON.stringify(snew.data)), 'A salesperson cannot make a new category; the list is given');
  ok((await tool(S, 'show_or_hide', { ids: [sadd2.data.id], show: true })).isError, 'show_or_hide is refused for salespeople');
  ok((await tool(S, 'delete_listing', { id: sadd2.data.id })).isError, 'delete_listing is refused for salespeople');
  ok((await tool(S, 'update_listing', { id: state.hiddenId || 1, price: 1 })).isError || !state.hiddenId, 'A salesperson cannot change a listing hidden from them');
  ok((await tool(S, 'update_listing', { id: sadd2.data.id, lowestPrice: 1 })).isError, 'nor set owner-only fields');
  // A salesperson without "edit" cannot change anything.
  sql(`UPDATE team_members SET perms = json_set(perms, '$.edit', json('false')) WHERE id = ${ali.memberId}`);
  ok((await tool(S, 'set_availability', { ids: [sadd2.data.id], availability: 'low_stock' })).isError, 'Without "edit", changes are refused');
  sql(`UPDATE team_members SET perms = json_set(perms, '$.edit', json('true')) WHERE id = ${ali.memberId}`);
  // 500 changes a day per connection.
  const gid = sql(`SELECT id FROM assistant_grants WHERE client_name = 'Ali AI' AND revoked_at IS NULL ORDER BY created_at DESC`)[0].id;
  sql(`INSERT OR REPLACE INTO assistant_counts (key, window, n) VALUES ('changes:${gid}', date('now'), 500)`);
  const over = await tool(S, 'set_availability', { ids: [sadd2.data.id], availability: 'low_stock' });
  ok(over.isError && /500/.test(JSON.stringify(over.data)), 'The 501st change in a day is refused');
  clearCounters();
};

sections.activity = async (browser) => {
  log('# Recent activity');
  if (!state.owner) { await setFeatures({ assistant: { on: true }, team: { on: true } }); await ensureOwner(browser); state.owner = { access: (await connect(browser, OWNER)).access_token }; }
  const A = state.owner.access;
  let ali = state.ali;
  let S = state.aliAccess;
  if (!S) {
    ali = makeSales('Ali Rahman', 'ali@example.com', 'ali-password-123', { hidden: false, lowest: false, notes: false, leads: 'own', edit: true, assistant: true });
    S = (await connect(browser, ali, 'Ali AI')).access_token;
  }
  sql(`UPDATE team_members SET perms = json_set(perms, '$.leads', 'own', '$.hidden', json('false')) WHERE id = ${ali.memberId}`);
  // Known numbers: three shown listings; views over 10 days; enquiries for two of them.
  const ids = sql('SELECT id FROM products WHERE published = 1 ORDER BY id LIMIT 3').map((r) => r.id);
  const [p1, p2, p3] = ids;
  sql('DELETE FROM product_views; DELETE FROM enquiries;');
  sql(`INSERT INTO product_views (product_id, day, views) VALUES
    (${p1}, date('now'), 10), (${p1}, date('now', '-2 days'), 5), (${p1}, date('now', '-9 days'), 100),
    (${p2}, date('now', '-1 days'), 8), (${p3}, date('now', '-3 days'), 3)`);
  sql(`INSERT INTO enquiries (product_id, method, visitor, created_at, team_member_id, team_member_name) VALUES
    (${p2}, 'whatsapp', 'a', datetime('now', '-1 hours'), ${ali.memberId}, 'Ali Rahman'),
    (${p2}, 'call', 'b', datetime('now', '-2 days'), NULL, ''),
    (${p1}, 'whatsapp', 'c', datetime('now', '-3 days'), NULL, ''),
    (${p1}, 'sms', 'd', datetime('now', '-8 days'), NULL, '')`);
  const r = await tool(A, 'recent_activity', { days: 7 });
  ok(!r.isError && r.data.days === 7 && r.data.totals.views === 26 && r.data.totals.enquiries === 3, `Totals for 7 days (got ${r.data && JSON.stringify(r.data.totals)})`);
  ok(r.data.mostViewed.map((x) => x.id).join() === [p1, p2, p3].join() && r.data.mostViewed[0].views === 15, 'Most viewed, in order');
  ok(r.data.mostAsked[0].id === p2 && r.data.mostAsked[0].enquiries === 2 && r.data.mostAsked[1].id === p1, 'Most asked about, in order');
  ok(r.data.viewedNeverAsked.length === 1 && r.data.viewedNeverAsked[0].id === p3, 'Viewed but never asked about');
  ok(r.data.latestEnquiries.length === 3 && r.data.latestEnquiries[0].listing.id === p2 && r.data.latestEnquiries[0].salesperson === 'Ali Rahman' && Date.parse(r.data.latestEnquiries[0].at) > Date.parse(r.data.latestEnquiries[1].at), 'Latest enquiries, newest first, with the salesperson');
  const wide = await tool(A, 'recent_activity', { days: 400 });
  ok(!wide.isError && wide.data.days === 90 && wide.data.totals.views === 126, 'days above 90 is read as 90');
  const def = await tool(A, 'recent_activity', {});
  ok(!def.isError && def.data.days === 7, 'Without days: the last 7');
  const own = await tool(S, 'recent_activity', { days: 7 });
  ok(!own.isError && own.data.totals.enquiries === 1 && own.data.latestEnquiries.length === 1 && own.data.latestEnquiries[0].salesperson === 'Ali Rahman', 'A salesperson with leads "own" sees only their enquiries');
  sql(`UPDATE team_members SET perms = json_set(perms, '$.leads', 'none') WHERE id = ${ali.memberId}`);
  const none = await tool(S, 'recent_activity', { days: 7 });
  ok(!none.isError && none.data.totals.enquiries === undefined && none.data.latestEnquiries === undefined && none.data.totals.views === 26, 'With leads "none": views only, no enquiries');
  sql(`UPDATE team_members SET perms = json_set(perms, '$.leads', 'own') WHERE id = ${ali.memberId}`);
};

async function signIn(browser, who) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  p.on('dialog', (d) => d.accept()); // Disconnect asks first
  await p.goto(BASE + '/admin/login');
  await login(p, who);
  return { ctx, p };
}
const formPost = (page, path, form = {}) => page.request.post(BASE + path, { form, headers: { origin: BASE }, maxRedirects: 0 });

sections.admin = async (browser) => {
  log('# Admin page, Sales team switch, hub');
  await setFeatures({ assistant: { on: true }, team: { on: true } });
  await ensureOwner(browser);
  let ali = state.ali;
  if (!ali) ali = makeSales('Ali Rahman', 'ali@example.com', 'ali-password-123', { hidden: false, lowest: false, notes: false, leads: 'own', edit: true, assistant: true });
  sql(`UPDATE team_members SET perms = json_set(perms, '$.assistant', json('true')) WHERE id = ${ali.memberId}`);
  const mine = await connect(browser, OWNER, 'Owner Phone AI');
  const alis = await connect(browser, ali, 'Ali Laptop AI');
  ok((await tool(mine.access_token, 'store_summary')).status === 200 && (await tool(alis.access_token, 'store_summary')).status === 200, 'Two connections work');

  const { ctx, p } = await signIn(browser, OWNER);
  await p.goto(BASE + '/admin/assistant');
  ok(new URL(p.url()).pathname === '/admin/assistant', 'The owner opens AI assistant');
  ok(await p.isVisible('.side-nav a[href="/admin/assistant"]'), 'It is in the menu');
  ok((await p.inputValue('[data-mcp-address]')) === `${BASE}/mcp` && (await p.isVisible('[data-copy]')), 'The connection address with a Copy button');
  const text = await p.textContent('main');
  ok(/Claude/.test(text) && /ChatGPT/.test(text) && /Connectors/.test(text), 'Steps for Claude and ChatGPT');
  ok(/Owner Phone AI/.test(text) && /Ali Laptop AI/.test(text) && /Ali Rahman/.test(text), 'The owner sees their own and salespeople\'s connections, with who');
  // Disconnect the owner's.
  const gid = sql(`SELECT id FROM assistant_grants WHERE client_name = 'Owner Phone AI' AND revoked_at IS NULL`)[0].id;
  await Promise.all([p.waitForLoadState('networkidle'), p.click(`form[action="/admin/assistant/${gid}/disconnect"] button`)]);
  ok(/Disconnected/i.test(await p.textContent('main')), 'Disconnect says so');
  ok((await tool(mine.access_token, 'store_summary')).status === 401, 'Its token is refused at once');
  ok(sql(`SELECT revoked_at FROM assistant_grants WHERE id = '${gid}'`)[0].revoked_at, 'and it is marked ended');
  ok(sql(`SELECT COUNT(*) AS n FROM activity WHERE action = 'assistant_disconnected'`)[0].n >= 1, 'Disconnecting is in the activity log');
  // The Sales team page has the switch; switching it off ends their connections.
  await p.goto(BASE + '/admin/team');
  ok((await p.locator('input[name=perm_assistant]').count()) > 0, 'Sales team has "May connect an AI assistant"');
  const r = await formPost(p, `/admin/team/${ali.memberId}`, { name: ali.name, email: ali.email, whatsapp: '012-345 6789', perm_leads: 'own', perm_edit: '1' });
  ok(r.status() === 302, `Saving the salesperson without the switch (got ${r.status()})`);
  ok((await tool(alis.access_token, 'store_summary')).status === 401 && sql(`SELECT COUNT(*) AS n FROM assistant_grants WHERE user_id = ${ali.userId} AND revoked_at IS NULL`)[0].n === 0, 'ends their connections');
  ok(!JSON.parse(sql(`SELECT perms FROM team_members WHERE id = ${ali.memberId}`)[0].perms).assistant, 'and saves the permission off');
  // A salesperson with the permission: their page lists only their own.
  await formPost(p, `/admin/team/${ali.memberId}`, { name: ali.name, email: ali.email, whatsapp: '012-345 6789', perm_leads: 'own', perm_edit: '1', perm_assistant: '1' });
  const alis2 = await connect(browser, ali, 'Ali Phone AI');
  const own2 = await connect(browser, OWNER, 'Owner Tablet AI');
  const sa = await signIn(browser, ali);
  await sa.p.goto(BASE + '/admin/assistant');
  ok(new URL(sa.p.url()).pathname === '/admin/assistant' && await sa.p.isVisible('.side-nav a[href="/admin/assistant"]'), 'A salesperson with the permission has the page');
  const st = await sa.p.textContent('main');
  ok(/Ali Phone AI/.test(st) && !/Owner Tablet AI/.test(st), 'and sees only their own connections');
  const ownerGid = sql(`SELECT id FROM assistant_grants WHERE client_name = 'Owner Tablet AI'`)[0].id;
  const steal = await formPost(sa.p, `/admin/assistant/${ownerGid}/disconnect`);
  ok(steal.status() === 404 && (await tool(own2.access_token, 'store_summary')).status === 200, 'A salesperson cannot end the owner\'s connection');
  // Switching the salesperson off ends theirs too.
  await formPost(p, `/admin/team/${ali.memberId}/active`, { active: '0' });
  ok((await tool(alis2.access_token, 'store_summary')).status === 401 && sql(`SELECT COUNT(*) AS n FROM assistant_grants WHERE user_id = ${ali.userId} AND revoked_at IS NULL`)[0].n === 0, 'Switching a salesperson off ends their connections');
  await formPost(p, `/admin/team/${ali.memberId}/active`, { active: '1' });
  await sa.ctx.close();
  // Hub status.
  const hs = await signed('GET', '/api/hub/status');
  ok(hs.json.assistant && hs.json.assistant.grants === sql('SELECT COUNT(*) AS n FROM assistant_grants WHERE revoked_at IS NULL')[0].n && hs.json.assistant.grants >= 1 && hs.json.assistant.callsWeek >= 3, `Hub status: connections and calls this week (${JSON.stringify(hs.json.assistant)})`);
  // Guide article while on.
  await p.goto(BASE + '/admin/guide');
  ok(await p.isVisible('#assistant'), 'The guide has an AI assistant article');
  // Malay: no English left on the page.
  sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'ms') WHERE key = 'store'`);
  await p.goto(BASE + '/admin/assistant');
  const ms = await p.textContent('main');
  ok(!/Disconnect\b|Connection address|Connected apps|Last used|No apps connected/.test(ms) && /Putuskan|Alamat sambungan/.test(ms), 'The Malay page has no English left');
  sql(`UPDATE settings SET value = json_set(value, '$.adminLanguage', 'en') WHERE key = 'store'`);
  // The hub switches it off: every connection ends, the page and menu item go.
  await setFeatures({ assistant: { on: false }, team: { on: true } });
  ok((await tool(own2.access_token, 'store_summary')).status === 404 && sql('SELECT COUNT(*) AS n FROM assistant_grants WHERE revoked_at IS NULL')[0].n === 0, 'Switched off from the hub: every connection is ended');
  await p.goto(BASE + '/admin/assistant');
  ok(new URL(p.url()).pathname !== '/admin/assistant' && !(await p.isVisible('.side-nav a[href="/admin/assistant"]')), 'and the page and menu item go');
  await p.goto(BASE + '/admin/guide');
  ok(!(await p.isVisible('#assistant')), 'and the guide article');
  await ctx.close();
  await setFeatures({ assistant: { on: true }, team: { on: true } });
};

/** Free plan: a request may make 50 database/storage calls (plus a few for the OAuth library's KV and the
 * photos it downloads). Each tool is measured by the store itself (x-assistant-calls, local runs only). */
const CALL_CAP = 40;
sections.budget = async (browser) => {
  log('# Free-plan call budget per request');
  // A fresh connection: earlier sections switch the feature off, which ends every connection.
  await setFeatures({ assistant: { on: true }, team: { on: true } });
  await ensureOwner(browser);
  const A = (await connect(browser, OWNER, 'Budget AI')).access_token;
  const ids = sql('SELECT id FROM products ORDER BY id LIMIT 50').map((r) => r.id);
  // No stream to wait on: GET (and DELETE) /mcp answer 405 at once and count nothing.
  const before = sql("SELECT COALESCE(SUM(n), 0) AS n FROM assistant_counts WHERE key LIKE 'calls%'")[0].n;
  const g = await fetch(BASE + '/mcp', { headers: { authorization: `Bearer ${A}`, accept: 'text/event-stream' }, signal: AbortSignal.timeout(5000) }).catch((e) => ({ status: 'timeout' }));
  ok(g.status === 405, `GET /mcp answers 405 straight away (got ${g.status})`);
  ok(sql("SELECT COALESCE(SUM(n), 0) AS n FROM assistant_counts WHERE key LIKE 'calls%'")[0].n === before, 'and is not counted as a call');
  const measure = async (name, args) => {
    const r = await tool(A, name, args);
    ok(!r.isError && Number.isFinite(r.raw.calls) && r.raw.calls <= CALL_CAP, `${name}: ${r.raw.calls} calls (at most ${CALL_CAP})${r.isError ? ' ' + JSON.stringify(r.data).slice(0, 200) : ''}`);
    return r;
  };
  await measure('store_summary', {});
  await measure('find_listings', { q: 'vase', category: 'Ceramics' });
  await measure('get_listing', { id: ids[0] });
  await measure('recent_activity', { days: 30 });
  const sa = await measure('set_availability', { ids, availability: 'low_stock' });
  ok(sa.data.changed.length === 50 && sql(`SELECT COUNT(*) AS n FROM products WHERE id IN (${ids}) AND availability = 'low_stock'`)[0].n === 50, 'all 50 listings changed');
  ok(sql(`SELECT COUNT(*) AS n FROM product_variants WHERE product_id IN (${ids}) AND availability <> 'low_stock'`)[0].n === 0, 'and all their options');
  ok(sql("SELECT COUNT(*) AS n FROM activity WHERE action = 'assistant_set_availability'")[0].n >= 50, 'each change is in the activity log');
  const sh = await measure('show_or_hide', { ids, show: false });
  ok(sh.data.changed.length === 50 && sql(`SELECT COUNT(*) AS n FROM products WHERE id IN (${ids}) AND published = 1`)[0].n === 0, 'all 50 hidden');
  await measure('show_or_hide', { ids, show: true });
  await measure('update_listing', { id: ids[1], price: 'RM 99', summary: 'Changed', details: { Material: 'Stoneware' }, location: { state: 'Johor', town: 'Muar' } });
  // Photos: a new category and 12 photo links. What fits is saved; the rest is named in a warning.
  const photos = Array.from({ length: 12 }, (_, i) => `${BASE}/icons/icon-192.png?n=${i}`);
  const add = await tool(A, 'add_listing', { title: 'Budget test', price: 10, category: 'Budget category', photos });
  const saved = add.data && add.data.photos ? add.data.photos.length : 0;
  ok(!add.isError && saved >= 1 && add.raw.calls + saved <= 46, `add_listing with 12 photo links: ${add.raw.calls} calls + ${saved} downloads`);
  ok(saved === 12 || (add.data.warnings || []).some((w) => /update_listing/.test(w)), 'photos that did not fit are named, with how to add them');
  if (saved < 12) {
    const more = await tool(A, 'update_listing', { id: add.data.id, photos });
    ok(!more.isError && more.data.photos.length > saved && more.raw.calls + (more.data.photos.length - saved) <= 46, `the same photos again adds the rest (${more.data.photos.length} of 12)`);
  }
  clearCounters();
};

/** A store deployed without the KV binding (e.g. its deploy could not create one): it says why. */
sections.nokv = async (browser) => {
  log('# Without the KV binding');
  const fs = require('fs');
  const { spawn } = require('child_process');
  const root = __dirname + '/..';
  await setFeatures({ assistant: { on: true }, team: { on: true } });
  await ensureOwner(browser);
  const st = await signed('GET', '/api/hub/status');
  ok(st.json.assistant && st.json.assistant.kv === true, 'Hub status says the store has the binding');
  // The same store and database, started without OAUTH_KV, on another port.
  const cfg = fs.readFileSync(root + '/wrangler.jsonc', 'utf8').replace(/^\s*"kv_namespaces".*$/m, '');
  const file = root + '/.wrangler/nokv.jsonc';
  fs.writeFileSync(file, cfg.replace('"main": "src/index.tsx"', `"main": "../src/index.tsx"`).replace('"directory": "./public"', '"directory": "../public"').replace('"migrations_dir": "migrations"', '"migrations_dir": "../migrations"'));
  const port = 8788;
  const child = spawn('npx', ['wrangler', 'dev', '--config', file, '--port', String(port), '--ip', '127.0.0.1', '--persist-to', root + '/.wrangler/state', '--env-file', root + '/.dev.vars'], { cwd: root, stdio: 'ignore', detached: true });
  const B2 = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 60; i++) { if (await fetch(B2 + '/').then(() => true, () => false)) break; await new Promise((r) => setTimeout(r, 1000)); }
    ok((await fetch(B2 + '/mcp', { method: 'POST' })).status === 404, 'Without the binding the assistant addresses stay closed');
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(B2 + '/admin/login');
    await login(p, OWNER);
    await p.goto(B2 + '/admin/assistant');
    ok(new URL(p.url()).pathname === '/admin/assistant' && /storage/i.test(await p.textContent('main')) && !(await p.$('[data-mcp-address]')), 'The owner\'s AI assistant page says why it is not available');
    const st2 = await fetch(B2 + '/api/hub/status', { headers: (() => { const time = String(Math.floor(Date.now() / 1000)); return { 'x-hub-time': time, 'x-hub-signature': crypto.createHmac('sha256', SECRET).update(`${time}\nGET\n/api/hub/status\n${sha('')}`).digest('hex') }; })() }).then((r) => r.json());
    ok(st2.assistant && st2.assistant.kv === false, 'and the hub hears that the binding is missing');
    await ctx.close();
  } finally {
    try { process.kill(-child.pid); } catch {}
    fs.rmSync(file, { force: true });
  }
};

(async () => {
  const only = process.argv.slice(2);
  const names = Object.keys(sections).filter((n) => !only.length || only.includes(n));
  const browser = await chromium.launch();
  try {
    for (const n of names) await sections[n](browser);
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
  log(process.exitCode ? 'FAILED' : `PASS (${names.join(', ')})`);
})();
