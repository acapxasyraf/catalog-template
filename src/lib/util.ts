import type { ContactMethod, ProductRow, Settings } from './types';
import { DEFAULT_WORDING } from './wording';
import { msg, storeText, tr } from './i18n';

export function slugify(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'item';
}

type PriceSettings = Pick<Settings, 'currency' | 'locale'> & Partial<Pick<Settings, 'ui' | 'language'>>;

export function formatPrice(cents: number | null | undefined, s: PriceSettings): string {
  if (cents === null || cents === undefined) return tr(s)('Price on request');
  try {
    // Whole amounts drop the decimals (RM 235,000, not RM 235,000.00); others keep them (RM 48.90).
    const whole = cents % 100 === 0;
    return new Intl.NumberFormat(s.locale || 'en-MY', { style: 'currency', currency: s.currency || 'MYR', ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}) }).format(cents / 100);
  } catch {
    return `${s.currency} ${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
  }
}

/** URL for a stored image key. "ph:" keys are generated placeholder artwork. */
export function mediaUrl(key: string | null | undefined): string {
  if (!key) return '/ph/none.svg';
  if (key.startsWith('ph:')) return `/ph/${encodeURIComponent(key.slice(3))}.svg`;
  return `/media/${key}`;
}

export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function isHexColor(hex: string) {
  return hexToRgb(hex) !== null;
}

/** Pick black or white text for a background colour (WCAG relative luminance). */
export function onColor(hex: string): string {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#ffffff';
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrastWhite = 1.05 / (L + 0.05);
  const contrastBlack = (L + 0.05) / 0.05;
  return contrastWhite >= contrastBlack ? '#ffffff' : '#14201c';
}

/** Valid availability states, with the general labels. Stores show their own labels: see availabilityLabels() in wording.ts. */
export const AVAILABILITY: Record<string, string> = { ...DEFAULT_WORDING.availabilityLabels };

export type ContactLink = { method: ContactMethod; label: string; href: string; hint: string };

export function fillTemplate(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

/**
 * International form of a phone number, digits only, without "+".
 * "012-345 6789" with country code 60 becomes "60123456789"; "+60 12…" and "0060 12…" are kept as they are.
 */
export function intlNumber(raw: string, countryCode = '60'): string {
  const t = raw.trim();
  const d = t.replace(/\D/g, '');
  if (!d) return '';
  if (t.startsWith('+')) return d;
  if (d.startsWith('00')) return d.slice(2);
  const cc = countryCode.replace(/\D/g, '');
  if (d.startsWith('0') && cc) return cc + d.slice(1);
  return d;
}

/** The currency's symbol in the store's number format, e.g. "RM" for MYR. */
export function currencySymbol(s: Pick<Settings, 'currency' | 'locale'>): string {
  try {
    return new Intl.NumberFormat(s.locale || 'en-MY', { style: 'currency', currency: s.currency || 'MYR' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? s.currency;
  } catch {
    return s.currency;
  }
}

/**
 * Builds the contact links for a product (or for the store when no product is given).
 * WhatsApp, SMS and email messages carry the product link.
 */
export function contactLinks(s: Settings, product?: { title: string; price: string; url: string }): ContactLink[] {
  const t = tr(s);
  // The default template is in the dictionary, so it follows the page language; a seller's own wording is kept as written.
  const message = product
    ? fillTemplate(storeText({ ...s, messageTemplate: s.messageTemplate || msg("I'm interested in {product}. {link}") }, 'messageTemplate'), {
        store: s.storeName,
        product: product.title,
        price: product.price,
        link: product.url,
      })
    : t('Hi {store}, I have a question.', { store: s.storeName });
  const out: ContactLink[] = [];
  const m = s.contactMethods;
  // A buyer who came through a salesperson's link reaches that salesperson (template 1.8); email stays the store's.
  const rep = s.ui?.rep;
  const whatsapp = rep?.whatsapp || s.whatsapp;
  const phone = rep ? rep.phone || rep.whatsapp : s.phone;
  if (m.whatsapp && whatsapp) {
    out.push({
      method: 'whatsapp',
      label: 'WhatsApp',
      hint: product ? t('Opens a chat with a link to this page') : t('Opens a chat'),
      href: `https://wa.me/${intlNumber(whatsapp, s.countryCode)}?text=${encodeURIComponent(message)}`,
    });
  }
  if (m.call && phone) {
    out.push({ method: 'call', label: t('Call'), hint: phone, href: `tel:+${intlNumber(phone, s.countryCode)}` });
  }
  if (m.sms && phone) {
    out.push({ method: 'sms', label: 'SMS', hint: product ? t('Text message with a link to this page') : t('Text message'), href: `sms:+${intlNumber(phone, s.countryCode)}?&body=${encodeURIComponent(message)}` });
  }
  if (m.email && s.email) {
    const subject = product ? t('Enquiry: {product}', { product: product.title }) : t('Enquiry for {store}', { store: s.storeName });
    const body = `${message}\n\n`;
    out.push({
      method: 'email',
      label: t('Email'),
      hint: product ? t('Email with a link to this page') : s.email,
      href: `mailto:${s.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    });
  }
  return out;
}

export function parseSpecs(json: string): [string, string][] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((r) => Array.isArray(r) && r.length === 2).map((r) => [String(r[0]), String(r[1])]) : [];
  } catch {
    return [];
  }
}

export function productUrl(origin: string, p: Pick<ProductRow, 'slug'>) {
  return `${origin}/p/${p.slug}`;
}

export function clampInt(v: string | undefined | null, min: number, max: number, dflt: number) {
  const n = parseInt(v ?? '', 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
}

/** Parses "12.50" style input into integer cents. Empty = null. */
export function parseMoney(v: unknown): number | null {
  const s = String(v ?? '').replace(/[^\d.]/g, '');
  if (!s) return null;
  const n = Math.round(parseFloat(s) * 100);
  return Number.isFinite(n) ? n : null;
}

/** A raster image for link previews. WhatsApp, Facebook and X don't show SVG, so placeholders fall back to the app icon. */
export function shareImage(origin: string, s: Pick<Settings, 'icon512Key'>, key?: string | null): string {
  if (key && !key.startsWith('ph:') && !/\.svg$/i.test(key)) return origin + mediaUrl(key);
  return origin + (s.icon512Key ? mediaUrl(s.icon512Key) : '/icons/icon-512.png');
}

/** "$45.00", or "From $45.00" when options have different prices. */
export function formatPriceRange(p: { price_min_cents: number | null; price_max_cents: number | null; price_cents: number | null }, s: PriceSettings) {
  const min = p.price_min_cents ?? p.price_cents;
  const max = p.price_max_cents ?? min;
  if (min !== null && max !== null && max > min) return tr(s)('From {price}', { price: formatPrice(min, s) });
  return formatPrice(min, s);
}
