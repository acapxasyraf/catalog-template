// Admin behaviour: resize photos before upload, app icons from the logo, live theme preview.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // Translations for this page's language (an empty object for English pages).
  const I18N = (() => { try { return JSON.parse(document.getElementById('i18n')?.textContent || '{}'); } catch { return {}; } })();
  const t = (s, v) => (I18N[s] ?? s).replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));

  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = reject;
      img.src = url;
    });
  }
  const toBlob = (canvas, type, q) => new Promise((r) => canvas.toBlob(r, type, q));

  /**
   * Stamps the store name or logo in a corner (or the centre), sized to the photo.
   * wm = { position: 'br'|'bl'|'tr'|'tl'|'c', text, logo } from the page; logo is a same-site image address.
   */
  async function stamp(ctx, w, h, wm) {
    const pad = Math.round(Math.min(w, h) * 0.035);
    const place = (bw, bh) => {
      const x = wm.position === 'c' ? (w - bw) / 2 : wm.position.endsWith('l') ? pad : w - bw - pad;
      const y = wm.position === 'c' ? (h - bh) / 2 : wm.position.startsWith('t') ? pad : h - bh - pad;
      return [Math.round(x), Math.round(y)];
    };
    ctx.save();
    if (wm.logo) {
      const logo = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = wm.logo;
      });
      const size = Math.round(Math.min(w, h) * (wm.position === 'c' ? 0.3 : 0.16));
      const ratio = logo.naturalWidth / logo.naturalHeight || 1;
      const bw = ratio >= 1 ? size : Math.round(size * ratio);
      const bh = ratio >= 1 ? Math.round(size / ratio) : size;
      const [x, y] = place(bw, bh);
      ctx.globalAlpha = wm.position === 'c' ? 0.35 : 0.7;
      ctx.drawImage(logo, x, y, bw, bh);
    } else {
      const fontSize = Math.max(14, Math.round(Math.min(w, h) * (wm.position === 'c' ? 0.08 : 0.045)));
      ctx.font = `600 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textBaseline = 'top';
      const bw = Math.ceil(ctx.measureText(wm.text).width);
      const [x, y] = place(bw, fontSize);
      // A soft shadow keeps white text readable on light photos.
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = Math.round(fontSize / 4);
      ctx.fillStyle = `rgba(255,255,255,${wm.position === 'c' ? 0.5 : 0.85})`;
      ctx.fillText(wm.text, x, y);
    }
    ctx.restore();
  }

  async function compress(file, max, wm) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    const { img, url } = await loadImage(file);
    URL.revokeObjectURL(url);
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    if (scale === 1 && file.size < 900_000 && !wm) return file;
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    const ctx = c.getContext('2d');
    // JPEG, not WebP: WhatsApp and some mail apps skip WebP link previews. White behind transparent PNGs.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    if (wm) await stamp(ctx, c.width, c.height, wm);
    const blob = await toBlob(c, 'image/jpeg', 0.86);
    if (!blob || (scale === 1 && !wm && blob.size >= file.size)) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  }

  function setFiles(input, files) {
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
  }

  // ----- Product photos -----
  $$('input[data-compress]').forEach((input) => {
    const max = Number(input.dataset.compress) || 1600;
    let wm = null;
    try { wm = input.dataset.watermark ? JSON.parse(input.dataset.watermark) : null; } catch {}
    const preview = $('[data-preview]');
    const submit = input.form && $('button[type=submit]', input.form);
    const zone = input.closest('.dropzone');
    if (zone) {
      ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, () => zone.classList.add('is-over')));
      ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, () => zone.classList.remove('is-over')));
    }
    input.addEventListener('change', async () => {
      const files = [...input.files];
      if (!files.length) return;
      if (submit) { submit.disabled = true; submit.dataset.label = submit.textContent; submit.textContent = t('Preparing photos…'); }
      const out = [];
      for (const f of files) {
        try { out.push(await compress(f, max, wm)); } catch { out.push(f); }
      }
      setFiles(input, out);
      if (preview) {
        preview.innerHTML = '';
        out.forEach((f) => {
          const li = document.createElement('li');
          const img = document.createElement('img');
          img.src = URL.createObjectURL(f);
          img.alt = '';
          const tag = document.createElement('span');
          tag.textContent = t('New, {kb} KB', { kb: Math.round(f.size / 1024) });
          li.append(img, tag);
          preview.append(li);
        });
      }
      if (submit) { submit.disabled = false; submit.textContent = submit.dataset.label; }
    });
  });

  // ----- Logo: preview and generate square app icons -----
  const logoInput = $('[data-logo-input]');
  if (logoInput) {
    logoInput.addEventListener('change', async () => {
      const file = logoInput.files[0];
      if (!file) return;
      const { img, url } = await loadImage(file);
      const box = $('[data-logo-preview]');
      box.innerHTML = '';
      const pv = document.createElement('img');
      pv.src = url;
      pv.alt = t('New logo');
      box.append(pv);
      for (const size of [192, 512]) {
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        const pad = size * 0.14; // keeps the logo inside the maskable safe zone
        const avail = size - pad * 2;
        const r = Math.min(avail / img.naturalWidth, avail / img.naturalHeight);
        const w = img.naturalWidth * r, h = img.naturalHeight * r;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const blob = await toBlob(c, 'image/png');
        setFiles($(`[data-icon="${size}"]`), [new File([blob], `icon-${size}.png`, { type: 'image/png' })]);
      }
    });
  }

  // ----- Theme colour: presets + live preview -----
  const themeInput = $('[data-theme-input]');
  if (themeInput) {
    const out = $('[data-theme-value]');
    const onColor = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      const L = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      return 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#14201c';
    };
    const apply = (hex) => {
      document.documentElement.style.setProperty('--brand', hex);
      document.documentElement.style.setProperty('--on-brand', onColor(hex));
      out.textContent = hex.toUpperCase();
      $$('[data-swatch]').forEach((s) => s.setAttribute('aria-pressed', String(s.dataset.swatch.toLowerCase() === hex.toLowerCase())));
    };
    themeInput.addEventListener('input', () => apply(themeInput.value));
    $$('[data-swatch]').forEach((s) =>
      s.addEventListener('click', () => {
        themeInput.value = s.dataset.swatch;
        apply(s.dataset.swatch);
      }),
    );
  }

  // ----- What you sell: presets fill the word and label fields -----
  const presetSelect = $('[data-wording-preset]');
  if (presetSelect) {
    const presets = JSON.parse(presetSelect.dataset.presets);
    const fields = $$('[data-wording]');
    const read = (w, path) => path.split('.').reduce((o, k) => o?.[k], w);
    presetSelect.addEventListener('change', () => {
      const w = presets[presetSelect.value];
      if (w) fields.forEach((f) => { f.value = read(w, f.dataset.wording); });
      const kind = $('[data-default-kind]');
      if (w && kind && w.kind) kind.value = w.kind;
    });
    fields.forEach((f) => f.addEventListener('input', () => {
      const w = presets[presetSelect.value];
      if (w && read(w, f.dataset.wording) !== f.value) presetSelect.value = 'custom';
    }));
  }


  // ----- Appearance: live preview in the store frame -----
  const lookForm = $('[data-look-form]');
  if (lookForm) {
    const frame = $('[data-preview]');
    const box = $('[data-preview-frame]');
    const bgHex = JSON.parse(lookForm.dataset.bgHex || '{}');
    let bannerUrl = '';
    const val = (name) => (lookForm.elements[name]?.value ?? '');
    const look = () => ({
      'data-font': val('font'), 'data-shape': val('shape'), 'data-bg': val('background'),
      'data-cols': val('cols'), 'data-cols-m': val('colsMobile'), 'data-card': val('card'),
      'data-photo': val('photo'), 'data-hero': val('hero'), 'data-chips': lookForm.elements.chips.checked ? 'on' : 'off',
    });
    const luminance = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const lin = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    // Mirrors appearanceAttrs() in src/lib/appearance.ts and the theme style in the site layout.
    const applyLook = () => {
      const doc = frame?.contentDocument;
      const brand = val('themeColor');
      const warn = $('[data-contrast-warn]');
      if (warn && bgHex[val('background')]) warn.hidden = contrast(brand, bgHex[val('background')]) >= 1.8;
      if (!doc?.documentElement) return;
      const root = doc.documentElement;
      Object.entries(look()).forEach(([k, v]) => root.setAttribute(k, v));
      root.style.setProperty('--brand', brand);
      root.style.setProperty('--on-brand', getComputedStyle(document.documentElement).getPropertyValue('--on-brand'));
      // Home page sections: order and visibility.
      const order = $$('[data-sections] li').map((li) => [li.dataset.id, $('input[type=checkbox]', li).checked]);
      const first = doc.querySelector('[data-section]');
      if (first) {
        const parent = first.parentElement;
        const footer = [...parent.children].find((el) => !el.matches('.hero, [data-section]') && el.previousElementSibling?.matches('[data-section]'));
        order.forEach(([id, on]) => {
          const el = parent.querySelector(`[data-section="${id}"]`);
          if (!el) return;
          el.hidden = !on;
          parent.insertBefore(el, footer || null);
        });
      }
      if (bannerUrl) {
        let img = doc.querySelector('.hero-banner');
        const hero = doc.querySelector('.hero');
        if (!img && hero) { img = doc.createElement('img'); img.className = 'hero-banner'; img.alt = ''; hero.prepend(img); }
        if (img) { img.loading = 'eager'; img.src = bannerUrl; }
      }
    };
    lookForm.addEventListener('input', applyLook);
    lookForm.addEventListener('change', applyLook);
    lookForm.addEventListener('click', (e) => {
      const preset = e.target.closest('[data-look-preset]');
      if (preset) {
        Object.entries(JSON.parse(preset.dataset.lookPreset)).forEach(([name, v]) => {
          const r = lookForm.querySelector(`input[name="${name}"][value="${v}"]`);
          if (r) r.checked = true;
        });
      }
      const move = e.target.closest('[data-move]');
      if (move) {
        const li = move.closest('li');
        const sib = Number(move.dataset.move) < 0 ? li.previousElementSibling : li.nextElementSibling;
        if (sib) Number(move.dataset.move) < 0 ? sib.before(li) : sib.after(li);
        move.focus();
      }
      // Swatches change the colour input without an input event.
      requestAnimationFrame(applyLook);
    });
    $('[data-banner-input]')?.addEventListener('change', (e) => {
      const f = e.target.files[0];
      if (!f) return;
      bannerUrl = URL.createObjectURL(f);
      const pv = $('[data-banner-preview]');
      pv.innerHTML = '';
      const img = document.createElement('img');
      img.src = bannerUrl; img.alt = '';
      pv.append(img);
      const hero = lookForm.querySelector('input[name="hero"][value="banner"]');
      if (hero) hero.checked = true;
      applyLook();
    });
    // The frame keeps the chosen look when it moves to another page.
    frame?.addEventListener('load', () => {
      const doc = frame.contentDocument;
      // Links inside the preview stay inside the preview, without visitor counts or the install prompt.
      doc?.addEventListener('click', (e) => { const a = e.target.closest('a[target=_blank]'); if (a) e.preventDefault(); });
      applyLook();
    });
    $$('[data-preview-page]').forEach((b) => b.addEventListener('click', () => {
      $$('[data-preview-page]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      frame.src = b.dataset.previewPage;
    }));
    // "Computer" shows a 1280-pixel-wide page scaled down to fit.
    const fit = () => {
      if (box.dataset.device !== 'computer') { frame.style.transform = ''; frame.style.width = ''; frame.style.height = ''; return; }
      const scale = Math.min(1, box.clientWidth / 1280);
      frame.style.width = '1280px';
      frame.style.height = `${Math.round(box.clientHeight / scale)}px`;
      frame.style.transform = `scale(${scale})`;
    };
    $$('[data-preview-device]').forEach((b) => b.addEventListener('click', () => {
      $$('[data-preview-device]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      box.dataset.device = b.dataset.previewDevice;
      fit();
    }));
    addEventListener('resize', fit);
    applyLook();
  }

  // ----- Confirmations -----
  $$('form[data-confirm]').forEach((f) => f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); }));
  $$('[data-confirm-click]').forEach((b) => b.addEventListener('click', (e) => { if (!confirm(b.dataset.confirmClick)) e.preventDefault(); }));

  // ----- Product options (variants) editor -----
  const vbox = $('[data-variants]');
  if (vbox) {
    const toggle = $('[data-variants-toggle]', vbox);
    const on = $('[data-variants-on]', vbox);
    const off = $('[data-variants-off]', vbox);
    const body = $('[data-variant-body]', vbox);
    const tpl = $('[data-variant-template]', vbox);
    const n1 = $('[data-opt1-name]', vbox);
    const n2 = $('[data-opt2-name]', vbox);
    const baseStock = $('[data-base-stock]');
    const optStock = $('[data-options-stock]');
    const addRow = (o1 = '', o2 = '') => {
      const row = tpl.content.firstElementChild.cloneNode(true);
      $('[name=v_opt1]', row).value = o1;
      $('[name=v_opt2]', row).value = o2;
      body.append(row);
      return row;
    };
    const sync = () => {
      const enabled = toggle.checked;
      on.hidden = !enabled;
      off.hidden = enabled;
      if (baseStock) baseStock.hidden = enabled;
      if (optStock) optStock.hidden = !enabled;
      // Turning options off clears the name, which tells the server to drop the options on save.
      n1.required = enabled;
      if (!enabled) { n1.dataset.saved = n1.value; n1.value = ''; }
      else if (!n1.value && n1.dataset.saved) n1.value = n1.dataset.saved;
      const has2 = !!n2.value.trim();
      $$('[data-opt2-col]', vbox).forEach((el) => (el.hidden = !has2));
      $('[data-opt1-head]', vbox).textContent = n1.value.trim() || t('Option 1');
      $('[data-opt2-head]', vbox).textContent = n2.value.trim() || t('Option 2');
      $('[data-gen1-label]', vbox).textContent = t('{name} values', { name: n1.value.trim() || t('First option') });
      $('[data-gen2-label]', vbox).textContent = t('{name} values', { name: n2.value.trim() || t('Second option') });
      if (enabled && !body.children.length) addRow();
    };
    toggle.addEventListener('change', () => { sync(); if (toggle.checked) n1.focus(); });
    [n1, n2].forEach((i) => i.addEventListener('input', sync));
    $('[data-variant-add]', vbox).addEventListener('click', () => $('[name=v_opt1]', addRow()).focus());
    vbox.addEventListener('click', (e) => {
      const b = e.target.closest('[data-variant-remove]');
      if (b) b.closest('tr').remove();
    });
    $('[data-generate]', vbox).addEventListener('click', () => {
      const split = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
      const a = split($('[data-gen1]', vbox).value);
      const b = split($('[data-gen2]', vbox).value);
      if (!a.length) { $('[data-gen1]', vbox).focus(); return; }
      if (b.length && !n2.value.trim()) n2.value = t('Colour');
      const have = new Set($$('tr', body).map((r) => `${$('[name=v_opt1]', r).value}|${$('[name=v_opt2]', r).value}`));
      // Drop the single empty starter row before adding real ones.
      $$('tr', body).forEach((r) => { if (!$('[name=v_opt1]', r).value && !$('[name=v_opt2]', r).value && !$('[name=v_id]', r).value) r.remove(); });
      for (const x of a) for (const y of b.length ? b : ['']) if (!have.has(`${x}|${y}`)) addRow(x, y);
      $('details.generate', vbox).open = false;
      sync();
    });
    sync();
  }

  // ----- Bulk edits on the product list -----
  const bulk = $('form[data-bulk]');
  if (bulk) {
    const items = () => $$('[data-bulk-item]');
    const all = $('[data-bulk-all]', bulk);
    const count = $('[data-bulk-count]', bulk);
    const actions = $('[data-bulk-actions]', bulk);
    const scope = $('[data-bulk-scope]', bulk);
    const action = $('[data-bulk-action]', bulk);
    const totalText = count.textContent;
    const update = () => {
      const n = items().filter((i) => i.checked).length;
      const every = n > 0 && n === items().length;
      all.checked = every;
      all.indeterminate = n > 0 && !every;
      const whole = scope && every && $('input', scope).checked;
      count.textContent = n ? t('{n} selected', { n: whole ? totalText.replace(/\D.*/, '') : n }) : totalText;
      actions.classList.toggle('is-active', n > 0);
      if (scope) { scope.hidden = !every; if (!every) $('input', scope).checked = false; }
    };
    all.addEventListener('change', () => { items().forEach((i) => (i.checked = all.checked)); update(); });
    document.addEventListener('change', (e) => { if (e.target.matches('[data-bulk-item]') || (scope && scope.contains(e.target))) update(); });
    action.addEventListener('change', () => $$('[data-bulk-for]', bulk).forEach((el) => (el.hidden = el.dataset.bulkFor !== action.value)));
    bulk.addEventListener('submit', (e) => {
      const n = items().filter((i) => i.checked).length;
      if (!n || !action.value) { e.preventDefault(); (n ? action : all).focus(); return; }
      if (action.value === 'delete' && !confirm(bulk.dataset.confirmDelete)) e.preventDefault();
    });
    update();
  }

  // ----- CSV import: save in small steps so each request stays inside Cloudflare's limits -----
  const imp = $('[data-import]');
  if (imp) {
    const start = $('[data-import-start]', imp);
    const prog = $('[data-import-progress]', imp);
    const bar = $('[data-import-bar]', imp);
    const status = $('[data-import-status]', imp);
    const result = $('[data-import-result]', imp);
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
    start && start.addEventListener('click', async () => {
      start.disabled = true;
      start.hidden = true;
      prog.hidden = false;
      const sum = { created: 0, updated: 0, failed: 0, errors: [], warnings: [] };
      let offset = 0;
      let fatal = '';
      while (offset !== null) {
        let res;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const r = await fetch('/admin/import/apply', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: imp.dataset.import, offset }) });
            res = await r.json();
            if (!r.ok) { fatal = res.error || t('The import stopped.'); }
            break;
          } catch { await new Promise((ok) => setTimeout(ok, 800 * (attempt + 1))); }
        }
        if (!res) fatal = t('Lost the connection. Rows saved so far are kept; upload the file again to finish.');
        if (fatal) break;
        ['created', 'updated', 'failed'].forEach((k) => (sum[k] += res[k]));
        sum.errors.push(...res.errors);
        sum.warnings.push(...res.warnings);
        offset = res.next;
        const pct = Math.round((res.done / res.total) * 100);
        bar.style.width = pct + '%';
        status.textContent = t('Saved {done} of {total} rows', res);
      }
      prog.hidden = true;
      result.hidden = false;
      result.innerHTML =
        (fatal ? `<p class="alert alert-err">${esc(fatal)}</p>` : '') +
        `<p class="import-done"><strong>${sum.created}</strong> added, <strong>${sum.updated}</strong> updated${sum.failed ? `, <strong>${sum.failed}</strong> skipped` : ''}.</p>` +
        (sum.errors.length ? `<ul class="import-errs">${sum.errors.map((e) => `<li>Row ${e.line}: ${esc(e.message)}</li>`).join('')}</ul>` : '') +
        (sum.warnings.length ? `<ul class="import-warns">${sum.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '') +
        `<a class="btn btn-brand" href="/admin/products?sort=updated">See products</a>`;
    });
  }

  // ----- Filters submit on change -----
  $$('form[data-autosubmit] select').forEach((sel) => sel.addEventListener('change', () => sel.form.requestSubmit()));

  // ----- Success messages fade after a while -----
  $$('[data-autohide]').forEach((el) => setTimeout(() => { el.style.transition = 'opacity .4s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 450); }, 5000));

  // ----- Listing type: show the detail fields of the chosen type (or the category's) -----
  const kindSelect = $('[data-kind-select]');
  if (kindSelect) {
    const catSelect = $('select[name="category_id"]');
    const groups = $$('[data-kind-fields]');
    const names = JSON.parse(kindSelect.dataset.names);
    const current = () => groups.find((g) => !g.hidden);
    const update = () => {
      const catKind = catSelect?.selectedOptions[0]?.dataset.kind || '';
      const kind = kindSelect.value || catKind || kindSelect.dataset.default;
      const before = current();
      const next = groups.find((g) => g.dataset.kindFields === kind) || groups[0];
      if (before && before !== next) {
        // Values with the same meaning (brand, model, colour…) move to the new type's fields.
        $$('input[data-attr]', before).forEach((i) => {
          const twin = $(`input[data-attr="${i.dataset.attr}"]`, next);
          if (twin && !twin.value && i.value) twin.value = i.value;
        });
      }
      groups.forEach((g) => {
        g.hidden = g !== next;
        $$('input', g).forEach((i) => { i.disabled = g !== next; });
      });
      kindSelect.options[0].textContent = names.same.replace('{type}', names[catKind || kindSelect.dataset.default] || '');
    };
    kindSelect.addEventListener('change', update);
    catSelect?.addEventListener('change', update);
  }

  // ----- Guide: filter the articles as you type -----
  const guideSearch = $('[data-guide-search]');
  if (guideSearch) {
    const articles = $$('article[data-guide-item]');
    guideSearch.addEventListener('input', () => {
      const terms = guideSearch.value.toLowerCase().split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const a of articles) {
        const hit = terms.every((w) => a.dataset.search.includes(w));
        a.hidden = !hit;
        const toc = $(`li[data-guide-item="${a.id}"]`);
        if (toc) toc.hidden = !hit;
        if (hit) shown++;
      }
      $('[data-guide-none]').hidden = shown > 0;
    });
  }

  // ----- Search & AI: opening hours rows, and Cloudflare's own robots.txt rules -----
  const hoursRows = $$('[data-hours-row]');
  const syncHours = (row) => {
    const open = $('[data-hours-state]', row).value === 'open';
    $$('input[type=time]', row).forEach((i) => { i.disabled = !open; });
  };
  hoursRows.forEach((row) => $('[data-hours-state]', row).addEventListener('change', () => syncHours(row)));
  $('[data-hours-copy]')?.addEventListener('click', () => {
    const [mon, ...rest] = hoursRows;
    const state = $('[data-hours-state]', mon).value;
    const times = $$('input[type=time]', mon).map((i) => i.value);
    rest.slice(0, 4).forEach((row) => {
      $('[data-hours-state]', row).value = state;
      $$('input[type=time]', row).forEach((i, n) => { i.value = times[n]; });
      syncHours(row);
    });
  });
  const cfNote = $('[data-cf-robots]');
  if (cfNote) {
    // The store's robots.txt starts with "# <store name>"; Cloudflare's managed setting puts its own lines in front.
    fetch('/robots.txt', { cache: 'no-store' }).then((r) => r.text()).then((txt) => {
      cfNote.hidden = txt.trimStart().startsWith(cfNote.dataset.first) || !/User-agent/i.test(txt);
    }).catch(() => {});
  }

  // ----- Copy buttons (Sales team links) -----
  const copied = (btn, text) => {
    const done = () => {
      const was = btn.textContent;
      btn.textContent = btn.dataset.done || '✓';
      setTimeout(() => { btn.textContent = was; }, 1600);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => {});
    else {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch {}
      ta.parentNode.removeChild(ta);
    }
  };
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-copy], [data-copy-text]');
    if (!btn) return;
    const src = btn.dataset.copyText ?? btn.closest('.copy-row')?.querySelector('[data-copy-source]')?.value;
    if (src) copied(btn, src);
  });
  $$('[data-copy-source]').forEach((i) => i.addEventListener('focus', () => i.select()));

  // Remove ?n= from the address bar so a refresh doesn't repeat the message.
  if (location.search.includes('n=')) {
    const u = new URL(location.href);
    u.searchParams.delete('n');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  }
})();
