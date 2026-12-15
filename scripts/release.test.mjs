// node --test scripts/release.test.mjs — builds a release manifest and checks its shape.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('release.mjs writes a complete manifest', () => {
  const out = join(mkdtempSync(join(tmpdir(), 'rel-')), 'release.json');
  const log = execFileSync('node', ['scripts/release.mjs', '--out', out], { encoding: 'utf8', env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  const r = JSON.parse(readFileSync(out, 'utf8'));
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(r.version, pkg.version);
  assert.match(log, new RegExp(`release ${pkg.version.replace(/\./g, '\\.')}, \\d+ modules?, \\d+ assets, \\d+ migrations, [\\d.]+ MB`));
  assert.equal(r.mainModule, 'index.js');
  assert.ok(r.modules.some((m) => m.name === 'index.js' && m.type === 'esm' && m.b64.length > 1000));
  assert.ok(!r.modules.some((m) => m.name.endsWith('.map') || m.name === 'README.md'), 'no source maps or README');
  assert.deepEqual(r.compatibilityFlags, ['nodejs_compat']);
  assert.match(r.compatibilityDate, /^\d{4}-\d{2}-\d{2}$/);
  const migs = readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
  assert.deepEqual(r.migrations.map((m) => m.name), migs);
  assert.ok(r.migrations[0].sql.includes('CREATE TABLE'));
  for (const p of ['/styles.css', '/sw.js', '/icons/icon-192.png']) assert.ok(r.assets.some((a) => a.path === p), p);
  assert.ok(Buffer.byteLength(JSON.stringify(r)) < 3 * 1024 * 1024 * 1.4, 'under the Worker size limit once decoded');
  assert.match(r.commit, /^[0-9a-f]{7,40}$/);
});
