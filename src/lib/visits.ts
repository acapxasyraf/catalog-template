import { BOT, visitorId } from './enquiries';

/**
 * Visit counting without cookies or stored IP addresses: each page view adds one to the day's
 * total, and a daily-changing visitor code (see visitorId) counts unique visitors. Bots, the
 * admin's own browsing, link prefetches and the Appearance preview are not counted.
 * Costs two or three database writes per page view.
 */
export function shouldCount(req: Request, res: Response): boolean {
  if (req.method !== 'GET' || res.status !== 200) return false;
  if (!(res.headers.get('content-type') ?? '').includes('text/html')) return false;
  const h = req.headers;
  if (BOT.test(h.get('user-agent') ?? '')) return false;
  // Only page loads (also when the service worker passes them on): not its background fetches,
  // prefetches, or the Appearance preview frame (which the admin page loads).
  const mode = h.get('sec-fetch-mode');
  if ((mode && mode !== 'navigate') || h.get('sec-fetch-dest') === 'iframe') return false;
  if (h.get('sec-purpose')?.includes('prefetch') || h.get('purpose') === 'prefetch') return false;
  try {
    if (new URL(h.get('referer') ?? '').pathname.startsWith('/admin')) return false;
  } catch { /* no referrer */ }
  if (/(?:^|;\s*)sid=/.test(h.get('cookie') ?? '')) return false; // a logged-in admin looking at their store
  return true;
}

export async function countView(db: D1Database, req: { ip: string; ua: string }, productId: number | null) {
  const day = new Date().toISOString().slice(0, 10);
  const visitor = await visitorId(db, day, req);
  const stmts = [
    db.prepare('INSERT INTO page_views (day, views) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET views = views + 1').bind(day),
    db.prepare('INSERT OR IGNORE INTO visitor_days (day, visitor) VALUES (?, ?)').bind(day, visitor),
  ];
  if (productId) stmts.push(db.prepare('INSERT INTO product_views (product_id, day, views) VALUES (?, ?, 1) ON CONFLICT(product_id, day) DO UPDATE SET views = views + 1').bind(productId, day));
  await db.batch(stmts);
}

export type VisitDay = { day: string; views: number; visitors: number };
export type TopViewed = { id: number; title: string; slug: string; views: number };

/** The last `days` days, oldest first, with empty days filled in. */
export async function visitStats(db: D1Database, days = 30): Promise<{ daily: VisitDay[]; top: TopViewed[] }> {
  const from = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  const [views, visitors, top] = await db.batch([
    db.prepare('SELECT day, views FROM page_views WHERE day >= ?').bind(from),
    db.prepare('SELECT day, COUNT(*) AS n FROM visitor_days WHERE day >= ? GROUP BY day').bind(from),
    db
      .prepare(
        `SELECT p.id, p.title, p.slug, SUM(v.views) AS views FROM product_views v JOIN products p ON p.id = v.product_id
         WHERE v.day >= ? GROUP BY p.id ORDER BY views DESC LIMIT 5`,
      )
      .bind(from),
  ]);
  const byDay = new Map((views.results as { day: string; views: number }[]).map((r) => [r.day, r.views]));
  const uniq = new Map((visitors.results as { day: string; n: number }[]).map((r) => [r.day, r.n]));
  const daily: VisitDay[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
    daily.push({ day, views: byDay.get(day) ?? 0, visitors: uniq.get(day) ?? 0 });
  }
  return { daily, top: top.results as TopViewed[] };
}
