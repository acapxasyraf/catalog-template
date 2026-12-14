import { raw } from 'hono/html';
import type { Category, ProductImage, ProductRow, Settings } from '../../lib/types';
import { tr } from '../../lib/i18n';
import { qrSvg } from '../../lib/qr';
import type { Member } from '../../lib/team';
import { formatPrice, formatPriceRange, mediaUrl } from '../../lib/util';
import { availabilityLabels, words, type Availability } from '../../lib/wording';
import { IconSearch, IconWhatsapp } from '../icons';
import { Pagination, cardFacts } from '../site/components';
import { AdminLayout } from './layout';
import { AskReview, Stars } from './reviews';
import type { PublicReview } from '../../lib/reviews';

/** A salesperson's own link to a page of the store: buyers who open it reach them. */
export const repUrl = (origin: string, m: Pick<Member, 'code'>, path = '/') =>
  path === '/' ? `${origin}/s/${m.code}` : `${origin}${path}?s=${encodeURIComponent(m.code)}`;

/** Opens WhatsApp with the text ready to send to a buyer the salesperson picks. */
const waShare = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

export type StockItem = ProductRow & { category_name?: string | null };

function ShareButtons({ s, url, text, label }: { s: Settings; url: string; text: string; label: string }) {
  const t = tr(s);
  return (
    <span class="share-buttons">
      <a class="btn btn-sm btn-wa" href={waShare(`${text}\n${url}`)} target="_blank" rel="noopener" data-share-wa aria-label={t('Share {title} on WhatsApp', { title: label })}>
        <IconWhatsapp size={16} /> <span>{t('Share')}</span>
      </a>
      <button type="button" class="btn btn-sm btn-outline" data-copy-text={url} data-done={t('Copied')}>{t('Copy link')}</button>
    </span>
  );
}

export function StockRow({ s, origin, m, p }: { s: Settings; origin: string; m: Member; p: StockItem }) {
  const t = tr(s);
  const labels = availabilityLabels(s);
  const url = repUrl(origin, m, `/p/${p.slug}`);
  const price = formatPriceRange(p, s);
  const mine = p.added_by === m.id;
  return (
    <li class="stock-row" data-stock={p.slug}>
      <a class="stock-main" href={`/admin/stock/${p.id}`}>
        <img src={mediaUrl(p.image_key)} alt="" width={64} height={64} loading="lazy" />
        <span class="stock-text">
          <strong>{p.title}</strong>
          <span class="muted small">{p.category_name ?? ''}</span>
          <span class="stock-price">{price}</span>
          {m.perms.lowest && p.lowest_cents != null && <span class="stock-lowest small" data-lowest>{t('Lowest: {price}', { price: formatPrice(p.lowest_cents, s) })}</span>}
          <span class="stock-badges">
            {!p.published && <span class="badge" data-not-on-site>{mine ? t('Added by you: waiting for the owner') : t('Not on the site')}</span>}
            {p.availability !== 'in_stock' && <span class="badge badge-warn">{labels[p.availability as Availability]}</span>}
          </span>
        </span>
      </a>
      <span class="stock-actions">
        {p.published ? <ShareButtons s={s} url={url} text={`${p.title}${price ? ` — ${price}` : ''}`} label={p.title} /> : null}
        <AskReview s={s} product={p.id} back="/admin/stock" />
        {m.perms.edit && <a class="btn btn-sm btn-ghost" href={`/admin/products/${p.id}`}>{t('Edit')}</a>}
      </span>
    </li>
  );
}

export function SalesHome({ s, origin, m, leads, newest, reviews }: { s: Settings; origin: string; m: Member; leads: { week: number; fresh: number } | null; newest: StockItem[]; reviews?: { items: PublicReview[]; total: number; average: number | null } | null }) {
  const t = tr(s);
  const w = words(s);
  const link = repUrl(origin, m);
  return (
    <AdminLayout s={s} title={t('Hi {name}', { name: m.name.split(/\s+/)[0] ?? m.name })} section="dashboard">
      <section class="panel rep-link" data-tour="rep-link">
        <h2>{t('Your link')}</h2>
        <p class="muted small">{t('Buyers who open it reach you on WhatsApp, and every enquiry they make counts as yours for 30 days.')}</p>
        <div class="copy-row">
          <input readonly value={link} data-copy-source aria-label={t('Your link')} />
          <button type="button" class="btn btn-outline" data-copy data-done={t('Copied')}>{t('Copy')}</button>
        </div>
        <div class="rep-link-actions">
          <a class="btn btn-brand btn-wa" href={waShare(t('{store}: see what we have in stock. {link}', { store: s.storeName, link }))} target="_blank" rel="noopener" data-share-store>
            <IconWhatsapp /> {t('Share on WhatsApp')}
          </a>
        </div>
        <details class="rep-qr">
          <summary>{t('Show QR code')}</summary>
          <div class="qr" data-qr>{raw(qrSvg(link, 5))}</div>
          <p class="muted small">{t('Let a buyer scan it with their phone camera.')}</p>
        </details>
      </section>

      {leads && (
        <section class="panel">
          <h2>{m.perms.leads === 'all' ? t('Leads') : t('Your leads')}</h2>
          <p class="rep-stats"><strong>{leads.fresh}</strong> {t('new')} · <strong>{leads.week}</strong> {t('in the last 7 days')}</p>
          <a class="link" href="/admin/enquiries">{t('Open leads')}</a>
        </section>
      )}

      {reviews && (
        <section class="panel" data-my-reviews>
          <h2>{t('Your reviews')}</h2>
          {reviews.total ? (
            <>
              <p class="review-averages">{reviews.total === 1 ? t('{avg} from 1 review on the site', { avg: (reviews.average ?? 0).toFixed(1) }) : t('{avg} from {n} reviews on the site', { avg: (reviews.average ?? 0).toFixed(1), n: reviews.total })}</p>
              {reviews.items.map((r) => (
                <p class="my-review"><Stars n={r.rating} label={t('{n} of 5 stars', { n: r.rating })} /> <strong>{r.name}</strong>{r.body ? <> — <span class="review-body">{r.body}</span></> : null}</p>
              ))}
            </>
          ) : <p class="muted small">{t('None on the site yet. After a sale, ask the buyer: they get a link to review the store, credited to you.')}</p>}
          <AskReview s={s} />
        </section>
      )}

      <section class="panel" data-tour="rep-stock">
        <h2>{t('Newest {many}', w)}</h2>
        {newest.length ? <ul class="stock-list">{newest.map((p) => <StockRow s={s} origin={origin} m={m} p={p} />)}</ul> : <p class="muted">{t('No {many} yet.', w)}</p>}
        <a class="link" href="/admin/stock">{t('See all stock')}</a>
      </section>
    </AdminLayout>
  );
}

export function StockPage({ s, origin, m, items, total, page, pages, q, categoryId, categories, url }: {
  s: Settings; origin: string; m: Member; items: StockItem[]; total: number; page: number; pages: number; q: string; categoryId: number | null; categories: Category[]; url: URL;
}) {
  const t = tr(s);
  const w = words(s);
  return (
    <AdminLayout s={s} title={t('Stock')} section="stock">
      <form class="stock-search" method="get" role="search">
        <label class="search-field">
          <IconSearch size={18} />
          <input type="search" name="q" value={q} placeholder={t('Search {many}', w)} aria-label={t('Search {many}', w)} />
        </label>
        <select name="category" aria-label={t('Category')} onchange="this.form.submit()">
          <option value="">{t('All categories')}</option>
          {categories.map((c) => <option value={c.id} selected={categoryId === c.id}>{c.name}</option>)}
        </select>
        <button class="btn btn-outline" type="submit">{t('Search')}</button>
      </form>
      <p class="muted small">{t('{n} found', { n: total })}</p>
      {items.length ? <ul class="stock-list">{items.map((p) => <StockRow s={s} origin={origin} m={m} p={p} />)}</ul> : <p class="muted">{t('Nothing matches.')}</p>}
      <Pagination s={s} page={page} pages={pages} baseUrl={url} />
    </AdminLayout>
  );
}

/** One listing as a salesperson sees it, including hidden ones (their public page does not open). */
export function StockView({ s, origin, m, p, images }: { s: Settings; origin: string; m: Member; p: StockItem; images: ProductImage[] }) {
  const t = tr(s);
  const labels = availabilityLabels(s);
  const keyFacts = cardFacts(p, s).facts;
  const url = repUrl(origin, m, `/p/${p.slug}`);
  const price = formatPriceRange(p, s);
  return (
    <AdminLayout s={s} title={p.title} section="stock" actions={m.perms.edit ? <a class="btn btn-outline" href={`/admin/products/${p.id}`}>{t('Edit')}</a> : undefined}>
      <div class="stock-view">
        <div class="stock-photos">
          {(images.length ? images : [{ key: p.image_key } as ProductImage]).slice(0, 6).map((img) => <img src={mediaUrl(img.key)} alt="" loading="lazy" />)}
        </div>
        <section class="panel">
          <p class="stock-price-lg">{price || t('Price on request')}</p>
          {m.perms.lowest && p.lowest_cents != null && <p data-lowest>{t('Lowest: {price}', { price: formatPrice(p.lowest_cents, s) })}</p>}
          <p>
            {!p.published && <span class="badge" data-not-on-site>{t('Not on the site')}</span>} <span class="badge">{labels[p.availability as Availability]}</span>
          </p>
          {keyFacts.length > 0 && <ul class="keyfacts">{keyFacts.map((f) => <li><span class="muted">{f.label}</span> {f.value}</li>)}</ul>}
          {p.summary && <p>{p.summary}</p>}
          {m.perms.notes && p.private_note && (
            <div class="private-note" data-private-note>
              <strong>{t('Private note')}</strong>
              <p>{p.private_note}</p>
            </div>
          )}
          {p.published ? (
            <>
              <ShareButtons s={s} url={url} text={`${p.title}${price ? ` — ${price}` : ''}`} label={p.title} />
              <p><a class="link" href={url} target="_blank" rel="noopener">{t('Open the page buyers see')}</a></p>
            </>
          ) : (
            <p class="muted small">{t('Buyers cannot open this one until the owner shows it in the store.')}</p>
          )}
        </section>
      </div>
    </AdminLayout>
  );
}
