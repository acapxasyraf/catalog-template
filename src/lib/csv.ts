import { cleanMapUrl, normaliseLocation, parseOldLocation, stateCode, stateName } from './location';
import { msg, type T } from './i18n';
import type { ProductInput, VariantInput } from './save';
import { parseFaqs, parseSpecLines } from './save';
import { KINDS, fieldForLabel, isKind, kindOf, parseAttrs, type Kind } from './kinds';
import type { Category, ProductImage, ProductRow, Settings, Variant } from './types';
import { AVAILABILITY, parseMoney, parseSpecs } from './util';
import { WORDING_PRESETS } from './wording';

/* ---------------- RFC 4180 CSV ---------------- */

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const src = text.replace(/^﻿/, ''); // Excel adds a byte-order mark
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  // Prefix formula-like values so spreadsheets don't execute them (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

/* ---------------- Column format ---------------- */

export const COLUMNS = [
  'id', 'slug', 'title', 'summary', 'description', 'category', 'price', 'compare_price', 'availability', 'sku',
  'featured', 'published', 'specs', 'images', 'option1_name', 'option2_name', 'variants', 'type', 'details',
  'state', 'town', 'address', 'map_link',
  'lowest_price', 'private_note',
] as const;

export const COLUMN_HELP: [string, string][] = [
  ['id', msg('Leave empty for new rows. Rows with an id or an existing slug update that listing.')],
  ['title', msg('Required for new rows.')],
  ['category', msg('Category name. New names create a category.')],
  ['price, compare_price', msg('Numbers like 45 or 45.50. Leave price empty for “Price on request”.')],
  ['availability', msg('in_stock, low_stock, out_of_stock or preorder (or the labels shown in the admin).')],
  ['featured, published', msg('yes or no.')],
  ['specs', msg('Label: value pairs separated by |, e.g. Material: Stoneware | Size: 18 cm')],
  ['images', msg('Photo addresses separated by |. Web addresses are downloaded into your store.')],
  ['option1_name, option2_name', msg('Option names such as Size and Colour. Leave empty when there are no options.')],
  ['variants', msg('One entry per option, separated by |. Each entry: values; price; availability; SKU. Example: Small / Blue; 45.00; in_stock; VAS-S-B | Large / Blue; 65.00; low_stock; VAS-L-B')],
  ['type', msg('Listing type: general, vehicle, electronics, fashion, food, property, service or rental. Leave empty to use the category’s type.')],
  ['details', msg('Detail fields of the type, Label: value pairs separated by |, e.g. Make: Toyota | Year: 2019 | Mileage: 45000. Labels the type does not have are kept as specifications.')],
  ['state, town, address, map_link', msg('Where the {one} is: a Malaysian state (English or Malay name), a town, an optional street address and a map link starting with https://. Leave them empty for the store’s own place.')],
  ['lowest_price, private_note', msg('Only for you and your sales team; buyers never see them.')],
];

const fmtMoney = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2));

export function exportRow(origin: string, p: ProductRow & { category_name?: string | null }, images: ProductImage[], variants: Variant[], kind: Kind, lang: 'en' | 'ms' = 'en') {
  const attrs = parseAttrs(p.attrs);
  const details = kind.fields.filter((f) => attrs[f.key]).map((f) => `${f.label.en}: ${attrs[f.key]}`).join(' | ');
  const imageRefs = images.map((i) => (i.key.startsWith('ph:') ? i.key : `${origin}/media/${i.key}`));
  const variantText = variants
    .map((v) => [[v.option1, v.option2].filter(Boolean).join(' / '), fmtMoney(v.price_cents), v.availability, v.sku].join('; '))
    .join(' | ');
  return [
    p.id, p.slug, p.title, p.summary, p.description, p.category_name ?? '', fmtMoney(p.price_cents), fmtMoney(p.compare_cents),
    p.availability, p.sku, p.featured ? 'yes' : 'no', p.published ? 'yes' : 'no',
    parseSpecs(p.specs).map(([k, v]) => `${k}: ${v}`).join(' | '), imageRefs.join(' | '), p.option1_name, p.option2_name, variantText,
    p.kind, details,
    stateName(p.state ?? '', lang), p.town ?? '', p.address ?? '', p.map_url ?? '',
    fmtMoney(p.lowest_cents ?? null), p.private_note ?? '',
  ];
}

/* ---------------- Rows -> products ---------------- */

const yes = (v: string) => /^(1|y|yes|true|on|visible)$/i.test(v.trim());
// Accepts the state names and every preset's labels ("In stock", "Sold", "Open for booking"…).
const AVAIL_BY_LABEL: Record<string, string> = Object.fromEntries(
  WORDING_PRESETS.flatMap((p) => Object.entries(p.wording.availabilityLabels).map(([k, v]) => [v.toLowerCase(), k])),
);
const availability = (v: string) => {
  const s = v.trim().toLowerCase().replace(/\s+/g, '_');
  if (s in AVAILABILITY) return s;
  return AVAIL_BY_LABEL[v.trim().toLowerCase()] ?? null;
};

export type PlannedRow = {
  line: number; // 1-based line in the file, counting the header
  action: 'create' | 'update' | 'error';
  targetId: number | null;
  title: string;
  errors: string[];
  input: ProductInput | null;
  categoryName: string | null; // to create if missing
  images: string[] | null; // null = column absent, leave photos as they are
  variantsGiven: boolean; // false = column absent, keep the product's current variants
  /** Owner-only fields (template 1.8); a column left out keeps the current value. */
  privateFields: { lowest_cents?: number | null; private_note?: string };
};

type Existing = Map<string, ProductRow>; // by id and by slug

/**
 * Validates the sheet and works out what each row will do. Writes nothing.
 * Columns missing from the header keep the product's current values.
 */
export function planImport(rows: string[][], existingById: Existing, existingBySlug: Existing, categories: Category[], t: T, defaultKind = 'general', country = 'MY', home?: Pick<Settings, 'seo'>): { header: string[]; plan: PlannedRow[]; fatal: string | null } {
  if (!rows.length) return { header: [], plan: [], fatal: t('The file is empty.') };
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  if (!header.includes('title') && !header.includes('id') && !header.includes('slug')) {
    return { header, plan: [], fatal: t('The first row must be column names, including at least “title”. Download the template to see the format.') };
  }
  const has = (c: string) => header.includes(c);
  const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
  const plan: PlannedRow[] = [];
  rows.slice(1).forEach((r, idx) => {
    const get = (c: string) => (has(c) ? (r[header.indexOf(c)] ?? '').trim() : '');
    const errors: string[] = [];
    let oldPlace: ReturnType<typeof parseOldLocation> | null = null;
    const idText = get('id');
    const existing = (idText && existingById.get(idText)) || (get('slug') && existingBySlug.get(get('slug').toLowerCase())) || null;
    if (idText && !existingById.get(idText)) errors.push(t('Nothing with id {id}.', { id: idText }));
    const base: ProductInput = existing
      ? {
          title: existing.title, slug: existing.slug, summary: existing.summary, description: existing.description,
          price_cents: existing.price_cents, compare_cents: existing.compare_cents, category_id: existing.category_id, sku: existing.sku,
          availability: existing.availability, featured: !!existing.featured, published: !!existing.published, specs: parseSpecs(existing.specs),
          option1_name: existing.option1_name, option2_name: existing.option2_name, variants: [],
          kind: existing.kind ?? '', attrs: parseAttrs(existing.attrs), faqs: parseFaqs(existing.faqs),
        }
      : {
          title: '', summary: '', description: '', price_cents: null, compare_cents: null, category_id: null, sku: '',
          availability: 'in_stock', featured: false, published: true, specs: [], option1_name: '', option2_name: '', variants: [],
          kind: '', attrs: {}, faqs: [],
        };
    const input = { ...base };
    if (has('title')) input.title = get('title');
    if (has('slug') && get('slug')) input.slug = get('slug');
    if (has('summary')) input.summary = get('summary');
    if (has('description')) input.description = get('description').replace(/\\n/g, '\n');
    if (has('sku')) input.sku = get('sku');
    if (has('price')) {
      input.price_cents = parseMoney(get('price'));
      if (get('price') && input.price_cents === null) errors.push(t('Price “{price}” is not a number.', { price: get('price') }));
    }
    if (has('compare_price')) input.compare_cents = parseMoney(get('compare_price'));
    if (has('availability') && get('availability')) {
      const a = availability(get('availability'));
      if (a) input.availability = a;
      else errors.push(t('Availability “{value}” is not one of in_stock, low_stock, out_of_stock, preorder.', { value: get('availability') }));
    }
    if (has('featured')) input.featured = yes(get('featured'));
    if (has('published')) input.published = get('published') === '' ? true : yes(get('published'));
    if (has('specs')) input.specs = parseSpecLines(get('specs'), /\|/);
    let categoryName: string | null = null;
    if (has('category')) {
      const name = get('category');
      if (!name) input.category_id = null;
      else {
        const c = catByName.get(name.toLowerCase());
        if (c) input.category_id = c.id;
        else categoryName = name.slice(0, 60);
      }
    }
    if (has('option1_name')) input.option1_name = get('option1_name');
    if (has('option2_name')) input.option2_name = get('option2_name');
    let variantsGiven = false;
    if (has('variants')) {
      variantsGiven = true;
      const vs: VariantInput[] = [];
      for (const entry of get('variants').split('|').map((s) => s.trim()).filter(Boolean)) {
        const [values = '', price = '', avail = '', sku = ''] = entry.split(';').map((s) => s.trim());
        const [o1 = '', o2 = ''] = values.split('/').map((s) => s.trim());
        const a = avail ? availability(avail) : 'in_stock';
        if (!a) errors.push(t('Option “{values}”: availability “{value}” is not recognised.', { values, value: avail }));
        if (price && parseMoney(price) === null) errors.push(t('Option “{values}”: price “{price}” is not a number.', { values, price }));
        vs.push({ option1: o1, option2: o2, price_cents: parseMoney(price), compare_cents: null, sku, availability: a ?? 'in_stock' });
      }
      if (vs.length && !input.option1_name) errors.push(t('Options are listed but option1_name is empty.'));
      input.variants = vs;
    }
    if (has('type')) {
      const v = get('type').toLowerCase();
      const k = KINDS.find((x) => x.id === v || x.name.en.toLowerCase() === v || x.name.ms.toLowerCase() === v);
      if (!v) input.kind = '';
      else if (k) input.kind = k.id;
      else errors.push(t('Type “{value}” is not one of general, vehicle, electronics, fashion, food, property, service, rental.', { value: get('type') }));
    }
    if (has('details') && get('details')) {
      // Labels are matched against the listing's type (its own, its category's, or the store's usual one).
      const cat = categories.find((c) => c.id === input.category_id);
      const kind = kindOf({ kind: isKind(input.kind) ? input.kind : '', category_kind: cat?.kind }, defaultKind);
      const attrs: Record<string, string> = {};
      for (const [label, value] of parseSpecLines(get('details'), /\|/)) {
        const f = fieldForLabel(kind, label);
        // Old files: property's former "Location" detail goes into the location (template 1.11), unless the type
        // has a field of its own for it (a service's "Area covered").
        if (!f && /^(location|lokasi|alamat|address)$/i.test(label.trim()) && value) {
          if (!get('state') && !get('town')) oldPlace = parseOldLocation(value);
          continue;
        }
        if (f) attrs[f.key] = value;
        else if (value) input.specs = [...input.specs, [label, value]];
      }
      input.attrs = attrs;
    }
    // Where it is (template 1.11): only the columns given change; the rest keeps its value.
    const locCols = ['state', 'town', 'address', 'map_link'].filter(has);
    if (locCols.length || oldPlace) {
      const was = existing ? { state: existing.state ?? '', town: existing.town ?? '', address: existing.address ?? '', map_url: existing.map_url ?? '' } : { state: '', town: '', address: '', map_url: '' };
      const loc = { ...was };
      if (oldPlace) Object.assign(loc, { state: oldPlace.state, town: oldPlace.town, address: oldPlace.address });
      if (has('state')) {
        const v = get('state');
        const code = country === 'MY' ? stateCode(v) : '';
        if (v && country === 'MY' && !code) errors.push(t('State “{value}” is not a state of Malaysia.', { value: v }));
        if (v || !oldPlace) loc.state = code;
      }
      if (has('town') && (get('town') || !oldPlace)) loc.town = get('town').slice(0, 60);
      if (has('address') && (get('address') || !oldPlace)) loc.address = get('address').slice(0, 200);
      if (has('map_link')) {
        const v = get('map_link');
        loc.map_url = cleanMapUrl(v);
        if (v && !loc.map_url) errors.push(t('Map link “{value}” must start with https://.', { value: v.slice(0, 60) }));
      }
      input.location = home ? normaliseLocation(loc, home) : loc;
    }
    const privateFields: PlannedRow['privateFields'] = {};
    if (has('lowest_price')) {
      privateFields.lowest_cents = parseMoney(get('lowest_price'));
      if (get('lowest_price') && privateFields.lowest_cents === null) errors.push(t('Price “{price}” is not a number.', { price: get('lowest_price') }));
    }
    if (has('private_note')) privateFields.private_note = get('private_note').replace(/\\n/g, '\n').slice(0, 2000);
    if (!input.title) errors.push(t('Title is empty.'));
    plan.push({
      line: idx + 2,
      action: errors.length ? 'error' : existing ? 'update' : 'create',
      targetId: existing?.id ?? null,
      title: input.title || get('slug') || '',
      errors,
      input: errors.length ? null : input,
      categoryName,
      images: has('images') ? get('images').split('|').map((s) => s.trim()).filter(Boolean) : null,
      variantsGiven,
      privateFields,
    });
  });
  return { header, plan, fatal: null };
}
