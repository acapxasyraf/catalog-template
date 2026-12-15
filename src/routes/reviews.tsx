import { Hono, type Context } from 'hono';
import { logActivity } from '../lib/activity';
import { cancelReviewLink, createReviewLink, listReviews, markSeen, normalizeReviewSettings, reviewOverview, reviewsOn, unusedLinks, type LinkRow, type LinkTarget, type ReviewFilter, type ReviewRow } from '../lib/reviews';
import { saveReviewSettings } from '../lib/settings';
import { msg, tr } from '../lib/i18n';
import type { AppEnv } from '../lib/types';
import { ReviewLinkPage, ReviewsAdminPage } from '../views/admin/reviews';
import { storeOrigin } from './hub';

/**
 * The owner's Reviews page (template 1.9). Mounted at /admin/reviews, after the admin's sign-in and
 * access checks; salespeople reach only POST /link (see salesAllowed).
 */
export const reviews = new Hono<AppEnv>();
type C = Context<AppEnv>;

reviews.use('*', async (c, next) => {
  if (!reviewsOn(c.env, c.get('settings'))) return c.redirect('/admin');
  await next();
});

const NOTICES: Record<string, string> = {
  saved: msg('Review settings saved.'),
  shown: msg('The review is on the site.'),
  hidden: msg('The review is hidden.'),
  deleted: msg('Review deleted.'),
  replied: msg('Reply saved.'),
  cancelled: msg('Link cancelled.'),
};

reviews.get('/', async (c) => {
  const db = c.env.DB;
  const s = c.get('settings');
  const t = tr(s);
  const url = new URL(c.req.url);
  const overview = await reviewOverview(db);
  const asked = c.req.query('f') as ReviewFilter | undefined;
  const filter: ReviewFilter = asked && ['waiting', 'shown', 'hidden', 'links'].includes(asked) ? asked : overview.waiting ? 'waiting' : 'shown';
  const page = Math.max(1, Math.floor(Number(c.req.query('page')) || 1));
  const [list, products] = await Promise.all([
    filter === 'links' ? unusedLinks(db, page) : listReviews(db, filter, page),
    db.prepare('SELECT id, title FROM products ORDER BY title COLLATE NOCASE LIMIT 1000').all<{ id: number; title: string }>().then((r) => r.results),
  ]);
  // What the owner sees now stops counting as new (after this page has shown them as new once).
  if (filter !== 'links') await markSeen(db, (list.items as ReviewRow[]).filter((x) => !x.seen_at).map((x) => x.id));
  const n = c.req.query('n') ?? '';
  return c.html(<ReviewsAdminPage s={s} v={{ filter, overview, items: filter === 'links' ? [] : (list.items as ReviewRow[]), total: list.total, page, links: filter === 'links' ? (list.items as LinkRow[]) : [], products, url }} notice={NOTICES[n] ? t(NOTICES[n]) : undefined} />);
});

reviews.post('/settings', async (c) => {
  const f = await c.req.parseBody();
  const r = normalizeReviewSettings({ show: f.show === '1', auto: f.auto === '1', average: f.average === '1', open: f.open === '1' });
  await saveReviewSettings(c.env.DB, r);
  const on = (Object.keys(r) as (keyof typeof r)[]).filter((k) => r[k]).join(', ') || 'none';
  await logActivity(c.env.DB, actor(c), 'reviews_settings', on).run();
  return c.redirect('/admin/reviews?n=saved#review-settings');
});

const actor = (c: C) => (c.get('user').support ? 'support' : 'owner');
const back = (v: unknown, n: string) => `${backTo(v) || '/admin/reviews'}${backTo(v).includes('?') ? '&' : '?'}n=${n}`;

async function reviewById(c: C) {
  const id = Number(c.req.param('id'));
  return Number.isInteger(id) ? c.env.DB.prepare('SELECT id, rating, name FROM reviews WHERE id = ?').bind(id).first<{ id: number; rating: number; name: string }>() : null;
}

for (const [action, status, logged] of [['show', 'shown', 'review_shown'], ['hide', 'hidden', 'review_hidden']] as const) {
  reviews.post(`/:id{[0-9]+}/${action}`, async (c) => {
    const r = await reviewById(c);
    if (!r) return c.notFound();
    const db = c.env.DB;
    await db.batch([
      db.prepare("UPDATE reviews SET status = ?, seen_at = COALESCE(seen_at, strftime('%Y-%m-%dT%H:%M:%SZ', 'now')) WHERE id = ?").bind(status, r.id),
      logActivity(db, actor(c), logged, `★${r.rating} · ${r.name}`),
    ]);
    return c.redirect(back((await c.req.parseBody()).back, status));
  });
}

reviews.post('/:id{[0-9]+}/reply', async (c) => {
  const r = await reviewById(c);
  if (!r) return c.notFound();
  const f = await c.req.parseBody();
  const reply = (typeof f.reply === 'string' ? f.reply : '').replace(/\r\n/g, '\n').trim().slice(0, 1000);
  const db = c.env.DB;
  await db.batch([
    db.prepare("UPDATE reviews SET reply = ?, reply_at = CASE WHEN ? = '' THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%SZ', 'now') END WHERE id = ?").bind(reply, reply, r.id),
    logActivity(db, actor(c), 'review_replied', `${r.name}${reply ? '' : ' · removed'}`),
  ]);
  return c.redirect(back(f.back, 'replied'));
});

reviews.post('/:id{[0-9]+}/delete', async (c) => {
  const r = await reviewById(c);
  if (!r) return c.notFound();
  const db = c.env.DB;
  await db.batch([
    db.prepare('DELETE FROM reviews WHERE id = ?').bind(r.id),
    logActivity(db, actor(c), 'review_deleted', `★${r.rating} · ${r.name}`),
  ]);
  return c.redirect(back((await c.req.parseBody()).back, 'deleted'));
});

const num = (v: unknown) => (Number(v) > 0 ? Math.floor(Number(v)) : null);
const backTo = (v: unknown) => (typeof v === 'string' && /^\/admin(\/|$|\?|#)/.test(v) ? v : '');

/** Shows a new link once, with Copy and Send on WhatsApp. */
async function showLink(c: C, target: LinkTarget, back: string) {
  const db = c.env.DB;
  const user = c.get('user');
  const token = await createReviewLink(db, target, user.id);
  const product = target.productId ? await db.prepare('SELECT id, title FROM products WHERE id = ?').bind(target.productId).first<{ id: number; title: string }>() : null;
  const member = target.memberId ? await db.prepare('SELECT name FROM team_members WHERE id = ?').bind(target.memberId).first<{ name: string }>() : null;
  await logActivity(db, user.member ? 'sales' : user.support ? 'support' : 'owner', 'review_link', `${product?.title ?? 'store'}${user.member ? ` · ${user.member.name}` : ''}`).run();
  return c.html(<ReviewLinkPage s={c.get('settings')} url={`${storeOrigin(c)}/r/${token}`} product={product?.title ?? null} member={member?.name ?? null} back={back} />);
}

/** "Ask for a review" from an enquiry, a listing or the Reviews page. A salesperson's link is always theirs. */
reviews.post('/link', async (c) => {
  const db = c.env.DB;
  const f = await c.req.parseBody();
  const me = c.get('user').member;
  const enquiryId = num(f.enquiry);
  const enquiry = enquiryId
    ? await db.prepare('SELECT id, product_id, team_member_id FROM enquiries WHERE id = ?').bind(enquiryId).first<{ id: number; product_id: number | null; team_member_id: number | null }>()
    : null;
  // A salesperson may only ask buyers of leads they can see.
  if (enquiry && me && me.perms.leads !== 'all' && enquiry.team_member_id !== me.id) return c.text('Not found', 404);
  let productId = num(f.product) ?? enquiry?.product_id ?? null;
  if (productId) {
    const p = await db.prepare('SELECT published, added_by FROM products WHERE id = ?').bind(productId).first<{ published: number; added_by: number | null }>();
    // A salesperson without hidden listings asks only about listings they can see (as on Stock).
    if (p && me && !me.perms.hidden && !p.published && p.added_by !== me.id) return c.text('Not found', 404);
    if (!p) productId = null;
  }
  const memberId = me ? me.id : (enquiry?.team_member_id ?? null);
  return showLink(c, { productId, enquiryId: enquiry?.id ?? null, memberId }, backTo(f.back));
});

/** Unused links cannot be shown again (only their hash is kept): make a new one, cancelling the old. */
reviews.post('/links/:id/renew', async (c) => {
  const target = await cancelReviewLink(c.env.DB, c.req.param('id'));
  if (!target) return c.redirect('/admin/reviews?f=links');
  return showLink(c, target, '/admin/reviews?f=links');
});

reviews.post('/links/:id/cancel', async (c) => {
  await cancelReviewLink(c.env.DB, c.req.param('id'));
  return c.redirect('/admin/reviews?f=links&n=cancelled');
});
