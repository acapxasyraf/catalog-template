import type { Category, ProductRow, Settings } from '../../lib/types';
import { SORTS, type FacetCount, type PlaceCounts } from '../../lib/products';
import { stateName } from '../../lib/location';
import { canon as optionFor, display, type Kind } from '../../lib/kinds';
import { breadcrumbNode, itemListNode, jsonLd } from '../../lib/structured';
import { currencySymbol } from '../../lib/util';
import { href, tr, ui } from '../../lib/i18n';
import { availabilityLabel, words } from '../../lib/wording';
import { IconSearch } from '../icons';
import { Pagination, Paragraphs, ProductGrid } from './components';
import { Layout } from './layout';

type Props = {
  s: Settings;
  url: URL;
  q: string;
  correctedFrom: string | null;
  category: Category | null;
  categories: Category[];
  counts: Map<number, number>;
  filters: { min: string; max: string; inStock: boolean; facets: Record<string, string>; state: string; town: string };
  kind: Kind;
  facetValues: Map<string, FacetCount[]>;
  /** Place filters (template 1.11), when the store's listings are in several places. */
  places: PlaceCounts | null;
  result: { items: ProductRow[]; total: number; page: number; pages: number; pageSize: number; sort: string };
  focus: boolean;
};

export function ProductsPage({ s, url, q, correctedFrom, category, categories, counts, filters, result, focus, kind, facetValues, places }: Props) {
  const w = words(s);
  const t = tr(s);
  const h = (path: string) => href(s, path);
  const soldLabel = availabilityLabel(s, 'out_of_stock').toLowerCase();
  const heading = q ? t('Results for “{q}”', { q }) : category ? category.name : t('All {many}', w);
  const from = (result.page - 1) * result.pageSize + 1;
  const to = Math.min(result.total, result.page * result.pageSize);
  const lang = ui(s).lang;
  const units = { distanceUnit: s.seo.distanceUnit, areaUnit: s.seo.areaUnit };
  const facetOn = Object.keys(filters.facets).length + (filters.state ? 1 : 0) + (filters.town ? 1 : 0);
  const filtering = !!(filters.min || filters.max || filters.inStock || facetOn);
  // Detail filters with a choice to make (or one already made).
  const facetGroups = kind.fields
    .filter((f) => f.facet)
    .map((f) => {
      const values = facetValues.get(f.key) ?? [];
      const label = (v: FacetCount) => {
        const opt = optionFor(f, v.value);
        if (opt) return opt[lang];
        if (f.type === 'number') return display(f, v.value, lang, units, s.locale);
        if (f.type === 'year') return v.value;
        // "honda" typed in lowercase reads as "Honda" in the filter.
        return v.label === v.label.toLowerCase() ? v.label.replace(/(^|\s)\p{L}/gu, (ch) => ch.toUpperCase()) : v.label;
      };
      const sorted = f.type === 'year' || f.type === 'number' ? [...values].sort((a, b) => Number(b.value) - Number(a.value)) : values;
      return { f, values: sorted.map((v) => ({ ...v, text: label(v) })), current: filters.facets[f.key] ?? '' };
    })
    .filter((g) => g.values.length > 1 || g.current);
  const facetNulls = { ...Object.fromEntries(kind.fields.filter((f) => f.facet).map((f) => [f.key, null])), state: null, town: null };
  const params = (over: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const base: Record<string, string | null> = {
      q: q || null,
      category: category?.slug ?? null,
      sort: result.sort !== 'newest' && result.sort !== 'relevance' ? result.sort : null,
      min: filters.min || null,
      max: filters.max || null,
      stock: filters.inStock ? '1' : null,
      // Detail filters belong to a type: changing category starts without them.
      ...('category' in over ? {} : filters.facets),
      ...over,
    };
    for (const [k, v] of Object.entries(base)) if (v) u.set(k, v);
    const qs = u.toString();
    return h('/products') + (qs ? `?${qs}` : '');
  };
  const sorts = Object.entries(SORTS).filter(([k]) => k !== 'relevance' || q);
  // Canonical: the category and page, never the search or filters.
  const canon = new URL('/products', url.origin);
  if (category) canon.searchParams.set('category', category.slug);
  if (result.page > 1) canon.searchParams.set('page', String(result.page));
  const shownCats = categories.filter((c) => (counts.get(c.id) ?? 0) > 0 || c.id === category?.id);
  const noindex = !!q || filtering;
  const intro = category?.description && !q && result.page === 1 ? category.description : '';
  const pageUrl = new URL(canon.toString());
  if (lang !== s.language) pageUrl.pathname = `/${lang}${pageUrl.pathname}`;
  const crumbs: [string, string][] = [[s.storeName, `${url.origin}${h('/')}`], [t('All {many}', w), `${url.origin}${h('/products')}`]];
  if (category) crumbs.push([category.name, pageUrl.toString()]);
  const head = noindex
    ? undefined
    : jsonLd([
        {
          '@type': 'CollectionPage',
          '@id': `${pageUrl}#page`,
          url: pageUrl.toString(),
          name: heading,
          description: intro || undefined,
          isPartOf: { '@id': `${url.origin}/#website` },
          mainEntity: itemListNode(result.items, url.origin, ui(s).base, (result.page - 1) * result.pageSize + 1),
        },
        breadcrumbNode(crumbs),
      ]);
  return (
    <Layout s={s} nav={focus ? 'search' : 'products'} title={heading} description={intro ? intro.split(/\n/)[0].slice(0, 300) : undefined} q={q} canonical={canon.toString()} noindex={noindex} head={head}>
      <div class="listing">
        <header class="listing-head">
          <h1>{heading}</h1>
          <p class="muted" aria-live="polite">
            {result.total === 0
              ? t('No {many} match', w)
              : result.total <= result.pageSize
                ? w.count(result.total)
                : t('Showing {from}–{to} of {count}', { from, to, count: w.count(result.total) })}
          </p>
          {intro && <div class="listing-intro"><Paragraphs text={intro} /></div>}
        </header>
        {correctedFrom && (
          <p class="corrected">
            {t('No results for “{wrong}”, so these are results for “{q}”.', { wrong: correctedFrom, q })}{' '}
            <a class="link" href={params({ q: correctedFrom })}>{t('Search for “{wrong}” only', { wrong: correctedFrom })}</a>
          </p>
        )}

        <form class="filterbar" action={h('/products')} role="search" data-autosubmit>
          <label class="field-search">
            <IconSearch size={20} />
            <input type="search" name="q" value={q} placeholder={t('Search by name, code or keyword…')} aria-label={t('Search {many}', w)} autocomplete="off" autofocus={focus} />
          </label>
          {category && <input type="hidden" name="category" value={category.slug} />}
          <label class="field-sort">
            <span class="sr-only">{t('Sort by')}</span>
            <select name="sort" aria-label={t('Sort by')}>
              {sorts.map(([k, label]) => (
                <option value={k} selected={k === result.sort}>{t(label)}</option>
              ))}
            </select>
          </label>
          <details class="filters" open={filtering}>
            <summary>
              {t('Filters')}{filtering ? <span class="filters-n"> ({(filters.min || filters.max ? 1 : 0) + (filters.inStock ? 1 : 0) + facetOn})</span> : ''}
            </summary>
            <div class="filters-body">
              {places && (places.states.length > 0 || places.towns.length > 0) && (
                <div class="facets" data-place-filters>
                  {places.states.length > 0 && (
                    <label class="facet">
                      <span>{t('State')}</span>
                      <select name="state">
                        <option value="">{t('Any')}</option>
                        {places.states.map((x) => <option value={x.code} selected={x.code === filters.state}>{stateName(x.code, lang)} ({x.n})</option>)}
                      </select>
                    </label>
                  )}
                  <label class="facet">
                    <span>{t('Town or area')}</span>
                    <select name="town">
                      <option value="">{t('Any')}</option>
                      {places.towns.map((x) => <option value={x.town} selected={x.town.toLowerCase() === filters.town.toLowerCase()}>{x.town} ({x.n})</option>)}
                      {filters.town && !places.towns.some((x) => x.town.toLowerCase() === filters.town.toLowerCase()) && <option value={filters.town} selected>{filters.town} (0)</option>}
                    </select>
                  </label>
                </div>
              )}
              {facetGroups.length > 0 && (
                <div class="facets">
                  {facetGroups.map((g) => (
                    <label class="facet">
                      <span>{g.f.label[lang]}</span>
                      <select name={g.f.key} data-facet={g.f.key}>
                        <option value="">{t('Any')}</option>
                        {g.values.map((v) => (
                          <option value={v.value} selected={v.value === g.current}>{v.text} ({v.n})</option>
                        ))}
                        {g.current && !g.values.some((v) => v.value === g.current) && <option value={g.current} selected>{g.current} (0)</option>}
                      </select>
                    </label>
                  ))}
                </div>
              )}
              <fieldset class="price-range">
                <legend>{t('Price ({symbol})', { symbol: currencySymbol(s) })}</legend>
                <label><span class="sr-only">{t('Minimum price')}</span><input type="number" name="min" min="0" step="any" inputmode="decimal" placeholder={t('Min')} value={filters.min} /></label>
                <span aria-hidden="true">{t('to')}</span>
                <label><span class="sr-only">{t('Maximum price')}</span><input type="number" name="max" min="0" step="any" inputmode="decimal" placeholder={t('Max')} value={filters.max} /></label>
              </fieldset>
              <label class="check-line"><input type="checkbox" name="stock" value="1" checked={filters.inStock} /> {t('Hide {sold} {many}', { sold: soldLabel, many: w.many })}</label>
              <div class="filters-actions">
                <button class="btn btn-brand" type="submit">{t('Show results')}</button>
                {filtering && <a class="btn btn-ghost" href={params({ min: null, max: null, stock: null, page: null, ...facetNulls })}>{t('Clear filters')}</a>}
              </div>
            </div>
          </details>
        </form>

        <ul class="chips chips-scroll" aria-label={t('Filter by category')}>
          <li><a class="chip" href={params({ category: null })} aria-current={!category ? 'true' : undefined}>{t('All')}</a></li>
          {shownCats.map((c) => (
            <li>
              <a class="chip" href={params({ category: c.slug })} aria-current={category?.id === c.id ? 'true' : undefined}>
                {c.name} <span class="chip-n">{counts.get(c.id) ?? 0}</span>
              </a>
            </li>
          ))}
        </ul>

        {result.items.length ? (
          <>
            <ProductGrid items={result.items} s={s} />
            <Pagination s={s} page={result.page} pages={result.pages} baseUrl={url} />
          </>
        ) : (
          <div class="empty">
            <h2>{q ? t('Nothing found for “{q}”', { q }) : t('Nothing found')}</h2>
            <p>{filtering ? t('Try a wider price range or show {sold} {many} too.', { sold: soldLabel, many: w.many }) : t('Try a shorter word, check the spelling, or browse a different category.')}</p>
            <a class="btn btn-brand" href={filtering ? params({ min: null, max: null, stock: null, ...facetNulls }) : h('/products')}>{filtering ? t('Clear filters') : t('See all {many}', w)}</a>
          </div>
        )}
      </div>
    </Layout>
  );
}
