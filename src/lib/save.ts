import { placeText } from './location';
import { uniqueSlug } from './products';
import type { Variant } from './types';
import { AVAILABILITY, slugify } from './util';

export type VariantInput = {
  id?: number | null;
  option1: string;
  option2: string;
  price_cents: number | null;
  compare_cents: number | null;
  sku: string;
  availability: string;
  image_id?: number | null;
};

export type ProductInput = {
  title: string;
  slug?: string;
  summary: string;
  description: string;
  price_cents: number | null;
  compare_cents: number | null;
  category_id: number | null;
  sku: string;
  availability: string;
  featured: boolean;
  published: boolean;
  specs: [string, string][];
  /** Listing type ('' = the category's), detail fields and questions (template 1.7). */
  kind: string;
  attrs: Record<string, string>;
  faqs: [string, string][];
  option1_name: string;
  option2_name: string;
  variants: VariantInput[];
  /** Where it is (template 1.11); left out = unchanged. */
  location?: Location;
};

export type Location = { state: string; town: string; address: string; map_url: string };

/** Saves a listing's place and its search words (place_text). */
export const locationStatement = (db: D1Database, id: number, l: Location) =>
  db
    .prepare('UPDATE products SET state = ?, town = ?, address = ?, map_url = ?, place_text = ? WHERE id = ?')
    .bind(l.state, l.town.slice(0, 60), l.address.slice(0, 200), l.map_url.slice(0, 500), placeText(l), id);

const AVAIL_RANK = ['in_stock', 'low_stock', 'preorder', 'out_of_stock'];

export function cleanAvailability(v: string) {
  return v in AVAILABILITY ? v : 'in_stock';
}

/** Price range and overall stock status, derived from the variants when there are any. */
export function summarise(p: Pick<ProductInput, 'price_cents' | 'availability' | 'variants'>) {
  if (!p.variants.length) return { min: p.price_cents, max: p.price_cents, availability: cleanAvailability(p.availability) };
  const prices = p.variants.map((v) => v.price_cents ?? p.price_cents).filter((n): n is number => n !== null);
  const best = p.variants.map((v) => AVAIL_RANK.indexOf(cleanAvailability(v.availability))).reduce((a, b) => Math.min(a, b), 3);
  return {
    min: prices.length ? Math.min(...prices) : null,
    max: prices.length ? Math.max(...prices) : null,
    availability: AVAIL_RANK[best],
  };
}

/** Creates or updates a product and syncs its variants. Returns the product id. */
export async function upsertProduct(db: D1Database, input: ProductInput, id: number | null): Promise<number> {
  const slug = await uniqueSlug(db, slugify(input.slug || input.title), id ?? undefined);
  // Options only make sense with a name; drop variant rows that have no values at all.
  const o1 = input.option1_name.trim().slice(0, 40);
  const o2 = o1 ? input.option2_name.trim().slice(0, 40) : '';
  const variants = o1
    ? input.variants
        .map((v) => ({ ...v, option1: v.option1.trim().slice(0, 60), option2: o2 ? v.option2.trim().slice(0, 60) : '' }))
        .filter((v) => v.option1)
    : [];
  const sum = summarise({ ...input, variants });
  const values = [
    slug, input.title.slice(0, 160), input.summary.slice(0, 240), input.description.slice(0, 20_000), input.price_cents, input.compare_cents,
    input.category_id, input.sku.slice(0, 60), sum.availability, input.featured ? 1 : 0, input.published ? 1 : 0,
    JSON.stringify(input.specs.slice(0, 40)), variants.length ? o1 : '', variants.length ? o2 : '', sum.min, sum.max,
    input.kind, JSON.stringify(cleanAttrs(input.attrs)), JSON.stringify(input.faqs.filter(([q, a]) => q.trim() && a.trim()).slice(0, 20)),
  ];
  if (id) {
    await db
      .prepare(
        `UPDATE products SET slug=?, title=?, summary=?, description=?, price_cents=?, compare_cents=?, category_id=?, sku=?,
         availability=?, featured=?, published=?, specs=?, option1_name=?, option2_name=?, price_min_cents=?, price_max_cents=?,
         kind=?, attrs=?, faqs=?, updated_at=datetime('now') WHERE id=?`,
      )
      .bind(...values, id)
      .run();
  } else {
    const r = await db
      .prepare(
        `INSERT INTO products (slug, title, summary, description, price_cents, compare_cents, category_id, sku, availability,
         featured, published, specs, option1_name, option2_name, price_min_cents, price_max_cents, kind, attrs, faqs)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .bind(...values)
      .run();
    id = r.meta.last_row_id as number;
  }
  await syncVariants(db, id, variants);
  if (input.location) await locationStatement(db, id, input.location).run();
  return id;
}

async function syncVariants(db: D1Database, productId: number, variants: VariantInput[]) {
  const { results: existing } = await db.prepare('SELECT id FROM product_variants WHERE product_id = ?').bind(productId).all<Pick<Variant, 'id'>>();
  const keep = new Set(variants.map((v) => v.id).filter(Boolean));
  const stmts: D1PreparedStatement[] = [];
  for (const e of existing) if (!keep.has(e.id)) stmts.push(db.prepare('DELETE FROM product_variants WHERE id = ?').bind(e.id));
  const existingIds = new Set(existing.map((e) => e.id));
  variants.forEach((v, i) => {
    const vals = [v.option1, v.option2, v.price_cents, v.compare_cents, v.sku.slice(0, 60), cleanAvailability(v.availability), v.image_id ?? null, i];
    if (v.id && existingIds.has(v.id)) {
      stmts.push(
        db.prepare('UPDATE product_variants SET option1=?, option2=?, price_cents=?, compare_cents=?, sku=?, availability=?, image_id=?, sort=? WHERE id=? AND product_id=?')
          .bind(...vals, v.id, productId),
      );
    } else {
      stmts.push(
        db.prepare('INSERT INTO product_variants (option1, option2, price_cents, compare_cents, sku, availability, image_id, sort, product_id) VALUES (?,?,?,?,?,?,?,?,?)')
          .bind(...vals, productId),
      );
    }
  });
  if (stmts.length) await db.batch(stmts);
}

/** Parses "Label: value" lines into spec pairs. */
export function parseSpecLines(text: string, sep: RegExp = /\n/): [string, string][] {
  return text
    .split(sep)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(':');
      return (i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : [l, '']) as [string, string];
    });
}

const cleanAttrs = (a: Record<string, string>) =>
  Object.fromEntries(Object.entries(a).map(([k, v]) => [k.slice(0, 40), String(v).trim().slice(0, 300)] as const).filter(([, v]) => v).slice(0, 40));

/**
 * Questions and answers from the admin's text box: blocks separated by an empty line, the first line
 * the question and the rest the answer.
 *   Is the price negotiable?
 *   A little, for cash buyers.
 */
export function parseFaqText(text: string): [string, string][] {
  return text
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((block) => block.split('\n').map((l) => l.trim()).filter(Boolean))
    .filter((lines) => lines.length >= 2)
    .map((lines) => [lines[0].replace(/^(q|s)[:.]\s*/i, '').slice(0, 300), lines.slice(1).join(' ').replace(/^(a|j)[:.]\s*/i, '').slice(0, 2000)] as [string, string])
    .slice(0, 20);
}
export const faqText = (faqs: [string, string][]) => faqs.map(([q, a]) => `${q}\n${a}`).join('\n\n');
export const parseFaqs = (json: string | null | undefined): [string, string][] => {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && typeof x[1] === 'string') : [];
  } catch {
    return [];
  }
};
