import { DAYS, type Settings } from '../../lib/types';
import { dateLocale, msg, tr, ui } from '../../lib/i18n';
import { kindById } from '../../lib/kinds';
import { words } from '../../lib/wording';
import { IconExternal } from '../icons';
import { AdminLayout } from './layout';

/** schema.org business types owners can pick (all LocalBusiness types). */
export const BUSINESS_TYPES: [string, string][] = [
  ['Store', msg('Shop')],
  ['AutoDealer', msg('Car dealer')],
  ['MotorcycleDealer', msg('Motorcycle dealer')],
  ['AutoPartsStore', msg('Car parts shop')],
  ['AutoRepair', msg('Car workshop')],
  ['ElectronicsStore', msg('Electronics shop')],
  ['ComputerStore', msg('Computer shop')],
  ['MobilePhoneStore', msg('Phone shop')],
  ['ClothingStore', msg('Clothing shop')],
  ['ShoeStore', msg('Shoe shop')],
  ['JewelryStore', msg('Jewellery shop')],
  ['FurnitureStore', msg('Furniture shop')],
  ['HomeGoodsStore', msg('Homeware shop')],
  ['HardwareStore', msg('Hardware shop')],
  ['GardenStore', msg('Garden centre')],
  ['BookStore', msg('Bookshop')],
  ['ToyStore', msg('Toy shop')],
  ['SportingGoodsStore', msg('Sports shop')],
  ['PetStore', msg('Pet shop')],
  ['Florist', msg('Florist')],
  ['GroceryStore', msg('Grocery shop')],
  ['Bakery', msg('Bakery')],
  ['FoodEstablishment', msg('Food business')],
  ['Restaurant', msg('Restaurant')],
  ['CafeOrCoffeeShop', msg('Café')],
  ['RealEstateAgent', msg('Property agent')],
  ['HomeAndConstructionBusiness', msg('Home services and building')],
  ['HealthAndBeautyBusiness', msg('Health and beauty')],
  ['ProfessionalService', msg('Professional services')],
  ['TravelAgency', msg('Travel agency')],
  ['LocalBusiness', msg('Other local business')],
];

const COUNTRIES = ['MY', 'SG', 'BN', 'ID', 'TH', 'PH', 'VN', 'KH', 'MM', 'IN', 'PK', 'BD', 'LK', 'CN', 'HK', 'TW', 'JP', 'KR', 'AU', 'NZ', 'AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'TR', 'EG', 'NG', 'KE', 'ZA', 'GB', 'IE', 'DE', 'FR', 'NL', 'ES', 'IT', 'US', 'CA', 'MX', 'BR'];

export type SeoStats = { total: number; summary: number; details: number; faqs: number; photos: number };

export function SeoPage({ s, origin, stats, notice, error }: { s: Settings; origin: string; stats: SeoStats; notice?: string; error?: string }) {
  const t = tr(s);
  const w = words(s);
  const lang = ui(s).lang;
  const seo = s.seo;
  const regions = new Intl.DisplayNames([dateLocale(lang)], { type: 'region' });
  const countries = [...new Set([...COUNTRIES, seo.country])].map((c) => [c, regions.of(c) ?? c] as const).sort((a, b) => a[1].localeCompare(b[1]));
  const dayName = (i: number) => new Intl.DateTimeFormat(dateLocale(lang), { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i)));
  const auto = kindById(s.defaultKind).store;
  const autoLabel = BUSINESS_TYPES.find(([v]) => v === auto)?.[1] ?? 'Shop';
  const other = s.language === 'en' ? 'ms' : 'en';
  const pct = (n: number) => (stats.total ? Math.round((n / stats.total) * 100) : 0);
  const links: [string, string, string][] = [
    [t('Sitemap'), '/sitemap.xml', t('Every page, for Google Search Console and Bing Webmaster Tools.')],
    [t('Product feed'), '/feeds/products.xml', t('For free listings in Google Shopping (Merchant Center). Cars, property, services and rentals are left out, as Google does not accept them there.')],
    ['llms.txt', '/llms.txt', t('A plain summary of your store and {many} for AI assistants.', w)],
    ['robots.txt', '/robots.txt', t('Which crawlers may visit, following your choice below.')],
  ];
  const checks: [boolean, string][] = [
    [!!(seo.street || s.address) && !!seo.city, t('Address with town or city')],
    [!!(seo.lat && seo.lng), t('Map position')],
    [DAYS.some((d) => seo.hours[d]), t('Opening hours')],
    [!!seo.faq.trim(), t('Questions customers ask')],
    [!!(seo.google || seo.bing), t('Linked to Google or Bing')],
  ];
  return (
    <AdminLayout s={s} title={t('Search & AI')} section="seo" notice={notice} error={error}>
      <p class="lede muted">
        {t('How Google, Bing and AI assistants such as ChatGPT, Gemini and Claude find and describe your store. Your {many} already tell them their price, availability and details; this page adds the business itself.', w)}
      </p>

      <div class="seo-overview">
        <section class="panel">
          <h2>{t('Your store')}</h2>
          <ul class="readiness-list">
            {checks.map(([ok, label]) => (
              <li class={ok ? 'is-ok' : ''}><span aria-hidden="true">{ok ? '✓' : '○'}</span><span>{label}<span class="sr-only">{ok ? ` (${t('done')})` : ` (${t('not yet')})`}</span></span></li>
            ))}
          </ul>
        </section>
        <section class="panel">
          <h2>{t('Your {many}', w)}</h2>
          {stats.total ? (
            <ul class="seo-bars">
              {([[t('With a summary'), stats.summary], [t('With details filled in'), stats.details], [t('With 3 or more photos'), stats.photos], [t('With questions and answers'), stats.faqs]] as [string, number][]).map(([label, n]) => (
                <li>
                  <span>{label}</span>
                  <span class="seo-bar" aria-hidden="true"><span style={`width:${pct(n)}%`}></span></span>
                  <strong>{t('{n} of {total}', { n, total: stats.total })}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p class="muted">{t('No {many} in the store yet.', w)}</p>
          )}
          <p class="muted small">{t('Open a {one} to see its own checklist under “Search readiness”.', w)}</p>
        </section>
      </div>

      <form method="post" class="form form-settings" action="/admin/seo">
        <section class="panel" id="business">
          <h2>{t('Business details')}</h2>
          <p class="muted small">{t('Search engines show these in map results and “near me” searches, and AI assistants use them to answer where you are and when you open.')}</p>
          <label class="field">
            <span>{t('Type of business')}</span>
            <select name="businessType">
              <option value="">{t('Automatic: {type}', { type: t(autoLabel) })}</option>
              {BUSINESS_TYPES.map(([v, l]) => <option value={v} selected={seo.businessType === v}>{t(l)}</option>)}
            </select>
          </label>
          <label class="field"><span>{t('Street address')}</span><input name="street" value={seo.street} placeholder={s.address || t('Lot 12, Jalan Hamzah')} /></label>
          <div class="field-row">
            <label class="field"><span>{t('Town or city')}</span><input name="city" value={seo.city} /></label>
            <label class="field"><span>{t('State or region')}</span><input name="region" value={seo.region} /></label>
          </div>
          <div class="field-row">
            <label class="field"><span>{t('Postcode')}</span><input name="postcode" value={seo.postcode} inputmode="numeric" maxlength={12} /></label>
            <label class="field"><span>{t('Country')}</span>
              <select name="country">
                {countries.map(([c, name]) => <option value={c} selected={seo.country === c}>{name}</option>)}
              </select>
            </label>
          </div>
          <div class="field-row">
            <label class="field"><span>{t('Latitude')}</span><input name="lat" value={seo.lat} inputmode="decimal" placeholder="6.1254" data-coord /></label>
            <label class="field"><span>{t('Longitude')}</span><input name="lng" value={seo.lng} inputmode="decimal" placeholder="102.2381" data-coord /></label>
          </div>
          <p class="muted small">{s.mapUrl ? t('Left empty, they are read from your map link when it contains them. In Google Maps, right-click your shop and click the numbers to copy them.') : t('In Google Maps, right-click your shop and click the numbers to copy them.')}</p>
          <label class="field">
            <span>{t('Area you serve')}</span>
            <input name="areaServed" value={seo.areaServed} placeholder={t('Kelantan and Terengganu')} />
            <small class="muted">{t('Where you sell, deliver or work. Leave empty if you sell everywhere.')}</small>
          </label>
        </section>

        <section class="panel" id="hours">
          <h2>{t('Opening hours')}</h2>
          <div class="hours-grid">
            {DAYS.map((d, i) => {
              const v = seo.hours[d];
              const m = /^(\d\d:\d\d)-(\d\d:\d\d)$/.exec(v);
              const state = v === 'closed' ? 'closed' : m ? 'open' : '';
              return (
                <div class="hours-row" data-hours-row>
                  <span class="hours-day">{dayName(i)}</span>
                  <select name={`h_${d}`} aria-label={dayName(i)} data-hours-state>
                    <option value="" selected={!state}>{t('Not given')}</option>
                    <option value="open" selected={state === 'open'}>{t('Open')}</option>
                    <option value="closed" selected={state === 'closed'}>{t('Closed')}</option>
                  </select>
                  <input type="time" name={`h_${d}_open`} value={m?.[1] ?? '09:00'} aria-label={t('{day} opens', { day: dayName(i) })} disabled={state !== 'open'} />
                  <span aria-hidden="true">–</span>
                  <input type="time" name={`h_${d}_close`} value={m?.[2] ?? '18:00'} aria-label={t('{day} closes', { day: dayName(i) })} disabled={state !== 'open'} />
                </div>
              );
            })}
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-hours-copy>{t('Copy Monday to the other weekdays')}</button>
          <p class="muted small">{t('Shown on your About page. The opening hours text in Store settings is still used when these are not given.')}</p>
        </section>

        <section class="panel" id="faq">
          <h2>{t('Questions customers ask')}</h2>
          <p class="muted small">{t('Answer the questions people ask before buying: delivery, payment, warranty, viewing, trade-ins. They show on your About page, and AI assistants quote them when people ask about your store.')}</p>
          <label class="field">
            <span>{s.languageSwitch ? t('In {language}', { language: s.language === 'ms' ? 'Bahasa Melayu' : 'English' }) : t('Questions and answers')}</span>
            <textarea name="faq" rows={10} placeholder={t('Do you deliver?\nYes, anywhere in Kelantan for RM 20.\n\nCan I pay by instalments?\nYes, we can arrange a bank loan.')}>{seo.faq}</textarea>
          </label>
          {s.languageSwitch && (
            <label class="field">
              <span>{t('In {language}', { language: other === 'ms' ? 'Bahasa Melayu' : 'English' })}</span>
              <textarea name="faq_secondary" rows={8}>{s.secondary.faq}</textarea>
              <small class="muted">{t('Left empty, the questions above are shown in both languages.')}</small>
            </label>
          )}
          <small class="muted">{t('Write each question on one line and its answer below it. Leave an empty line between questions.')}</small>
        </section>

        <section class="panel" id="ai">
          <h2>{t('AI assistants')}</h2>
          <fieldset class="field choice-list">
            <legend class="sr-only">{t('AI assistants')}</legend>
            {([
              ['all', t('Allow all'), t('Your {many} can appear in answers from ChatGPT, Gemini, Claude, Perplexity and others, and may also be used to train AI models. Best for being found.', w)],
              ['search', t('Answers only, no training'), t('AI assistants may read your pages to answer people’s questions with a link to you, but crawlers that collect text to train AI models are asked to stay away.')],
              ['none', t('Block AI'), t('Asks all AI crawlers and assistants to stay away. Google and Bing search results are not affected.')],
            ] as const).map(([v, label, help]) => (
              <label class="choice">
                <input type="radio" name="ai" value={v} checked={seo.ai === v} />
                <span><strong>{label}</strong><small class="muted">{help}</small></span>
              </label>
            ))}
          </fieldset>
          <p class="alert alert-warn" data-cf-robots data-first={`# ${s.storeName}`} hidden>
            {t('Cloudflare adds its own AI rules to your robots.txt, which block AI training crawlers whatever you choose here. To change them, open the Cloudflare dashboard, then Security, Bots, and the robots.txt setting.')}
          </p>
        </section>

        <section class="panel" id="engines">
          <h2>{t('Search engines')}</h2>
          <label class="switch"><input type="checkbox" name="indexNow" value="1" checked={seo.indexNow} /> <span>{t('Tell search engines straight away when a {one} is added, changed or removed', w)}</span></label>
          <p class="muted small">{t('Uses IndexNow, which Bing, Yandex, Naver and Seznam read within minutes. Google finds changes through your sitemap.')}</p>
          <div class="field-row">
            <label class="field"><span>{t('Google verification code')}</span><input name="google" value={seo.google} placeholder="abc123…" />
              <small class="muted">{t('From Google Search Console: add your store as a URL-prefix property, choose “HTML tag” and paste the content code here.')}</small></label>
            <label class="field"><span>{t('Bing verification code')}</span><input name="bing" value={seo.bing} placeholder="ABC123…" />
              <small class="muted">{t('From Bing Webmaster Tools, “HTML Meta Tag” option. Or import your site from Google Search Console there.')}</small></label>
          </div>
          <div class="field-row">
            <label class="field"><span>{t('Distances in')}</span>
              <select name="distanceUnit">
                <option value="km" selected={seo.distanceUnit === 'km'}>{t('Kilometres')}</option>
                <option value="mi" selected={seo.distanceUnit === 'mi'}>{t('Miles')}</option>
              </select>
            </label>
            <label class="field"><span>{t('Areas in')}</span>
              <select name="areaUnit">
                <option value="sqft" selected={seo.areaUnit === 'sqft'}>{t('Square feet')}</option>
                <option value="m2" selected={seo.areaUnit === 'm2'}>{t('Square metres')}</option>
              </select>
            </label>
          </div>
          <h3>{t('Links to give search engines')}</h3>
          <ul class="seo-links">
            {links.map(([label, path, help]) => (
              <li>
                <a class="link" href={path} target="_blank" rel="noopener">{label} <IconExternal size={14} /></a>
                <code>{origin}{path}</code>
                <small class="muted">{help}</small>
              </li>
            ))}
          </ul>
        </section>

        <div class="form-actions sticky-actions">
          <button class="btn btn-brand" type="submit">{t('Save')}</button>
        </div>
      </form>
    </AdminLayout>
  );
}
