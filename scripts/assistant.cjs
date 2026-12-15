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
