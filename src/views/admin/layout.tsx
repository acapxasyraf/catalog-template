import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { Settings } from '../../lib/types';
import { IconBox, IconSpark, IconExternal, IconGlobe, IconGrid, IconLogout, IconMail, IconPalette, IconSettings, IconTag, IconStar, IconText, IconUser, IconUsers } from '../icons';
import { ASSET_VERSION, Monogram, themeStyle } from '../site/layout';
import { words } from '../../lib/wording';
import { clientTextsJson, tr, ui, type T } from '../../lib/i18n';
import { BLOCK_AT, level, worst, type Meter } from '../../lib/usage';
import { HELP_FOR, SALES_HELP, fill, tourSteps } from '../../lib/guide';

export type Section = 'dashboard' | 'products' | 'enquiries' | 'categories' | 'settings' | 'appearance' | 'texts' | 'usage' | 'account' | 'guide' | 'seo' | 'team' | 'stock' | 'reviews' | 'assistant';

export function AdminShell({ s, title, children }: { s: Settings; title: string; children: Child }) {
  const lang = ui(s).lang;
  const clientTexts = clientTextsJson(s);
  return (
    <>
      {raw('<!DOCTYPE html>')}
      <html lang={lang}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="robots" content="noindex" />
          <meta name="theme-color" content={s.themeColor} />
          <title>{tr(s)('{title} | {store} admin', { title, store: s.storeName })}</title>
          <link rel="icon" href={s.icon192Key ? `/media/${s.icon192Key}` : '/icons/icon-192.png'} />
          <link rel="stylesheet" href={`/styles.css?v=${ASSET_VERSION}`} />
          <link rel="stylesheet" href={`/admin.css?v=${ASSET_VERSION}`} />
          {themeStyle(s)}
          {clientTexts && raw(clientTexts)}
          <script src={`/admin.js?v=${ASSET_VERSION}`} defer></script>
        </head>
        {children}
      </html>
    </>
  );
}

/** Menu items that only show in the side menu on a computer; on phones they are under Account → More (the owner's AI assistant too). */
const MORE: Section[] = ['categories', 'appearance', 'texts', 'seo', 'usage', 'guide'];

export function AdminLayout({ s, title, section, notice, error, children, actions }: { s: Settings; title: string; section: Section; notice?: string; error?: string; children: Child; actions?: Child }) {
  const t = tr(s);
  const unread = s.admin?.unread ?? 0;
  const top = worst(s.admin?.usage);
  const alert = top && level(top) !== 'ok' ? top : null;
  const sales = s.admin?.sales;
  const items: [Section, string, string, any][] = sales ? [
    // A salesperson's menu (template 1.8): only what the owner allows.
    ['dashboard', t('Overview'), '/admin', <IconGrid />],
    ['stock', t('Stock'), '/admin/stock', <IconBox />],
    ...(sales.perms.leads !== 'none' ? [['enquiries', t('Leads'), '/admin/enquiries', <IconMail />] as [Section, string, string, any]] : []),
    ...(s.admin?.assistant && sales.perms.assistant ? [['assistant', t('AI assistant'), '/admin/assistant', <IconSpark />] as [Section, string, string, any]] : []),
    ['account', t('Account'), '/admin/account', <IconUser />],
    ['guide', t('Guide'), '/admin/guide', <IconHelp />],
  ] : [
    ['dashboard', t('Overview'), '/admin', <IconGrid />],
    ['products', words(s).Many, '/admin/products', <IconBox />],
    ['enquiries', t('Enquiries'), '/admin/enquiries', <IconMail />],
    ...(s.admin?.team ? [['team', t('Sales team'), '/admin/team', <IconUsers />] as [Section, string, string, any]] : []),
    ...(s.admin?.reviews ? [['reviews', t('Reviews'), '/admin/reviews', <IconStar />] as [Section, string, string, any]] : []),
    ...(s.admin?.assistant ? [['assistant', t('AI assistant'), '/admin/assistant', <IconSpark />] as [Section, string, string, any]] : []),
    ['categories', t('Categories'), '/admin/categories', <IconTag />],
    ['settings', t('Store settings'), '/admin/settings', <IconSettings />],
    ['appearance', t('Appearance'), '/admin/appearance', <IconPalette />],
    ['texts', t('Texts'), '/admin/texts', <IconText />],
    ['seo', t('Search & AI'), '/admin/seo', <IconGlobe />],
    ['usage', t('Usage'), '/admin/usage', <IconGauge />],
    ['account', t('Account'), '/admin/account', <IconUser />],
    ['guide', t('Guide'), '/admin/guide', <IconHelp />],
  ];
  const tour = s.admin?.tour;
  return (
    <AdminShell s={s} title={title}>
      <body class="admin">
        <aside class="side">
          <a class="brand side-brand" href="/admin">
            <Monogram s={s} size={34} />
            <span class="brand-name">{s.storeName}</span>
          </a>
          <nav class="side-nav" aria-label={t("Admin")}>
            {items.map(([key, label, href, icon]) => (
              <a href={href} aria-current={section === key ? 'page' : undefined} class={MORE.includes(key) || (key === 'assistant' && !sales) ? 'nav-more' : undefined} data-tour={`nav-${key}`}>
                {icon}
                <span>{label}</span>
                {key === 'enquiries' && unread > 0 && <span class="nav-count" aria-label={t('{n} new', { n: unread })}>{unread > 99 ? '99+' : unread}</span>}
                {key === 'reviews' && (s.admin?.reviewsUnseen ?? 0) > 0 && <span class="nav-count" data-reviews-count aria-label={t('{n} new', { n: s.admin!.reviewsUnseen })}>{s.admin!.reviewsUnseen > 99 ? '99+' : s.admin!.reviewsUnseen}</span>}
                {key === 'usage' && alert && <span class={`nav-dot is-${level(alert)}`} aria-label={t('Needs attention')}></span>}
              </a>
            ))}
          </nav>
          <div class="side-foot">
            <a href="/" target="_blank" rel="noopener"><IconExternal /> <span>{t('View store')}</span></a>
            <form method="post" action="/admin/logout">
              <button type="submit"><IconLogout /> <span>{t('Log out')}</span></button>
            </form>
          </div>
        </aside>
        <main class="admin-main" id="main">
          <header class="admin-head">
            <h1>{title}</h1>
            <div class="admin-actions">
              {actions}
              {section !== 'guide' && (
                <a class="btn btn-ghost help-link" href={`/admin/guide#${(sales ? SALES_HELP[section] : HELP_FOR[section]) ?? (sales ? 'sales-link' : 'start')}`} title={t('Help with this page')}>
                  <IconHelp /> <span>{t('Help')}</span>
                </a>
              )}
            </div>
          </header>
          {s.admin?.support && (
            <div class="alert alert-support" role="status">
              {t('Signed in as support ({who}). The owner sees this visit and every change in Account → Activity.', { who: s.admin.support })}
            </div>
          )}
          {alert && section !== 'usage' && <UsageAlert s={s} m={alert} />}
          {!sales && s.plan.state === 'trial' && <TrialBanner s={s} />}
          {notice && <div class="alert alert-ok" role="status" data-autohide>{notice}</div>}
          {error && <div class="alert alert-err" role="alert">{error}</div>}
          {children}
        </main>
        {tour && <TourData s={s} index={tour.index} mandatory={tour.mandatory} />}
      </body>
    </AdminShell>
  );
}

export function AuthPage({ s, mode, error, next, setup: setupMode }: { s: Settings; mode: 'login' | 'setup'; error?: string; next?: string; setup?: 'token' | 'open' | 'blocked' }) {
  const setup = mode === 'setup';
  const blocked = setup && setupMode === 'blocked';
  const t = tr(s);
  return (
    <AdminShell s={s} title={setup ? t('Create admin account') : t('Log in')}>
      <body class="auth">
        <main class="auth-card">
          <a class="brand" href="/">
            <Monogram s={s} size={44} />
            <span class="brand-name">{s.storeName}</span>
          </a>
          <h1>{setup ? t('Create your admin account') : t('Seller login')}</h1>
          <p class="muted">
            {setup
              ? t('This is the first visit to the admin area. The account you create here manages {many} and store settings.', words(s))
              : t('Log in to manage {many}, branding and contact details.', words(s))}
          </p>
          {error && <div class="alert alert-err" role="alert">{error}</div>}
          {blocked ? (
            <div class="alert alert-err" role="alert">
              <p>{t('Setup is locked until a setup token is saved, so nobody else can claim this store before you do.')}</p>
              <p>{t('In your project folder, run')} <code>npx wrangler secret put SETUP_TOKEN</code>{t(', enter any long random value, then reload this page.')}</p>
            </div>
          ) : (
          <form method="post" class="form">
            {next && <input type="hidden" name="next" value={next} />}
            {setup && setupMode === 'token' && (
              <label class="field">
                <span>{t('Setup token')}</span>
                <input type="password" name="token" required autocomplete="off" autofocus />
                <small class="muted">{t('The value you saved with')} <code>wrangler secret put SETUP_TOKEN</code>.</small>
              </label>
            )}
            <label class="field">
              <span>{t('Email')}</span>
              <input type="email" name="email" required autocomplete="username" autofocus={!(setup && setupMode === 'token')} />
            </label>
            <label class="field">
              <span>{t('Password')}</span>
              <input type="password" name="password" required minlength={setup ? 8 : undefined} autocomplete={setup ? 'new-password' : 'current-password'} />
              {setup && <small class="muted">{t('At least 8 characters.')}</small>}
            </label>
            <button class="btn btn-brand btn-lg btn-block" type="submit">{setup ? t('Create account') : t('Log in')}</button>
          </form>
          )}
          {!setup && <a class="link small" href="/admin/forgot">{t('Forgot password?')}</a>}
          <a class="link small" href="/">{t('Back to the store')}</a>
        </main>
      </body>
    </AdminShell>
  );
}

/**
 * The owner's free trial (template 1.13, self-serve): days left, on every admin page. Salespeople do
 * not see it. Nothing is locked by it; choosing a plan arrives with billing.
 */
function TrialBanner({ s }: { s: Settings }) {
  const t = tr(s);
  const ends = s.plan.trialEnds ? Date.parse(s.plan.trialEnds) : NaN;
  if (Number.isNaN(ends)) return null;
  const days = Math.ceil((ends - Date.now()) / 86400_000);
  const text = days > 1 ? t('{n} days left in your free trial', { n: days }) : days === 1 ? t('Last day of your free trial') : t('Your free trial has ended');
  return <div class="alert alert-trial" role="status" data-trial>{text}</div>;
}

/** The tour, in the admin's language with the store's own words, for public/tour.js. */
function TourData({ s, index, mandatory }: { s: Settings; index: number; mandatory: boolean }) {
  const t = tr(s);
  const lang = ui(s).lang;
  const w = words(s) as unknown as Record<string, string>;
  const data = {
    index,
    mandatory,
    steps: tourSteps(!!s.admin?.hub, !!s.admin?.sales).map((st) => ({
      id: st.id, page: st.page, target: st.target ?? [], click: !!st.click,
      title: fill(st.title[lang], w), text: fill(st.text[lang], w),
    })),
    labels: {
      step: t('Step {n} of {total}'), next: t('Next'), back: t('Back'), finish: t('Finish'),
      exit: t('Exit tour'), resume: t('Continue the tour'), tour: t('Admin tour'),
      replaying: t('You are taking the tour again.'),
      required: t('Finish this short tour to start using your admin. It only takes a couple of minutes.'),
    },
  };
  // Safe inside <script>: no "</" can close it early.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return (
    <>
      {raw(`<script type="application/json" id="tour-data">${json}</script>`)}
      <script src={`/tour.js?v=${ASSET_VERSION}`} defer></script>
    </>
  );
}

export const IconHelp = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="9" /><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6" /><circle cx="12" cy="17" r=".6" fill="currentColor" />
  </svg>
);

const IconGauge = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.5 17a8.5 8.5 0 1 1 15 0" /><path d="m12 13 4-4" /><circle cx="12" cy="13" r="1.2" />
  </svg>
);

export function meterLabel(t: T, id: Meter['id']): string {
  return {
    r2Bytes: t('Photo storage (R2)'),
    r2ClassA: t('Uploads and listings (R2 Class A, this month)'),
    r2ClassB: t('Photo reads (R2 Class B, this month)'),
    d1Bytes: t('Database storage, all databases (D1)'),
    d1DbBytes: t('This store’s database (D1)'),
    d1RowsRead: t('Database rows read today (D1)'),
    d1RowsWritten: t('Database rows written today (D1)'),
    workerRequests: t('Page requests today (Workers)'),
  }[id];
}

export function formatAmount(m: Pick<Meter, 'id'>, n: number, locale: string): string {
  if (m.id === 'r2Bytes' || m.id === 'd1Bytes' || m.id === 'd1DbBytes') {
    const units = ['B', 'KB', 'MB', 'GB'];
    let v = n, i = 0;
    while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
    return `${v.toLocaleString(locale, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 })} ${units[i]}`;
  }
  return n.toLocaleString(locale);
}

export function MeterBar({ s, m }: { s: Settings; m: Meter }) {
  const t = tr(s);
  const locale = ui(s).lang === 'ms' ? 'ms-MY' : 'en-MY';
  const pct = Math.min(100, (m.used / m.limit) * 100);
  const lv = level(m);
  return (
    <div class={`meter is-${lv}`}>
      <div class="meter-head">
        <span>{meterLabel(t, m.id)}</span>
        <span class="meter-num">
          {t('{used} of {limit}', { used: formatAmount(m, m.used, locale), limit: formatAmount(m, m.limit, locale) })}
          {lv !== 'ok' && <strong> {lv === 'block' ? t('Limit reached') : t('Nearly full')}</strong>}
        </span>
      </div>
      <div class="meter-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={meterLabel(t, m.id)}>
        <div class="meter-fill" style={`width:${pct.toFixed(1)}%`}></div>
        <span class="meter-mark" style="left:80%" aria-hidden="true"></span>
      </div>
    </div>
  );
}

function UsageAlert({ s, m }: { s: Settings; m: Meter }) {
  const t = tr(s);
  const pct = Math.round((m.used / m.limit) * 100);
  const blocked = m.used / m.limit >= BLOCK_AT;
  return (
    <div class={`alert ${blocked ? 'alert-err' : 'alert-warn'}`} role="alert">
      <strong>{t('{meter} is at {pct} % of the Cloudflare free allowance.', { meter: meterLabel(t, m.id), pct })}</strong>{' '}
      {m.billed ? t('Going over is charged to the Cloudflare account.') : t('Going over makes the store stop working until the allowance resets.')}{' '}
      {blocked && s.usageGuard && (m.id === 'r2Bytes' || m.id === 'r2ClassA') ? `${t('New photo uploads are paused.')} ` : ''}
      <a class="link" href="/admin/usage">{t('See usage and what to do')}</a>
    </div>
  );
}
