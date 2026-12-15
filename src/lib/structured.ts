import { placeOf, stateName, type Place } from './location';
/**
 * Structured data (schema.org JSON-LD) for search engines and AI assistants.
 *
 * Every page sends one `@graph`. The store is a single node with a fixed `@id` (`/#store`), so listings,
 * the website and the about page all point at the same business. Listings are typed by their listing
 * type: a car is a `Car` with mileage and transmission, a service is a `Service` with an area served,
 * a rental's offer says it is leased out and per what. Anything without a schema.org property of its own
 * is sent as `additionalProperty`, so no detail the owner typed is lost.
 */
import { raw } from 'hono/html';
import type { ProductImage, ProductRow, Settings, Variant } from './types';
import { DAYS, type Day } from './types';
import { type Kind, canon, display, numberIn, splitSpecs, type UnitPrefs } from './kinds';
import { intlNumber, mediaUrl, parseSpecs } from './util';
import { ui, type Lang } from './i18n';
import type { Availability } from './wording';
import { parseFaqText } from './save';

type Node = Record<string, unknown>;
const S = 'https://schema.org/';

export const storeId = (origin: string) => `${origin}/#store`;
export const websiteId = (origin: string) => `${origin}/#website`;

/** Removes empty values so the output stays small and valid. */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean).filter((x) => x !== undefined && x !== null && x !== '' && !(Array.isArray(x) && !x.length)) as T;
  if (v && typeof v === 'object') {
    const out: Node = {};
    for (const [k, x] of Object.entries(v as Node)) {
      const c = clean(x);
      if (c === undefined || c === null || c === '') continue;
      if (Array.isArray(c) && !c.length) continue;
      if (c && typeof c === 'object' && !Array.isArray(c) && Object.keys(c).length <= ((c as Node)['@type'] ? 1 : 0)) continue;
      out[k] = c;
    }
    return out as T;
  }
  return v;
}

/** The `<script type="application/ld+json">` tag for a page's nodes. */
export function jsonLd(nodes: (Node | null | undefined | false)[]) {
  const graph = clean(nodes.filter(Boolean) as Node[]);
  return raw(`<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`);
}

/* ---------------- The store ---------------- */

const DAY_NAMES: Record<Day, string> = { mo: 'Monday', tu: 'Tuesday', we: 'Wednesday', th: 'Thursday', fr: 'Friday', sa: 'Saturday', su: 'Sunday' };

/** Opening hours grouped by identical times: [{ days: ['mo','tu'], opens, closes }]. */
export function hoursGroups(hours: Record<Day, string>) {
  const out: { days: Day[]; opens: string; closes: string }[] = [];
  for (const d of DAYS) {
    const m = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(hours[d] ?? '');
    if (!m) continue;
    const last = out[out.length - 1];
    const prev = DAYS[DAYS.indexOf(d) - 1];
    if (last && last.opens === m[1] && last.closes === m[2] && last.days[last.days.length - 1] === prev) last.days.push(d);
    else out.push({ days: [d], opens: m[1], closes: m[2] });
  }
  return out;
}

const coord = (v: string) => {
  const n = Number(String(v).trim());
  return Number.isFinite(n) && String(v).trim() !== '' ? n : null;
};

/** The questions the store answers on its about page, in the page language. */
export function storeFaqs(s: Settings): [string, string][] {
  const u = ui(s);
  const text = u.lang !== s.language && s.secondary.faq.trim() ? s.secondary.faq : s.seo.faq;
  return parseFaqText(text);
}

export function storeNode(s: Settings, origin: string, kind: Kind): Node {
  const seo = s.seo;
  const lat = coord(seo.lat);
  const lng = coord(seo.lng);
  const hasPlace = !!(seo.street || seo.city || s.address || (lat !== null && lng !== null));
  const phone = s.phone || s.whatsapp;
  const groups = hoursGroups(seo.hours);
  const socials = Object.values(s.socials).filter((x) => /^https?:\/\//.test(x));
  return {
    '@type': hasPlace ? seo.businessType || kind.store : 'Organization',
    '@id': storeId(origin),
    name: s.storeName,
    url: `${origin}/`,
    description: s.tagline,
    logo: s.logoKey ? origin + mediaUrl(s.logoKey) : undefined,
    image: s.icon512Key ? origin + mediaUrl(s.icon512Key) : s.logoKey ? origin + mediaUrl(s.logoKey) : `${origin}/icons/icon-512.png`,
    telephone: phone ? `+${intlNumber(phone, s.countryCode)}` : undefined,
    email: s.email || undefined,
    address: hasPlace
      ? {
          '@type': 'PostalAddress',
          streetAddress: seo.street || (!seo.city ? s.address : ''),
          addressLocality: seo.city,
          addressRegion: seo.region,
          postalCode: seo.postcode,
          addressCountry: seo.country,
        }
      : undefined,
    geo: lat !== null && lng !== null ? { '@type': 'GeoCoordinates', latitude: lat, longitude: lng } : undefined,
    hasMap: /^https?:\/\//.test(s.mapUrl) ? s.mapUrl : undefined,
    areaServed: seo.areaServed || undefined,
    openingHoursSpecification: hasPlace
      ? groups.map((g) => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: g.days.map((d) => DAY_NAMES[d]), opens: g.opens, closes: g.closes }))
      : undefined,
    foundingDate: /^\d{4}$/.test(s.since.trim()) ? s.since.trim() : undefined,
    founder: s.ownerName ? { '@type': 'Person', name: s.ownerName, jobTitle: s.ownerRole || undefined } : undefined,
    currenciesAccepted: s.currency,
    sameAs: socials,
  };
}

export function websiteNode(s: Settings, origin: string): Node {
  const u = ui(s);
  return {
    '@type': 'WebSite',
    '@id': websiteId(origin),
    url: `${origin}/`,
    name: s.storeName,
    description: s.tagline,
    inLanguage: [s.language, s.languageSwitch ? u.other ?? (s.language === 'en' ? 'ms' : 'en') : ''].filter(Boolean),
    publisher: { '@id': storeId(origin) },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${origin}/products?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

export function breadcrumbNode(items: [string, string][]): Node | null {
  if (items.length < 2) return null;
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  };
}

export function faqNode(faqs: [string, string][], url: string, about?: string): Node | null {
  if (!faqs.length) return null;
  return {
    '@type': 'FAQPage',
    '@id': `${url}#faq`,
    url,
    about: about ? { '@id': about } : undefined,
    mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  };
}

export function itemListNode(products: ProductRow[], origin: string, base: string, startAt = 1): Node | null {
  if (!products.length) return null;
  return {
    '@type': 'ItemList',
    numberOfItems: products.length,
    itemListElement: products.map((p, i) => ({ '@type': 'ListItem', position: startAt + i, url: `${origin}${base}/p/${p.slug}`, name: p.title })),
  };
}

/* ---------------- Listings ---------------- */

const AVAILABILITY: Record<Availability, string> = {
  in_stock: 'InStock',
  low_stock: 'LimitedAvailability',
  out_of_stock: 'OutOfStock',
  preorder: 'PreOrder',
};

const money = (cents: number) => (cents / 100).toFixed(2);

/** The schema.org term for a field's value ("AutomaticTransmission"), or the words as typed. */
function term(kind: Kind, key: string, value: string | undefined) {
  if (!value) return undefined;
  const f = kind.fields.find((x) => x.key === key);
  const opt = f ? canon(f, value) : null;
  return opt?.schema ? S + opt.schema : undefined;
}

function enWord(kind: Kind, key: string, value: string | undefined) {
  if (!value) return undefined;
  const f = kind.fields.find((x) => x.key === key);
  const opt = f ? canon(f, value) : null;
  return opt ? opt.en : value;
}

type ProductLd = {
  s: Settings;
  p: ProductRow;
  images: ProductImage[];
  variants: Variant[];
  kind: Kind;
  attrs: Record<string, string>;
  url: string;
  origin: string;
};

/** Properties of a listing that schema.org has a name for, per listing type; the rest go to additionalProperty. */
function typed(kind: Kind, a: Record<string, string>, u: UnitPrefs): { props: Node; used: string[] } {
  const props: Node = {};
  const used: string[] = [];
  const take = (key: string, prop: string, value: unknown) => {
    if (!a[key] || value === undefined || value === null || value === '') return;
    props[prop] = value;
    used.push(key);
  };
  const qty = (key: string, unitCode: string) => {
    const n = numberIn(a[key] ?? '');
    return n === null ? undefined : { '@type': 'QuantitativeValue', value: n, unitCode };
  };
  const brandOf = (key: string) => (a[key] ? { '@type': 'Brand', name: a[key] } : undefined);
  const condition = term(kind, 'condition', a.condition);

  switch (kind.id) {
    case 'vehicle':
      take('make', 'brand', brandOf('make'));
      take('model', 'model', a.model);
      take('variant', 'vehicleConfiguration', a.variant);
      take('year', 'vehicleModelDate', /^\d{4}$/.test((a.year ?? '').trim()) ? a.year.trim() : a.year);
      take('mileage', 'mileageFromOdometer', qty('mileage', u.distanceUnit === 'mi' ? 'SMI' : 'KMT'));
      take('transmission', 'vehicleTransmission', enWord(kind, 'transmission', a.transmission));
      take('fuel', 'fuelType', enWord(kind, 'fuel', a.fuel));
      take('engine', 'vehicleEngine', a.engine ? { '@type': 'EngineSpecification', name: a.engine } : undefined);
      take('body', 'bodyType', enWord(kind, 'body', a.body));
      take('colour', 'color', a.colour);
      take('condition', 'itemCondition', condition);
      take('seats', 'seatingCapacity', numberIn(a.seats ?? '') ?? undefined);
      take('drive', 'driveWheelConfiguration', term(kind, 'drive', a.drive) ?? enWord(kind, 'drive', a.drive));
      take('owners', 'numberOfPreviousOwners', numberIn(a.owners ?? '') ?? undefined);
      break;
    case 'fashion': {
      take('brand', 'brand', brandOf('brand'));
      take('size', 'size', a.size);
      take('colour', 'color', a.colour);
      take('material', 'material', a.material);
      take('condition', 'itemCondition', condition);
      const gf = kind.fields.find((f) => f.key === 'gender');
      const g = gf && a.gender ? canon(gf, a.gender)?.schema : undefined;
      take('gender', 'audience', g ? { '@type': 'PeopleAudience', suggestedGender: g } : undefined);
      break;
    }
    case 'food':
      take('halal', 'suitableForDiet', term(kind, 'halal', a.halal));
      break;
    case 'service':
      take('serviceType', 'serviceType', a.serviceType);
      take('area', 'areaServed', a.area);
      break;
    default:
      take('brand', 'brand', brandOf('brand'));
      take('model', 'model', a.model);
      take('colour', 'color', a.colour);
      take('material', 'material', a.material);
      take('size', 'size', a.size);
      take('weight', 'weight', qty('weight', 'KGM'));
      take('condition', 'itemCondition', condition);
      take('gtin', 'gtin', /^\d{8,14}$/.test((a.gtin ?? '').replace(/\s/g, '')) ? a.gtin.replace(/\s/g, '') : undefined);
  }
  return { props, used };
}

export function productNode({ s, p, images, variants, kind, attrs, url, origin }: ProductLd): Node {
  const u: UnitPrefs = { distanceUnit: s.seo.distanceUnit, areaUnit: s.seo.areaUnit };
  const lang: Lang = ui(s).lang;
  const split = splitSpecs(kind, attrs, parseSpecs(p.specs));
  const { props, used } = typed(kind, split.attrs, u);
  const extra = [
    ...kind.fields
      .filter((f) => split.attrs[f.key] && !used.includes(f.key) && f.key !== 'priceUnit')
      .map((f) => ({ '@type': 'PropertyValue', name: f.label[lang], value: display(f, split.attrs[f.key], lang, u, s.locale) })),
    ...split.specs.map(([name, value]) => ({ '@type': 'PropertyValue', name, value })),
  ];

  // The offer: one price, or the range of the options' prices.
  const isService = kind.id === 'service';
  const leased = kind.id === 'rental' || (kind.id === 'property' && /^(rent|lease|sewa|disewa)/i.test(split.attrs.listing ?? ''));
  const unitField = kind.fields.find((f) => f.key === 'priceUnit');
  const unit = unitField && split.attrs.priceUnit ? canon(unitField, split.attrs.priceUnit) : null;
  const priced = variants.map((v) => v.price_cents ?? p.price_cents).filter((n): n is number => n !== null);
  const low = priced.length ? Math.min(...priced) : p.price_cents;
  const high = priced.length ? Math.max(...priced) : p.price_cents;
  const base = {
    url,
    priceCurrency: s.currency,
    availability: S + AVAILABILITY[p.availability as Availability],
    itemCondition: isService ? undefined : props.itemCondition,
    seller: { '@id': storeId(origin) },
    businessFunction: leased ? `${S}LeaseOut` : undefined,
    areaServed: isService ? undefined : s.seo.areaServed || undefined,
  };
  let offers: Node | undefined;
  if (low !== null && high !== null && high > low) {
    offers = { '@type': 'AggregateOffer', ...base, lowPrice: money(low), highPrice: money(high), offerCount: variants.length };
  } else if (low !== null) {
    offers = {
      '@type': 'Offer',
      ...base,
      price: money(low),
      priceSpecification:
        unit && unit.v !== 'from'
          ? { '@type': 'UnitPriceSpecification', price: money(low), priceCurrency: s.currency, unitCode: unit.schema, unitText: unit.en, referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: unit.schema } }
          : unit?.v === 'from'
            ? { '@type': 'PriceSpecification', minPrice: money(low), priceCurrency: s.currency }
            : undefined,
    };
  }

  const imgs = images.length ? images.map((i) => i.key) : p.image_key ? [p.image_key] : [];
  const pictures = imgs.filter((k) => k && !k.startsWith('ph:') && !/\.svg$/i.test(k)).map((k) => origin + mediaUrl(k));
  const node: Node = {
    '@type': kind.schema,
    '@id': `${url}#listing`,
    url,
    name: p.title,
    description: p.summary || p.description.split(/\n\s*\n/)[0]?.slice(0, 500),
    image: pictures,
    sku: isService ? undefined : p.sku || undefined,
    category: p.category_name || undefined,
    ...props,
    additionalProperty: extra,
    offers,
  };
  // Where it is (template 1.11): its own place, or the store's entry for listings at the store.
  const pl = placeOf(p, s);
  if (isService) {
    node.provider = { '@id': storeId(origin) };
    if (pl && !pl.fromStore) node.areaServed = placeNode(pl, s);
    else if (!node.areaServed && s.seo.areaServed) node.areaServed = s.seo.areaServed;
  } else if (offers && pl) {
    offers.availableAtOrFrom = pl.fromStore && !pl.address ? { '@id': storeId(origin) } : placeNode(pl, s);
  }
  return node;
}

/** A listing's own place as schema.org Place (street address only if the owner gave one). */
function placeNode(pl: Place, s: Settings): Node {
  return {
    '@type': 'Place',
    address: {
      '@type': 'PostalAddress',
      streetAddress: pl.address || undefined,
      addressLocality: pl.town || undefined,
      addressRegion: stateName(pl.state, 'en') || undefined,
      addressCountry: s.seo.country || 'MY',
    },
  };
}

/** A short description from a listing's key facts, for listings without a summary. */
export function factsSentence(facts: { label: string; value: string }[], max = 6) {
  return facts.slice(0, max).map((f) => `${f.label}: ${f.value}`).join(' · ');
}
