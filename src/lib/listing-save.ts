import { getSettings, saveSettings } from './settings';
import { newIndexNowKey, pingIndexNow } from './aiseo';
import { refreshListings } from './listings';
import { cleanMapUrl, stateCode, storePlaceText } from './location';
import { deleteUnusedImages, fetchImage, UserError } from './media';
import { getProductById, listCategories, productImages, productVariants, syncStorePlaceText } from './products';
import { parseFaqs, upsertProduct, type ProductInput, type VariantInput } from './save';
import type { Member } from './team';
import type { Env, ProductImage, ProductRow, Settings } from './types';
import { tr, type T } from './i18n';
import { isKind, kindOf, parseAttrs, KIND_IDS } from './kinds';
import { parseMoney, parseSpecs, slugify } from './util';
import { AVAILABILITY_KEYS } from './wording';
import { readUsage, uploadsBlocked } from './usage';

/**
 * Saving listings (template 1.12): the steps every save takes, shared by the admin form
 * (src/routes/admin.tsx), the CSV import and the AI assistant's tools (src/lib/mcp.ts).
 */

export async function categorySlug(db: D1Database, name: string, exceptId?: number) {
  const base = slugify(name);
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const hit = await db.prepare('SELECT id FROM categories WHERE slug = ?').bind(slug).first<{ id: number }>();
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${Date.now()}`;
}

/** A category by name (any case), created at the end of the list if there is none. */
export async function ensureCategory(db: D1Database, name: string, cache: Map<string, number>) {
  const k = name.toLowerCase();
  if (cache.has(k)) return cache.get(k)!;
  const hit = await db.prepare('SELECT id FROM categories WHERE lower(name) = ?').bind(k).first<{ id: number }>();
  if (hit) return cache.set(k, hit.id).get(k)!;
  const max = await db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM categories').first<{ m: number }>();
  const r = await db.prepare('INSERT INTO categories (name, slug, sort) VALUES (?, ?, ?)').bind(name, await categorySlug(db, name), (max?.m ?? 0) + 1).run();
  return cache.set(k, r.meta.last_row_id as number).get(k)!;
}

/** Applies a product's photo list from the sheet: keeps known photos, downloads new web addresses. */
export async function syncImages(env: Env, t: T, blocked: boolean, origin: string, productId: number, title: string, refs: string[], budget: { left: number }, warnings: string[], stopNote?: string) {
  const db = env.DB;
  const current = await productImages(db, productId);
  budget.left--;
  const next: { key: string; source: string; existing?: ProductImage }[] = [];
  for (const ref of refs.slice(0, 12)) {
    let key: string | null = null;
    if (ref.startsWith('ph:')) key = ref;
    else if (ref.startsWith(`${origin}/media/`) || ref.startsWith('/media/')) key = ref.replace(origin, '').slice('/media/'.length);
    const existing = current.find((i) => (key && i.key === key) || (!key && i.source_url === ref));
    if (existing) { next.push({ key: existing.key, source: existing.source_url ?? '', existing }); continue; }
    if (key) { next.push({ key, source: '' }); continue; }
    if (!/^https?:\/\//i.test(ref)) { warnings.push(t('“{title}”: “{ref}” is not a web address, skipped.', { title, ref })); continue; }
    if (budget.left < 4) { warnings.push(stopNote ?? t('“{title}”: stopped downloading photos to stay within limits. Run the same file again to fetch the rest.', { title })); break; }
    if (blocked) { warnings.push(t('“{title}”: photo skipped, because new photos are paused near the free storage limit.', { title })); break; }
    try {
      budget.left -= 3; // the download, the R2 write and the usage count
      next.push({ key: await fetchImage(env, ref, 'products'), source: ref });
    } catch (e) {
      warnings.push(`“${title}”: ${e instanceof UserError ? e.say(t) : t('photo download failed.')}`);
    }
  }
  const keepIds = new Set(next.map((n) => n.existing?.id).filter(Boolean));
  const stmts: D1PreparedStatement[] = [];
  for (const img of current) {
    if (keepIds.has(img.id)) continue;
    stmts.push(db.prepare('DELETE FROM product_images WHERE id = ?').bind(img.id));
  }
  next.forEach((n, i) => {
    stmts.push(
      n.existing
        ? db.prepare('UPDATE product_images SET sort = ? WHERE id = ?').bind(i, n.existing.id)
        : db.prepare('INSERT INTO product_images (product_id, key, alt, sort, source_url) VALUES (?, ?, ?, ?, ?)').bind(productId, n.key, title, i, n.source),
    );
  });
  if (stmts.length) { await db.batch(stmts); budget.left--; }
  const dropped = current.filter((img) => !keepIds.has(img.id) && !next.some((n) => n.key === img.key)).map((img) => img.key);
  if (dropped.length) { await deleteUnusedImages(env, dropped); budget.left -= 2; }
}

/** Web addresses of listings, for telling search engines what changed. */
export async function slugsOf(db: D1Database, ids: number[]) {
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const ch = ids.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT slug FROM products WHERE id IN (${ch.map(() => '?').join(',')})`).bind(...ch).all<{ slug: string }>();
    out.push(...results.map((r) => r.slug));
  }
  return out;
}

/** Tells IndexNow search engines about changed or removed listings (see lib/aiseo.ts). Run after the response. */
export async function announceSlugs(env: Env, s: Settings, origin: string, slugs: string[]) {
  if (!s.seo.indexNow || !slugs.length) return;
  const other = s.languageSwitch ? (s.language === 'en' ? 'ms' : 'en') : null;
  const paths = slugs.flatMap((slug) => [`/p/${slug}`, ...(other ? [`/${other}/p/${slug}`] : [])]);
  let cur = s;
  if (!/^[a-f0-9]{32}$/.test(cur.seo.indexNowKey)) {
    // The first announcement creates the key the search engines check at /<key>.txt.
    cur = await getSettings(env.DB);
    cur.seo.indexNowKey = newIndexNowKey();
    await saveSettings(env.DB, cur);
  }
  await pingIndexNow(cur, origin, paths);
}

/** Owner-only fields (template 1.8): lowest price and private note. Left out = unchanged. */
export type OwnerFields = { lowestCents?: number | null; privateNote?: string };

/**
 * Saves a whole listing and takes the steps every save needs: a salesperson's save keeps whether it
 * is shown or featured and marks a new listing as theirs; the owner's sets the owner-only fields;
 * then the listing's filters and search words are refreshed.
 */
export async function saveListingInput(env: Env, s: Settings, member: Member | null, id: number | null, input: ProductInput, owner: OwnerFields = {}, known?: ProductRow | null) {
  const db = env.DB;
  const existing = id ? (known !== undefined ? known : await getProductById(db, id)) : null;
  if (member) {
    input.featured = !!existing?.featured;
    input.published = !!existing?.published;
  }
  const savedId = await upsertProduct(db, input, id);
  if (member) {
    if (!existing) await db.prepare('UPDATE products SET added_by = ? WHERE id = ?').bind(member.id, savedId).run();
  } else if (owner.lowestCents !== undefined || owner.privateNote !== undefined) {
    await db
      .prepare('UPDATE products SET lowest_cents = CASE WHEN ? THEN ? ELSE lowest_cents END, private_note = CASE WHEN ? THEN ? ELSE private_note END WHERE id = ?')
      .bind(owner.lowestCents !== undefined ? 1 : 0, owner.lowestCents ?? null, owner.privateNote !== undefined ? 1 : 0, (owner.privateNote ?? '').slice(0, 2000), savedId)
      .run();
  }
  await refreshListings(db, s, { ids: [savedId] });
  // Listings at the store's place carry its place in their search words.
  if (!input.location || (!input.location.state && !input.location.town)) await syncStorePlaceText(db, storePlaceText(s));
  return savedId;
}

/* ---------------- Partial saves (AI assistant) ---------------- */

/** Fields of a listing that a change may give; anything left out stays as it is. */
export type ListingPatch = {
  title?: string;
  summary?: string;
  description?: string;
  price?: string | number | null;
  wasPrice?: string | number | null;
  category?: string;
  type?: string;
  details?: Record<string, string>;
  sku?: string;
  availability?: string;
  location?: { state?: string; town?: string; address?: string; mapUrl?: string };
  photos?: string[];
  show?: boolean;
  featured?: boolean;
  lowestPrice?: string | number | null;
  privateNote?: string;
  /** Options by id (as get_listing lists them): their own price or availability. */
  options?: { id: number; price?: string | number | null; availability?: string }[];
};

export type SaveResult = { id: number; warnings: string[] } | { error: string; list?: string[] };

/** "RM 45,000" → 4500000 cents; null stays null (price on request); anything else is an error. */
function cents(v: string | number | null | undefined, field: string): number | null | { error: string } {
  if (v === null) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v < 1e12 ? Math.round(v * 100) : { error: `${field} must be an amount, e.g. 45000.` };
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (!/\d/.test(s) || /[a-z]{4,}/i.test(s.replace(/^(rm|myr|usd|sgd)/i, ''))) return { error: `${field} must be an amount, e.g. "RM 45,000".` };
  return parseMoney(s);
}
const bad = (v: unknown): v is { error: string } => typeof v === 'object' && v !== null && 'error' in v;

/**
 * Adds (id null) or changes a listing from a patch, as the AI assistant's tools do. A salesperson
 * (member) may not show, hide or feature, set owner-only fields, or make a new category; their new
 * listings start hidden. The caller checks who may change which listing.
 */
/** For the AI assistant: the listing already read, and how many calls the request has left (photos stop in time). */
export type SaveOptions = { existing?: ProductRow | null; callsLeft?: () => number };

export async function saveListing(env: Env, s: Settings, member: Member | null, id: number | null, patch: ListingPatch, origin: string, o: SaveOptions = {}): Promise<SaveResult> {
  const db = env.DB;
  const t = tr(s);
  if (member && (patch.show !== undefined || patch.featured !== undefined)) return { error: 'Only the owner can show, hide or feature listings.' };
  if (member && (patch.lowestPrice !== undefined || patch.privateNote !== undefined)) return { error: 'Only the owner can set the lowest price and private note.' };
  const p: ProductRow | null = id ? (o.existing !== undefined ? o.existing : await getProductById(db, id)) : null;
  if (id && !p) return { error: 'No listing found with that id.' };
  const title = patch.title !== undefined ? patch.title.trim().slice(0, 160) : p?.title ?? '';
  if (!title) return { error: 'A listing needs a title.' };
  if (patch.availability !== undefined && !(AVAILABILITY_KEYS as string[]).includes(patch.availability)) return { error: 'Availability must be one of:', list: AVAILABILITY_KEYS };
  const price = patch.price !== undefined ? cents(patch.price, 'price') : p?.price_cents ?? null;
  if (bad(price)) return price;
  const was = patch.wasPrice !== undefined ? cents(patch.wasPrice, 'wasPrice') : p?.compare_cents ?? null;
  if (bad(was)) return was;
  const lowest = patch.lowestPrice !== undefined ? cents(patch.lowestPrice, 'lowestPrice') : undefined;
  if (bad(lowest)) return lowest;

  // Category, by name. The owner's unknown name becomes a new category.
  const categories = await listCategories(db, false);
  let categoryId = p?.category_id ?? null;
  if (patch.category !== undefined) {
    const name = patch.category.trim().slice(0, 80);
    if (!name) categoryId = null;
    else {
      const hit = categories.find((c) => c.name.toLowerCase() === name.toLowerCase() || c.slug === name.toLowerCase());
      if (hit) categoryId = hit.id;
      else if (member) return { error: `There is no category "${name}", and only the owner can add one. Categories:`, list: categories.map((c) => c.name) };
      else categoryId = await ensureCategory(db, name, new Map());
    }
  }
  if (patch.type !== undefined && patch.type !== '' && !isKind(patch.type)) return { error: 'type must be one of:', list: KIND_IDS };
  const kindChoice = patch.type !== undefined ? patch.type : p?.kind ?? '';
  const catKind = categories.find((c) => c.id === categoryId)?.kind ?? (categoryId ? (await db.prepare('SELECT kind FROM categories WHERE id = ?').bind(categoryId).first<{ kind: string }>())?.kind ?? '' : '');
  const kind = kindOf({ kind: kindChoice, category_kind: catKind }, s.defaultKind);

  // Details: the type's fields by key or label; other names become specifications.
  const attrs: Record<string, string> = p ? parseAttrs(p.attrs) : {};
  let specs: [string, string][] = p ? parseSpecs(p.specs) : [];
  for (const [k, raw] of Object.entries(patch.details ?? {})) {
    const v = String(raw ?? '').trim().slice(0, 300);
    const f = kind.fields.find((f) => f.key.toLowerCase() === k.toLowerCase() || f.label.en.toLowerCase() === k.toLowerCase() || f.label.ms.toLowerCase() === k.toLowerCase());
    if (f) { if (v) attrs[f.key] = v; else delete attrs[f.key]; continue; }
    specs = specs.filter(([label]) => label.toLowerCase() !== k.toLowerCase());
    if (v) specs.push([k.slice(0, 60), v]);
  }

  // Where it is. A town without a state is in the store's state, as on the form.
  let location: ProductInput['location'];
  if (patch.location) {
    const l = patch.location;
    const mapRaw = (l.mapUrl ?? (p?.map_url || '')).trim();
    const map_url = cleanMapUrl(mapRaw);
    if (mapRaw && !map_url) return { error: 'mapUrl must be a link that starts with https://' };
    const town = (l.town ?? p?.town ?? '').trim().slice(0, 60);
    let state = l.state !== undefined ? stateCode(l.state) || (/^[a-z]{3}$/i.test(l.state.trim()) ? l.state.trim().toLowerCase() : '') : p?.state ?? '';
    if (l.state && !state) return { error: `"${l.state}" is not a Malaysian state.` };
    if (!state && town && s.seo.country === 'MY') state = stateCode(s.seo.region);
    location = { state, town, address: (l.address ?? p?.address ?? '').trim().slice(0, 200), map_url };
  }

  // Options keep their ids; a new listing price or availability applies to all of them.
  const current = p ? await productVariants(db, p.id) : [];
  const variants: VariantInput[] = current.map((v) => ({ id: v.id, option1: v.option1, option2: v.option2, price_cents: v.price_cents, compare_cents: v.compare_cents, sku: v.sku, availability: v.availability, image_id: v.image_id }));
  // A new listing price applies to every option (null: the listing's price). Their own prices are gone: say so.
  const replaced = (patch.price !== undefined ? variants.filter((v) => v.price_cents != null && !(patch.options ?? []).some((o) => o.id === v.id && o.price !== undefined)) : [])
    .map((v) => `${[v.option1, v.option2].filter(Boolean).join(' / ')} ${(v.price_cents! / 100).toLocaleString('en-MY')}`);
  if (patch.price !== undefined) for (const v of variants) if (!(patch.options ?? []).some((o) => o.id === v.id && o.price !== undefined)) v.price_cents = null;
  if (patch.availability !== undefined) for (const v of variants) v.availability = patch.availability;
  for (const o of patch.options ?? []) {
    const v = variants.find((v) => v.id === o.id);
    if (!v) return { error: `This listing has no option with id ${o.id}.` };
    if (o.price !== undefined) { const c = cents(o.price, 'option price'); if (bad(c)) return c; v.price_cents = c; }
    if (o.availability !== undefined) {
      if (!(AVAILABILITY_KEYS as string[]).includes(o.availability)) return { error: 'Availability must be one of:', list: AVAILABILITY_KEYS };
      v.availability = o.availability;
    }
  }

  const input: ProductInput = {
    title,
    slug: p?.slug,
    summary: patch.summary !== undefined ? patch.summary.trim().slice(0, 240) : p?.summary ?? '',
    description: patch.description !== undefined ? patch.description.trim().slice(0, 20_000) : p?.description ?? '',
    price_cents: price,
    compare_cents: was,
    category_id: categoryId,
    sku: patch.sku !== undefined ? patch.sku.trim().slice(0, 60) : p?.sku ?? '',
    availability: patch.availability ?? p?.availability ?? 'in_stock',
    featured: patch.featured ?? !!p?.featured,
    published: patch.show ?? !!p?.published,
    specs,
    kind: kindChoice,
    attrs,
    faqs: p ? parseFaqs(p.faqs) : [],
    option1_name: p?.option1_name ?? '',
    option2_name: p?.option2_name ?? '',
    variants,
    location,
  };
  const savedId = await saveListingInput(env, s, member, id, input, member ? {} : { lowestCents: lowest, privateNote: patch.privateNote?.trim() }, p);

  const warnings: string[] = [];
  if (replaced.length) {
    warnings.push(`The new price now applies to every option. These options had their own price, now replaced: ${replaced.join(', ')}. To give one option its own price again, use options.`);
  }
  if (patch.photos) {
    const blocked = !!uploadsBlocked(await readUsage(db), s.usageGuard);
    const left = o.callsLeft ? o.callsLeft() : 40;
    await syncImages(env, t, blocked, origin, savedId, title, patch.photos.map((u) => String(u).trim()).filter(Boolean), { left }, warnings,
      'Some photos were not downloaded, to stay within this request\'s limits. Call update_listing with the same photos to add the rest (photos already saved are kept).');
  }
  return { id: savedId, warnings };
}

/** Deletes a listing and the photo files no other listing uses. Answers its slug (for search engines). */
export async function deleteListing(env: Env, id: number): Promise<string | null> {
  const db = env.DB;
  const row = await db.prepare('SELECT slug FROM products WHERE id = ?').bind(id).first<{ slug: string }>();
  if (!row) return null;
  const keys = (await productImages(db, id)).map((img) => img.key);
  await db.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
  await deleteUnusedImages(env, keys);
  return row.slug;
}
