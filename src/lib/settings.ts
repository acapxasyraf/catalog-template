import type { PlanState, Settings } from './types';
import { PLAN_STATES } from './types';
import { DEFAULT_SETTINGS } from './types';
import { WORDING_PRESETS, presetForEnglish } from './wording';
import { normalizeAppearance } from './appearance';
import { AREA_SQFT, DISTANCE_MILES, isKind, kindForWording } from './kinds';
import { DAYS, DEFAULT_SEO, type Seo } from './types';
import { normalizeFeatures, type Features } from './team';
import { normalizeReviewSettings, type ReviewSettings } from './reviews';

/** Only the hub writes these (POST /api/hub/features). */
export async function saveFeatures(db: D1Database, f: Features) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('features', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(f))
    .run();
}

/** A plan state from the hub, or null when it is not one (template 1.13). */
export function normalizePlan(v: unknown): PlanState | null {
  const x = (v ?? {}) as Record<string, unknown>;
  if (!(PLAN_STATES as readonly string[]).includes(String(x.state))) return null;
  const date = (d: unknown) => (typeof d === 'string' && !Number.isNaN(Date.parse(d)) ? new Date(d).toISOString().replace(/\.\d+Z$/, 'Z') : null);
  return {
    state: x.state as PlanState['state'],
    plan: x.plan === 'basic' || x.plan === 'pro' ? x.plan : null,
    trialEnds: x.state === 'trial' ? date(x.trialEnds) : null,
    paidUntil: date(x.paidUntil),
  };
}

/** Only the hub writes this (POST /api/hub/plan). */
export async function savePlan(db: D1Database, p: PlanState) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('plan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(p))
    .run();
}

/** The owner's review choices (Reviews page). */
export async function saveReviewSettings(db: D1Database, r: ReviewSettings) {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('reviews', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(normalizeReviewSettings(r)))
    .run();
}

const json = (v: string | undefined): unknown => {
  try { return JSON.parse(v ?? '{}'); } catch { return {}; }
};

const LEGACY_WORDING: Partial<Settings> = WORDING_PRESETS.find((p) => p.id === 'products')!.wording;

export async function getSettings(db: D1Database): Promise<Settings> {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key IN ('store', 'features', 'reviews', 'plan')").all<{ key: string; value: string }>();
  const plan = normalizePlan(json(results.find((r) => r.key === 'plan')?.value)) ?? structuredClone(DEFAULT_SETTINGS.plan);
  const row = results.find((r) => r.key === 'store');
  const features = json(results.find((r) => r.key === 'features')?.value);
  const reviews = normalizeReviewSettings(json(results.find((r) => r.key === 'reviews')?.value));
  if (!row) return { ...structuredClone(DEFAULT_SETTINGS), features: normalizeFeatures(features), reviews, plan };
  let stored: Partial<Settings> = {};
  try { stored = JSON.parse(row.value); } catch { /* fall back to defaults */ }
  // Stores saved before item wording existed (template 1.1 and older) said "products": keep that.
  const legacy = stored.itemSingular === undefined ? LEGACY_WORDING : {};
  const english = (stored.itemSingular ?? legacy.itemSingular) as string | undefined;
  // Stores saved before Malay existed (1.2 and older): use the Malay words of the matching preset.
  const preset = stored.itemSingularMs === undefined ? presetForEnglish(english) : undefined;
  const malay: Partial<Settings> = preset
    ? { itemSingularMs: preset.ms.itemSingular, itemPluralMs: preset.ms.itemPlural, availabilityLabelsMs: { ...preset.ms.availabilityLabels } }
    : {};
  return {
    ...DEFAULT_SETTINGS,
    ...legacy,
    ...malay,
    ...stored,
    contactMethods: { ...DEFAULT_SETTINGS.contactMethods, ...(stored.contactMethods ?? {}) },
    socials: { ...DEFAULT_SETTINGS.socials, ...(stored.socials ?? {}) },
    availabilityLabels: { ...DEFAULT_SETTINGS.availabilityLabels, ...(legacy.availabilityLabels ?? {}), ...(stored.availabilityLabels ?? {}) },
    availabilityLabelsMs: { ...DEFAULT_SETTINGS.availabilityLabelsMs, ...(malay.availabilityLabelsMs ?? {}), ...(stored.availabilityLabelsMs ?? {}) },
    secondary: { ...DEFAULT_SETTINGS.secondary, ...(stored.secondary ?? {}) },
    watermark: { ...DEFAULT_SETTINGS.watermark, ...(stored.watermark ?? {}) },
    appearance: normalizeAppearance(stored.appearance),
    // Stores from before listing types: guess from what they call their items ("car" → vehicles).
    defaultKind: isKind(stored.defaultKind) ? stored.defaultKind : kindForWording(String(stored.itemSingular ?? legacy.itemSingular ?? '')),
    seo: normalizeSeo(stored.seo, stored.locale ?? DEFAULT_SETTINGS.locale),
    texts: { en: { ...(stored.texts?.en ?? {}) }, ms: { ...(stored.texts?.ms ?? {}) } },
    features: normalizeFeatures(features),
    reviews,
    plan,
    ui: undefined,
    admin: undefined,
  };
}

export async function saveSettings(db: D1Database, s: Settings) {
  const { ui: _ui, admin: _admin, features: _features, reviews: _reviews, plan: _plan, ...stored } = s;
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('store', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(stored))
    .run();
}

/** Search settings with defaults; the country comes from the number format (en-MY → MY) until it is set. */
export function normalizeSeo(v: Partial<Seo> | undefined, locale: string): Seo {
  const country = /^[A-Z]{2}$/.test(String(v?.country ?? '')) ? v!.country! : (locale.split('-')[1] ?? 'MY').toUpperCase().slice(0, 2);
  const str = (x: unknown, max = 200) => (typeof x === 'string' ? x.slice(0, max) : '');
  const hours = Object.fromEntries(DAYS.map((d) => {
    const h = str(v?.hours?.[d], 20);
    return [d, h === 'closed' || /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(h) ? h : ''];
  })) as Seo['hours'];
  return {
    ...DEFAULT_SEO,
    ...(v ?? {}),
    country,
    hours,
    distanceUnit: v?.distanceUnit === 'mi' || v?.distanceUnit === 'km' ? v.distanceUnit : DISTANCE_MILES.includes(country) ? 'mi' : 'km',
    areaUnit: v?.areaUnit === 'm2' || v?.areaUnit === 'sqft' ? v.areaUnit : AREA_SQFT.includes(country) ? 'sqft' : 'm2',
    ai: v?.ai === 'search' || v?.ai === 'none' ? v.ai : 'all',
    indexNow: v?.indexNow !== false,
    faq: str(v?.faq, 8000),
  };
}
