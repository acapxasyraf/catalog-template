import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { z } from 'zod';
import { bump, minute } from './assistant';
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

type Ctx = { env: Env; s: Settings; who: Person; origin: string };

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

export function buildServer(env: Env, s: Settings, who: Person, origin: string): McpServer {
  const server = new McpServer(
    { name: `Catalogger: ${s.storeName}`, version: TEMPLATE_VERSION },
    {
      capabilities: { tools: {} },
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      instructions: `Tools for the store "${s.storeName}" (${origin}). Prices are in ${s.currency}. Listings can be hidden from the site (shown: false). Ask before deleting anything.`,
    },
  );
  const x: Ctx = { env, s, who, origin };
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

  return server;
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
    ctx.waitUntil(touch(env.DB, who.grantId).catch((e) => console.error('assistant last used', e)));
    const origin = env.PUBLIC_HOST ? `https://${env.PUBLIC_HOST}` : new URL(req.url).origin;
    const server = buildServer(env, s, who, origin);
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  },
};
