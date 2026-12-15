import type { Child } from 'hono/jsx';
import type { Settings } from '../../lib/types';
import type { PublicReview } from '../../lib/reviews';
import { dateLocale, href, tr, ui } from '../../lib/i18n';
import { Pagination } from './components';
import { Layout } from './layout';
import { ReviewForm, type ReviewDraft, type ReviewErrors } from './review';

/** Five stars for a rating or an average, to the nearest half star (4.5 shows four and a half). */
export function Stars({ n, label }: { n: number; label: string }) {
  const halves = Math.max(0, Math.min(10, Math.round(n * 2)));
  const full = Math.floor(halves / 2);
  const half = halves % 2;
  return (
    <span class="stars" role="img" aria-label={label}>{'★'.repeat(full)}{half ? <span class="star-half">★</span> : null}<span class="stars-off">{'★'.repeat(5 - full - half)}</span></span>
  );
}

/** "★ 4.8 · 12 reviews", when the owner shows the average. */
export function ReviewScore({ s, average, count, link = false }: { s: Settings; average: number | null; count: number; link?: boolean }) {
  const t = tr(s);
  if (!s.reviews.average || !count || average == null) return null;
  const text = count === 1 ? t('{avg} from 1 review', { avg: average.toFixed(1) }) : t('{avg} from {n} reviews', { avg: average.toFixed(1), n: count });
  const inner = <><Stars n={average} label={t('{avg} of 5 stars', { avg: average.toFixed(1) })} /> <span>{text}</span></>;
  return link ? <a class="review-score" href={href(s, '/reviews')} data-review-score>{inner}</a> : <p class="review-score" data-review-score>{inner}</p>;
}

export function ReviewCard({ s, r, showListing = true }: { s: Settings; r: PublicReview; showListing?: boolean }) {
  const t = tr(s);
  const date = new Date(r.created_at).toLocaleDateString(dateLocale(ui(s).lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' });
  return (
    <article class="review" data-public-review={r.id}>
      <header class="review-top">
        <Stars n={r.rating} label={t('{n} of 5 stars', { n: r.rating })} />
        <strong>{r.name}</strong>
        {r.source === 'open' && <span class="review-unverified" title={t('Written on this site; not checked as a buyer')}>{t('Unverified')}</span>}
      </header>
      {r.body && <p class="review-text">{r.body}</p>}
      <p class="review-foot">
        <time datetime={r.created_at}>{date}</time>
        {showListing && r.title ? <> · {r.slug ? <a href={href(s, `/p/${r.slug}`)}>{r.title}</a> : r.title}</> : null}
        {r.served_by ? <> · <span data-served-by>{t('Served by {name}', { name: r.served_by })}</span></> : null}
      </p>
      {r.reply && (
        <div class="review-owner-reply">
          <strong>{t('Reply from {store}', { store: s.storeName })}</strong>
          <p>{r.reply}</p>
        </div>
      )}
    </article>
  );
}

/** Home page section: the latest shown reviews. */
export function ReviewsSection({ s, items, hidden }: { s: Settings; items: PublicReview[]; hidden: boolean }) {
  const t = tr(s);
  const sum = ui(s).reviews;
  if (!sum || !items.length) return null;
  return (
    <section class="section reviews-section" data-section="reviews" hidden={hidden}>
      <div class="section-head">
        <h2>{t('What buyers say')}</h2>
        <a class="link" href={href(s, '/reviews')}>{t('All reviews')}</a>
      </div>
      <ReviewScore s={s} average={sum.average} count={sum.count} />
      <div class="review-grid">{items.map((r) => <ReviewCard s={s} r={r} />)}</div>
    </section>
  );
}

/** The open form at the bottom of /reviews (owner's choice). */
export function OpenReview({ s, draft, errors }: { s: Settings; draft: ReviewDraft; errors: ReviewErrors }) {
  const t = tr(s);
  return (
    <section class="review-open" id="write" data-open-review>
      <h2>{t('Write a review')}</h2>
      <p class="muted small">{t('{store} reads every review before it appears. Reviews written here are marked “Unverified”.', { store: s.storeName })}</p>
      <ReviewForm s={s} action={href(s, '/reviews')} draft={draft} errors={errors} open />
    </section>
  );
}

/** A listing's own reviews, under its questions. */
export function ListingReviews({ s, items, total, average }: { s: Settings; items: PublicReview[]; total: number; average: number | null }) {
  const t = tr(s);
  if (!items.length) return null;
  return (
    <section class="section listing-reviews" id="reviews" aria-labelledby="reviews-h">
      <h2 id="reviews-h">{t('Reviews')}</h2>
      <ReviewScore s={s} average={average} count={total} />
      <div class="review-grid">{items.map((r) => <ReviewCard s={s} r={r} showListing={false} />)}</div>
    </section>
  );
}

export function ReviewsPage({ s, items, total, average, page, url, form }: { s: Settings; items: PublicReview[]; total: number; average: number | null; page: number; url: URL; form?: Child }) {
  const t = tr(s);
  return (
    <Layout s={s} title={t('Reviews of {store}', { store: s.storeName })} description={t('What buyers say about {store}.', { store: s.storeName })} canonical={`${url.origin}/reviews${page > 1 ? `?page=${page}` : ''}`}>
      <div class="reviews-page">
        <h1>{t('What buyers say')}</h1>
        <ReviewScore s={s} average={average} count={total} />
        {items.length ? <div class="review-grid">{items.map((r) => <ReviewCard s={s} r={r} />)}</div> : <p class="muted">{t('No reviews yet. Be the first.')}</p>}
        <Pagination s={s} page={page} pages={Math.max(1, Math.ceil(total / 20))} baseUrl={url} />
        {form}
      </div>
    </Layout>
  );
}
