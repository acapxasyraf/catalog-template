import { Hono, type Context } from 'hono';
import { createSession, currentUser, destroySession, hashPassword, requireAdmin, sameOrigin, sha256, verifyPassword } from '../lib/auth';
import { logActivity, recentActivity, type Actor } from '../lib/activity';
import { visitStats } from '../lib/visits';
import { notifyHub, storeOrigin } from './hub';
import { ForgotPage, ResetPage } from '../views/admin/access';
import { COLUMNS, exportRow, parseCsv, planImport, toCsv, type PlannedRow } from '../lib/csv';
import { enquiryStats, exportInbox, listInbox, markAllDone, productEnquiryStats, unreadCount, updateEnquiry, type InboxFilters } from '../lib/enquiries';
import { defaultText, isLang, tr, ui } from '../lib/i18n';
import { isStale, refreshUsage, uploadsBlocked, type UsageSnapshot } from '../lib/usage';
import { ensureListingsCurrent, refreshListings } from '../lib/listings';
import { deleteImage, deleteUnusedImages, fetchImage, putImage, UserError } from '../lib/media';
import { syncStorePlaceText,
  getProductById, listCategories, listProducts, matchingIds, productImages, productVariants,
} from '../lib/products';
import { parseFaqs, parseFaqText, parseSpecLines, upsertProduct, type ProductInput, type VariantInput } from '../lib/save';
import { getSettings, normalizeSeo, saveSettings } from '../lib/settings';
import { newIndexNowKey, pingIndexNow } from '../lib/aiseo';
import type { AdminUser, AppEnv, Category, Env, ProductImage, ProductRow, Seo, Settings, Variant } from '../lib/types';
import { DAYS } from '../lib/types';
import { BUSINESS_TYPES, SeoPage, type SeoStats } from '../views/admin/seo';
import type { T } from '../lib/i18n';
import { AVAILABILITY, clampInt, isHexColor, parseMoney, parseSpecs, slugify } from '../lib/util';
import { AVAILABILITY_KEYS, DEFAULT_WORDING, DEFAULT_WORDING_MS, WORDING_PRESETS, matchingPreset, words } from '../lib/wording';
import { AuthPage } from '../views/admin/layout';
import { AccountPage, CategoriesPage, Dashboard, ProductForm, ProductsList, SettingsPage } from '../views/admin/pages';
import { cleanMapUrl, placeText, stateCode, storePlaceText } from '../lib/location';

/** Towns already used on listings, suggested on the listing form (template 1.11). */
const usedTowns = async (db: D1Database) =>
  (await db.prepare("SELECT DISTINCT town FROM products WHERE town <> '' ORDER BY town COLLATE NOCASE LIMIT 200").all<{ town: string }>()).results.map((r) => r.town);
import { ImportPage, ImportPreview } from '../views/admin/import';
import { InboxPage, UsagePage } from '../views/admin/inbox';
import { AppearancePage } from '../views/admin/appearance';
import { STORE_TEXTS, TextsPage, placeholders, storeLangs, type TextFilters } from '../views/admin/texts';
import { normalizeAppearance } from '../lib/appearance';
import { tourSteps } from '../lib/guide';
import { isKind, kindOf, parseAttrs } from '../lib/kinds';
import { GuidePage } from '../views/admin/guide';
import { listMembers, memberByUser, salesAllowed, teamOn, type Member } from '../lib/team';
import { team } from './team';
import { reviews } from './reviews';
import { publicReviews, reviewsOn, reviewsPublic, type PublicReview } from '../lib/reviews';
import { SalesHome, StockPage, StockView } from '../views/admin/sales';

export const admin = new Hono<AppEnv>();
type C = Context<AppEnv>;

admin.use('*', sameOrigin);
admin.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
});

function notice(c: C) {
  const n = c.req.query('n') ?? '';
  const s = c.get('settings');
  const t = tr(s);
  const w = words(s);
  const count = Number(c.req.query('count')) || 0;
  switch (n) {
    case 'saved': return t('Changes saved.');
    case 'seo': return t('Search and AI settings saved.');
    case 'settings': return t('Settings saved. Your store now uses them.');
    case 'password': return t('Password changed.');
    case 'cat_added': return t('Category added.');
    case 'cat_saved': return t('Category saved.');
    case 'cat_deleted': return t('Category deleted.');
    case 'welcome': return t('Your admin account is ready. Start with your store settings.');
    case 'tour_done': return t('Tour finished. The guide is always under Guide in the menu.');
    case 'bulk': return t('Updated {count}.', { count: w.count(count) });
    case 'bulk_deleted': return t('Deleted {count}.', { count: w.count(count) });
    case 'created': return t('{One} added.', w);
    case 'deleted': return t('{One} deleted.', w);
    case 'duplicated': return t('This is a copy, hidden from the store. Change what differs, then tick Show in store.');
    case 'enq_saved': return t('Enquiry updated.');
    case 'enq_done': return t('Marked {n} as handled.', { n: count });
    case 'guard': return t('Guard setting saved.');
    case 'checked': return t('Usage checked.');
    case 'look': return t('Appearance saved. Your store now looks like the preview.');
    case 'texts': return t('Texts saved.');
    case 'support_on': return t('Support access is on.');
    case 'support_off': return t('Support access is off. The hub can no longer sign in to this admin.');
    default: return undefined;
  }
}
const asArray = <T,>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/* ------------------------------------------------------------------ */
/* First-run setup and login                                           */
/* ------------------------------------------------------------------ */

const hasAdmin = (db: D1Database) => db.prepare('SELECT 1 FROM admin_users LIMIT 1').first();

/** "token" = SETUP_TOKEN must be entered; "open" = local development; "blocked" = deployed without a token. */
function setupMode(c: C): 'token' | 'open' | 'blocked' {
  if (c.env.SETUP_TOKEN) return 'token';
  const host = new URL(c.req.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' ? 'open' : 'blocked';
}

async function tokenMatches(given: string, expected: string) {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(given)), crypto.subtle.digest('SHA-256', enc.encode(expected))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

admin.get('/setup', async (c) => {
  if (await hasAdmin(c.env.DB)) return c.redirect('/admin/login');
  return c.html(<AuthPage s={c.get('settings')} mode="setup" setup={setupMode(c)} />);
});
admin.post('/setup', async (c) => {
  if (await hasAdmin(c.env.DB)) return c.redirect('/admin/login');
  const mode = setupMode(c);
  const s = c.get('settings');
  if (mode === 'blocked') return c.html(<AuthPage s={s} mode="setup" setup={mode} />, 403);
  const body = await c.req.parseBody();
  if (mode === 'token' && !(await tokenMatches(String(body.token ?? ''), c.env.SETUP_TOKEN!))) {
    return c.html(<AuthPage s={s} mode="setup" setup={mode} error={tr(s)("That setup token is not correct. Use the value you saved with wrangler secret put SETUP_TOKEN.")} />, 403);
  }
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!email.includes('@') || password.length < 8) {
    return c.html(<AuthPage s={s} mode="setup" setup={mode} error={tr(s)("Enter a valid email and a password of at least 8 characters.")} />, 400);
  }
  const res = await c.env.DB.prepare("INSERT INTO admin_users (email, password_hash, last_login_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))").bind(email, await hashPassword(password)).run();
  await logActivity(c.env.DB, 'owner', 'setup').run();
  await createSession(c, res.meta.last_row_id as number);
  // The first-login tour starts on the overview.
  return c.redirect('/admin');
});

admin.get('/login', async (c) => {
  if (await currentUser(c)) return c.redirect('/admin');
  if (!(await hasAdmin(c.env.DB))) return c.redirect('/admin/setup');
  return c.html(<AuthPage s={c.get('settings')} mode="login" next={c.req.query('next')} />);
});
admin.post('/login', async (c) => {
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase();
  const user = await c.env.DB.prepare('SELECT id, password_hash, role FROM admin_users WHERE email = ?').bind(email).first<{ id: number; password_hash: string; role: string }>();
  const ok = user ? await verifyPassword(String(body.password ?? ''), user.password_hash) : false;
  if (!user || !ok) {
    return c.html(<AuthPage s={c.get('settings')} mode="login" error={tr(c.get('settings'))("That email and password do not match. Check both and try again.")} next={String(body.next ?? '')} />, 401);
  }
  const sales = user.role === 'sales' ? await salesAccess(c, user.id) : null;
  if (typeof sales === 'string') return c.html(<AuthPage s={c.get('settings')} mode="login" error={sales} />, 403);
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Math.floor(Date.now() / 1000)),
    c.env.DB.prepare("UPDATE admin_users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(user.id),
    sales ? logActivity(c.env.DB, 'sales', 'login', sales.name) : logActivity(c.env.DB, 'owner', 'login'),
  ]);
  await createSession(c, user.id);
  const next = String(body.next ?? '');
  // Back to where the login was asked for: an admin page, or an AI app's approval page (template 1.12).
  return c.redirect((next.startsWith('/admin') || next.startsWith('/authorize?')) && !next.startsWith('//') ? next : '/admin');
});
/**
 * A salesperson may sign in only while the hub has the sales team switched on, the store is still
 * connected to the hub, and the owner has not switched them off. Answers the reason when not.
 */
async function salesAccess(c: C, userId: number): Promise<Member | string> {
  const t = tr(c.get('settings'));
  if (!teamOn(c.env, c.get('settings'))) return t('The sales team is switched off for this store. Ask the owner.');
  const m = await memberByUser(c.env.DB, userId);
  if (!m || !m.active) return t('Your account is switched off. Ask the owner of the store.');
  return m;
}

admin.post('/logout', async (c) => {
  await destroySession(c);
  return c.redirect('/admin/login');
});

/* ------------------------------------------------------------------ */
/* Forgotten password and support sign-in (template 1.5)               */
/* ------------------------------------------------------------------ */

/** Owners ask here; the person who looks after the store answers from the hub with a one-time link. */
admin.get('/forgot', (c) => c.html(<ForgotPage s={c.get('settings')} connected={!!(c.env.HUB_URL && c.env.HUB_SECRET)} />));
admin.post('/forgot', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const connected = !!(c.env.HUB_URL && c.env.HUB_SECRET);
  if (!connected) return c.html(<ForgotPage s={s} connected={false} />, 400);
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase().slice(0, 120);
  // A salesperson's request goes to the store owner (Team page), never to the hub.
  const asker = await db.prepare("SELECT u.id, m.name FROM admin_users u LEFT JOIN team_members m ON m.user_id = u.id WHERE u.email = ? AND u.role = 'sales'").bind(email).first<{ id: number; name: string | null }>();
  if (asker) {
    await db.batch([
      db.prepare("UPDATE admin_users SET reset_asked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(asker.id),
      logActivity(db, 'sales', 'reset_requested', asker.name ?? email),
    ]);
    return c.html(<ForgotPage s={s} connected sent />);
  }
  // At most five open requests a day, so the form cannot be used to flood the hub.
  const open = await db.prepare("SELECT COUNT(*) AS n FROM reset_requests WHERE at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')").first<{ n: number }>();
  if ((open?.n ?? 0) < 5) {
    await db.batch([db.prepare('INSERT INTO reset_requests (email) VALUES (?)').bind(email), logActivity(db, 'owner', 'reset_requested', email)]);
    c.executionCtx.waitUntil(notifyHub(c.env, storeOrigin(c), 'reset_requested'));
  }
  return c.html(<ForgotPage s={s} connected sent />);
});

type LinkRow = { id: string; user_id: number; kind: string; created_by: string; email: string; role: string };
async function readLink(db: D1Database, token: string, kind: 'reset' | 'support') {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  return db
    .prepare('SELECT t.id, t.user_id, t.kind, t.created_by, u.email, u.role FROM login_tokens t JOIN admin_users u ON u.id = t.user_id WHERE t.id = ? AND t.kind = ? AND t.expires_at > ?')
    .bind(await sha256(token), kind, Math.floor(Date.now() / 1000))
    .first<LinkRow>();
}

admin.get('/reset', async (c) => {
  const token = c.req.query('token') ?? '';
  const link = await readLink(c.env.DB, token, 'reset');
  return c.html(<ResetPage s={c.get('settings')} token={token} email={link?.email} />, link ? 200 : 410);
});
admin.post('/reset', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const body = await c.req.parseBody();
  const token = String(body.token ?? '');
  const link = await readLink(db, token, 'reset');
  if (!link) return c.html(<ResetPage s={s} token={token} />, 410);
  const pw = String(body.password ?? '');
  if (pw.length < 8) return c.html(<ResetPage s={s} token={token} email={link.email} error={tr(s)('Choose a new password of at least 8 characters.')} />, 400);
  const sales = link.role === 'sales' ? await salesAccess(c, link.user_id) : null;
  if (typeof sales === 'string') return c.html(<AuthPage s={s} mode="login" error={sales} />, 403);
  await db.batch([
    db.prepare('UPDATE admin_users SET password_hash = ?, reset_asked_at = NULL, last_login_at = strftime(\'%Y-%m-%dT%H:%M:%SZ\', \'now\') WHERE id = ?').bind(await hashPassword(pw), link.user_id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(link.user_id),
    db.prepare("DELETE FROM login_tokens WHERE user_id = ? AND kind = 'reset'").bind(link.user_id),
    ...(sales ? [] : [db.prepare("UPDATE reset_requests SET status = 'done' WHERE status = 'open'")]),
    sales ? logActivity(db, 'sales', 'password_set', sales.name) : logActivity(db, 'owner', 'password_reset'),
  ]);
  await createSession(c, link.user_id);
  return c.redirect('/admin?n=password');
});

/** The hub's one-time sign-in link. Works once, for ten minutes, and only while the owner allows support access. */
admin.get('/support', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const link = await readLink(db, c.req.query('token') ?? '', 'support');
  if (!link || !s.supportAccess) {
    return c.html(<AuthPage s={s} mode="login" error={tr(s)('This support link has expired or was already used, or support access is off. Open the admin from the hub again.')} />, 410);
  }
  const by = link.created_by || 'support';
  await db.batch([db.prepare('DELETE FROM login_tokens WHERE id = ?').bind(link.id), logActivity(db, 'support', 'support_login', by)]);
  await createSession(c, link.user_id, by);
  return c.redirect('/admin');
});

// Everything below requires a session.
admin.use('*', requireAdmin);

// Salespeople (template 1.8): signed out when the feature or their account is switched off, and kept
// to the pages the owner allows them. Every other admin address is the owner's.
admin.use('*', async (c, next) => {
  const user = c.get('user');
  if (user.role !== 'sales') return next();
  const sales = await salesAccess(c, user.id);
  if (typeof sales === 'string') {
    await destroySession(c);
    return c.html(<AuthPage s={c.get('settings')} mode="login" error={sales} />, 403);
  }
  user.member = sales;
  if (!salesAllowed(c.req.method, c.req.path, sales.perms)) {
    if (c.req.method === 'GET' || c.req.method === 'HEAD') return c.redirect('/admin');
    return c.text(tr(c.get('settings'))('Only the owner of the store can do this.'), 403);
  }
  await next();
});

/** Owner and support changes go into the activity log, read from the notice each save redirects with. */
const LOGGED: Record<string, string> = {
  created: 'listing_created', saved: 'listing_updated', deleted: 'listing_deleted', duplicated: 'listing_duplicated',
  bulk: 'bulk', bulk_deleted: 'bulk', cat_added: 'categories', cat_saved: 'categories', cat_deleted: 'categories',
  settings: 'settings', seo: 'seo', look: 'appearance', texts: 'texts', password: 'password_changed', guard: 'usage_guard',
  support_on: 'support_access', support_off: 'support_access',
};
admin.use('*', async (c, next) => {
  const del = c.req.method === 'POST' ? c.req.path.match(/^\/admin\/products\/(\d+)\/delete$/) : null;
  const deleted = del ? await c.env.DB.prepare('SELECT title FROM products WHERE id = ?').bind(Number(del[1])).first<{ title: string }>() : null;
  await next();
  if (c.req.method !== 'POST' || c.res.status !== 302) return;
  const to = new URL(c.res.headers.get('location') ?? '/', 'http://x');
  const n = to.searchParams.get('n') ?? '';
  const action = LOGGED[n];
  if (!action || (n === 'saved' && !/^\/admin\/products\/\d+$/.test(c.req.path))) return;
  const user = c.get('user');
  const form = c.req.header('content-type')?.includes('form') ? await c.req.parseBody().catch(() => ({}) as Record<string, unknown>) : {};
  const first = (k: string) => { const v = (form as Record<string, unknown>)[k]; return String(Array.isArray(v) ? v[0] ?? '' : v ?? ''); };
  let detail = '';
  if (n === 'created' || n === 'saved') detail = first('title');
  else if (n === 'deleted') detail = deleted?.title ?? '';
  else if (n === 'duplicated') detail = (await c.env.DB.prepare('SELECT title FROM products WHERE id = ?').bind(Number(to.pathname.split('/').pop())).first<{ title: string }>())?.title ?? '';
  else if (n === 'bulk' || n === 'bulk_deleted') detail = `${first('action')} · ${to.searchParams.get('count') ?? ''}`;
  else if (n.startsWith('cat_')) detail = `${n.slice(4)}${first('name') ? ` · ${first('name')}` : ''}`;
  else if (n === 'guard') detail = s_on(c.get('settings').usageGuard);
  else if (n.startsWith('support_')) detail = n === 'support_on' ? 'on' : 'off';
  const actor: Actor = user.support ? 'support' : user.member ? 'sales' : 'owner';
  const who = user.support || user.member?.name || '';
  await logActivity(c.env.DB, actor, action, who ? `${detail}${detail ? ' · ' : ''}${who}` : detail).run();
});
const s_on = (on: boolean) => (on ? 'on' : 'off');

/**
 * The admin tour. An owner who has not finished it yet takes it at every login: every admin page leads
 * back to the step they were on, so it is done once and then never again. Taking it again from the
 * guide is optional and can be left at any time. Support sessions never see it.
 */
function tourState(user: AdminUser, hub: boolean): { index: number; mandatory: boolean } | null {
  if (user.support) return null;
  const mandatory = !user.guideDoneAt;
  if (!mandatory && user.guideStep == null) return null;
  const last = tourSteps(hub, user.role === 'sales').length - 1;
  return { index: Math.max(0, Math.min(last, user.guideStep ?? 0)), mandatory };
}

// Every admin page shows the usage warning and the new-enquiry count: one batched read.
admin.use('*', async (c, next) => {
  const db = c.env.DB;
  const user = c.get('user');
  // A salesperson counts the leads they can see: their own, or everyone's.
  const mine = user.member && user.member.perms.leads !== 'all';
  const showReviews = !user.member && reviewsOn(c.env, c.get('settings'));
  const [usageRow, unread, unseen] = await db.batch([
    db.prepare("SELECT value FROM settings WHERE key = 'usage'"),
    mine
      ? db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new' AND team_member_id = ?").bind(user.member!.id)
      : db.prepare("SELECT COUNT(*) AS n FROM enquiries WHERE status = 'new'"),
    showReviews ? db.prepare('SELECT COUNT(*) AS n FROM reviews WHERE seen_at IS NULL') : db.prepare('SELECT 0 AS n'),
  ]);
  let usage: UsageSnapshot | null = null;
  try { usage = usageRow.results[0] ? JSON.parse((usageRow.results[0] as { value: string }).value) : null; } catch { /* re-measured below */ }
  const hub = !!(c.env.HUB_URL && c.env.HUB_SECRET);
  const unreadN = user.member?.perms.leads === 'none' ? 0 : (unread.results[0] as { n: number }).n;
  c.get('settings').admin = { usage, unread: unreadN, support: user.support, hub, tour: tourState(user, hub), team: teamOn(c.env, c.get('settings')), sales: user.member, reviews: showReviews, reviewsAsk: reviewsOn(c.env, c.get('settings')), reviewsUnseen: (unseen.results[0] as { n: number }).n };
  // Listings written before this template version are brought in line with their types once.
  await ensureListingsCurrent(db, c.get('settings'));
  // The daily cron keeps this fresh; this covers stores deployed without it.
  if (isStale(usage)) c.executionCtx.waitUntil(refreshUsage(c.env).catch((e) => console.error('usage check failed', e)));
  await next();
});

// Until the owner has finished the tour, admin pages open on the tour's current step.
admin.use('*', async (c, next) => {
  const tour = c.get('settings').admin?.tour;
  if (tour?.mandatory && c.req.method === 'GET' && !c.req.path.startsWith('/admin/guide/') && !c.req.path.endsWith('.csv')) {
    const page = tourSteps(c.get('settings').admin!.hub, !!c.get('user').member)[tour.index].page;
    if (c.req.path.replace(/\/$/, '') !== page.replace(/\/$/, '')) return c.redirect(page);
  }
  await next();
});

/* ------------------------------------------------------------------ */
/* Guide and tour                                                      */
/* ------------------------------------------------------------------ */

admin.get('/guide', (c) => c.html(<GuidePage s={c.get('settings')} notice={notice(c)} />));
// The tour script saves where the owner is, so a reload or the next login continues from there.
admin.post('/guide/progress', async (c) => {
  const user = c.get('user');
  const tour = c.get('settings').admin?.tour;
  if (user.support || !tour) return c.json({ ok: false }, 409);
  const body = await c.req.json<{ step?: unknown }>().catch(() => ({ step: undefined }));
  const last = tourSteps(c.get('settings').admin!.hub, !!user.member).length - 1;
  const step = Math.max(0, Math.min(last, Math.floor(Number(body.step) || 0)));
  await c.env.DB.prepare('UPDATE admin_users SET guide_step = ? WHERE id = ?').bind(step, user.id).run();
  return c.json({ ok: true, step });
});
admin.post('/guide/done', async (c) => {
  const user = c.get('user');
  if (user.support) return c.redirect('/admin/guide');
  const first = !user.guideDoneAt;
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE admin_users SET guide_done_at = COALESCE(guide_done_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')), guide_step = NULL WHERE id = ?").bind(user.id),
    ...(first ? [user.member ? logActivity(c.env.DB, 'sales', 'guide_done', user.member.name) : logActivity(c.env.DB, 'owner', 'guide_done')] : []),
  ]);
  return c.redirect(first ? '/admin?n=tour_done' : '/admin/guide?n=tour_done');
});
admin.post('/guide/restart', async (c) => {
  const user = c.get('user');
  if (user.support) return c.redirect('/admin/guide');
  await c.env.DB.prepare('UPDATE admin_users SET guide_step = 0 WHERE id = ?').bind(user.id).run();
  return c.redirect('/admin');
});
// Leaving a replay. The first tour cannot be left; it can only be finished.
admin.post('/guide/exit', async (c) => {
  const user = c.get('user');
  if (!user.support && user.guideDoneAt) await c.env.DB.prepare('UPDATE admin_users SET guide_step = NULL WHERE id = ?').bind(user.id).run();
  return c.redirect(safeAdmin(c.req.query('back')));
});
const safeAdmin = (v: unknown) => {
  const b = String(v ?? '');
  return b.startsWith('/admin') && !b.startsWith('//') && !b.includes('\\') ? b : '/admin/guide';
};

/** Throws when the usage guard has paused uploads. */
function assertUploadsAllowed(c: C) {
  const s = c.get('settings');
  if (uploadsBlocked(s.admin?.usage, s.usageGuard)) {
    throw new UserError('New photos are paused: the photo storage is nearly at the free limit. See Usage for what to do.');
  }
}
const hasFiles = (v: unknown) => asArray(v as File | File[] | undefined).some((f) => f instanceof File && f.size > 0);

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

admin.get('/', async (c) => {
  const db = c.env.DB;
  const member = c.get('user').member;
  if (member) return salesHome(c, member);
  const [stats, recent, enquiries] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS total, COALESCE(SUM(published), 0) AS published, COALESCE(SUM(1 - published), 0) AS drafts,
         COALESCE(SUM(CASE WHEN availability = 'out_of_stock' AND published = 1 THEN 1 ELSE 0 END), 0) AS out_of_stock,
         COALESCE(SUM(CASE WHEN published = 1 AND NOT EXISTS (SELECT 1 FROM product_images i WHERE i.product_id = products.id) THEN 1 ELSE 0 END), 0) AS no_photo
         FROM products`,
      )
      .first<{ total: number; published: number; drafts: number; out_of_stock: number; no_photo: number }>(),
    listProducts(db, { page: 1, pageSize: 5, includeUnpublished: true, sort: 'updated' }),
    enquiryStats(db, 30),
  ]);
  const visits = await visitStats(db, 30);
  // Sales team (template 1.8): leads per salesperson, the store's own last.
  let team: { id: number | null; name: string; n: number }[] | undefined;
  if (c.get('settings').admin?.team) {
    const [members, counts] = await Promise.all([
      listMembers(db),
      db.prepare("SELECT team_member_id AS id, COUNT(*) AS n FROM enquiries WHERE created_at >= datetime('now', '-30 days') GROUP BY team_member_id").all<{ id: number | null; n: number }>(),
    ]);
    const n = new Map(counts.results.map((r) => [r.id, r.n]));
    team = [...members.filter((m) => m.active || n.get(m.id)).map((m) => ({ id: m.id, name: m.name, n: n.get(m.id) ?? 0 })).sort((a, b) => b.n - a.n), { id: null, name: '', n: n.get(null) ?? 0 }];
  }
  return c.html(<Dashboard s={c.get('settings')} stats={stats!} recent={recent.items} enquiries={enquiries} visits={visits} notice={notice(c)} team={team} />);
});

/* ------------------------------------------------------------------ */
/* Product list, bulk edits, CSV                                       */
/* ------------------------------------------------------------------ */

function listFilters(q: Record<string, string | undefined>) {
  return {
    q: (q.q ?? '').trim(),
    status: q.status ?? '',
    categoryId: q.category ? Number(q.category) || null : null,
    sort: q.sort && q.sort in { newest: 1, updated: 1, enquiries: 1, name: 1, price_asc: 1 } ? q.sort : '',
  };
}

admin.get('/products', async (c) => {
  const url = new URL(c.req.url);
  const f = listFilters(c.req.query());
  const page = clampInt(c.req.query('page'), 1, 10_000, 1);
  const [categories, result, members] = await Promise.all([
    listCategories(c.env.DB, false),
    listProducts(c.env.DB, { q: f.q, status: f.status, categoryId: f.categoryId, page, pageSize: 25, includeUnpublished: true, sort: f.sort || (f.q ? 'relevance' : 'newest') }),
    c.get('settings').admin?.team ? listMembers(c.env.DB) : Promise.resolve([]),
  ]);
  const team = Object.fromEntries(members.map((m) => [m.id, m.name]));
  return c.html(<ProductsList s={c.get('settings')} url={url} filters={f} categories={categories} result={result} notice={notice(c)} team={team} />);
});

const BULK_ACTIONS = ['publish', 'unpublish', 'feature', 'unfeature', 'availability', 'category', 'location', 'delete'] as const;

admin.post('/products/bulk', async (c) => {
  const db = c.env.DB;
  const body = await c.req.parseBody({ all: true });
  const one = (k: string) => String(asArray(body[k])[0] ?? '');
  const action = one('action') as (typeof BULK_ACTIONS)[number];
  const back = new URLSearchParams();
  for (const k of ['q', 'status', 'category', 'sort']) if (one(`f_${k}`)) back.set(k, one(`f_${k}`));
  if (!BULK_ACTIONS.includes(action)) return c.redirect(`/admin/products?${back}`);

  let ids = asArray(body.ids).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (one('scope') === 'all') {
    const f = listFilters({ q: one('f_q'), status: one('f_status'), category: one('f_category') });
    ids = await matchingIds(db, { q: f.q, status: f.status, categoryId: f.categoryId, page: 1, pageSize: 1 });
  }
  if (!ids.length) return c.redirect(`/admin/products?${back}`);

  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += 90) chunks.push(ids.slice(i, i + 90));
  if (action !== 'feature' && action !== 'unfeature') announce(c, await slugsOf(db, ids.slice(0, 1000)));
  const marks = (n: number) => Array(n).fill('?').join(',');

  if (action === 'location') {
    const st = c.get('settings');
    const town = one('town').trim().slice(0, 60);
    let state = st.seo.country === 'MY' ? stateCode(one('state')) : '';
    if (st.seo.country === 'MY' && !state && town) state = stateCode(st.seo.region);
    // A new place: the old street address and map link no longer apply.
    for (const ch of chunks) await db.batch(ch.map((pid) => db.prepare("UPDATE products SET state = ?, town = ?, address = '', map_url = '', place_text = ? WHERE id = ?").bind(state, town, placeText({ state, town }), pid)));
    await syncStorePlaceText(db, storePlaceText(st));
    back.set('n', 'bulk');
    back.set('count', String(ids.length));
    return c.redirect(`/admin/products?${back}`);
  }
  if (action === 'delete') {
    const keys: string[] = [];
    for (const ch of chunks) {
      const { results } = await db.prepare(`SELECT key FROM product_images WHERE product_id IN (${marks(ch.length)})`).bind(...ch).all<{ key: string }>();
      keys.push(...results.map((r) => r.key));
    }
    await db.batch(chunks.map((ch) => db.prepare(`DELETE FROM products WHERE id IN (${marks(ch.length)})`).bind(...ch)));
    // A duplicated listing shares its photos: only delete files nothing else uses.
    await deleteUnusedImages(c.env, keys);
    back.set('n', 'bulk_deleted');
  } else {
    const stmts: D1PreparedStatement[] = [];
    for (const ch of chunks) {
      const set =
        action === 'publish' ? 'published = 1' :
        action === 'unpublish' ? 'published = 0' :
        action === 'feature' ? 'featured = 1' :
        action === 'unfeature' ? 'featured = 0' :
        action === 'availability' ? 'availability = ?' : 'category_id = ?';
      const value = action === 'availability' ? (one('availability') in AVAILABILITY ? one('availability') : 'in_stock') : action === 'category' ? Number(one('category_id')) || null : undefined;
      const args = value === undefined ? ch : [value, ...ch];
      stmts.push(db.prepare(`UPDATE products SET ${set}, updated_at = datetime('now') WHERE id IN (${marks(ch.length)})`).bind(...args));
      if (action === 'availability') stmts.push(db.prepare(`UPDATE product_variants SET availability = ? WHERE product_id IN (${marks(ch.length)})`).bind(value, ...ch));
    }
    await db.batch(stmts);
    if (action === 'category') await refreshListings(db, c.get('settings'), { ids });
    back.set('n', 'bulk');
  }
  back.set('count', String(ids.length));
  return c.redirect(`/admin/products?${back}`);
});

function groupBy<T extends { product_id: number }>(rows: T[]) {
  const m = new Map<number, T[]>();
  for (const r of rows) m.set(r.product_id, [...(m.get(r.product_id) ?? []), r]);
  return m;
}

admin.get('/products/export.csv', async (c) => {
  const db = c.env.DB;
  const origin = new URL(c.req.url).origin;
  const [products, images, variants] = await db.batch([
    db.prepare('SELECT p.*, c.name AS category_name, c.kind AS category_kind FROM products p LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.id'),
    db.prepare('SELECT * FROM product_images ORDER BY product_id, sort, id'),
    db.prepare('SELECT * FROM product_variants ORDER BY product_id, sort, id'),
  ]);
  const imgs = groupBy(images.results as ProductImage[]);
  const vars = groupBy(variants.results as Variant[]);
  const s = c.get('settings');
  const rows = (products.results as ProductRow[]).map((p) => exportRow(origin, p, imgs.get(p.id) ?? [], vars.get(p.id) ?? [], kindOf(p, s.defaultKind), ui(s).lang));
  const date = new Date().toISOString().slice(0, 10);
  return c.body(toCsv([[...COLUMNS], ...rows]), 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="products-${date}.csv"`,
  });
});

admin.get('/products/template.csv', (c) =>
  c.body(
    toCsv([
      [...COLUMNS],
      ['', '', 'Speckled stoneware mug', 'A 350 ml mug with a speckled glaze.', 'Thrown by hand.\\nDishwasher safe.', 'Kitchen & dining', '18.00', '', 'in_stock', 'MUG-001', 'no', 'yes', 'Material: Stoneware | Capacity: 350 ml', 'https://example.com/photos/mug.jpg', '', '', ''],
      ['', '', 'Linen cushion cover', 'Washed linen with a hidden zip.', '', 'Textiles', '32.00', '', '', 'CUS-001', 'yes', 'yes', 'Material: Linen', '', 'Size', 'Colour', '40 × 40 cm / Sand; 32.00; in_stock; CUS-40-S | 50 × 50 cm / Sand; 38.00; in_stock; CUS-50-S | 50 × 50 cm / Ink; 38.00; low_stock; CUS-50-I'],
    ]),
    200,
    { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="product-import-template.csv"' },
  ),
);

/* ---------------- Import: upload -> preview -> apply in steps ---------------- */

const MAX_IMPORT_ROWS = 2000;
// Each request stays well inside the Workers Free limit of 50 database/storage calls.
const STEP_BUDGET = 40;

async function lookupExisting(db: D1Database, rows: string[][], header: string[]) {
  const idCol = header.indexOf('id');
  const slugCol = header.indexOf('slug');
  const ids = [...new Set(rows.map((r) => Number(r[idCol])).filter((n) => idCol >= 0 && n > 0))];
  const slugs = [...new Set(rows.map((r) => (slugCol >= 0 ? (r[slugCol] ?? '').trim().toLowerCase() : '')).filter(Boolean))];
  const found: ProductRow[] = [];
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < ids.length; i += 90) stmts.push(db.prepare(`SELECT * FROM products WHERE id IN (${ids.slice(i, i + 90).map(() => '?').join(',')})`).bind(...ids.slice(i, i + 90)));
  for (let i = 0; i < slugs.length; i += 90) stmts.push(db.prepare(`SELECT * FROM products WHERE slug IN (${slugs.slice(i, i + 90).map(() => '?').join(',')})`).bind(...slugs.slice(i, i + 90)));
  if (stmts.length) for (const r of await db.batch(stmts)) found.push(...(r.results as ProductRow[]));
  return { byId: new Map(found.map((p) => [String(p.id), p])), bySlug: new Map(found.map((p) => [p.slug.toLowerCase(), p])) };
}

async function planFor(db: D1Database, t: T, csv: string, from = 0, to = Infinity, defaultKind = 'general', country = 'MY', home?: Pick<Settings, 'seo'>) {
  const rows = parseCsv(csv);
  if (rows.length - 1 > MAX_IMPORT_ROWS) return { fatal: t('The file has {n} rows. Import at most {max} at a time; split larger sheets into several files.', { n: rows.length - 1, max: MAX_IMPORT_ROWS }), plan: [] as PlannedRow[], total: 0 };
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const body = rows.slice(1);
  const slice = body.slice(from, to);
  const [existing, categories] = await Promise.all([lookupExisting(db, slice, header), listCategories(db, false)]);
  const res = planImport([rows[0] ?? [], ...slice], existing.byId, existing.bySlug, categories, t, defaultKind, country, home);
  res.plan.forEach((p) => (p.line += from));
  return { fatal: res.fatal, plan: res.plan, total: body.length };
}

admin.get('/import', (c) => c.html(<ImportPage s={c.get('settings')} />));

admin.post('/import', async (c) => {
  const s = c.get('settings');
  const t = tr(s);
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File) || file.size === 0) return c.html(<ImportPage s={s} error={t('Choose a CSV file to import.')} />, 400);
  if (file.size > 5 * 1024 * 1024) return c.html(<ImportPage s={s} error={t('The file is larger than 5 MB. Split it into smaller files.')} />, 400);
  const text = await file.text();
  const { fatal, plan, total } = await planFor(c.env.DB, t, text, 0, Infinity, c.get('settings').defaultKind, c.get('settings').seo.country, c.get('settings'));
  if (fatal) return c.html(<ImportPage s={s} error={fatal} />, 400);
  const token = crypto.randomUUID();
  await c.env.MEDIA.put(`imports/${token}.csv`, text, { httpMetadata: { contentType: 'text/csv' } });
  return c.html(<ImportPreview s={s} token={token} fileName={file.name} plan={plan} total={total} />);
});

async function ensureCategory(db: D1Database, name: string, cache: Map<string, number>) {
  const k = name.toLowerCase();
  if (cache.has(k)) return cache.get(k)!;
  const hit = await db.prepare('SELECT id FROM categories WHERE lower(name) = ?').bind(k).first<{ id: number }>();
  if (hit) return cache.set(k, hit.id).get(k)!;
  const max = await db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM categories').first<{ m: number }>();
  const r = await db.prepare('INSERT INTO categories (name, slug, sort) VALUES (?, ?, ?)').bind(name, await categorySlug(db, name), (max?.m ?? 0) + 1).run();
  return cache.set(k, r.meta.last_row_id as number).get(k)!;
}

/** Applies a product's photo list from the sheet: keeps known photos, downloads new web addresses. */
async function syncImages(env: Env, t: T, blocked: boolean, origin: string, productId: number, title: string, refs: string[], budget: { left: number }, warnings: string[]) {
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
    if (budget.left < 3) { warnings.push(t('“{title}”: stopped downloading photos to stay within limits. Run the same file again to fetch the rest.', { title })); break; }
    if (blocked) { warnings.push(t('“{title}”: photo skipped, because new photos are paused near the free storage limit.', { title })); break; }
    try {
      budget.left -= 2;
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

admin.post('/import/apply', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const t = tr(s);
  const origin = new URL(c.req.url).origin;
  const body = (await c.req.json().catch(() => ({}))) as { token?: string; offset?: number };
  const token = String(body.token ?? '');
  if (!/^[0-9a-f-]{36}$/.test(token)) return c.json({ error: t('This import has expired. Upload the file again.') }, 400);
  const obj = await c.env.MEDIA.get(`imports/${token}.csv`);
  if (!obj) return c.json({ error: t('This import has expired. Upload the file again.') }, 400);
  const csv = await obj.text();
  const offset = Math.max(0, Number(body.offset) || 0);
  const budget = { left: STEP_BUDGET - 4 };
  // Plan a generous slice; stop early when the call budget runs low.
  const { plan, total } = await planFor(db, t, csv, offset, offset + 25, c.get('settings').defaultKind, c.get('settings').seo.country, c.get('settings'));
  const out = { created: 0, updated: 0, failed: 0, errors: [] as { line: number; message: string }[], warnings: [] as string[] };
  const cats = new Map<string, number>();
  const saved: number[] = [];
  let processed = 0;
  for (const row of plan) {
    const cost = 6 + (row.images ? 2 + row.images.length * 2 : 0);
    if (processed > 0 && budget.left < cost) break;
    processed++;
    if (row.action === 'error' || !row.input) {
      out.failed++;
      out.errors.push({ line: row.line, message: row.errors.join(' ') });
      continue;
    }
    try {
      const input: ProductInput = { ...row.input };
      if (row.categoryName) { input.category_id = await ensureCategory(db, row.categoryName, cats); budget.left -= 3; }
      if (row.targetId) {
        const current = await productVariants(db, row.targetId);
        budget.left--;
        if (!row.variantsGiven) input.variants = current.map((v) => ({ ...v }));
        else {
          // Keep ids and photo links of options that are still there, so shared ?v= links keep working.
          const byKey = new Map(current.map((v) => [`${v.option1}\u0000${v.option2}`.toLowerCase(), v]));
          input.variants = input.variants.map((v) => {
            const old = byKey.get(`${v.option1}\u0000${v.option2}`.toLowerCase());
            return old ? { ...v, id: old.id, image_id: old.image_id, compare_cents: old.compare_cents } : v;
          });
        }
      }
      const id = await upsertProduct(db, input, row.targetId);
      const pf = row.privateFields;
      if (pf.lowest_cents !== undefined) await db.prepare('UPDATE products SET lowest_cents = ? WHERE id = ?').bind(pf.lowest_cents, id).run();
      if (pf.private_note !== undefined) await db.prepare('UPDATE products SET private_note = ? WHERE id = ?').bind(pf.private_note, id).run();
      await refreshListings(db, s, { ids: [id] });
      saved.push(id);
      budget.left -= 6;
      if (row.images) await syncImages(c.env, t, !!uploadsBlocked(s.admin?.usage, s.usageGuard), origin, id, input.title, row.images, budget, out.warnings);
      row.targetId ? out.updated++ : out.created++;
    } catch (e) {
      out.failed++;
      out.errors.push({ line: row.line, message: e instanceof UserError ? e.say(t) : e instanceof Error ? e.message : t('Could not save this row.') });
    }
  }
  announce(c, await slugsOf(db, saved));
  const next = offset + processed;
  if (next >= total) {
    await c.env.MEDIA.delete(`imports/${token}.csv`);
    const user = c.get('user');
    await logActivity(db, user.support ? 'support' : 'owner', 'import', `${total} rows${user.support ? ` · ${user.support}` : ''}`).run();
  }
  await syncStorePlaceText(db, storePlaceText(s));
  return c.json({ ...out, next: next >= total ? null : next, done: Math.min(next, total), total });
});

/* ------------------------------------------------------------------ */
/* Product form                                                        */
/* ------------------------------------------------------------------ */

admin.get('/products/new', async (c) => {
  const categories = await listCategories(c.env.DB, false);
  const s = c.get('settings');
  return c.html(<ProductForm s={s} p={null} images={[]} variants={[]} categories={categories} towns={await usedTowns(c.env.DB)} uploadsBlocked={!!uploadsBlocked(s.admin?.usage, s.usageGuard)} />);
});

function readVariants(body: Record<string, unknown>): VariantInput[] {
  const col = (k: string) => asArray(body[k] as string | string[] | undefined).map((v) => String(v ?? ''));
  const ids = col('v_id'), o1 = col('v_opt1'), o2 = col('v_opt2'), price = col('v_price'), sku = col('v_sku'), avail = col('v_avail'), img = col('v_image');
  return o1.map((_, i) => ({
    id: Number(ids[i]) || null,
    option1: o1[i] ?? '',
    option2: o2[i] ?? '',
    price_cents: parseMoney(price[i]),
    compare_cents: null,
    sku: sku[i] ?? '',
    availability: avail[i] ?? 'in_stock',
    image_id: Number(img[i]) || null,
  }));
}

/** Web addresses of listings, for telling search engines what changed. */
async function slugsOf(db: D1Database, ids: number[]) {
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += 90) {
    const ch = ids.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT slug FROM products WHERE id IN (${ch.map(() => '?').join(',')})`).bind(...ch).all<{ slug: string }>();
    out.push(...results.map((r) => r.slug));
  }
  return out;
}

/** Tells IndexNow search engines about changed or removed listings, after the response (see lib/aiseo.ts). */
function announce(c: C, slugs: string[]) {
  const s = c.get('settings');
  if (!s.seo.indexNow || !slugs.length) return;
  const origin = c.env.PUBLIC_HOST ? `https://${c.env.PUBLIC_HOST}` : new URL(c.req.url).origin;
  const other = s.languageSwitch ? (s.language === 'en' ? 'ms' : 'en') : null;
  const paths = slugs.flatMap((slug) => [`/p/${slug}`, ...(other ? [`/${other}/p/${slug}`] : [])]);
  c.executionCtx.waitUntil(
    (async () => {
      let cur = s;
      if (!/^[a-f0-9]{32}$/.test(cur.seo.indexNowKey)) {
        // The first announcement creates the key the search engines check at /<key>.txt.
        cur = await getSettings(c.env.DB);
        cur.seo.indexNowKey = newIndexNowKey();
        await saveSettings(c.env.DB, cur);
      }
      await pingIndexNow(cur, origin, paths);
    })().catch((e) => console.error('IndexNow failed', e)),
  );
}

async function saveProduct(c: C, id: number | null) {
  const env = c.env;
  const db = env.DB;
  const body = await c.req.parseBody({ all: true });
  const str = (k: string, max = 20_000) => String(asArray(body[k] as string | string[])[0] ?? '').trim().slice(0, max);
  const title = str('title', 160);
  const categories = await listCategories(db, false);
  const variants = readVariants(body);
  // Template 1.8: a salesperson cannot show, hide or feature a listing, nor change the owner-only fields.
  const member = c.get('user').member;
  const existing0 = id ? await getProductById(db, id) : null;
  if (member && existing0 && !(existing0.published || member.perms.hidden || existing0.added_by === member.id)) return c.notFound();
  const fail = async (msg: string) => {
    const p = id ? await getProductById(db, id) : null;
    const images = id ? await productImages(db, id) : [];
    return c.html(
      <ProductForm
        s={c.get('settings')}
        p={{ ...(p ?? {}), title, summary: str('summary'), description: str('description'), option1_name: str('option1_name'), option2_name: str('option2_name'), specs: JSON.stringify(parseSpecLines(str('specs'))), faqs: JSON.stringify(parseFaqText(str('faqs'))), kind: str('kind') }}
        images={images}
        variants={variants.map((v, i) => ({ ...v, id: v.id ?? 0, product_id: id ?? 0, compare_cents: null, image_id: v.image_id ?? null, sort: i }))}
        categories={categories}
        uploadsBlocked={!!uploadsBlocked(c.get('settings').admin?.usage, c.get('settings').usageGuard)}
        error={msg}
      />,
      400,
    );
  };
  const t = tr(c.get('settings'));
  if (!title) return fail(t('Give the {one} a name.', words(c.get('settings'))));
  const categoryId = Number(str('category_id')) || null;
  const s = c.get('settings');
  // The detail fields of the listing's type. Values of a type it no longer has become specifications.
  const kindChoice = isKind(str('kind')) ? str('kind') : '';
  const kind = kindOf({ kind: kindChoice, category_kind: categories.find((x) => x.id === categoryId)?.kind }, s.defaultKind);
  const attrs: Record<string, string> = {};
  for (const f of kind.fields) {
    const v = str(`attr_${kind.id}_${f.key}`, 300);
    if (v) attrs[f.key] = v;
  }
  // Where it is (template 1.11). A town with "Same as the store" means the store's state.
  const mapRaw = str('map_url', 600);
  const map_url = cleanMapUrl(mapRaw);
  if (mapRaw && !map_url) return fail(t('Use a map link that starts with https://'));
  const inMy = s.seo.country === 'MY';
  const town = str('town', 60);
  let state = inMy ? stateCode(str('state', 10)) : '';
  if (inMy && !state && town) state = stateCode(s.seo.region);
  const location = { state, town, address: str('address', 200), map_url };
  let specs = parseSpecLines(str('specs'));
  if (id) {
    const before = await getProductById(db, id);
    if (before) {
      const oldKind = kindOf(before, s.defaultKind);
      for (const [k, v] of Object.entries(parseAttrs(before.attrs))) {
        if (oldKind.id !== kind.id && !kind.fields.some((f) => f.key === k)) specs = [...specs, [oldKind.fields.find((f) => f.key === k)?.label[ui(s).lang] ?? k, v]];
      }
    }
  }

  // Upload new photos first so a bad file doesn't leave a half-saved product.
  const newKeys: string[] = [];
  try {
    if (hasFiles(body.images)) assertUploadsAllowed(c);
    for (const f of asArray(body.images as File | File[])) {
      const key = await putImage(env, f, 'products');
      if (key) newKeys.push(key);
    }
  } catch (e) {
    for (const k of newKeys) await deleteImage(env, k);
    if (e instanceof UserError) return fail(e.say(t));
    throw e;
  }

  id = await upsertProduct(
    db,
    {
      title,
      slug: str('slug', 80),
      summary: str('summary', 240),
      description: str('description'),
      price_cents: parseMoney(str('price')),
      compare_cents: parseMoney(str('compare')),
      category_id: categories.some((x) => x.id === categoryId) ? categoryId : null,
      sku: str('sku', 60),
      availability: str('availability'),
      featured: member ? !!existing0?.featured : !!str('featured'),
      published: member ? !!existing0?.published : !!str('published'),
      specs,
      kind: kindChoice,
      attrs,
      faqs: parseFaqText(str('faqs', 20_000)),
      option1_name: str('option1_name', 40),
      option2_name: str('option2_name', 40),
      variants,
      location,
    },
    id,
  );
  if (member) {
    if (!existing0) await db.prepare('UPDATE products SET added_by = ? WHERE id = ?').bind(member.id, id).run();
  } else {
    await db.prepare('UPDATE products SET lowest_cents = ?, private_note = ? WHERE id = ?').bind(parseMoney(str('lowest_price')), str('private_note', 2000), id).run();
  }
  await refreshListings(db, s, { ids: [id] });
  await syncStorePlaceText(db, storePlaceText(s));

  // Remove photos the admin ticked.
  const existing = await productImages(db, id);
  const remove = new Set(asArray(body.remove_image as string | string[]).map((v) => Number(v)));
  const removed = existing.filter((i) => remove.has(i.id));
  if (removed.length) {
    await db.batch(removed.map((img) => db.prepare('DELETE FROM product_images WHERE id = ?').bind(img.id)));
    await deleteUnusedImages(env, removed.map((img) => img.key));
  }
  if (newKeys.length) {
    await db.batch(newKeys.map((k, i) => db.prepare('INSERT INTO product_images (product_id, key, alt, sort) VALUES (?, ?, ?, ?)').bind(id, k, title, 1000 + i)));
  }
  // Re-number, putting the chosen main photo first.
  const cover = Number(str('cover')) || null;
  const imgs = await productImages(db, id);
  imgs.sort((a, b) => (a.id === cover ? -1 : b.id === cover ? 1 : 0));
  if (imgs.length) await db.batch(imgs.map((img, i) => db.prepare('UPDATE product_images SET sort = ? WHERE id = ?').bind(i, img.id)));

  announce(c, await slugsOf(db, [id]));
  return c.redirect(`/admin/products/${id}?n=${c.req.path.endsWith('/new') ? 'created' : 'saved'}`);
}

admin.post('/products/new', (c) => saveProduct(c, null));

admin.get('/products/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const p = await getProductById(c.env.DB, id);
  if (!p) return c.redirect('/admin/products');
  const member = c.get('user').member;
  if (member && !(p.published || member.perms.hidden || p.added_by === member.id)) return c.notFound();
  const [images, variants, categories, enquiries] = await Promise.all([
    productImages(c.env.DB, id),
    productVariants(c.env.DB, id),
    listCategories(c.env.DB, false),
    productEnquiryStats(c.env.DB, id),
  ]);
  const s = c.get('settings');
  return c.html(<ProductForm s={s} p={p} images={images} variants={variants} categories={categories} enquiries={enquiries} towns={await usedTowns(c.env.DB)} uploadsBlocked={!!uploadsBlocked(s.admin?.usage, s.usageGuard)} notice={notice(c)} />);
});
admin.post('/products/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  if (!(await getProductById(c.env.DB, id))) return c.redirect('/admin/products');
  return saveProduct(c, id);
});
admin.post('/products/:id{[0-9]+}/delete', async (c) => {
  const id = Number(c.req.param('id'));
  const keys = (await productImages(c.env.DB, id)).map((img) => img.key);
  announce(c, await slugsOf(c.env.DB, [id]));
  await c.env.DB.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
  await deleteUnusedImages(c.env, keys);
  return c.redirect('/admin/products?n=deleted');
});

/** Copies a listing into a hidden draft: same details, options and photos (the photo files are shared, not copied). */
admin.post('/products/:id{[0-9]+}/duplicate', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const p = await getProductById(db, id);
  if (!p) return c.redirect('/admin/products');
  const [images, variants] = await Promise.all([productImages(db, id), productVariants(db, id)]);
  const t = tr(c.get('settings'));
  const title = t('{title} (copy)', { title: p.title }).slice(0, 160);
  const newId = await upsertProduct(
    db,
    {
      title,
      summary: p.summary,
      description: p.description,
      price_cents: p.price_cents,
      compare_cents: p.compare_cents,
      category_id: p.category_id,
      sku: '',
      availability: p.availability,
      featured: false,
      published: false,
      specs: parseSpecs(p.specs),
      kind: p.kind,
      attrs: parseAttrs(p.attrs),
      faqs: parseFaqs(p.faqs),
      option1_name: p.option1_name,
      option2_name: p.option2_name,
      variants: variants.map((v) => ({ option1: v.option1, option2: v.option2, price_cents: v.price_cents, compare_cents: v.compare_cents, sku: '', availability: v.availability })),
      location: { state: p.state, town: p.town, address: p.address, map_url: p.map_url },
    },
    null,
  );
  await refreshListings(db, c.get('settings'), { ids: [newId] });
  if (images.length) {
    await db.batch(images.map((img) => db.prepare('INSERT INTO product_images (product_id, key, alt, sort, source_url) VALUES (?, ?, ?, ?, ?)').bind(newId, img.key, title, img.sort, img.source_url ?? '')));
    // Options pointing at a photo point at the copy's photo in the same position.
    const linked = variants.filter((v) => v.image_id);
    if (linked.length) {
      const [newImages, newVariants] = await Promise.all([productImages(db, newId), productVariants(db, newId)]);
      const pos = new Map(images.map((img, i) => [img.id, i]));
      await db.batch(
        linked.map((v) => {
          const target = newVariants.find((nv) => nv.option1 === v.option1 && nv.option2 === v.option2);
          const img = newImages[pos.get(v.image_id!) ?? -1];
          return db.prepare('UPDATE product_variants SET image_id = ? WHERE id = ?').bind(img?.id ?? null, target?.id ?? -1);
        }),
      );
    }
  }
  return c.redirect(`/admin/products/${newId}?n=duplicated`);
});

/* ------------------------------------------------------------------ */
/* Categories                                                          */
/* ------------------------------------------------------------------ */

admin.get('/categories', async (c) => {
  return c.html(<CategoriesPage s={c.get('settings')} categories={await listCategories(c.env.DB, false)} notice={notice(c)} />);
});
async function categorySlug(db: D1Database, name: string, exceptId?: number) {
  const base = slugify(name);
  for (let i = 1; i < 100; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const hit = await db.prepare('SELECT id FROM categories WHERE slug = ?').bind(slug).first<{ id: number }>();
    if (!hit || hit.id === exceptId) return slug;
  }
  return `${base}-${Date.now()}`;
}
admin.post('/categories', async (c) => {
  const body = await c.req.parseBody();
  const name = String(body.name ?? '').trim().slice(0, 60);
  if (!name) return c.redirect('/admin/categories');
  const kind = isKind(body.kind) ? body.kind : '';
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM categories').first<{ m: number }>();
  await c.env.DB.prepare('INSERT INTO categories (name, slug, sort, kind) VALUES (?, ?, ?, ?)').bind(name, await categorySlug(c.env.DB, name), (max?.m ?? 0) + 1, kind).run();
  return c.redirect('/admin/categories?n=cat_added');
});
admin.post('/categories/:id{[0-9]+}', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  const name = String(body.name ?? '').trim().slice(0, 60);
  if (name) {
    await c.env.DB.prepare('UPDATE categories SET name = ?, slug = ?, sort = ?, kind = ?, description = ? WHERE id = ?')
      .bind(name, await categorySlug(c.env.DB, name, id), clampInt(String(body.sort ?? ''), -9999, 9999, 0), isKind(body.kind) ? body.kind : '', String(body.description ?? '').trim().slice(0, 1000), id)
      .run();
    await refreshListings(c.env.DB, c.get('settings'), { categoryId: id });
  }
  return c.redirect('/admin/categories?n=cat_saved');
});
admin.post('/categories/:id{[0-9]+}/delete', async (c) => {
  const id = Number(c.req.param('id'));
  const { results: moved } = await c.env.DB.prepare('SELECT id FROM products WHERE category_id = ?').bind(id).all<{ id: number }>();
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE products SET category_id = NULL WHERE category_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id),
  ]);
  await refreshListings(c.env.DB, c.get('settings'), { ids: moved.map((r) => r.id) });
  return c.redirect('/admin/categories?n=cat_deleted');
});

/* ------------------------------------------------------------------ */
/* Settings and account                                                */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Search & AI                                                         */
/* ------------------------------------------------------------------ */

admin.get('/seo', async (c) => {
  const s = c.get('settings');
  const stats = await c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
       SUM(length(summary) >= 40) AS summary,
       SUM(attrs NOT IN ('', '{}')) AS details,
       SUM(faqs NOT IN ('', '[]')) AS faqs,
       SUM((SELECT COUNT(*) FROM product_images i WHERE i.product_id = p.id) >= 3) AS photos
     FROM products p WHERE published = 1`,
  ).first<SeoStats>();
  const origin = c.env.PUBLIC_HOST ? `https://${c.env.PUBLIC_HOST}` : new URL(c.req.url).origin;
  const z = { total: 0, summary: 0, details: 0, faqs: 0, photos: 0 };
  const st = Object.fromEntries(Object.entries({ ...z, ...stats }).map(([k, v]) => [k, Number(v) || 0])) as SeoStats;
  return c.html(<SeoPage s={s} origin={origin} stats={st} notice={notice(c)} />);
});

/** "…/@6.1254,102.2381,17z", "?q=6.1254,102.2381" or "ll=…" in a map link. */
function coordsFromMap(url: string): [string, string] | null {
  const m = /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/.exec(url) ?? /[?&](?:q|ll|query|destination)=(-?\d{1,2}\.\d+)(?:,|%2C)\s*(-?\d{1,3}\.\d+)/i.exec(url) ?? /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/.exec(url);
  return m ? [m[1], m[2]] : null;
}

admin.post('/seo', async (c) => {
  const prev = c.get('settings');
  const body = await c.req.parseBody();
  const str = (k: string, max = 200) => String(body[k] ?? '').trim().slice(0, max);
  const coord = (k: string, limit: number) => {
    const v = str(k, 20).replace(',', '.');
    const n = Number(v);
    return v && Number.isFinite(n) && Math.abs(n) <= limit ? String(n) : '';
  };
  let lat = coord('lat', 90);
  let lng = coord('lng', 180);
  if (!lat || !lng) [lat, lng] = coordsFromMap(prev.mapUrl) ?? ['', ''];
  const hours = Object.fromEntries(
    DAYS.map((d) => {
      const state = str(`h_${d}`);
      const open = str(`h_${d}_open`, 5);
      const close = str(`h_${d}_close`, 5);
      return [d, state === 'closed' ? 'closed' : state === 'open' && /^\d\d:\d\d$/.test(open) && /^\d\d:\d\d$/.test(close) ? `${open}-${close}` : ''];
    }),
  ) as Seo['hours'];
  const next: Settings = {
    ...prev,
    secondary: { ...prev.secondary, faq: 'faq_secondary' in body ? str('faq_secondary', 8000) : prev.secondary.faq },
    seo: normalizeSeo(
      {
        ...prev.seo,
        businessType: BUSINESS_TYPES.some(([v]) => v === str('businessType')) ? str('businessType') : '',
        street: str('street'), city: str('city', 80), region: str('region', 80), postcode: str('postcode', 12),
        country: /^[A-Z]{2}$/.test(str('country')) ? str('country') : prev.seo.country,
        lat, lng,
        areaServed: str('areaServed'),
        hours,
        faq: str('faq', 8000).replace(/\r\n/g, '\n'),
        ai: str('ai') as Seo['ai'],
        indexNow: !!body.indexNow,
        indexNowKey: /^[a-f0-9]{32}$/.test(prev.seo.indexNowKey) ? prev.seo.indexNowKey : newIndexNowKey(),
        google: str('google', 100).replace(/^.*content="([^"]+)".*$/s, '$1'),
        bing: str('bing', 100).replace(/^.*content="([^"]+)".*$/s, '$1'),
        distanceUnit: str('distanceUnit') === 'mi' ? 'mi' : 'km',
        areaUnit: str('areaUnit') === 'm2' ? 'm2' : 'sqft',
      },
      prev.locale,
    ),
  };
  if (next.secondary.faq) next.secondary.faq = next.secondary.faq.replace(/\r\n/g, '\n');
  await saveSettings(c.env.DB, next);
  // The store's place may have changed: listings at the store follow it (search words, filters).
  await syncStorePlaceText(c.env.DB, storePlaceText(next));
  return c.redirect('/admin/seo?n=seo');
});

admin.get('/settings', (c) => c.html(<SettingsPage s={c.get('settings')} notice={notice(c)} />));
/** Item words and availability labels. A newly picked preset wins (so it also works without JavaScript); otherwise the fields are used. */
type WordingSettings = Pick<Settings, 'itemSingular' | 'itemPlural' | 'availabilityLabels' | 'itemSingularMs' | 'itemPluralMs' | 'availabilityLabelsMs'>;

function wordingFrom(str: (k: string, max?: number) => string, prev: Settings): WordingSettings {
  const preset = WORDING_PRESETS.find((p) => p.id === str('wordingPreset'));
  if (preset && preset.id !== matchingPreset(prev)) {
    return {
      itemSingular: preset.wording.itemSingular, itemPlural: preset.wording.itemPlural, availabilityLabels: { ...preset.wording.availabilityLabels },
      itemSingularMs: preset.ms.itemSingular, itemPluralMs: preset.ms.itemPlural, availabilityLabelsMs: { ...preset.ms.availabilityLabels },
    };
  }
  const word = (k: string, fallback: string) => str(k, 30).replace(/\s+/g, ' ').toLowerCase() || fallback;
  const labels = (field: string, old: Settings['availabilityLabels'], dflt: Settings['availabilityLabels']) =>
    Object.fromEntries(AVAILABILITY_KEYS.map((k) => [k, str(`${field}_${k}`, 40) || old[k] || dflt[k]])) as Settings['availabilityLabels'];
  return {
    itemSingular: word('itemSingular', prev.itemSingular || DEFAULT_WORDING.itemSingular),
    itemPlural: word('itemPlural', prev.itemPlural || DEFAULT_WORDING.itemPlural),
    availabilityLabels: labels('avail', prev.availabilityLabels, DEFAULT_WORDING.availabilityLabels),
    itemSingularMs: word('itemSingularMs', prev.itemSingularMs || DEFAULT_WORDING_MS.itemSingular),
    itemPluralMs: word('itemPluralMs', prev.itemPluralMs || DEFAULT_WORDING_MS.itemPlural),
    availabilityLabelsMs: labels('availMs', prev.availabilityLabelsMs, DEFAULT_WORDING_MS.availabilityLabels),
  };
}

admin.post('/settings', async (c) => {
  const prev = c.get('settings');
  const body = await c.req.parseBody();
  const str = (k: string, max = 2000) => String(body[k] ?? '').trim().slice(0, max);
  const url = (k: string) => {
    const v = str(k, 500);
    return /^https?:\/\//i.test(v) ? v : '';
  };
  const next: Settings = {
    ...prev,
    storeName: str('storeName', 60) || prev.storeName,
    tagline: str('tagline', 120),
    heroTitle: str('heroTitle', 100),
    heroText: str('heroText', 300),
    about: str('about', 8000),
    ownerName: str('ownerName', 80),
    ownerRole: str('ownerRole', 60),
    since: str('since', 20),
    address: str('address', 200),
    hours: str('hours', 300),
    mapUrl: url('mapUrl'),
    phone: str('phone', 30),
    whatsapp: str('whatsapp', 30),
    email: str('email', 120),
    contactMethods: { whatsapp: !!body.m_whatsapp, call: !!body.m_call, sms: !!body.m_sms, email: !!body.m_email },
    messageTemplate: str('messageTemplate', 500) || prev.messageTemplate,
    socials: { instagram: url('instagram'), facebook: url('facebook'), tiktok: url('tiktok'), website: url('website') },
    themeColor: isHexColor(str('themeColor')) ? str('themeColor').toUpperCase() : prev.themeColor,
    currency: /^[A-Za-z]{3}$/.test(str('currency')) ? str('currency').toUpperCase() : prev.currency,
    locale: str('locale', 10) || prev.locale,
    countryCode: /^\d{1,4}$/.test(str('countryCode')) ? str('countryCode') : prev.countryCode,
    ...wordingFrom(str, prev),
    language: isLang(str('language')) ? (str('language') as Settings['language']) : prev.language,
    adminLanguage: isLang(str('adminLanguage')) ? (str('adminLanguage') as Settings['adminLanguage']) : prev.adminLanguage,
    languageSwitch: !!body.languageSwitch,
    secondary: { tagline: str('sec_tagline', 120), heroTitle: str('sec_heroTitle', 100), heroText: str('sec_heroText', 300), about: str('sec_about', 8000), messageTemplate: str('sec_messageTemplate', 500), faq: prev.secondary.faq },
    defaultKind: isKind(str('defaultKind')) ? str('defaultKind') : prev.defaultKind,
    watermark: {
      enabled: !!body.wm_enabled,
      mode: str('wm_mode') === 'logo' ? 'logo' : 'text',
      position: (['br', 'bl', 'tr', 'tl', 'c'] as const).find((p) => p === str('wm_position')) ?? prev.watermark.position,
      text: str('wm_text', 60),
    },
  };
  // The page language follows the admin language just chosen.
  next.ui = { ...prev.ui!, lang: next.adminLanguage };
  try {
    if (body.remove_logo) {
      await Promise.all([deleteImage(c.env, prev.logoKey), deleteImage(c.env, prev.icon192Key), deleteImage(c.env, prev.icon512Key)]);
      next.logoKey = next.icon192Key = next.icon512Key = '';
    }
    if (hasFiles(body.logo)) assertUploadsAllowed(c);
    const logo = await putImage(c.env, body.logo, 'brand');
    if (logo) {
      await deleteImage(c.env, prev.logoKey);
      next.logoKey = logo;
      // App icons are rendered from the logo in the browser (see admin.js).
      const i192 = await putImage(c.env, body.icon192, 'brand');
      const i512 = await putImage(c.env, body.icon512, 'brand');
      if (i192 && i512) {
        await Promise.all([deleteImage(c.env, prev.icon192Key), deleteImage(c.env, prev.icon512Key)]);
        next.icon192Key = i192;
        next.icon512Key = i512;
      }
    }
  } catch (e) {
    if (e instanceof UserError) return c.html(<SettingsPage s={next} error={e.say(tr(next))} />, 400);
    throw e;
  }
  await saveSettings(c.env.DB, next);
  if (next.defaultKind !== prev.defaultKind) await refreshListings(c.env.DB, next, { all: true });
  return c.redirect('/admin/settings?n=settings');
});

/* ------------------------------------------------------------------ */
/* Appearance                                                          */
/* ------------------------------------------------------------------ */

async function sampleSlug(db: D1Database) {
  return (await db.prepare('SELECT slug FROM products WHERE published = 1 ORDER BY featured DESC, updated_at DESC LIMIT 1').first<{ slug: string }>())?.slug;
}

admin.get('/appearance', async (c) => {
  const s = c.get('settings');
  return c.html(<AppearancePage s={s} sampleSlug={await sampleSlug(c.env.DB)} uploadsBlocked={!!uploadsBlocked(s.admin?.usage, s.usageGuard)} notice={notice(c)} />);
});

admin.post('/appearance', async (c) => {
  const prev = c.get('settings');
  const body = await c.req.parseBody({ all: true });
  const one = (k: string) => String(asArray(body[k] as string | string[])[0] ?? '');
  const on = new Set(asArray(body.sec_on as string | string[]).map(String));
  const next: Settings = {
    ...prev,
    themeColor: isHexColor(one('themeColor')) ? one('themeColor').toUpperCase() : prev.themeColor,
    appearance: normalizeAppearance({
      font: one('font'),
      shape: one('shape'),
      background: one('background'),
      cols: one('cols'),
      colsMobile: one('colsMobile'),
      card: one('card'),
      photo: one('photo'),
      hero: one('hero'),
      bannerKey: prev.appearance.bannerKey,
      chips: !!one('chips'),
      sections: asArray(body.sec as string | string[]).map((id) => ({ id: String(id), on: on.has(String(id)) })),
    }),
  };
  try {
    if (one('remove_banner')) {
      await deleteImage(c.env, prev.appearance.bannerKey);
      next.appearance.bannerKey = '';
    }
    const file = asArray(body.banner as File | File[])[0];
    if (hasFiles(file)) {
      assertUploadsAllowed(c);
      const key = await putImage(c.env, file, 'brand');
      if (key) {
        if (next.appearance.bannerKey) await deleteImage(c.env, next.appearance.bannerKey);
        next.appearance.bannerKey = key;
      }
    }
  } catch (e) {
    if (e instanceof UserError) return c.html(<AppearancePage s={next} sampleSlug={await sampleSlug(c.env.DB)} error={e.say(tr(next))} />, 400);
    throw e;
  }
  await saveSettings(c.env.DB, next);
  return c.redirect('/admin/appearance?n=look');
});

/* ------------------------------------------------------------------ */
/* Texts: the seller's own wording for store texts                     */
/* ------------------------------------------------------------------ */

function textFilters(c: C): TextFilters {
  return { q: (c.req.query('q') ?? '').trim().slice(0, 80), area: c.req.query('area') ?? '', changed: c.req.query('changed') === '1', page: clampInt(c.req.query('page'), 1, 99, 1) };
}

admin.get('/texts', (c) => c.html(<TextsPage s={c.get('settings')} filters={textFilters(c)} notice={notice(c)} />));

admin.post('/texts', async (c) => {
  const prev = c.get('settings');
  const t = tr(prev);
  const body = await c.req.parseBody({ all: true });
  const texts = { en: { ...(prev.texts.en ?? {}) }, ms: { ...(prev.texts.ms ?? {}) } };
  const problems: string[] = [];
  for (const raw of asArray(body.i as string | string[])) {
    const entry = STORE_TEXTS[Number(raw)];
    if (!entry) continue;
    const allowed = new Set(placeholders(entry.text).map((p) => p.toLowerCase()));
    for (const lang of storeLangs(prev)) {
      const v = String(asArray(body[`${lang}_${raw}`] as string | string[])[0] ?? '').trim().slice(0, 400);
      const own = texts[lang];
      if (!v || v === defaultText(lang, entry.text)) {
        delete own[entry.text];
        continue;
      }
      const unknown = placeholders(v).filter((p) => !allowed.has(p.toLowerCase()));
      if (unknown.length) {
        problems.push(t('“{text}” has {unknown}, which this text cannot fill in.', { text: v, unknown: unknown.map((u) => `{${u}}`).join(', ') }));
        continue;
      }
      own[entry.text] = v;
    }
  }
  const next: Settings = { ...prev, texts };
  await saveSettings(c.env.DB, next);
  const back = String(asArray(body.back as string | string[])[0] ?? '');
  const to = back.startsWith('/admin/texts') ? back : '/admin/texts';
  if (problems.length) {
    const u = new URL(to, 'http://x');
    return c.html(<TextsPage s={next} filters={{ q: u.searchParams.get('q') ?? '', area: u.searchParams.get('area') ?? '', changed: u.searchParams.get('changed') === '1', page: Number(u.searchParams.get('page')) || 1 }} error={[t('The other texts were saved. These were not:'), ...problems].join(' ')} />, 400);
  }
  return c.redirect(`${to}${to.includes('?') ? '&' : '?'}n=texts`);
});

admin.post('/texts/reset', async (c) => {
  const prev = c.get('settings');
  await saveSettings(c.env.DB, { ...prev, texts: { en: {}, ms: {} } });
  return c.redirect('/admin/texts?n=texts');
});

const accountPage = async (c: C, extra: { notice?: string; error?: string } = {}) =>
  <AccountPage s={c.get('settings')} email={c.get('user').email} activity={await recentActivity(c.env.DB, 25)} hub={!!(c.env.HUB_URL && c.env.HUB_SECRET)} {...extra} />;
admin.get('/account', async (c) => c.html(await accountPage(c, { notice: notice(c) })));
admin.post('/account/support', async (c) => {
  const body = await c.req.parseBody();
  const s = c.get('settings');
  const on = !!body.supportAccess;
  await saveSettings(c.env.DB, { ...s, supportAccess: on });
  // Turning it off also ends any support session that is signed in now.
  if (!on) await c.env.DB.batch([c.env.DB.prepare("DELETE FROM sessions WHERE support <> ''"), c.env.DB.prepare("DELETE FROM login_tokens WHERE kind = 'support'")]);
  return c.redirect(`/admin/account?n=support_${on ? 'on' : 'off'}`);
});
admin.post('/account', async (c) => {
  const body = await c.req.parseBody();
  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT password_hash FROM admin_users WHERE id = ?').bind(user.id).first<{ password_hash: string }>();
  const s = c.get('settings');
  if (!row || !(await verifyPassword(String(body.current ?? ''), row.password_hash))) {
    return c.html(await accountPage(c, { error: tr(s)("Your current password is not correct.") }), 400);
  }
  const pw = String(body.password ?? '');
  if (pw.length < 8) return c.html(await accountPage(c, { error: tr(s)("Choose a new password of at least 8 characters.") }), 400);
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').bind(await hashPassword(pw), user.id),
    c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
  ]);
  await createSession(c, user.id, user.support);
  return c.redirect('/admin/account?n=password');
});


/* ------------------------------------------------------------------ */
/* Enquiry inbox                                                       */
/* ------------------------------------------------------------------ */

function inboxFilters(q: Record<string, string | undefined>, member?: Member): InboxFilters {
  const status = q.status === 'new' || q.status === 'done' ? q.status : '';
  const method = ['whatsapp', 'call', 'sms', 'email'].includes(q.method ?? '') ? q.method! : '';
  const days = [0, 7, 30, 90].includes(Number(q.days)) && q.days !== undefined && q.days !== '' ? Number(q.days) : 30;
  // A salesperson who may see only their own leads always gets their own.
  const asked = Math.floor(Number(q.rep));
  const rep = member && member.perms.leads === 'own' ? member.id : asked === -1 || asked > 0 ? asked : 0;
  return { status, method, productId: Number(q.product) || null, days, rep };
}
const safeBack = (v: unknown) => {
  const b = String(v ?? '');
  return b.startsWith('/admin/enquiries') && !b.startsWith('//') ? b : '/admin/enquiries';
};
const withNotice = (url: string, n: string, extra = '') => {
  const [path, hash = ''] = url.split('#');
  return `${path}${path.includes('?') ? '&' : '?'}n=${n}${extra}${hash ? `#${hash}` : ''}`;
};

admin.get('/enquiries', async (c) => {
  const url = new URL(c.req.url);
  const f = inboxFilters(c.req.query(), c.get('user').member);
  const page = clampInt(c.req.query('page'), 1, 10_000, 1);
  const [result, product, members] = await Promise.all([
    listInbox(c.env.DB, f, page),
    f.productId ? getProductById(c.env.DB, f.productId) : Promise.resolve(null),
    c.get('settings').admin?.team ? listMembers(c.env.DB) : Promise.resolve([]),
  ]);
  return c.html(<InboxPage s={c.get('settings')} url={url} filters={f} result={result} productTitle={product?.title} notice={notice(c)} members={members.map((m) => ({ id: m.id, name: m.name }))} />);
});

admin.get('/enquiries/export.csv', async (c) => {
  const s = c.get('settings');
  const t = tr(s);
  const rows = await exportInbox(c.env.DB, inboxFilters(c.req.query()));
  const origin = new URL(c.req.url).origin;
  const csv = toCsv([
    [t('Time (UTC)'), t('Method'), t('Title'), t('Option'), t('Link'), t('Visitor'), t('Language'), t('Status'), t('Note'), t('Salesperson')],
    ...rows.map((r) => [
      r.created_at, r.method, r.title ?? '', [r.option1, r.option2].filter(Boolean).join(' / '), r.slug ? `${origin}/p/${r.slug}` : '',
      r.visitor.slice(0, 4).toUpperCase(), r.lang, r.status === 'new' ? t('New') : t('Handled'), r.note, r.team_member_name,
    ]),
  ]);
  return c.body(csv, 200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="enquiries-${new Date().toISOString().slice(0, 10)}.csv"`,
  });
});

admin.post('/enquiries/done-all', async (c) => {
  const body = await c.req.parseBody();
  const f = inboxFilters({ method: String(body.method ?? ''), product: String(body.product ?? ''), days: String(body.days ?? ''), rep: String(body.rep ?? '') });
  const n = await markAllDone(c.env.DB, f);
  return c.redirect(withNotice(safeBack(body.back), 'enq_done', `&count=${n}`));
});

admin.post('/enquiries/:id{[0-9]+}', async (c) => {
  const body = await c.req.parseBody();
  const status = body.status === 'new' || body.status === 'done' ? body.status : undefined;
  const note = body.note !== undefined ? String(body.note).trim() : undefined;
  const id = Number(c.req.param('id'));
  const member = c.get('user').member;
  if (member && member.perms.leads === 'own') {
    const row = await c.env.DB.prepare('SELECT team_member_id FROM enquiries WHERE id = ?').bind(id).first<{ team_member_id: number | null }>();
    if (row?.team_member_id !== member.id) return c.text(tr(c.get('settings'))('Only the owner of the store can do this.'), 403);
  }
  await updateEnquiry(c.env.DB, id, { status, note });
  return c.redirect(withNotice(safeBack(body.back), 'enq_saved'));
});

/* ------------------------------------------------------------------ */
/* Salespeople: their overview and the stock (template 1.8)            */
/* ------------------------------------------------------------------ */

async function salesHome(c: C, m: Member) {
  const db = c.env.DB;
  const leadWhere = m.perms.leads === 'all' ? '' : 'AND team_member_id = ?';
  const leadArgs = m.perms.leads === 'all' ? [] : [m.id];
  const [newest, leads, reviews] = await Promise.all([
    listProducts(db, { page: 1, pageSize: 6, includeUnpublished: true, visibleTo: { memberId: m.id, hidden: m.perms.hidden }, sort: 'newest' }),
    m.perms.leads === 'none'
      ? Promise.resolve(null)
      : db.prepare(`SELECT COUNT(*) AS week, COALESCE(SUM(status = 'new'), 0) AS fresh FROM enquiries WHERE created_at >= datetime('now', '-7 days') ${leadWhere}`).bind(...leadArgs).first<{ week: number; fresh: number }>(),
    // Reviews (1.9): only what buyers can see, so nothing tells them what the owner hid.
    // Only while the site shows reviews: the panel lists what is on the site.
    reviewsPublic(c.env, c.get('settings')) ? publicReviews(db, { team: true, memberId: m.id, perPage: 3 }) : Promise.resolve(null),
  ]);
  return c.html(<SalesHome s={c.get('settings')} origin={storeOrigin(c)} m={m} leads={leads} newest={newest.items} reviews={reviews} />);
}

const stockMember = (c: C) => c.get('user').member!;

admin.get('/stock', async (c) => {
  const m = stockMember(c);
  const url = new URL(c.req.url);
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  const categoryId = Number(c.req.query('category')) || null;
  const page = clampInt(c.req.query('page'), 1, 10_000, 1);
  const [result, categories] = await Promise.all([
    listProducts(c.env.DB, { q, categoryId, page, pageSize: 30, includeUnpublished: true, visibleTo: { memberId: m.id, hidden: m.perms.hidden } }),
    listCategories(c.env.DB, false),
  ]);
  return c.html(<StockPage s={c.get('settings')} origin={storeOrigin(c)} m={m} items={result.items} total={result.total} page={result.page} pages={result.pages} q={q} categoryId={categoryId} categories={categories} url={url} />);
});

admin.get('/stock/:id{[0-9]+}', async (c) => {
  const m = stockMember(c);
  const p = await getProductById(c.env.DB, Number(c.req.param('id')));
  if (!p || !(p.published || m.perms.hidden || p.added_by === m.id)) return c.notFound();
  const images = await productImages(c.env.DB, p.id);
  return c.html(<StockView s={c.get('settings')} origin={storeOrigin(c)} m={m} p={p} images={images} />);
});

/* ------------------------------------------------------------------ */
/* Free-tier usage                                                     */
/* ------------------------------------------------------------------ */

admin.get('/usage', (c) => {
  const s = c.get('settings');
  return c.html(<UsagePage s={s} usage={s.admin?.usage ?? null} hasToken={!!(c.env.CF_ANALYTICS_TOKEN && c.env.CF_ACCOUNT_ID)} hasAccountId={!!c.env.CF_ACCOUNT_ID} notice={notice(c)} />);
});
admin.post('/usage', async (c) => {
  const body = await c.req.parseBody();
  const s = c.get('settings');
  await saveSettings(c.env.DB, { ...s, usageGuard: !!body.usageGuard });
  return c.redirect('/admin/usage?n=guard');
});
admin.post('/usage/check', async (c) => {
  const s = c.get('settings');
  const last = s.admin?.usage?.checkedAt ? Date.parse(s.admin.usage.checkedAt) : 0;
  // At most once a minute: each check lists the bucket.
  if (Date.now() - last > 60_000) await refreshUsage(c.env);
  return c.redirect('/admin/usage?n=checked');
});

// The owner's Sales team page (template 1.8), behind the same sign-in and access checks.
admin.route('/team', team);
// The owner's Reviews page (template 1.9).
admin.route('/reviews', reviews);
