import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import type { Settings } from '../../lib/types';
import { contactLinks, mediaUrl, onColor, shareImage } from '../../lib/util';
import { clientTextsJson, LANGS, href, hrefIn, storeText, tr, translator, ui, type Lang } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { FONTS, appearanceAttrs } from '../../lib/appearance';
import { IconDownload, IconGrid, IconHome, IconSearch, IconStore, IconWhatsapp, contactIcon } from '../icons';

export const ASSET_VERSION = '22';

export function Monogram({ s, size = 40 }: { s: Settings; size?: number }) {
  if (s.logoKey) return <img class="brand-logo" src={mediaUrl(s.logoKey)} alt="" width={size} height={size} />;
  const letter = (s.storeName.trim()[0] || 'S').toUpperCase();
  return (
    <span class="brand-mono" style={`width:${size}px;height:${size}px`} aria-hidden="true">
      {letter}
    </span>
  );
}

export function themeStyle(s: Settings) {
  return raw(`<style>:root{--brand:${s.themeColor};--on-brand:${onColor(s.themeColor)}}</style>`);
}

type LayoutProps = {
  s: Settings;
  title?: string;
  description?: string;
  image?: string;
  nav?: 'home' | 'products' | 'search' | 'about' | 'product' | '';
  children: Child;
  q?: string;
  canonical?: string;
  /** Keep search-result pages out of search engines. */
  noindex?: boolean;
  ogType?: 'website' | 'product';
  /** Extra tags for <head>, e.g. product price metadata. */
  head?: Child;
};

export function Layout({ s, title, description, image, nav = '', children, q = '', canonical, noindex, ogType = 'website', head }: LayoutProps) {
  const t = tr(s);
  const u = ui(s);
  const tagline = storeText(s, 'tagline');
  const fullTitle = title ? `${title} | ${s.storeName}` : `${s.storeName}: ${tagline}`;
  const w = words(s);
  const desc = description || tagline;
  const links = contactLinks(s);
  const h = (path: string) => href(s, path);
  // Canonical and alternate addresses: routes pass the main-language address.
  const inLang = (url: string, lang: Lang) => {
    const x = new URL(url);
    if (lang !== u.main) x.pathname = x.pathname === '/' ? `/${lang}` : `/${lang}${x.pathname}`;
    return x.toString();
  };
  const canon = canonical && inLang(canonical, u.lang);
  // Pages without their own picture share the store icon (WhatsApp and Facebook need a raster image).
  if (!image && canonical) image = shareImage(new URL(canonical).origin, s);
  const clientTexts = clientTextsJson(s);
  return (
    <>
      {raw('<!DOCTYPE html>')}
      <html lang={u.lang} {...appearanceAttrs(s.appearance)}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>{fullTitle}</title>
          <meta name="description" content={desc} />
          <meta name="theme-color" content={s.appearance.background === 'dark' ? '#121615' : s.themeColor} />
          <link rel="manifest" href="/manifest.webmanifest" />
          <link rel="icon" href={s.icon192Key ? mediaUrl(s.icon192Key) : '/icons/icon-192.png'} />
          <link rel="apple-touch-icon" href={s.icon192Key ? mediaUrl(s.icon192Key) : '/icons/apple-touch-icon.png'} />
          <meta name="apple-mobile-web-app-capable" content="yes" />
          <meta name="mobile-web-app-capable" content="yes" />
          <meta name="apple-mobile-web-app-title" content={s.storeName} />
          {noindex && <meta name="robots" content="noindex, follow" />}
          <meta property="og:site_name" content={s.storeName} />
          <meta property="og:title" content={title ?? s.storeName} />
          <meta property="og:description" content={desc} />
          <meta property="og:type" content={ogType} />
          {canon && <meta property="og:url" content={canon} />}
          <meta property="og:locale" content={`${u.lang}_${/^[A-Z]{2}$/.test(s.seo.country) ? s.seo.country : 'MY'}`} />
          {u.other && <meta property="og:locale:alternate" content={`${u.other}_${/^[A-Z]{2}$/.test(s.seo.country) ? s.seo.country : 'MY'}`} />}
          {s.seo.google && <meta name="google-site-verification" content={s.seo.google} />}
          {s.seo.bing && <meta name="msvalidate.01" content={s.seo.bing} />}
          {image && <meta property="og:image" content={image} />}
          {image && <meta property="og:image:alt" content={title ?? s.storeName} />}
          <meta name="twitter:card" content={image && !image.endsWith('/icon-512.png') ? 'summary_large_image' : 'summary'} />
          {canon && <link rel="canonical" href={canon} />}
          {canonical && u.other && !noindex && (
            <>
              <link rel="alternate" hreflang={u.main} href={inLang(canonical, u.main)} />
              <link rel="alternate" hreflang={u.other} href={inLang(canonical, u.other)} />
              <link rel="alternate" hreflang="x-default" href={inLang(canonical, u.main)} />
            </>
          )}
          {clientTexts && raw(clientTexts)}
          {head}
          {FONTS[s.appearance.font].preload.map((f) => (
            <link rel="preload" href={f} as="font" type="font/woff2" crossorigin="" />
          ))}
          <link rel="stylesheet" href={`/styles.css?v=${ASSET_VERSION}`} />
          {themeStyle(s)}
          <script src={`/app.js?v=${ASSET_VERSION}`} defer></script>
        </head>
        <body class={`page-${nav || 'other'}`}>
          <a class="skip" href="#main">{t('Skip to content')}</a>
          <header class="topbar">
            <div class="topbar-in">
              <a class="brand" href={h('/')} aria-label={t('{store} home', { store: s.storeName })}>
                <Monogram s={s} size={36} />
                <span class="brand-name">{s.storeName}</span>
              </a>
              <form class="topsearch" action={h('/products')} role="search">
                <IconSearch size={18} />
                <input type="search" name="q" value={q} placeholder={t('Search {many}', w)} aria-label={t('Search {many}', w)} autocomplete="off" />
              </form>
              <nav class="topnav" aria-label={t('Main')}>
                <a href={h('/products')} aria-current={nav === 'products' ? 'page' : undefined}>{t('All {many}', w)}</a>
                <a href={h('/about')} aria-current={nav === 'about' ? 'page' : undefined}>{t('About the seller')}</a>
              </nav>
              {u.other && (
                <a class="lang-switch" href={hrefIn(s, u.lang === u.main ? u.other : u.main)} hreflang={u.lang === u.main ? u.other : u.main} lang={u.lang === u.main ? u.other : u.main} title={LANGS[u.lang === u.main ? u.other : u.main].name}>
                  {LANGS[u.lang === u.main ? u.other : u.main].short}
                </a>
              )}
              <button type="button" class="btn btn-ghost install-btn" data-install hidden>
                <IconDownload size={18} /> <span>{t('Install app')}</span>
              </button>
            </div>
          </header>

          {u.rep && (
            <div class="rep-bar" data-rep={u.rep.code}>
              <div class="rep-bar-in">
                {u.rep.photo ? <img class="rep-photo" src={`/media/${u.rep.photo}`} alt="" width={32} height={32} /> : <span class="rep-photo rep-initial" aria-hidden="true">{u.rep.name.slice(0, 1).toUpperCase()}</span>}
                <span>{t('Your salesperson: {name}', { name: u.rep.name })}</span>
                {links.find((l) => l.method === 'whatsapp') && (
                  <a class="rep-wa" href={links.find((l) => l.method === 'whatsapp')!.href} target="_blank" rel="noopener" data-track="whatsapp">
                    <IconWhatsapp size={16} /> <span>WhatsApp</span>
                  </a>
                )}
              </div>
            </div>
          )}
          <main id="main">{children}</main>

          <footer class="footer">
            <div class="footer-in">
              <div class="footer-brand">
                <a class="brand" href={h('/')}>
                  <Monogram s={s} size={32} />
                  <span class="brand-name">{s.storeName}</span>
                </a>
                <p>{tagline}</p>
                {s.address && <p class="muted">{s.address}</p>}
                {u.reviews && (u.reviews.count > 0 || u.reviews.open) && (
                  <p><a class="link" href={h('/reviews')} data-footer-reviews>{u.reviews.count ? t('Reviews ({n})', { n: u.reviews.count }) : t('Reviews')}</a></p>
                )}
              </div>
              {links.length > 0 && (
                <div class="footer-contact">
                  <h2>{t('Get in touch')}</h2>
                  <ul>
                    {links.map((l) => (
                      <li>
                        <a href={l.href} target={l.method === 'whatsapp' ? '_blank' : undefined} rel="noopener" data-track={l.method}>
                          {contactIcon(l.method, 18)} {l.method === 'call' ? s.phone : l.method === 'email' ? s.email : l.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div class="footer-app">
                <h2>{t('Use it like an app')}</h2>
                <p class="muted">{t('Add this catalog to your home screen for quick access, even with a weak connection.')}</p>
                <button type="button" class="btn btn-outline" data-install hidden>
                  <IconDownload size={18} /> {t('Install app')}
                </button>
                <p class="ios-hint muted" hidden>{t('On iPhone: tap Share, then “Add to Home Screen”.')}</p>
              </div>
            </div>
            <div class="footer-base">
              <span>© {new Date().getFullYear()} {s.storeName}</span>
              <a href="/admin">{t('Seller login')}</a>
            </div>
          </footer>

          <nav class="tabbar" aria-label={t('Quick navigation')}>
            <a href={h('/')} aria-current={nav === 'home' ? 'page' : undefined}><IconHome size={22} /><span>{t('Home')}</span></a>
            <a href={h('/products')} aria-current={nav === 'products' ? 'page' : undefined}><IconGrid size={22} /><span>{t('Browse')}</span></a>
            <a href={h('/products?focus=search')} aria-current={nav === 'search' ? 'page' : undefined} data-search-tab><IconSearch size={22} /><span>{t('Search')}</span></a>
            <a href={h('/about')} aria-current={nav === 'about' ? 'page' : undefined}><IconStore size={22} /><span>{t('Seller')}</span></a>
          </nav>
          <div class="toast" role="status" aria-live="polite" hidden></div>
        </body>
      </html>
    </>
  );
}
