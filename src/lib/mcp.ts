import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { z } from 'zod';
import { bump, day, minute } from './assistant';
import { logActivity } from './activity';
import { announceSlugs, deleteListing, saveListing, type ListingPatch } from './listing-save';
import { placeOf, placeText, stateCode, stateName } from './location';
import { getProductById, getProductBySlug, listCategories, listProducts, productImages, productVariants, type ListOptions } from './products';
import { getSettings } from './settings';
import { memberByUser, teamOn, type Member } from './team';
import type { Category, Env, ProductRow, Settings } from './types';
import { parseMoney } from './util';
import { AVAILABILITY_KEYS } from './wording';
import { TEMPLATE_VERSION } from '../version';

/**
 * The MCP server at /mcp (template 1.12). The OAuth library (src/index.tsx) calls this only with a
 * valid access token, and puts what /authorize stored with the connection in ctx.props. Every
 * request then checks again that the connection may still be used (see person()).
 * Stateless: a fresh server for every request, answering in plain JSON.
 */

/** What /authorize stores with a connection (src/routes/authorize.tsx). */
export type GrantProps = { gid: string; userId: number; role: 'owner' | 'sales' };

/** Who is calling, through which connection. member is set for salespeople. */
export type Person = { userId: number; role: 'owner' | 'sales'; member: Member | null; grantId: string; client: string };

export const CALLS_PER_MINUTE = 60;
export const CHANGES_PER_DAY = 500;

/**
 * The person behind a connection, if the connection may still be used: listed and not ended in the
 * store, the account still there, and for a salesperson: the Sales team on, their account active,
 * and the owner's permission to connect an AI app.
 */
export async function person(env: Env, s: Settings, props: Partial<GrantProps> | undefined): Promise<Person | null> {
  if (!props?.gid || !props.userId) return null;
  const db = env.DB;
  const [grant, user] = await Promise.all([
    db.prepare('SELECT id, user_id, client_name, last_used_at, revoked_at FROM assistant_grants WHERE id = ?').bind(props.gid)
      .first<{ id: string; user_id: number; client_name: string; last_used_at: string | null; revoked_at: string | null }>(),
    db.prepare('SELECT id, role FROM admin_users WHERE id = ?').bind(props.userId).first<{ id: number; role: string }>(),
  ]);
  if (!grant || grant.revoked_at || grant.user_id !== props.userId || !user) return null;
  let member: Member | null = null;
  if (user.role === 'sales') {
    member = await memberByUser(db, user.id);
    if (!teamOn(env, s) || !member || !member.active || !member.perms.assistant) return null;
  }
  return { userId: user.id, role: user.role === 'sales' ? 'sales' : 'owner', member, grantId: grant.id, client: grant.client_name };
}

/** "Last used", written at most once an hour per connection. */
async function touch(db: D1Database, grantId: string) {
  await db.prepare("UPDATE assistant_grants SET last_used_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND (last_used_at IS NULL OR last_used_at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour'))").bind(grantId).run();
}

/* ---------------- Shapes the tools answer with ---------------- */

type Ctx = { env: Env; s: Settings; who: Person; origin: string; later: (p: Promise<unknown>) => void };

const money = (cents: number | null | undefined) => (cents == null ? null : cents / 100);
const isOwner = (x: Ctx) => x.who.role === 'owner';
const perms = (x: Ctx) => x.who.member?.perms;
/** May this person see this listing? Salespeople without "hidden": only shown ones and their own. */
const canSee = (x: Ctx, p: Pick<ProductRow, 'published' | 'added_by'>) => isOwner(x) || !!p.published || !!perms(x)?.hidden || (p.added_by != null && p.added_by === x.who.member?.id);
const adminUrl = (x: Ctx, id: number) => `${x.origin}${isOwner(x) || perms(x)?.edit ? `/admin/products/${id}` : `/admin/stock/${id}`}`;
const siteUrl = (x: Ctx, slug: string) => `${x.origin}/p/${slug}`;

function placeOut(x: Ctx, p: Pick<ProductRow, 'state' | 'town' | 'address' | 'map_url'>) {
  const pl = placeOf(p, x.s);
  if (!pl) return null;
  return { state: pl.state ? stateName(pl.state, 'en') : '', town: pl.town, address: pl.address, mapUrl: pl.mapUrl, fromStore: pl.fromStore };
}

function summaryOf(x: Ctx, p: ProductRow) {
  return {
    id: p.id,
    title: p.title,
    price: money(p.price_min_cents ?? p.price_cents),
    priceTo: p.price_max_cents != null && p.price_max_cents !== p.price_min_cents ? money(p.price_max_cents) : undefined,
    availability: p.availability,
    shown: !!p.published,
    featured: !!p.featured,
    category: p.category_name ?? '',
    place: placeText(placeOf(p, x.s) ?? { state: '', town: '' }),
    url: siteUrl(x, p.slug),
    adminUrl: adminUrl(x, p.id),
  };
}

/** A tool's answer: JSON text, or an error the AI app reads (and can tell the person). */
export const result = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] });
export const failure = (text: string, extra?: unknown) => ({ content: [{ type: 'text' as const, text: extra === undefined ? text : `${text}\n${JSON.stringify(extra)}` }], isError: true });

/** A category by name or slug, any case. */
export function findCategory(cats: Category[], name: string): Category | null {
  const n = name.trim().toLowerCase();
  return cats.find((c) => c.name.toLowerCase() === n || c.slug === n) ?? null;
}

const Money = z.union([z.number(), z.string()]).describe('An amount in the store currency, e.g. 45000 or "RM 45,000".');
const Availability = z.enum(AVAILABILITY_KEYS as [string, ...string[]]);

/* ---------------- The server ---------------- */

export function buildServer(env: Env, s: Settings, who: Person, origin: string, later: (p: Promise<unknown>) => void = () => {}): McpServer {
  const server = new McpServer(
    { name: `Catalogger: ${s.storeName}`, version: TEMPLATE_VERSION },
    {
      capabilities: { tools: {} },
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      instructions: `Tools for the store "${s.storeName}" (${origin}). Prices are in ${s.currency}. Listings can be hidden from the site (shown: false). Ask before deleting anything.`,
    },
  );
  const x: Ctx = { env, s, who, origin, later };
  const db = env.DB;

  server.registerTool('store_summary', {
    title: 'Store summary',
    description: 'The store name, address, currency, number of listings (shown, hidden, sold), categories and where the store is.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    const vis = isOwner(x) || perms(x)?.hidden ? '' : ` AND (published = 1 OR added_by = ${Number(who.member?.id ?? 0)})`;
    const counts = await db.prepare(`SELECT COUNT(*) AS total, SUM(published = 1) AS shown, SUM(published = 0) AS hidden, SUM(availability = 'out_of_stock') AS sold FROM products WHERE 1 = 1${vis}`)
      .first<{ total: number; shown: number | null; hidden: number | null; sold: number | null }>();
    const cats = await listCategories(db, false);
    const home = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
    return result({
      name: s.storeName,
      url: origin,
      currency: s.currency,
      listings: { total: counts?.total ?? 0, shown: counts?.shown ?? 0, hidden: counts?.hidden ?? 0, sold: counts?.sold ?? 0 },
      categories: cats.map((c) => ({ name: c.name, count: c.count ?? 0 })),
      place: home ? { state: home.state ? stateName(home.state, 'en') : '', town: home.town, address: home.address } : null,
      you: who.role === 'owner' ? 'owner' : `salesperson ${who.member?.name ?? ''}`.trim(),
    });
  });

  server.registerTool('find_listings', {
    title: 'Find listings',
    description: 'Search the store\'s listings by words, category, availability, shown or hidden, price range and place. Newest first, 20 a page.',
    inputSchema: {
      q: z.string().max(100).optional().describe('Words to search for, e.g. "honda civic" or "blue vase".'),
      category: z.string().max(80).optional().describe('A category name, as in store_summary.'),
      availability: Availability.optional(),
      shown: z.boolean().optional().describe('true: only listings shown on the site; false: only hidden ones.'),
      minPrice: Money.optional(),
      maxPrice: Money.optional(),
      state: z.string().max(40).optional().describe('A Malaysian state, e.g. "Selangor".'),
      town: z.string().max(60).optional(),
      page: z.number().int().min(1).max(500).optional(),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const cats = await listCategories(db, false);
    let categoryId: number | null = null;
    if (a.category) {
      const c = findCategory(cats, a.category);
      if (!c) return failure(`There is no category "${a.category}". Categories:`, cats.map((c) => c.name));
      categoryId = c.id;
    }
    const home = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
    const state = a.state ? stateCode(a.state) || a.state.trim().toLowerCase() : '';
    const o: ListOptions = {
      q: a.q?.trim() || undefined,
      categoryId,
      page: a.page ?? 1,
      pageSize: 20,
      sort: a.q ? 'relevance' : 'newest',
      includeUnpublished: true,
      status: a.shown === true ? 'published' : a.shown === false ? 'draft' : undefined,
      availability: a.availability,
      minCents: a.minPrice != null ? parseMoney(a.minPrice) : null,
      maxCents: a.maxPrice != null ? parseMoney(a.maxPrice) : null,
      place: state || a.town ? { state, town: a.town?.trim(), store: { state: home?.state ?? '', town: home?.town ?? '' } } : undefined,
      visibleTo: who.member ? { memberId: who.member.id, hidden: who.member.perms.hidden } : undefined,
    };
    const r = await listProducts(db, o);
    return result({ total: r.total, page: r.page, pages: r.pages, items: r.items.map((p) => summaryOf(x, p)) });
  });

  server.registerTool('get_listing', {
    title: 'Get a listing',
    description: 'Everything about one listing (by id or by the slug in its address): price, availability, details, options with their prices, location, photos, and views and enquiries in the last 30 days.',
    inputSchema: {
      id: z.number().int().positive().optional(),
      slug: z.string().max(200).optional(),
    },
    annotations: { readOnlyHint: true },
  }, async (a) => {
    const p = a.id ? await getProductById(db, a.id) : a.slug ? await getProductBySlug(db, a.slug, true) : null;
    if (!p || !canSee(x, p)) return failure('No listing found with that id or slug.');
    return result(await listingOut(x, p));
  });

  server.registerTool('recent_activity', {
    title: 'Recent views and enquiries',
    description: 'What buyers looked at and asked about over the last N days (1 to 90, default 7): totals, most viewed, most asked about, listings viewed but never asked about, and the latest enquiries.',
    inputSchema: { days: z.number().int().optional().describe('How many days back, 1 to 90. Default 7.') },
    annotations: { readOnlyHint: true },
  }, async (a) => result(await recentActivity(x, a.days)));

  registerChangeTools(server, x);
  return server;
}

/** Views and enquiries for recent_activity. Salespeople: listings they can see, and leads per their permission. */
export async function recentActivity(x: Ctx, asked: number | undefined) {
  const db = x.env.DB;
  const days = Math.min(90, Math.max(1, Math.floor(Number(asked) || 7)));
  const m = x.who.member;
  const leads = m ? m.perms.leads : 'all';
  const since = `-${days - 1} days`;
  const vis = !m || m.perms.hidden ? '' : ` AND (p.published = 1 OR p.added_by = ${Number(m.id)})`;
  const mine = leads === 'own' ? ` AND e.team_member_id = ${Number(m?.id ?? 0)}` : '';
  const enq = `e.created_at >= datetime('now', '-${days} days')`;
  const [views, viewed, never] = await db.batch([
    db.prepare(`SELECT COALESCE(SUM(v.views), 0) AS n FROM product_views v JOIN products p ON p.id = v.product_id WHERE v.day >= date('now', ?)${vis}`).bind(since),
    db.prepare(`SELECT p.id, p.title, p.slug, SUM(v.views) AS views FROM product_views v JOIN products p ON p.id = v.product_id WHERE v.day >= date('now', ?)${vis} GROUP BY p.id ORDER BY views DESC, p.id LIMIT 10`).bind(since),
    db.prepare(`SELECT p.id, p.title, p.slug, SUM(v.views) AS views FROM product_views v JOIN products p ON p.id = v.product_id WHERE v.day >= date('now', ?)${vis}
      AND NOT EXISTS (SELECT 1 FROM enquiries e WHERE e.product_id = p.id AND ${enq}) GROUP BY p.id ORDER BY views DESC, p.id LIMIT 10`).bind(since),
  ]);
  const item = (r: { id: number; title: string; slug: string }) => ({ id: r.id, title: r.title, url: siteUrl(x, r.slug), adminUrl: adminUrl(x, r.id) });
  const out: Record<string, unknown> = {
    days,
    totals: { views: (views.results[0] as { n: number }).n } as Record<string, number>,
    mostViewed: (viewed.results as { id: number; title: string; slug: string; views: number }[]).map((r) => ({ ...item(r), views: r.views })),
    viewedNeverAsked: (never.results as { id: number; title: string; slug: string; views: number }[]).map((r) => ({ ...item(r), views: r.views })),
  };
  if (leads !== 'none') {
    const [count, asked, latest] = await db.batch([
      db.prepare(`SELECT COUNT(*) AS n FROM enquiries e WHERE ${enq}${mine}`),
      db.prepare(`SELECT p.id, p.title, p.slug, COUNT(*) AS enquiries FROM enquiries e JOIN products p ON p.id = e.product_id WHERE ${enq}${mine}${vis} GROUP BY p.id ORDER BY enquiries DESC, MAX(e.created_at) DESC LIMIT 10`),
      db.prepare(`SELECT e.created_at AS at, e.method, e.team_member_name AS salesperson, p.id, p.title, p.slug FROM enquiries e LEFT JOIN products p ON p.id = e.product_id WHERE ${enq}${mine} ORDER BY e.created_at DESC, e.id DESC LIMIT 10`),
    ]);
    (out.totals as Record<string, number>).enquiries = (count.results[0] as { n: number }).n;
    out.mostAsked = (asked.results as { id: number; title: string; slug: string; enquiries: number }[]).map((r) => ({ ...item(r), enquiries: r.enquiries }));
    out.latestEnquiries = (latest.results as { at: string; method: string; salesperson: string; id: number | null; title: string | null; slug: string | null }[]).map((r) => ({
      at: r.at.includes('T') ? r.at : `${r.at.replace(' ', 'T')}Z`,
      method: r.method,
      listing: r.id ? item({ id: r.id, title: r.title ?? '', slug: r.slug ?? '' }) : null,
      salesperson: r.salesperson || undefined,
    }));
  }
  return out;
}

/* ---------------- Change tools ---------------- */

const Price = z.union([z.number(), z.string(), z.null()]).describe('An amount in the store currency, e.g. 45000 or "RM 45,000"; null for "price on request".');
const patchShape = {
  title: z.string().min(1).max(160).optional(),
  summary: z.string().max(240).optional().describe('One line shown under the title.'),
  description: z.string().max(20000).optional(),
  price: Price.optional(),
  wasPrice: Price.optional().describe('An earlier, higher price shown crossed out.'),
  category: z.string().max(80).optional().describe('A category name, as in store_summary.'),
  type: z.string().max(20).optional().describe('Listing type: general, vehicle, electronics, fashion, food, property, service or rental ("" = the category\'s).'),
  details: z.record(z.string(), z.string().max(300)).optional().describe('Detail fields by name, e.g. { "Mileage": "45,000 km", "Year": "2019" }. Empty text removes one.'),
  sku: z.string().max(60).optional(),
  availability: Availability.optional(),
  location: z.object({
    state: z.string().max(40).optional().describe('A Malaysian state, e.g. "Selangor".'),
    town: z.string().max(60).optional(),
    address: z.string().max(200).optional(),
    mapUrl: z.string().max(500).optional(),
  }).optional().describe('Where it is, when not at the store.'),
  photos: z.array(z.string().max(1000)).max(12).optional().describe('Photo web addresses, in order. Replaces the photos; keep existing ones by giving their addresses from get_listing.'),
};
const ownerShape = {
  featured: z.boolean().optional().describe('Owner only.'),
  lowestPrice: Price.optional().describe('Owner only: the lowest price you would accept (never shown to buyers).'),
  privateNote: z.string().max(2000).optional().describe('Owner only: a note only you see.'),
};

function registerChangeTools(server: McpServer, x: Ctx) {
  const db = x.env.DB;
  const canEdit = isOwner(x) || !!perms(x)?.edit;
  const notAllowed = failure('Your account cannot change listings. Ask the owner of the store.');
  const ownerOnly = failure('Only the owner of the store can do this.');
  const who = x.who.member ? x.who.member.name : 'Owner';
  const log = (tool: string, title: string) => logActivity(db, x.who.member ? 'sales' : 'owner', `assistant_${tool}`, `${title} · ${who} · ${x.who.client}`).run();
  const announce = (slugs: string[]) => x.later(announceSlugs(x.env, x.s, x.origin, slugs));
  /** Counts n changes against the day's limit; answers an error result when over it. */
  const budget = async (n: number) =>
    (await bump(db, `changes:${x.who.grantId}`, day(), CHANGES_PER_DAY, n)) ? null : failure(`This connection reached its limit of ${CHANGES_PER_DAY} changes today. Try again tomorrow, or use the admin.`);
  const saveError = (r: { error: string; list?: string[] }) => failure(r.error, r.list);
  /** A listing this person may change, or why not. */
  const editable = async (id: number) => {
    const p = await getProductById(db, id);
    return p && canSee(x, p) ? p : null;
  };

  server.registerTool('add_listing', {
    title: 'Add a listing',
    description: 'Add a new listing. It starts hidden from the site unless show is true (owner only). Photos come from web addresses.',
    inputSchema: { ...patchShape, title: z.string().min(1).max(160), show: z.boolean().optional().describe('Owner only: show it on the site at once.'), ...ownerShape },
  }, async (a) => {
    if (!canEdit) return notAllowed;
    const over = await budget(1);
    if (over) return over;
    const r = await saveListing(x.env, x.s, x.who.member, null, { ...a, show: a.show ?? (x.who.member ? undefined : false) } as ListingPatch, x.origin);
    if ('error' in r) return saveError(r);
    const p = (await getProductById(db, r.id))!;
    await log('add_listing', p.title);
    if (p.published) announce([p.slug]);
    return result({ ...(await listingOut(x, p)), warnings: r.warnings.length ? r.warnings : undefined });
  });

  server.registerTool('update_listing', {
    title: 'Change a listing',
    description: 'Change one listing. Only the fields given change. A new price or availability applies to all its options; use options to change one option.',
    inputSchema: {
      id: z.number().int().positive(),
      ...patchShape,
      show: z.boolean().optional().describe('Owner only: show (true) or hide (false) it on the site.'),
      ...ownerShape,
      options: z.array(z.object({ id: z.number().int(), price: Price.optional(), availability: Availability.optional() })).max(100).optional().describe('Change single options by id (from get_listing).'),
    },
  }, async ({ id, ...patch }) => {
    if (!canEdit) return notAllowed;
    if (!Object.values(patch).some((v) => v !== undefined)) return failure('Nothing to change: give at least one field.');
    const p = await editable(id);
    if (!p) return failure('No listing found with that id.');
    const over = await budget(1);
    if (over) return over;
    const r = await saveListing(x.env, x.s, x.who.member, id, patch as ListingPatch, x.origin);
    if ('error' in r) return saveError(r);
    const after = (await getProductById(db, id))!;
    await log('update_listing', after.title);
    if (after.published || p.published) announce([after.slug]);
    return result({ ...(await listingOut(x, after)), warnings: r.warnings.length ? r.warnings : undefined });
  });

  server.registerTool('set_availability', {
    title: 'Set availability',
    description: 'Mark one or more listings (and all their options) in stock, low stock, sold out (out_of_stock) or available to order (preorder).',
    inputSchema: { ids: z.array(z.number().int().positive()).min(1).max(50), availability: Availability },
  }, async ({ ids, availability }) => {
    if (!canEdit) return notAllowed;
    const over = await budget(ids.length);
    if (over) return over;
    const changed: { id: number; title: string }[] = [];
    const notFound: number[] = [];
    for (const id of ids) {
      const p = await editable(id);
      if (!p) { notFound.push(id); continue; }
      const r = await saveListing(x.env, x.s, x.who.member, id, { availability }, x.origin);
      if ('error' in r) return saveError(r);
      changed.push({ id, title: p.title });
      await log('set_availability', `${p.title} → ${availability}`);
    }
    announce(changed.map((c) => c.id).length ? (await Promise.all(changed.map((c) => getProductById(db, c.id)))).filter((p) => p?.published).map((p) => p!.slug) : []);
    return result({ availability, changed, notFound: notFound.length ? notFound : undefined });
  });

  server.registerTool('show_or_hide', {
    title: 'Show or hide listings',
    description: 'Show listings on the site (show: true) or hide them (show: false). Owner only.',
    inputSchema: { ids: z.array(z.number().int().positive()).min(1).max(50), show: z.boolean() },
  }, async ({ ids, show }) => {
    if (!isOwner(x)) return ownerOnly;
    const over = await budget(ids.length);
    if (over) return over;
    const changed: { id: number; title: string }[] = [];
    const notFound: number[] = [];
    const slugs: string[] = [];
    for (const id of ids) {
      const p = await getProductById(db, id);
      if (!p) { notFound.push(id); continue; }
      const r = await saveListing(x.env, x.s, null, id, { show }, x.origin);
      if ('error' in r) return saveError(r);
      changed.push({ id, title: p.title });
      slugs.push(p.slug);
      await log('show_or_hide', `${p.title} → ${show ? 'shown' : 'hidden'}`);
    }
    announce(slugs);
    return result({ shown: show, changed, notFound: notFound.length ? notFound : undefined });
  });

  server.registerTool('delete_listing', {
    title: 'Delete a listing',
    description: 'Delete a listing and its photos for good. This cannot be undone: confirm with the person first. Owner only.',
    inputSchema: { id: z.number().int().positive() },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, async ({ id }) => {
    if (!isOwner(x)) return ownerOnly;
    const p = await getProductById(db, id);
    if (!p) return failure('No listing found with that id.');
    const over = await budget(1);
    if (over) return over;
    const slug = await deleteListing(x.env, id);
    await log('delete_listing', p.title);
    if (slug && p.published) announce([slug]);
    return result({ deleted: { id, title: p.title } });
  });
}

/** The full listing as get_listing (and the change tools) answer it. */
export async function listingOut(x: Ctx, p: ProductRow) {
  const db = x.env.DB;
  const [images, variants, stats] = await Promise.all([
    productImages(db, p.id),
    productVariants(db, p.id),
    db.batch([
      db.prepare("SELECT COALESCE(SUM(views), 0) AS n FROM product_views WHERE product_id = ? AND day >= date('now', '-29 days')").bind(p.id),
      db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE product_id = ? AND created_at >= datetime('now', '-30 days')").bind(p.id),
    ]),
  ]);
  const json = (v: string, fallback: unknown) => { try { return JSON.parse(v || ''); } catch { return fallback; } };
  const out: Record<string, unknown> = {
    ...summaryOf(x, p),
    slug: p.slug,
    summary: p.summary,
    description: p.description,
    wasPrice: money(p.compare_cents),
    type: p.kind || p.category_kind || '',
    details: json(p.attrs, {}),
    specs: p.specs,
    sku: p.sku,
    options: variants.map((v) => ({ id: v.id, option1: v.option1, option2: v.option2, price: money(v.price_cents), availability: v.availability, sku: v.sku })),
    optionNames: [p.option1_name, p.option2_name].filter(Boolean),
    location: placeOut(x, p),
    photos: images.map((i) => `${x.origin}/media/${i.key}`),
    views30: (stats[0].results[0] as { n: number }).n,
    enquiries30: (stats[1].results[0] as { n: number }).n,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
  if (isOwner(x) || perms(x)?.lowest) out.lowestPrice = money(p.lowest_cents);
  if (isOwner(x) || perms(x)?.notes) out.privateNote = p.private_note ?? '';
  return out;
}

const refuse = (status: number, error: string, description: string) =>
  new Response(JSON.stringify({ error, error_description: description }), {
    status,
    headers: { 'content-type': 'application/json', ...(status === 401 ? { 'www-authenticate': `Bearer error="${error}", error_description="${description}"` } : {}) },
  });

export const mcpHandler = {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const s = await getSettings(env.DB);
    const who = await person(env, s, (ctx as unknown as { props?: Partial<GrantProps> }).props);
    if (!who) return refuse(401, 'invalid_token', 'This connection has ended or is no longer allowed. Connect the store again.');
    if (!(await bump(env.DB, `calls:${who.grantId}`, minute(), CALLS_PER_MINUTE))) return refuse(429, 'too_many_requests', 'Too many requests this minute. Wait a moment.');
    ctx.waitUntil(bump(env.DB, 'calls-day', day(), Number.MAX_SAFE_INTEGER).catch(() => {})); // the hub's "calls this week"
    ctx.waitUntil(touch(env.DB, who.grantId).catch((e) => console.error('assistant last used', e)));
    const origin = env.PUBLIC_HOST ? `https://${env.PUBLIC_HOST}` : new URL(req.url).origin;
    const server = buildServer(env, s, who, origin, (p) => ctx.waitUntil(p.catch((e) => console.error('assistant background', e))));
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
};
