import { msg } from './i18n';
import type { Category, ProductImage, ProductRow, Variant } from './types';

const BASE_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug, c.kind AS category_kind,
    (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id`;

/** Splits free text into lowercase search words. */
export function tokenize(q: string): string[] {
  return q.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
}

/** Builds a safe FTS5 prefix query: `"lamp"* "oak"*`. Stemming makes "vases" match "vase". */
export function ftsQuery(q: string): string | null {
  const tokens = tokenize(q);
  return tokens.length ? tokens.map((t) => `"${t}"*`).join(' ') : null;
}

export type ListOptions = {
  q?: string;
  categoryId?: number | null;
  sort?: string;
  page: number;
  pageSize: number;
  includeUnpublished?: boolean;
  status?: string; // admin filter: published | draft | featured | out_of_stock
  minCents?: number | null;
  maxCents?: number | null;
  inStock?: boolean;
  /** One availability (AI assistant, template 1.12): in_stock | low_stock | out_of_stock | preorder. */
  availability?: string;
  /** Detail filters, by field key: standard values as in products.facets ({ transmission: 'auto' }). */
  facets?: Record<string, string>;
  /** A salesperson's view (template 1.8): without "hidden", only listings on the site and the ones they added. */
  visibleTo?: { memberId: number; hidden: boolean };
  /** Where (template 1.11): a state code and/or town. Listings with no place of their own are at the store's. */
  place?: { state?: string; town?: string; store: { state: string; town: string } };
};

/** The state and town a listing shows: its own, else the store's (bound twice: store state, store town). */
const SHOWN_STATE = "(CASE WHEN p.state = '' AND p.town = '' THEN ? ELSE p.state END)";
const SHOWN_TOWN = "(CASE WHEN p.state = '' AND p.town = '' THEN ? ELSE p.town END)";

export const SORTS: Record<string, string> = {
  relevance: msg('Best match'),
  newest: msg('Newest'),
  price_asc: msg('Price: low to high'),
  price_desc: msg('Price: high to low'),
  name: msg('Name A–Z'),
};

export const ADMIN_SORTS: Record<string, string> = {
  newest: msg('Newest'),
  updated: msg('Recently updated'),
  enquiries: msg('Most enquiries (30 days)'),
  name: msg('Name A–Z'),
  price_asc: msg('Price: low to high'),
};

const ENQUIRY_COUNT = `(SELECT COUNT(*) FROM enquiries e WHERE e.product_id = p.id AND e.created_at >= datetime('now', '-30 days'))`;

/** WHERE clause + params shared by the listing, its count and the category counts. */
function filters(o: ListOptions, ignoreCategory = false, ignoreFacet: string | true | null = null, ignorePlace: 'all' | 'town' | null = null) {
  const where: string[] = [];
  const params: unknown[] = [];
  let join = '';
  const match = o.q ? ftsQuery(o.q) : null;
  if (match) {
    join = 'JOIN (SELECT rowid AS fid, bm25(products_fts, 10.0, 3.0, 1.0, 4.0, 5.0, 2.0) AS rank FROM products_fts WHERE products_fts MATCH ?) f ON f.fid = p.id';
    params.push(match);
  }
  if (!o.includeUnpublished) where.push('p.published = 1');
  if (o.visibleTo && !o.visibleTo.hidden) {
    where.push('(p.published = 1 OR p.added_by = ?)');
    params.push(o.visibleTo.memberId);
  }
  if (o.status === 'published') where.push('p.published = 1');
  if (o.status === 'draft') where.push('p.published = 0');
  if (o.status === 'featured') where.push('p.featured = 1');
  if (o.status === 'out_of_stock') where.push("p.availability = 'out_of_stock'");
  if (o.categoryId && !ignoreCategory) {
    where.push('p.category_id = ?');
    params.push(o.categoryId);
  }
  if (o.minCents != null) {
    where.push('p.price_max_cents >= ?');
    params.push(o.minCents);
  }
  if (o.maxCents != null) {
    where.push('p.price_min_cents <= ?');
    params.push(o.maxCents);
  }
  if (o.inStock) where.push("p.availability != 'out_of_stock'");
  if (o.availability) {
    where.push('p.availability = ?');
    params.push(o.availability);
  }
  if (o.place && ignorePlace !== 'all') {
    if (o.place.state) {
      where.push(`${SHOWN_STATE} = ?`);
      params.push(o.place.store.state, o.place.state);
    }
    if (o.place.town && ignorePlace !== 'town') {
      where.push(`lower(${SHOWN_TOWN}) = lower(?)`);
      params.push(o.place.store.town, o.place.town);
    }
  }
  if (ignoreFacet !== true) {
    for (const [key, value] of Object.entries(o.facets ?? {})) {
      if (key === ignoreFacet || !/^[a-zA-Z]{1,30}$/.test(key) || !value) continue;
      where.push('json_extract(p.facets, ?) = ?');
      params.push(`$.${key}`, value);
    }
  }
  return { join, where: where.length ? `WHERE ${where.join(' AND ')}` : '', params, match };
}

export async function listProducts(db: D1Database, o: ListOptions) {
  const f = filters(o);
  let sort = o.sort ?? (f.match ? 'relevance' : 'newest');
  if (sort === 'relevance' && !f.match) sort = 'newest';
  const order =
    {
      relevance: 'f.rank ASC, p.id DESC',
      newest: 'p.created_at DESC, p.id DESC',
      updated: 'p.updated_at DESC, p.id DESC',
      enquiries: 'enquiry_count DESC, p.updated_at DESC',
      price_asc: 'p.price_min_cents IS NULL, p.price_min_cents ASC, p.id DESC',
      price_desc: 'p.price_max_cents IS NULL, p.price_max_cents DESC, p.id DESC',
      name: 'p.title COLLATE NOCASE ASC',
    }[sort] ?? 'p.created_at DESC, p.id DESC';
  const extra = sort === 'enquiries' || o.includeUnpublished ? `, ${ENQUIRY_COUNT} AS enquiry_count` : '';
  const select = BASE_SELECT.replace('AS image_key', `AS image_key${extra}`);
  const offset = (o.page - 1) * o.pageSize;
  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM products p ${f.join} ${f.where}`).bind(...f.params),
    db.prepare(`${select} ${f.join} ${f.where} ORDER BY ${order} LIMIT ? OFFSET ?`).bind(...f.params, o.pageSize, offset),
  ]);
  const total = (count.results[0] as { n: number }).n;
  return {
    items: rows.results as ProductRow[],
    total,
    page: o.page,
    pageSize: o.pageSize,
    pages: Math.max(1, Math.ceil(total / o.pageSize)),
    sort,
  };
}

/** Product ids matching admin filters (for "apply to all matching"). */
export async function matchingIds(db: D1Database, o: ListOptions, limit = 5000) {
  const f = filters({ ...o, includeUnpublished: true });
  const { results } = await db.prepare(`SELECT p.id FROM products p ${f.join} ${f.where} LIMIT ?`).bind(...f.params, limit).all<{ id: number }>();
  return results.map((r) => r.id);
}

/** Product counts per category for the current search and filters (category itself ignored). */
export async function categoryCounts(db: D1Database, o: ListOptions): Promise<Map<number, number>> {
  const f = filters(o, true, true);
  const { results } = await db
    .prepare(`SELECT p.category_id AS id, COUNT(*) AS n FROM products p ${f.join} ${f.where} GROUP BY p.category_id`)
    .bind(...f.params)
    .all<{ id: number | null; n: number }>();
  return new Map(results.filter((r) => r.id !== null).map((r) => [r.id as number, r.n]));
}

export type FacetCount = { value: string; label: string; n: number };

/**
 * For each detail filter: its values among the listings matching everything else, most common first,
 * with the wording most listings used ("Toyota").
 */
export async function facetCounts(db: D1Database, o: ListOptions, keys: string[]): Promise<Map<string, FacetCount[]>> {
  const out = new Map<string, FacetCount[]>();
  const safe = keys.filter((k) => /^[a-zA-Z]{1,30}$/.test(k));
  if (!safe.length) return out;
  const stmts = safe.map((key) => {
    const f = filters(o, false, key);
    const cond = `json_extract(p.facets, '$.${key}') IS NOT NULL`;
    return db
      .prepare(
        `SELECT json_extract(p.facets, '$.${key}') AS value, COUNT(*) AS n, MAX(json_extract(p.attrs, '$.${key}')) AS label
         FROM products p ${f.join} ${f.where ? `${f.where} AND ${cond}` : `WHERE ${cond}`} GROUP BY value ORDER BY n DESC, value LIMIT 40`,
      )
      .bind(...f.params);
  });
  const res = await db.batch(stmts);
  safe.forEach((key, i) => out.set(key, (res[i].results as FacetCount[]).map((r) => ({ value: String(r.value), label: String(r.label ?? r.value), n: r.n }))));
  return out;
}

export type PlaceCounts = { states: { code: string; n: number }[]; towns: { town: string; n: number }[] };

/** Listings per state and per town for the current search (towns narrowed by the chosen state). */
export async function placeCounts(db: D1Database, o: ListOptions & { place: NonNullable<ListOptions['place']> }): Promise<PlaceCounts> {
  const st = o.place.store;
  const a = filters(o, false, null, 'all');
  const b = filters(o, false, null, 'town');
  const [states, towns] = await db.batch([
    db.prepare(`SELECT ${SHOWN_STATE} AS code, COUNT(*) AS n FROM products p ${a.join} ${a.where} GROUP BY code HAVING code <> '' ORDER BY n DESC, code`).bind(st.state, ...a.params),
    db.prepare(`SELECT MAX(${SHOWN_TOWN}) AS town, COUNT(*) AS n FROM products p ${b.join} ${b.where} GROUP BY lower(${SHOWN_TOWN}) HAVING lower(${SHOWN_TOWN}) <> '' ORDER BY n DESC, town LIMIT 60`).bind(st.town, ...b.params, st.town, st.town),
  ]);
  return { states: states.results as PlaceCounts['states'], towns: towns.results as PlaceCounts['towns'] };
}

let placesCache: { key: string; value: boolean; at: number } | null = null;
/** Forget the cached answer of multiPlace (after a save that may change places). */
export const forgetPlaces = () => {
  placesCache = null;
};

/** multiPlace, remembered for a minute: the query reads every published listing. */
export async function multiPlaceCached(db: D1Database, store: { state: string; town: string }): Promise<boolean> {
  const key = `${store.state}|${store.town}`;
  if (placesCache && placesCache.key === key && Date.now() - placesCache.at < 60_000) return placesCache.value;
  const value = await multiPlace(db, store);
  placesCache = { key, value, at: Date.now() };
  return value;
}

/** Listings at the store's place carry the store's town and state as search words (after the store's place changes too). */
export async function syncStorePlaceText(db: D1Database, text: string) {
  forgetPlaces();
  await db.prepare("UPDATE products SET place_text = ? WHERE state = '' AND town = '' AND place_text <> ?").bind(text, text).run();
}

/** True when the store's listings are in more than one place (then filters and towns on cards show). */
export async function multiPlace(db: D1Database, store: { state: string; town: string }): Promise<boolean> {
  const r = await db
    .prepare(`SELECT COUNT(*) AS n FROM (SELECT DISTINCT ${SHOWN_STATE} || '|' || lower(${SHOWN_TOWN}) FROM products p WHERE p.published = 1 LIMIT 2)`)
    .bind(store.state, store.town)
    .first<number>('n');
  return (r ?? 0) > 1;
}

/* ---------------- Typo correction ---------------- */

// Words customers might type, built from product titles, categories and option values.
// Cached per Worker isolate for a few minutes; rebuilt lazily.
let vocab: { words: string[]; at: number } | null = null;
const VOCAB_TTL = 5 * 60 * 1000;

async function vocabulary(db: D1Database) {
  if (vocab && Date.now() - vocab.at < VOCAB_TTL) return vocab.words;
  const [titles, cats, opts] = await db.batch([
    db.prepare('SELECT title AS t FROM products WHERE published = 1 LIMIT 20000'),
    db.prepare('SELECT name AS t FROM categories'),
    db.prepare("SELECT DISTINCT option1 || ' ' || option2 AS t FROM product_variants LIMIT 5000"),
  ]);
  const set = new Set<string>();
  for (const r of [...titles.results, ...cats.results, ...opts.results] as { t: string }[]) {
    for (const w of tokenize(r.t ?? '')) if (w.length >= 3 && !/^\d+$/.test(w)) set.add(w);
  }
  vocab = { words: [...set], at: Date.now() };
  return vocab.words;
}

/** Edit distance with adjacent transpositions ("vsae" -> "vase" is 1). Stops early past `max`. */
function distance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

/**
 * Suggests a corrected query when a search finds nothing, e.g. "vaze" -> "vase".
 * Words that already appear in the catalog are kept as typed. Returns null if nothing changes.
 */
export async function correctQuery(db: D1Database, q: string): Promise<string | null> {
  const words = await vocabulary(db);
  const known = (t: string) => words.some((w) => w.startsWith(t) || (t.length > 4 && t.startsWith(w)));
  let changed = false;
  const out = tokenize(q).map((t) => {
    if (t.length < 3 || /^\d+$/.test(t) || known(t)) return t;
    const max = t.length <= 5 ? 1 : 2;
    let best: string | null = null;
    let bestD = max + 1;
    for (const w of words) {
      const dd = Math.min(distance(t, w, max), w.length > t.length ? distance(t, w.slice(0, t.length), max) + 1 : max + 1);
      if (dd < bestD) {
        bestD = dd;
        best = w;
        if (dd === 0) break;
      }
    }
    if (best && bestD <= max) {
      changed = true;
      return best;
    }
    return t;
  });
  return changed ? out.join(' ') : null;
}

/* ---------------- Single products ---------------- */

export async function featuredProducts(db: D1Database, limit = 8) {
  const { results } = await db
    .prepare(`${BASE_SELECT} WHERE p.published = 1 AND p.featured = 1 ORDER BY p.updated_at DESC LIMIT ?`)
    .bind(limit)
    .all<ProductRow>();
  return results;
}

export async function newestProducts(db: D1Database, limit = 8, excludeFeatured = true) {
  const { results } = await db
    .prepare(`${BASE_SELECT} WHERE p.published = 1 ${excludeFeatured ? 'AND p.featured = 0' : ''} ORDER BY p.created_at DESC, p.id DESC LIMIT ?`)
    .bind(limit)
    .all<ProductRow>();
  return results;
}

export async function relatedProducts(db: D1Database, p: ProductRow, limit = 4) {
  const { results } = await db
    .prepare(`${BASE_SELECT} WHERE p.published = 1 AND p.id != ? AND (p.category_id IS ? ) ORDER BY RANDOM() LIMIT ?`)
    .bind(p.id, p.category_id, limit)
    .all<ProductRow>();
  return results;
}

export async function getProductBySlug(db: D1Database, slug: string, includeUnpublished = false) {
  return db
    .prepare(`${BASE_SELECT} WHERE p.slug = ? ${includeUnpublished ? '' : 'AND p.published = 1'}`)
    .bind(slug)
    .first<ProductRow>();
}

export async function getProductById(db: D1Database, id: number) {
  return db.prepare(`${BASE_SELECT} WHERE p.id = ?`).bind(id).first<ProductRow>();
}

export async function productImages(db: D1Database, productId: number) {
  const { results } = await db
    .prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort, id')
    .bind(productId)
    .all<ProductImage>();
  return results;
}

export async function productVariants(db: D1Database, productId: number) {
  const { results } = await db
    .prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY sort, id')
    .bind(productId)
    .all<Variant>();
  return results;
}

export async function listCategories(db: D1Database, publishedOnly = true) {
  const { results } = await db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id ${publishedOnly ? 'AND p.published = 1' : ''}) AS count
       FROM categories c ORDER BY c.sort, c.name`,
    )
    .all<Category>();
  return results;
}

export async function uniqueSlug(db: D1Database, base: string, exceptId?: number) {
  let slug = base;
  for (let i = 2; i < 500; i++) {
    const hit = await db.prepare('SELECT id FROM products WHERE slug = ?').bind(slug).first<{ id: number }>();
    if (!hit || hit.id === exceptId) return slug;
    slug = `${base}-${i}`;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}
