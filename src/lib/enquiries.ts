import { CONTACT_METHODS, type ContactMethod } from './types';

import { logActivity } from './activity';

export const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|monitor|curl|wget|python|http-client|catalog-hub/i;
const DEDUPE_MINUTES = 30;
const MAX_PER_VISITOR_PER_DAY = 40;

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let cachedSalt = '';

/** A per-store random salt, created on first use, so visitor hashes can't be reversed to IPs. */
async function salt(db: D1Database) {
  if (cachedSalt) return cachedSalt;
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'salt'").first<{ value: string }>();
  if (row) return (cachedSalt = row.value);
  const value = crypto.randomUUID() + crypto.randomUUID();
  await db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('salt', ?)").bind(value).run();
  return (cachedSalt = (await db.prepare("SELECT value FROM settings WHERE key = 'salt'").first<{ value: string }>())!.value);
}

/** A visitor code that changes every day: a salted hash of the address and browser, never the address itself. */
export async function visitorId(db: D1Database, day: string, req: { ip: string; ua: string }) {
  return (await sha256(`${await salt(db)}|${day}|${req.ip}|${req.ua}`)).slice(0, 32);
}

/**
 * Records a tap on a contact button. Ignores bots, repeats by the same visitor within
 * 30 minutes, and anything past 40 taps per visitor per day. Never stores the IP address.
 */
export async function recordEnquiry(
  db: D1Database,
  req: { ip: string; ua: string },
  body: { product_id?: unknown; variant_id?: unknown; method?: unknown; lang?: unknown },
  rep: { id: number; name: string } | null = null,
): Promise<'recorded' | 'ignored'> {
  const method = String(body.method ?? '') as ContactMethod;
  if (!CONTACT_METHODS.includes(method) || BOT.test(req.ua)) return 'ignored';
  const productId = Number.isInteger(body.product_id) ? (body.product_id as number) : null;
  const variantId = Number.isInteger(body.variant_id) ? (body.variant_id as number) : null;
  let title = '';
  if (productId !== null) {
    const row = await db.prepare('SELECT title FROM products WHERE id = ? AND published = 1').bind(productId).first<{ title: string }>();
    if (!row) return 'ignored';
    title = row.title;
  }
  const day = new Date().toISOString().slice(0, 10);
  const visitor = await visitorId(db, day, req);
  const recent = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM enquiries WHERE visitor = ?1 AND product_id IS ?2 AND method = ?3 AND created_at >= datetime('now', '-${DEDUPE_MINUTES} minutes')) AS dup,
         (SELECT COUNT(*) FROM enquiries WHERE visitor = ?1 AND created_at >= date('now')) AS today`,
    )
    .bind(visitor, productId, method)
    .first<{ dup: number; today: number }>();
  if (recent && (recent.dup > 0 || recent.today >= MAX_PER_VISITOR_PER_DAY)) return 'ignored';
  await db.batch([
    db
      .prepare('INSERT INTO enquiries (product_id, variant_id, method, visitor, lang, team_member_id, team_member_name) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(productId, variantId, method, visitor, body.lang === 'ms' || body.lang === 'en' ? body.lang : '', rep?.id ?? null, rep?.name ?? ''),
    logActivity(db, 'visitor', 'enquiry', `${method}${title ? ` · ${title}` : ''}${rep ? ` · ${rep.name}` : ''}`),
  ]);
  return 'recorded';
}

export type EnquiryStats = {
  total: number;
  previous: number;
  byMethod: Record<ContactMethod, number>;
  daily: { day: string; n: number }[];
  top: { id: number; title: string; slug: string; image_key: string | null; n: number; byMethod: Record<string, number> }[];
};

export async function enquiryStats(db: D1Database, days = 30): Promise<EnquiryStats> {
  const since = `-${days} days`;
  const [totals, methods, daily, top] = await db.batch([
    db.prepare(
      `SELECT
         (SELECT COUNT(*) FROM enquiries WHERE created_at >= datetime('now', ?1)) AS total,
         (SELECT COUNT(*) FROM enquiries WHERE created_at >= datetime('now', ?2) AND created_at < datetime('now', ?1)) AS previous`,
    ).bind(since, `-${days * 2} days`),
    db.prepare(`SELECT method, COUNT(*) AS n FROM enquiries WHERE created_at >= datetime('now', ?) GROUP BY method`).bind(since),
    db.prepare(`SELECT date(created_at) AS day, COUNT(*) AS n FROM enquiries WHERE created_at >= date('now', ?) GROUP BY day ORDER BY day`).bind(`-${days - 1} days`),
    db.prepare(
      `SELECT p.id, p.title, p.slug, COUNT(*) AS n, group_concat(e.method) AS methods,
         (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
       FROM enquiries e JOIN products p ON p.id = e.product_id
       WHERE e.created_at >= datetime('now', ?) GROUP BY p.id ORDER BY n DESC, p.title LIMIT 8`,
    ).bind(since),
  ]);
  const t = totals.results[0] as { total: number; previous: number };
  const byMethod = { whatsapp: 0, call: 0, sms: 0, email: 0 } as Record<ContactMethod, number>;
  for (const r of methods.results as { method: ContactMethod; n: number }[]) if (r.method in byMethod) byMethod[r.method] = r.n;
  // Fill missing days with zero so the chart has one bar per day.
  const counts = new Map((daily.results as { day: string; n: number }[]).map((r) => [r.day, r.n]));
  const series: { day: string; n: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    series.push({ day: d, n: counts.get(d) ?? 0 });
  }
  return {
    total: t.total,
    previous: t.previous,
    byMethod,
    daily: series,
    top: (top.results as { id: number; title: string; slug: string; image_key: string | null; n: number; methods: string }[]).map((r) => {
      const bm: Record<string, number> = {};
      for (const m of r.methods.split(',')) bm[m] = (bm[m] ?? 0) + 1;
      return { id: r.id, title: r.title, slug: r.slug, image_key: r.image_key, n: r.n, byMethod: bm };
    }),
  };
}

export async function productEnquiryStats(db: D1Database, productId: number, days = 30) {
  const { results } = await db
    .prepare(`SELECT method, COUNT(*) AS n FROM enquiries WHERE product_id = ? AND created_at >= datetime('now', ?) GROUP BY method`)
    .bind(productId, `-${days} days`)
    .all<{ method: string; n: number }>();
  const byMethod: Record<string, number> = {};
  let total = 0;
  for (const r of results) {
    byMethod[r.method] = r.n;
    total += r.n;
  }
  return { total, byMethod };
}

/* ------------------------------------------------------------------ */
/* Inbox                                                               */
/* ------------------------------------------------------------------ */

/** rep (template 1.8): 0 = everyone's, a team member id = theirs, -1 = buyers who came without a salesperson. */
export type InboxFilters = { status: '' | 'new' | 'done'; method: string; productId: number | null; days: number; rep: number };

export type InboxRow = {
  id: number;
  created_at: string;
  method: string;
  visitor: string;
  status: 'new' | 'done';
  note: string;
  lang: string;
  product_id: number | null;
  title: string | null;
  slug: string | null;
  image_key: string | null;
  option1: string | null;
  option2: string | null;
  team_member_id: number | null;
  team_member_name: string;
};

function inboxWhere(f: InboxFilters): [string, unknown[]] {
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.status) { where.push('e.status = ?'); args.push(f.status); }
  if (f.method) { where.push('e.method = ?'); args.push(f.method); }
  if (f.productId) { where.push('e.product_id = ?'); args.push(f.productId); }
  if (f.days > 0) { where.push("e.created_at >= datetime('now', ?)"); args.push(`-${f.days} days`); }
  if (f.rep > 0) { where.push('e.team_member_id = ?'); args.push(f.rep); }
  if (f.rep === -1) where.push('e.team_member_id IS NULL');
  return [where.length ? `WHERE ${where.join(' AND ')}` : '', args];
}

const INBOX_SELECT = `SELECT e.id, e.created_at, e.method, e.visitor, e.status, e.note, e.lang, e.product_id, e.team_member_id, e.team_member_name,
  p.title, p.slug, v.option1, v.option2,
  (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key
  FROM enquiries e LEFT JOIN products p ON p.id = e.product_id LEFT JOIN product_variants v ON v.id = e.variant_id`;

export async function listInbox(db: D1Database, f: InboxFilters, page: number, pageSize = 50) {
  const [where, args] = inboxWhere(f);
  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n FROM enquiries e ${where}`).bind(...args),
    db.prepare(`${INBOX_SELECT} ${where} ORDER BY e.created_at DESC, e.id DESC LIMIT ? OFFSET ?`).bind(...args, pageSize, (page - 1) * pageSize),
  ]);
  const total = (count.results[0] as { n: number }).n;
  return { items: rows.results as InboxRow[], total, page, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

/** Every row matching the filters, newest first, for the CSV export (capped at 20,000). */
export async function exportInbox(db: D1Database, f: InboxFilters) {
  const [where, args] = inboxWhere(f);
  const { results } = await db.prepare(`${INBOX_SELECT} ${where} ORDER BY e.created_at DESC, e.id DESC LIMIT 20000`).bind(...args).all<InboxRow>();
  return results;
}

export async function unreadCount(db: D1Database) {
  const r = await db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'").first<{ n: number }>();
  return r?.n ?? 0;
}

export async function updateEnquiry(db: D1Database, id: number, patch: { status?: 'new' | 'done'; note?: string }) {
  if (patch.status) await db.prepare('UPDATE enquiries SET status = ? WHERE id = ?').bind(patch.status, id).run();
  if (patch.note !== undefined) await db.prepare('UPDATE enquiries SET note = ? WHERE id = ?').bind(patch.note.slice(0, 500), id).run();
}

/** Marks every enquiry matching the filters as handled. */
export async function markAllDone(db: D1Database, f: InboxFilters) {
  const [where, args] = inboxWhere({ ...f, status: 'new' });
  const res = await db.prepare(`UPDATE enquiries SET status = 'done' WHERE id IN (SELECT e.id FROM enquiries e ${where})`).bind(...args).run();
  return res.meta.changes ?? 0;
}
