import type { Settings } from '../../lib/types';
import { dateLocale, tr, ui } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { REVIEWS_PER_PAGE, type LinkRow, type ReviewFilter, type ReviewRow } from '../../lib/reviews';
import { Pagination } from '../site/components';
import { IconStar, IconWhatsapp } from '../icons';
import { AdminLayout } from './layout';

/** "Ask for a review" button. Shown wherever the owner or a salesperson meets a buyer, while reviews are on. */
export function AskReview({ s, product, enquiry, back }: { s: Settings; product?: number | null; enquiry?: number | null; back?: string }) {
  if (!s.admin?.reviewsAsk) return null;
  const t = tr(s);
  return (
    <form method="post" action="/admin/reviews/link" class="inline ask-review">
      {product ? <input type="hidden" name="product" value={String(product)} /> : null}
      {enquiry ? <input type="hidden" name="enquiry" value={String(enquiry)} /> : null}
      {back ? <input type="hidden" name="back" value={back} /> : null}
      <button class="btn btn-sm btn-ghost" type="submit" data-ask-review><IconStar size={16} /> {t('Ask for a review')}</button>
    </form>
  );
}

/** A new review link, shown once. */
export function ReviewLinkPage({ s, url, product, member, back }: { s: Settings; url: string; product: string | null; member: string | null; back: string }) {
  const t = tr(s);
  const sales = !!s.admin?.sales;
  const message = t('Thank you for buying from {store}! Would you tell us how it went? {link}', { store: s.storeName, link: url });
  return (
    <AdminLayout s={s} title={t('Ask for a review')} section={sales ? 'dashboard' : 'reviews'}>
      <section class="panel panel-highlight" data-review-link>
        <h2>{t('Send this link to the buyer')}</h2>
        <p class="muted small">
          {product ? t('For {title}.', { title: product }) + ' ' : ''}
          {member ? t('Credited to {name}.', { name: member }) + ' ' : ''}
          {t('It works once, for 60 days. It is shown only now: copy it or send it before you leave this page.')}
        </p>
        <div class="copy-row">
          <input readonly value={url} data-copy-source aria-label={t('Link')} />
          <button type="button" class="btn btn-outline" data-copy data-done={t('Copied')}>{t('Copy')}</button>
        </div>
        <a class="btn btn-brand" target="_blank" rel="noopener" data-wa-send href={`https://wa.me/?text=${encodeURIComponent(message)}`}>
          <IconWhatsapp /> {t('Send on WhatsApp')}
        </a>
        {back && <p><a href={back}>{t('Back')}</a></p>}
      </section>
    </AdminLayout>
  );
}

export type ReviewsView = {
  filter: ReviewFilter;
  overview: { waiting: number; shown: number; hidden: number; total: number; links: number; avgAll: number | null; avgShown: number | null };
  items: ReviewRow[];
  total: number;
  page: number;
  links: LinkRow[];
  products: { id: number; title: string }[];
  url: URL;
};

export const Stars = ({ n, label }: { n: number; label: string }) => (
  <span class="stars" role="img" aria-label={label}>{'★★★★★'.slice(0, n)}<span class="stars-off">{'★★★★★'.slice(n)}</span></span>
);

/** The owner's Reviews page: settings, counts, and every review with its private note. */
export function ReviewsAdminPage({ s, v, notice, error }: { s: Settings; v: ReviewsView; notice?: string; error?: string }) {
  const t = tr(s);
  const locale = dateLocale(ui(s).lang);
  const when = (iso: string) => new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' });
  const r = s.reviews;
  const o = v.overview;
  const tabs: [ReviewFilter, string, number][] = [
    ['waiting', t('Waiting'), o.waiting],
    ['shown', t('On the site'), o.shown],
    ['hidden', t('Hidden'), o.hidden],
    ['links', t('Links not used yet'), o.links],
  ];
  const back = `/admin/reviews?f=${v.filter}${v.page > 1 ? `&page=${v.page}` : ''}`;
  return (
    <AdminLayout s={s} title={t('Reviews')} section="reviews" notice={notice} error={error}>
      <p class="muted lead">{t('What buyers say about your store. Every review comes to you first; you choose which ones buyers see.')}</p>
      <p class="review-averages" data-review-averages>
        {o.total
          ? <>
              {o.total === 1 ? t('Average {avg} from 1 review', { avg: (o.avgAll ?? 0).toFixed(1) }) : t('Average {avg} from {n} reviews', { avg: (o.avgAll ?? 0).toFixed(1), n: o.total })}
              {o.shown ? <> · {o.shown === 1 ? t('{avg} from 1 review on the site', { avg: (o.avgShown ?? 0).toFixed(1) }) : t('{avg} from the {n} on the site', { avg: (o.avgShown ?? 0).toFixed(1), n: o.shown })}</> : null}
            </>
          : t('No reviews yet. Ask a buyer after a sale: the button is on each enquiry and each {one}.', words(s))}
      </p>

      <section class="panel" data-ask-general>
        <h2>{t('Ask for a review')}</h2>
        <form method="post" action="/admin/reviews/link" class="inline-form ask-review">
          <select name="product" aria-label={t('About which {one}', words(s))}>
            <option value="">{t('The store in general')}</option>
            {v.products.map((p) => <option value={String(p.id)}>{p.title}</option>)}
          </select>
          <input type="hidden" name="back" value={back} />
          <button class="btn btn-brand" type="submit" data-ask-review><IconStar size={16} /> {t('Make a link')}</button>
        </form>
      </section>

      <nav class="stats review-tabs" aria-label={t('Reviews')}>
        {tabs.map(([key, label, n]) => (
          <a class={`stat${v.filter === key ? ' is-active' : ''}`} href={`/admin/reviews?f=${key}`} aria-current={v.filter === key ? 'page' : undefined} data-tab={key}>
            <strong>{n}</strong><span>{label}</span>
          </a>
        ))}
      </nav>

      {v.filter === 'links' ? (
        <section class="panel panel-flush">
          {v.links.length === 0 ? <p class="muted ptable-empty">{t('Every link you sent has been used, cancelled or has expired.')}</p> : (
            <ul class="review-links">
              {v.links.map((l) => (
                <li data-link={l.id.slice(0, 12)}>
                  <span>
                    <strong>{l.title ?? t('The store in general')}</strong>
                    <span class="muted small"> · {t('Made {date}', { date: when(l.created_at) })}{l.member ? ` · ${t('via {name}', { name: l.member })}` : ''}</span>
                  </span>
                  <span class="review-actions">
                    <form method="post" action={`/admin/reviews/links/${l.id}/renew`} class="inline"><button class="btn btn-sm btn-outline" type="submit" title={t('Links are shown only once. This makes a new one and stops the old one.')}>{t('New link')}</button></form>
                    <form method="post" action={`/admin/reviews/links/${l.id}/cancel`} class="inline"><button class="btn btn-sm btn-ghost" type="submit">{t('Cancel')}</button></form>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pagination s={s} page={v.page} pages={Math.max(1, Math.ceil(v.total / REVIEWS_PER_PAGE))} baseUrl={v.url} />
        </section>
      ) : (
        <section class="review-list">
          {v.items.length === 0 && <p class="muted panel">{v.filter === 'waiting' ? t('Nothing waiting. You are up to date.') : t('None here.')}</p>}
          {v.items.map((x) => (
            <article class={`panel review-card is-${x.status}${x.seen_at ? '' : ' is-unseen'}`} data-review={x.id}>
              <header class="review-head">
                <Stars n={x.rating} label={t('{n} of 5 stars', { n: x.rating })} />
                <strong class="review-name">{x.name}</strong>
                {!x.seen_at && <span class="badge badge-brand">{t('New')}</span>}
                <span class="muted small">{when(x.created_at)}</span>
              </header>
              {x.body ? <p class="review-body">{x.body}</p> : <p class="muted small">{t('No comment, only stars.')}</p>}
              {x.private_note && (
                <p class="review-note" data-private-note><strong>{t('Private note to you:')}</strong> {x.private_note}</p>
              )}
              <p class="muted small review-meta">
                <span data-source>{x.source === 'link' ? t('From a review link') : t('Unverified (open form)')}</span>
                {x.title ? <> · <a href={`/admin/products/${x.product_id}`}>{x.title}</a></> : null}
                {x.team_member_name ? <> · {t('via {name}', { name: x.team_member_name })}</> : null}
              </p>
              <form method="post" action={`/admin/reviews/${x.id}/reply`} class="review-reply">
                <input type="hidden" name="back" value={back} />
                <label class="sr-only" for={`reply-${x.id}`}>{t('Your public reply')}</label>
                <textarea id={`reply-${x.id}`} name="reply" rows={2} maxlength={1000} placeholder={t('Reply in public (optional), e.g. thank them')}>{x.reply}</textarea>
                <button class="btn btn-sm btn-outline" type="submit">{x.reply ? t('Save reply') : t('Reply')}</button>
              </form>
              <div class="review-actions">
                {x.status !== 'shown' && (
                  <form method="post" action={`/admin/reviews/${x.id}/show`} class="inline"><input type="hidden" name="back" value={back} /><button class="btn btn-sm btn-brand" type="submit" data-show>{t('Show on the site')}</button></form>
                )}
                {x.status !== 'hidden' && (
                  <form method="post" action={`/admin/reviews/${x.id}/hide`} class="inline"><input type="hidden" name="back" value={back} /><button class="btn btn-sm btn-outline" type="submit" data-hide>{x.status === 'shown' ? t('Hide from the site') : t('Keep hidden')}</button></form>
                )}
                <form method="post" action={`/admin/reviews/${x.id}/delete`} class="inline" data-confirm={t('Delete this review? This cannot be undone.')}><input type="hidden" name="back" value={back} /><button class="btn btn-sm btn-ghost" type="submit" data-delete>{t('Delete')}</button></form>
              </div>
            </article>
          ))}
          <Pagination s={s} page={v.page} pages={Math.max(1, Math.ceil(v.total / REVIEWS_PER_PAGE))} baseUrl={v.url} />
        </section>
      )}

      <section class="panel" id="review-settings">
        <h2>{t('Review settings')}</h2>
        <form method="post" action="/admin/reviews/settings" class="review-settings">
          <label class="check"><input type="checkbox" name="show" value="1" checked={r.show} /> {t('Show reviews on the site')}</label>
          <label class="check"><input type="checkbox" name="auto" value="1" checked={r.auto} /> {t('Show reviews from links straight away, without waiting for me')}</label>
          <label class="check"><input type="checkbox" name="average" value="1" checked={r.average} /> {t('Show the star average and how many reviews')}</label>
          <label class="check"><input type="checkbox" name="open" value="1" checked={r.open} /> {t('Let anyone write a review on the reviews page (marked “Unverified”, always waits for me)')}</label>
          <p class="muted small">{t('Reviews from links come from buyers you sent a link to. With “Show reviews on the site” off, nothing appears on the site and the open form is closed.')}</p>
          <button class="btn btn-brand" type="submit">{t('Save')}</button>
        </form>
      </section>
    </AdminLayout>
  );
}
