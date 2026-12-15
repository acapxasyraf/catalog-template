#!/usr/bin/env node
// Deploys this store: applies new database migrations, then deploys the Worker.
//
// wrangler.jsonc belongs to the template and holds placeholder names and ids. This store's own
// values come from environment variables (set as GitHub repository variables for automatic
// deploys) or from store.config.json (git-ignored, for deploying from your own computer).
// Keeping them out of wrangler.jsonc means template updates never conflict with them.
//
//   node scripts/deploy.mjs            apply migrations and deploy
//   node scripts/deploy.mjs --dry-run  build only, show the config that would be used
//   node scripts/deploy.mjs --config-only  only write wrangler.deploy.json (for other wrangler commands)
//
// AI assistant (template 1.12): the store needs a KV namespace for sign-ins. Set KV_NAMESPACE_ID, or
// let the deploy find or create one named "<worker>-oauth". Without it the store works and the
// assistant stays unavailable.
//
// With HUB_URL (store.config.json or environment) and HUB_REGISTER_KEY (environment only, the hub's
// REGISTER_KEY secret), each deploy also adds the store to the hub: it creates a new key for the
// store, saves it as the HUB_SECRET secret and sends it to the hub with the store's address.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const dryRun = process.argv.includes('--dry-run');
const configOnly = process.argv.includes('--config-only');
const file = existsSync('store.config.json') ? JSON.parse(readFileSync('store.config.json', 'utf8')) : {};
const pick = (key) => (process.env[key] || file[key] || '').trim();
const store = {
  WORKER_NAME: pick('WORKER_NAME'),
  D1_DATABASE_NAME: pick('D1_DATABASE_NAME'),
  D1_DATABASE_ID: pick('D1_DATABASE_ID'),
  R2_BUCKET: pick('R2_BUCKET'),
};
// Optional: the store's own domain, e.g. shop.example.my. Its zone must be in the same Cloudflare account.
const customDomain = pick('CUSTOM_DOMAIN').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
const missing = Object.entries(store).filter(([, v]) => !v).map(([k]) => k);
if (missing.length && !dryRun) {
  console.error(`Missing ${missing.join(', ')}.\nSet them as environment variables or in store.config.json (see store.config.example.json).`);
  process.exit(1);
}

/** Removes // and /* *\/ comments and trailing commas, leaving strings alone. */
function parseJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

const cfg = parseJsonc(readFileSync('wrangler.jsonc', 'utf8'));
if (store.WORKER_NAME) cfg.name = store.WORKER_NAME;
const db = cfg.d1_databases.find((d) => d.binding === 'DB');
if (store.D1_DATABASE_NAME) db.database_name = store.D1_DATABASE_NAME;
if (store.D1_DATABASE_ID) db.database_id = store.D1_DATABASE_ID;
const media = cfg.r2_buckets.find((b) => b.binding === 'MEDIA');
if (store.R2_BUCKET) media.bucket_name = store.R2_BUCKET;
const oauthKv = cfg.kv_namespaces.find((k) => k.binding === 'OAUTH_KV');
const kvId = pick('KV_NAMESPACE_ID');
if (kvId) oauthKv.id = kvId;
if (customDomain) {
  cfg.routes = [{ pattern: customDomain, custom_domain: true }];
  cfg.vars = { ...cfg.vars, PUBLIC_HOST: customDomain };
  cfg.workers_dev = true; // keep the workers.dev address working; the app redirects it to the domain
}
// Lets the Usage page read account-wide numbers once CF_ANALYTICS_TOKEN is saved as a secret.
const accountId = pick('CF_ACCOUNT_ID') || pick('CLOUDFLARE_ACCOUNT_ID');
if (accountId) cfg.vars = { ...cfg.vars, CF_ACCOUNT_ID: accountId };
// The hub that watches this store (see the catalog-hub project). Its address is not secret.
const hubUrl = pick('HUB_URL').replace(/\/+$/, '');
if (hubUrl) cfg.vars = { ...cfg.vars, HUB_URL: hubUrl };
delete cfg.$schema;

// Written next to wrangler.jsonc so relative paths (src/, public/, migrations/) still resolve.
const out = 'wrangler.deploy.json';
writeFileSync(out, JSON.stringify(cfg, null, 2) + '\n');
console.log(`Store: worker "${cfg.name}", database "${db.database_name}" (${db.database_id}), bucket "${media.bucket_name}"${customDomain ? `, domain ${customDomain}` : ''}`);

const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--config', out], { stdio: 'inherit' });
if (configOnly) {
  // done
} else if (dryRun) {
  wrangler('deploy', '--dry-run', '--outdir', '.wrangler/dry-run');
} else {
  if (!kvId) ensureKv();
  // Only migrations this database has not run yet are applied, so this is safe on every deploy.
  wrangler('d1', 'migrations', 'apply', 'DB', '--remote');
  const log = execFileSync('npx', ['wrangler', 'deploy', '--config', out], { stdio: ['inherit', 'pipe', 'inherit'] }).toString();
  process.stdout.write(log);
  if (hubUrl) await registerWithHub(log);
}

/**
 * Finds or creates the "<worker>-oauth" KV namespace and writes its id into wrangler.deploy.json.
 * On failure the binding is left out: the store deploys and the assistant stays unavailable.
 */
function ensureKv() {
  const title = `${cfg.name}-oauth`;
  const run = (...args) => execFileSync('npx', ['wrangler', ...args], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  try {
    let id = JSON.parse(run('kv', 'namespace', 'list')).find((n) => n.title === title)?.id;
    if (!id) {
      id = (run('kv', 'namespace', 'create', title).match(/[0-9a-f]{32}/) || [])[0];
      if (!id) throw new Error('no id in the output');
      console.log(`KV: created namespace "${title}" (${id}).`);
    }
    oauthKv.id = id;
  } catch (e) {
    console.log(`KV: could not find or create "${title}" (${e.message.split('\n')[0]}). Deploying without the AI assistant's storage.`);
    cfg.kv_namespaces = cfg.kv_namespaces.filter((k) => k !== oauthKv);
  }
  writeFileSync(out, JSON.stringify(cfg, null, 2) + '\n');
}

/** Adds (or updates) this store in the hub. A failure here never fails the deploy. */
async function registerWithHub(deployLog) {
  const key = (process.env.HUB_REGISTER_KEY || '').trim();
  if (!key) {
    console.log(`\nHub: HUB_URL is set but HUB_REGISTER_KEY is not, so the store was not added to ${hubUrl}. Set it and deploy again, or add the store on the hub's "Add store" page.`);
    return;
  }
  const url = customDomain ? `https://${customDomain}` : (deployLog.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i) || [])[0];
  if (!url) {
    console.log('\nHub: could not tell the store address from the deploy output; set CUSTOM_DOMAIN, or add the store on the hub by hand.');
    return;
  }
  // A fresh key on every deploy: saved on the store first, then sent to the hub.
  const secret = randomBytes(32).toString('base64url');
  try {
    execFileSync('npx', ['wrangler', 'secret', 'put', 'HUB_SECRET', '--config', out], { input: secret, stdio: ['pipe', 'ignore', 'inherit'] });
    const res = await fetch(`${hubUrl}/api/register`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ url, name: cfg.name, secret }),
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    console.log(`\nHub: ${data.added ? 'added' : 'updated'} ${url} on ${hubUrl}.`);
  } catch (e) {
    console.log(`\nHub: could not register the store (${e.message}). The store works; deploy again to retry.`);
  }
}
