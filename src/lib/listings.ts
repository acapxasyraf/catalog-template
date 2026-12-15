import { conform, kindOf, parseAttrs } from './kinds';
import { parseSpecs } from './util';
import { normaliseLocation, parseOldLocation, placeText, storePlaceText } from './location';
import type { Settings } from './types';

type Row = { id: number; kind: string; category_kind: string | null; attrs: string; specs: string; facets: string; state: string; town: string; address: string };

/**
 * Brings listings in line with their type (see `conform`): after a save, an import, a category's type
 * changing or the store's usual type changing. Only rows that change are written.
 */
export async function refreshListings(db: D1Database, s: Settings, which: { ids?: number[]; categoryId?: number; all?: boolean }) {
  let where = '';
  const params: unknown[] = [];
  if (which.ids) {
    if (!which.ids.length) return 0;
    where = `WHERE p.id IN (${which.ids.map(() => '?').join(',')})`;
    params.push(...which.ids);
  } else if (which.categoryId) {
    where = 'WHERE p.category_id = ?';
    params.push(which.categoryId);
  } else if (!which.all) return 0;
  let changed = 0;
  for (let after = 0; ; ) {
    const { results } = await db
      .prepare(`SELECT p.id, p.kind, c.kind AS category_kind, p.attrs, p.specs, p.facets, p.state, p.town, p.address FROM products p LEFT JOIN categories c ON c.id = p.category_id ${where ? `${where} AND` : 'WHERE'} p.id > ? ORDER BY p.id LIMIT 500`)
      .bind(...params, after)
      .all<Row>();
    if (!results.length) break;
    after = results[results.length - 1].id;
    const stmts: D1PreparedStatement[] = [];
    for (const r of results) {
      const kind = kindOf(r, s.defaultKind);
      const before = parseAttrs(r.attrs);
      // Property's old free-text "location" detail (before 1.11) becomes the listing's place, once.
      if (before.location !== undefined) {
        if (!r.state && !r.town && before.location.trim()) {
          const old = normaliseLocation(parseOldLocation(before.location), s);
          stmts.push(
            db.prepare('UPDATE products SET state = ?, town = ?, address = CASE WHEN address = \'\' THEN ? ELSE address END, place_text = ? WHERE id = ?')
              .bind(old.state, old.town, old.address, placeText(old), r.id),
          );
        }
        delete before.location;
      }
      const c = conform(kind, before, parseSpecs(r.specs), s.language);
      const attrs = JSON.stringify(c.attrs);
      const specs = JSON.stringify(c.specs);
      const facets = JSON.stringify(c.facets);
      if (attrs === r.attrs && specs === r.specs && facets === r.facets) continue;
      stmts.push(db.prepare('UPDATE products SET attrs = ?, specs = ?, facets = ? WHERE id = ?').bind(attrs, specs, facets, r.id));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    changed += stmts.length;
    if (results.length < 500) break;
  }
  // Listings at the store's place search by its town and state too.
  if (which.all) await db.prepare("UPDATE products SET place_text = ? WHERE state = '' AND town = '' AND place_text <> ?").bind(storePlaceText(s), storePlaceText(s)).run();
  return changed;
}

/** Version of the listing data; listings written before it are brought in line once. */
const LISTINGS_VERSION = '1.11.0';
let checked = false;

export async function ensureListingsCurrent(db: D1Database, s: Settings) {
  if (checked) return;
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'listings_version'").first<{ value: string }>();
  if (row?.value !== LISTINGS_VERSION) {
    await refreshListings(db, s, { all: true });
    await db
      .prepare("INSERT INTO settings (key, value) VALUES ('listings_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .bind(LISTINGS_VERSION)
      .run();
  }
  checked = true;
}
