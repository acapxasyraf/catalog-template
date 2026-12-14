import type { Settings } from '../../lib/types';
import { mediaUrl } from '../../lib/util';
import { tr } from '../../lib/i18n';
import { words } from '../../lib/wording';
import { BACKGROUNDS, BACKGROUND_HEX, CARDS, FONTS, HEROES, PHOTOS, PRESETS, SECTIONS, SHAPES, type Appearance } from '../../lib/appearance';
import { AdminLayout } from './layout';

export const THEME_PRESETS = ['#2E6A57', '#1F4E79', '#7A3E9D', '#B23A48', '#C26A1E', '#2B2B2B', '#0F7C8C', '#6B7F2A'];

/** Theme colour picker; admin.js previews it live. Used on the Appearance page. */
export function ThemeColourField({ s }: { s: Settings }) {
  const t = tr(s);
  return (
    <div class="field">
      <span>{t('Theme colour')}</span>
      <div class="swatches" role="radiogroup" aria-label={t('Preset colours')}>
        {THEME_PRESETS.map((c) => (
          <button type="button" class="swatch" style={`--c:${c}`} data-swatch={c} aria-label={t('Use {colour}', { colour: c })} aria-pressed={c.toLowerCase() === s.themeColor.toLowerCase() ? 'true' : 'false'}></button>
        ))}
        <label class="swatch swatch-custom" title={t('Pick any colour')}>
          <input type="color" name="themeColor" value={s.themeColor} data-theme-input aria-label={t('Custom colour')} />
        </label>
        <code data-theme-value>{s.themeColor}</code>
      </div>
    </div>
  );
}

function Choices<K extends string>({ name, label, options, value, t, render }: { name: string; label: string; options: Record<K, string>; value: string; t: (s: string) => string; render?: (k: K) => unknown }) {
  return (
    <fieldset class="opts">
      <legend>{label}</legend>
      <div class="opts-row">
        {(Object.keys(options) as K[]).map((k) => (
          <label class="opt">
            <input type="radio" name={name} value={k} checked={value === k} />
            <span class="opt-body">
              {render?.(k)}
              <span class="opt-label">{t(options[k])}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AppearancePage({ s, sampleSlug, uploadsBlocked, notice, error }: { s: Settings; sampleSlug?: string; uploadsBlocked?: boolean; notice?: string; error?: string }) {
  const t = tr(s);
  const a: Appearance = s.appearance;
  const w = words(s);
  const fontFamily = (k: keyof typeof FONTS) => (FONTS[k].display ? `'${FONTS[k].display}', serif` : 'system-ui, sans-serif');
  const photoBox: Record<keyof typeof PHOTOS, string> = { square: '1', portrait: '4/5', landscape: '4/3', wide: '16/9' };
  const nums = <N extends number>(ns: N[]) => Object.fromEntries(ns.map((n) => [String(n), String(n)])) as Record<string, string>;
  return (
    <AdminLayout s={s} title={t('Appearance')} section="appearance" notice={notice} error={error}>
      <p class="muted lead">{t('Choose how your store looks. The preview changes as you choose; visitors see the new look after you save.')}</p>
      <div class="look">
        <form method="post" enctype="multipart/form-data" class="form look-form" action="/admin/appearance" data-look-form data-bg-hex={JSON.stringify(BACKGROUND_HEX)}>
          <section class="panel">
            <h2>{t('Start from a style')}</h2>
            <p class="muted small">{t('A style sets the fonts, shapes, background, photo shape and home page top. You can change each one after.')}</p>
            <div class="look-presets">
              {PRESETS.map((p) => (
                <button type="button" class="btn btn-outline btn-sm" data-look-preset={JSON.stringify(p.set)}>{t(p.label)}</button>
              ))}
            </div>
          </section>

          <section class="panel">
            <h2>{t('Colour and style')}</h2>
            <ThemeColourField s={s} />
            <p class="alert alert-warn small" data-contrast-warn hidden>{t('Buttons in this colour are hard to see on this background. Try a darker or brighter colour.')}</p>
            <Choices name="font" label={t('Fonts')} options={Object.fromEntries(Object.entries(FONTS).map(([k, f]) => [k, f.label])) as Record<keyof typeof FONTS, string>} value={a.font} t={t}
              render={(k) => <span class="opt-sample" style={`font-family:${fontFamily(k)}`}>Aa</span>} />
            <Choices name="shape" label={t('Corners')} options={SHAPES} value={a.shape} t={t} render={(k) => <span class={`opt-shape shape-${k}`} aria-hidden="true"></span>} />
            <Choices name="background" label={t('Background')} options={BACKGROUNDS} value={a.background} t={t} render={(k) => <span class="opt-swatch" style={`background:${BACKGROUND_HEX[k]}`} aria-hidden="true"></span>} />
          </section>

          <section class="panel">
            <h2>{t('Listings')}</h2>
            <Choices name="card" label={t('Layout')} options={CARDS} value={a.card} t={t} />
            <Choices name="photo" label={t('Photo shape')} options={PHOTOS} value={a.photo} t={t} render={(k) => <span class="opt-photo" style={`aspect-ratio:${photoBox[k]}`} aria-hidden="true"></span>} />
            <div class="field-row">
              <Choices name="cols" label={t('Per row on a computer')} options={nums([3, 4, 5])} value={String(a.cols)} t={(x) => x} />
              <Choices name="colsMobile" label={t('Per row on a phone')} options={nums([1, 2])} value={String(a.colsMobile)} t={(x) => x} />
            </div>
          </section>

          <section class="panel">
            <h2>{t('Home page')}</h2>
            <Choices name="hero" label={t('Top of the page')} options={HEROES} value={a.hero} t={t} />
            <div class="field banner-field" data-banner-field>
              <span>{t('Banner photo')}</span>
              <div class="banner-row">
                <div class="banner-preview" data-banner-preview>
                  {a.bannerKey ? <img src={mediaUrl(a.bannerKey)} alt="" /> : <span class="muted small">{t('None: the first featured {one} photo is used', w)}</span>}
                </div>
                <div>
                  <label class={`btn btn-outline file-btn${uploadsBlocked ? ' is-disabled' : ''}`}>
                    <input type="file" name="banner" accept="image/png,image/jpeg,image/webp" data-compress="2000" data-banner-input disabled={uploadsBlocked} />
                    {t('Upload banner photo')}
                  </label>
                  {a.bannerKey && <label class="check check-danger"><input type="checkbox" name="remove_banner" value="1" /> {t('Remove banner photo')}</label>}
                  <p class="muted small">{t('A wide photo, at least 1600 pixels across. Text sits on the lower left, so keep the subject clear of it.')}</p>
                </div>
              </div>
            </div>
            <label class="switch"><input type="checkbox" name="chips" value="1" checked={a.chips} /> <span>{t('Show category buttons under the search box')}</span></label>
            <fieldset class="opts">
              <legend>{t('Sections below the top')}</legend>
              <p class="muted small">{t('Untick to hide a section. Use the arrows to change the order.')}</p>
              <ol class="sec-list" data-sections>
                {a.sections.map((x) => (
                  // The Reviews section is kept in the order but not offered while the hub has reviews switched off.
                  <li data-id={x.id} hidden={x.id === 'reviews' && !s.admin?.reviewsAsk}>
                    <input type="hidden" name="sec" value={x.id} />
                    <label class="check"><input type="checkbox" name="sec_on" value={x.id} checked={x.on} /> {t(SECTIONS[x.id])}</label>
                    <span class="sec-move">
                      <button type="button" class="btn btn-ghost btn-sm" data-move="-1" aria-label={t('Move up')}>↑</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-move="1" aria-label={t('Move down')}>↓</button>
                    </span>
                  </li>
                ))}
              </ol>
            </fieldset>
          </section>

          <div class="form-actions look-actions">
            <button type="submit" class="btn btn-brand">{t('Save appearance')}</button>
            <a class="link" href="/" target="_blank" rel="noopener">{t('Open the store')}</a>
          </div>
        </form>

        <aside class="look-preview" aria-label={t('Preview')}>
          <div class="look-bar">
            <div class="seg" role="group" aria-label={t('Page')}>
              <button type="button" aria-pressed="true" data-preview-page="/">{t('Home')}</button>
              <button type="button" aria-pressed="false" data-preview-page="/products">{t('All {many}', w)}</button>
              {sampleSlug && <button type="button" aria-pressed="false" data-preview-page={`/p/${sampleSlug}`}>{t('One {one}', w)}</button>}
            </div>
            <div class="seg" role="group" aria-label={t('Screen')}>
              <button type="button" aria-pressed="true" data-preview-device="phone">{t('Phone')}</button>
              <button type="button" aria-pressed="false" data-preview-device="computer">{t('Computer')}</button>
            </div>
          </div>
          <div class="look-frame" data-preview-frame data-device="phone">
            <iframe src="/" title={t('Preview of your store')} data-preview tabindex={-1} loading="eager"></iframe>
          </div>
          <p class="muted small">{t('The preview uses your saved store; nothing changes for visitors until you save.')}</p>
        </aside>
      </div>
    </AdminLayout>
  );
}
