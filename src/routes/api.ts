import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { recordEnquiry } from '../lib/enquiries';
import { REP_COOKIE, activeRep } from '../lib/team';
import type { AppEnv } from '../lib/types';

export const api = new Hono<AppEnv>();

// Contact-button taps, sent with navigator.sendBeacon. Always answers 204 so it never blocks the visitor.
api.post('/enquiry', async (c) => {
  const host = new URL(c.req.url).host;
  const origin = c.req.header('origin');
  let sameSite = false;
  try { sameSite = !!origin && new URL(origin).host === host; } catch { /* "null" or malformed */ }
  if (!sameSite) return c.body(null, 204);
  const text = (await c.req.text()).slice(0, 500);
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(text); } catch { return c.body(null, 204); }
  await recordEnquiry(
    c.env.DB,
    { ip: c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for') ?? 'local', ua: c.req.header('user-agent') ?? '' },
    body,
    // The salesperson whose link brought the buyer (template 1.8).
    await activeRep(c.env, c.get('settings'), getCookie(c, REP_COOKIE)),
  );
  return c.body(null, 204);
});
