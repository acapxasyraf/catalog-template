import type { Env } from './types';

/**
 * Workers Free allows 50 database/storage calls per request. The AI assistant's tools count theirs
 * (a D1 query or batch, an R2 operation) so photo downloads can stop in time, and so tests can check
 * each tool stays inside the limit.
 */
export const CALL_LIMIT = 50;
/** Kept free for what this count does not see: the OAuth library's KV reads, IndexNow, the settings read before the handler. */
export const CALL_RESERVE = 10;

export type Counted = { env: Env; used: () => number };

const D1_CALLS = new Set(['first', 'all', 'run', 'raw']);
const R2_CALLS = new Set(['get', 'put', 'delete', 'list', 'head', 'createMultipartUpload']);

/** The same env, with DB and MEDIA counting their calls. */
export function countCalls(env: Env): Counted {
  let n = 0;
  const real = new WeakMap<object, D1PreparedStatement>();
  const stmt = (s: D1PreparedStatement): D1PreparedStatement => {
    const p = new Proxy(s, {
      get(t, k) {
        const v = Reflect.get(t, k, t);
        if (typeof v !== 'function') return v;
        if (k === 'bind') return (...a: unknown[]) => stmt(v.apply(t, a));
        if (D1_CALLS.has(String(k))) return (...a: unknown[]) => (n++, v.apply(t, a));
        return v.bind(t);
      },
    });
    real.set(p, s);
    return p;
  };
  const db = new Proxy(env.DB, {
    get(t, k) {
      const v = Reflect.get(t, k, t);
      if (typeof v !== 'function') return v;
      if (k === 'prepare') return (q: string) => stmt(v.call(t, q));
      // A batch is one call; its statements are unwrapped so they are not counted again.
      if (k === 'batch') return (list: D1PreparedStatement[]) => (n++, v.call(t, list.map((x) => real.get(x) ?? x)));
      if (k === 'exec') return (...a: unknown[]) => (n++, v.apply(t, a));
      return v.bind(t);
    },
  });
  const media = new Proxy(env.MEDIA, {
    get(t, k) {
      const v = Reflect.get(t, k, t);
      if (typeof v !== 'function') return v;
      if (R2_CALLS.has(String(k))) return (...a: unknown[]) => (n++, v.apply(t, a));
      return v.bind(t);
    },
  });
  return { env: { ...env, DB: db, MEDIA: media }, used: () => n };
}
