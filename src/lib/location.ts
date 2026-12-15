/**
 * Where a listing is (template 1.11): state, town, street address and map link, falling back to the
 * store's own place. Pure functions only: used by the site, the admin, structured data, CSV and the
 * one-off conversion of property's old free-text "location" detail.
 */
import type { Settings } from './types';

export type StateRow = { code: string; en: string; ms: string };

/** Malaysia's 13 states and 3 federal territories. */
export const STATES: StateRow[] = [
  { code: 'jhr', en: 'Johor', ms: 'Johor' },
  { code: 'kdh', en: 'Kedah', ms: 'Kedah' },
  { code: 'kel', en: 'Kelantan', ms: 'Kelantan' },
  { code: 'mlk', en: 'Melaka', ms: 'Melaka' },
  { code: 'nsn', en: 'Negeri Sembilan', ms: 'Negeri Sembilan' },
  { code: 'phg', en: 'Pahang', ms: 'Pahang' },
  { code: 'png', en: 'Penang', ms: 'Pulau Pinang' },
  { code: 'prk', en: 'Perak', ms: 'Perak' },
  { code: 'pls', en: 'Perlis', ms: 'Perlis' },
  { code: 'sbh', en: 'Sabah', ms: 'Sabah' },
  { code: 'swk', en: 'Sarawak', ms: 'Sarawak' },
  { code: 'sgr', en: 'Selangor', ms: 'Selangor' },
  { code: 'trg', en: 'Terengganu', ms: 'Terengganu' },
  { code: 'kul', en: 'Kuala Lumpur', ms: 'Kuala Lumpur' },
  { code: 'lbn', en: 'Labuan', ms: 'Labuan' },
  { code: 'pjy', en: 'Putrajaya', ms: 'Putrajaya' },
];

/** Other ways people write them. */
const ALIASES: Record<string, string> = {
  kl: 'kul', 'p pinang': 'png', 'penang island': 'png', 'n sembilan': 'nsn', ns: 'nsn', malacca: 'mlk', johore: 'jhr', 'pulau labuan': 'lbn',
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\./g, ' ')
    // "W.P." (dots gone: "w p"), "Wilayah Persekutuan", "Negeri", and royal titles ("Selangor Darul Ehsan").
    .replace(/\b(wilayah persekutuan|federal territory( of)?|w\s*p|negeri|darul \w+|darussalam)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const BY_NAME = new Map<string, string>();
for (const st of STATES) {
  BY_NAME.set(st.code, st.code);
  BY_NAME.set(norm(st.en), st.code);
  BY_NAME.set(norm(st.ms), st.code);
}
for (const [k, v] of Object.entries(ALIASES)) BY_NAME.set(norm(k), v);
// "Negeri Sembilan" loses "negeri" when normalised: keep the plain word too.
BY_NAME.set('sembilan', 'nsn');

/** The state code for a name as people write it ("Pulau Pinang", "KL", "kel"), or '' if unknown. */
export function stateCode(name: string): string {
  const n = norm(name ?? '');
  return n ? (BY_NAME.get(n) ?? '') : '';
}

export function stateName(code: string, lang: 'en' | 'ms'): string {
  return STATES.find((s) => s.code === code)?.[lang] ?? '';
}

/**
 * Property's old free-text location: "Kota Bharu", "Kota Bharu, Kelantan", or a full address
 * ("No 5, Jalan Sultan, 15000 Kota Bharu, Kelantan"). The full text (without the state) becomes the
 * address when it held more than a town.
 */
export function parseOldLocation(text: string): { state: string; town: string; address: string } {
  const parts = (text ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length > 1 && /^malaysia$/i.test(parts[parts.length - 1])) parts.pop();
  let state = '';
  if (parts.length && stateCode(parts[parts.length - 1])) state = stateCode(parts.pop()!);
  if (!parts.length) return { state, town: '', address: '' };
  const last = parts[parts.length - 1].replace(/^\d{5}\s+|\s+\d{5}$/g, '').trim();
  const town = last.slice(0, 60);
  const address = parts.length > 1 || /\d/.test(parts[parts.length - 1]) ? parts.join(', ').slice(0, 200) : '';
  return { state, town, address };
}

export type Place = { state: string; town: string; address: string; mapUrl: string; fromStore: boolean };
type Located = { state: string; town: string; address: string; map_url: string };

/** The place a listing shows: its own when it has a state or town, else the store's, else none. */
export function placeOf(p: Located, s: Pick<Settings, 'seo'>): Place | null {
  if (p.state || p.town) return { state: p.state, town: p.town, address: p.address, mapUrl: p.map_url, fromStore: false };
  // At the store's place; a street address or map link of its own still shows.
  const seo = s.seo;
  const state = seo.country === 'MY' ? stateCode(seo.region) : '';
  const town = (seo.city ?? '').trim();
  if (!state && !town) return null;
  return { state, town, address: p.address ?? '', mapUrl: p.map_url ?? '', fromStore: true };
}

export const placeLabel = (pl: Place, lang: 'en' | 'ms') => [pl.town, stateName(pl.state, lang)].filter(Boolean).join(', ');

/** The owner's map link, else a Google Maps search for the place ("Malaysia" added for Malaysian stores). */
export function mapsHref(pl: Place, country = 'MY'): string {
  if (pl.mapUrl) return pl.mapUrl;
  const q = [pl.address, pl.town, stateName(pl.state, 'en'), country === 'MY' ? 'Malaysia' : ''].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

/** Only https links, up to 500 characters. */
export function cleanMapUrl(v: string): string {
  const t = (v ?? '').trim();
  if (t.length > 500 || !/^https:\/\/[^\s]+$/i.test(t)) return '';
  try {
    return new URL(t).protocol === 'https:' ? t : '';
  } catch {
    return '';
  }
}

/** Words added to the search index: the town and both names of the state. */
export function placeText(p: Pick<Located, 'state' | 'town'>): string {
  const st = STATES.find((s) => s.code === p.state);
  return [p.town, st?.en, st && st.ms !== st.en ? st.ms : ''].filter(Boolean).join(' ');
}

/** A town that is the store's own town (no state given) is at the store's state: one-shop stores stay one place. */
export function normaliseLocation<L extends { state: string; town: string }>(l: L, s: Pick<Settings, 'seo'>): L {
  if (l.state || !l.town || s.seo.country !== 'MY') return l;
  const home = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
  if (home?.state && home.town && home.town.toLowerCase() === l.town.trim().toLowerCase()) return { ...l, state: home.state };
  return l;
}

/** Search words of listings at the store's own place. */
export const storePlaceText = (s: Pick<Settings, 'seo'>) => {
  const home = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
  return home ? placeText(home) : '';
};
