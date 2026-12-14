import SITE_TEXTS from '../../lib/site-texts.json';
import type { Settings } from '../../lib/types';
import { LANGS, defaultText, msg, tr, type Lang } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { AdminLayout } from './layout';

export type SiteText = { text: string; area: string };
export const STORE_TEXTS = SITE_TEXTS as SiteText[];

export const TEXT_AREAS: Record<string, string> = {
  header: msg('Header, footer and menus'),
  home: msg('Home page'),
  listings: msg('Listings and search'),
  product: msg('One listing'),
  about: msg('About page'),
  other: msg('Prices, buttons and messages'),
};

/** Languages the store shows: its main language, and the other one when the switch is on. */
export function storeLangs(s: Settings): Lang[] {
  const other: Lang = s.language === 'en' ? 'ms' : 'en';
  return s.languageSwitch ? [s.language, other] : [s.language];
}

export const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

export type TextFilters = { q: string; area: string; changed: boolean; page: number };
export const TEXTS_PER_PAGE = 30;

export function filterTexts(s: Settings, f: TextFilters) {
  const langs = storeLangs(s);
  const q = f.q.toLowerCase();
  const all = STORE_TEXTS.map((x, i) => ({ ...x, i })).filter((x) => {
    if (f.area && x.area !== f.area) return false;
    const own = langs.map((l) => s.texts[l]?.[x.text] ?? '');
    if (f.changed && !own.some(Boolean)) return false;
    if (!q) return true;
    return [x.text, ...langs.map((l) => defaultText(l, x.text)), ...own].some((v) => v.toLowerCase().includes(q));
  });
  const pages = Math.max(1, Math.ceil(all.length / TEXTS_PER_PAGE));
  const page = Math.min(Math.max(1, f.page), pages);
  return { rows: all.slice((page - 1) * TEXTS_PER_PAGE, page * TEXTS_PER_PAGE), total: all.length, page, pages };
}

export function TextsPage({ s, filters, notice, error }: { s: Settings; filters: TextFilters; notice?: string; error?: string }) {
  const t = tr(s);
  const w = words(s);
  const langs = storeLangs(s);
  const { rows, total, page, pages } = filterTexts(s, filters);
  const changedCount = STORE_TEXTS.filter((x) => langs.some((l) => s.texts[l]?.[x.text])).length;
  const query = (p: number) => {
    const u = new URLSearchParams();
    if (filters.q) u.set('q', filters.q);
    if (filters.area) u.set('area', filters.area);
    if (filters.changed) u.set('changed', '1');
    if (p > 1) u.set('page', String(p));
    const qs = u.toString();
    return `/admin/texts${qs ? `?${qs}` : ''}`;
  };
  return (
    <AdminLayout s={s} title={t('Texts')} section="texts" notice={notice} error={error}>
      <p class="muted lead">{t('Change the wording of buttons, headings and messages on your store. Leave a box empty to keep the standard text. Your listings, store details and “What you sell” words are edited where they are.')}</p>
      <div class="panel texts-help">
        <p class="small">
          {t.rich('Words in {braces} are filled in for you. For example {many} becomes “{manyValue}” and {count} becomes a number. Keep them in your text where you want them to show.', {
            braces: <code>{'{ }'}</code>,
            many: <code>{'{many}'}</code>,
            manyValue: w.many,
            count: <code>{'{count}'}</code>,
          })}
        </p>
      </div>
      <form method="get" class="filterbar texts-filter admin-filter" action="/admin/texts">
        <label class="field field-grow"><span class="sr-only">{t('Search')}</span>
          <input type="search" name="q" value={filters.q} placeholder={t('Search the texts, e.g. WhatsApp')} />
        </label>
        <label class="field"><span class="sr-only">{t('Where')}</span>
          <select name="area">
            <option value="">{t('Everywhere')}</option>
            {Object.entries(TEXT_AREAS).map(([k, label]) => <option value={k} selected={filters.area === k}>{t(label)}</option>)}
          </select>
        </label>
        <label class="check"><input type="checkbox" name="changed" value="1" checked={filters.changed} /> {t('Only changed ({n})', { n: changedCount })}</label>
        <button class="btn btn-outline" type="submit">{t('Show')}</button>
      </form>

      {rows.length === 0 ? (
        <div class="panel empty"><p>{t('No texts match.')}</p></div>
      ) : (
        <form method="post" action="/admin/texts" class="form texts-form">
          <input type="hidden" name="back" value={query(page)} />
          <ul class="texts-list">
            {rows.map((x) => (
              <li class="text-row">
                <input type="hidden" name="i" value={String(x.i)} />
                <div class="text-where small muted">{t(TEXT_AREAS[x.area] ?? TEXT_AREAS.other)}</div>
                <div class={`text-fields cols-${langs.length}`}>
                  {langs.map((l) => {
                    const dflt = defaultText(l, x.text);
                    const own = s.texts[l]?.[x.text] ?? '';
                    const long = dflt.length > 70;
                    return (
                      <label class="field">
                        <span class="text-lang">{LANGS[l].name}</span>
                        <span class="text-default">{dflt}</span>
                        {long ? (
                          <textarea name={`${l}_${x.i}`} rows={2} maxlength={400} placeholder={t('Same as above')}>{own}</textarea>
                        ) : (
                          <input name={`${l}_${x.i}`} value={own} maxlength={400} placeholder={t('Same as above')} />
                        )}
                      </label>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
          <div class="form-actions look-actions">
            <button class="btn btn-brand" type="submit">{t('Save texts')}</button>
            <span class="muted small">{t('{n} texts', { n: total })}{pages > 1 ? ` · ${t('Page {page} of {pages}', { page, pages })}` : ''}</span>
            {page > 1 && <a class="link" href={query(page - 1)}>{t('Previous')}</a>}
            {page < pages && <a class="link" href={query(page + 1)}>{t('Next')}</a>}
          </div>
        </form>
      )}

      {changedCount > 0 && (
        <form method="post" action="/admin/texts/reset" class="texts-reset" data-confirm={t('Put all {n} changed texts back to the standard wording?', { n: changedCount })}>
          <button class="btn btn-ghost btn-sm" type="submit">{t('Reset all texts to standard')}</button>
        </form>
      )}
    </AdminLayout>
  );
}
