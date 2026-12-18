(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  const RASTER_DUR = 1.0;      // detik (waktu rencana) untuk memunculkan isi raster sebuah layer
  const RASTER_GAP = 0.25;

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  // Apakah canvas punya piksel yang tidak transparan?
  function hasPixels(canvas) {
    try {
      const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) return true;
      return false;
    } catch (e) {
      return true; // kalau tidak bisa dibaca, anggap ada isinya
    }
  }

  // Angka acak deterministik 0..1 (supaya replay selalu sama)
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  // Gerak pena manusia: pelan di awal, cepat di tengah, melambat di akhir
  function penEase(t) {
    const s = 0.5 - 0.5 * Math.cos(Math.PI * t);
    return 0.7 * s + 0.3 * t;
  }
  function smooth(t) { return t * t * (3 - 2 * t); }

  function cumulative(points) {
    const cum = [0];
    for (let i = 1; i < points.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    return cum;
  }

  // Ambil potongan stroke sampai fraksi `frac` dari panjang jalurnya.
  // Titik ujung diinterpolasi supaya ujung garis bergerak halus (bukan loncat antar titik).
  function partialStroke(item, frac) {
    const s = item.s;
    const pts = s.points;
    const cum = item.cum;
    const L = item.L;
    if (pts.length < 2 || L <= 0) return { stroke: s, tip: pts[pts.length - 1] };

    const target = clamp(frac, 0, 1) * L;
    let lo = 0, hi = cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= target) lo = mid; else hi = mid - 1;
    }
    const k = lo;
    const out = pts.slice(0, k + 1);
    if (k < pts.length - 1 && target > cum[k]) {
      const a = pts[k], b = pts[k + 1];
      const seg = cum[k + 1] - cum[k];
      const u = seg > 0 ? (target - cum[k]) / seg : 0;
      out.push({
        x: a.x + (b.x - a.x) * u,
        y: a.y + (b.y - a.y) * u,
        p: (a.p ?? 0.65) + ((b.p ?? 0.65) - (a.p ?? 0.65)) * u
      });
    }

    // Taper: jaga bentuk awal garis tetap sama selagi garis memanjang,
    // dan taper ujung baru diterapkan saat garis selesai (seperti pena diangkat).
    const m1 = out.length - 1;
    const N1 = pts.length - 1;
    const partial = Object.assign({}, s, { points: out, taperEnd: 0 });
    if (m1 >= 1 && N1 >= 1) {
      let ts = s.taperStart;
      if (ts === undefined) {
        const b = s.brushOverride || (STUDIO.Brushes && STUDIO.Brushes.getById(s.brushId));
        ts = (b && b.taperStart) || 0;
      }
      if (ts > 0.01) partial.taperStart = ts * N1 / m1;
    }
    return { stroke: partial, tip: out[out.length - 1] };
  }

  function drawStrokeOnLayer(ctx, rl, stroke) {
    const Brushes = STUDIO.Brushes;
    if (rl.alphaLock && !stroke.isEraser) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      Brushes.renderStroke(ctx, stroke, null);
      ctx.restore();
    } else {
      Brushes.renderStroke(ctx, stroke, null);
    }
  }

  // ---- Rencana timelapse: semua layer -> daftar event berurutan ----
  function buildPlan(lm, includeHidden) {
    const w = lm.width, h = lm.height;
    const rls = [];
    const events = [];

    lm.layers.forEach((l, i) => {
      const show = l.visible || includeHidden;
      const rl = {
        src: l, index: i, name: l.name, show,
        opacity: l.opacity ?? 1,
        blend: l.blendMode || 'source-over',
        clipped: !!l.clipped,
        alphaLock: !!l.alphaLock,
        done: show ? makeCanvas(w, h) : null,
        scratch: null,
        content: null,
        fade: 1,
        hasRaster: false,
        strokeCount: 0
      };
      rl.content = rl.done;
      rls.push(rl);
    });

    // 1) Isi raster tiap layer (foto impor, fill, teks, hasil smudge/merge) muncul lebih dulu, dari bawah ke atas
    rls.forEach(rl => {
      if (!rl.show) return;
      if (hasPixels(rl.src.baseCanvas)) {
        rl.hasRaster = true;
        events.push({ kind: 'raster', rl });
      }
    });

    // 2) Semua stroke dari SEMUA layer, urut sesuai waktu dibuat (id). Stroke simetri (id sama) digambar bersamaan.
    const groups = new Map();
    rls.forEach(rl => {
      if (!rl.show) return;
      rl.src.strokes.forEach((s, si) => {
        if (!s || !s.points || !s.points.length) return;
        const id = Number(s.id ?? si) || 0;
        const key = rl.index + ':' + id;
        let g = groups.get(key);
        if (!g) {
          g = { kind: 'stroke', rl, sortId: id, order: groups.size, items: [] };
          groups.set(key, g);
        }
        const cum = cumulative(s.points);
        g.items.push({ s, cum, L: cum[cum.length - 1] });
        rl.strokeCount++;
      });
    });
    const sorted = Array.from(groups.values()).sort((a, b) =>
      (a.sortId - b.sortId) || (a.rl.index - b.rl.index) || (a.order - b.order));
    sorted.forEach(g => events.push(g));

    // 3) Penjadwalan waktu yang terasa manusiawi
    let t = 0;
    let strokesTotal = 0;
    for (const ev of events) {
      if (ev.kind === 'raster') {
        ev.start = t; ev.dur = RASTER_DUR;
        t += ev.dur + RASTER_GAP;
        continue;
      }
      const hs = hash(ev.sortId + 1);
      let gap = 0.05 + 0.16 * hs;                       // pena terangkat sebentar
      if (hash(ev.sortId * 3.7 + 9) > 0.94) gap += 0.45; // sesekali jeda "mikir"
      t += gap;
      const len = Math.max.apply(null, ev.items.map(it => it.L));
      const speed = 520 + 560 * hash(ev.sortId * 1.9 + 4); // px/detik
      ev.dur = len > 0 ? clamp(len / speed, 0.12, 3.2) : 0.1;
      ev.start = t;
      t += ev.dur;
      strokesTotal += ev.items.length;
    }

    // 4) Skala total durasi: tidak terlalu singkat, tidak terlalu panjang (pada 1x)
    const raw = Math.max(0.001, t);
    const target = clamp(raw, 6, 45);
    const f = Math.min(3, target / raw);
    for (const ev of events) { ev.start *= f; ev.dur *= f; }

    return { rls, events, total: raw * f, strokesTotal };
  }

  // ---- Compositor: meniru LayerManager.composite (blend, opacity, clipping) ----
  function compositeAll(lm, plan, ctx, bufs) {
    const w = lm.width, h = lm.height;
    const rls = plan.rls;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = (!lm.bgColor || lm.bgColor === 'transparent') ? '#ffffff' : lm.bgColor;
    ctx.fillRect(0, 0, w, h);

    let i = 0;
    while (i < rls.length) {
      const base = rls[i];
      let j = i + 1;
      while (j < rls.length && rls[j].clipped) j++;

      if (!base.show || !base.content) { i = j; continue; }

      if (j === i + 1) {
        ctx.save();
        ctx.globalAlpha = base.opacity * base.fade;
        ctx.globalCompositeOperation = base.blend;
        ctx.drawImage(base.content, 0, 0);
        ctx.restore();
      } else {
        const g = bufs.group.getContext('2d');
        g.clearRect(0, 0, w, h);
        g.drawImage(base.content, 0, 0);
        for (let k = i + 1; k < j; k++) {
          const cl = rls[k];
          if (!cl.show || !cl.content) continue;
          const c = bufs.clip.getContext('2d');
          c.clearRect(0, 0, w, h);
          c.drawImage(cl.content, 0, 0);
          c.save();
          c.globalCompositeOperation = 'destination-in';
          c.drawImage(base.content, 0, 0);
          c.restore();
          g.save();
          g.globalAlpha = cl.opacity * cl.fade;
          g.globalCompositeOperation = cl.blend;
          g.drawImage(bufs.clip, 0, 0);
          g.restore();
        }
        ctx.save();
        ctx.globalAlpha = base.opacity * base.fade;
        ctx.globalCompositeOperation = base.blend;
        ctx.drawImage(bufs.group, 0, 0);
        ctx.restore();
      }
      i = j;
    }
  }

  function drawPenTip(ctx, w, tip, color, isEraser) {
    if (!tip) return;
    const r = clamp(w / 130, 4, 14);
    const lw = Math.max(1.5, r / 4);
    ctx.save();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, r, 0, Math.PI * 2);
    ctx.fillStyle = isEraser ? 'rgba(255,255,255,0.9)' : (color || '#111');
    ctx.globalAlpha = 0.9;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, r + lw * 0.9, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.stroke();
    ctx.restore();
  }

  function create(cfg) {
    const canvas = cfg.canvas;
    let raf = null;
    let plan = null;
    let bufs = null;
    let T = 0;
    let last = 0;
    let paused = false;
    let cursor = 0;
    let doneStrokes = 0;
    let finished = false;

    function setLabels() {
      const e = cfg.els || {};
      if (e.label && plan) e.label.textContent = `${doneStrokes} / ${plan.strokesTotal} stroke`;
      if (e.progress && plan) e.progress.value = plan.total > 0 ? Math.min(1, T / plan.total) : 1;
    }

    function describeLayers() {
      const e = cfg.els || {};
      const rls = plan.rls;
      const shown = rls.filter(r => r.show);
      if (e.layers) {
        const hiddenSkipped = rls.length - shown.length;
        e.layers.textContent = `Layer terdeteksi: ${rls.length}` +
          ` · diputar: ${shown.length}` +
          (hiddenSkipped ? ` · ${hiddenSkipped} tersembunyi dilewati` : '');
      }
      if (e.layerList) {
        e.layerList.textContent = '';
        rls.forEach(rl => {
          const chip = document.createElement('span');
          chip.className = 'tl-chip' + (rl.show ? '' : ' off');
          const parts = [];
          if (rl.hasRaster) parts.push('raster');
          if (rl.strokeCount) parts.push(rl.strokeCount + ' stroke');
          if (!parts.length) parts.push(rl.show ? 'kosong' : 'tersembunyi');
          chip.textContent = `${rl.name} · ${parts.join(' + ')}`;
          e.layerList.appendChild(chip);
        });
      }
    }

    function stop() {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
    }

    function start() {
      stop();
      const lm = cfg.getLayerManager();
      canvas.width = lm.width;
      canvas.height = lm.height;
      bufs = { group: makeCanvas(lm.width, lm.height), clip: makeCanvas(lm.width, lm.height) };
      plan = buildPlan(lm, !!(cfg.includeHidden && cfg.includeHidden()));
      T = 0; cursor = 0; doneStrokes = 0; paused = false; finished = false;
      last = performance.now();
      if (cfg.els && cfg.els.pause) cfg.els.pause.textContent = 'Jeda';
      describeLayers();
      compositeAll(lm, plan, canvas.getContext('2d'), bufs);
      setLabels();
      if (!plan.events.length) {
        if (cfg.els && cfg.els.label) cfg.els.label.textContent = 'Belum ada gambar untuk diputar';
        finished = true;
        return;
      }
      raf = requestAnimationFrame(loop);
    }

    function beginEvent(ev) {
      ev.started = true;
      if (ev.kind === 'raster') {
        ev.rl.done.getContext('2d').drawImage(ev.rl.src.baseCanvas, 0, 0);
        ev.rl.content = ev.rl.done;
        ev.rl.fade = 0;
      }
    }

    function finishEvent(ev) {
      if (ev.kind === 'raster') {
        ev.rl.fade = 1;
      } else {
        const ctx = ev.rl.done.getContext('2d');
        for (const it of ev.items) drawStrokeOnLayer(ctx, ev.rl, it.s);
        ev.rl.content = ev.rl.done;
        doneStrokes += ev.items.length;
      }
    }

    function loop(now) {
      raf = null;
      if (cfg.isOpen && !cfg.isOpen()) return; // modal ditutup
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;

      if (!paused && !finished) {
        T += dt * (cfg.getSpeed ? cfg.getSpeed() : 1);

        let active = null;
        let tip = null, tipStroke = null;
        while (cursor < plan.events.length) {
          const ev = plan.events[cursor];
          if (T < ev.start) break;
          if (!ev.started) beginEvent(ev);
          if (T >= ev.start + ev.dur) { finishEvent(ev); cursor++; continue; }
          active = ev;
          break;
        }

        if (active) {
          const p = clamp((T - active.start) / active.dur, 0, 1);
          if (active.kind === 'raster') {
            active.rl.fade = smooth(p);
          } else {
            const rl = active.rl;
            if (!rl.scratch) rl.scratch = makeCanvas(canvas.width, canvas.height);
            const sctx = rl.scratch.getContext('2d');
            sctx.clearRect(0, 0, canvas.width, canvas.height);
            sctx.drawImage(rl.done, 0, 0);
            const e = penEase(p);
            active.items.forEach((it, idx) => {
              const part = partialStroke(it, e);
              drawStrokeOnLayer(sctx, rl, part.stroke);
              if (idx === 0) { tip = part.tip; tipStroke = it.s; }
            });
            rl.content = rl.scratch;
          }
        }

        if (cursor >= plan.events.length) { finished = true; T = plan.total; }

        const lm = cfg.getLayerManager();
        const ctx = canvas.getContext('2d');
        compositeAll(lm, plan, ctx, bufs);
        if (tip && !finished && cfg.showTip && cfg.showTip()) {
          drawPenTip(ctx, canvas.width, tip, tipStroke && tipStroke.color, tipStroke && tipStroke.isEraser);
        }
        setLabels();
      }

      if (!finished) raf = requestAnimationFrame(loop);
    }

    function togglePause() {
      if (!plan) return;
      if (finished) { start(); return; }
      paused = !paused;
      last = performance.now();
      if (cfg.els && cfg.els.pause) cfg.els.pause.textContent = paused ? 'Lanjut' : 'Jeda';
      if (!paused && !raf && !finished) raf = requestAnimationFrame(loop);
    }

    return { start, stop, togglePause };
  }

  STUDIO.Timelapse = { create };
})(window);
