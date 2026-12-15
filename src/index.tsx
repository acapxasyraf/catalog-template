import { placeOf } from './lib/location';
import { multiPlaceCached } from './lib/products';
import { Hono } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { REP_COOKIE, REP_DAYS, activeRep } from './lib/team';
import { isLang, splitLangPrefix, tr } from './lib/i18n';
import { getSettings } from './lib/settings';
import type { AppEnv } from './lib/types';
import { admin } from './routes/admin';
import { api } from './routes/api';
import { hub } from './routes/hub';
import { runDaily } from './lib/daily';
import { countView, shouldCount } from './lib/visits';
import { site } from './routes/site';
import { MessagePage } from './views/site/about';
import { reviewSummary, reviewsPublic } from './lib/reviews';
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { assistantOn, bump, day, hour, isAssistantPath, oauthOptions } from './lib/assistant';
import { authorize } from './routes/authorize';
import { mcpHandler } from './lib/mcp';

const app = new Hono<AppEnv>();

// With a custom domain, send workers.dev visitors there so links and search results use one address.
app.use('*', async (c, next) => {
  const host = new URL(c.req.url).hostname;
  if (c.env.PUBLIC_HOST && host !== c.env.PUBLIC_HOST && host.endsWith('.workers.dev') && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const to = new URL(c.req.url);
    to.hostname = c.env.PUBLIC_HOST;
    return c.redirect(to.toString(), 301);
  }
  await next();
});

// Load store settings for pages, with the page's language. Image routes skip the database read.
app.use('*', async (c, next) => {
  const path = c.req.path;
  if (!path.startsWith('/media/') && !path.startsWith('/ph/')) {
    const s = await getSettings(c.env.DB);
    const asked = c.req.header(LANG_HEADER);
    // The AI assistant's sign-in page (/authorize) is an admin page.
    const sitePage = !path.startsWith('/admin') && !path.startsWith('/api') && path !== '/authorize';
    // /ms/… for the main language, a switched-off second language, or a prefixed admin address: drop the prefix.
    if (isLang(asked) && (asked === s.language || !s.languageSwitch || !sitePage) && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
      const to = new URL(c.req.url);
      return c.redirect(to.pathname + to.search, 301);
    }
    const lang = !sitePage ? s.adminLanguage : isLang(asked) ? asked : s.language;
    const url = new URL(c.req.url);
    s.ui = {
      lang,
      main: s.language,
      base: sitePage && lang !== s.language ? `/${lang}` : '',
      path: url.pathname + url.search,
      other: s.languageSwitch ? (s.language === 'en' ? 'ms' : 'en') : null,
      site: sitePage,
    };
    c.set('settings', s);
    // Sales team (template 1.8): ?s=<code> remembers the salesperson for 30 days, then the clean address loads.
    if (sitePage && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
      const code = url.searchParams.get('s');
      if (code !== null) {
        const rep = await activeRep(c.env, s, code);
        if (rep) setCookie(c, REP_COOKIE, rep.code, { path: '/', maxAge: REP_DAYS * 86400, sameSite: 'Lax', httpOnly: true, secure: url.protocol === 'https:' });
        url.searchParams.delete('s');
        return c.redirect(s.ui.base + url.pathname + url.search, 302);
      }
      s.ui.rep = await activeRep(c.env, s, getCookie(c, REP_COOKIE));
      // Reviews (template 1.9): the footer, home and about pages show the shown count and average.
      if (reviewsPublic(c.env, s)) s.ui.reviews = { ...(await reviewSummary(c.env.DB)), open: s.reviews.open };
      // Listing location (template 1.11): towns on cards and place filters only when listings are in several places.
      if (!/\.(xml|txt|md|json|csv|webmanifest)$/.test(path) && !path.startsWith('/feeds/')) {
        const home = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
        s.ui.multiPlace = await multiPlaceCached(c.env.DB, { state: home?.state ?? '', town: home?.town ?? '' });
      }
    }
    await next();
    // Visit counts for store pages (see src/lib/visits.ts); after the response, so pages never wait for it.
    if (sitePage && shouldCount(c.req.raw, c.res)) {
      const ip = c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local';
      c.executionCtx.waitUntil(countView(c.env.DB, { ip, ua: c.req.header('user-agent') ?? '' }, c.get('viewedProduct') ?? null).catch((e) => console.error('visit count failed', e)));
    }
  } else {
    await next();
  }
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
});

app.route('/api/hub', hub);
app.route('/api', api);
app.route('/admin', admin);
app.route('/authorize', authorize);
app.route('/', site);

app.notFound(async (c) => {
  const s = c.get('settings') ?? (await getSettings(c.env.DB));
  const t = tr(s);
  return c.html(<MessagePage s={s} code={404} title={t('Page not found')} text={t('The link may be broken or the page may have moved.')} />, 404);
});
app.onError((err, c) => {
  console.error(err);
  const s = c.get('settings');
  return c.text(s ? tr(s)('Something went wrong on our side. Please try again in a moment.') : 'Something went wrong on our side. Please try again in a moment.', 500);
});

const LANG_HEADER = 'x-catalog-lang';

/** /ms/products is served by the /products route in Malay: the prefix becomes an internal header. */
function withLanguage(req: Request): Request {
  const url = new URL(req.url);
  const split = splitLangPrefix(url.pathname);
  if (!split && !req.headers.has(LANG_HEADER)) return req;
  const headers = new Headers(req.headers);
  headers.delete(LANG_HEADER); // only this Worker sets it
  if (split) {
    headers.set(LANG_HEADER, split[0]);
    url.pathname = split[1];
  }
  return new Request(url, { method: req.method, headers, body: req.body, redirect: 'manual' });
}

const appFetch = (req: Request, env: AppEnv['Bindings'], ctx: ExecutionContext) => app.fetch(withLanguage(req), env, ctx);

/**
 * AI assistant (template 1.12): the OAuth library answers /mcp (with a valid token), /oauth/token,
 * /register and its /.well-known documents, and passes /authorize (and everything else) to the app.
 * While the feature is off these addresses go straight to the app, which answers 404.
 */
/**
 * New AI apps a store accepts: 3 an hour from one address, 10 a day in all (free plan: each one is
 * a KV write). Checked before the OAuth library, so a refused registration writes nothing to KV.
 */
async function registrationAllowed(db: D1Database, req: Request) {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  return (await bump(db, `register-ip:${ip}`, hour(), 3)) && (await bump(db, 'register', day(), 10));
}

const providers = new Map<string, OAuthProvider<AppEnv['Bindings']>>();
function oauthFor(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<AppEnv['Bindings']>(oauthOptions(origin, { apiHandler: mcpHandler, defaultHandler: { fetch: appFetch as any } }));
    if (providers.size < 8) providers.set(origin, p);
  }
  return p;
}

export default {
  fetch: async (req: Request, env: AppEnv['Bindings'], ctx: ExecutionContext) => {
    const url = new URL(req.url);
    if (isAssistantPath(url.pathname) && assistantOn(env, await getSettings(env.DB))) {
      // One address per store for sign-ins and tokens: workers.dev goes to the store's own domain.
      if (env.PUBLIC_HOST && url.hostname !== env.PUBLIC_HOST && url.hostname.endsWith('.workers.dev')) {
        url.hostname = env.PUBLIC_HOST;
        url.protocol = 'https:';
        url.port = '';
        return Response.redirect(url.toString(), 308);
      }
      if (url.pathname === '/register' && req.method === 'POST' && !(await registrationAllowed(env.DB, req))) {
        return Response.json({ error: 'too_many_requests', error_description: 'Too many new connections today. Try again later.' }, { status: 429, headers: { 'retry-after': '3600' } });
      }
      // A copy: the library stores its helpers (made for this address) on the env it is given.
      return oauthFor(url.origin).fetch(req, { ...env }, ctx);
    }
    return appFetch(req, env, ctx);
  },
  // Daily free-tier check and clean-up of old visit and activity rows (see "triggers" in wrangler.jsonc).
  // Stores the hub hosts have no cron of their own: the hub calls POST /api/hub/daily instead.
  scheduled: (_event: ScheduledController, env: AppEnv['Bindings'], ctx: ExecutionContext) => {
    ctx.waitUntil(runDaily(env));
  },
};

export { app };
