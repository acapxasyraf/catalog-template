import { getOAuthApi, type OAuthHelpers, type OAuthProviderOptions } from '@cloudflare/workers-oauth-provider';
import type { Env, Settings } from './types';

/**
 * AI assistant through MCP (template 1.12). An AI app (Claude, ChatGPT…) connects to
 * https://<store>/mcp, signs in with the store's own admin login, and works on listings through the
 * tools in src/lib/mcp.ts. The OAuth library keeps its tokens in KV (OAUTH_KV); connections are
 * also listed in D1 (assistant_grants) so the admin can show and end them.
 *
 * Built for Cloudflare's free plan: everything is closed (404, nothing written) unless the hub
 * switched the feature on; access tokens last a day; limits are counted in D1, not KV.
 */

/** The feature works while the hub switched it on, the store is connected to the hub, and the KV binding exists. */
export const assistantOn = (env: Pick<Env, 'HUB_SECRET' | 'OAUTH_KV'>, s: Pick<Settings, 'features'>) =>
  !!env.HUB_SECRET && !!env.OAUTH_KV && s.features.assistant.on;

/** Switched on by the hub, but the store was deployed without its KV namespace: the admin says why it is unavailable. */
export const assistantMissingKv = (env: Pick<Env, 'HUB_SECRET' | 'OAUTH_KV'>, s: Pick<Settings, 'features'>) =>
  !!env.HUB_SECRET && !env.OAUTH_KV && s.features.assistant.on;

/** Addresses the assistant uses: closed (404) while the feature is off. */
export const isAssistantPath = (path: string) =>
  path === '/mcp' || path.startsWith('/mcp/') || path === '/authorize' || path.startsWith('/oauth/') || path === '/register' || path.startsWith('/.well-known/oauth-');

export const ACCESS_TTL = 24 * 3600; // a day: fewer refreshes, fewer KV writes
export const REFRESH_TTL = 30 * 86400;
export const SCOPE = 'listings';

/**
 * The OAuth library's settings, shared by the Worker (src/index.tsx) and oauthApi() below. The
 * library needs the address of the thing it protects, so settings are per address (origin) the
 * store is reached at (its own domain, or workers.dev).
 */
export function oauthOptions(origin: string, handlers: Pick<OAuthProviderOptions<Env>, 'apiHandler' | 'defaultHandler'>): OAuthProviderOptions<Env> {
  return {
    apiRoute: '/mcp',
    ...handlers,
    resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: 'Catalogger' },
    requiredScopes: [SCOPE],
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/register',
    accessTokenTTL: ACCESS_TTL,
    refreshTokenTTL: REFRESH_TTL,
    scopesSupported: [SCOPE],
  } as OAuthProviderOptions<Env>;
}

const notUsed = { fetch: () => new Response(null, { status: 404 }) };

/**
 * The OAuth library's helpers outside its own requests (admin pages, hub calls), e.g. to end a
 * connection. The address only fills the library's settings; ending a grant does not depend on it.
 */
export function oauthApi(env: Env): OAuthHelpers | null {
  if (!env.OAUTH_KV) return null;
  const origin = env.PUBLIC_HOST ? `https://${env.PUBLIC_HOST}` : 'http://localhost';
  return env.OAUTH_PROVIDER ?? getOAuthApi(oauthOptions(origin, { apiHandler: notUsed, defaultHandler: notUsed }), env);
}

/**
 * Adds one to a counter and says whether it is still within the limit. A counter is a key (what is
 * counted, e.g. "register" or "calls:<grant>") and a window (e.g. the day "2026-12-15" or the minute).
 */
export async function bump(db: D1Database, key: string, window: string, limit: number, by = 1): Promise<boolean> {
  const row = await db
    .prepare('INSERT INTO assistant_counts (key, window, n) VALUES (?, ?, ?) ON CONFLICT(key, window) DO UPDATE SET n = n + excluded.n RETURNING n')
    .bind(key, window, by)
    .first<{ n: number }>();
  return (row?.n ?? by) <= limit;
}

/** The current count without adding to it. */
export async function counted(db: D1Database, key: string, window: string): Promise<number> {
  return (await db.prepare('SELECT n FROM assistant_counts WHERE key = ? AND window = ?').bind(key, window).first<{ n: number }>())?.n ?? 0;
}

/** Windows: the UTC day, hour and minute of a time. */
export const day = (t = new Date()) => t.toISOString().slice(0, 10);
export const hour = (t = new Date()) => t.toISOString().slice(0, 13);
export const minute = (t = new Date()) => t.toISOString().slice(0, 16);

/** Daily clean-up: counters older than eight days (the hub's "calls this week" reads seven). */
export async function pruneCounts(db: D1Database) {
  await db.prepare('DELETE FROM assistant_counts WHERE window < ?').bind(day(new Date(Date.now() - 8 * 86400_000))).run();
}

/** A connection as the admin page lists it. */
export type Connection = { id: string; userId: number; client: string; createdAt: string; lastUsedAt: string | null; who: string; role: 'owner' | 'sales' };

/** Open connections: everyone's (the owner's view) or one person's. */
export async function listConnections(db: D1Database, userId?: number): Promise<Connection[]> {
  const { results } = await db
    .prepare(
      `SELECT g.id, g.user_id AS userId, g.client_name AS client, g.created_at AS createdAt, g.last_used_at AS lastUsedAt,
         COALESCE(m.name, '') AS who, u.role
       FROM assistant_grants g JOIN admin_users u ON u.id = g.user_id LEFT JOIN team_members m ON m.user_id = g.user_id
       WHERE g.revoked_at IS NULL ${userId ? 'AND g.user_id = ?' : ''}
       ORDER BY u.role = 'sales', who COLLATE NOCASE, g.created_at DESC`,
    )
    .bind(...(userId ? [userId] : []))
    .all<Connection>();
  return results;
}

/**
 * Ends connections: marked ended in D1 (every tool call checks this) and the OAuth library's tokens
 * deleted from KV. which: one connection, one person's, every salesperson's, or all. Answers how many.
 */
export async function revokeGrants(env: Env, which: { id: string } | { userId: number } | { sales: true } | { all: true }): Promise<number> {
  const db = env.DB;
  const [where, args]: [string, unknown[]] =
    'id' in which ? ['g.id = ?', [which.id]]
    : 'userId' in which ? ['g.user_id = ?', [which.userId]]
    : 'sales' in which ? ["g.user_id IN (SELECT id FROM admin_users WHERE role = 'sales')", []]
    : ['1 = 1', []];
  const { results } = await db.prepare(`SELECT g.id, g.grant_id, g.user_id FROM assistant_grants g WHERE g.revoked_at IS NULL AND ${where}`).bind(...args).all<{ id: string; grant_id: string; user_id: number }>();
  if (!results.length) return 0;
  await db.batch(results.map((r) => db.prepare("UPDATE assistant_grants SET revoked_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ?").bind(r.id)));
  const api = oauthApi(env);
  if (api) {
    for (const r of results) {
      if (r.grant_id) await api.revokeGrant(r.grant_id, String(r.user_id)).catch((e) => console.error('revoke grant', e));
    }
  }
  return results.length;
}

/** For the hub: open connections and tool calls over the last 7 days. */
export async function assistantStatus(db: D1Database) {
  const [g, c] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM assistant_grants WHERE revoked_at IS NULL'),
    db.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM assistant_counts WHERE key = 'calls-day' AND window >= ?").bind(day(new Date(Date.now() - 6 * 86400_000))),
  ]);
  return { grants: (g.results[0] as { n: number }).n, callsWeek: (c.results[0] as { n: number }).n };
}
