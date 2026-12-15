import { Hono, type Context } from 'hono';
import { AuthorizationError, authorizationErrorRedirect, type AuthRequest, type ClientInfo } from '@cloudflare/workers-oauth-provider';
import { currentUser, newToken, sameOrigin } from '../lib/auth';
import { logActivity } from '../lib/activity';
import { assistantOn, SCOPE } from '../lib/assistant';
import { tr } from '../lib/i18n';
import { memberByUser, teamOn, type Member } from '../lib/team';
import type { AppEnv } from '../lib/types';
import { ConsentError, ConsentPage } from '../views/admin/consent';

/**
 * AI assistant (template 1.12): /authorize, where an AI app sends the person to sign in with their
 * store login and approve the connection. The OAuth library (src/index.tsx) passes this address to
 * the app with its helpers in env.OAUTH_PROVIDER; it answers 404 while the feature is off.
 */
export const authorize = new Hono<AppEnv>();
type C = Context<AppEnv>;

authorize.use('*', sameOrigin);
authorize.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY'); // the approval page is never shown inside another site
  c.header('Content-Security-Policy', "frame-ancestors 'none'");
});

type Ready = { req: AuthRequest; client: ClientInfo; user: { id: number; email: string; role: 'owner' | 'sales' }; member: Member | null };

/** Checks the request and the person. Answers what to show instead, or what the approval needs. */
async function prepare(c: C): Promise<Response | Ready> {
  const s = c.get('settings');
  const t = tr(s);
  const api = c.env.OAUTH_PROVIDER;
  if (!assistantOn(c.env, s) || !api) return c.notFound() as Response;
  const invalid = () => c.html(<ConsentError s={s} text={t('This connection request is not valid. Start again from your AI app.')} />, 400);
  let req: AuthRequest;
  try {
    req = await api.parseAuthRequest(c.req.raw);
  } catch (e) {
    // Problems the app should hear about go back to it; an unknown app or return address stays here.
    if (e instanceof AuthorizationError && e.redirectTo) return c.redirect(e.redirectTo, 302);
    return invalid();
  }
  const client = await api.lookupClient(req.clientId);
  if (!client) return invalid();
  const user = await currentUser(c);
  if (!user) {
    const here = new URL(c.req.url);
    return c.redirect(`/admin/login?next=${encodeURIComponent(here.pathname + here.search)}`, 302);
  }
  const app = appName(client);
  if (user.support) {
    return c.html(<ConsentPage s={s} app={app} who={user.email} refusal={t('A support sign-in cannot connect an AI app. The person connecting signs in with their own login.')} />, 403);
  }
  let member: Member | null = null;
  if (user.role === 'sales') {
    member = await memberByUser(c.env.DB, user.id);
    if (!teamOn(c.env, s) || !member || !member.active || !member.perms.assistant) {
      return c.html(<ConsentPage s={s} app={app} who={user.email} refusal={t('Ask the owner of the store to allow you to connect an AI assistant (Sales team page).')} />, 403);
    }
  }
  return { req, client, user: { id: user.id, email: user.email, role: user.role === 'sales' ? 'sales' : 'owner' }, member };
}

/** Web addresses of the AI apps people usually connect; anything else gets a warning on the approval page. */
const KNOWN_RETURN = ['claude.ai', 'claude.com', 'chatgpt.com', 'chat.openai.com'];

/** Where the app sends the person back to (anyone can register an app and call it "Claude"). */
function returnTo(uri: string) {
  try {
    const u = new URL(uri);
    return { host: u.host, known: u.protocol === 'https:' && KNOWN_RETURN.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) };
  } catch {
    return { host: uri.slice(0, 80), known: false };
  }
}

/** The app's own name, kept short; apps that give none are "AI app". */
const appName = (client: ClientInfo) => (client.clientName ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'AI app';

authorize.get('/', async (c) => {
  const r = await prepare(c);
  if (r instanceof Response) return r;
  const back = returnTo(r.req.redirectUri);
  return c.html(<ConsentPage s={c.get('settings')} app={appName(r.client)} who={r.user.email} returnHost={back.host} knownReturn={back.known} />);
});

authorize.post('/', async (c) => {
  const r = await prepare(c);
  if (r instanceof Response) return r;
  const body = await c.req.parseBody();
  if (body.action !== 'allow') return c.redirect(authorizationErrorRedirect(r.req, 'access_denied'), 302);
  const db = c.env.DB;
  const app = appName(r.client);
  const id = newToken().slice(0, 22);
  const { redirectTo } = await c.env.OAUTH_PROVIDER!.completeAuthorization({
    request: r.req,
    userId: String(r.user.id),
    scope: [SCOPE],
    props: { gid: id, userId: r.user.id, role: r.user.role },
    metadata: { client: app, gid: id },
  });
  // The library's grant id is the middle part of the code it sends back ("user:grant:secret").
  const grantId = new URL(redirectTo).searchParams.get('code')?.split(':')[1] ?? '';
  await db.batch([
    // The library ends this person's earlier grant for the same app; its row ends with it.
    db.prepare("UPDATE assistant_grants SET revoked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL").bind(r.user.id, r.req.clientId),
    db.prepare('INSERT INTO assistant_grants (id, grant_id, user_id, client_id, client_name) VALUES (?, ?, ?, ?, ?)').bind(id, grantId, r.user.id, r.req.clientId, app),
    logActivity(db, r.member ? 'sales' : 'owner', 'assistant_connected', r.member ? `${app} · ${r.member.name}` : app),
  ]);
  return c.redirect(redirectTo, 302);
});
