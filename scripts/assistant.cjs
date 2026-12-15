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
  return { status: r.status, json, text };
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
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--command', 'DELETE FROM assistant_counts'], { cwd: __dirname + '/..', stdio: 'ignore' });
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
