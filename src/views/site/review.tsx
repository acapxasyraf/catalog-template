import type { Settings } from '../../lib/types';
import { href, tr } from '../../lib/i18n';
import { mediaUrl } from '../../lib/util';
import { Layout } from './layout';

export type ReviewDraft = { rating: number; body: string; name: string; note: string };
export type ReviewErrors = Partial<Record<'rating' | 'name' | 'body' | 'note' | 'form', string>>;
export type ReviewFor = { product: { title: string; image_key: string | null } | null; member: { name: string; photo: string | null } | null };

/** Star picker: five radios, readable without CSS and by screen readers. */
export function StarInput({ s, value }: { s: Settings; value: number }) {
  const t = tr(s);
  return (
    <fieldset class="star-input">
      <legend>{t('Your rating')}</legend>
      <div class="star-input-row">
        {[5, 4, 3, 2, 1].map((n) => (
          <>
            <input type="radio" id={`star-${n}`} name="rating" value={String(n)} checked={value === n} required />
            <label for={`star-${n}`} title={t('{n} of 5 stars', { n })}><span aria-hidden="true">★</span><span class="sr-only">{t('{n} of 5 stars', { n })}</span></label>
          </>
        ))}
      </div>
    </fieldset>
  );
}

/** The review form, for a review link and (template 1.9) the open form on /reviews. */
export function ReviewForm({ s, action, draft, errors, open = false }: { s: Settings; action: string; draft: ReviewDraft; errors: ReviewErrors; open?: boolean }) {
  const t = tr(s);
  return (
    <form method="post" action={action} class="review-form" data-review-form>
      {errors.form && <p class="form-error" role="alert">{errors.form}</p>}
      <StarInput s={s} value={draft.rating} />
      {errors.rating && <p class="form-error" role="alert" data-error="rating">{errors.rating}</p>}
      <label class="review-field">
        <span>{t('What would you tell other buyers?')} <small class="muted">{t('Optional')}</small></span>
        <textarea name="body" rows={5} maxlength={1000}>{draft.body}</textarea>
      </label>
      {errors.body && <p class="form-error" role="alert">{errors.body}</p>}
      <label class="review-field">
        <span>{t('Your name, as it should appear')}</span>
        <input name="name" value={draft.name} maxlength={60} required autocomplete="given-name" />
      </label>
      {errors.name && <p class="form-error" role="alert" data-error="name">{errors.name}</p>}
      <label class="review-field review-private">
        <span>{t('A private note for {store}', { store: s.storeName })} <small class="muted">{t('Optional. Only {store} sees this.', { store: s.storeName })}</small></span>
        <textarea name="note" rows={3} maxlength={1000}>{draft.note}</textarea>
      </label>
      {errors.note && <p class="form-error" role="alert">{errors.note}</p>}
      {open && (
        // Left empty by people; bots fill it in.
        <label class="hp" aria-hidden="true">Website<input name="website" tabindex={-1} autocomplete="off" /></label>
      )}
      <button class="btn btn-brand btn-lg" type="submit">{t('Send review')}</button>
    </form>
  );
}

/** /r/<token>: a buyer reviews the store through a link the owner or a salesperson sent. */
export function ReviewLinkFormPage({ s, action, about, draft, errors }: { s: Settings; action: string; about: ReviewFor; draft: ReviewDraft; errors: ReviewErrors }) {
  const t = tr(s);
  return (
    <Layout s={s} title={t('Review {store}', { store: s.storeName })} noindex>
      <div class="review-page">
        <h1>{t('How did it go with {store}?', { store: s.storeName })}</h1>
        {(about.product || about.member) && (
          <div class="review-about">
            {about.product && (
              <span class="review-about-item" data-review-product>
                {about.product.image_key && <img src={mediaUrl(about.product.image_key)} alt="" width={56} height={56} />}
                <strong>{about.product.title}</strong>
              </span>
            )}
            {about.member && (
              <span class="review-about-item" data-review-member>
                {about.member.photo ? <img class="rep-photo" src={mediaUrl(about.member.photo)} alt="" width={40} height={40} /> : null}
                {t('Served by {name}', { name: about.member.name })}
              </span>
            )}
          </div>
        )}
        <p class="muted">{t('Your review helps other buyers. {store} reads it first and may show it on this site with your name.', { store: s.storeName })}</p>
        <ReviewForm s={s} action={action} draft={draft} errors={errors} />
      </div>
    </Layout>
  );
}

export function ReviewThanksPage({ s, shown, open = false }: { s: Settings; shown: boolean; open?: boolean }) {
  const t = tr(s);
  return (
    <Layout s={s} title={t('Thank you')} noindex>
      <div class="empty empty-page" data-review-thanks>
        <h1>{t('Thank you!')}</h1>
        <p>{shown ? t('Your review is now on our site.') : open ? t('Thanks, the owner will read it before it appears.') : t('{store} will read it soon.', { store: s.storeName })}</p>
        {shown ? <a class="btn btn-brand" href={href(s, '/reviews')}>{t('See the reviews')}</a> : <a class="btn btn-brand" href={href(s, '/')}>{t('Back to {store}', { store: s.storeName })}</a>}
      </div>
    </Layout>
  );
}
