import { Hono, type Context } from 'hono';
import { logActivity } from '../lib/activity';
import { assistantMissingKv, assistantOn, listConnections, revokeGrants } from '../lib/assistant';
import { tr } from '../lib/i18n';
import type { AppEnv } from '../lib/types';
import { AssistantPage } from '../views/admin/assistant';
import { storeOrigin } from './hub';

/**
 * The admin's AI assistant page (template 1.12), mounted at /admin/assistant after the admin's sign-in
 * and access checks. Salespeople reach it only with the owner's permission (lib/team.ts salesAllowed).
 */
export const assistantAdmin = new Hono<AppEnv>();
type C = Context<AppEnv>;

assistantAdmin.use('*', async (c, next) => {
  const member = c.get('user').member;
  // Switched on but deployed without its storage: the owner sees why, not a missing page.
  if (!member && assistantMissingKv(c.env, c.get('settings'))) {
    if (c.req.method !== 'GET') return c.redirect('/admin/assistant');
    return c.html(<AssistantPage s={c.get('settings')} address="" connections={[]} owner missingKv />);
  }
  if (!assistantOn(c.env, c.get('settings')) || (member && !member.perms.assistant)) return c.redirect('/admin');
  await next();
});

/** Whose connections this person sees: the owner everyone's, a salesperson their own. */
const scope = (c: C) => (c.get('user').member ? c.get('user').id : undefined);

assistantAdmin.get('/', async (c) => {
  const t = tr(c.get('settings'));
  const notice = c.req.query('n') === 'disconnected' ? t('Disconnected. That app can no longer reach your store.') : undefined;
  const connections = await listConnections(c.env.DB, scope(c));
  return c.html(<AssistantPage s={c.get('settings')} address={`${storeOrigin(c)}/mcp`} connections={connections} owner={!c.get('user').member} notice={notice} />);
});

assistantAdmin.post('/:id{[A-Za-z0-9_-]{1,40}}/disconnect', async (c) => {
  const id = c.req.param('id');
  const mine = scope(c);
  const conn = (await listConnections(c.env.DB, mine)).find((x) => x.id === id);
  if (!conn) return c.notFound();
  await revokeGrants(c.env, { id });
  const member = c.get('user').member;
  const by = c.get('user').support ? 'support' : member ? 'sales' : 'owner';
  await logActivity(c.env.DB, by, 'assistant_disconnected', `${conn.client} · ${conn.role === 'owner' ? 'Owner' : conn.who}`).run();
  return c.redirect('/admin/assistant?n=disconnected');
});
