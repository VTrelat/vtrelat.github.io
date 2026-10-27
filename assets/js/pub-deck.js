/* ==================== PUBLICATIONS: DECK VIEW ====================
 * Papers held as a hand of cards (first page = card face).
 * Hover lifts cards along the arc, drag/scroll with momentum + magnetic snap,
 * click flips a card to its abstract, filtered-out cards gather in a side pile.
 * Data: #pub-deck-data (site.data.publications) + #pub-deck-thumbs (site.data.paper_thumbs).
 * API (used by main.js): window.pubDeck.show() / hide() / step(dir)
 */
(() => {
  const root = document.getElementById('pub-deck');
  if (!root) return;
  const desc  = root.querySelector('.pub-deck__desc');
  const fan   = root.querySelector('.pub-deck__fan');
  const nav   = document.getElementById('pub-scroll-nav');
  const track = nav?.querySelector('.pub-deck-track__thumb');

  const readJSON = id => { try { return JSON.parse(document.getElementById(id)?.textContent || 'null'); } catch (_) { return null; } };
  const pubs   = readJSON('pub-deck-data') || [];
  const thumbs = readJSON('pub-deck-thumbs') || {};
  if (!pubs.length) return;

  const DESC_H = 152;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const isLocal = u => u && !/^https?:/.test(u);

  pubs.forEach((p, i) => {
    p.id = 'p' + i;
    p.tags = p.tags || [];
    p.year = ((p.venue || '').match(/(19|20)\d{2}/) || [''])[0];
    p.thumb = p.pdf ? thumbs[p.pdf] : null;
    p.jit = ((((i * 13 + 7) % 7) + 7) % 7 - 3) * 0.022;
  });

  /* ---------- markup helpers (reuse the site's .pub-tag / .pub__link styles) ---------- */
  const titleHTML = p => {
    const href = p.url || p.pdf;
    if (!href) return esc(p.title);
    const dl = !p.url && isLocal(p.pdf) ? ' download' : '';
    return `<a href="${esc(href)}"${dl} target="_blank" rel="noopener">${esc(p.title)}</a>`;
  };
  const tagsHTML = p => p.tags.map(t => `<span class="pub-tag pub-tag--${esc(t)}">${esc(cap(t))}</span>`).join('');
  const linksHTML = p =>
    (p.pdf ? `<a href="${esc(p.pdf)}"${isLocal(p.pdf) ? ' download' : ''} target="_blank" rel="noopener" class="pub__link pub__link--pdf"><i class="uil uil-file-alt" aria-hidden="true"></i> PDF</a>` : '') +
    (p.doi ? `<a href="https://doi.org/${esc(p.doi)}" target="_blank" rel="noopener" class="pub__link pub__link--doi"><i class="uil uil-link" aria-hidden="true"></i> DOI</a>` : '') +
    (p.bibtex ? `<a href="${esc(p.bibtex)}" download aria-label="Cite ${esc(p.title)}" class="pub__link pub__link--cite"><i class="uil uil-code" aria-hidden="true"></i> Cite</a>` : '');
  const venueHTML = p => `<p class="pub-deck__venue"><span>${esc(p.venue)}</span>${p.award ? `<span class="pub-deck__award">${esc(p.award)}</span>` : ''}</p>`;

  /* ---------- build DOM ---------- */
  const pile = document.createElement('button');
  pile.type = 'button';
  pile.className = 'pub-deck__pile';
  pile.setAttribute('aria-label', 'Show all publications');
  pile.innerHTML = '<span class="pub-deck__pile-count"></span><span class="pub-deck__pile-all">Show all</span>';
  fan.appendChild(pile);
  const pileCount = pile.querySelector('.pub-deck__pile-count');

  pubs.forEach(p => {
    const el = document.createElement('div');
    el.className = 'pub-deck__card';
    el.setAttribute('role', 'option');
    el.setAttribute('aria-label', p.title);
    const front = p.thumb
      ? `<div class="pub-deck__img" style="background-image:url('${esc(p.thumb)}')"></div>`
      : `<div class="pub-deck__cover"><span class="pub-deck__cover-venue">${esc(p.venue)}</span><span class="pub-deck__cover-title">${esc(p.title)}</span><span class="pub-deck__cover-authors">${esc(p.authors)}</span></div>`;
    el.innerHTML = `<span class="pub-deck__year">${esc(p.year)}</span>
      <div class="pub-deck__inner"><div class="pub-deck__face pub-deck__front">${front}</div><div class="pub-deck__face pub-deck__back"></div></div>`;
    p.el = el;
    p.yearEl = el.querySelector('.pub-deck__year');
    p.innerEl = el.querySelector('.pub-deck__inner');
    p.frontEl = el.querySelector('.pub-deck__front');
    p.backEl = el.querySelector('.pub-deck__back');
    p.coverEl = el.querySelector('.pub-deck__cover');
    el.addEventListener('click', () => { if (p.vi >= 0) cardClick(p.vi); });
    fan.appendChild(el);
  });

  /* ---------- state ---------- */
  const S = {
    filters: [], pos: 0, vel: 0, target: null, hp: 0, amp: 0, ptr: null, drag: null, wheelT: 0,
    ptype: 'mouse', flip: null, flipShown: null, fp: 0, hx: 0, anim: {}, delay: {}, suppress: false,
    shown: false, w: 0, descId: null,
  };
  let visible = [], hidden = [], slotT = {}, G = null;
  const passes = (p, f) => !f.length || p.tags.some(t => f.includes(t));

  const computeSets = () => {
    visible = []; hidden = []; slotT = {};
    pubs.forEach(p => {
      const v = passes(p, S.filters);
      slotT[p.id] = { s: v ? visible.length : (S.anim[p.id]?.s ?? visible.length - 0.5), q: v ? 0 : 1 };
      p.vi = v ? visible.length : -1;
      p.pi = v ? -1 : hidden.length;
      (v ? visible : hidden).push(p);
    });
    visible.forEach((p, i) => {
      p.yearEl.style.display = p.year && (i === 0 || visible[i - 1].year !== p.year) ? '' : 'none';
    });
    hidden.forEach(p => { p.yearEl.style.display = 'none'; });
  };

  const geometry = () => {
    const w = S.w, n = visible.length;
    const cardW = Math.round(Math.min(190, Math.max(112, w * 0.2)));
    const cardH = Math.round(cardW * 1.414);
    const originY = Math.round(cardH * 4);
    const R = originY - cardH / 2;
    const spacing = cardW * 0.4;
    const step = Math.asin(Math.min(0.9, spacing / R));
    const narrow = w < 500;
    const ps = narrow ? 0.38 : 0.6, pileW = cardW * ps, pileH = cardH * ps, pileM = narrow ? 4 : 10;
    const pileGap = pileW + pileM + (narrow ? 10 : 28);
    const halfFor = on => Math.max(1, Math.floor(((w - (on ? pileGap : 0)) / 2 - cardW * 0.55) / spacing));
    const pileOn = hidden.length > 0;
    const half = halfFor(pileOn);
    const fits = n <= 2 * half + 1;
    const lift = cardH * 0.075;
    const cardTop = Math.round(DESC_H + lift + 14 + 20);
    const reach = fits ? (n - 1) / 2 : half;
    const maxA = (reach + 0.6) * step;
    const fanH = Math.round(cardTop + cardH + originY * (1 - Math.cos(maxA)) + (cardW / 2) * Math.sin(maxA) + 16);
    const sF = Math.max(1.2, Math.min((fanH - 16) / cardH, (w * 0.9) / cardW, 2.6));
    const tyF = 8 - cardTop - cardH / 2 + (cardH * sF) / 2;
    const pileX = w / 2 - pileW / 2 - pileM;
    const pileY = cardH / 2 + 6 - pileH / 2;
    G = { w, n, cardW, cardH, R, spacing, step, ps, pileW, pileH, pileGap, halfFor, pileOn, half, fits, lift,
          cardTop, fanH, sF, tyF, pileX, pileY, hxT: pileOn ? -pileGap / 2 : 0, pivotY: cardTop + originY };
  };

  const applySizes = () => {
    const g = G;
    fan.style.height = g.fanH + 'px';
    fan.classList.toggle('is-grab', !g.fits);
    pubs.forEach(p => {
      const s = p.el.style;
      s.width = g.cardW + 'px'; s.height = g.cardH + 'px';
      s.top = g.cardTop + 'px'; s.marginLeft = (-g.cardW / 2) + 'px';
      if (p.coverEl) p.coverEl.style.fontSize = Math.max(7, g.cardW * 0.062).toFixed(1) + 'px';
    });
    pile.style.left = `calc(50% + ${Math.round(g.pileX - g.pileW / 2 - 6)}px)`;
    pile.style.top = Math.round(g.cardTop + g.cardH / 2 + g.pileY - g.pileH / 2 - 30) + 'px';
    pile.style.width = Math.round(g.pileW + 12) + 'px';
    pile.style.height = Math.round(g.pileH + 40) + 'px';
    pileCount.textContent = hidden.length + ' hidden';
    pile.style.pointerEvents = g.pileOn ? 'auto' : 'none';
    if (nav) nav.classList.toggle('is-static', g.fits);
    if (S.flipShown != null) buildBack(pubs.find(p => p.id === S.flipShown));
  };

  /* ---------- animation loop (runs only while something moves) ---------- */
  let raf = 0;
  const kick = () => { if (!raf && S.shown) raf = requestAnimationFrame(loop); };
  const loop = () => { raf = 0; const moving = tick(); render(); if (moving) kick(); };

  const tick = () => {
    const g = G; if (!g) return false;
    const now = performance.now();
    const n = visible.length, max = Math.max(0, n - 1);
    let moving = false;

    // Momentum → magnetic snap to the nearest card
    if (g.fits) {
      const d = (n - 1) / 2 - S.pos;
      if (Math.abs(d) > 0.001) { S.pos += d * 0.16; moving = true; } else S.pos = (n - 1) / 2;
      S.vel = 0; S.target = null;
    } else if (S.drag?.moved) {
      moving = true;
    } else if (S.target != null) {
      S.pos += (S.target - S.pos) * 0.16; moving = true;
      if (Math.abs(S.target - S.pos) < 0.001) { S.pos = S.target; S.target = null; }
    } else if (Math.abs(S.vel) > 0.004) {
      S.pos += S.vel; S.vel *= 0.93; moving = true;
      if (S.pos < 0 || S.pos > max) S.vel *= 0.6;
    } else if (now - S.wheelT > 140) {
      const snap = clamp(Math.round(S.pos), 0, max), d = snap - S.pos;
      if (Math.abs(d) > 0.001) { S.pos += d * 0.14; moving = true; } else S.pos = snap;
      S.vel = 0;
    } else moving = true;

    // Pointer proximity along the arc
    const flipping = S.flip != null;
    if (S.ptr && !flipping) {
      const th = Math.atan2(S.ptr.x - S.hx, g.pivotY - S.ptr.y);
      const want = S.pos + th / g.step, d = want - S.hp;
      if (Math.abs(d) > 0.002) { S.hp += d * 0.3; moving = true; } else S.hp = want;
      if (1 - S.amp > 0.002) { S.amp += (1 - S.amp) * 0.18; moving = true; } else S.amp = 1;
    } else if (S.amp > 0.002) { S.amp *= 0.85; moving = true; } else S.amp = 0;

    // Flip progress
    const ft = flipping ? 1 : 0, df = ft - S.fp;
    if (Math.abs(df) > 0.002) { S.fp += df * 0.13; moving = true; }
    else {
      S.fp = ft;
      if (!flipping && S.flipShown != null) {
        const p = pubs.find(q => q.id === S.flipShown);
        if (p) p.backEl.innerHTML = '';
        S.flipShown = null;
      }
    }

    // Cards travelling between hand and pile (staggered)
    for (const p of pubs) {
      const t = slotT[p.id];
      const a = S.anim[p.id] || (S.anim[p.id] = { s: t.s, q: t.q });
      if ((S.delay[p.id] || 0) > now) { moving = true; continue; }
      if (t.q === 0 && a.q > 0.6) a.s = t.s;
      const ds = t.s - a.s, dq = t.q - a.q;
      if (Math.abs(ds) > 0.001) { a.s += ds * 0.16; moving = true; } else a.s = t.s;
      if (Math.abs(dq) > 0.002) { a.q += dq * 0.12; moving = true; } else a.q = t.q;
    }
    const dhx = g.hxT - S.hx;
    if (Math.abs(dhx) > 0.3) { S.hx += dhx * 0.14; moving = true; } else S.hx = g.hxT;
    return moving;
  };

  const render = () => {
    const g = G; if (!g) return;
    const hovering = S.amp > 0.02;
    const near = Math.round(S.hp);
    // Hand cards fade by their rotated outer edge, so nothing slides over the pile or past the edges
    const xr = g.pileOn ? g.pileX - g.pileW / 2 - 6 : g.w / 2 + g.cardW * 0.15;
    const xl = -g.w / 2 - g.cardW * 0.15, fw = 18;
    const pileAmt = g.pileGap ? Math.min(1, Math.abs(S.hx) / (g.pileGap / 2)) : 0;

    pubs.forEach(p => {
      const a = S.anim[p.id] || slotT[p.id];
      const sl = a.s, e = a.q, r = p.pi >= 0 ? p.pi : hidden.length;
      const k = sl - S.pos, dh = sl - S.hp;
      const prox = p.vi >= 0 ? S.amp * (1 - e) * Math.exp(-(dh * dh) / 0.5) : 0;
      const part = S.amp * 0.3 * Math.tanh(dh / 1.1);
      let th = (k + part) * g.step;
      let tx = S.hx + g.R * Math.sin(th), ty = g.R * (1 - Math.cos(th));
      const ext = (g.cardW / 2) * Math.cos(th) + (g.cardH / 2) * Math.abs(Math.sin(th));
      const handOp = clamp(Math.min((xr - (tx + ext)) / fw, ((tx - ext) - xl) / fw), 0, 1);
      let up = g.lift * prox, sc = 1 + 0.015 * prox, flipDeg = 0;
      if (e > 0) {
        tx = tx * (1 - e) + g.pileX * e;
        ty = ty * (1 - e) + (g.pileY - r * 0.7) * e - Math.sin(Math.PI * e) * g.cardH * 0.18;
        th = th * (1 - e) + p.jit * e;
        sc = sc * (1 - e) + g.ps * e;
      }
      let op = e > 0 ? handOp * (1 - e) + e : handOp;
      const isFlip = S.flipShown === p.id;
      if (isFlip) {
        const f = S.fp;
        th *= 1 - f; tx *= 1 - f; ty = ty * (1 - f) + g.tyF * f; up *= 1 - f; sc = sc * (1 - f) + g.sF * f; flipDeg = 180 * f;
        op = Math.max(op, f);
      } else if (S.flipShown != null) op *= 1 - 0.6 * S.fp;
      const isNear = hovering && p.vi === near;
      const z = isFlip ? 500 : isNear ? 300 : e > 0.02 && e < 0.98 ? 450 + r : e >= 0.98 ? 20 + r : Math.max(80, Math.round(100 + sl * 2));

      const s = p.el.style;
      s.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) rotate(${th.toFixed(4)}rad) translateY(${(-up).toFixed(1)}px) scale(${sc.toFixed(4)})`;
      s.opacity = op.toFixed(3);
      s.zIndex = z;
      s.pointerEvents = op < 0.2 || e > 0.5 ? 'none' : 'auto';
      p.innerEl.style.transform = flipDeg ? `rotateY(${flipDeg.toFixed(2)}deg)` : '';
      const shadow = `0 1px 2px rgba(42,32,24,.1), 0 ${(6 + 12 * prox).toFixed(1)}px ${(16 + 20 * prox).toFixed(1)}px rgba(42,32,24,${(0.14 + 0.08 * prox).toFixed(3)})`;
      p.frontEl.style.boxShadow = shadow;
      p.backEl.style.boxShadow = shadow;
      p.yearEl.style.opacity = ((isFlip ? 1 - S.fp : 1) * (1 - e)).toFixed(3);
      p.el.classList.toggle('is-flipped', isFlip);
      p.el.setAttribute('aria-selected', isNear || isFlip ? 'true' : 'false');
    });

    pile.style.opacity = pileAmt.toFixed(3);
    desc.style.opacity = (1 - S.fp).toFixed(3);

    // Description of the hovered (or centred) paper
    const idx = hovering && !S.drag?.moved ? near : Math.round(S.pos);
    const active = visible[clamp(idx, 0, visible.length - 1)];
    const id = active ? active.id : null;
    if (id !== S.descId) {
      S.descId = id;
      desc.innerHTML = active
        ? `${venueHTML(active)}<h3 class="pub-deck__title">${titleHTML(active)}</h3><p class="pub-deck__authors">${esc(active.authors)}</p><div class="pub-deck__chips">${tagsHTML(active)}${linksHTML(active)}</div>`
        : '';
    }

    if (track) {
      const n = visible.length;
      const tw = n ? clamp(((2 * g.half + 1) / n) * 100, 8, 100) : 100;
      const frac = n > 1 ? clamp(S.pos / (n - 1), 0, 1) : 0;
      track.style.width = tw.toFixed(2) + '%';
      track.style.left = (frac * (100 - tw)).toFixed(2) + '%';
    }
  };

  /* ---------- flip ---------- */
  const buildBack = p => {
    if (!p) return;
    const g = G;
    p.backEl.innerHTML = `<div class="pub-deck__backin" style="width:${Math.round(g.cardW * g.sF)}px;height:${Math.round(g.cardH * g.sF)}px;transform:scale(${(1 / g.sF).toFixed(5)});border-radius:${(3 * g.sF).toFixed(1)}px">
      <div class="pub-deck__backhead">${venueHTML(p)}<button type="button" class="pub-deck__close" aria-label="Close"><i class="uil uil-times" aria-hidden="true"></i></button></div>
      <h3 class="pub-deck__title">${titleHTML(p)}</h3>
      <p class="pub-deck__authors">${esc(p.authors)}</p>
      <div class="pub-deck__abstract">${p.abstract ? `<p>${esc(p.abstract)}</p>` : ''}</div>
      <div class="pub-deck__backfoot">${tagsHTML(p)}<span class="pub-deck__spacer"></span>${linksHTML(p)}</div>
    </div>`;
    p.backEl.querySelector('.pub-deck__close').addEventListener('click', e => { e.stopPropagation(); unflip(); });
  };

  const flipTo = i => {
    const p = visible[i]; if (!p) return;
    if (S.flipShown && S.flipShown !== p.id) { const o = pubs.find(q => q.id === S.flipShown); if (o) o.backEl.innerHTML = ''; }
    S.ptr = null;
    if (!G.fits) goTo(i);
    S.flip = S.flipShown = p.id;
    buildBack(p);
    kick();
  };
  const unflip = () => { if (S.flip != null) { S.flip = null; kick(); } };

  const goTo = i => { if (!G || G.fits) return; S.vel = 0; S.target = clamp(i, 0, visible.length - 1); kick(); };
  const current = () => Math.round(S.target ?? S.pos);

  const cardClick = i => {
    if (S.suppress) return;
    if (S.flip === visible[i]?.id) return;
    const centered = G.fits || Math.round(S.pos) === i;
    if (S.ptype === 'touch' && !centered) { goTo(i); return; }
    flipTo(i);
  };

  /* ---------- input ---------- */
  const updatePtr = e => {
    const r = fan.getBoundingClientRect();
    S.ptr = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top };
    kick();
  };

  fan.addEventListener('pointerdown', e => {
    S.ptype = e.pointerType || 'mouse';
    if (e.button !== 0 || S.flip != null) return;
    S.drag = { x: e.clientX, id: e.pointerId, el: e.target, pos0: S.pos, lx: e.clientX, lt: performance.now(), v: 0, moved: false };
    S.vel = 0; S.target = null;
  });
  fan.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch' && S.flip == null) updatePtr(e);
    const d = S.drag, g = G;
    if (!d || !g || g.fits) return;
    const dx = e.clientX - d.x;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      try { d.el.setPointerCapture(d.id); } catch (_) {}
      fan.classList.add('is-dragging');
    }
    if (!d.moved) return;
    const max = visible.length - 1;
    let p = d.pos0 - dx / g.spacing;
    if (p < 0) p /= 3; else if (p > max) p = max + (p - max) / 3;   // rubber band
    S.pos = p;
    const now = performance.now(), dt = Math.max(1, now - d.lt);
    d.v = 0.7 * d.v + 0.3 * (-(e.clientX - d.lx) / g.spacing) * (16 / dt);
    d.lx = e.clientX; d.lt = now;
    kick();
  });
  const endDrag = () => {
    const d = S.drag; S.drag = null;
    if (!d?.moved) return;
    S.vel = clamp(d.v, -0.8, 0.8);
    S.suppress = true; setTimeout(() => { S.suppress = false; }, 50);
    fan.classList.remove('is-dragging');
    kick();
  };
  fan.addEventListener('pointerup', endDrag);
  fan.addEventListener('pointercancel', endDrag);
  fan.addEventListener('pointerleave', () => { S.ptr = null; kick(); });

  fan.addEventListener('wheel', e => {
    const g = G; if (!g) return;
    if (S.flip != null) {
      if (e.target.closest('.pub-deck__card.is-flipped')) return;   // let the abstract scroll
      unflip();
    }
    if (g.fits) return;
    const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const d = horiz ? e.deltaX : e.deltaY;
    const max = visible.length - 1;
    // vertical wheel scrolls the deck, but hands back to the page at either end
    if (!horiz && ((d < 0 && S.pos <= 0.01) || (d > 0 && S.pos >= max - 0.01))) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : 1;
    S.target = null; S.vel = 0;
    S.pos = clamp(S.pos + (d * unit) / (g.spacing * 1.6), -0.35, max + 0.35);
    S.wheelT = performance.now();
    kick();
  }, { passive: false });

  fan.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); unflip(); goTo(current() + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); unflip(); goTo(current() - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); S.flip != null ? unflip() : flipTo(Math.round(S.pos)); }
  });

  document.addEventListener('pointerdown', e => {
    if (S.flip == null || e.target.closest('.pub-deck__card.is-flipped')) return;
    unflip();
    S.suppress = true; setTimeout(() => { S.suppress = false; }, 350);
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') unflip(); });

  /* ---------- filters (main.js dispatches tagfilterchange) ---------- */
  const setFilters = next => {
    if (next.length === S.filters.length && next.every(t => S.filters.includes(t))) return;
    const focus = visible[clamp(Math.round(S.pos), 0, visible.length - 1)];
    const was = new Set(visible.map(p => p.id));
    S.filters = next.slice();
    S.flip = null;
    computeSets();
    if (!S.shown) {   // not on screen: settle instantly
      pubs.forEach(p => { S.anim[p.id] = { ...slotT[p.id] }; });
      return;
    }
    geometry(); applySizes();
    let ni = focus ? visible.findIndex(p => p.id === focus.id) : 0;
    if (ni < 0) { const fi = pubs.indexOf(focus); ni = Math.min(visible.length - 1, visible.filter(p => pubs.indexOf(p) < fi).length); }
    const now = performance.now();
    pubs.filter(p => was.has(p.id) !== (p.vi >= 0)).forEach((p, r) => { S.delay[p.id] = now + Math.min(r, 14) * 38; });
    S.vel = 0;
    S.target = G.fits ? null : Math.max(0, ni);
    kick();
  };
  document.addEventListener('tagfilterchange', e => {
    if (e.detail?.selector === '.pub-filter') setFilters(e.detail.active || []);
  });
  pile.addEventListener('click', () => {
    document.querySelectorAll('.pub-filter.is-active').forEach(b => b.click());
  });

  /* ---------- lifecycle ---------- */
  const relayout = () => {
    const w = fan.clientWidth; if (!w) return;
    S.w = w; geometry(); applySizes(); kick();
  };
  new ResizeObserver(() => { if (S.shown) relayout(); }).observe(root);

  computeSets();
  pubs.forEach(p => { S.anim[p.id] = { ...slotT[p.id] }; });

  window.pubDeck = {
    show() {
      S.shown = true;
      relayout();
      if (G) { S.hx = G.hxT; if (G.fits) S.pos = S.hp = (visible.length - 1) / 2; render(); }
    },
    hide() { S.shown = false; unflip(); if (raf) { cancelAnimationFrame(raf); raf = 0; } },
    step(dir) { unflip(); goTo(current() + dir); },
  };
})();
