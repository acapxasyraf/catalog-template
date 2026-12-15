import { STATES, placeLabel, placeOf, stateName } from '../../lib/location';
import type { EnquiryStats } from '../../lib/enquiries';
import { LANGS, LANG_CODES, dateLocale, msg, tr, ui, type T } from '../../lib/i18n';
import type { ActivityRow } from '../../lib/activity';
import type { VisitDay, TopViewed } from '../../lib/visits';
import { ADMIN_SORTS } from '../../lib/products';
import type { Category, ProductImage, ProductRow, Settings, Variant } from '../../lib/types';
import { level, worst } from '../../lib/usage';
import { currencySymbol, formatPriceRange, mediaUrl, parseSpecs } from '../../lib/util';
import { AVAILABILITY_KEYS, WORDING_PRESETS, availabilityLabel, availabilityLabels, matchingPreset, words, type Availability } from '../../lib/wording';
import { KINDS, kindForWording, kindOf, parseAttrs, splitSpecs, unitOf, type Kind } from '../../lib/kinds';
import { faqText, parseFaqs } from '../../lib/save';
import { IconDownload, IconExternal, IconPlus, IconSearch, IconTrash, IconUpload, contactIcon } from '../icons';
import { Pagination } from '../site/components';
import { AdminLayout, MeterBar, meterLabel } from './layout';
import { TEMPLATE_VERSION } from '../../version';
import { AskReview } from './reviews';

type DashStats = { total: number; published: number; drafts: number; out_of_stock: number; no_photo: number };

export const methodLabel = (t: T, m: string) => ({ whatsapp: 'WhatsApp', call: t('Calls'), sms: 'SMS', email: t('Email') })[m] ?? m;

const enquiriesText = (t: T, n: number) => (n === 1 ? t('{n} enquiry', { n }) : t('{n} enquiries', { n }));

function EnquiryChart({ s, daily }: { s: Settings; daily: EnquiryStats['daily'] }) {
  const t = tr(s);
  const max = Math.max(1, ...daily.map((d) => d.n));
  const locale = dateLocale(ui(s).lang);
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <figure class="chart" aria-label={t('Enquiries per day, last 30 days')}>
      <div class="chart-plot">
        <span class="chart-max" aria-hidden="true">{max}</span>
        {daily.map((d) => (
          <div class="chart-col" tabindex={0} aria-label={`${fmt(d.day)}: ${enquiriesText(t, d.n)}`}>
            <div class="chart-bar" style={`height:${(d.n / max) * 100}%`}></div>
            <span class="chart-tip" role="tooltip">{fmt(d.day)}<strong>{d.n}</strong></span>
          </div>
        ))}
      </div>
      <figcaption class="chart-axis" aria-hidden="true">
        <span>{fmt(daily[0].day)}</span>
        <span>{t('Today')}</span>
      </figcaption>
    </figure>
  );
}

function VisitChart({ s, daily }: { s: Settings; daily: VisitDay[] }) {
  const t = tr(s);
  const max = Math.max(1, ...daily.map((d) => d.views));
  const locale = dateLocale(ui(s).lang);
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return (
    <figure class="chart chart-visits" aria-label={t('Page views per day, last 30 days')}>
      <div class="chart-plot">
        <span class="chart-max" aria-hidden="true">{max}</span>
        {daily.map((d) => (
          <div class="chart-col" tabindex={0} aria-label={`${fmt(d.day)}: ${t('{views} page views, {visitors} visitors', { views: d.views, visitors: d.visitors })}`}>
            <div class="chart-bar" style={`height:${(d.views / max) * 100}%`}></div>
            <span class="chart-tip" role="tooltip">{fmt(d.day)}<strong>{d.views}</strong>{t('{n} visitors', { n: d.visitors })}</span>
          </div>
        ))}
      </div>
      <figcaption class="chart-axis" aria-hidden="true">
        <span>{fmt(daily[0].day)}</span>
        <span>{t('Today')}</span>
      </figcaption>
    </figure>
  );
}

export function Dashboard({ s, stats, recent, enquiries, visits, notice, team }: { s: Settings; stats: DashStats; recent: ProductRow[]; enquiries: EnquiryStats; visits: { daily: VisitDay[]; top: TopViewed[] }; notice?: string; team?: { id: number | null; name: string; n: number }[] }) {
  const views30 = visits.daily.reduce((a, d) => a + d.views, 0);
  const visitors7 = visits.daily.slice(-7).reduce((a, d) => a + d.visitors, 0);
  const unread = s.admin?.unread ?? 0;
  const t = tr(s);
  const w = words(s);
  const missing: [string, string][] = [];
  if (!s.logoKey) missing.push([t('Upload your logo'), '/admin/settings#branding']);
  if (!s.whatsapp && !s.phone && !s.email) missing.push([t('Add contact details so customers can reach you'), '/admin/settings#contact']);
  if (!s.about) missing.push([t('Write a short description of your store'), '/admin/settings#details']);
  const attention: [number, string, string][] = (
    [
      [stats.out_of_stock, t('{count} marked “{label}” but still shown', { label: availabilityLabel(s, 'out_of_stock') }), '/admin/products?status=out_of_stock'],
      [stats.drafts, t('{count} hidden from the store'), '/admin/products?status=draft'],
      [stats.no_photo, t('{count} without a photo'), '/admin/products?sort=updated'],
    ] as [number, string, string][]
  ).filter(([n]) => n > 0);
  const diff = enquiries.total - enquiries.previous;
  const usage = worst(s.admin?.usage);
  return (
    <AdminLayout s={s} title={t('Overview')} section="dashboard" notice={notice} actions={<a class="btn btn-brand" href="/admin/products/new"><IconPlus size={18} /> {t('Add {one}', w)}</a>}>
      <p class="summary-line">
        {t.rich('{n} {items} in your store', { n: <strong>{stats.published}</strong>, items: stats.published === 1 ? w.one : w.many })}
        {stats.drafts > 0 && <>, {t.rich('{n} hidden', { n: <strong>{stats.drafts}</strong> })}</>}.
      </p>

      <section class="panel" data-tour="enquiries">
        <div class="panel-head">
          <h2>{t('Enquiries, last 30 days')}</h2>
          <a class="link" href="/admin/enquiries">{unread > 0 ? t('Inbox: {n} new', { n: unread }) : t('Open the inbox')}</a>
        </div>
        <p class="enq-total">
          {t.rich('{n} taps on your contact buttons', { n: <strong>{enquiries.total}</strong> })}
          {enquiries.previous > 0 ? (
            <span class="muted">
              {' '}({diff === 0 ? t('same as the 30 days before') : diff > 0 ? t('{n} more than the 30 days before', { n: diff }) : t('{n} fewer than the 30 days before', { n: -diff })})
            </span>
          ) : null}
        </p>
        {enquiries.total > 0 ? (
          <div class="enq-grid">
            <EnquiryChart s={s} daily={enquiries.daily} />
            <ul class="enq-methods" aria-label={t('By contact method')}>
              {Object.entries(enquiries.byMethod).map(([m, n]) => (
                <li>
                  <span class="enq-icon">{contactIcon(m, 18)}</span>
                  <span>{methodLabel(t, m)}</span>
                  <strong>{n}</strong>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p class="muted">{t('When customers tap WhatsApp, Call, SMS or Email on a {one}, it shows up here.', w)}</p>
        )}
        {enquiries.top.length > 0 && (
          <>
            <h3 class="sub-h">{t('Most asked about')}</h3>
            <ol class="toplist">
              {enquiries.top.map((x) => (
                <li>
                  <a href={`/admin/products/${x.id}`}>
                    <img src={mediaUrl(x.image_key)} alt="" width={40} height={40} loading="lazy" />
                    <span class="toplist-title">{x.title}</span>
                    <span class="muted toplist-split">
                      {Object.entries(x.byMethod).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${methodLabel(t, m)} ${n}`).join(', ')}
                    </span>
                    <strong class="toplist-n">{x.n}</strong>
                  </a>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {team && (
        <section class="panel" data-team-leads>
          <div class="panel-head">
            <h2>{t('Leads by salesperson, last 30 days')}</h2>
            <a class="link" href="/admin/team">{t('Sales team')}</a>
          </div>
          <ul class="team-leads">
            {team.map((r) => (
              <li>
                <a href={`/admin/enquiries?rep=${r.id ?? -1}`}>
                  <span>{r.id ? r.name : t('No salesperson (the store)')}</span>
                  <strong>{r.n}</strong>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section class="panel" data-tour="visits">
        <div class="panel-head">
          <h2>{t('Visits, last 30 days')}</h2>
        </div>
        <p class="enq-total">
          {t.rich('{n} page views', { n: <strong>{views30}</strong> })}
          <span class="muted"> · {t('{n} visitors in the last 7 days', { n: visitors7 })}</span>
        </p>
        {views30 > 0 ? (
          <div class="enq-grid">
            <VisitChart s={s} daily={visits.daily} />
            {visits.top.length > 0 && (
              <div>
                <h3 class="sub-h">{t('Most viewed')}</h3>
                <ol class="toplist toplist-plain">
                  {visits.top.map((x) => (
                    <li>
                      <a href={`/admin/products/${x.id}`}>
                        <span class="toplist-title">{x.title}</span>
                        <strong class="toplist-n">{x.views}</strong>
                      </a>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ) : (
          <p class="muted">{t('Visits are counted from today, without cookies. Your own visits while logged in are not counted.')}</p>
        )}
      </section>

      {(attention.length > 0 || missing.length > 0) && (
        <section class="panel">
          <h2>{t('Needs attention')}</h2>
          <ul class="todo">
            {attention.map(([n, label, href]) => (
              <li><a href={href}>{label.replace('{count}', w.count(n))}</a></li>
            ))}
            {missing.map(([label, href]) => (
              <li><a href={href}>{label}</a></li>
            ))}
          </ul>
        </section>
      )}

      {usage && (
        <section class="panel">
          <div class="panel-head">
            <h2>{t('Cloudflare free allowance')}</h2>
            <a class="link" href="/admin/usage">{t('Details')}</a>
          </div>
          <MeterBar s={s} m={usage} />
          <p class="muted small">
            {level(usage) === 'ok' ? t('Closest to its limit: {meter}. Nothing is billed while every meter stays under 100 %.', { meter: meterLabel(t, usage.id) }) : t('Closest to its limit: {meter}.', { meter: meterLabel(t, usage.id) })}
          </p>
        </section>
      )}

      <section class="panel">
        <div class="panel-head">
          <h2>{t('Recently updated')}</h2>
          <a class="link" href="/admin/products?sort=updated">{t('All {many}', w)}</a>
        </div>
        <ProductTable s={s} items={recent} />
      </section>
    </AdminLayout>
  );
}

function ProductTable({ s, items, selectable = false, team = {} }: { s: Settings; items: ProductRow[]; selectable?: boolean; team?: Record<number, string> }) {
  const t = tr(s);
  const w = words(s);
  const labels = availabilityLabels(s);
  if (!items.length) {
    return (
      <p class="muted ptable-empty">
        {t.rich('No {many} match. {add} or {import}.', {
          many: w.many,
          add: <a class="link" href="/admin/products/new">{t('Add a {one}', w)}</a>,
          import: <a class="link" href="/admin/import">{t('import a spreadsheet')}</a>,
        })}
      </p>
    );
  }
  return (
    <ul class={`ptable${selectable ? ' is-selectable' : ''}`}>
      {items.map((p) => (
        <li>
          {selectable && (
            <label class="ptable-check">
              <input type="checkbox" name="ids" value={p.id} form="bulk" aria-label={t('Select {title}', { title: p.title })} data-bulk-item />
            </label>
          )}
          <a class="ptable-row" href={`/admin/products/${p.id}`}>
            <img src={mediaUrl(p.image_key)} alt="" width={56} height={56} loading="lazy" />
            <span class="ptable-main">
              <strong>{p.title}</strong>
              <span class="muted">
                {p.category_name ?? t('No category')}
                {p.option1_name ? `, ${p.option2_name ? t('{a} and {b} options', { a: p.option1_name, b: p.option2_name.toLowerCase() }) : t('{a} options', { a: p.option1_name })}` : ''}
                {p.sku ? `, ${p.sku}` : ''}
              </span>
            </span>
            <span class="ptable-price">{formatPriceRange(p, s)}</span>
            <span class="ptable-badges">
              {p.published ? <span class="badge badge-ok">{t('Visible')}</span> : <span class="badge">{t('Hidden')}</span>}
              {p.added_by && team[p.added_by] && !p.published ? <span class="badge badge-brand" data-added-by>{t('Added by {name}: waiting for you', { name: team[p.added_by] })}</span> : null}
              {p.featured ? <span class="badge badge-brand">{t('Featured')}</span> : null}
              {p.availability !== 'in_stock' && <span class="badge badge-warn">{labels[p.availability as Availability]}</span>}
              {(p.enquiry_count ?? 0) > 0 && <span class="badge" title={t('Enquiries in the last 30 days')}>{enquiriesText(t, p.enquiry_count ?? 0)}</span>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

type ListFilters = { q: string; status: string; categoryId: number | null; sort: string };

export function ProductsList({ s, url, filters, categories, result, notice, team = {} }: { s: Settings; url: URL; filters: ListFilters; categories: Category[]; result: { items: ProductRow[]; total: number; page: number; pages: number }; notice?: string; team?: Record<number, string> }) {
  const t = tr(s);
  const w = words(s);
  const labels = availabilityLabels(s);
  return (
    <AdminLayout
      s={s}
      title={w.Many}
      section="products"
      notice={notice}
      actions={
        <>
          <a class="btn btn-ghost" href="/admin/import"><IconUpload size={18} /> {t('Import')}</a>
          <a class="btn btn-ghost" href="/admin/products/export.csv"><IconDownload size={18} /> {t('Export')}</a>
          <a class="btn btn-brand" href="/admin/products/new"><IconPlus size={18} /> {t('Add {one}', w)}</a>
        </>
      }
    >
      <form class="admin-filter" method="get" data-autosubmit>
        <label class="field-search">
          <IconSearch size={18} />
          <input type="search" name="q" value={filters.q} placeholder={t('Search title, description, code or option')} aria-label={t('Search {many}', w)} />
        </label>
        <select name="status" aria-label={t('Status')}>
          <option value="" selected={!filters.status}>{t('All statuses')}</option>
          <option value="published" selected={filters.status === 'published'}>{t('Visible')}</option>
          <option value="draft" selected={filters.status === 'draft'}>{t('Hidden')}</option>
          <option value="featured" selected={filters.status === 'featured'}>{t('Featured')}</option>
          <option value="out_of_stock" selected={filters.status === 'out_of_stock'}>{availabilityLabel(s, 'out_of_stock')}</option>
        </select>
        <select name="category" aria-label={t('Category')}>
          <option value="">{t('All categories')}</option>
          {categories.map((c) => (
            <option value={c.id} selected={c.id === filters.categoryId}>{c.name}</option>
          ))}
        </select>
        <select name="sort" aria-label={t('Sort by')}>
          {Object.entries(ADMIN_SORTS).map(([k, v]) => (
            <option value={k} selected={(filters.sort || 'newest') === k}>{t(v)}</option>
          ))}
        </select>
      </form>

      <form method="post" action="/admin/products/bulk" id="bulk" class="bulkbar" data-bulk data-confirm-delete={t('Delete the selected {many} and their photos? This cannot be undone.', w)}>
        <input type="hidden" name="f_q" value={filters.q} />
        <input type="hidden" name="f_status" value={filters.status} />
        <input type="hidden" name="f_category" value={filters.categoryId ?? ''} />
        <input type="hidden" name="f_sort" value={filters.sort} />
        <label class="bulk-all">
          <input type="checkbox" data-bulk-all aria-label={t('Select all on this page')} />
          <span data-bulk-count>{w.count(result.total)}</span>
        </label>
        <div class="bulk-actions" data-bulk-actions>
          {result.total > result.items.length && (
            <label class="check bulk-scope" hidden data-bulk-scope>
              <input type="checkbox" name="scope" value="all" /> {t('Apply to all {n} matching {many}', { ...w, n: result.total })}
            </label>
          )}
          <select name="action" aria-label={t('Action for selected {many}', w)} data-bulk-action>
            <option value="">{t('Choose an action…')}</option>
            <option value="publish">{t('Show in store')}</option>
            <option value="unpublish">{t('Hide from store')}</option>
            <option value="feature">{t('Feature on home page')}</option>
            <option value="unfeature">{t('Stop featuring')}</option>
            <option value="availability">{t('Set availability…')}</option>
            <option value="category">{t('Move to category…')}</option>
            <option value="location">{t('Set location…')}</option>
            <option value="delete">{t('Delete')}</option>
          </select>
          <select name="availability" aria-label={t('Availability')} hidden data-bulk-for="availability">
            {Object.entries(labels).map(([k, v]) => <option value={k}>{v}</option>)}
          </select>
          <select name="category_id" aria-label={t('Category')} hidden data-bulk-for="category">
            <option value="">{t('No category')}</option>
            {categories.map((c) => <option value={c.id}>{c.name}</option>)}
          </select>
          <span hidden data-bulk-for="location" class="bulk-location">
            {s.seo.country === 'MY' && (
              <select name="state" aria-label={t('State')}>
                <option value="">{t('Same as the store')}</option>
                {STATES.map((st) => <option value={st.code}>{stateName(st.code, ui(s).lang)}</option>)}
              </select>
            )}
            <input name="town" maxlength={60} placeholder={t('Town or area')} aria-label={t('Town or area')} />
          </span>
          <button class="btn btn-outline" type="submit">{t('Apply')}</button>
        </div>
      </form>

      <section class="panel panel-flush">
        <ProductTable s={s} items={result.items} selectable team={team} />
      </section>
      <Pagination s={s} page={result.page} pages={result.pages} baseUrl={url} />
    </AdminLayout>
  );
}

type EditVariant = Pick<Variant, 'id' | 'option1' | 'option2' | 'price_cents' | 'sku' | 'availability' | 'image_id'>;

function VariantRow({ t, v, images, money, labels }: { t: T; v: EditVariant | null; images: ProductImage[]; money: (c: number | null | undefined) => string; labels: Record<Availability, string> }) {
  return (
    <tr data-variant-row>
      <td>
        <input type="hidden" name="v_id" value={v?.id ? String(v.id) : ''} />
        <input name="v_opt1" value={v?.option1 ?? ''} aria-label={t('First option value')} placeholder={t('e.g. Large')} />
      </td>
      <td data-opt2-col>
        <input name="v_opt2" value={v?.option2 ?? ''} aria-label={t('Second option value')} placeholder={t('e.g. Blue')} />
      </td>
      <td><input name="v_price" inputmode="decimal" value={money(v?.price_cents)} aria-label={t('Price')} placeholder={t('Base')} /></td>
      <td>
        <select name="v_avail" aria-label={t('Availability')}>
          {Object.entries(labels).map(([k, label]) => <option value={k} selected={(v?.availability ?? 'in_stock') === k}>{label}</option>)}
        </select>
      </td>
      <td><input name="v_sku" value={v?.sku ?? ''} aria-label="SKU" /></td>
      <td>
        <select name="v_image" aria-label={t('Photo')}>
          <option value="">{t('Main')}</option>
          {images.map((img, i) => <option value={img.id} selected={v?.image_id === img.id}>{t('Photo {n}', { n: i + 1 })}</option>)}
        </select>
      </td>
      <td>
        <button type="button" class="btn btn-ghost btn-icon danger" data-variant-remove aria-label={t('Remove this option')}><IconTrash size={18} /></button>
      </td>
    </tr>
  );
}

/** Watermark settings for admin.js, which stamps photos in the browser before upload. */
export function watermarkData(s: Settings): string | undefined {
  const wm = s.watermark;
  if (!wm.enabled) return undefined;
  const logo = wm.mode === 'logo' && s.logoKey ? mediaUrl(s.icon512Key || s.logoKey) : '';
  return JSON.stringify({ position: wm.position, text: logo ? '' : wm.text.trim() || s.storeName, logo });
}

export function ProductForm({ s, p, images, variants, categories, enquiries, towns = [], uploadsBlocked, error, notice }: { s: Settings; p: Partial<ProductRow> | null; images: ProductImage[]; variants: EditVariant[]; categories: Category[]; enquiries?: { total: number; byMethod: Record<string, number> }; towns?: string[]; uploadsBlocked?: boolean; error?: string; notice?: string }) {
  const t = tr(s);
  const isNew = !p?.id;
  const w = words(s);
  const labels = availabilityLabels(s);
  const lang = ui(s).lang;
  const kind = kindOf({ kind: p?.kind, category_kind: categories.find((c) => c.id === p?.category_id)?.kind }, s.defaultKind);
  // Specification lines that match the type's fields fill those fields ("Year: 2021" → Year).
  const split = splitSpecs(kind, parseAttrs(p?.attrs), parseSpecs(p?.specs ?? '[]'));
  const specText = split.specs.map(([k, v]) => `${k}: ${v}`).join('\n');
  const faqs = parseFaqs(p?.faqs);
  const kindNames = Object.fromEntries(KINDS.map((k) => [k.id, k.name[lang]]));
  const readiness = searchReadiness(t, p, images, kind, split.attrs, faqs);
  const money = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
  const hasOptions = !!p?.option1_name || variants.length > 0;
  // Template 1.8: a salesperson edits content only; the owner keeps visibility, featuring and deleting.
  const sales = s.admin?.sales;
  const showLowest = sales ? sales.perms.lowest : !!(s.admin?.team || p?.lowest_cents != null || p?.private_note);
  const showNote = sales ? sales.perms.notes : showLowest;
  return (
    <AdminLayout
      s={s}
      title={isNew ? t('Add {one}', w) : t('Edit {one}', w)}
      section={sales ? 'stock' : 'products'}
      error={error}
      notice={notice}
      actions={
        isNew ? undefined : (
          <>
            {!sales && (
              <form method="post" action={`/admin/products/${p!.id}/duplicate`} class="inline">
                <button class="btn btn-ghost" type="submit" title={t('Makes a hidden copy with the same details and photos')}><IconPlus size={18} /> {t('Duplicate')}</button>
              </form>
            )}
            <AskReview s={s} product={p!.id} back={`/admin/products/${p!.id}`} />
            {p?.published ? <a class="btn btn-ghost" href={`/p/${p.slug}`} target="_blank" rel="noopener"><IconExternal size={18} /> {t('View in store')}</a> : null}
          </>
        )
      }
    >
      <form method="post" enctype="multipart/form-data" class="form form-product" action={isNew ? '/admin/products/new' : `/admin/products/${p!.id}`}>
        <div class="form-col">
          <section class="panel">
            <h2>{t('Basics')}</h2>
            <label class="field">
              <span>{t('{One} name', w)}</span>
              <input name="title" required maxlength={160} value={p?.title ?? ''} />
            </label>
            <label class="field">
              <span>{t('Short summary')}</span>
              <input name="summary" maxlength={240} value={p?.summary ?? ''} />
              <small class="muted">{t('One sentence shown under the name and in search results.')}</small>
            </label>
            <label class="field">
              <span>{t('Full description')}</span>
              <textarea name="description" rows={8}>{p?.description ?? ''}</textarea>
              <small class="muted">{t('Leave an empty line between paragraphs.')}</small>
            </label>
          </section>

          <section class="panel" data-tour="details">
            <div class="panel-head">
              <h2>{t('Details')}</h2>
              <label class="field field-inline">
                <span>{t('Type')}</span>
                <select name="kind" data-kind-select data-default={s.defaultKind} data-names={JSON.stringify({ ...kindNames, same: t('Same as its category ({type})') })}>
                  <option value="">{t('Same as its category ({type})', { type: kindNames[kindOf({ category_kind: categories.find((c) => c.id === p?.category_id)?.kind }, s.defaultKind).id] })}</option>
                  {KINDS.map((k) => <option value={k.id} selected={p?.kind === k.id}>{k.name[lang]}</option>)}
                </select>
              </label>
            </div>
            <p class="muted small">{t('Filled-in details show as key facts on the {one}, become filters, and tell search engines and AI assistants exactly what you sell.', w)}</p>
            {KINDS.map((k) => {
              const values = k.id === kind.id ? split.attrs : parseAttrs(p?.attrs);
              const on = k.id === kind.id;
              return (
                <div class="kind-fields" data-kind-fields={k.id} hidden={!on}>
                  {k.fields.map((f) => {
                    const unit = unitOf(f, s.seo);
                    return (
                      <label class="field">
                        <span>{f.label[lang]}{unit ? ` (${unit === 'sqft' ? 'sq ft' : unit === 'm2' ? 'm²' : unit})` : ''}</span>
                        <input
                          name={`attr_${k.id}_${f.key}`}
                          value={values[f.key] ?? ''}
                          maxlength={300}
                          disabled={!on}
                          data-attr={f.key}
                          list={f.options ? `dl-${k.id}-${f.key}` : undefined}
                          inputmode={f.type === 'number' || f.type === 'year' ? 'numeric' : undefined}
                          placeholder={f.hint?.[lang] ?? (f.options ? f.options.slice(0, 3).map((x) => x[lang]).join(', ') : f.type === 'year' ? '2021' : '')}
                        />
                        {f.options && (
                          <datalist id={`dl-${k.id}-${f.key}`}>
                            {f.options.map((x) => <option value={x[lang]} />)}
                          </datalist>
                        )}
                      </label>
                    );
                  })}
                </div>
              );
            })}
            <label class="field">
              <span>{t('Other specifications')}</span>
              <textarea name="specs" rows={4} placeholder={t('Material: Stoneware\nSize: 18 cm tall')}>{specText}</textarea>
              <small class="muted">{t('Anything else, one per line, written as “Label: value”.')}</small>
            </label>
          </section>

          <LocationPanel s={s} p={p} towns={towns} />

          <section class="panel">
            <h2>{t('Questions buyers ask')}</h2>
            <label class="field">
              <span class="sr-only">{t('Questions and answers')}</span>
              <textarea name="faqs" rows={6} placeholder={t('Is the price negotiable?\nA little, for cash buyers.\n\nCan I view it this weekend?\nYes, message us to book a time.')}>{faqText(faqs)}</textarea>
              <small class="muted">{t('Write each question on one line and its answer below it. Leave an empty line between questions. They show on the {one} and help Google and AI assistants answer people’s questions with your store.', w)}</small>
            </label>
          </section>

          <section class="panel">
            <h2>{t('Photos')}</h2>
            {images.length > 0 && (
              <ul class="img-manage">
                {images.map((img, i) => (
                  <li>
                    <img src={mediaUrl(img.key)} alt="" width={140} height={140} />
                    <span class="img-n">{t('Photo {n}', { n: i + 1 })}</span>
                    <label class="radio"><input type="radio" name="cover" value={img.id} checked={i === 0} /> {t('Main photo')}</label>
                    <label class="check check-danger"><input type="checkbox" name="remove_image" value={img.id} /> {t('Remove')}</label>
                  </li>
                ))}
              </ul>
            )}
            {uploadsBlocked ? (
              <p class="alert alert-err">{t('New photos are paused: the photo storage is nearly at the free limit. See Usage for what to do.')} <a class="link" href="/admin/usage">{t('Usage')}</a></p>
            ) : (
              <label class="dropzone">
                <input type="file" name="images" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple data-compress="1600" data-watermark={watermarkData(s)} />
                <span><IconPlus size={20} /> {t('Add photos')}</span>
                <small class="muted">
                  {t('Large photos are resized to 1600 px and saved as JPG before upload, so they also show in WhatsApp link previews.')}
                  {s.watermark.enabled ? ` ${t('New photos get your watermark.')}` : ''}
                </small>
              </label>
            )}
            <ul class="img-preview" data-preview></ul>
          </section>

          <section class="panel" data-variants>
            <div class="panel-head">
              <h2>{t('Options')}</h2>
              <label class="switch switch-sm"><input type="checkbox" data-variants-toggle checked={hasOptions} /> <span>{t('This {one} comes in options', w)}</span></label>
            </div>
            <p class="muted small" data-variants-off hidden={hasOptions}>{t('Turn this on for {many} sold in different sizes, colours or materials. Each option gets its own price, stock and photo.', w)}</p>
            <div data-variants-on hidden={!hasOptions}>
              <div class="field-row">
                <label class="field"><span>{t('First option name')}</span><input name="option1_name" value={p?.option1_name ?? ''} placeholder={t('Size')} maxlength={40} data-opt1-name /></label>
                <label class="field"><span>{t('Second option name (optional)')}</span><input name="option2_name" value={p?.option2_name ?? ''} placeholder={t('Colour')} maxlength={40} data-opt2-name /></label>
              </div>
              <details class="generate">
                <summary>{t('Create every combination')}</summary>
                <div class="field-row">
                  <label class="field"><span data-gen1-label>{t('{name} values', { name: p?.option1_name || t('First option') })}</span><input data-gen1 placeholder={t('Small, Medium, Large')} /></label>
                  <label class="field"><span data-gen2-label>{t('{name} values', { name: p?.option2_name || t('Second option') })}</span><input data-gen2 placeholder={t('Sand, Ink')} /></label>
                </div>
                <button type="button" class="btn btn-outline" data-generate>{t('Add combinations')}</button>
              </details>
              <div class="vtable-wrap">
                <table class="vtable">
                  <thead>
                    <tr>
                      <th data-opt1-head>{p?.option1_name || t('Option 1')}</th>
                      <th data-opt2-col data-opt2-head>{p?.option2_name || t('Option 2')}</th>
                      <th>{t('Price')}</th>
                      <th>{t('Availability')}</th>
                      <th>SKU</th>
                      <th>{t('Photo')}</th>
                      <th><span class="sr-only">{t('Remove')}</span></th>
                    </tr>
                  </thead>
                  <tbody data-variant-body>
                    {variants.map((v) => <VariantRow t={t} v={v} images={images} money={money} labels={labels} />)}
                  </tbody>
                </table>
              </div>
              <template data-variant-template><VariantRow t={t} v={null} images={images} money={money} labels={labels} /></template>
              <button type="button" class="btn btn-ghost" data-variant-add><IconPlus size={18} /> {t('Add an option')}</button>
              <p class="muted small">{t('Leave a price empty to use the base price. To pick a photo for a new upload, save first.')}</p>
            </div>
          </section>
        </div>

        <div class="form-col form-col-side">
          {enquiries && (
            <section class="panel">
              <h2>{t('Enquiries')}</h2>
              {enquiries.total > 0 ? (
                <p>
                  {t.rich('{n} in the last 30 days', { n: <strong>{enquiries.total}</strong> })}
                  <span class="muted"> ({Object.entries(enquiries.byMethod).map(([m, n]) => `${methodLabel(t, m)} ${n}`).join(', ')})</span>
                  {' '}<a class="link" href={`/admin/enquiries?product=${p!.id}`}>{t('See them')}</a>
                </p>
              ) : (
                <p class="muted">{t('No contact-button taps in the last 30 days.')}</p>
              )}
            </section>
          )}
          <section class="panel readiness">
            <div class="panel-head">
              <h2>{t('Search readiness')}</h2>
              <span class={`readiness-score${readiness.done === readiness.items.length ? ' is-done' : ''}`}>{t('{done} of {total}', { done: readiness.done, total: readiness.items.length })}</span>
            </div>
            <ul class="readiness-list">
              {readiness.items.map((r) => <li class={r.ok ? 'is-ok' : ''}><span aria-hidden="true">{r.ok ? '✓' : '○'}</span> {r.label}<span class="sr-only">{r.ok ? ` (${t('done')})` : ` (${t('to do')})`}</span></li>)}
            </ul>
            <p class="muted small">{t('Updated when you save.')}</p>
          </section>
          <section class="panel">
            <h2>{t('Visibility')}</h2>
            {sales ? (
              <p class="muted" data-visibility-note>{p?.published ? t('On the site. Only the owner can hide or feature it.') : t('Hidden until the owner shows it in the store.')}</p>
            ) : (
              <>
                <label class="switch"><input type="checkbox" name="published" value="1" checked={isNew || !!p?.published} /> <span>{t('Show in store')}</span></label>
                <label class="switch"><input type="checkbox" name="featured" value="1" checked={!!p?.featured} /> <span>{t('Feature on home page')}</span></label>
              </>
            )}
          </section>
          {(showLowest || showNote) && (
            <section class="panel panel-private" data-team-only>
              <h2>{t('Only for your team')}</h2>
              <p class="muted small">{sales ? t('Buyers never see these.') : t('Buyers never see these. Salespeople see them only if you allow it on the Sales team page.')}</p>
              {showLowest && (
                <label class="field">
                  <span>{t('Lowest price ({symbol})', { symbol: currencySymbol(s) })}</span>
                  <input name="lowest_price" inputmode="decimal" value={money(p?.lowest_cents)} readonly={!!sales} />
                </label>
              )}
              {showNote && (
                <label class="field">
                  <span>{t('Private note')}</span>
                  <textarea name="private_note" rows={3} maxlength={2000} readonly={!!sales} placeholder={t('For example: reserved for Encik Ali, deposit paid')}>{p?.private_note ?? ''}</textarea>
                </label>
              )}
            </section>
          )}
          <section class="panel">
            <h2>{t('Price and stock')}</h2>
            <div class="field-row">
              <label class="field">
                <span>{t('Price ({symbol})', { symbol: currencySymbol(s) })}</span>
                <input name="price" inputmode="decimal" value={money(p?.price_cents)} placeholder={t('Empty = on request')} />
              </label>
              <label class="field">
                <span>{t('Was (optional)')}</span>
                <input name="compare" inputmode="decimal" value={money(p?.compare_cents)} />
              </label>
            </div>
            <label class="field" data-base-stock hidden={hasOptions}>
              <span>{t('Availability')}</span>
              <select name="availability">
                {Object.entries(labels).map(([k, v]) => (
                  <option value={k} selected={(p?.availability ?? 'in_stock') === k}>{v}</option>
                ))}
              </select>
            </label>
            <p class="muted small" data-options-stock hidden={!hasOptions}>{t('Stock is set for each option.')}</p>
            <label class="field">
              <span>{t('{One} code (SKU)', w)}</span>
              <input name="sku" maxlength={60} value={p?.sku ?? ''} />
            </label>
          </section>
          <section class="panel">
            <h2>{t('Organise')}</h2>
            <label class="field">
              <span>{t('Category')}</span>
              <select name="category_id">
                <option value="">{t('No category')}</option>
                {categories.map((c) => (
                  <option value={c.id} selected={c.id === p?.category_id} data-kind={c.kind}>{c.name}</option>
                ))}
              </select>
            </label>
            <label class="field">
              <span>{t('Web address')}</span>
              <input name="slug" maxlength={80} value={p?.slug ?? ''} placeholder={t('Created from the name')} pattern="[a-z0-9\-]*" />
              <small class="muted">{t('Lowercase letters, numbers and dashes.')}</small>
            </label>
          </section>
          <div class="form-actions sticky-actions">
            <button class="btn btn-brand btn-lg" type="submit">{isNew ? t('Add {one}', w) : t('Save changes')}</button>
            <a class="btn btn-ghost" href={sales ? '/admin/stock' : '/admin/products'}>{t('Cancel')}</a>
          </div>
        </div>
      </form>
      {!isNew && !sales && (
        <form method="post" action={`/admin/products/${p!.id}/delete`} class="danger-zone" data-confirm={t('Delete this {one} permanently? Its photos are removed too.', w)}>
          <div>
            <h2>{t('Delete {one}', w)}</h2>
            <p class="muted">{t('Removes the {one} and its photos. This cannot be undone.', w)}</p>
          </div>
          <button class="btn btn-danger" type="submit"><IconTrash size={18} /> {t('Delete {one}', w)}</button>
        </form>
      )}
    </AdminLayout>
  );
}

/** What a listing still needs to show well in Google and AI answers. */
function searchReadiness(t: T, p: Partial<ProductRow> | null, images: ProductImage[], kind: Kind, attrs: Record<string, string>, faqs: [string, string][]) {
  const keyFields = kind.fields.filter((f) => f.fact);
  const filled = keyFields.filter((f) => attrs[f.key]).length;
  const photos = images.filter((i) => !i.key.startsWith('ph:')).length;
  const items = [
    { ok: (p?.summary ?? '').length >= 40, label: t('A summary of a sentence or two (Google shows it under the name)') },
    { ok: (p?.description ?? '').length >= 200, label: t('A description of a few paragraphs') },
    { ok: photos >= 3, label: t('At least 3 photos ({n} now)', { n: photos }) },
    { ok: !keyFields.length || filled === keyFields.length, label: t('Key details filled in ({n} of {total})', { n: filled, total: keyFields.length }) },
    { ok: p?.price_cents != null || (p?.price_min_cents ?? null) != null, label: t('A price') },
    { ok: faqs.length >= 2, label: t('At least 2 questions and answers') },
    { ok: !!p?.category_id, label: t('A category') },
  ];
  return { items, done: items.filter((i) => i.ok).length };
}

export function CategoriesPage({ s, categories, notice, error }: { s: Settings; categories: Category[]; notice?: string; error?: string }) {
  const t = tr(s);
  const w = words(s);
  const lang = ui(s).lang;
  const usual = KINDS.find((k) => k.id === s.defaultKind)?.name[lang] ?? '';
  const kindSelect = (value: string) => (
    <select name="kind" aria-label={t('Type of listing')} class="cat-kind">
      <option value="">{t('Usual type ({type})', { type: usual })}</option>
      {KINDS.map((k) => <option value={k.id} selected={value === k.id}>{k.name[lang]}</option>)}
    </select>
  );
  return (
    <AdminLayout s={s} title={t('Categories')} section="categories" notice={notice} error={error}>
      <section class="panel">
        <h2>{t('Add a category')}</h2>
        <form method="post" action="/admin/categories" class="inline-form">
          <label class="field grow">
            <span class="sr-only">{t('Category name')}</span>
            <input name="name" required maxlength={60} placeholder={t('Category name, e.g. Lighting')} />
          </label>
          {kindSelect('')}
          <button class="btn btn-brand" type="submit"><IconPlus size={18} /> {t('Add category')}</button>
        </form>
      </section>
      <section class="panel">
        <h2>{t('Your categories')}</h2>
        {categories.length === 0 && <p class="muted">{t('No categories yet.')}</p>}
        <ul class="cat-list">
          {categories.map((c) => (
            <li>
              <form method="post" action={`/admin/categories/${c.id}`} class="cat-form">
                <div class="cat-row">
                  <input name="name" value={c.name} required maxlength={60} aria-label={t('Category name')} />
                  {kindSelect(c.kind)}
                  <input name="sort" type="number" value={c.sort} aria-label={t('Display order')} class="cat-sort" title={t('Display order')} />
                  <span class="muted cat-count">{w.count(c.count ?? 0)}</span>
                  <button class="btn btn-ghost" type="submit">{t('Save')}</button>
                  <button class="btn btn-ghost btn-icon danger" type="submit" formaction={`/admin/categories/${c.id}/delete`} aria-label={t('Delete {name}', { name: c.name })} data-confirm-click={t('Delete this category? Its {many} stay, without a category.', w)}>
                    <IconTrash size={18} />
                  </button>
                </div>
                <details class="cat-more" open={!!c.description || undefined}>
                  <summary>{c.description ? t('Introduction') : t('Add an introduction')}</summary>
                  <label class="field">
                    <span class="sr-only">{t('Introduction')}</span>
                    <textarea name="description" rows={3} maxlength={1000} placeholder={t('A few sentences about this category: what you have, brands, price range, who it suits.')}>{c.description}</textarea>
                    <small class="muted">{t('Shown at the top of the category page and used by search engines.')}</small>
                  </label>
                </details>
              </form>
            </li>
          ))}
        </ul>
        <p class="muted small">{t('Lower order numbers appear first. A category’s type decides the detail fields of its {many}; “Usual type” follows Store settings → What you sell.', w)}</p>
      </section>
    </AdminLayout>
  );
}

export function SettingsPage({ s, notice, error }: { s: Settings; notice?: string; error?: string }) {
  const t = tr(s);
  const m = s.contactMethods;
  const w = words(s);
  const asLang = (lang: 'en' | 'ms') => ({ ...s, ui: { lang, main: lang, base: '', path: '/', other: null } });
  const en = asLang('en'), ms = asLang('ms');
  const wEn = words(en), wMs = words(ms);
  const lEn = availabilityLabels(en), lMs = availabilityLabels(ms);
  const preset = matchingPreset(s);
  const adminMs = ui(s).lang === 'ms';
  const presetData = Object.fromEntries(WORDING_PRESETS.map((p) => [p.id, { en: p.wording, ms: p.ms, kind: kindForWording(p.wording.itemSingular) }]));
  const lang = ui(s).lang;
  const stateHelp: Record<Availability, string> = {
    in_stock: t('Available now'),
    low_stock: t('Almost gone'),
    out_of_stock: t('No longer available'),
    preorder: t('Can be ordered or booked'),
  };
  const other = s.language === 'en' ? 'ms' : 'en';
  const wm = s.watermark;
  const positions: [Settings['watermark']['position'], string][] = [
    ['br', t('Bottom right')], ['bl', t('Bottom left')], ['tr', t('Top right')], ['tl', t('Top left')], ['c', t('Centre')],
  ];
  return (
    <AdminLayout s={s} title={t('Store settings')} section="settings" notice={notice} error={error}>
      <nav class="subnav" aria-label={t('Settings sections')}>
        <a href="#branding">{t('Branding')}</a>
        <a href="#language">{t('Language')}</a>
        <a href="#wording">{t('What you sell')}</a>
        <a href="#details">{t('Store details')}</a>
        <a href="#contact">{t('Contact')}</a>
        <a href="#photos">{t('Photos')}</a>
        <a href="#social">{t('Social links')}</a>
      </nav>
      <form method="post" enctype="multipart/form-data" class="form form-settings" action="/admin/settings">
        <section class="panel" id="branding">
          <h2>{t('Branding')}</h2>
          <div class="logo-field">
            <div class="logo-preview" data-logo-preview>
              {s.logoKey ? <img src={mediaUrl(s.logoKey)} alt={t('Current logo')} /> : <span class="brand-mono" style="width:96px;height:96px;font-size:44px">{(s.storeName[0] || 'S').toUpperCase()}</span>}
            </div>
            <div>
              <label class="btn btn-outline file-btn">
                <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" data-logo-input />
                {t('Upload logo')}
              </label>
              {s.logoKey && <label class="check check-danger"><input type="checkbox" name="remove_logo" value="1" /> {t('Remove logo')}</label>}
              <p class="muted small">{t('A square image works best. It is also used as the app icon on phones.')}</p>
              <input type="file" name="icon192" hidden data-icon="192" />
              <input type="file" name="icon512" hidden data-icon="512" />
            </div>
          </div>
          <label class="field">
            <span>{t('Store name')}</span>
            <input name="storeName" required maxlength={60} value={s.storeName} />
          </label>
          <label class="field">
            <span>{t('Tagline')}</span>
            <input name="tagline" maxlength={120} value={s.tagline} />
          </label>
          <p class="muted small">{t.rich('Colour, fonts and layout are on the {link} page.', { link: <a class="link" href="/admin/appearance">{t('Appearance')}</a> })}</p>
          <label class="field">
            <span>{t('Home page headline')}</span>
            <input name="heroTitle" maxlength={100} value={s.heroTitle} placeholder={s.storeName} />
          </label>
          <label class="field">
            <span>{t('Home page intro')}</span>
            <textarea name="heroText" rows={2} maxlength={300}>{s.heroText}</textarea>
          </label>
        </section>

        <section class="panel" id="language">
          <h2>{t('Language')}</h2>
          <div class="field-row">
            <label class="field"><span>{t('Main language of the store')}</span>
              <select name="language">
                {LANG_CODES.map((l) => <option value={l} selected={s.language === l}>{LANGS[l].name}</option>)}
              </select>
              <small class="muted">{t('Pages open in this language. Write your titles and descriptions in it.')}</small>
            </label>
            <label class="field"><span>{t('Admin area language')}</span>
              <select name="adminLanguage">
                {LANG_CODES.map((l) => <option value={l} selected={s.adminLanguage === l}>{LANGS[l].name}</option>)}
              </select>
            </label>
          </div>
          <label class="switch"><input type="checkbox" name="languageSwitch" value="1" checked={s.languageSwitch} /> <span>{t('Offer the other language too, with a BM / EN switch on every page')}</span></label>
          <p class="muted small">{t('Menus, buttons and labels switch language. Your own titles and descriptions stay as you wrote them.')}</p>
          <details class="generate" open={Object.values(s.secondary).some(Boolean)}>
            <summary>{t('Store texts in {lang} (optional)', { lang: LANGS[other].name })}</summary>
            <p class="muted small">{t('Shown on {lang} pages. Leave a field empty to show the main-language text.', { lang: LANGS[other].name })}</p>
            <label class="field"><span>{t('Tagline')}</span><input name="sec_tagline" maxlength={120} value={s.secondary.tagline} placeholder={s.tagline} /></label>
            <label class="field"><span>{t('Home page headline')}</span><input name="sec_heroTitle" maxlength={100} value={s.secondary.heroTitle} placeholder={s.heroTitle || s.storeName} /></label>
            <label class="field"><span>{t('Home page intro')}</span><textarea name="sec_heroText" rows={2} maxlength={300} placeholder={s.heroText}>{s.secondary.heroText}</textarea></label>
            <label class="field"><span>{t('About the store')}</span><textarea name="sec_about" rows={5}>{s.secondary.about}</textarea></label>
            <label class="field"><span>{t('Message customers start with')}</span><textarea name="sec_messageTemplate" rows={2} maxlength={500} placeholder={s.messageTemplate}>{s.secondary.messageTemplate}</textarea></label>
          </details>
        </section>

        <section class="panel" id="wording">
          <h2>{t('What you sell')}</h2>
          <p class="muted">{t('The words your store uses for the things it lists, on the site and in this admin area: “All cars”, “Ask about this property”, “Add service”.')}</p>
          <label class="field"><span>{t('Start from')}</span>
            <select name="wordingPreset" data-wording-preset data-presets={JSON.stringify(presetData)}>
              {WORDING_PRESETS.map((p) => <option value={p.id} selected={preset === p.id}>{adminMs ? p.nameMs : p.name}</option>)}
              <option value="custom" selected={preset === 'custom'}>{t('Custom')}</option>
            </select>
            <small class="muted">{t('Picking one fills in the fields below. You can then change any of them.')}</small>
          </label>
          <div class="wording-grid" role="group" aria-label={t('Words in each language')}>
            <span></span>
            <strong class="small">English</strong>
            <strong class="small">Bahasa Melayu</strong>
            <span class="wording-label">{t('One item is called')}</span>
            <input name="itemSingular" value={wEn.one} maxlength={30} placeholder="car" required data-wording="en.itemSingular" aria-label={t('One item is called') + ' (English)'} />
            <input name="itemSingularMs" value={wMs.one} maxlength={30} placeholder="kereta" required data-wording="ms.itemSingular" aria-label={t('One item is called') + ' (Bahasa Melayu)'} />
            <span class="wording-label">{t('Several are called')}</span>
            <input name="itemPlural" value={wEn.many} maxlength={30} placeholder="cars" required data-wording="en.itemPlural" aria-label={t('Several are called') + ' (English)'} />
            <input name="itemPluralMs" value={wMs.many} maxlength={30} placeholder="kereta" required data-wording="ms.itemPlural" aria-label={t('Several are called') + ' (Bahasa Melayu)'} />
            {AVAILABILITY_KEYS.map((k) => (
              <>
                <span class="wording-label">{stateHelp[k]}</span>
                <input name={`avail_${k}`} value={lEn[k]} maxlength={40} required data-wording={`en.availabilityLabels.${k}`} aria-label={`${stateHelp[k]} (English)`} />
                <input name={`availMs_${k}`} value={lMs[k]} maxlength={40} required data-wording={`ms.availabilityLabels.${k}`} aria-label={`${stateHelp[k]} (Bahasa Melayu)`} />
              </>
            ))}
          </div>
          <p class="muted small">{t('Availability labels are shown on each {one} and in the filters.', w)}</p>
          <label class="field">
            <span>{t('Usual type of listing')}</span>
            <select name="defaultKind" data-default-kind>
              {KINDS.map((k) => <option value={k.id} selected={s.defaultKind === k.id}>{k.name[lang]}</option>)}
            </select>
            <small class="muted">{t('Decides the detail fields in the form (make, year and mileage for cars; RAM and storage for laptops) and how search engines read your {many}. A category can have its own type, for stores that sell several kinds of things.', w)}</small>
          </label>
        </section>

        <section class="panel" id="details">
          <h2>{t('Store details')}</h2>
          <label class="field">
            <span>{t('About the store')}</span>
            <textarea name="about" rows={7}>{s.about}</textarea>
            <small class="muted">{t('Shown on the “About the seller” page. Leave an empty line between paragraphs.')}</small>
          </label>
          <div class="field-row">
            <label class="field"><span>{t('Owner or contact person')}</span><input name="ownerName" value={s.ownerName} /></label>
            <label class="field"><span>{t('Their role')}</span><input name="ownerRole" value={s.ownerRole} placeholder={t('Founder')} /></label>
          </div>
          <div class="field-row">
            <label class="field"><span>{t('Selling since')}</span><input name="since" value={s.since} placeholder="2019" /></label>
            <label class="field"><span>{t('Map link')}</span><input name="mapUrl" type="url" value={s.mapUrl} placeholder="https://maps.google.com/…" /></label>
          </div>
          <label class="field"><span>{t('Address')}</span><input name="address" value={s.address} /></label>
          <label class="field"><span>{t('Opening hours')}</span><textarea name="hours" rows={3}>{s.hours}</textarea></label>
          <div class="field-row">
            <label class="field"><span>{t('Currency')}</span>
              <input name="currency" value={s.currency} maxlength={3} pattern="[A-Za-z]{3}" placeholder="MYR" list="currencies" />
              <datalist id="currencies">
                {[['MYR', t('Malaysian ringgit (RM)')], ['SGD', t('Singapore dollar')], ['BND', t('Brunei dollar')], ['IDR', t('Indonesian rupiah')], ['THB', t('Thai baht')], ['USD', t('US dollar')]].map(([v, l]) => <option value={v}>{l}</option>)}
              </datalist>
              <small class="muted">{t('Three-letter code, e.g. MYR for ringgit (shown as RM).')}</small>
            </label>
            <label class="field"><span>{t('Number format')}</span>
              <select name="locale">
                {[['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-MY', 'English (Malaysia)'], ['ms-MY', 'Bahasa Melayu'], ['id-ID', 'Bahasa Indonesia'], ['en-SG', 'English (Singapore)'], ['en-AU', 'English (Australia)'], ['de-DE', 'Deutsch'], ['fr-FR', 'Français']].map(([v, l]) => (
                  <option value={v} selected={s.locale === v}>{l}</option>
                ))}
              </select>
            </label>
          </div>
        </section>

        <section class="panel" id="contact">
          <h2>{t('Contact')}</h2>
          <div class="field-row">
            <label class="field"><span>{t('WhatsApp number')}</span><input name="whatsapp" type="tel" value={s.whatsapp} placeholder="012-345 6789" /></label>
            <label class="field"><span>{t('Phone (calls and SMS)')}</span><input name="phone" type="tel" value={s.phone} /></label>
          </div>
          <div class="field-row">
            <label class="field"><span>{t('Email')}</span><input name="email" type="email" value={s.email} /></label>
            <label class="field"><span>{t('Country calling code')}</span><input name="countryCode" inputmode="numeric" value={s.countryCode} maxlength={4} pattern="[0-9]{1,4}" placeholder="60" />
              <small class="muted">{t('Added to numbers that start with 0, so 012-345 6789 opens WhatsApp as +60 12-345 6789. 60 is Malaysia.')}</small></label>
          </div>
          <fieldset class="field">
            <legend>{t('How customers can contact you from a {one} page', w)}</legend>
            <div class="method-grid">
              <label class="switch"><input type="checkbox" name="m_whatsapp" value="1" checked={m.whatsapp} /> <span>WhatsApp</span></label>
              <label class="switch"><input type="checkbox" name="m_call" value="1" checked={m.call} /> <span>{t('Phone call')}</span></label>
              <label class="switch"><input type="checkbox" name="m_sms" value="1" checked={m.sms} /> <span>SMS</span></label>
              <label class="switch"><input type="checkbox" name="m_email" value="1" checked={m.email} /> <span>{t('Email')}</span></label>
            </div>
            <small class="muted">{t('A method only shows when its number or address is filled in.')}</small>
          </fieldset>
          <label class="field">
            <span>{t('Message customers start with')}</span>
            <textarea name="messageTemplate" rows={3}>{s.messageTemplate}</textarea>
            <small class="muted">{t('Used for WhatsApp, SMS and email. {product}, {price}, {link} and {store} are replaced automatically. Keep {link} so you know which {one} they mean.', { one: w.one })}</small>
          </label>
        </section>

        <section class="panel" id="photos">
          <h2>{t('Photos')}</h2>
          <label class="switch"><input type="checkbox" name="wm_enabled" value="1" checked={wm.enabled} /> <span>{t('Add a watermark to new photos')}</span></label>
          <p class="muted small">{t('Stamped on photos you upload from now on, so copies posted elsewhere still show your name. Photos already uploaded and photos downloaded by a spreadsheet import stay as they are.')}</p>
          <div class="field-row">
            <label class="field"><span>{t('Watermark')}</span>
              <select name="wm_mode">
                <option value="text" selected={wm.mode === 'text'}>{t('Text')}</option>
                <option value="logo" selected={wm.mode === 'logo'} disabled={!s.logoKey}>{s.logoKey ? t('Logo') : t('Logo (upload one first)')}</option>
              </select>
            </label>
            <label class="field"><span>{t('Position')}</span>
              <select name="wm_position">
                {positions.map(([v, l]) => <option value={v} selected={wm.position === v}>{l}</option>)}
              </select>
            </label>
          </div>
          <label class="field"><span>{t('Watermark text')}</span><input name="wm_text" maxlength={60} value={wm.text} placeholder={s.storeName} /><small class="muted">{t('Empty uses the store name.')}</small></label>
        </section>

        <section class="panel" id="social">
          <h2>{t('Social links')}</h2>
          <div class="field-row">
            <label class="field"><span>Instagram</span><input name="instagram" type="url" value={s.socials.instagram} /></label>
            <label class="field"><span>Facebook</span><input name="facebook" type="url" value={s.socials.facebook} /></label>
          </div>
          <div class="field-row">
            <label class="field"><span>TikTok</span><input name="tiktok" type="url" value={s.socials.tiktok} /></label>
            <label class="field"><span>{t('Website')}</span><input name="website" type="url" value={s.socials.website} /></label>
          </div>
        </section>
        <div class="form-actions sticky-actions">
          <button class="btn btn-brand btn-lg" type="submit">{t('Save settings')}</button>
        </div>
      </form>
    </AdminLayout>
  );
}

const ACTIVITY: Record<string, string> = {
  setup: msg('Admin account created'),
  login: msg('Logged in'),
  support_login: msg('Support signed in'),
  password_changed: msg('Password changed'),
  password_reset: msg('New password set with a reset link'),
  reset_requested: msg('Asked for a password reset'),
  reset_link: msg('Support created a password reset link'),
  store_created: msg('The store was created'),
  support_access_on: msg('Support access turned on'),
  support_access_off: msg('Support access turned off'),
  listing_created: msg('Added'),
  listing_updated: msg('Edited'),
  listing_deleted: msg('Deleted'),
  listing_duplicated: msg('Duplicated'),
  bulk: msg('Changed several at once'),
  import: msg('Imported a spreadsheet'),
  categories: msg('Changed categories'),
  settings: msg('Changed store settings'),
  seo: msg('Changed search and AI settings'),
  appearance: msg('Changed the appearance'),
  texts: msg('Changed texts'),
  usage_guard_on: msg('Upload guard turned on'),
  usage_guard_off: msg('Upload guard turned off'),
  enquiry: msg('Enquiry'),
  guide_done: msg('Finished the admin tour'),
  team_added: msg('Added a salesperson'),
  team_changed: msg('Changed a salesperson'),
  team_link: msg('Made a password link for a salesperson'),
  team_on: msg('Switched a salesperson on'),
  team_off: msg('Switched a salesperson off'),
  team_removed: msg('Removed a salesperson'),
  password_set: msg('Set their password'),
  feature_on: msg('Sales team switched on'),
  feature_off: msg('Sales team switched off'),
  feature_changed: msg('Sales team limit changed'),
  // AI assistant (template 1.12): the detail ends with who and which app.
  assistant_connected: msg('Connected an AI app'),
  assistant_disconnected: msg('Disconnected an AI app'),
  assistant_add_listing: msg('Added via AI assistant'),
  assistant_update_listing: msg('Edited via AI assistant'),
  assistant_set_availability: msg('Availability set via AI assistant'),
  assistant_show_or_hide: msg('Shown or hidden via AI assistant'),
  assistant_delete_listing: msg('Deleted via AI assistant'),
};
const BULK: Record<string, string> = {
  publish: msg('Show in store'), unpublish: msg('Hide from store'), feature: msg('Feature on home page'), unfeature: msg('Stop featuring'),
  availability: msg('Set availability…'), category: msg('Move to category…'), delete: msg('Delete'),
};
const ACTORS: Record<string, string> = { owner: msg('You'), support: msg('Support'), visitor: msg('Visitor'), system: msg('System'), sales: msg('Salesperson') };

function ActivityList({ s, rows }: { s: Settings; rows: ActivityRow[] }) {
  const t = tr(s);
  const locale = dateLocale(ui(s).lang);
  if (!rows.length) return <p class="muted">{t('Nothing yet.')}</p>;
  return (
    <ol class="activity">
      {rows.map((r) => {
        // Switches store "on"/"off" first; bulk changes store the action first.
        const [head, ...rest] = r.detail.split(' · ');
        const toggled = (r.action === 'support_access' || r.action === 'usage_guard') && (head === 'on' || head === 'off');
        const key = toggled ? `${r.action}_${head}` : r.action;
        const detail = toggled ? rest.join(' · ') : r.action === 'bulk' && BULK[head] ? [t(BULK[head]).replace('…', ''), ...rest].join(' · ') : r.detail;
        return (
          <li class={`act-${r.actor}`}>
            <time datetime={r.at}>{new Date(r.at).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' })}</time>
            <span class="act-who">{t(ACTORS[r.actor] ?? r.actor)}</span>
            <span>{t(ACTIVITY[key] ?? key)}{detail ? `: ${detail}` : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}

export function AccountPage({ s, email, activity, hub, notice, error }: { s: Settings; email: string; activity: ActivityRow[]; hub: boolean; notice?: string; error?: string }) {
  const t = tr(s);
  return (
    <AdminLayout s={s} title={t('Account')} section="account" notice={notice} error={error}>
      <section class="panel narrow" data-tour="password">
        <h2>{t('Change password')}</h2>
        <p class="muted">{t('Logged in as {email}', { email })}</p>
        <form method="post" action="/admin/account" class="form">
          <label class="field"><span>{t('Current password')}</span><input type="password" name="current" required autocomplete="current-password" /></label>
          <label class="field"><span>{t('New password')}</span><input type="password" name="password" required minlength={8} autocomplete="new-password" /><small class="muted">{t('At least 8 characters.')}</small></label>
          <button class="btn btn-brand" type="submit">{t('Change password')}</button>
        </form>
      </section>
      {hub && (
        <section class="panel narrow" id="support">
          <h2>{t('Support access')}</h2>
          <p class="muted">{t('The person who looks after this website can sign in to help you, with a one-time link from their dashboard. Each visit and every change they make is listed below.')}</p>
          <form method="post" action="/admin/account/support" class="form">
            <label class="check">
              <input type="checkbox" name="supportAccess" value="1" checked={s.supportAccess} />
              <span>{t('Allow support to sign in')}</span>
            </label>
            <button class="btn btn-outline" type="submit">{t('Save')}</button>
          </form>
        </section>
      )}
      <section class="panel narrow" data-tour="activity">
        <h2>{t('Activity')}</h2>
        <ActivityList s={s} rows={activity} />
      </section>
      <section class="panel narrow more-links">
        <h2>{t('More')}</h2>
        <ul class="todo">
          {s.admin?.assistant && !s.admin.sales && <li><a href="/admin/assistant">{t('AI assistant')}</a></li>}
          <li><a href="/admin/categories">{t('Categories')}</a></li>
          <li><a href="/admin/appearance">{t('Appearance')}</a></li>
          <li><a href="/admin/texts">{t('Texts')}</a></li>
          <li><a href="/admin/usage">{t('Usage')}</a></li>
          <li><a href="/admin/settings">{t('Store settings')}</a></li>
          <li><a href="/admin/guide">{t('Guide')}</a></li>
        </ul>
      </section>
      <section class="panel narrow">
        <h2>{t('Session')}</h2>
        <div class="form-actions">
          <a class="btn btn-outline" href="/" target="_blank" rel="noopener"><IconExternal size={18} /> {t('View store')}</a>
          <form method="post" action="/admin/logout"><button class="btn btn-ghost" type="submit">{t('Log out')}</button></form>
        </div>
        <p class="muted small version-line">{t('Catalog template version {version}', { version: TEMPLATE_VERSION })}</p>
      </section>
    </AdminLayout>
  );
}

/** Where the listing is (template 1.11). Empty: the store's own place (Search & AI). */
function LocationPanel({ s, p, towns }: { s: Settings; p: Partial<ProductRow> | null; towns: string[] }) {
  const t = tr(s);
  const lang = ui(s).lang;
  const storePlace = placeOf({ state: '', town: '', address: '', map_url: '' }, s);
  const same = storePlace ? t('Same as the store ({place})', { place: placeLabel(storePlace, lang) }) : t('Same as the store');
  return (
    <section class="panel" data-location>
      <h2>{t('Location')}</h2>
      <p class="muted small">{t('Where buyers can see it. Leave it as it is if it is at your store.')}</p>
      <div class="field-row">
        {s.seo.country === 'MY' && (
          <label class="field">
            <span>{t('State')}</span>
            <select name="state">
              <option value="">{same}</option>
              {STATES.map((st) => <option value={st.code} selected={p?.state === st.code}>{stateName(st.code, lang)}</option>)}
            </select>
          </label>
        )}
        <label class="field">
          <span>{t('Town or area')}</span>
          <input name="town" maxlength={60} list="towns" value={p?.town ?? ''} placeholder={storePlace?.town || 'Kota Bharu'} />
          <datalist id="towns">{towns.map((x) => <option value={x} />)}</datalist>
        </label>
      </div>
      <label class="field">
        <span>{t('Street address (optional)')}</span>
        <input name="address" maxlength={200} value={p?.address ?? ''} />
        <small class="muted">{t('Shown on the {one} only if you fill it in.', words(s))}</small>
      </label>
      <label class="field">
        <span>{t('Map link (optional)')}</span>
        <input name="map_url" type="url" maxlength={500} value={p?.map_url ?? ''} placeholder="https://maps.app.goo.gl/…" />
        <small class="muted">{t('For example a Google Maps link. Without one, Open in Maps searches for the town.')}</small>
      </label>
    </section>
  );
}
