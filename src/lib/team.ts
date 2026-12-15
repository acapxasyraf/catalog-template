import type { Env, Settings } from './types';
import { slugify } from './util';

/**
 * Sales team (template 1.8). The hub switches it on per store; salespeople are admin accounts with
 * role 'sales' and a team_members row that says what each of them may see and do.
 */

/** Features the hub switches on per store: Sales team (1.8), Reviews (1.9) and AI assistant (1.12). */
export type FeatureState = { on: boolean; max: number | null };
export type Features = { team: FeatureState; reviews: FeatureState; assistant: FeatureState };
export const FEATURE_KEYS = ['team', 'reviews', 'assistant'] as const;
export const DEFAULT_FEATURES: Features = { team: { on: false, max: null }, reviews: { on: false, max: null }, assistant: { on: false, max: null } };

function featureState(x: { on?: unknown; max?: unknown } | undefined, hasMax: boolean): FeatureState {
  const max = Math.floor(Number(x?.max));
  return { on: x?.on === true, max: hasMax && x?.max != null && x.max !== '' && max >= 1 ? Math.min(max, 999) : null };
}

export function normalizeFeatures(v: unknown): Features {
  const f = (v ?? {}) as { team?: { on?: unknown; max?: unknown }; reviews?: { on?: unknown }; assistant?: { on?: unknown } };
  return { team: featureState(f.team, true), reviews: featureState(f.reviews, false), assistant: featureState(f.assistant, false) };
}

/** The feature works only while the hub switched it on and the store is still connected to the hub. */
export const teamOn = (env: Pick<Env, 'HUB_SECRET'>, s: Pick<Settings, 'features'>) => !!env.HUB_SECRET && s.features.team.on;

export type LeadsPerm = 'none' | 'own' | 'all';
/** assistant (1.12): may connect an AI app to the store (off until the owner allows it). */
export type Perms = { hidden: boolean; lowest: boolean; notes: boolean; leads: LeadsPerm; edit: boolean; assistant: boolean };
export const DEFAULT_PERMS: Perms = { hidden: true, lowest: false, notes: false, leads: 'own', edit: false, assistant: false };

export function normalizePerms(v: unknown): Perms {
  const p = (v ?? {}) as Partial<Record<keyof Perms, unknown>>;
  const bool = (k: 'hidden' | 'lowest' | 'notes' | 'edit' | 'assistant') => (typeof p[k] === 'boolean' ? (p[k] as boolean) : DEFAULT_PERMS[k]);
  return {
    hidden: bool('hidden'),
    lowest: bool('lowest'),
    notes: bool('notes'),
    leads: p.leads === 'none' || p.leads === 'own' || p.leads === 'all' ? p.leads : DEFAULT_PERMS.leads,
    edit: bool('edit'),
    assistant: bool('assistant'),
  };
}

export type Member = {
  id: number;
  userId: number | null;
  name: string;
  email: string;
  whatsapp: string;
  phone: string;
  photo: string;
  code: string;
  active: boolean;
  perms: Perms;
  createdAt: string;
  resetAskedAt: string | null;
  lastLoginAt: string | null;
};

type Row = {
  id: number; user_id: number | null; name: string; email: string; whatsapp: string; phone: string; photo: string;
  code: string; active: number; perms: string; created_at: string; reset_asked_at: string | null; last_login_at: string | null;
};

const SELECT = `SELECT m.*, u.reset_asked_at, u.last_login_at FROM team_members m LEFT JOIN admin_users u ON u.id = m.user_id`;

function toMember(r: Row): Member {
  let perms: unknown = {};
  try { perms = JSON.parse(r.perms); } catch { /* defaults */ }
  return {
    id: r.id, userId: r.user_id, name: r.name, email: r.email, whatsapp: r.whatsapp, phone: r.phone, photo: r.photo,
    code: r.code, active: !!r.active && r.user_id != null, perms: normalizePerms(perms), createdAt: r.created_at,
    resetAskedAt: r.reset_asked_at, lastLoginAt: r.last_login_at,
  };
}

/** Everyone on the team, current members first; removed members (no account) are left out. */
export async function listMembers(db: D1Database): Promise<Member[]> {
  const { results } = await db.prepare(`${SELECT} WHERE m.user_id IS NOT NULL ORDER BY m.active DESC, m.name COLLATE NOCASE`).all<Row>();
  return results.map(toMember);
}

export async function memberById(db: D1Database, id: number): Promise<Member | null> {
  const r = await db.prepare(`${SELECT} WHERE m.id = ?`).bind(id).first<Row>();
  return r ? toMember(r) : null;
}

export async function memberByUser(db: D1Database, userId: number): Promise<Member | null> {
  const r = await db.prepare(`${SELECT} WHERE m.user_id = ?`).bind(userId).first<Row>();
  return r ? toMember(r) : null;
}

export async function memberByCode(db: D1Database, code: string): Promise<Member | null> {
  if (!/^[a-z0-9-]{1,40}$/.test(code)) return null;
  const r = await db.prepare(`${SELECT} WHERE m.code = ?`).bind(code).first<Row>();
  return r ? toMember(r) : null;
}

export const activeCount = async (db: D1Database) =>
  (await db.prepare('SELECT COUNT(*) AS n FROM team_members WHERE active = 1 AND user_id IS NOT NULL').first<{ n: number }>())?.n ?? 0;

/** A link code from the name ("Ali Rahman" → ali-rahman, then ali-rahman-2…). Codes are never reused. */
export async function uniqueCode(db: D1Database, name: string): Promise<string> {
  const base = (slugify(name) || 'sales').slice(0, 32).replace(/-+$/, '') || 'sales';
  const { results } = await db.prepare("SELECT code FROM team_members WHERE code = ? OR code LIKE ? || '-%'").bind(base, base).all<{ code: string }>();
  const taken = new Set(results.map((r) => r.code));
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** The cookie that remembers which salesperson's link a buyer came through. */
export const REP_COOKIE = 'rep';
export const REP_DAYS = 30;

/** The active salesperson for a link code, while the feature is on; null otherwise. */
export async function activeRep(env: Pick<Env, 'HUB_SECRET' | 'DB'>, s: Pick<Settings, 'features'>, code: string | undefined | null) {
  if (!code || !teamOn(env, s)) return null;
  const m = await memberByCode(env.DB, code.toLowerCase());
  return m && m.active ? { id: m.id, name: m.name, code: m.code, whatsapp: m.whatsapp, phone: m.phone, photo: m.photo } : null;
}

/**
 * What a salesperson may open. Everything not listed here is the owner's, so a new admin page is
 * closed to salespeople until it is added on purpose.
 */
export function salesAllowed(method: string, path: string, perms: Perms): boolean {
  const p = path.replace(/\/+$/, '') || '/admin';
  const get = method === 'GET' || method === 'HEAD';
  if (get && (p === '/admin' || p === '/admin/stock' || /^\/admin\/stock\/\d+$/.test(p) || p === '/admin/account' || p === '/admin/guide')) return true;
  if (!get && (p === '/admin/logout' || p === '/admin/account' || /^\/admin\/guide\/(progress|done|restart|exit)$/.test(p))) return true;
  // Reviews (1.9): ask a buyer for a review (the route checks the feature and which leads they may use).
  if (!get && p === '/admin/reviews/link') return true;
  if (perms.leads !== 'none') {
    if (get && p === '/admin/enquiries') return true;
    if (!get && /^\/admin\/enquiries\/\d+$/.test(p)) return true;
  }
  if (perms.edit) {
    if (p === '/admin/products/new' || /^\/admin\/products\/\d+$/.test(p)) return true;
  }
  // AI assistant (1.12): their own connections, with the owner's permission (the page checks the feature).
  if (perms.assistant) {
    if (get && p === '/admin/assistant') return true;
    if (!get && /^\/admin\/assistant\/[A-Za-z0-9_-]+\/disconnect$/.test(p)) return true;
  }
  return false;
}
