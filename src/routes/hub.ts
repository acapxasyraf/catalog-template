import { Hono, type Context } from 'hono';
import { newToken, sha256 } from '../lib/auth';
import { logActivity, recentActivity } from '../lib/activity';
import { enquiryStats } from '../lib/enquiries';
import { signHeaders, verifySigned } from '../lib/hub-sign';
import { level, meters, readUsage, worst } from '../lib/usage';
import type { AppEnv, Env } from '../lib/types';
import { TEMPLATE_VERSION } from '../version';
import { visitStats } from '../lib/visits';
import { meterLabel } from '../views/admin/layout';
import { tr } from '../lib/i18n';
import { FEATURE_KEYS, normalizeFeatures } from '../lib/team';
import { assistantStatus, revokeGrants } from '../lib/assistant';
import { reviewStats } from '../lib/reviews';
import { getSettings, saveSettings } from '../lib/settings';
import { normalizePlan, saveFeatures, savePlan } from '../lib/settings';
import { KIND_IDS, type KindId } from '../lib/kinds';
import { PRESETS, normalizeAppearance } from '../lib/appearance';
import { STARTERS } from '../lib/starters';
import { runDaily } from '../lib/daily';

/**
 * The hub's view of this store (template 1.5). Every request is signed with HUB_SECRET, the key
 * this store shares with the hub only; without it these addresses answer "hub_off".
 */
export const hub = new Hono<AppEnv>();

const SUPPORT_LINK_MINUTES = 10;
const RESET_LINK_HOURS = 24;

hub.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!c.env.HUB_SECRET) return c.json({ error: 'hub_off' }, 404);
  const body = c.req.method === 'GET' ? '' : await c.req.raw.clone().text();
  if (!(await verifySigned(c.env.HUB_SECRET, c.req.raw, body))) return c.json({ error: 'bad_signature' }, 401);
  await next();
});

/** The store's public address: its own domain when it has one. */
export const storeOrigin = (c: Context<AppEnv>) => (c.env.PUBLIC_HOST ? `https://${c.env.PUBLIC_HOST}` : new URL(c.req.url).origin);

hub.get('/status', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const since = Math.max(0, Number(c.req.query('since')) || 0);
  const [counts, enq7, enq30, visits, usage, activity, extra] = await Promise.all([
    db.prepare('SELECT COALESCE(SUM(published), 0) AS published, COALESCE(SUM(1 - published), 0) AS hidden FROM products').first<{ published: number; hidden: number }>(),
    enquiryStats(db, 7),
    enquiryStats(db, 30),
    visitStats(db, 30),
    readUsage(db),
    recentActivity(db, since ? 500 : 100, since),
    db.batch([
      db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
      db.prepare("SELECT id, at, email FROM reset_requests WHERE status = 'open' ORDER BY id DESC LIMIT 10"),
      db.prepare("SELECT COUNT(*) AS n, MAX(last_login_at) AS last, MIN(guide_done_at) AS guide, COUNT(guide_done_at) AS guided FROM admin_users WHERE role = 'owner'"),
      db.prepare('SELECT COUNT(*) AS members, COALESCE(SUM(active), 0) AS active FROM team_members WHERE user_id IS NOT NULL'),
    ]),
  ]);
  const t = tr({ ...s, ui: { ...s.ui!, lang: 'en' } });
  const ms = usage ? meters(usage).sort((a, b) => b.used / b.limit - a.used / a.limit) : [];
  const top = worst(usage);
  const admins = extra[2].results[0] as { n: number; last: string | null; guide: string | null; guided: number };
  return c.json({
    version: TEMPLATE_VERSION,
    name: s.storeName,
    url: storeOrigin(c),
    language: s.language,
    generatedAt: new Date().toISOString(),
    listings: counts,
    enquiries: { d7: enq7.total, d30: enq30.total, unread: (extra[0].results[0] as { n: number }).n },
    visits: visits.daily,
    topListings: visits.top.map(({ title, slug, views }) => ({ title, slug, views })),
    usage: usage
      ? {
          checkedAt: usage.checkedAt,
          meters: ms.map((m) => ({ key: m.id, label: meterLabel(t, m.id), percent: Math.round((m.used / m.limit) * 100), used: m.used, limit: m.limit, unit: m.per })),
          level: top ? level(top) : 'ok',
          guard: s.usageGuard,
        }
      : null,
    activity,
    resets: extra[1].results,
    supportAccess: s.supportAccess,
    // Template 1.8: what the hub switched on, as this store applied it, and the size of the sales team.
    features: s.features,
    plan: s.plan,
    team: extra[3].results[0] as { members: number; active: number },
    // Template 1.9: reviews received (never their text or private notes).
    reviews: await reviewStats(db),
    // AI assistant (1.12): open connections and tool calls over the last 7 days.
    assistant: { ...(await assistantStatus(db)), kv: !!c.env.OAUTH_KV },
    admins: admins.n,
    // When the owner finished the first-login admin tour (null: not yet; every admin account must take it).
    guideDoneAt: admins.n && admins.guided === admins.n ? admins.guide : null,
    lastLoginAt: admins.last ? admins.last.replace(' ', 'T') + (admins.last.endsWith('Z') ? '' : 'Z') : null,
  });
});

/** The owner account the hub acts for. Salespeople never get a hub link: their owner looks after them. */
async function firstAdmin(db: D1Database, email = '') {
  return (
    (email ? await db.prepare("SELECT id, email FROM admin_users WHERE email = ? AND role = 'owner'").bind(email.toLowerCase()).first<{ id: number; email: string }>() : null) ??
    (await db.prepare("SELECT id, email FROM admin_users WHERE role = 'owner' ORDER BY id LIMIT 1").first<{ id: number; email: string }>())
  );
}

/** The hub sets the store's plan (template 1.13, self-serve): trial with its end, active, or managed. */
hub.post('/plan', async (c) => {
  const db = c.env.DB;
  const body = (await c.req.json().catch(() => ({}))) as { by?: unknown } & Record<string, unknown>;
  const plan = normalizePlan(body);
  if (!plan) return c.json({ error: 'bad_plan' }, 400);
  const before = c.get('settings').plan;
  await savePlan(db, plan);
  if (JSON.stringify(before) !== JSON.stringify(plan)) {
    await logActivity(db, 'support', 'plan_changed', `${plan.state}${plan.plan ? ` · ${plan.plan}` : ''}${plan.trialEnds ? ` · ${plan.trialEnds.slice(0, 10)}` : ''}`).run();
  }
  return c.json({ plan });
});

/** The hub switches features on and off for this store (template 1.8). Answers what was applied. */
hub.post('/features', async (c) => {
  const db = c.env.DB;
  const body = (await c.req.json().catch(() => ({}))) as { features?: unknown; by?: unknown };
  const before = c.get('settings').features;
  const features = normalizeFeatures(body.features);
  const by = String(body.by ?? 'support').slice(0, 120);
  await saveFeatures(db, features);
  const logs = [];
  for (const key of FEATURE_KEYS) {
    const [a, b] = [before[key], features[key]];
    if (a.on !== b.on) logs.push(logActivity(db, 'support', b.on ? 'feature_on' : 'feature_off', `${key} · ${by}`));
    else if (a.max !== b.max) logs.push(logActivity(db, 'support', 'feature_changed', `${key} · ${b.max ?? '∞'} · ${by}`));
  }
  // Sales team switched off: salespeople are signed out at once (their accounts and links are kept).
  if (!features.team.on) logs.push(db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM admin_users WHERE role = 'sales')"));
  if (logs.length) await db.batch(logs);
  // AI assistant (1.12): switched off, every connection ends; Sales team off, salespeople's end.
  if (!features.assistant.on) await revokeGrants(c.env, { all: true });
  else if (!features.team.on) await revokeGrants(c.env, { sales: true });
  return c.json({ features });
});

async function oneTimeLink(db: D1Database, userId: number, kind: 'support' | 'reset', by: string, seconds: number) {
  const token = newToken();
  const expires = Math.floor(Date.now() / 1000) + seconds;
  await db.prepare('INSERT INTO login_tokens (id, user_id, kind, created_by, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), userId, kind, by, expires).run();
  return { token, expiresAt: new Date(expires * 1000).toISOString() };
}

const byOf = async (c: Context<AppEnv>) => {
  const body = (await c.req.json().catch(() => ({}))) as { by?: unknown; request?: unknown };
  return { by: String(body.by ?? 'support').slice(0, 120), request: Number(body.request) || null };
};

/**
 * A store the hub has just created (self-serve, template 1.10): its owner, with starter content for
 * its type of listings. Answers a one-time link (24 hours) for the owner to set their password.
 * Asked again before the owner has set a password (the hub retrying): a fresh link, nothing added
 * twice. Once the store has an owner who has signed in: 409 owner_exists.
 */
hub.post('/owner', async (c) => {
  const db = c.env.DB;
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const str = (k: string, max: number) => String(b[k] ?? '').trim().slice(0, max);
  const email = str('email', 200).toLowerCase();
  const name = str('name', 120);
  const storeName = str('storeName', 120);
  const whatsapp = str('whatsapp', 30);
  const language = b.language === 'ms' ? 'ms' : 'en';
  const kind = (KIND_IDS as string[]).includes(String(b.kind)) ? (String(b.kind) as KindId) : null;
  const by = str('by', 120) || 'support';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return c.json({ error: 'email' }, 400);
  if (!storeName) return c.json({ error: 'storeName' }, 400);
  if (!kind) return c.json({ error: 'kind' }, 400);

  const owners = (await db.prepare("SELECT id, email, password_hash FROM admin_users WHERE role = 'owner'").all<{ id: number; email: string; password_hash: string }>()).results;
  let userId: number;
  if (owners.length) {
    const same = owners.length === 1 && owners[0].email === email && owners[0].password_hash === '!';
    if (!same) return c.json({ error: 'owner_exists' }, 409);
    userId = owners[0].id;
  } else {
    const s = await getSettings(db);
    const starter = STARTERS[kind];
    const preset = PRESETS.find((p) => p.id === starter.preset);
    s.storeName = storeName;
    s.ownerName = name;
    s.whatsapp = whatsapp;
    s.contactMethods = { ...s.contactMethods, whatsapp: true };
    s.language = language;
    s.adminLanguage = language;
    s.defaultKind = kind;
    s.itemSingular = starter.words.singular;
    s.itemPlural = starter.words.plural;
    s.itemSingularMs = starter.words.singularMs;
    s.itemPluralMs = starter.words.pluralMs;
    if (preset) s.appearance = normalizeAppearance({ ...s.appearance, ...preset.set });
    await saveSettings(db, s);
    const created = await db.prepare("INSERT INTO admin_users (email, password_hash, role) VALUES (?, '!', 'owner')").bind(email).run();
    userId = Number(created.meta.last_row_id);
    await db.batch([
      ...starter.categories.map((cat, i) =>
        db.prepare('INSERT INTO categories (name, slug, sort, kind) VALUES (?, ?, ?, ?) ON CONFLICT(slug) DO NOTHING').bind(language === 'ms' ? cat.ms : cat.en, cat.slug, i + 1, kind),
      ),
      logActivity(db, 'support', 'store_created', `${storeName} · ${by}`),
    ]);
  }
  const { token, expiresAt } = await oneTimeLink(db, userId, 'reset', by, RESET_LINK_HOURS * 3600);
  await db.prepare("DELETE FROM login_tokens WHERE kind = 'reset' AND user_id = ? AND id <> ?").bind(userId, await sha256(token)).run();
  return c.json({ url: `${storeOrigin(c)}/admin/reset?token=${token}`, expiresAt });
});

/**
 * Deletes up to 1,000 of the store's photos and files (its R2 bucket), for the hub's Delete store.
 * The hub calls it until `left` is 0. Body must be { confirm: 'wipe' }.
 */
hub.post('/wipe-media', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as { confirm?: unknown };
  if (b.confirm !== 'wipe') return c.json({ error: 'confirm' }, 400);
  const page = await c.env.MEDIA.list({ limit: 1000 });
  const keys = page.objects.map((o) => o.key);
  if (keys.length) await c.env.MEDIA.delete(keys);
  return c.json({ deleted: keys.length, left: page.truncated ? 1 : 0 });
});

/** The daily jobs, for stores the hub hosts (they have no cron of their own). */
hub.post('/daily', async (c) => {
  const r = await runDaily(c.env);
  return c.json(r, r.ok ? 200 : 500);
});

/** A one-time link that signs the hub user in to this admin for two hours. The owner can switch this off. */
hub.post('/login-link', async (c) => {
  if (!c.get('settings').supportAccess) return c.json({ error: 'support_off' }, 403);
  const user = await firstAdmin(c.env.DB);
  if (!user) return c.json({ error: 'no_admin' }, 409);
  const { by } = await byOf(c);
  const { token, expiresAt } = await oneTimeLink(c.env.DB, user.id, 'support', by, SUPPORT_LINK_MINUTES * 60);
  return c.json({ url: `${storeOrigin(c)}/admin/support?token=${token}`, expiresAt });
});

/** A one-time link for the owner to set a new password, valid for a day. Answers a "Forgot password?" request. */
hub.post('/reset-link', async (c) => {
  const db = c.env.DB;
  const { by, request } = await byOf(c);
  const asked = request ? await db.prepare("SELECT id, email FROM reset_requests WHERE id = ? AND status = 'open'").bind(request).first<{ id: number; email: string }>() : null;
  const user = await firstAdmin(db, asked?.email ?? '');
  if (!user) return c.json({ error: 'no_admin' }, 409);
  const { token, expiresAt } = await oneTimeLink(db, user.id, 'reset', by, RESET_LINK_HOURS * 3600);
  await db.batch([
    db.prepare("DELETE FROM login_tokens WHERE kind = 'reset' AND user_id = ? AND id <> ?").bind(user.id, await sha256(token)),
    logActivity(db, 'support', 'reset_link', by),
    ...(asked ? [db.prepare("UPDATE reset_requests SET status = 'done' WHERE id = ?").bind(asked.id)] : []),
  ]);
  return c.json({ url: `${storeOrigin(c)}/admin/reset?token=${token}`, expiresAt, email: user.email });
});

/** Tells the hub something needs attention now (it also checks every 15 minutes). Never throws. */
export async function notifyHub(env: Env, origin: string, event: string) {
  if (!env.HUB_URL || !env.HUB_SECRET) return;
  const body = JSON.stringify({ event });
  try {
    await fetch(env.HUB_URL.replace(/\/$/, '') + '/api/notify', {
      method: 'POST',
      headers: { ...(await signHeaders(env.HUB_SECRET, 'POST', '/api/notify', body)), 'content-type': 'application/json', 'x-hub-site': origin },
      body,
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    console.error('hub notify failed', e);
  }
}
