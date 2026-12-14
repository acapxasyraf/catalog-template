import type { Settings } from './types';
import { DEFAULT_SETTINGS } from './types';
import { WORDING_PRESETS, presetForEnglish } from './wording';
import { normalizeAppearance } from './appearance';

const LEGACY_WORDING: Partial<Settings> = WORDING_PRESETS.find((p) => p.id === 'products')!.wording;

export async function getSettings(db: D1Database): Promise<Settings> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'store'").first<{ value: string }>();
  if (!row) return structuredClone(DEFAULT_SETTINGS);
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
    texts: { en: { ...(stored.texts?.en ?? {}) }, ms: { ...(stored.texts?.ms ?? {}) } },
    ui: undefined,
    admin: undefined,
  };
}

export async function saveSettings(db: D1Database, s: Settings) {
  const { ui: _ui, admin: _admin, ...stored } = s;
  await db
    .prepare("INSERT INTO settings (key, value) VALUES ('store', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(JSON.stringify(stored))
    .run();
}
