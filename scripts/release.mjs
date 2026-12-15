// Builds a release of this template for the hub: the bundled Worker, the static files and the
// database migrations, as one JSON manifest. The hub creates and updates the stores it hosts from it.
//
//   node scripts/release.mjs [--out dist/release.json]
//
// The release workflow (.github/workflows/release.yml) runs this on a version tag and uploads the
// file to the hub (POST /api/releases with the hub's RELEASE_KEY).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const out = arg('--out', 'dist/release.json');

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
// wrangler.jsonc allows comments; strip them (line comments outside strings) before parsing.
const cfg = JSON.parse(readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));

const build = mkdtempSync(join(tmpdir(), 'release-'));
try {
  execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--outdir', build], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });

  const modules = readdirSync(build)
    .filter((f) => /\.(m?js|wasm|txt|bin)$/.test(f))
    .map((name) => ({
      name,
      type: name.endsWith('.wasm') ? 'wasm' : name.endsWith('.txt') ? 'text' : name.endsWith('.bin') ? 'data' : 'esm',
      b64: readFileSync(join(build, name)).toString('base64'),
    }));

  const walk = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
  const assets = walk(cfg.assets.directory)
    .sort()
    .map((p) => ({ path: '/' + relative(cfg.assets.directory, p).split('\\').join('/'), b64: readFileSync(p).toString('base64') }));

  const migrations = readdirSync('migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .map((name) => ({ name, sql: readFileSync(join('migrations', name), 'utf8') }));

  let commit = '';
  try {
    commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    /* not a git checkout */
  }

  const release = {
    version: pkg.version,
    compatibilityDate: cfg.compatibility_date,
    compatibilityFlags: cfg.compatibility_flags ?? [],
    mainModule: 'index.js',
    modules,
    assets,
    migrations,
    builtAt: new Date().toISOString(),
    commit,
  };
  if (!modules.some((m) => m.name === release.mainModule)) throw new Error('the build has no index.js');
  const body = JSON.stringify(release);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, body);
  const mb = (Buffer.byteLength(body) / 1048576).toFixed(1);
  console.log(`release ${release.version}, ${modules.length} module${modules.length === 1 ? '' : 's'}, ${assets.length} assets, ${migrations.length} migrations, ${mb} MB → ${out}`);
} finally {
  rmSync(build, { recursive: true, force: true });
}
