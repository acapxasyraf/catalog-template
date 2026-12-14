import type { Settings } from '../../lib/types';
import { articlesFor, fill, type Block } from '../../lib/guide';
import { tr, ui } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { AdminLayout, IconHelp } from './layout';

/** The admin guide: short articles in the admin's language, searchable on the page, and the tour again. */
export function GuidePage({ s, notice }: { s: Settings; notice?: string }) {
  const t = tr(s);
  const lang = ui(s).lang;
  const w = words(s) as unknown as Record<string, string>;
  const f = (text: string) => fill(text, w);
  const blockText = (b: Block) => ('p' in b ? b.p[lang] : 'tip' in b ? b.tip[lang] : b.steps.map((x) => x[lang]).join(' '));
  const support = !!s.admin?.support;
  const touring = !!s.admin?.tour;
  const articles = articlesFor(s);
  return (
    <AdminLayout s={s} title={t('Guide')} section="guide" notice={notice}>
      <section class="panel guide-intro">
        <p class="muted">{t('Short answers about running your store. Search, or pick a topic. The Help button on every admin page opens the part about that page.')}</p>
        <div class="guide-tools">
          <label class="field guide-search" data-tour="guide-search">
            <span class="sr-only">{t('Search the guide')}</span>
            <input type="search" placeholder={t('Search the guide')} data-guide-search autocomplete="off" />
          </label>
          {!support && !touring && (
            <form method="post" action="/admin/guide/restart">
              <button class="btn btn-outline" type="submit"><IconHelp /> {t('Take the tour again')}</button>
            </form>
          )}
        </div>
        <ul class="guide-toc">
          {articles.map((a) => (
            <li data-guide-item={a.id}>
              <a href={`#${a.id}`}>
                <strong>{f(a.title[lang])}</strong>
                <span>{f(a.summary[lang])}</span>
              </a>
            </li>
          ))}
        </ul>
        <p class="muted guide-none" data-guide-none hidden>{t('Nothing in the guide matches that. Try another word.')}</p>
      </section>

      {articles.map((a) => (
        <article
          class="panel guide-article"
          id={a.id}
          data-guide-item={a.id}
          data-search={f([a.title[lang], a.summary[lang], ...a.body.map(blockText)].join(' ')).toLowerCase()}
        >
          <h2>{f(a.title[lang])}</h2>
          <p class="muted">{f(a.summary[lang])}</p>
          {a.body.map((b) =>
            'p' in b ? (
              <p>{f(b.p[lang])}</p>
            ) : 'tip' in b ? (
              <p class="guide-tip"><strong>{t('Tip')}</strong> {f(b.tip[lang])}</p>
            ) : (
              <ol class="guide-steps">{b.steps.map((x) => <li>{f(x[lang])}</li>)}</ol>
            ),
          )}
          <a class="link small" href="#main">{t('Back to the top')}</a>
        </article>
      ))}
    </AdminLayout>
  );
}
