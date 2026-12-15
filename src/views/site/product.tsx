import { mapsHref, placeLabel, placeOf } from '../../lib/location';
import { raw } from 'hono/html';
import type { ProductImage, ProductRow, Settings, Variant } from '../../lib/types';
import { contactLinks, formatPrice, mediaUrl, parseSpecs, shareImage } from '../../lib/util';
import { href, tr, ui } from '../../lib/i18n';
import { facts, kindById, kindOf, parseAttrs, priceUnit, splitSpecs, type UnitPrefs } from '../../lib/kinds';
import { parseFaqs } from '../../lib/save';
import { breadcrumbNode, factsSentence, faqNode, jsonLd, productNode, storeNode } from '../../lib/structured';
import { availabilityLabel, words } from '../../lib/wording';
import { IconPin, IconShare, contactIcon } from '../icons';
import { Paragraphs, ProductCard } from './components';
import { Layout, Monogram } from './layout';
import type { PublicReview } from '../../lib/reviews';
import { ListingReviews } from './reviews';

const variantLabel = (v: Pick<Variant, 'option1' | 'option2'>) => [v.option1, v.option2].filter(Boolean).join(' / ');
const unique = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** Which variant an option button leads to, given the current selection. */
function targetFor(variants: Variant[], current: Variant, which: 1 | 2, value: string) {
  if (which === 1) return variants.find((v) => v.option1 === value && v.option2 === current.option2) ?? variants.find((v) => v.option1 === value);
  return variants.find((v) => v.option2 === value && v.option1 === current.option1) ?? variants.find((v) => v.option2 === value);
}

type Props = { s: Settings; p: ProductRow; images: ProductImage[]; variants: Variant[]; selectedId: number | null; related: ProductRow[]; url: string; reviews?: { items: PublicReview[]; total: number; average: number | null } };

export function ProductPage({ s, p, images, variants, selectedId, related, url, reviews }: Props) {
  const w = words(s);
  const t = tr(s);
  const h = (path: string) => href(s, path);
  // `url` is the main-language address; links shared from this page use the page's own language.
  const pageUrl = (() => { const x = new URL(url); x.pathname = h(x.pathname); return x.toString(); })();
  const imgs = images.length ? images : [{ id: 0, product_id: p.id, key: p.image_key ?? '', alt: '', sort: 0 }];
  const origin = new URL(url).origin;
  const selected = variants.find((v) => v.id === selectedId) ?? variants.find((v) => v.availability !== 'out_of_stock') ?? variants[0] ?? null;

  // What the page shows for the current selection (or the product itself when it has no options).
  const view = (v: Variant | null) => {
    const priceCents = v ? (v.price_cents ?? p.price_cents) : p.price_cents;
    const compareCents = v ? v.compare_cents : p.compare_cents;
    const title = v ? `${p.title} (${variantLabel(v)})` : p.title;
    const link = v ? `${pageUrl}?v=${v.id}` : pageUrl;
    const price = formatPrice(priceCents, s);
    const imageIndex = v?.image_id ? imgs.findIndex((i) => i.id === v.image_id) : -1;
    return {
      id: v?.id ?? null,
      o1: v?.option1 ?? '',
      o2: v?.option2 ?? '',
      price,
      ask: priceCents === null,
      compare: compareCents && priceCents !== null && compareCents > priceCents ? formatPrice(compareCents, s) : '',
      avail: v?.availability ?? p.availability,
      availLabel: availabilityLabel(s, v?.availability ?? p.availability),
      sku: v ? v.sku || p.sku : p.sku,
      image: imageIndex,
      url: link,
      links: Object.fromEntries(contactLinks(s, { title, price, url: link }).map((l) => [l.method, l.href])),
    };
  };
  const current = view(selected);
  const links = contactLinks(s, { title: selected ? `${p.title} (${variantLabel(selected)})` : p.title, price: current.price, url: current.url });
  const lang = ui(s).lang;
  // Where it is (template 1.11): its own place, else the store's.
  const place = placeOf(p, s);
  const kind = kindOf(p, s.defaultKind);
  const units: UnitPrefs = { distanceUnit: s.seo.distanceUnit, areaUnit: s.seo.areaUnit };
  const split = splitSpecs(kind, parseAttrs(p.attrs), parseSpecs(p.specs));
  const keyFacts = facts(kind, split.attrs, lang, units, s.locale, true);
  const allFacts = facts(kind, split.attrs, lang, units, s.locale);
  const specs: [string, string][] = [...allFacts.map((f): [string, string] => [f.label, f.value]), ...split.specs];
  const unit = priceUnit(kind, split.attrs, lang);
  const faqs = parseFaqs(p.faqs);
  const description = p.summary || factsSentence(keyFacts);
  const o1Values = unique(variants.map((v) => v.option1));
  const o2Values = unique(variants.map((v) => v.option2));
  const crumbs: [string, string][] = [[s.storeName, `${origin}${h('/')}`], [t('All {many}', w), `${origin}${h('/products')}`]];
  if (p.category_slug) crumbs.push([p.category_name ?? '', `${origin}${h(`/products?category=${p.category_slug}`)}`]);
  crumbs.push([p.title, pageUrl]);
  const listing = productNode({ s, p, images: imgs, variants, kind, attrs: split.attrs, url: pageUrl, origin });
  const minCents = p.price_min_cents ?? p.price_cents;
  const head = (
    <>
      {minCents !== null && <meta property="product:price:amount" content={(minCents / 100).toFixed(2)} />}
      {minCents !== null && <meta property="product:price:currency" content={s.currency} />}
      {s.seo.ai !== 'none' && <link rel="alternate" type="text/markdown" href={`${pageUrl.split('?')[0]}.md`} />}
      {jsonLd([listing, breadcrumbNode(crumbs), faqNode(faqs, pageUrl, `${pageUrl}#listing`), storeNode(s, origin, kindById(s.defaultKind))])}
    </>
  );

  const optionGroup = (name: string, values: string[], which: 1 | 2) => (
    <fieldset class="opt">
      <legend>
        {name}: <strong data-opt-current={which}>{which === 1 ? selected?.option1 : selected?.option2}</strong>
      </legend>
      <div class="opt-values">
        {values.map((value) => {
          const target = selected && targetFor(variants, selected, which, value);
          const isCurrent = (which === 1 ? selected?.option1 : selected?.option2) === value;
          const exact = target && (which === 1 ? target.option2 === selected?.option2 : target.option1 === selected?.option1);
          return (
            <a
              class={`opt-btn${target?.availability === 'out_of_stock' ? ' is-out' : ''}${exact ? '' : ' is-other'}`}
              href={target ? `?v=${target.id}` : undefined}
              aria-current={isCurrent ? 'true' : undefined}
              data-opt={which}
              data-value={value}
              rel="nofollow"
            >
              {value}
            </a>
          );
        })}
      </div>
    </fieldset>
  );

  return (
    <Layout s={s} nav="product" title={p.title} description={description} image={shareImage(origin, s, imgs[0].key)} canonical={url} ogType="product" head={head}>
      <article class="product" data-product-id={p.id} data-variant-id={selected?.id ?? ''}>
        <nav class="crumbs" aria-label={t('Breadcrumb')}>
          <a href={h('/products')}>{t('All {many}', w)}</a>
          {p.category_slug && (
            <>
              <span aria-hidden="true">/</span>
              <a href={h(`/products?category=${p.category_slug}`)}>{p.category_name}</a>
            </>
          )}
        </nav>

        <div class="product-main">
          <div class="gallery" data-gallery data-start={current.image > 0 ? current.image : 0}>
            <div class="gallery-track" tabindex={0} aria-label={t('{One} photos', w)}>
              {imgs.map((img, i) => (
                <figure class="gallery-slide" style={i === 0 ? `view-transition-name:p-${p.id}` : undefined}>
                  <img src={mediaUrl(img.key)} alt={img.alt || t('{title}, photo {n}', { title: p.title, n: i + 1 })} width={800} height={800} loading={i === 0 ? 'eager' : 'lazy'} />
                </figure>
              ))}
            </div>
            {imgs.length > 1 && (
              <div class="gallery-thumbs" aria-label={t('Choose photo')}>
                {imgs.map((img, i) => (
                  <button type="button" aria-current={i === 0 ? 'true' : undefined} aria-label={t('Show photo {n}', { n: i + 1 })} data-index={i}>
                    <img src={mediaUrl(img.key)} alt="" width={120} height={120} loading="lazy" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div class="product-info">
            <h1 class="product-title">{p.title}</h1>
            <div class="product-price">
              <span class="price">
                {unit.before && <span class="price-unit" hidden={current.ask}>{unit.before}</span>}
                <span class={current.ask ? 'price-ask' : ''} data-v="price">{current.price}</span>
                {unit.after && <span class="price-unit" hidden={current.ask}>{unit.after}</span>}
                <s class="price-was" data-v="compare" hidden={!current.compare}>{current.compare}</s>
              </span>
              <span class={`stock stock-${current.avail}`} data-v="stock">{current.availLabel}</span>
            </div>
            {place && (
              <p class="product-place" data-place>
                <span>📍 {placeLabel(place, lang)}</span>{' '}
                <a class="link" href={mapsHref(place, s.seo.country)} target="_blank" rel="noopener" data-maps>{t('Open in Maps')}</a>
                {place.address && <span class="product-address" data-place-address>{place.address}</span>}
              </p>
            )}
            {keyFacts.length > 0 && (
              <ul class="keyfacts" aria-label={t('Key facts')}>
                {keyFacts.map((f) => (
                  <li data-fact={f.key}><span class="keyfacts-label">{f.label}</span> <strong>{f.value}</strong></li>
                ))}
              </ul>
            )}
            {p.summary && <p class="product-summary">{p.summary}</p>}

            {selected && (
              <div class="options">
                {optionGroup(p.option1_name, o1Values, 1)}
                {p.option2_name && o2Values.length > 0 && optionGroup(p.option2_name, o2Values, 2)}
                {raw(
                  `<script type="application/json" id="variant-data">${JSON.stringify({
                    variants: variants.map((v) => view(v)),
                  }).replace(/</g, '\\u003c')}</script>`,
                )}
              </div>
            )}

            <section class="ask" aria-labelledby="ask-h">
              <h2 id="ask-h">{t('Ask about this {one}', w)}</h2>
              {links.length ? (
                <>
                  <div class="ask-buttons">
                    {links.map((l) => (
                      <a class={`btn btn-contact c-${l.method}`} href={l.href} target={l.method === 'whatsapp' ? '_blank' : undefined} rel="noopener" data-track={l.method}>
                        {contactIcon(l.method)} <span>{l.method === 'call' ? t('Call {phone}', { phone: s.phone }) : l.method === 'sms' ? t('Send SMS') : l.method === 'email' ? t('Send email') : t('Chat on WhatsApp')}</span>
                      </a>
                    ))}
                  </div>
                  <p class="muted small">
                    {selected
                      ? t('Your message will include a link to this {one} and the option you picked, so the seller knows what you are asking about.', w)
                      : t('Your message will include a link to this {one}, so the seller knows what you are asking about.', w)}
                  </p>
                </>
              ) : (
                <p class="muted">{t('The seller has not added contact details yet.')}</p>
              )}
              <button type="button" class="btn btn-ghost share-btn" data-share data-title={p.title} data-url={current.url}>
                <IconShare size={18} /> {t('Share this {one}', w)}
              </button>
            </section>

            <p class="muted small" data-v="sku-line" hidden={!current.sku}>
              {t('{One} code:', w)} <span data-v="sku">{current.sku}</span>
            </p>
          </div>
        </div>

        <div class="product-more">
          <section class="product-desc">
            <h2>{t('Details')}</h2>
            {p.description ? <Paragraphs text={p.description} /> : <p class="muted">{t('No further details yet.')}</p>}
          </section>
          {specs.length > 0 && (
            <section class="product-specs">
              <h2>{t('Specifications')}</h2>
              <dl>
                {specs.map(([k, v]) => (
                  <div><dt>{k}</dt><dd>{v}</dd></div>
                ))}
              </dl>
            </section>
          )}
          <aside class="seller-card" aria-label={t('Seller')}>
            <div class="seller-card-head">
              <Monogram s={s} size={48} />
              <div>
                <strong>{s.storeName}</strong>
                {s.ownerName && <span class="muted">{s.ownerName}{s.ownerRole ? `, ${s.ownerRole}` : ''}</span>}
              </div>
            </div>
            {s.address && <p class="seller-card-line"><IconPin size={18} /> {s.address}</p>}
            <a class="link" href={h('/about')}>{t('About the seller')}</a>
          </aside>
        </div>

        {faqs.length > 0 && (
          <section class="section product-faq" id="questions" aria-labelledby="faq-h">
            <h2 id="faq-h">{t('Questions and answers')}</h2>
            <div class="faq">
              {faqs.map(([q, a], i) => (
                <details open={i === 0}>
                  <summary>{q}</summary>
                  <Paragraphs text={a} />
                </details>
              ))}
            </div>
          </section>
        )}

        {reviews && <ListingReviews s={s} items={reviews.items} total={reviews.total} average={reviews.average} />}

        {related.length > 0 && (
          <section class="section related">
            <div class="section-head">
              <h2>{p.category_name ? t('More in {category}', { category: p.category_name }) : t('You may also like')}</h2>
              {p.category_slug && <a class="link" href={h(`/products?category=${p.category_slug}`)}>{t('See all')}</a>}
            </div>
            <div class="rail">
              {related.map((r) => (
                <ProductCard p={r} s={s} />
              ))}
            </div>
          </section>
        )}
      </article>

      {links.length > 0 && (
        <div class="contactbar" aria-label={t('Contact the seller')}>
          <span class="contactbar-label">{t('Ask the seller')}</span>
          <div class="contactbar-btns">
            {links.map((l) => (
              <a class={`btn btn-contact c-${l.method}`} href={l.href} target={l.method === 'whatsapp' ? '_blank' : undefined} rel="noopener" aria-label={l.label} data-track={l.method}>
                {contactIcon(l.method, 22)}
                <span>{l.label}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}
