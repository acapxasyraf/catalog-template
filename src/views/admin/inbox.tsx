import type { InboxFilters, InboxRow } from '../../lib/enquiries';
import { LANGS, dateLocale, isLang, tr, ui } from '../../lib/i18n';
import type { Settings } from '../../lib/types';
import { level, meters, type UsageSnapshot } from '../../lib/usage';
import { mediaUrl } from '../../lib/util';
import { words } from '../../lib/wording';
import { IconDownload, contactIcon } from '../icons';
import { Pagination } from '../site/components';
import { AdminLayout, MeterBar, formatAmount } from './layout';
import { methodLabel } from './pages';
import { AskReview } from './reviews';

export function InboxPage({ s, url, filters, result, productTitle, notice, members = [] }: { s: Settings; url: URL; filters: InboxFilters; result: { items: InboxRow[]; total: number; page: number; pages: number }; productTitle?: string | null; notice?: string; members?: { id: number; name: string }[] }) {
  const t = tr(s);
  const w = words(s);
  const locale = dateLocale(ui(s).lang);
  const when = (iso: string) =>
    new Date(`${iso.replace(' ', 'T')}Z`).toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' });
  const query = new URLSearchParams();
  if (filters.status) query.set('status', filters.status);
  if (filters.method) query.set('method', filters.method);
  if (filters.productId) query.set('product', String(filters.productId));
  if (filters.days !== 30) query.set('days', String(filters.days));
  // Sales team (template 1.8): a salesperson sees "Leads"; who brought each lead is shown and can be filtered.
  const sales = s.admin?.sales;
  const repFilter = members.length > 0 && (!sales || sales.perms.leads === 'all');
  if (repFilter && filters.rep) query.set('rep', String(filters.rep));
  const back = `/admin/enquiries${query.size ? `?${query}` : ''}`;
  const newOnPage = result.items.filter((r) => r.status === 'new').length;
  return (
    <AdminLayout
      s={s}
      title={sales ? t('Leads') : t('Enquiries')}
      section="enquiries"
      notice={notice}
      actions={sales ? undefined : <a class="btn btn-ghost" href={`/admin/enquiries/export.csv${query.size ? `?${query}` : ''}`}><IconDownload size={18} /> {t('Export')}</a>}
    >
      <p class="muted">{t('Every tap on a WhatsApp, Call, SMS or Email button. The conversation itself happens in that app; use this list to follow up and keep notes.')}</p>
      <form class="admin-filter" method="get" data-autosubmit>
        <select name="status" aria-label={t('Status')}>
          <option value="" selected={!filters.status}>{t('All')}</option>
          <option value="new" selected={filters.status === 'new'}>{t('New')}</option>
          <option value="done" selected={filters.status === 'done'}>{t('Handled')}</option>
        </select>
        <select name="method" aria-label={t('Contact method')}>
          <option value="">{t('Every method')}</option>
          {['whatsapp', 'call', 'sms', 'email'].map((m) => <option value={m} selected={filters.method === m}>{methodLabel(t, m)}</option>)}
        </select>
        <select name="days" aria-label={t('Period')}>
          {[[7, t('Last 7 days')], [30, t('Last 30 days')], [90, t('Last 90 days')], [0, t('All time')]].map(([v, l]) => <option value={v} selected={filters.days === v}>{l}</option>)}
        </select>
        {repFilter && (
          <select name="rep" aria-label={t('Salesperson')}>
            <option value="" selected={!filters.rep}>{t('Every salesperson')}</option>
            <option value="-1" selected={filters.rep === -1}>{t('No salesperson (the store)')}</option>
            {members.map((m) => <option value={m.id} selected={filters.rep === m.id}>{m.name}</option>)}
          </select>
        )}
        {filters.productId && <input type="hidden" name="product" value={filters.productId} />}
      </form>
      {filters.productId && (
        <p class="filter-chip">
          {t('Only “{title}”', { title: productTitle ?? `#${filters.productId}` })}{' '}
          <a class="link" href={back.replace(/([?&])product=\d+&?/, '$1').replace(/[?&]$/, '')}>{t('Show all')}</a>
        </p>
      )}

      <div class="inbox-bar">
        <span class="muted">{result.total === 1 ? t('1 enquiry') : t('{n} enquiries', { n: result.total })}</span>
        {!sales && filters.status !== 'done' && newOnPage > 0 && (
          <form method="post" action="/admin/enquiries/done-all">
            <input type="hidden" name="back" value={back} />
            <input type="hidden" name="method" value={filters.method} />
            <input type="hidden" name="product" value={filters.productId ?? ''} />
            <input type="hidden" name="days" value={filters.days} />
            <input type="hidden" name="rep" value={filters.rep || ''} />
            <button class="btn btn-outline btn-sm" type="submit">{t('Mark all as handled')}</button>
          </form>
        )}
      </div>

      <section class="panel panel-flush">
        {result.items.length === 0 ? (
          <p class="muted ptable-empty">{filters.status === 'new' ? t('No new enquiries. You are up to date.') : t('No enquiries match.')}</p>
        ) : (
          <ul class="inbox">
            {result.items.map((r) => {
              const option = [r.option1, r.option2].filter(Boolean).join(' / ');
              return (
                <li class={`inbox-row is-${r.status}`} id={`e${r.id}`}>
                  <span class="inbox-icon" title={methodLabel(t, r.method)}>{contactIcon(r.method, 18)}</span>
                  <div class="inbox-main">
                    <div class="inbox-what">
                      {r.title ? (
                        <a class="inbox-product" href={sales ? `/admin/stock/${r.product_id}` : `/admin/products/${r.product_id}`}>
                          <img src={mediaUrl(r.image_key)} alt="" width={36} height={36} loading="lazy" />
                          <strong>{r.title}</strong>
                          {option && <span class="muted"> · {option}</span>}
                        </a>
                      ) : (
                        <strong>{r.product_id ? t('A deleted {one}', w) : t('The store in general')}</strong>
                      )}
                    </div>
                    <div class="inbox-meta muted small">
                      <time datetime={r.created_at}>{when(r.created_at)}</time>
                      {' · '}{methodLabel(t, r.method)}
                      {' · '}<span title={t('The same code on the same day means the same visitor.')}>{t('Visitor {code}', { code: r.visitor.slice(0, 4).toUpperCase() })}</span>
                      {isLang(r.lang) && <> · {LANGS[r.lang].short}</>}
                      {r.team_member_name && <> · <span class="inbox-rep" data-rep-name>{t('via {name}', { name: r.team_member_name })}</span></>}
                    </div>
                    <AskReview s={s} enquiry={r.id} product={r.product_id} back={`${back}#e${r.id}`} />
                    <form method="post" action={`/admin/enquiries/${r.id}`} class="inbox-note">
                      <input type="hidden" name="back" value={`${back}#e${r.id}`} />
                      <input name="note" value={r.note} maxlength={500} placeholder={t('Add a note, e.g. who it was and what they asked')} aria-label={t('Note')} />
                      <button class="btn btn-ghost btn-sm" type="submit">{t('Save note')}</button>
                    </form>
                  </div>
                  <form method="post" action={`/admin/enquiries/${r.id}`} class="inbox-status">
                    <input type="hidden" name="back" value={`${back}#e${r.id}`} />
                    <input type="hidden" name="status" value={r.status === 'new' ? 'done' : 'new'} />
                    {r.status === 'new' && <span class="badge badge-brand">{t('New')}</span>}
                    <button class="btn btn-outline btn-sm" type="submit">{r.status === 'new' ? t('Mark handled') : t('Mark as new')}</button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <Pagination s={s} page={result.page} pages={result.pages} baseUrl={url} />
    </AdminLayout>
  );
}

export function UsagePage({ s, usage, hasToken, hasAccountId, notice, error }: { s: Settings; usage: UsageSnapshot | null; hasToken: boolean; hasAccountId: boolean; notice?: string; error?: string }) {
  const t = tr(s);
  const locale = dateLocale(ui(s).lang);
  const list = usage ? meters(usage) : [];
  const anyHigh = list.some((m) => level(m) !== 'ok');
  return (
    <AdminLayout s={s} title={t('Usage')} section="usage" notice={notice} error={error}>
      <section class="panel">
        <div class="panel-head">
          <h2>{t('Cloudflare free allowance')}</h2>
          <form method="post" action="/admin/usage/check"><button class="btn btn-outline btn-sm" type="submit">{t('Check now')}</button></form>
        </div>
        {usage ? (
          <>
            <p class="muted small">
              {t('Checked {when}.', { when: new Date(usage.checkedAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kuala_Lumpur' }) })}{' '}
              {t('Checked again every day, and whenever you press Check now.')}
            </p>
            <div class="meters">
              {list.map((m) => <MeterBar s={s} m={m} />)}
            </div>
            <p class="muted small">
              {usage.account
                ? t('Numbers are for the whole Cloudflare account, which is what the free allowance covers. Monthly meters restart on the 1st; daily ones at 08:00 Malaysia time (midnight UTC).')
                : t('Only this store is counted. If other sites use the same Cloudflare account, they count towards the same allowance: add an analytics token (below) to see the whole account.')}
            </p>
            {usage.account && usage.account.buckets.length > 1 && (
              <details class="generate">
                <summary>{t('Photo storage by bucket')}</summary>
                <ul class="plain-list">
                  {usage.account.buckets.map((b) => <li><code>{b.name}</code> {formatAmount({ id: 'r2Bytes' }, b.bytes, locale)}</li>)}
                </ul>
              </details>
            )}
            {usage.accountError && <p class="alert alert-warn">{t('The account-wide numbers could not be read: {error}', { error: usage.accountError })}</p>}
          </>
        ) : (
          <p class="muted">{t('Not checked yet. Press Check now.')}</p>
        )}
      </section>

      <section class="panel">
        <h2>{t('Guard')}</h2>
        <form method="post" action="/admin/usage" class="guard-form">
          <label class="switch"><input type="checkbox" name="usageGuard" value="1" checked={s.usageGuard} /> <span>{t('Pause new photo uploads at 95 % of the free photo storage or upload allowance')}</span></label>
          <p class="muted small">{t('Warnings show on every admin page from 80 %. With the guard on, uploads stop before anything can be billed; the store itself keeps working.')}</p>
          <button class="btn btn-brand" type="submit">{t('Save')}</button>
        </form>
      </section>

      <section class="panel">
        <h2>{anyHigh ? t('What to do now') : t('If a meter gets high')}</h2>
        <ul class="todo">
          <li>{t('Delete {many} you no longer need: their photos are deleted too, and deleting is free.', words(s))}</li>
          <li>{t('Remove extra photos. Photos are resized to 1600 px before upload, so most are 150 to 400 KB.')}</li>
          <li>{t('Page requests and database reads reset daily. A sudden jump usually means a bot is crawling the store.')}</li>
          <li>{t('Need more? The Workers Paid plan (US$5 a month) raises every limit; R2 storage past 10 GB costs US$0.015 per GB a month.')}</li>
        </ul>
      </section>

      {!hasToken && (
        <section class="panel">
          <h2>{t('See the whole account')}</h2>
          <p>{t('The free allowance is shared by every site on one Cloudflare account. To include them all, create an API token with the permission Account Analytics: Read, then save it with this command in the project folder:')}</p>
          <pre class="code-block"><code>npx wrangler secret put CF_ANALYTICS_TOKEN</code></pre>
          {!hasAccountId && <p class="muted small">{t('Then deploy again with CLOUDFLARE_ACCOUNT_ID set (or CF_ACCOUNT_ID in store.config.json), so the store knows which account to read.')}</p>}
          <p class="muted small">{t('The token can only read usage numbers. It cannot change anything in the account.')}</p>
        </section>
      )}
    </AdminLayout>
  );
}
