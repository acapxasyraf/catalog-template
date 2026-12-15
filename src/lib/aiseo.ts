import { placeLabel, placeOf } from './location';
/**
 * What search engines and AI assistants read besides the pages themselves:
 * - robots.txt, following the store's AI setting (all, answers only, none);
 * - /llms.txt, a plain summary of the store for AI assistants (llmstxt.org);
 * - /p/<slug>.md, each listing as Markdown, linked from its page;
 * - /feeds/products.xml, a Google Merchant Center feed of physical products;
 * - IndexNow pings, so Bing, Yandex, Naver, Seznam and others recrawl changed listings within minutes.
 */
import type { Category, ProductRow, Settings, Variant } from './types';
import { DAYS } from './types';
import { facts, kindById, kindOf, parseAttrs, priceUnit, splitSpecs, type Kind, type UnitPrefs } from './kinds';
import { contactLinks, formatPrice, formatPriceRange, intlNumber, mediaUrl, parseSpecs } from './util';
import { dateLocale, storeText, tr, ui } from './i18n';
import { availabilityLabel, words, type Availability } from './wording';
import { parseFaqs } from './save';
import { hoursGroups, storeFaqs } from './structured';

/* ---------------- robots.txt ---------------- */

/** Crawlers that collect text to train AI models. */
export const AI_TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Bytespider', 'meta-externalagent', 'Amazonbot', 'cohere-training-data-crawler', 'Diffbot', 'omgili'];
/** Crawlers and fetchers that look pages up to answer someone's question, with a link back. */
export const AI_ANSWER_BOTS = ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User'];

export function robotsTxt(s: Settings, origin: string) {
  const ai = s.seo.ai;
  const lines = [
    `# ${s.storeName}`,
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api/',
    `Content-Signal: search=yes, ai-input=${ai === 'none' ? 'no' : 'yes'}, ai-train=${ai === 'all' ? 'yes' : 'no'}`,
    '',
  ];
  const block = (bots: string[]) => [...bots.map((b) => `User-agent: ${b}`), 'Disallow: /', ''];
  if (ai !== 'all') lines.push('# AI training', ...block(AI_TRAINING_BOTS));
  if (ai === 'none') lines.push('# AI answers', ...block(AI_ANSWER_BOTS));
  lines.push(`Sitemap: ${origin}/sitemap.xml`, '');
  return lines.join('\n');
}

/* ---------------- Markdown ---------------- */

const mdEscape = (s: string) => s.replace(/([\\`*_[\]<>|])/g, '\\$1');
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

function contactLinesMd(s: Settings) {
  const t = tr(s);
  const out: string[] = [];
  if (s.whatsapp && s.contactMethods.whatsapp) out.push(`- WhatsApp: +${intlNumber(s.whatsapp, s.countryCode)} (https://wa.me/${intlNumber(s.whatsapp, s.countryCode)})`);
  if (s.phone && (s.contactMethods.call || s.contactMethods.sms)) out.push(`- ${t('Phone')}: +${intlNumber(s.phone, s.countryCode)}`);
  if (s.email && s.contactMethods.email) out.push(`- ${t('Email')}: ${s.email}`);
  return out;
}

function storeFactsMd(s: Settings) {
  const t = tr(s);
  const lang = ui(s).lang;
  const out: string[] = [];
  const place = [s.seo.street || s.address, s.seo.city, s.seo.region, s.seo.postcode].filter(Boolean).join(', ');
  if (place) out.push(`- ${t('Address')}: ${oneLine(place)}`);
  if (s.mapUrl) out.push(`- ${t('Map')}: ${s.mapUrl}`);
  if (s.seo.areaServed) out.push(`- ${t('Area served')}: ${oneLine(s.seo.areaServed)}`);
  const groups = hoursGroups(s.seo.hours);
  if (groups.length) {
    const day = (i: number) => new Intl.DateTimeFormat(dateLocale(lang), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i)));
    const text = groups.map((g) => {
      const a = DAYS.indexOf(g.days[0]);
      const b = DAYS.indexOf(g.days[g.days.length - 1]);
      return `${a === b ? day(a) : `${day(a)}–${day(b)}`} ${g.opens}–${g.closes}`;
    });
    const closed = DAYS.map((d, i) => (s.seo.hours[d] === 'closed' ? day(i) : '')).filter(Boolean);
    out.push(`- ${t('Opening hours')}: ${text.join('; ')}${closed.length ? `; ${t('Closed')}: ${closed.join(', ')}` : ''}`);
  } else if (s.hours) out.push(`- ${t('Opening hours')}: ${oneLine(s.hours)}`);
  if (s.since) out.push(`- ${t('Selling since {year}', { year: s.since })}`);
  out.push(`- ${t('Prices in {currency}', { currency: s.currency })}`);
  return out;
}

const units = (s: Settings): UnitPrefs => ({ distanceUnit: s.seo.distanceUnit, areaUnit: s.seo.areaUnit });

/** One line per listing for llms.txt: "[Title](url.md): RM 5,000 · 2021 · Automatic. Summary". */
function listingLine(s: Settings, p: ProductRow, base: string) {
  const kind = kindOf(p, s.defaultKind);
  const lang = ui(s).lang;
  const split = splitSpecs(kind, parseAttrs(p.attrs), parseSpecs(p.specs));
  const f = facts(kind, split.attrs, lang, units(s), s.locale, true).map((x) => x.value);
  const u = priceUnit(kind, split.attrs, lang);
  const price = [u.before, formatPriceRange(p, s), u.after].filter(Boolean).join(' ');
  const sold = p.availability === 'out_of_stock' ? ` (${availabilityLabel(s, 'out_of_stock')})` : '';
  const where = p.town || p.state ? placeLabel(placeOf(p, s)!, lang) : '';
  return `- [${mdEscape(p.title)}](${base}/p/${p.slug}.md): ${[price + sold, ...f, where].filter(Boolean).join(' · ')}${p.summary ? `. ${oneLine(p.summary)}` : ''}`;
}

export function llmsTxt(s: Settings, origin: string, categories: Category[], products: ProductRow[], total: number) {
  const t = tr(s);
  const w = words(s);
  const base = origin + ui(s).base;
  const about = storeText(s, 'about').split(/\n\s*\n/)[0]?.trim();
  const out = [`# ${s.storeName}`, '', `> ${oneLine(storeText(s, 'tagline'))}`, ''];
  if (about) out.push(oneLine(about), '');
  out.push(
    t('{store} lists {count} online. Buyers ask about a {one} by WhatsApp, phone or email; there is no checkout on the site.', { store: s.storeName, count: w.count(total), one: w.one }),
    '',
    ...storeFactsMd(s),
    ...contactLinesMd(s),
    '',
  );
  const cats = categories.filter((c) => (c.count ?? 0) > 0);
  if (cats.length) {
    out.push(`## ${t('Categories')}`, '');
    for (const c of cats) out.push(`- [${mdEscape(c.name)}](${base}/products?category=${encodeURIComponent(c.slug)}): ${w.count(c.count ?? 0)}${c.description ? `. ${oneLine(c.description)}` : ''}`);
    out.push('');
  }
  if (products.length) {
    out.push(`## ${w.Many}`, '');
    for (const p of products) out.push(listingLine(s, p, base));
    if (total > products.length) out.push(`- ${t('All {many}', w)}: ${base}/products (${t('newest {count} shown here', { count: products.length })})`);
    out.push('');
  }
  const faqs = storeFaqs(s);
  if (faqs.length) {
    out.push(`## ${t('Questions and answers')}`, '');
    for (const [q, a] of faqs) out.push(`### ${oneLine(q)}`, '', a.trim(), '');
  }
  out.push(`## ${t('Optional')}`, '', `- [${t('About the seller')}](${base}/about)`, `- [Sitemap](${origin}/sitemap.xml)`);
  if (products.some((p) => feedKind(kindOf(p, s.defaultKind)))) out.push(`- [${t('Product feed')}](${origin}/feeds/products.xml)`);
  return out.join('\n') + '\n';
}

export function productMarkdown(s: Settings, p: ProductRow, variants: Variant[], url: string) {
  const t = tr(s);
  const w = words(s);
  const lang = ui(s).lang;
  const kind = kindOf(p, s.defaultKind);
  const split = splitSpecs(kind, parseAttrs(p.attrs), parseSpecs(p.specs));
  const u = priceUnit(kind, split.attrs, lang);
  const all = facts(kind, split.attrs, lang, units(s), s.locale);
  const out = [`# ${p.title}`, ''];
  if (p.summary) out.push(`> ${oneLine(p.summary)}`, '');
  out.push(
    `- ${t('Price')}: ${[u.before, formatPriceRange(p, s), u.after].filter(Boolean).join(' ')}`,
    `- ${t('Availability')}: ${availabilityLabel(s, p.availability as Availability)}`,
  );
  const pl = placeOf(p, s);
  if (pl) out.push(`- ${t('Location')}: ${[placeLabel(pl, lang), pl.address].filter(Boolean).join(' · ')}`);
  if (p.category_name) out.push(`- ${t('Category')}: ${p.category_name}`);
  if (p.sku) out.push(`- ${t('{One} code:', w).replace(/:$/, '')}: ${p.sku}`);
  out.push(`- ${t('Page')}: ${url}`, '');
  if (all.length || split.specs.length) {
    out.push(`## ${t('Specifications')}`, '');
    for (const f of all) out.push(`- ${f.label}: ${f.value}`);
    for (const [k, v] of split.specs) out.push(`- ${k}${v ? `: ${v}` : ''}`);
    out.push('');
  }
  if (variants.length) {
    out.push(`## ${t('Options')}`, '');
    for (const v of variants) {
      const name = [v.option1, v.option2].filter(Boolean).join(' / ');
      out.push(`- ${name}: ${formatPrice(v.price_cents ?? p.price_cents, s)} (${availabilityLabel(s, v.availability as Availability)})`);
    }
    out.push('');
  }
  if (p.description.trim()) out.push(`## ${t('Details')}`, '', p.description.trim(), '');
  const faqs = parseFaqs(p.faqs);
  if (faqs.length) {
    out.push(`## ${t('Questions and answers')}`, '');
    for (const [q, a] of faqs) out.push(`### ${oneLine(q)}`, '', a.trim(), '');
  }
  out.push(`## ${t('Ask the seller')}`, '', `${s.storeName}. ${t('Mention this page so the seller knows what you are asking about.')}`, '', ...contactLinesMd(s), ...storeFactsMd(s).slice(0, 2), '');
  return out.join('\n');
}

/* ---------------- Product feed ---------------- */

/** Listing types Google Merchant Center accepts as ordinary products (not vehicles, property, services or rentals). */
export const feedKind = (k: Kind) => ['general', 'electronics', 'fashion', 'food'].includes(k.id);

const xmlEsc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]!).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const FEED_AVAILABILITY: Record<string, string> = { in_stock: 'in_stock', low_stock: 'in_stock', out_of_stock: 'out_of_stock', preorder: 'preorder' };

export function merchantFeed(s: Settings, origin: string, products: (ProductRow & { images?: string })[]) {
  const items = products
    .map((p) => {
      const kind = kindOf(p, s.defaultKind);
      const price = p.price_min_cents ?? p.price_cents;
      if (!feedKind(kind) || price === null) return '';
      const a = splitSpecs(kind, parseAttrs(p.attrs), parseSpecs(p.specs)).attrs;
      const keys = (p.images ?? p.image_key ?? '').split('\n').filter((k) => k && !k.startsWith('ph:') && !/\.svg$/i.test(k));
      if (!keys.length) return '';
      const condition = /^(used|second|terpakai|pre-?owned)/i.test(a.condition ?? '') ? 'used' : /^(refurb|diperbaharui)/i.test(a.condition ?? '') ? 'refurbished' : 'new';
      const gtin = (a.gtin ?? '').replace(/\s/g, '');
      const tag = (name: string, value: string | undefined | null) => (value ? `<g:${name}>${xmlEsc(value)}</g:${name}>` : '');
      return [
        '<item>',
        tag('id', p.sku || `p${p.id}`),
        `<title>${xmlEsc(p.title)}</title>`,
        `<description>${xmlEsc(oneLine(p.summary || p.description).slice(0, 4900))}</description>`,
        `<link>${xmlEsc(`${origin}/p/${p.slug}`)}</link>`,
        tag('image_link', origin + mediaUrl(keys[0])),
        ...keys.slice(1, 10).map((k) => tag('additional_image_link', origin + mediaUrl(k))),
        tag('availability', FEED_AVAILABILITY[p.availability] ?? 'in_stock'),
        tag('price', `${(price / 100).toFixed(2)} ${s.currency}`),
        tag('condition', condition),
        tag('brand', a.brand),
        /^\d{8,14}$/.test(gtin) ? tag('gtin', gtin) : '',
        !/^\d{8,14}$/.test(gtin) && !a.brand ? tag('identifier_exists', 'no') : '',
        tag('product_type', p.category_name),
        tag('item_group_id', p.price_min_cents !== p.price_max_cents ? `p${p.id}` : ''),
        tag('color', a.colour),
        tag('size', a.size),
        tag('material', a.material),
        '</item>',
      ].filter(Boolean).join('');
    })
    .filter(Boolean);
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>${xmlEsc(s.storeName)}</title>
<link>${xmlEsc(`${origin}/`)}</link>
<description>${xmlEsc(s.tagline)}</description>
${items.join('\n')}
</channel>
</rss>
`;
}

/* ---------------- IndexNow ---------------- */

export const newIndexNowKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/** Hosts that are never announced: local development and preview addresses. */
const privateHost = (host: string) => /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host) || host.endsWith('.local');

/**
 * Tells IndexNow-enabled search engines (Bing, Yandex, Naver, Seznam, Yep) that these addresses changed.
 * Fire and forget: a failure only means they find the change on their next visit.
 */
export async function pingIndexNow(s: Settings, origin: string, paths: string[]) {
  const host = new URL(origin).hostname;
  if (!s.seo.indexNow || !/^[a-f0-9]{32}$/.test(s.seo.indexNowKey) || privateHost(host) || !paths.length) return;
  const urlList = [...new Set(paths)].slice(0, 1000).map((p) => origin + p);
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host, key: s.seo.indexNowKey, keyLocation: `${origin}/${s.seo.indexNowKey}.txt`, urlList }),
  });
  if (!res.ok && res.status !== 202) console.error('IndexNow', res.status, await res.text().catch(() => ''));
}

/** The store's usual type, for pages that are not about one listing. */
export const storeKind = (s: Settings) => kindById(s.defaultKind);
