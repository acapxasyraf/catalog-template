// The admin tour: highlights one part of the page at a time with a short explanation.
// The steps come from <script id="tour-data"> (see TourData in src/views/admin/layout.tsx).
// The first tour cannot be skipped; a tour taken again from the guide can be left at any time.
(() => {
  const data = (() => { try { return JSON.parse(document.getElementById('tour-data')?.textContent || 'null'); } catch { return null; } })();
  if (!data || !data.steps?.length) return;
  const { steps, labels: L, mandatory } = data;
  const norm = (p) => p.replace(/\/+$/, '') || '/';
  const here = norm(location.pathname);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = Math.max(0, Math.min(steps.length - 1, data.index | 0));
  let target = null;
  let busy = false;
  const fmt = (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));

  const save = (n) =>
    fetch('/admin/guide/progress', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ step: n }),
    }).catch(() => {});

  const post = (action) => {
    const f = document.createElement('form');
    f.method = 'post';
    f.action = action;
    document.body.append(f);
    f.submit();
  };

  // ----- Elements: a dimmed backdrop with a hole over the target, and the card -----
  const root = document.createElement('div');
  root.className = 'tour';
  const blocks = [0, 1, 2, 3].map(() => {
    const b = document.createElement('div');
    b.className = 'tour-block';
    root.append(b);
    return b;
  });
  const spot = document.createElement('div');
  spot.className = 'tour-spot';
  const card = document.createElement('div');
  card.className = 'tour-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'tour-title');
  card.setAttribute('aria-describedby', 'tour-text');
  card.tabIndex = -1;
  root.append(spot, card);
  document.body.append(root);
  document.documentElement.classList.add('touring');
  if (reduced) root.classList.add('is-still');

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const button = (cls, text, fn) => {
    const b = el('button', `btn ${cls}`, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  const visible = (e) => {
    if (!e || !e.getClientRects().length) return false;
    const r = e.getBoundingClientRect();
    const st = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden';
  };
  const find = (st) => {
    for (const sel of st.target || []) {
      for (const e of document.querySelectorAll(sel)) if (visible(e)) return e;
    }
    return null;
  };

  // ----- Moving between steps -----
  function go(n) {
    if (busy || n < 0 || n >= steps.length) return;
    const st = steps[n];
    if (norm(st.page) !== here) {
      busy = true;
      card.classList.add('is-busy');
      save(n).finally(() => { location.href = st.page; });
      return;
    }
    i = n;
    save(n);
    show();
  }
  const finish = () => { busy = true; post('/admin/guide/done'); };
  const exit = () => { busy = true; post(`/admin/guide/exit?back=${encodeURIComponent(location.pathname)}`); };

  // A step on another page (only after a form error, or while taking the tour again): offer to go there.
  function away() {
    target = null;
    card.replaceChildren(
      el('p', 'tour-count', L.tour),
      Object.assign(el('h2', '', L.resume), { id: 'tour-title' }),
      Object.assign(el('p', '', mandatory ? L.required : L.replaying), { id: 'tour-text' }),
      actions([!mandatory && button('btn-ghost', L.exit, exit), button('btn-brand', L.resume, () => go(i))]),
    );
    place();
    focusCard();
  }

  function actions(list) {
    const row = el('div', 'tour-actions');
    row.append(...list.filter(Boolean));
    return row;
  }

  function show() {
    const st = steps[i];
    target = find(st);
    const last = i === steps.length - 1;
    const bar = el('div', 'tour-bar');
    const fill = el('span');
    fill.style.width = `${((i + 1) / steps.length) * 100}%`;
    bar.append(fill);
    const next = last
      ? button('btn-brand', L.finish, finish)
      : button('btn-brand', L.next, () => (st.click && target?.href ? follow() : go(i + 1)));
    card.replaceChildren(
      bar,
      el('p', 'tour-count', fmt(L.step, { n: i + 1, total: steps.length })),
      Object.assign(el('h2', '', st.title), { id: 'tour-title' }),
      Object.assign(el('p', '', st.text), { id: 'tour-text' }),
      actions([
        !mandatory && button('btn-ghost tour-exit', L.exit, exit),
        i > 0 && button('btn-outline', L.back, () => go(i - 1)),
        next,
      ]),
    );
    root.classList.toggle('is-click', !!(st.click && target));
    if (target) {
      const r = target.getBoundingClientRect();
      const fixed = isFixed(target);
      if (!fixed && (r.top < 70 || r.bottom > innerHeight - cardRoom())) {
        const y = scrollY + r.top - (small() ? 76 : Math.max(76, (innerHeight - cardRoom() - r.height) / 2));
        scrollTo({ top: Math.max(0, y), behavior: reduced ? 'auto' : 'smooth' });
      }
    }
    place();
    focusCard();
  }

  // Following a highlighted link: save the next step first, so the next page continues the tour.
  function follow() {
    if (busy) return;
    busy = true;
    card.classList.add('is-busy');
    const href = target.href;
    save(Math.min(i + 1, steps.length - 1)).finally(() => { location.href = href; });
  }
  document.addEventListener('click', (e) => {
    if (!target || !steps[i].click) return;
    if (target.contains(e.target)) { e.preventDefault(); follow(); }
  }, true);

  // ----- Layout -----
  const small = () => innerWidth <= 640;
  const cardRoom = () => (small() ? Math.min(card.offsetHeight || 220, innerHeight * 0.6) + 24 : 0);
  function isFixed(e) {
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const p = getComputedStyle(n).position;
      if (p === 'fixed' || p === 'sticky') return true;
    }
    return false;
  }

  function place() {
    const pad = 6;
    const W = innerWidth, H = innerHeight;
    let hole = null;
    if (target && visible(target)) {
      const r = target.getBoundingClientRect();
      hole = { x: Math.max(0, r.left - pad), y: Math.max(0, r.top - pad), w: Math.min(W, r.width + pad * 2), h: Math.min(H, r.height + pad * 2) };
    }
    if (hole) {
      Object.assign(spot.style, { display: 'block', left: `${hole.x}px`, top: `${hole.y}px`, width: `${hole.w}px`, height: `${hole.h}px` });
      const [t, b, l, r] = blocks;
      Object.assign(t.style, { left: '0', top: '0', width: `${W}px`, height: `${hole.y}px` });
      Object.assign(b.style, { left: '0', top: `${hole.y + hole.h}px`, width: `${W}px`, height: `${Math.max(0, H - hole.y - hole.h)}px` });
      Object.assign(l.style, { left: '0', top: `${hole.y}px`, width: `${hole.x}px`, height: `${hole.h}px` });
      Object.assign(r.style, { left: `${hole.x + hole.w}px`, top: `${hole.y}px`, width: `${Math.max(0, W - hole.x - hole.w)}px`, height: `${hole.h}px` });
      root.classList.remove('is-centered');
    } else {
      spot.style.display = 'none';
      Object.assign(blocks[0].style, { left: '0', top: '0', width: `${W}px`, height: `${H}px` });
      blocks.slice(1).forEach((b) => Object.assign(b.style, { width: '0', height: '0' }));
      root.classList.add('is-centered');
    }

    card.style.left = card.style.top = card.style.bottom = '';
    root.classList.remove('is-top');
    if (!hole) return; // centred by CSS
    if (small()) {
      // A sheet at the bottom, or at the top when the target is in the lower half (the bottom menu).
      root.classList.toggle('is-top', hole.y + hole.h / 2 > H * 0.5);
      return;
    }
    const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
    let x, y;
    if (hole.y + hole.h + gap + ch <= H - 8) { y = hole.y + hole.h + gap; x = hole.x; }
    else if (hole.y - gap - ch >= 8) { y = hole.y - gap - ch; x = hole.x; }
    else if (hole.x + hole.w + gap + cw <= W - 8) { x = hole.x + hole.w + gap; y = hole.y; }
    else if (hole.x - gap - cw >= 8) { x = hole.x - gap - cw; y = hole.y; }
    else { x = W - cw - 16; y = H - ch - 16; }
    card.style.left = `${Math.max(8, Math.min(W - cw - 8, x))}px`;
    card.style.top = `${Math.max(8, Math.min(H - ch - 8, y))}px`;
  }

  let frame = 0;
  const later = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  addEventListener('resize', later);
  addEventListener('scroll', later, { passive: true });
  // Pictures and fonts that load late move things around.
  addEventListener('load', later);
  setTimeout(later, 400);

  // ----- Keyboard: stay inside the card (and the highlighted link on a "tap here" step) -----
  function focusCard() {
    requestAnimationFrame(() => card.focus({ preventScroll: true }));
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !mandatory) { e.preventDefault(); exit(); return; }
    if (e.key !== 'Tab') return;
    const items = [...card.querySelectorAll('button')];
    if (steps[i]?.click && target) items.unshift(target);
    if (!items.length) return;
    const k = items.indexOf(document.activeElement);
    e.preventDefault();
    const n = k < 0 ? (e.shiftKey ? items.length - 1 : 0) : (k + (e.shiftKey ? -1 : 1) + items.length) % items.length;
    items[n].focus();
  });
  document.addEventListener('focusin', (e) => {
    if (!root.contains(e.target) && !(steps[i]?.click && target?.contains(e.target))) focusCard();
  });

  // ----- Start -----
  const start = () => (norm(steps[i].page) === here ? show() : away());
  if (document.readyState === 'complete') start();
  else addEventListener('load', start, { once: true });
})();
