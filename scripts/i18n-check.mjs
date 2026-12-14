#!/usr/bin/env node
// Lists texts that are missing from a translation dictionary.
//
//   npm run i18n:check            report, exit 1 when something is missing
//   npm run i18n:check -- --keys  print every text as JSON (to start a new dictionary)
//   npm run i18n:check -- --write rewrite src/lib/site-texts.json, the store texts sellers can reword
//
// A translatable text is the first argument of t('…'), t.rich('…'), t("…") or msg('…') in src/ and
// public/. Texts the browser scripts use must also be listed in CLIENT_TEXTS (src/lib/i18n.ts).
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|m?js)$/.test(name)) files.push(p);
  }
};
walk(join(root, 'src'));
walk(join(root, 'public'));

// t('…'), t.rich('…'), msg('…'), tr(s)('…'), new UserError('…') with a plain string literal as first argument.
const CALL = /(?:\b(?:t|t\.rich|msg|new UserError)|\btr\((?:[^()]|\([^()]*\))*\))\(\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g;
const unquote = (lit) => {
  const body = lit.slice(1, -1);
  return body.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c);
};

const keys = new Map(); // text -> first place used
const clientUsed = new Set();
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(CALL)) {
    const text = unquote(m[1]);
    if (!keys.has(text)) keys.set(text, `${relative(root, f)}:${src.slice(0, m.index).split('\n').length}`);
    if (relative(root, f).startsWith('public')) clientUsed.add(text);
  }
}

// t(cond ? 'a' : 'b') hides both texts from this check: write cond ? t('a') : t('b') instead.
const HIDDEN = /\bt(?:\.rich)?\((?:[^'"()]|\([^()]*\))*\?\s*['"]/g;
const hidden = [];
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(HIDDEN)) hidden.push(`${relative(root, f)}:${src.slice(0, m.index).split('\n').length}`);
}

// Store texts, by where they show; the admin Texts page lists these (src/lib/site-texts.json).
const AREAS = [
  ['header', /^src\/views\/site\/layout\.tsx$/],
  ['home', /^src\/views\/site\/home\.tsx$/],
  ['listings', /^src\/views\/site\/(products|components)\.tsx$/],
  ['product', /^src\/views\/site\/product\.tsx$/],
  ['about', /^src\/views\/site\/about\.tsx$/],
  ['other', /^(src\/routes\/site\.tsx|src\/index\.tsx|src\/lib\/util\.ts|public\/app\.js)$/],
];
const siteTexts = [];
for (const [area, re] of AREAS) {
  for (const f of files.filter((f) => re.test(relative(root, f))).sort()) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(CALL)) {
      const text = unquote(m[1]);
      if (!siteTexts.some((x) => x.text === text)) siteTexts.push({ text, area });
    }
  }
}
const siteFile = join(root, 'src/lib/site-texts.json');
const siteJson = JSON.stringify(siteTexts, null, 1) + '\n';
if (process.argv.includes('--write')) {
  writeFileSync(siteFile, siteJson);
  console.log(`site-texts.json: ${siteTexts.length} store texts.`);
}

if (process.argv.includes('--keys')) {
  console.log(JSON.stringify(Object.fromEntries([...keys.keys()].sort().map((k) => [k, ''])), null, 2));
  process.exit(0);
}

let problems = hidden.length;
let current = '';
try { current = readFileSync(siteFile, 'utf8'); } catch {}
if (current !== siteJson) {
  console.log('src/lib/site-texts.json is out of date: run npm run i18n:check -- --write');
  problems++;
}
for (const at of hidden) console.log(`Texts chosen inside t(…) cannot be checked; use cond ? t('a') : t('b') (${at})`);
const i18nSrc = readFileSync(join(root, 'src/lib/i18n.ts'), 'utf8');
const clientBlock = i18nSrc.slice(i18nSrc.indexOf('CLIENT_TEXTS'));
const clientListed = new Set([...clientBlock.slice(0, clientBlock.indexOf('];')).matchAll(CALL)].map((m) => unquote(m[1])));
for (const text of clientUsed) {
  if (!clientListed.has(text)) {
    console.log(`Browser text not in CLIENT_TEXTS: ${JSON.stringify(text)} (${keys.get(text)})`);
    problems++;
  }
}

for (const dictFile of readdirSync(join(root, 'src/lib')).filter((n) => /^i18n-\w+\.json$/.test(n))) {
  const dict = JSON.parse(readFileSync(join(root, 'src/lib', dictFile), 'utf8'));
  const missing = [...keys.keys()].filter((k) => !dict[k]);
  const unused = Object.keys(dict).filter((k) => !keys.has(k));
  // {one} and {One} are the same word in two cases, so either may be used.
  const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1].toLowerCase()).sort().join(',');
  const mismatched = [...keys.keys()].filter((k) => dict[k] && placeholders(dict[k]) !== placeholders(k));
  for (const k of missing) console.log(`${dictFile}: missing ${JSON.stringify(k)} (${keys.get(k)})`);
  for (const k of mismatched) console.log(`${dictFile}: placeholders differ for ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`);
  for (const k of unused) console.log(`${dictFile}: not used any more ${JSON.stringify(k)}`);
  problems += missing.length + mismatched.length;
  console.log(`${dictFile}: ${keys.size - missing.length} of ${keys.size} texts translated${unused.length ? `, ${unused.length} unused` : ''}.`);
}
process.exit(problems ? 1 : 0);
