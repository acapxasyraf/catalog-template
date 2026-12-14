import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env } from './types';

const ITERATIONS = 100_000; // Workers' PBKDF2 maximum
const SESSION_DAYS = 14;
export const COOKIE = 'sid';

const b64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, ITERATIONS);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, iter, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const got = new Uint8Array(await pbkdf2(password, unb64(salt), parseInt(iter, 10)));
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

export async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** A random URL-safe token, for session cookies and one-time links. */
export const newToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (ch) => ({ '+': '-', '/': '_', '=': '' })[ch]!);

/** Owner sessions last 14 days; support sessions (signed in from the hub) 2 hours. */
export async function createSession(c: Context<{ Bindings: Env; Variables: any }>, userId: number, support = '') {
  const token = newToken();
  const seconds = support ? 2 * 3600 : SESSION_DAYS * 86400;
  const expires = Math.floor(Date.now() / 1000) + seconds;
  await c.env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at, support) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, expires, support).run();
  setCookie(c, COOKIE, token, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Lax',
    path: '/',
    maxAge: seconds,
  });
}

export async function destroySession(c: Context<{ Bindings: Env; Variables: any }>) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: '/' });
}

export async function currentUser(c: Context<{ Bindings: Env; Variables: any }>) {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const now = Math.floor(Date.now() / 1000);
  return c.env.DB.prepare(
    'SELECT u.id, u.email, s.support, u.guide_done_at AS guideDoneAt, u.guide_step AS guideStep FROM sessions s JOIN admin_users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?',
  )
    .bind(await sha256(token), now)
    .first<{ id: number; email: string; support: string; guideDoneAt: string | null; guideStep: number | null }>();
}

export type AdminVars = { user: { id: number; email: string; support: string; guideDoneAt: string | null; guideStep: number | null } };

/** Requires a logged-in admin. Redirects to setup when no admin exists yet. */
export const requireAdmin: MiddlewareHandler<{ Bindings: Env; Variables: any }> = async (c, next) => {
  const user = await currentUser(c);
  if (!user) {
    const any = await c.env.DB.prepare('SELECT 1 FROM admin_users LIMIT 1').first();
    return c.redirect(any ? `/admin/login?next=${encodeURIComponent(new URL(c.req.url).pathname)}` : '/admin/setup');
  }
  c.set('user', user);
  await next();
};

/** Rejects cross-site form posts to the admin (on top of SameSite=Lax cookies). */
export const sameOrigin: MiddlewareHandler = async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    const host = new URL(c.req.url).host;
    const origin = c.req.header('origin') ?? c.req.header('referer');
    if (!origin || new URL(origin).host !== host) return c.text('Cross-site request blocked', 403);
  }
  await next();
};
