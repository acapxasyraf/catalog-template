import { Hono, type Context } from 'hono';
import { newToken, sha256 } from '../lib/auth';
import { logActivity } from '../lib/activity';
import { revokeGrants } from '../lib/assistant';
import { tr } from '../lib/i18n';
import { deleteImage, putImage, UserError } from '../lib/media';
import { activeCount, listMembers, memberById, normalizePerms, teamOn, uniqueCode, type Member, type Perms } from '../lib/team';
import type { AppEnv } from '../lib/types';
import { intlNumber } from '../lib/util';
import { TeamPage, type NewLink, type TeamDraft } from '../views/admin/team';
import { storeOrigin } from './hub';

/** The owner's Sales team page (template 1.8). Mounted at /admin/team, after the admin's sign-in and access checks. */
export const team = new Hono<AppEnv>();
type C = Context<AppEnv>;

const LINK_HOURS = 24;

team.use('*', async (c, next) => {
  if (!teamOn(c.env, c.get('settings'))) return c.redirect('/admin');
  await next();
});

/** A one-time link that sets the salesperson's password and signs them in (the reset page). */
async function passwordLink(c: C, userId: number): Promise<string> {
  const db = c.env.DB;
  const token = newToken();
  const id = await sha256(token);
  await db.batch([
    db.prepare("DELETE FROM login_tokens WHERE kind = 'reset' AND user_id = ?").bind(userId),
    db.prepare("INSERT INTO login_tokens (id, user_id, kind, created_by, expires_at) VALUES (?, ?, 'reset', 'owner', ?)").bind(id, userId, Math.floor(Date.now() / 1000) + LINK_HOURS * 3600),
    db.prepare('UPDATE admin_users SET reset_asked_at = NULL WHERE id = ?').bind(userId),
  ]);
  return `${storeOrigin(c)}/admin/reset?token=${token}`;
}

async function leadCounts(db: D1Database): Promise<Record<number, number>> {
  const { results } = await db
    .prepare("SELECT team_member_id AS id, COUNT(*) AS n FROM enquiries WHERE team_member_id IS NOT NULL AND created_at >= datetime('now', '-7 days') GROUP BY team_member_id")
    .all<{ id: number; n: number }>();
  return Object.fromEntries(results.map((r) => [r.id, r.n]));
}

async function render(c: C, extra: { newLink?: NewLink; notice?: string; error?: string; draft?: TeamDraft } = {}, status: 200 | 400 | 409 = 200) {
  const [members, leads] = await Promise.all([listMembers(c.env.DB), leadCounts(c.env.DB)]);
  return c.html(<TeamPage s={c.get('settings')} origin={storeOrigin(c)} members={members} leads={leads} {...extra} />, status);
}

const str = (v: unknown, max: number) => String(Array.isArray(v) ? v[0] ?? '' : v ?? '').trim().slice(0, max);

function readForm(body: Record<string, unknown>): TeamDraft {
  const perms: Perms = normalizePerms({
    hidden: body.perm_hidden === '1',
    lowest: body.perm_lowest === '1',
    notes: body.perm_notes === '1',
    edit: body.perm_edit === '1',
    assistant: body.perm_assistant === '1',
    leads: str(body.perm_leads, 8),
  });
  return { name: str(body.name, 60), email: str(body.email, 120).toLowerCase(), whatsapp: str(body.whatsapp, 30), phone: str(body.phone, 30), perms };
}

/** Problems with what was typed, in the admin's language; null when it can be saved. */
function check(c: C, d: TeamDraft): string | null {
  const t = tr(c.get('settings'));
  if (!d.name) return t('Enter their name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return t('Enter a valid login email.');
  if (intlNumber(d.whatsapp, c.get('settings').countryCode).length < 8) return t('Enter their WhatsApp number, for example 012-345 6789.');
  return null;
}

const full = async (c: C) => {
  const max = c.get('settings').features.team.max;
  return max != null && (await activeCount(c.env.DB)) >= max;
};
const fullMessage = (c: C) => tr(c.get('settings'))('Your plan allows {max} salespeople. Switch someone off, or ask the person who looks after your store for more.', { max: c.get('settings').features.team.max ?? 0 });

team.get('/', async (c) => {
  const t = tr(c.get('settings'));
  const n = c.req.query('n');
  const notice = n === 'added' ? t('Salesperson added.') : n === 'saved' ? t('Changes saved.') : n === 'off' ? t('Switched off. They are signed out and their link goes to your own number.') : n === 'on' ? t('Switched on.') : n === 'removed' ? t('Removed.') : undefined;
  return render(c, { notice });
});

team.post('/', async (c) => {
  const db = c.env.DB;
  const body = await c.req.parseBody();
  const d = readForm(body);
  const problem = check(c, d) ?? ((await full(c)) ? fullMessage(c) : null);
  if (problem) return render(c, { error: problem, draft: d }, 400);
  if (await db.prepare('SELECT 1 FROM admin_users WHERE email = ?').bind(d.email).first()) {
    return render(c, { error: tr(c.get('settings'))('That email already has a login for this store.'), draft: d }, 409);
  }
  let photo = '';
  try {
    photo = (await putImage(c.env, body.photo, 'team')) ?? '';
  } catch (e) {
    if (e instanceof UserError) return render(c, { error: e.say(tr(c.get('settings'))), draft: d }, 400);
    throw e;
  }
  // No password yet: the account can only be opened with the link below.
  const user = await db.prepare("INSERT INTO admin_users (email, password_hash, role) VALUES (?, ?, 'sales')").bind(d.email, "none").run();
  const userId = user.meta.last_row_id as number;
  const code = await uniqueCode(db, d.name);
  await db.batch([
    db.prepare('INSERT INTO team_members (user_id, name, email, whatsapp, phone, photo, code, perms) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(userId, d.name, d.email, d.whatsapp, d.phone, photo, code, JSON.stringify(d.perms)),
    logActivity(db, 'owner', 'team_added', d.name),
  ]);
  const member = (await db.prepare('SELECT id FROM team_members WHERE user_id = ?').bind(userId).first<{ id: number }>())!;
  const url = await passwordLink(c, userId);
  return render(c, { newLink: { member: (await memberById(db, member.id))!, url }, notice: tr(c.get('settings'))('Salesperson added.') });
});

/** The member being changed; removed members (no account) cannot be changed. */
async function current(c: C): Promise<Member | null> {
  const m = await memberById(c.env.DB, Number(c.req.param('id')));
  return m && m.userId != null ? m : null;
}

team.post('/:id{[0-9]+}', async (c) => {
  const db = c.env.DB;
  const m = await current(c);
  if (!m) return c.notFound();
  const body = await c.req.parseBody();
  const d = readForm(body);
  const problem = check(c, d);
  if (problem) return render(c, { error: problem }, 400);
  if (d.email !== m.email && (await db.prepare('SELECT 1 FROM admin_users WHERE email = ? AND id <> ?').bind(d.email, m.userId).first())) {
    return render(c, { error: tr(c.get('settings'))('That email already has a login for this store.') }, 409);
  }
  let photo = m.photo;
  try {
    const uploaded = await putImage(c.env, body.photo, 'team');
    if (uploaded || body.remove_photo === '1') {
      await deleteImage(c.env, m.photo);
      photo = uploaded ?? '';
    }
  } catch (e) {
    if (e instanceof UserError) return render(c, { error: e.say(tr(c.get('settings'))) }, 400);
    throw e;
  }
  await db.batch([
    db.prepare('UPDATE team_members SET name = ?, email = ?, whatsapp = ?, phone = ?, photo = ?, perms = ? WHERE id = ?').bind(d.name, d.email, d.whatsapp, d.phone, photo, JSON.stringify(d.perms), m.id),
    db.prepare('UPDATE admin_users SET email = ? WHERE id = ?').bind(d.email, m.userId),
    logActivity(db, 'owner', 'team_changed', d.name),
  ]);
  // Without the AI permission, their AI app connections end at once (template 1.12).
  if (!d.perms.assistant) await revokeGrants(c.env, { userId: m.userId! });
  return c.redirect('/admin/team?n=saved');
});

team.post('/:id{[0-9]+}/link', async (c) => {
  const m = await current(c);
  if (!m) return c.notFound();
  const url = await passwordLink(c, m.userId!);
  await logActivity(c.env.DB, 'owner', 'team_link', m.name).run();
  return render(c, { newLink: { member: m, url } });
});

team.post('/:id{[0-9]+}/active', async (c) => {
  const db = c.env.DB;
  const m = await current(c);
  if (!m) return c.notFound();
  const on = (await c.req.parseBody()).active === '1';
  if (on && !m.active && (await full(c))) return render(c, { error: fullMessage(c) }, 409);
  await db.batch([
    db.prepare('UPDATE team_members SET active = ? WHERE id = ?').bind(on ? 1 : 0, m.id),
    ...(on ? [] : [db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(m.userId)]),
    logActivity(db, 'owner', on ? 'team_on' : 'team_off', m.name),
  ]);
  if (!on) await revokeGrants(c.env, { userId: m.userId! });
  return c.redirect(`/admin/team?n=${on ? 'on' : 'off'}`);
});

/** The login goes; the member row stays (without an account) so past leads keep the name. */
team.post('/:id{[0-9]+}/remove', async (c) => {
  const db = c.env.DB;
  const m = await current(c);
  if (!m) return c.notFound();
  await deleteImage(c.env, m.photo);
  await revokeGrants(c.env, { userId: m.userId! });
  await db.batch([
    db.prepare("UPDATE team_members SET user_id = NULL, active = 0, photo = '' WHERE id = ?").bind(m.id),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(m.userId),
    db.prepare('DELETE FROM login_tokens WHERE user_id = ?').bind(m.userId),
    db.prepare('UPDATE products SET added_by = NULL WHERE added_by = ?').bind(m.id),
    db.prepare("DELETE FROM admin_users WHERE id = ? AND role = 'sales'").bind(m.userId),
    logActivity(db, 'owner', 'team_removed', m.name),
  ]);
  return c.redirect('/admin/team?n=removed');
});
