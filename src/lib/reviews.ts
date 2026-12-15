import type { Env, Settings } from './types';
import { newToken, sha256 } from './auth';

/**
 * Reviews (template 1.9). Buyers review the store through one-time links the owner or a salesperson
 * sends, or through an open form when the owner allows it. Every review reaches the owner first.
 * The hub switches the feature on per store; the owner decides how it behaves (ReviewSettings).
 */

export type ReviewSettings = {
  /** Shown reviews appear on the site. */
  show: boolean;
  /** Reviews from links are shown straight away (open-form reviews never are). */
  auto: boolean;
  /** Show the star average and count. */
  average: boolean;
  /** A "Write a review" form on /reviews, marked unverified. Needs `show`. */
  open: boolean;
};
export const DEFAULT_REVIEW_SETTINGS: ReviewSettings = { show: true, auto: false, average: true, open: false };

export function normalizeReviewSettings(v: unknown): ReviewSettings {
  const x = (v ?? {}) as Partial<Record<keyof ReviewSettings, unknown>>;
  const b = (k: keyof ReviewSettings) => (typeof x[k] === 'boolean' ? (x[k] as boolean) : DEFAULT_REVIEW_SETTINGS[k]);
  return { show: b('show'), auto: b('auto'), average: b('average'), open: b('open') };
}

/** Works only while the hub switched it on and the store is still connected to the hub. */
export const reviewsOn = (env: Pick<Env, 'HUB_SECRET'>, s: Pick<Settings, 'features'>) => !!env.HUB_SECRET && s.features.reviews.on;

/** Reviews are on and the owner shows them on the site. */
export const reviewsPublic = (env: Pick<Env, 'HUB_SECRET'>, s: Pick<Settings, 'features' | 'reviews'>) => reviewsOn(env, s) && s.reviews.show;

/** For the hub's status: counts and the average over every review received. */
export async function reviewStats(db: D1Database) {
  const r = await db
    .prepare("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'shown'), 0) AS shown, COALESCE(SUM(status = 'waiting'), 0) AS waiting, AVG(rating) AS avg FROM reviews")
    .first<{ total: number; shown: number; waiting: number; avg: number | null }>();
  return { total: r?.total ?? 0, shown: r?.shown ?? 0, average: r?.avg == null ? null : Math.round(r.avg * 10) / 10, waiting: r?.waiting ?? 0 };
}

export const LINK_DAYS = 60;
const PURGE_DAYS = 30;

export type LinkTarget = { productId: number | null; enquiryId: number | null; memberId: number | null };

/**
 * A one-time review link. Only the SHA-256 of the token is kept, so the link is shown once.
 * Asking again for the same enquiry cancels its earlier unused link.
 */
export async function createReviewLink(db: D1Database, target: LinkTarget, userId: number): Promise<string> {
  const token = newToken();
  const id = await sha256(token);
  const stmts = [];
  if (target.enquiryId) {
    stmts.push(db.prepare("UPDATE review_links SET cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE enquiry_id = ? AND used_at IS NULL AND cancelled_at IS NULL").bind(target.enquiryId));
  }
  // Links used, cancelled or expired over 30 days ago are no longer needed (reviews keep what they came with).
  const cutoff = Date.now() - PURGE_DAYS * 86400e3;
  stmts.push(
    db.prepare('DELETE FROM review_links WHERE used_at < ?1 OR cancelled_at < ?1 OR expires_at < ?2')
      .bind(new Date(cutoff).toISOString().slice(0, 19) + 'Z', Math.floor(cutoff / 1000)),
  );
  stmts.push(
    db.prepare('INSERT INTO review_links (id, product_id, enquiry_id, team_member_id, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, target.productId, target.enquiryId, target.memberId, userId, Math.floor(Date.now() / 1000) + LINK_DAYS * 86400),
  );
  await db.batch(stmts);
  return token;
}

/** Cancels an unused link. Returns what it pointed at, so a new one can be made for the same buyer. */
export async function cancelReviewLink(db: D1Database, id: string): Promise<LinkTarget | null> {
  const row = await db
    .prepare('SELECT product_id, enquiry_id, team_member_id FROM review_links WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL')
    .bind(id)
    .first<{ product_id: number | null; enquiry_id: number | null; team_member_id: number | null }>();
  if (!row) return null;
  await db.prepare("UPDATE review_links SET cancelled_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(id).run();
  return { productId: row.product_id, enquiryId: row.enquiry_id, memberId: row.team_member_id };
}

export type ReviewInput = { rating: number; body: string; name: string; note: string };
export type ReviewProblems = Partial<Record<'rating' | 'name' | 'body' | 'note', string>>;
type T = (s: string, v?: Record<string, string | number>) => string;

/** Reads and checks a review form. Text is kept as typed (trimmed); pages escape it when they show it. */
export function readReviewForm(f: Record<string, unknown>, t: T): { input: ReviewInput; problems: ReviewProblems } {
  const str = (k: string) => (typeof f[k] === 'string' ? (f[k] as string).replace(/\r\n/g, '\n').trim() : '');
  const rating = Number(f.rating);
  const input = { rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0, body: str('body'), name: str('name').replace(/\s+/g, ' '), note: str('note') };
  const problems: ReviewProblems = {};
  if (!input.rating) problems.rating = t('Choose from 1 to 5 stars.');
  if (!input.name) problems.name = t('Enter your name.');
  else if (input.name.length > 60) problems.name = t('Keep your name to {n} characters.', { n: 60 });
  if (input.body.length > 1000) problems.body = t('Keep it to {n} characters.', { n: 1000 });
  if (input.note.length > 1000) problems.note = t('Keep it to {n} characters.', { n: 1000 });
  return { input, problems };
}

export type OpenLink = {
  id: string;
  product: { id: number; title: string; image_key: string | null } | null;
  member: { id: number; name: string; photo: string | null; active: number } | null;
};

/** A link that can still be used: not used, not cancelled, not expired. */
export async function openLink(db: D1Database, token: string): Promise<OpenLink | null> {
  const id = await sha256(token);
  const row = await db
    .prepare(
      `SELECT l.id, p.id AS pid, p.title, (SELECT key FROM product_images i WHERE i.product_id = p.id ORDER BY i.sort, i.id LIMIT 1) AS image_key,
              m.id AS mid, m.name AS mname, m.photo, m.active
         FROM review_links l LEFT JOIN products p ON p.id = l.product_id LEFT JOIN team_members m ON m.id = l.team_member_id
        WHERE l.id = ? AND l.used_at IS NULL AND l.cancelled_at IS NULL AND l.expires_at > ?`,
    )
    .bind(id, Math.floor(Date.now() / 1000))
    .first<{ id: string; pid: number | null; title: string | null; image_key: string | null; mid: number | null; mname: string | null; photo: string | null; active: number | null }>();
  if (!row) return null;
  return {
    id: row.id,
    product: row.pid ? { id: row.pid, title: row.title ?? '', image_key: row.image_key } : null,
    member: row.mid ? { id: row.mid, name: row.mname ?? '', photo: row.photo, active: row.active ?? 0 } : null,
  };
}

/**
 * Saves a review through a link and uses the link up, in one batch: the insert happens only while the
 * link is still open, so a second submit (another tab, a double tap) stores nothing. Returns the new id.
 */
export async function addLinkReview(db: D1Database, linkId: string, r: ReviewInput, status: 'waiting' | 'shown', lang: string): Promise<number | null> {
  const now = Math.floor(Date.now() / 1000);
  // 1. Claim the link. Only one request can change the row, so only one buyer gets past here.
  const claim = await db
    .prepare("UPDATE review_links SET used_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?")
    .bind(linkId, now)
    .run();
  if (claim.meta.changes !== 1) return null;
  try {
    // 2. The review, from what the link points at. 3. The link remembers its review.
    const row = await db
      .prepare(
        `INSERT INTO reviews (product_id, enquiry_id, team_member_id, team_member_name, rating, body, name, private_note, source, status, lang)
         SELECT (SELECT id FROM products WHERE id = l.product_id), l.enquiry_id, l.team_member_id, COALESCE((SELECT name FROM team_members WHERE id = l.team_member_id), ''),
                ?, ?, ?, ?, 'link', ?, ?
           FROM review_links l WHERE l.id = ? RETURNING id`,
      )
      .bind(r.rating, r.body, r.name, r.note, status, lang, linkId)
      .first<{ id: number }>();
    if (!row) throw new Error('review not saved');
    await db.prepare('UPDATE review_links SET review_id = ? WHERE id = ?').bind(row.id, linkId).run();
    return row.id;
  } catch (e) {
    // Nothing saved: give the buyer their link back.
    await db.prepare('UPDATE review_links SET used_at = NULL WHERE id = ? AND review_id IS NULL').bind(linkId).run();
    throw e;
  }
}

export type ReviewFilter = 'waiting' | 'shown' | 'hidden' | 'links';
export type ReviewRow = {
  id: number; rating: number; body: string; name: string; private_note: string; source: 'link' | 'open'; status: 'waiting' | 'shown' | 'hidden';
  seen_at: string | null; reply: string; reply_at: string | null; created_at: string; lang: string;
  product_id: number | null; title: string | null; slug: string | null; team_member_id: number | null; team_member_name: string;
};
export type LinkRow = { id: string; created_at: string; expires_at: number; title: string | null; member: string | null };

/** Counts for the owner's Reviews page and the averages: over everything received, and over what buyers see. */
export async function reviewOverview(db: D1Database) {
  const r = await db
    .prepare(
      `SELECT COALESCE(SUM(status = 'waiting'), 0) AS waiting, COALESCE(SUM(status = 'shown'), 0) AS shown, COALESCE(SUM(status = 'hidden'), 0) AS hidden,
              COUNT(*) AS total, AVG(rating) AS avg_all, AVG(CASE WHEN status = 'shown' THEN rating END) AS avg_shown,
              (SELECT COUNT(*) FROM review_links WHERE used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?) AS links
         FROM reviews`,
    )
    .bind(Math.floor(Date.now() / 1000))
    .first<{ waiting: number; shown: number; hidden: number; total: number; avg_all: number | null; avg_shown: number | null; links: number }>();
  const round = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);
  return { waiting: r?.waiting ?? 0, shown: r?.shown ?? 0, hidden: r?.hidden ?? 0, total: r?.total ?? 0, links: r?.links ?? 0, avgAll: round(r?.avg_all), avgShown: round(r?.avg_shown) };
}

export const REVIEWS_PER_PAGE = 20;

export async function listReviews(db: D1Database, status: Exclude<ReviewFilter, 'links'>, page: number) {
  const [rows, count] = await db.batch([
    db.prepare(
      `SELECT r.*, p.title, p.slug FROM reviews r LEFT JOIN products p ON p.id = r.product_id
        WHERE r.status = ? ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    ).bind(status, REVIEWS_PER_PAGE, (page - 1) * REVIEWS_PER_PAGE),
    db.prepare('SELECT COUNT(*) AS n FROM reviews WHERE status = ?').bind(status),
  ]);
  return { items: rows.results as ReviewRow[], total: (count.results[0] as { n: number }).n };
}

export async function unusedLinks(db: D1Database, page = 1): Promise<{ items: LinkRow[]; total: number }> {
  const now = Math.floor(Date.now() / 1000);
  const open = 'l.used_at IS NULL AND l.cancelled_at IS NULL AND l.expires_at > ?';
  const [list, count] = await db.batch([
    db
      .prepare(
        `SELECT l.id, l.created_at, l.expires_at, p.title, m.name AS member FROM review_links l
           LEFT JOIN products p ON p.id = l.product_id LEFT JOIN team_members m ON m.id = l.team_member_id
          WHERE ${open} ORDER BY l.created_at DESC, l.rowid DESC LIMIT ? OFFSET ?`,
      )
      .bind(now, REVIEWS_PER_PAGE, (page - 1) * REVIEWS_PER_PAGE),
    db.prepare(`SELECT COUNT(*) AS n FROM review_links l WHERE ${open}`).bind(now),
  ]);
  return { items: list.results as LinkRow[], total: (count.results[0] as { n: number }).n };
}

/** The owner has seen these: they stop counting in the menu. */
export async function markSeen(db: D1Database, ids: number[]) {
  if (!ids.length) return;
  await db.prepare(`UPDATE reviews SET seen_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE seen_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`).bind(...ids).run();
}

export type PublicReview = {
  id: number; rating: number; body: string; name: string; source: 'link' | 'open'; reply: string; created_at: string;
  title: string | null; slug: string | null; served_by: string | null;
};
export type ReviewSummary = { count: number; average: number | null };

/** What buyers see: shown reviews only, never the private note. Average and count over shown reviews. */
export async function reviewSummary(db: D1Database): Promise<ReviewSummary> {
  const r = await db.prepare("SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews WHERE status = 'shown'").first<{ n: number; avg: number | null }>();
  return { count: r?.n ?? 0, average: r?.avg == null ? null : Math.round(r.avg * 10) / 10 };
}

/**
 * Shown reviews, newest first. A salesperson is named ("Served by") only while they are active and
 * Sales team is on (`team`).
 */
export async function publicReviews(db: D1Database, opts: { team: boolean; productId?: number; memberId?: number; page?: number; perPage?: number }) {
  const per = opts.perPage ?? REVIEWS_PER_PAGE;
  const page = Math.max(1, opts.page ?? 1);
  const where = ["r.status = 'shown'", ...(opts.productId ? ['r.product_id = ?'] : []), ...(opts.memberId ? ['r.team_member_id = ?'] : [])].join(' AND ');
  const args = [...(opts.productId ? [opts.productId] : []), ...(opts.memberId ? [opts.memberId] : [])];
  const [rows, count] = await db.batch([
    db.prepare(
      `SELECT r.id, r.rating, r.body, r.name, r.source, r.reply, r.created_at, p.title, CASE WHEN p.published = 1 THEN p.slug END AS slug,
              CASE WHEN ? = 1 AND m.active = 1 AND m.user_id IS NOT NULL THEN m.name END AS served_by
         FROM reviews r LEFT JOIN products p ON p.id = r.product_id LEFT JOIN team_members m ON m.id = r.team_member_id
        WHERE ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    ).bind(opts.team ? 1 : 0, ...args, per, (page - 1) * per),
    db.prepare(`SELECT COUNT(*) AS n, AVG(rating) AS avg FROM reviews r WHERE ${where}`).bind(...args),
  ]);
  const c = count.results[0] as { n: number; avg: number | null };
  return { items: rows.results as PublicReview[], total: c.n, average: c.avg == null ? null : Math.round(c.avg * 10) / 10 };
}

export const OPEN_PER_DAY = 20;

/**
 * A review from the open form on /reviews. Always waits for the owner and is marked unverified.
 * Returns 'saved', 'again' (this visitor already wrote one today) or 'busy' (the store's daily cap).
 */
/** Stores are in Malaysia (UTC+8, no daylight saving): "today" starts at midnight there. */
const STORE_OFFSET_MS = 8 * 3600 * 1000;
/** Today's date in Malaysia, e.g. "2026-12-15" (also the day a visitor id is for). */
export const storeDay = (now = Date.now()) => new Date(now + STORE_OFFSET_MS).toISOString().slice(0, 10);
/** When today began in Malaysia, as the UTC timestamps reviews are stored with. */
export const storeDayStart = (now = Date.now()) => new Date(Date.parse(`${storeDay(now)}T00:00:00Z`) - STORE_OFFSET_MS).toISOString().slice(0, 19) + 'Z';

export async function addOpenReview(db: D1Database, r: ReviewInput, visitor: string, lang: string): Promise<'saved' | 'again' | 'busy'> {
  const since = storeDayStart();
  // One statement checks both limits and saves, so posts arriving together cannot slip past them.
  const res = await db
    .prepare(
      `INSERT INTO reviews (rating, body, name, private_note, source, status, lang, visitor)
       SELECT ?, ?, ?, ?, 'open', 'waiting', ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM reviews WHERE source = 'open' AND visitor = ? AND created_at >= ?)
          AND (SELECT COUNT(*) FROM reviews WHERE source = 'open' AND created_at >= ?) < ?`,
    )
    .bind(r.rating, r.body, r.name, r.note, lang, visitor, visitor, since, since, OPEN_PER_DAY)
    .run();
  if (res.meta.changes === 1) return 'saved';
  const mine = await db.prepare("SELECT 1 FROM reviews WHERE source = 'open' AND visitor = ? AND created_at >= ?").bind(visitor, since).first();
  return mine ? 'again' : 'busy';
}
