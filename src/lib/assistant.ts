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

/** Daily clean-up: counters older than two days. */
export async function pruneCounts(db: D1Database) {
  await db.prepare('DELETE FROM assistant_counts WHERE window < ?').bind(day(new Date(Date.now() - 2 * 86400_000))).run();
}
