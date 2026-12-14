/**
 * Signed requests between the hub and a store. The same file is in the store template
 * (src/lib/hub-sign.ts) and in the hub (src/sign.ts): keep the two in step.
 *
 * Each store has its own secret, known to the store (HUB_SECRET) and to the hub (sites.secret).
 * A request carries the time and an HMAC-SHA256 of time, method, path and body; the receiver
 * refuses anything older than five minutes or with a wrong signature.
 */

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const MAX_SKEW_S = 300;

async function hmac(secret: string, message: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function payload(time: string, method: string, path: string, body: string) {
  return `${time}\n${method.toUpperCase()}\n${path}\n${await sha256(body)}`;
}

/** Headers for a signed request. path includes the query string. */
export async function signHeaders(secret: string, method: string, path: string, body = ''): Promise<Record<string, string>> {
  const time = String(Math.floor(Date.now() / 1000));
  return { 'x-hub-time': time, 'x-hub-signature': await hmac(secret, await payload(time, method, path, body)) };
}

/** True when the request was signed with this secret in the last five minutes. */
export async function verifySigned(secret: string, req: Request, body: string): Promise<boolean> {
  const time = req.headers.get('x-hub-time') ?? '';
  const sig = req.headers.get('x-hub-signature') ?? '';
  if (!secret || !/^\d+$/.test(time) || !/^[0-9a-f]{64}$/.test(sig)) return false;
  if (Math.abs(Date.now() / 1000 - Number(time)) > MAX_SKEW_S) return false;
  const url = new URL(req.url);
  const want = await hmac(secret, await payload(time, req.method, url.pathname + url.search, body));
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

/** A random secret for a new store: 32 bytes, URL-safe. */
export function newSecret() {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}
