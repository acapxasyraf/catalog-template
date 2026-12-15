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
