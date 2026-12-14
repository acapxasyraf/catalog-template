/** The store's activity log: what owners and support did in the admin, and enquiries. The hub copies it. */
export type Actor = 'owner' | 'support' | 'visitor' | 'system' | 'sales';
export type ActivityRow = { id: number; at: string; actor: Actor; action: string; detail: string };

export const logActivity = (db: D1Database, actor: Actor, action: string, detail = '') =>
  db.prepare('INSERT INTO activity (actor, action, detail) VALUES (?, ?, ?)').bind(actor, action, detail.slice(0, 300));

export async function recentActivity(db: D1Database, limit = 20, since = 0): Promise<ActivityRow[]> {
  const { results } = await db.prepare('SELECT id, at, actor, action, detail FROM activity WHERE id > ? ORDER BY id DESC LIMIT ?').bind(since, limit).all<ActivityRow>();
  return results;
}

/** Old visit and activity rows are removed by the daily cron. */
export async function pruneLogs(db: D1Database) {
  const now = Math.floor(Date.now() / 1000);
  await db.batch([
    db.prepare("DELETE FROM visitor_days WHERE day < date('now', '-40 days')"),
    db.prepare("DELETE FROM product_views WHERE day < date('now', '-400 days')"),
    db.prepare("DELETE FROM activity WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-365 days')"),
    db.prepare('DELETE FROM login_tokens WHERE expires_at < ?').bind(now),
    db.prepare("DELETE FROM reset_requests WHERE status = 'done' AND at < strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-90 days')"),
  ]);
}
