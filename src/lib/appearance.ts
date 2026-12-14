import { msg } from './i18n';

/**
 * How the store looks. Every choice becomes a data-… attribute on <html> (see appearanceAttrs), and
 * styles.css does the rest, so the admin preview can switch them live and template updates keep working.
 */

export const FONTS = {
  modern: { label: msg('Modern'), display: 'Bricolage', body: 'Albert Sans', preload: ['/fonts/bricolage.woff2', '/fonts/albert-400.woff2'] },
  classic: { label: msg('Classic'), display: 'Fraunces', body: 'Source Sans 3', preload: ['/fonts/fraunces.woff2', '/fonts/sourcesans.woff2'] },
  sporty: { label: msg('Sporty'), display: 'Barlow Condensed', body: 'Barlow', preload: ['/fonts/barlowcond-700.woff2', '/fonts/barlow-400.woff2'] },
  friendly: { label: msg('Friendly'), display: 'Nunito', body: 'Nunito', preload: ['/fonts/nunito.woff2'] },
  elegant: { label: msg('Elegant'), display: 'DM Serif Display', body: 'DM Sans', preload: ['/fonts/dmserif.woff2', '/fonts/dmsans.woff2'] },
  system: { label: msg('Phone default (fastest)'), display: '', body: '', preload: [] as string[] },
} as const;
export type FontId = keyof typeof FONTS;

export const SHAPES = { sharp: msg('Sharp'), soft: msg('Soft'), round: msg('Round') } as const;
export const BACKGROUNDS = { light: msg('Light'), warm: msg('Warm'), dark: msg('Dark') } as const;
export const CARDS = { grid: msg('Photo cards'), list: msg('Compact list') } as const;
export const PHOTOS = { square: msg('Square'), portrait: msg('Tall (4:5)'), landscape: msg('Landscape (4:3)'), wide: msg('Wide (16:9)') } as const;
export const HEROES = { photos: msg('Text with photos'), banner: msg('Large banner photo'), simple: msg('Text only') } as const;
export const SECTIONS = { featured: msg('Featured'), latest: msg('Just added'), seller: msg('About the seller'), reviews: msg('Reviews') } as const;

export type SectionId = keyof typeof SECTIONS;
export type Appearance = {
  font: FontId;
  shape: keyof typeof SHAPES;
  background: keyof typeof BACKGROUNDS;
  /** Listings per row on a computer, and on a phone. */
  cols: 3 | 4 | 5;
  colsMobile: 1 | 2;
  card: keyof typeof CARDS;
  photo: keyof typeof PHOTOS;
  hero: keyof typeof HEROES;
  /** Banner photo for the "banner" home page top; empty uses the first featured listing's photo. */
  bannerKey: string;
  /** Category buttons under the home page search box. */
  chips: boolean;
  /** Home page sections below the top, in order. */
  sections: { id: SectionId; on: boolean }[];
};

export const DEFAULT_APPEARANCE: Appearance = {
  font: 'modern',
  shape: 'soft',
  background: 'light',
  cols: 4,
  colsMobile: 2,
  card: 'grid',
  photo: 'square',
  hero: 'photos',
  bannerKey: '',
  chips: true,
  sections: [
    { id: 'featured', on: true },
    { id: 'latest', on: true },
    { id: 'seller', on: true },
    { id: 'reviews', on: true },
  ],
};

/** Starting points in the admin; they set the look, not the colour, layout counts or sections. */
export const PRESETS: { id: string; label: string; set: Partial<Appearance> }[] = [
  { id: 'clean', label: msg('Clean'), set: { font: 'modern', shape: 'soft', background: 'light', card: 'grid', photo: 'square', hero: 'photos' } },
  { id: 'bold', label: msg('Bold'), set: { font: 'sporty', shape: 'sharp', background: 'light', card: 'grid', photo: 'landscape', hero: 'banner' } },
  { id: 'showroom', label: msg('Showroom (dark)'), set: { font: 'sporty', shape: 'sharp', background: 'dark', card: 'grid', photo: 'wide', hero: 'banner' } },
  { id: 'boutique', label: msg('Boutique'), set: { font: 'elegant', shape: 'soft', background: 'warm', card: 'grid', photo: 'portrait', hero: 'simple' } },
  { id: 'friendly', label: msg('Friendly'), set: { font: 'friendly', shape: 'round', background: 'warm', card: 'grid', photo: 'square', hero: 'photos' } },
  { id: 'classic', label: msg('Classic'), set: { font: 'classic', shape: 'soft', background: 'light', card: 'list', photo: 'landscape', hero: 'simple' } },
];

const pick = <K extends string>(options: Record<K, unknown>, v: unknown, dflt: K): K => (typeof v === 'string' && v in options ? (v as K) : dflt);

/** A complete, valid Appearance from whatever was stored or posted. */
export function normalizeAppearance(raw: Partial<Record<keyof Appearance, unknown>> | undefined): Appearance {
  const a = raw ?? {};
  const d = DEFAULT_APPEARANCE;
  const cols = Number(a.cols);
  const order: { id: SectionId; on: boolean }[] = [];
  if (Array.isArray(a.sections)) {
    for (const x of a.sections as { id?: unknown; on?: unknown }[]) {
      const id = pick(SECTIONS, x?.id, 'featured');
      if (x?.id === id && !order.some((o) => o.id === id)) order.push({ id, on: x.on !== false });
    }
  }
  for (const sec of d.sections) if (!order.some((o) => o.id === sec.id)) order.push({ ...sec });
  return {
    font: pick(FONTS, a.font, d.font),
    shape: pick(SHAPES, a.shape, d.shape),
    background: pick(BACKGROUNDS, a.background, d.background),
    cols: cols === 3 || cols === 5 ? cols : 4,
    colsMobile: Number(a.colsMobile) === 1 ? 1 : 2,
    card: pick(CARDS, a.card, d.card),
    photo: pick(PHOTOS, a.photo, d.photo),
    hero: pick(HEROES, a.hero, d.hero),
    bannerKey: typeof a.bannerKey === 'string' ? a.bannerKey : '',
    chips: a.chips !== false,
    sections: order,
  };
}

/** Attributes for <html>; styles.css reads them. Keep in step with applyLook() in admin.js. */
export function appearanceAttrs(a: Appearance): Record<string, string> {
  return {
    'data-font': a.font,
    'data-shape': a.shape,
    'data-bg': a.background,
    'data-cols': String(a.cols),
    'data-cols-m': String(a.colsMobile),
    'data-card': a.card,
    'data-photo': a.photo,
    'data-hero': a.hero,
    'data-chips': a.chips ? 'on' : 'off',
  };
}

/** Page background for each choice, used to warn when the theme colour is hard to see. */
export const BACKGROUND_HEX: Record<Appearance['background'], string> = { light: '#F3F5F3', warm: '#F6F1E8', dark: '#121615' };
