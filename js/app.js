(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});
  const { Brushes, Animator, LayerManager, Filters, Tools, Export, AutoTrace } = STUDIO;

  // --- NUMERIC STEPPER (+/- & DIRECT INPUT) FOR SLIDERS ---
  const rangeSteppers = new Map();

  function getStepDecimals(step) {
    const s = String(step);
    const dot = s.indexOf('.');
    return dot >= 0 ? s.length - dot - 1 : 0;
  }

  function formatStepperValue(val, decimals) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '';
    return decimals > 0 ? Number(n.toFixed(decimals)).toString() : String(Math.round(n));
  }

  function extractStepperUnit(text) {
    const t = String(text || '').trim();
    const m = t.match(/^-?\d+(?:\.\d+)?\s*(.*)$/);
    return m ? m[1].trim() : '';
  }

  function syncRangeStepper(elOrId) {
    const el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
    if (!el) return;
    const entry = rangeSteppers.get(el);
    if (!entry) return;
    if (document.activeElement === entry.input) return;
    entry.input.value = formatStepperValue(el.value, entry.decimals);
  }

  function syncAllRangeSteppers() {
    for (const [el, entry] of rangeSteppers.entries()) {
      if (document.activeElement === entry.input) continue;
      entry.input.value = formatStepperValue(el.value, entry.decimals);
    }
  }

  function attachRangeStepper(rangeEl) {
    if (!rangeEl || rangeSteppers.has(rangeEl) || rangeEl.id === 'cb-pad-size') return;

    let displaySpan = null;
    const sliderGroup = rangeEl.closest('.slider-group');
    const controlRow = rangeEl.closest('.control-row');
    const ctxLabel = rangeEl.closest('#context-bar label');

    if (sliderGroup) {
      displaySpan = sliderGroup.querySelector('.slider-header span:last-child');
    } else if (controlRow) {
      displaySpan = controlRow.querySelector('label > span:last-child');
    } else if (ctxLabel) {
      const next = rangeEl.nextElementSibling;
      if (next && next.tagName === 'SPAN') displaySpan = next;
    }
    if (!displaySpan) return;

    const min = rangeEl.min !== '' ? Number(rangeEl.min) : 0;
    const max = rangeEl.max !== '' ? Number(rangeEl.max) : 100;
    const step = rangeEl.step && rangeEl.step !== 'any' ? Number(rangeEl.step) : 1;
    const decimals = getStepDecimals(step);
    const unit = extractStepperUnit(displaySpan.textContent);

    const wrap = document.createElement('div');
    wrap.className = 'num-stepper';

    const btnMinus = document.createElement('button');
    btnMinus.type = 'button';
    btnMinus.className = 'num-stepper-btn';
    btnMinus.textContent = '−';
    btnMinus.title = 'Kurangi (' + step + (unit ? ' ' + unit : '') + ')';
    btnMinus.setAttribute('aria-label', 'Kurangi nilai');

    const numInp = document.createElement('input');
    numInp.type = 'number';
    numInp.className = 'num-stepper-input' + (min < 0 || decimals > 0 || max >= 1000 ? ' is-wide' : '');
    numInp.min = String(min);
    numInp.max = String(max);
    numInp.step = String(step);
    numInp.value = formatStepperValue(rangeEl.value, decimals);
    numInp.inputMode = decimals > 0 ? 'decimal' : 'numeric';
    numInp.setAttribute('aria-label', 'Ketik nilai secara langsung');

    const btnPlus = document.createElement('button');
    btnPlus.type = 'button';
    btnPlus.className = 'num-stepper-btn';
    btnPlus.textContent = '+';
    btnPlus.title = 'Tambah (' + step + (unit ? ' ' + unit : '') + ')';
    btnPlus.setAttribute('aria-label', 'Tambah nilai');

    wrap.appendChild(btnMinus);
    wrap.appendChild(numInp);
    if (unit) {
      const unitEl = document.createElement('span');
      unitEl.className = 'num-stepper-unit';
      unitEl.textContent = unit;
      wrap.appendChild(unitEl);
    }
    wrap.appendChild(btnPlus);

    // Prevent clicks/taps on stepper from closing popovers or triggering label focus
    wrap.addEventListener('click', e => e.stopPropagation());
    wrap.addEventListener('pointerdown', e => e.stopPropagation());

    displaySpan.classList.add('stepper-legacy-val');
    displaySpan.parentNode.insertBefore(wrap, displaySpan.nextSibling);

    const applyRangeValue = (rawVal, emitChange) => {
      const clamped = Math.max(min, Math.min(max, rawVal));
      const formatted = formatStepperValue(clamped, decimals);
      rangeEl.value = formatted;
      numInp.value = formatted;
      rangeEl.dispatchEvent(new Event('input', { bubbles: true }));
      if (emitChange) rangeEl.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const bindStepButton = (btn, dir) => {
      let holdTimer = 0;
      let repeatTimer = 0;
      const stop = () => {
        clearTimeout(holdTimer);
        clearInterval(repeatTimer);
        holdTimer = 0;
        repeatTimer = 0;
      };
      const doStep = (emitChange) => {
        const cur = Number(rangeEl.value);
        const next = Math.round((cur + dir * step) * Math.pow(10, decimals)) / Math.pow(10, decimals);
        applyRangeValue(next, emitChange);
      };
      btn.addEventListener('pointerdown', e => {
        e.preventDefault();
        e.stopPropagation();
        doStep(false);
        holdTimer = setTimeout(() => {
          repeatTimer = setInterval(() => doStep(false), 65);
        }, 360);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(evt => {
        btn.addEventListener(evt, () => {
          const hadActive = holdTimer || repeatTimer;
          stop();
          if (hadActive) rangeEl.dispatchEvent(new Event('change', { bubbles: true }));
        });
      });
      // Fallback for keyboard activation (Enter/Space on focused button)
      btn.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          doStep(true);
        }
      });
    };

    bindStepButton(btnMinus, -1);
    bindStepButton(btnPlus, 1);

    numInp.addEventListener('input', () => {
      if (numInp.value === '' || numInp.value === '-') return;
      const parsed = Number(numInp.value);
      if (!Number.isFinite(parsed)) return;
      const clamped = Math.max(min, Math.min(max, parsed));
      rangeEl.value = formatStepperValue(clamped, decimals);
      rangeEl.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const commitTyped = () => {
      const parsed = Number(numInp.value);
      if (numInp.value === '' || !Number.isFinite(parsed)) {
        numInp.value = formatStepperValue(rangeEl.value, decimals);
        return;
      }
      applyRangeValue(parsed, true);
    };

    numInp.addEventListener('change', commitTyped);
    numInp.addEventListener('blur', commitTyped);
    numInp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        numInp.blur();
      } else if (e.key === 'Escape') {
        numInp.value = formatStepperValue(rangeEl.value, decimals);
        numInp.blur();
      }
    });

    rangeEl.addEventListener('input', () => {
      if (document.activeElement !== numInp) {
        numInp.value = formatStepperValue(rangeEl.value, decimals);
      }
    });
    rangeEl.addEventListener('change', () => {
      if (document.activeElement !== numInp) {
        numInp.value = formatStepperValue(rangeEl.value, decimals);
      }
    });

    rangeSteppers.set(rangeEl, { input: numInp, unit, decimals });
  }

  function enhanceRangeSteppers(root = document) {
    root.querySelectorAll('.slider-group input[type="range"], .control-row input[type="range"], #context-bar input[type="range"]').forEach(attachRangeStepper);
  }

  // --- APP STATE ---
  const state = {
    tool: 'brush', // brush, eraser, smudge, fill, eyedropper, lasso, transform, shape, text, hand
    brushId: 'felt-pen',
    brushCat: 'all',
    brushSearch: '',
    color: '#111111',
    hsv: { h: 0, s: 0, v: 7 },
    size: 8,
    opacity: 1,
    eraserSize: 22,
    brushOverrides: {}, // brushId -> { spacing, jitter, hardness }

    stabilizer: 4,
    taperStart: 0.35,
    taperEnd: 0.45,
    velocityPressure: true,

    symmetry: 'none', // none, vertical, horizontal, quad, radial, line
    radialCount: 6,
    showGrid: false,
    viewFlipped: false,
    viewRotDeg: 0,

    // Sub-tool options
    fillTolerance: 18,
    fillExpand: 1,
    fillReferMode: 'all', // 'all' | 'above' | 'active'
    smudgeStrength: 0.65,
    lassoMode: 'lasso', // lasso | rect
    shapeType: 'bubble', // line | rect | circle | star | bubble
    shapeFillMode: 'stroke', // stroke | fill

    // Selection
    selectionMask: null,
    selectionBounds: null,
    selectionShape: null, // { type: 'rect'|'poly', pts }

    // Transform state
    transform: null,

    // Viewport transform
    zoom: 1,
    panX: 0,
    panY: 0,

    // Animation
    anim: Animator.createDefaultState()
  };

  const layerManager = new LayerManager(1200, 1200);
  layerManager.initDefault();

  // Undo / Redo Stacks
  const history = { undo: [], redo: [], max: 30 };

  // DOM References
  const viewportEl = document.getElementById('canvas-viewport');
  const stageEl = document.getElementById('canvas-stage');
  const bgCanvas = document.getElementById('bg-checker-canvas');
  const mainCanvas = document.getElementById('main-display-canvas');
  const overlayCanvas = document.getElementById('overlay-canvas');
  const mainCtx = mainCanvas.getContext('2d');
  const overlayCtx = overlayCanvas.getContext('2d');
  const brushCursorEl = document.getElementById('brush-cursor');
  const loupeEl = document.getElementById('eyedropper-loupe');
  const loupeHexEl = document.getElementById('loupe-hex');

  let needsRender = true;
  let lastAnimTick = performance.now();
  let lastOverlayTick = 0;
  let lastContinuousAnimRender = 0;
  const IS_COARSE_POINTER = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  let strokeSeqCounter = 1;

  // --- TOAST ---
  function toast(msg) {
    const box = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  // --- HISTORY SNAPSHOTS ---
  // Snapshot hemat memori (copy-on-write): kanvas base sebuah layer hanya disalin bila isinya
  // berubah sejak snapshot sebelumnya (dilacak lewat layer.baseVer). Daftar goresan disalin
  // dangkal (objek goresan baru, array `points` dipakai bersama karena tidak pernah diubah).
  function cloneStrokesShallow(strokes) {
    const out = new Array(strokes.length);
    for (let i = 0; i < strokes.length; i++) out[i] = Object.assign({}, strokes[i]);
    return out;
  }

  function sameStrokes(a, b) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i];
      if (x.points !== y.points || x.id !== y.id || x.animTagged !== y.animTagged) return false;
    }
    return true;
  }

  function captureSnapshot() {
    return {
      activeIndex: layerManager.activeIndex,
      layers: layerManager.layers.map(l => {
        let base = l._snapBase;
        if (!base || l._snapBaseVer !== l.baseVer) {
          base = document.createElement('canvas');
          base.width = layerManager.width;
          base.height = layerManager.height;
          base.getContext('2d').drawImage(l.baseCanvas, 0, 0);
          l._snapBase = base;
          l._snapBaseVer = l.baseVer;
        }
        return {
          id: l.id,
          cache: null,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          blendMode: l.blendMode,
          clipped: l.clipped,
          alphaLock: l.alphaLock,
          animMode: l.animMode,
          baseCanvas: base,
          strokes: cloneStrokesShallow(l.strokes)
        };
      })
    };
  }

  // Salinan cache render layer disimpan pada snapshot terbaru saja (batas memori), sehingga undo/redo
  // cukup menempel gambar yang sudah jadi, tanpa menggambar ulang ratusan goresan.
  const SNAP_CACHE_KEEP = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ? 5 : 10;
  let lastHistoryOpEnd = 0;

  function attachLayerCache(snap, layer) {
    const item = snap.layers.find(it => it.id === layer.id);
    if (!item || item.cache) return;
    // Hanya valid bila layer persis sama dengan isi snapshot
    if (layer._snapBase !== item.baseCanvas || layer._snapBaseVer !== layer.baseVer) return;
    if (!sameStrokes(layer.strokes, item.strokes)) return;
    layerManager.ensureStaticCache(layer);
    if (layer.cacheDirty || layer.cachedStrokeCount !== item.strokes.length) return;
    let sc = layer._snapCache;
    if (!sc || sc.rev !== layer.cacheRev) {
      const c = document.createElement('canvas');
      c.width = layerManager.width;
      c.height = layerManager.height;
      c.getContext('2d').drawImage(layer.cacheCanvas, 0, 0);
      sc = layer._snapCache = { canvas: c, rev: layer.cacheRev };
    }
    item.cache = sc.canvas;
  }

  function attachAllCaches(snap) {
    for (const l of layerManager.layers) attachLayerCache(snap, l);
  }

  function trimSnapshotCaches() {
    for (const stack of [history.undo, history.redo]) {
      for (let i = 0; i < stack.length - SNAP_CACHE_KEEP; i++) {
        for (const it of stack[i].layers) it.cache = null;
      }
    }
  }

  function restoreSnapshot(snap) {
    const live = new Map(layerManager.layers.map(l => [l.id, l]));
    layerManager.layers = snap.layers.map(item => {
      let l = live.get(item.id);
      let baseSame = false, strokesSame = false;
      if (l) {
        live.delete(item.id);
        baseSame = l._snapBase === item.baseCanvas && l._snapBaseVer === l.baseVer;
        strokesSame = sameStrokes(l.strokes, item.strokes);
      } else {
        l = layerManager.createLayer(item.name);
        l.id = item.id;
      }
      const alphaChanged = l.alphaLock !== item.alphaLock;
      const animChanged = l.animMode !== item.animMode;
      l.name = item.name;
      l.visible = item.visible;
      l.opacity = item.opacity;
      l.blendMode = item.blendMode;
      l.clipped = item.clipped;
      l.alphaLock = item.alphaLock;
      l.animMode = item.animMode;
      if (!baseSame) {
        const bCtx = l.baseCanvas.getContext('2d');
        bCtx.clearRect(0, 0, l.baseCanvas.width, l.baseCanvas.height);
        bCtx.drawImage(item.baseCanvas, 0, 0);
        l._snapBase = item.baseCanvas;
        l._snapBaseVer = l.baseVer;
      }
      if (!strokesSame) l.strokes = cloneStrokesShallow(item.strokes);
      // Cache layer yang tidak berubah dipertahankan -> undo tidak merender ulang semua layer
      if (!baseSame || !strokesSame || alphaChanged) {
        if (item.cache) {
          // Ada salinan hasil render dari snapshot: tempel langsung (instan)
          const cctx = l.cacheCanvas.getContext('2d');
          cctx.clearRect(0, 0, l.cacheCanvas.width, l.cacheCanvas.height);
          cctx.drawImage(item.cache, 0, 0);
          l.cacheDirty = false;
          l.cachedStrokeCount = l.strokes.length;
          l.cacheRev++;
          l.animFrameCache.clear();
          l._snapCache = { canvas: item.cache, rev: l.cacheRev };
        } else {
          layerManager.invalidateLayer(l);
        }
      } else if (animChanged) l.animFrameCache.clear();
      return l;
    });
    layerManager.activeIndex = Math.max(0, Math.min(snap.activeIndex, layerManager.layers.length - 1));
    refreshLayerUI();
    needsRender = true;
  }

  // deferCache=true dipakai goresan kuas: salinan cache diambil saat goresan selesai (sebelum cache berubah)
  function pushUndo(deferCache) {
    const snap = captureSnapshot();
    const al = layerManager.activeLayer;
    if (al) {
      if (deferCache === true) snap.pendingCacheLayerId = al.id;
      else attachLayerCache(snap, al);
    }
    history.undo.push(snap);
    if (history.undo.length > history.max) history.undo.shift();
    history.redo = [];
    trimSnapshotCaches();
    updateHistoryButtons();
  }

  function undo() {
    if (!history.undo.length) return;
    const cur = captureSnapshot();
    attachAllCaches(cur); // supaya redo juga instan
    history.redo.push(cur);
    const snap = history.undo.pop();
    restoreSnapshot(snap);
    trimSnapshotCaches();
    updateHistoryButtons();
    toast('Undo');
    lastHistoryOpEnd = performance.now();
  }

  function redo() {
    if (!history.redo.length) return;
    const cur = captureSnapshot();
    attachAllCaches(cur);
    history.undo.push(cur);
    const snap = history.redo.pop();
    restoreSnapshot(snap);
    trimSnapshotCaches();
    updateHistoryButtons();
    toast('Redo');
    lastHistoryOpEnd = performance.now();
  }

  function updateHistoryButtons() {
    document.getElementById('btn-undo').disabled = history.undo.length === 0;
    document.getElementById('btn-redo').disabled = history.redo.length === 0;
  }

  // --- CANVAS SIZING & VIEWPORT ---
  function initCanvasBuffers() {
    const w = layerManager.width;
    const h = layerManager.height;
    [bgCanvas, mainCanvas, overlayCanvas].forEach(c => {
      c.width = w;
      c.height = h;
    });
    stageEl.style.width = w + 'px';
    stageEl.style.height = h + 'px';

    // Checkerboard for transparent areas
    const bCtx = bgCanvas.getContext('2d');
    const sz = 16;
    for (let y = 0; y < h; y += sz) {
      for (let x = 0; x < w; x += sz) {
        bCtx.fillStyle = ((x / sz + y / sz) % 2 === 0) ? '#d9dde6' : '#f1f3f8';
        bCtx.fillRect(x, y, sz, sz);
      }
    }
    fitCanvasToViewport();
    needsRender = true;
  }

  function fitCanvasToViewport() {
    const rect = viewportEl.getBoundingClientRect();
    const padX = window.innerWidth <= 640 ? 20 : 48;
    const padTop = window.innerWidth <= 640 ? 18 : 24;
    const padBottom = window.innerWidth <= 640 ? 114 : 68;
    const availW = Math.max(80, rect.width - padX);
    const availH = Math.max(80, rect.height - padTop - padBottom);
    const scaleX = availW / layerManager.width;
    const scaleY = availH / layerManager.height;
    state.zoom = Math.max(0.1, Math.min(2.5, Math.min(scaleX, scaleY)));
    state.panX = (rect.width - layerManager.width * state.zoom) / 2;
    state.panY = padTop + (availH - layerManager.height * state.zoom) / 2;
    state.viewRotDeg = 0;
    syncRotateUI();
    applyViewportTransform();
  }

  function syncRotateUI() {
    const deg = Math.round(((state.viewRotDeg % 360) + 540) % 360 - 180);
    const lbl = document.getElementById('lbl-rot');
    const val = document.getElementById('val-view-rot');
    const inp = document.getElementById('inp-view-rot');
    const btn = document.getElementById('btn-rotate-view');
    if (lbl) lbl.textContent = deg + '°';
    if (val) val.textContent = deg + '°';
    if (inp) { inp.value = deg; syncRangeStepper(inp); }
    if (btn) btn.classList.toggle('active', Math.abs(deg) > 0);
  }

  function setViewRotation(deg) {
    state.viewRotDeg = ((deg % 360) + 540) % 360 - 180;
    syncRotateUI();
    applyViewportTransform();
  }

  function applyViewportTransform() {
    const w = layerManager.width;
    const h = layerManager.height;
    const cx = (w * state.zoom) / 2;
    const cy = (h * state.zoom) / 2;
    const sx = state.viewFlipped ? -state.zoom : state.zoom;
    const sy = state.zoom;
    stageEl.style.transform =
      `translate(${state.panX + cx}px, ${state.panY + cy}px) rotate(${state.viewRotDeg}deg) scale(${sx}, ${sy}) translate(${-w / 2}px, ${-h / 2}px)`;
    document.getElementById('lbl-zoom').textContent = Math.round(state.zoom * 100) + '%';
  }

  // Rect viewport dibaca ulang paling sering tiap ~100 ms (atau saat ukuran berubah), bukan tiap pointermove
  let _vpRect = null;
  let _vpRectAt = 0;
  function getViewportRect() {
    const t = performance.now();
    if (!_vpRect || t - _vpRectAt > 100) {
      _vpRect = viewportEl.getBoundingClientRect();
      _vpRectAt = t;
    }
    return _vpRect;
  }
  function invalidateViewportRect() { _vpRect = null; }
  if (window.ResizeObserver) new ResizeObserver(invalidateViewportRect).observe(viewportEl);

  function screenToCanvas(clientX, clientY) {
    const rect = getViewportRect();
    const vx = clientX - rect.left;
    const vy = clientY - rect.top;
    const w = layerManager.width;
    const h = layerManager.height;
    const centerX = state.panX + (w * state.zoom) / 2;
    const centerY = state.panY + (h * state.zoom) / 2;
    const dx = vx - centerX;
    const dy = vy - centerY;
    const rad = (-state.viewRotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const ux = dx * cos - dy * sin;
    const uy = dx * sin + dy * cos;
    const sx = state.viewFlipped ? -state.zoom : state.zoom;
    return {
      x: w / 2 + ux / sx,
      y: h / 2 + uy / state.zoom
    };
  }

  // --- OVERLAY RENDERING (SYMMETRY, GRID, MARCHING ANTS, SHAPE/TRANSFORM) ---
  let overlayPhase = 0;
  function renderOverlay() {
    const w = layerManager.width;
    const h = layerManager.height;
    overlayCtx.clearRect(0, 0, w, h);

    // 1. Grid
    if (state.showGrid) {
      overlayCtx.save();
      overlayCtx.strokeStyle = 'rgba(99, 102, 241, 0.22)';
      overlayCtx.lineWidth = Math.max(1, 1 / state.zoom);
      const step = Math.max(40, Math.round(Math.min(w, h) / 16));
      for (let x = step; x < w; x += step) {
        overlayCtx.beginPath(); overlayCtx.moveTo(x, 0); overlayCtx.lineTo(x, h); overlayCtx.stroke();
      }
      for (let y = step; y < h; y += step) {
        overlayCtx.beginPath(); overlayCtx.moveTo(0, y); overlayCtx.lineTo(w, y); overlayCtx.stroke();
      }
      overlayCtx.restore();
    }

    // 2. Symmetry lines
    if (state.symmetry !== 'none' && state.symmetry !== 'line') {
      overlayCtx.save();
      overlayCtx.strokeStyle = 'rgba(34, 211, 238, 0.72)';
      overlayCtx.lineWidth = Math.max(1.2, 1.5 / state.zoom);
      overlayCtx.setLineDash([8 / state.zoom, 6 / state.zoom]);

      if (state.symmetry === 'vertical' || state.symmetry === 'quad') {
        overlayCtx.beginPath(); overlayCtx.moveTo(w / 2, 0); overlayCtx.lineTo(w / 2, h); overlayCtx.stroke();
      }
      if (state.symmetry === 'horizontal' || state.symmetry === 'quad') {
        overlayCtx.beginPath(); overlayCtx.moveTo(0, h / 2); overlayCtx.lineTo(w, h / 2); overlayCtx.stroke();
      }
      if (state.symmetry === 'radial') {
        const cx = w / 2, cy = h / 2;
        const rad = Math.hypot(w, h);
        for (let k = 0; k < state.radialCount; k++) {
          const a = (k * Math.PI * 2) / state.radialCount;
          overlayCtx.beginPath();
          overlayCtx.moveTo(cx, cy);
          overlayCtx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
          overlayCtx.stroke();
        }
      }
      overlayCtx.restore();
    }

    // 3. Active Lasso polygon preview
    if (pointer.active && state.tool === 'lasso' && pointer.lassoPts.length > 1) {
      overlayCtx.save();
      overlayCtx.strokeStyle = '#22d3ee';
      overlayCtx.lineWidth = 2 / state.zoom;
      overlayCtx.setLineDash([6 / state.zoom, 4 / state.zoom]);
      overlayCtx.beginPath();
      if (state.lassoMode === 'rect') {
        const p0 = pointer.lassoPts[0];
        const p1 = pointer.lassoPts[pointer.lassoPts.length - 1];
        overlayCtx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
      } else {
        pointer.lassoPts.forEach((p, idx) => idx === 0 ? overlayCtx.moveTo(p.x, p.y) : overlayCtx.lineTo(p.x, p.y));
      }
      overlayCtx.stroke();
      overlayCtx.restore();
    }

    // 4. Selection highlight border (marching ants on actual lasso/rect shape)
    if (state.selectionMask && state.selectionBounds) {
      const b = state.selectionBounds;
      const traceSel = () => {
        overlayCtx.beginPath();
        if (state.selectionShape?.type === 'poly' && state.selectionShape.pts.length > 2) {
          state.selectionShape.pts.forEach((p, idx) => idx === 0 ? overlayCtx.moveTo(p.x, p.y) : overlayCtx.lineTo(p.x, p.y));
          overlayCtx.closePath();
        } else if (state.selectionShape?.type === 'rect' && state.selectionShape.pts.length >= 2) {
          const p0 = state.selectionShape.pts[0];
          const p1 = state.selectionShape.pts[state.selectionShape.pts.length - 1];
          overlayCtx.rect(p0.x, p0.y, p1.x - p0.x, p1.y - p0.y);
        } else {
          overlayCtx.rect(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
        }
      };

      overlayCtx.save();
      traceSel();
      overlayCtx.fillStyle = 'rgba(34, 211, 238, 0.09)';
      overlayCtx.fill();
      overlayCtx.strokeStyle = '#ffffff';
      overlayCtx.lineWidth = 2 / state.zoom;
      overlayCtx.setLineDash([8 / state.zoom, 6 / state.zoom]);
      overlayCtx.lineDashOffset = -overlayPhase;
      overlayCtx.stroke();
      overlayCtx.strokeStyle = '#6366f1';
      overlayCtx.lineDashOffset = -overlayPhase + 7 / state.zoom;
      overlayCtx.stroke();
      overlayCtx.restore();
    }

    // 5. Transform preview box
    if (state.transform) {
      const tr = state.transform;
      overlayCtx.save();
      overlayCtx.translate(w / 2 + tr.tx, h / 2 + tr.ty);
      overlayCtx.rotate(tr.rot);
      overlayCtx.scale(tr.scale * (tr.flipH ? -1 : 1), tr.scale * (tr.flipV ? -1 : 1));
      overlayCtx.drawImage(tr.snapshot, -w / 2, -h / 2);
      overlayCtx.strokeStyle = '#22d3ee';
      overlayCtx.lineWidth = 2 / state.zoom / tr.scale;
      overlayCtx.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
      overlayCtx.restore();
    }

    // 6. Shape preview
    if (pointer.active && state.tool === 'shape' && pointer.shapePreview) {
      const sp = pointer.shapePreview;
      if (state.shapeFillMode === 'stroke') {
        const pts = Tools.buildShapePoints(state.shapeType, sp.x0, sp.y0, sp.x1, sp.y1);
        Brushes.renderStroke(overlayCtx, {
          brushId: state.brushId,
          color: state.color,
          size: state.size,
          opacity: state.opacity,
          taperStart: 0,
          taperEnd: 0,
          seed: 55,
          points: pts
        });
      } else {
        overlayCtx.save();
        overlayCtx.fillStyle = state.color;
        overlayCtx.globalAlpha = state.opacity;
        drawFilledShape(overlayCtx, state.shapeType, sp.x0, sp.y0, sp.x1, sp.y1);
        overlayCtx.restore();
      }
    }
  }

  function drawFilledShape(ctx, shapeType, x0, y0, x1, y1) {
    const pts = Tools.buildShapePoints(shapeType, x0, y0, x1, y1);
    if (pts.length < 2) return;
    if (shapeType === 'line') {
      ctx.strokeStyle = state.color;
      ctx.lineWidth = state.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      return;
    }
    ctx.beginPath();
    pts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.fill();
  }

  // --- POINTER DRAWING & TOOLS ---
  const pointer = {
    active: false,
    isPanning: false,
    panStart: { x: 0, y: 0, px: 0, py: 0 },
    lastRaw: null,
    lastSmooth: null,
    lastTime: 0,
    liveStrokes: null,
    lassoPts: [],
    shapePreview: null,
    smudgeBuf: null,
    smudgeLast: null,
    trStart: null
  };

  function getActiveBrushSettings() {
    const base = Brushes.getById(state.brushId);
    const ov = state.brushOverrides[state.brushId] || {};
    return {
      spacing: ov.spacing ?? base.spacing,
      jitter: ov.jitter ?? base.jitter,
      hardness: ov.hardness ?? base.hardness
    };
  }

  function beginStroke(pt, e) {
    pushUndo(true);
    const isEraser = state.tool === 'eraser';
    const bSet = getActiveBrushSettings();
    const pressure = (e.pointerType === 'pen' && e.pressure > 0) ? e.pressure : 0.65;

    const firstPt = { x: pt.x, y: pt.y, p: pressure };
    pointer.lastRaw = firstPt;
    pointer.lastSmooth = firstPt;
    pointer.lastTime = performance.now();

    const baseStroke = {
      id: strokeSeqCounter++,
      brushId: isEraser ? 'felt-pen' : state.brushId,
      isEraser,
      color: state.color,
      size: isEraser ? state.eraserSize : state.size,
      opacity: state.opacity,
      spacing: bSet.spacing,
      jitter: bSet.jitter,
      hardness: bSet.hardness,
      taperStart: isEraser ? 0.1 : state.taperStart,
      taperEnd: isEraser ? 0.1 : state.taperEnd,
      animTagged: state.anim.enabled,
      seed: Math.floor(Math.random() * 99999) + 1,
      points: [firstPt]
    };

    pointer.liveStrokes = Tools.expandSymmetryStrokes(
      baseStroke,
      state.symmetry,
      state.radialCount,
      layerManager.width,
      layerManager.height
    );
    pointer.baseStroke = baseStroke;
    needsRender = true;
  }

  function continueStroke(pt, e) {
    if (!pointer.baseStroke) return;
    const now = performance.now();
    const dt = Math.max(4, now - pointer.lastTime);
    const dist = Math.hypot(pt.x - pointer.lastSmooth.x, pt.y - pointer.lastSmooth.y);
    if (dist < 0.8) return;

    // Stabilizer smoothing (0 = instant, 10 = heavy smooth)
    const alpha = state.stabilizer === 0 ? 1 : Math.max(0.12, 1 - state.stabilizer * 0.082);
    const sx = pointer.lastSmooth.x + (pt.x - pointer.lastSmooth.x) * alpha;
    const sy = pointer.lastSmooth.y + (pt.y - pointer.lastSmooth.y) * alpha;

    // Pressure: real pen or velocity-based simulation
    let pressure = 0.65;
    if (e.pointerType === 'pen' && e.pressure > 0) {
      pressure = e.pressure;
    } else if (state.velocityPressure) {
      const speed = dist / dt; // px per ms
      pressure = Math.max(0.25, Math.min(1.0, 0.95 - speed * 0.25));
      pressure = pointer.lastSmooth.p * 0.6 + pressure * 0.4;
    }

    const nextPt = { x: sx, y: sy, p: pressure };
    pointer.lastSmooth = nextPt;
    pointer.lastTime = now;

    if (state.symmetry === 'line') {
      pointer.baseStroke.points = [pointer.baseStroke.points[0], nextPt];
    } else {
      pointer.baseStroke.points.push(nextPt);
    }

    pointer.liveStrokes = Tools.expandSymmetryStrokes(
      pointer.baseStroke,
      state.symmetry,
      state.radialCount,
      layerManager.width,
      layerManager.height
    );
    needsRender = true;
  }

  function endStroke() {
    if (!pointer.liveStrokes) return;
    const layer = layerManager.activeLayer;

    // Ambil salinan cache layer SEBELUM goresan ini masuk ke cache (untuk undo instan)
    const lastSnap = history.undo[history.undo.length - 1];
    if (lastSnap && lastSnap.pendingCacheLayerId) {
      const pl = layerManager.layers.find(x => x.id === lastSnap.pendingCacheLayerId);
      lastSnap.pendingCacheLayerId = null;
      if (pl) attachLayerCache(lastSnap, pl);
    }

    let appendedOnly = false;

    // If selection mask exists, bake masked stroke into baseCanvas so selection clips cleanly
    if (state.selectionMask) {
      const W = layerManager.width, H = layerManager.height;
      const tmp = getSelectionScratch(W, H);
      const tCtx = tmp.getContext('2d', { willReadFrequently: true });
      tCtx.clearRect(0, 0, W, H);
      for (const s of pointer.liveStrokes) {
        Brushes.renderStroke(tCtx, s, null);
      }
      // Mask bernilai 0 di luar selectionBounds, jadi cukup proses persegi pembatasnya
      const sb = state.selectionBounds;
      const bx = sb ? Math.max(0, Math.floor(sb.minX)) : 0;
      const by = sb ? Math.max(0, Math.floor(sb.minY)) : 0;
      const bw = (sb ? Math.min(W, Math.ceil(sb.maxX)) : W) - bx;
      const bh = (sb ? Math.min(H, Math.ceil(sb.maxY)) : H) - by;
      if (bw > 0 && bh > 0) {
        const img = tCtx.getImageData(bx, by, bw, bh);
        const d = img.data;
        const mask = state.selectionMask;
        for (let y = 0; y < bh; y++) {
          const mRow = (by + y) * W + bx;
          const dRow = y * bw;
          for (let x = 0; x < bw; x++) {
            if (!mask[mRow + x]) d[(dRow + x) * 4 + 3] = 0;
          }
        }
        tCtx.clearRect(0, 0, W, H);
        tCtx.putImageData(img, bx, by);
      } else {
        tCtx.clearRect(0, 0, W, H);
      }

      const bCtx = layer.baseCanvas.getContext('2d');
      bCtx.save();
      if (pointer.baseStroke.isEraser) {
        bCtx.globalCompositeOperation = 'destination-out';
        // Also erase matching selection area from existing strokes by baking first
        layerManager.ensureStaticCache(layer);
        bCtx.clearRect(0, 0, tmp.width, tmp.height);
        bCtx.globalCompositeOperation = 'source-over';
        bCtx.drawImage(layer.cacheCanvas, 0, 0);
        bCtx.globalCompositeOperation = 'destination-out';
        bCtx.drawImage(tmp, 0, 0);
        layer.strokes = [];
      } else {
        if (layer.alphaLock) bCtx.globalCompositeOperation = 'source-atop';
        bCtx.drawImage(tmp, 0, 0);
      }
      bCtx.restore();
    } else {
      for (const s of pointer.liveStrokes) {
        layer.strokes.push(s);
      }
      appendedOnly = true;
    }

    pointer.liveStrokes = null;
    pointer.baseStroke = null;
    // Goresan hanya ditambahkan di akhir -> cache layer cukup ditambah, tidak dibangun ulang
    if (appendedOnly) layerManager.markStrokesAppended(layer);
    else layerManager.invalidateLayer(layer);
    refreshLayerThumb(layerManager.activeIndex);
    needsRender = true;
  }

  let _selScratch = null;
  function getSelectionScratch(w, h) {
    if (!_selScratch || _selScratch.width !== w || _selScratch.height !== h) {
      _selScratch = document.createElement('canvas');
      _selScratch.width = w;
      _selScratch.height = h;
    }
    return _selScratch;
  }

  // Smudge Helper
  function beginSmudge(pt) {
    pushUndo();
    const layer = layerManager.activeLayer;
    layerManager.ensureStaticCache(layer);
    const bCtx = layer.baseCanvas.getContext('2d');
    bCtx.clearRect(0, 0, layerManager.width, layerManager.height);
    bCtx.drawImage(layer.cacheCanvas, 0, 0);
    layer.strokes = [];
    layerManager.invalidateLayer(layer);

    const r = Math.max(4, Math.round(state.size * 0.6));
    pointer.smudgeBuf = document.createElement('canvas');
    pointer.smudgeBuf.width = r * 2;
    pointer.smudgeBuf.height = r * 2;
    sampleSmudge(layer.baseCanvas, pt.x, pt.y, r);
    pointer.smudgeLast = pt;
  }

  function sampleSmudge(srcCanvas, x, y, r) {
    const sCtx = pointer.smudgeBuf.getContext('2d');
    sCtx.clearRect(0, 0, r * 2, r * 2);
    sCtx.save();
    sCtx.beginPath();
    sCtx.arc(r, r, r, 0, Math.PI * 2);
    sCtx.clip();
    sCtx.drawImage(srcCanvas, x - r, y - r, r * 2, r * 2, 0, 0, r * 2, r * 2);
    sCtx.restore();
  }

  function continueSmudge(pt) {
    if (!pointer.smudgeBuf || !pointer.smudgeLast) return;
    const layer = layerManager.activeLayer;
    const bCtx = layer.baseCanvas.getContext('2d');
    const r = pointer.smudgeBuf.width / 2;
    const dist = Math.hypot(pt.x - pointer.smudgeLast.x, pt.y - pointer.smudgeLast.y);
    if (dist < 1) return;

    const steps = Math.max(1, Math.ceil(dist / Math.max(2, r * 0.25)));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const cx = pointer.smudgeLast.x + (pt.x - pointer.smudgeLast.x) * t;
      const cy = pointer.smudgeLast.y + (pt.y - pointer.smudgeLast.y) * t;
      bCtx.save();
      bCtx.globalAlpha = state.smudgeStrength * 0.45;
      if (layer.alphaLock) bCtx.globalCompositeOperation = 'source-atop';
      bCtx.drawImage(pointer.smudgeBuf, cx - r, cy - r);
      bCtx.restore();
      sampleSmudge(layer.baseCanvas, cx, cy, r);
    }
    pointer.smudgeLast = pt;
    layerManager.invalidateLayer(layer);
    needsRender = true;
  }

  // Eyedropper Helper
  function pickColorAt(pt, clientX, clientY) {
    const x = Math.max(0, Math.min(layerManager.width - 1, Math.floor(pt.x)));
    const y = Math.max(0, Math.min(layerManager.height - 1, Math.floor(pt.y)));
    const px = mainCtx.getImageData(x, y, 1, 1).data;
    const hex = '#' + [px[0], px[1], px[2]].map(v => v.toString(16).padStart(2, '0')).join('');
    setColorFromHex(hex);
    if (clientX !== undefined) {
      loupeEl.classList.remove('hidden');
      loupeEl.style.left = clientX + 'px';
      loupeEl.style.top = clientY + 'px';
      loupeEl.style.background = hex;
      loupeHexEl.textContent = hex.toUpperCase();
    }
  }

  // Viewport Pointer Events (with 2-finger pinch-zoom, pan, twist rotation & tap Undo/Redo)
  let spaceHeld = false;
  let altHeld = false;
  let rotateHeld = false;
  const activeTouches = new Map();
  let pinchState = null;
  let touchTapCandidate = null;
  let firstTouchAt = 0;       // kapan jari pertama menyentuh
  let lastPenAt = -1e9;       // aktivitas stylus terakhir (penolakan telapak tangan)
  let lastGestureAt = -1e9;   // gestur undo/redo terakhir (cooldown)
  const TAP_MOVE_LIMIT = 10;  // px maksimum pergeseran tiap jari
  const TAP_LAND_WINDOW = 150; // jari-jari harus mendarat hampir bersamaan (ms)
  const TAP_MAX_DURATION = 300;

  function getPinchMetrics() {
    const pts = Array.from(activeTouches.values());
    const dx = pts[1].x - pts[0].x;
    const dy = pts[1].y - pts[0].y;
    return {
      dist: Math.max(10, Math.hypot(dx, dy)),
      angle: Math.atan2(dy, dx),
      midX: (pts[0].x + pts[1].x) / 2,
      midY: (pts[0].y + pts[1].y) / 2
    };
  }

  // Ketukan 2/3 jari dianggap disengaja hanya bila jari mendarat hampir bersamaan, jari pertama belum
  // sempat menggambar/bergeser, tidak ada stylus aktif (telapak tangan), dan bukan tepat setelah gestur lain.
  function tapLandingLooksIntentional() {
    const now = performance.now();
    if (now - firstTouchAt > TAP_LAND_WINDOW) return false;
    if (now - lastPenAt < 2000) return false;
    if (now - lastGestureAt < 500) return false;
    for (const t of activeTouches.values()) if (t.maxMove >= TAP_MOVE_LIMIT) return false;
    return true;
  }

  function cancelInProgressTool() {
    if (pointer.liveStrokes) {
      pointer.liveStrokes = null;
      pointer.baseStroke = null;
      if (history.undo.length > 0) {
        history.undo.pop();
        updateHistoryButtons();
      }
      needsRender = true;
    }
    pointer.active = false;
    pointer.isPanning = false;
    pointer.isRotating = false;
    pointer.lassoPts = [];
    pointer.shapePreview = null;
    pointer.smudgeBuf = null;
    pointer.smudgeLast = null;
    renderOverlay();
  }

  viewportEl.addEventListener('pointerdown', e => {
    if (e.target.closest('.canvas-top-hud, .bottom-bar, .bottom-quick-popover, .floating-popover')) {
      return;
    }
    closePopovers();

    if (e.pointerType === 'pen') lastPenAt = performance.now();
    if (e.pointerType === 'touch') {
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, maxMove: 0 });
      if (activeTouches.size === 1) firstTouchAt = performance.now();
      if (activeTouches.size === 2) {
        cancelInProgressTool();
        const m = getPinchMetrics();
        const rect = viewportEl.getBoundingClientRect();
        pinchState = {
          dist: m.dist,
          angle: m.angle,
          midX: m.midX - rect.left,
          midY: m.midY - rect.top,
          zoom: state.zoom,
          rotDeg: state.viewRotDeg,
          panCx: state.panX + (layerManager.width * state.zoom) / 2,
          panCy: state.panY + (layerManager.height * state.zoom) / 2,
          moved: false
        };
        touchTapCandidate = { count: 2, startTime: firstTouchAt, moved: false, invalid: !tapLandingLooksIntentional() };
        return;
      }
      if (activeTouches.size === 3) {
        cancelInProgressTool();
        touchTapCandidate = { count: 3, startTime: firstTouchAt, moved: false, invalid: !tapLandingLooksIntentional() };
        return;
      }
      if (activeTouches.size > 3) return;
    }

    if (rotateHeld) {
      pointer.active = true;
      pointer.isRotating = true;
      const rect = viewportEl.getBoundingClientRect();
      const panCx = state.panX + (layerManager.width * state.zoom) / 2;
      const panCy = state.panY + (layerManager.height * state.zoom) / 2;
      pointer.rotStart = {
        startAngle: Math.atan2((e.clientY - rect.top) - panCy, (e.clientX - rect.left) - panCx),
        baseDeg: state.viewRotDeg
      };
      viewportEl.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button === 1 || spaceHeld || state.tool === 'hand') {
      pointer.active = true;
      pointer.isPanning = true;
      pointer.panStart = { x: e.clientX, y: e.clientY, px: state.panX, py: state.panY };
      viewportEl.setPointerCapture(e.pointerId);
      return;
    }

    if (e.button !== 0) return;
    viewportEl.setPointerCapture(e.pointerId);
    const pt = screenToCanvas(e.clientX, e.clientY);

    if (altHeld || state.tool === 'eyedropper') {
      pointer.active = true;
      pickColorAt(pt, e.clientX, e.clientY);
      return;
    }

    if (state.tool === 'transform') {
      if (!state.transform) startTransformMode();
      pointer.active = true;
      pointer.trStart = { x: pt.x, y: pt.y, tx: state.transform.tx, ty: state.transform.ty };
      return;
    }

    if (state.tool === 'fill') {
      pushUndo();
      const ok = Tools.floodFill(layerManager, layerManager.activeLayer, pt.x, pt.y, state.color, {
        tolerance: state.fillTolerance,
        expand: state.fillExpand,
        referMode: state.fillReferMode,
        opacity: state.opacity,
        selectionMask: state.selectionMask
      });
      if (ok) {
        refreshLayerThumb(layerManager.activeIndex);
        needsRender = true;
      }
      return;
    }

    if (state.tool === 'text') {
      pointer.textPos = pt;
      document.getElementById('modal-text').classList.remove('hidden');
      document.getElementById('inp-text-content').focus();
      return;
    }

    if (state.tool === 'lasso') {
      pointer.active = true;
      pointer.lassoPts = [pt];
      return;
    }

    if (state.tool === 'shape') {
      pointer.active = true;
      pointer.shapePreview = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      return;
    }

    if (state.tool === 'smudge') {
      pointer.active = true;
      beginSmudge(pt);
      return;
    }

    // Brush or Eraser
    pointer.active = true;
    beginStroke(pt, e);
  });

  viewportEl.addEventListener('pointermove', e => {
    if (e.pointerType === 'pen') lastPenAt = performance.now();
    if (e.pointerType === 'touch' && activeTouches.has(e.pointerId)) {
      const tch = activeTouches.get(e.pointerId);
      tch.x = e.clientX;
      tch.y = e.clientY;
      tch.maxMove = Math.max(tch.maxMove, Math.hypot(e.clientX - tch.sx, e.clientY - tch.sy));
      if (touchTapCandidate && tch.maxMove >= TAP_MOVE_LIMIT) touchTapCandidate.moved = true;
      if (pinchState && activeTouches.size === 2) {
        const m = getPinchMetrics();
        const rect = viewportEl.getBoundingClientRect();
        const curMidX = m.midX - rect.left;
        const curMidY = m.midY - rect.top;
        if (Math.hypot(curMidX - pinchState.midX, curMidY - pinchState.midY) > 6 || Math.abs(m.dist - pinchState.dist) > 8) {
          pinchState.moved = true;
          if (touchTapCandidate) touchTapCandidate.moved = true;
        }
        const newZoom = Math.max(0.1, Math.min(12, pinchState.zoom * (m.dist / pinchState.dist)));
        const ratio = newZoom / pinchState.zoom;
        let dAng = m.angle - pinchState.angle;
        if (dAng > Math.PI) dAng -= Math.PI * 2;
        if (dAng < -Math.PI) dAng += Math.PI * 2;
        const dDeg = (dAng * 180) / Math.PI;
        state.viewRotDeg = ((pinchState.rotDeg + dDeg + 540) % 360) - 180;
        syncRotateUI();

        const ox = (pinchState.panCx - pinchState.midX) * ratio;
        const oy = (pinchState.panCy - pinchState.midY) * ratio;
        const cos = Math.cos(dAng);
        const sin = Math.sin(dAng);
        const newPanCx = curMidX + (ox * cos - oy * sin);
        const newPanCy = curMidY + (ox * sin + oy * cos);
        state.zoom = newZoom;
        state.panX = newPanCx - (layerManager.width * newZoom) / 2;
        state.panY = newPanCy - (layerManager.height * newZoom) / 2;
        applyViewportTransform();
        return;
      }
    }
    if (e.pointerType !== 'touch') updateBrushCursor(e.clientX, e.clientY);
    if (pinchState || !pointer.active) return;

    if (pointer.isRotating && pointer.rotStart) {
      const rect = viewportEl.getBoundingClientRect();
      const panCx = state.panX + (layerManager.width * state.zoom) / 2;
      const panCy = state.panY + (layerManager.height * state.zoom) / 2;
      const curAng = Math.atan2((e.clientY - rect.top) - panCy, (e.clientX - rect.left) - panCx);
      let dDeg = ((curAng - pointer.rotStart.startAngle) * 180) / Math.PI;
      setViewRotation(pointer.rotStart.baseDeg + dDeg);
      return;
    }

    if (pointer.isPanning) {
      state.panX = pointer.panStart.px + (e.clientX - pointer.panStart.x);
      state.panY = pointer.panStart.py + (e.clientY - pointer.panStart.y);
      applyViewportTransform();
      return;
    }

    const pt = screenToCanvas(e.clientX, e.clientY);

    if (altHeld || state.tool === 'eyedropper') {
      pickColorAt(pt, e.clientX, e.clientY);
      return;
    }

    if (state.tool === 'transform' && pointer.trStart && state.transform) {
      state.transform.tx = pointer.trStart.tx + (pt.x - pointer.trStart.x);
      state.transform.ty = pointer.trStart.ty + (pt.y - pointer.trStart.y);
      renderOverlay();
      return;
    }

    if (state.tool === 'lasso') {
      pointer.lassoPts.push(pt);
      renderOverlay();
      return;
    }

    if (state.tool === 'shape' && pointer.shapePreview) {
      pointer.shapePreview.x1 = pt.x;
      pointer.shapePreview.y1 = pt.y;
      renderOverlay();
      return;
    }

    if (state.tool === 'smudge') {
      continueSmudge(pt);
      return;
    }

    continueStroke(pt, e);
  });

  function handlePointerEnd(e) {
    if (e.pointerType === 'touch') {
      activeTouches.delete(e.pointerId);
      if (e.type === 'pointercancel' && touchTapCandidate) touchTapCandidate.invalid = true; // dibatalkan sistem/palm rejection
      if (activeTouches.size === 0 && touchTapCandidate && !touchTapCandidate.invalid && !touchTapCandidate.moved &&
          (performance.now() - touchTapCandidate.startTime) < TAP_MAX_DURATION && performance.now() - lastGestureAt > 500) {
        lastGestureAt = performance.now();
        if (touchTapCandidate.count === 2) undo();
        else if (touchTapCandidate.count === 3) redo();
        touchTapCandidate = null;
      } else if (activeTouches.size === 0) {
        touchTapCandidate = null;
      }
      if (pinchState) {
        if (activeTouches.size < 2) pinchState = null;
        return;
      }
    }
    if (!pointer.active) return;
    pointer.active = false;
    loupeEl.classList.add('hidden');

    if (pointer.isRotating) {
      pointer.isRotating = false;
      pointer.rotStart = null;
      return;
    }

    if (pointer.isPanning) {
      pointer.isPanning = false;
      return;
    }

    if (state.tool === 'lasso') {
      if (pointer.lassoPts.length > 2) {
        if (state.lassoMode === 'rect') {
          const p0 = pointer.lassoPts[0];
          const p1 = pointer.lassoPts[pointer.lassoPts.length - 1];
          state.selectionMask = Tools.createSelectionMaskFromRect(layerManager.width, layerManager.height, p0.x, p0.y, p1.x, p1.y);
          state.selectionShape = { type: 'rect', pts: [p0, p1] };
        } else {
          state.selectionMask = Tools.createSelectionMaskFromPolygon(layerManager.width, layerManager.height, pointer.lassoPts);
          state.selectionShape = { type: 'poly', pts: pointer.lassoPts.slice() };
        }
        computeSelectionBounds();
        if (!state.selectionMask) state.selectionShape = null;
        document.getElementById('selection-actions').classList.toggle('hidden', !state.selectionMask);
      }
      pointer.lassoPts = [];
      renderOverlay();
      return;
    }

    if (state.tool === 'shape' && pointer.shapePreview) {
      const sp = pointer.shapePreview;
      if (Math.hypot(sp.x1 - sp.x0, sp.y1 - sp.y0) > 3) {
        pushUndo();
        const layer = layerManager.activeLayer;
        let shapeAppendOnly = false;
        if (state.shapeFillMode === 'stroke') {
          shapeAppendOnly = true;
          const pts = Tools.buildShapePoints(state.shapeType, sp.x0, sp.y0, sp.x1, sp.y1);
          const bSet = getActiveBrushSettings();
          layer.strokes.push({
            id: strokeSeqCounter++,
            brushId: state.brushId,
            isEraser: false,
            color: state.color,
            size: state.size,
            opacity: state.opacity,
            spacing: bSet.spacing,
            jitter: bSet.jitter,
            hardness: bSet.hardness,
            taperStart: 0,
            taperEnd: 0,
            animTagged: state.anim.enabled,
            seed: Math.floor(Math.random() * 99999) + 1,
            points: pts
          });
        } else {
          const bCtx = layer.baseCanvas.getContext('2d');
          bCtx.save();
          bCtx.fillStyle = state.color;
          bCtx.globalAlpha = state.opacity;
          if (layer.alphaLock) bCtx.globalCompositeOperation = 'source-atop';
          drawFilledShape(bCtx, state.shapeType, sp.x0, sp.y0, sp.x1, sp.y1);
          bCtx.restore();
        }
        if (shapeAppendOnly) layerManager.markStrokesAppended(layer);
        else layerManager.invalidateLayer(layer);
        refreshLayerThumb(layerManager.activeIndex);
        needsRender = true;
      }
      pointer.shapePreview = null;
      renderOverlay();
      return;
    }

    if (state.tool === 'smudge') {
      pointer.smudgeBuf = null;
      pointer.smudgeLast = null;
      refreshLayerThumb(layerManager.activeIndex);
      return;
    }

    endStroke();
  }

  viewportEl.addEventListener('pointerup', handlePointerEnd);
  viewportEl.addEventListener('pointercancel', handlePointerEnd);

  viewportEl.addEventListener('pointerleave', () => {
    brushCursorEl.classList.add('hidden');
  });

  // Zoom with Mouse Wheel
  viewportEl.addEventListener('wheel', e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    const newZoom = Math.max(0.1, Math.min(12, state.zoom * factor));
    const rect = viewportEl.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const oldPanCx = state.panX + (layerManager.width * state.zoom) / 2;
    const oldPanCy = state.panY + (layerManager.height * state.zoom) / 2;
    const newPanCx = mx - (mx - oldPanCx) * (newZoom / state.zoom);
    const newPanCy = my - (my - oldPanCy) * (newZoom / state.zoom);
    state.zoom = newZoom;
    state.panX = newPanCx - (layerManager.width * newZoom) / 2;
    state.panY = newPanCy - (layerManager.height * newZoom) / 2;
    applyViewportTransform();
    updateBrushCursor(e.clientX, e.clientY);
  }, { passive: false });

  function updateBrushCursor(cx, cy) {
    if (state.tool !== 'brush' && state.tool !== 'eraser' && state.tool !== 'smudge') {
      brushCursorEl.classList.add('hidden');
      return;
    }
    const sz = Math.max(4, (state.tool === 'eraser' ? state.eraserSize : state.size) * state.zoom);
    if (brushCursorEl.classList.contains('hidden')) brushCursorEl.classList.remove('hidden');
    if (!brushCursorEl._posInit) {
      brushCursorEl._posInit = true;
      brushCursorEl.style.left = '0px';
      brushCursorEl.style.top = '0px';
    }
    // Posisi lewat transform (tanpa memicu layout); ukuran hanya diubah bila berbeda
    brushCursorEl.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
    if (brushCursorEl._lastSz !== sz) {
      brushCursorEl._lastSz = sz;
      brushCursorEl.style.width = sz + 'px';
      brushCursorEl.style.height = sz + 'px';
    }
  }

  // --- SELECTION HELPERS ---
  function computeSelectionBounds() {
    if (!state.selectionMask) { state.selectionBounds = null; return; }
    const w = layerManager.width, h = layerManager.height;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (state.selectionMask[y * w + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) {
      state.selectionMask = null;
      state.selectionBounds = null;
    } else {
      state.selectionBounds = { minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
    }
  }

  document.getElementById('sel-deselect').onclick = () => {
    state.selectionMask = null;
    state.selectionBounds = null;
    state.selectionShape = null;
    document.getElementById('selection-actions').classList.add('hidden');
    renderOverlay();
  };

  document.getElementById('sel-invert').onclick = () => {
    if (!state.selectionMask) return;
    for (let i = 0; i < state.selectionMask.length; i++) {
      state.selectionMask[i] = state.selectionMask[i] ? 0 : 1;
    }
    state.selectionShape = null;
    computeSelectionBounds();
    renderOverlay();
    toast('Area seleksi dibalik');
  };

  document.getElementById('sel-clear').onclick = () => {
    if (!state.selectionMask) return;
    pushUndo();
    const layer = layerManager.activeLayer;
    layerManager.ensureStaticCache(layer);
    const bCtx = layer.baseCanvas.getContext('2d');
    bCtx.clearRect(0, 0, layerManager.width, layerManager.height);
    bCtx.drawImage(layer.cacheCanvas, 0, 0);
    layer.strokes = [];
    const img = bCtx.getImageData(0, 0, layerManager.width, layerManager.height);
    for (let i = 0; i < state.selectionMask.length; i++) {
      if (state.selectionMask[i]) img.data[i * 4 + 3] = 0;
    }
    bCtx.putImageData(img, 0, 0);
    layerManager.invalidateLayer(layer);
    refreshLayerThumb(layerManager.activeIndex);
    needsRender = true;
  };

  document.getElementById('sel-fill').onclick = () => {
    if (!state.selectionMask) return;
    pushUndo();
    const layer = layerManager.activeLayer;
    const rgb = Brushes.hexToRgb(state.color);
    const tmp = document.createElement('canvas');
    tmp.width = layerManager.width; tmp.height = layerManager.height;
    const tCtx = tmp.getContext('2d');
    const img = tCtx.createImageData(tmp.width, tmp.height);
    const a = Math.round(state.opacity * 255);
    for (let i = 0; i < state.selectionMask.length; i++) {
      if (state.selectionMask[i]) {
        const p = i * 4;
        img.data[p] = rgb.r; img.data[p + 1] = rgb.g; img.data[p + 2] = rgb.b; img.data[p + 3] = a;
      }
    }
    tCtx.putImageData(img, 0, 0);
    const bCtx = layer.baseCanvas.getContext('2d');
    bCtx.save();
    if (layer.alphaLock) bCtx.globalCompositeOperation = 'source-atop';
    bCtx.drawImage(tmp, 0, 0);
    bCtx.restore();
    layerManager.invalidateLayer(layer);
    refreshLayerThumb(layerManager.activeIndex);
    needsRender = true;
  };

  // --- TRANSFORM TOOL ---
  function startTransformMode() {
    const layer = layerManager.activeLayer;
    layerManager.ensureStaticCache(layer);
    const snap = document.createElement('canvas');
    snap.width = layerManager.width;
    snap.height = layerManager.height;
    snap.getContext('2d').drawImage(layer.cacheCanvas, 0, 0);

    const baseSnap = document.createElement('canvas');
    baseSnap.width = layerManager.width;
    baseSnap.height = layerManager.height;
    baseSnap.getContext('2d').drawImage(layer.baseCanvas, 0, 0);
    const strokesSnap = cloneStrokesShallow(layer.strokes);

    // Temporarily clear layer while showing live transform overlay
    pushUndo();
    layer.baseCanvas.getContext('2d').clearRect(0, 0, layerManager.width, layerManager.height);
    layer.strokes = [];
    layerManager.invalidateLayer(layer);

    state.transform = {
      snapshot: snap,
      baseSnapshot: baseSnap,
      strokesSnapshot: strokesSnap,
      tx: 0, ty: 0, scale: 1, rot: 0, flipH: false, flipV: false
    };
    document.getElementById('transform-actions').classList.remove('hidden');
    updateContextBar();
    needsRender = true;
    renderOverlay();
  }

  function transformAffinePoint(px, py, w, h, tr) {
    const cx = w / 2, cy = h / 2;
    let x = (px - cx) * tr.scale * (tr.flipH ? -1 : 1);
    let y = (py - cy) * tr.scale * (tr.flipV ? -1 : 1);
    const cos = Math.cos(tr.rot), sin = Math.sin(tr.rot);
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    return { x: rx + cx + tr.tx, y: ry + cy + tr.ty };
  }

  function commitTransform(apply) {
    if (!state.transform) return;
    const tr = state.transform;
    const w = layerManager.width, h = layerManager.height;
    if (apply) {
      const layer = layerManager.activeLayer;
      const bCtx = layer.baseCanvas.getContext('2d');
      bCtx.save();
      bCtx.translate(w / 2 + tr.tx, h / 2 + tr.ty);
      bCtx.rotate(tr.rot);
      bCtx.scale(tr.scale * (tr.flipH ? -1 : 1), tr.scale * (tr.flipV ? -1 : 1));
      bCtx.drawImage(tr.baseSnapshot, -w / 2, -h / 2);
      bCtx.restore();

      layer.strokes = tr.strokesSnapshot.map(s => ({
        ...s,
        size: Math.max(0.5, s.size * tr.scale),
        points: s.points.map(pt => {
          const np = transformAffinePoint(pt.x, pt.y, w, h, tr);
          return { x: np.x, y: np.y, p: pt.p };
        })
      }));

      layerManager.invalidateLayer(layer);
      refreshLayerThumb(layerManager.activeIndex);
      toast('Transform diterapkan');
    } else {
      undo();
    }
    state.transform = null;
    document.getElementById('transform-actions').classList.add('hidden');
    needsRender = true;
    renderOverlay();
  }

  document.getElementById('tr-flip-h').onclick = () => { if (state.transform) { state.transform.flipH = !state.transform.flipH; renderOverlay(); } };
  document.getElementById('tr-flip-v').onclick = () => { if (state.transform) { state.transform.flipV = !state.transform.flipV; renderOverlay(); } };
  document.getElementById('tr-rot-90').onclick = () => { if (state.transform) { state.transform.rot += Math.PI / 2; updateContextBar(); renderOverlay(); } };
  document.getElementById('tr-reset').onclick = () => {
    if (!state.transform) return;
    Object.assign(state.transform, { tx: 0, ty: 0, scale: 1, rot: 0, flipH: false, flipV: false });
    updateContextBar();
    renderOverlay();
  };
  document.getElementById('tr-apply').onclick = () => commitTransform(true);
  document.getElementById('tr-cancel').onclick = () => commitTransform(false);

  // --- CONTEXT BAR ---
  function updateContextBar() {
    const bar = document.getElementById('context-bar');
    bar.innerHTML = '';
    if (state.tool === 'fill') {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <label>Toleransi <input id="ctx-tol" type="range" min="0" max="100" value="${state.fillTolerance}"> <span id="ctx-tol-v">${state.fillTolerance}</span></label>
        <label>Ekspansi <input id="ctx-exp" type="range" min="0" max="3" value="${state.fillExpand}"> <span id="ctx-exp-v">${state.fillExpand}px</span></label>
        <label>Refer:
          <select id="ctx-refer-mode">
            <option value="all" ${state.fillReferMode === 'all' ? 'selected' : ''}>Semua Layer</option>
            <option value="above" ${state.fillReferMode === 'above' ? 'selected' : ''}>Layer Aktif + Atas</option>
            <option value="active" ${state.fillReferMode === 'active' ? 'selected' : ''}>Layer Aktif Saja</option>
          </select>
        </label>
      `;
      bar.querySelector('#ctx-tol').oninput = e => { state.fillTolerance = +e.target.value; bar.querySelector('#ctx-tol-v').textContent = state.fillTolerance; };
      bar.querySelector('#ctx-exp').oninput = e => { state.fillExpand = +e.target.value; bar.querySelector('#ctx-exp-v').textContent = state.fillExpand + 'px'; };
      bar.querySelector('#ctx-refer-mode').onchange = e => { state.fillReferMode = e.target.value; };
    } else if (state.tool === 'smudge') {
      bar.classList.remove('hidden');
      bar.innerHTML = `<label>Kekuatan Smudge <input id="ctx-smudge" type="range" min="10" max="100" value="${Math.round(state.smudgeStrength * 100)}"> <span>${Math.round(state.smudgeStrength * 100)}%</span></label>`;
      bar.querySelector('#ctx-smudge').oninput = e => { state.smudgeStrength = +e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; };
    } else if (state.tool === 'lasso') {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <button class="ctx-pill ${state.lassoMode === 'lasso' ? 'active' : ''}" data-lm="lasso">Lasso Bebas</button>
        <button class="ctx-pill ${state.lassoMode === 'rect' ? 'active' : ''}" data-lm="rect">Kotak</button>
      `;
      bar.querySelectorAll('[data-lm]').forEach(b => b.onclick = () => { state.lassoMode = b.dataset.lm; updateContextBar(); });
    } else if (state.tool === 'shape') {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <select id="ctx-shape">
          <option value="line" ${state.shapeType === 'line' ? 'selected' : ''}>Garis Lurus</option>
          <option value="rect" ${state.shapeType === 'rect' ? 'selected' : ''}>Kotak</option>
          <option value="circle" ${state.shapeType === 'circle' ? 'selected' : ''}>Lingkaran</option>
          <option value="star" ${state.shapeType === 'star' ? 'selected' : ''}>Bintang</option>
          <option value="bubble" ${state.shapeType === 'bubble' ? 'selected' : ''}>Balon Komik</option>
        </select>
        <select id="ctx-sfill">
          <option value="stroke" ${state.shapeFillMode === 'stroke' ? 'selected' : ''}>Garis (Bisa Animasi)</option>
          <option value="fill" ${state.shapeFillMode === 'fill' ? 'selected' : ''}>Isi Penuh</option>
        </select>
      `;
      bar.querySelector('#ctx-shape').onchange = e => { state.shapeType = e.target.value; };
      bar.querySelector('#ctx-sfill').onchange = e => { state.shapeFillMode = e.target.value; };
    } else if (state.tool === 'transform' && state.transform) {
      bar.classList.remove('hidden');
      bar.innerHTML = `
        <label>Skala <input id="ctx-tr-scale" type="range" min="20" max="250" value="${Math.round(state.transform.scale * 100)}"> <span>${Math.round(state.transform.scale * 100)}%</span></label>
        <label>Putar <input id="ctx-tr-rot" type="range" min="-180" max="180" value="${Math.round((state.transform.rot * 180) / Math.PI)}"> <span>${Math.round((state.transform.rot * 180) / Math.PI)}°</span></label>
      `;
      bar.querySelector('#ctx-tr-scale').oninput = e => { state.transform.scale = +e.target.value / 100; e.target.nextElementSibling.textContent = e.target.value + '%'; renderOverlay(); };
      bar.querySelector('#ctx-tr-rot').oninput = e => { state.transform.rot = (+e.target.value * Math.PI) / 180; e.target.nextElementSibling.textContent = e.target.value + '°'; renderOverlay(); };
    } else {
      bar.classList.add('hidden');
    }
    enhanceRangeSteppers(bar);
  }

  // --- TOOL SELECTION ---
  function setTool(toolName) {
    if (state.tool === 'transform' && toolName !== 'transform' && state.transform) {
      commitTransform(true);
    }
    state.tool = toolName;
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tool === toolName);
    });
    viewportEl.style.cursor = toolName === 'hand' ? 'grab' : 'crosshair';
    const sizeVal = toolName === 'eraser' ? state.eraserSize : state.size;
    document.getElementById('inp-size').value = sizeVal;
    document.getElementById('lbl-size').textContent = Math.round(sizeVal) + ' px';
    syncRangeStepper('inp-size');
    if (toolName === 'transform' && !state.transform) startTransformMode();
    updateContextBar();
  }

  document.querySelectorAll('.tool-btn').forEach(btn => {
    btn.addEventListener('click', () => setTool(btn.dataset.tool));
  });

  // --- BRUSHES UI ---
  function getCategoryLabel(c) {
    if (c.id === 'all') return `Semua (${Brushes.getAll().length})`;
    if (c.id === 'custom') return `Custom (${Brushes.getCustomList().length})`;
    return c.label;
  }

  function renderBrushCategoryPills() {
    const box = document.getElementById('brush-cat-pills');
    box.innerHTML = '';
    Brushes.categories.forEach(c => {
      const btn = document.createElement('button');
      btn.className = 'bcat-pill' + (state.brushCat === c.id ? ' active' : '');
      btn.textContent = getCategoryLabel(c);
      btn.onclick = () => { state.brushCat = c.id; renderBrushCategoryPills(); renderBrushList(); };
      box.appendChild(btn);
    });
  }

  // Preview kuas: pakai cache bila ada, selain itu digambar saat elemen benar-benar terlihat
  function createPreviewQueue() {
    let io = null;
    return {
      reset() { if (io) { io.disconnect(); io = null; } },
      add(cvs, brush) {
        if (Brushes.drawCachedPreview(cvs, brush)) return;
        if (!('IntersectionObserver' in window)) { Brushes.renderPreview(cvs, brush); return; }
        if (!io) {
          io = new IntersectionObserver(entries => {
            for (const en of entries) {
              if (!en.isIntersecting) continue;
              io.unobserve(en.target);
              const b = en.target._brush;
              en.target._brush = null;
              if (b) Brushes.renderPreview(en.target, b);
            }
          }, { rootMargin: '160px' });
        }
        cvs._brush = brush;
        io.observe(cvs);
      }
    };
  }
  const brushPreviewQueue = createPreviewQueue();
  const quickBrushPreviewQueue = createPreviewQueue();

  function renderBrushList() {
    const list = document.getElementById('brush-list');
    brushPreviewQueue.reset();
    list.innerHTML = '';
    const q = state.brushSearch.trim().toLowerCase();
    const filtered = Brushes.getAll().filter(b => {
      if (state.brushCat !== 'all' && b.cat !== state.brushCat) return false;
      if (q && !b.name.toLowerCase().includes(q) && !(b.desc || '').toLowerCase().includes(q)) return false;
      return true;
    });

    filtered.forEach(b => {
      const btn = document.createElement('div');
      btn.className = 'brush-item' + (state.brushId === b.id ? ' active' : '');
      btn.setAttribute('role', 'button');
      btn.tabIndex = 0;

      const cvs = document.createElement('canvas');
      cvs.className = 'brush-preview-canvas';
      cvs.width = 72; cvs.height = 24;
      brushPreviewQueue.add(cvs, b);

      const info = document.createElement('div');
      info.className = 'brush-info';
      info.innerHTML = `<strong>${b.name}</strong><small>${b.desc || ''}</small>`;

      btn.appendChild(cvs);
      btn.appendChild(info);

      if (b.isCustom) {
        const editBtn = document.createElement('button');
        editBtn.className = 'brush-edit-btn';
        editBtn.textContent = 'Edit';
        editBtn.title = 'Edit / Ekspor Custom Brush';
        editBtn.onclick = e => {
          e.stopPropagation();
          openCustomBrushModal(b);
        };
        btn.appendChild(editBtn);
      }

      btn.onclick = () => selectBrush(b.id);
      list.appendChild(btn);
    });
  }

  function selectBrush(id) {
    state.brushId = id;
    const b = Brushes.getById(id);
    state.size = b.defaultSize;
    document.getElementById('lbl-active-brush').textContent = b.name;
    if (state.tool !== 'brush') setTool('brush');
    document.getElementById('inp-size').value = state.size;
    document.getElementById('lbl-size').textContent = Math.round(state.size) + ' px';
    syncRangeStepper('inp-size');

    const bSet = getActiveBrushSettings();
    document.getElementById('inp-b-spacing').value = Math.round(bSet.spacing * 100);
    document.getElementById('val-b-spacing').textContent = Math.round(bSet.spacing * 100) + '%';
    document.getElementById('inp-b-jitter').value = Math.round(bSet.jitter * 100);
    document.getElementById('val-b-jitter').textContent = Math.round(bSet.jitter * 100) + '%';
    document.getElementById('inp-b-hard').value = Math.round(bSet.hardness * 100);
    document.getElementById('val-b-hard').textContent = Math.round(bSet.hardness * 100) + '%';
    syncRangeStepper('inp-b-spacing');
    syncRangeStepper('inp-b-jitter');
    syncRangeStepper('inp-b-hard');

    renderBrushList();
    renderQuickBrushGrid();
  }

  document.getElementById('inp-brush-search').oninput = e => {
    state.brushSearch = e.target.value;
    renderBrushList();
    renderQuickBrushGrid();
  };

  function updateBrushOverride(key, val) {
    if (!state.brushOverrides[state.brushId]) state.brushOverrides[state.brushId] = {};
    state.brushOverrides[state.brushId][key] = val;
  }
  document.getElementById('inp-b-spacing').oninput = e => {
    updateBrushOverride('spacing', +e.target.value / 100);
    document.getElementById('val-b-spacing').textContent = e.target.value + '%';
  };
  document.getElementById('inp-b-jitter').oninput = e => {
    updateBrushOverride('jitter', +e.target.value / 100);
    document.getElementById('val-b-jitter').textContent = e.target.value + '%';
  };
  document.getElementById('inp-b-hard').oninput = e => {
    updateBrushOverride('hardness', +e.target.value / 100);
    document.getElementById('val-b-hard').textContent = e.target.value + '%';
  };

  // --- QUICK BOTTOM POPOVER: BRUSHES ---
  let qpopBrushCat = 'all';
  function renderQuickBrushCats() {
    const box = document.getElementById('qpop-brush-cats');
    if (!box) return;
    box.innerHTML = '';
    Brushes.categories.forEach(c => {
      const btn = document.createElement('button');
      btn.className = 'bcat-pill' + (qpopBrushCat === c.id ? ' active' : '');
      btn.textContent = getCategoryLabel(c);
      btn.onclick = () => { qpopBrushCat = c.id; renderQuickBrushCats(); renderQuickBrushGrid(); };
      box.appendChild(btn);
    });
  }

  function renderQuickBrushGrid() {
    const grid = document.getElementById('qpop-brush-grid');
    if (!grid) return;
    quickBrushPreviewQueue.reset();
    grid.innerHTML = '';
    const filtered = Brushes.getAll().filter(b => qpopBrushCat === 'all' || b.cat === qpopBrushCat);
    filtered.forEach(b => {
      const card = document.createElement('button');
      card.className = 'qpop-brush-card' + (state.brushId === b.id ? ' active' : '');
      const cvs = document.createElement('canvas');
      cvs.width = 120; cvs.height = 24;
      quickBrushPreviewQueue.add(cvs, b);
      const lbl = document.createElement('span');
      lbl.textContent = b.name;
      card.appendChild(cvs);
      card.appendChild(lbl);
      card.onclick = () => {
        selectBrush(b.id);
        closePopovers();
      };
      grid.appendChild(card);
    });
  }
  // Bottom bar sliders
  document.getElementById('inp-size').oninput = e => {
    const val = +e.target.value;
    if (state.tool === 'eraser') state.eraserSize = val;
    else state.size = val;
    document.getElementById('lbl-size').textContent = val + ' px';
  };
  document.getElementById('inp-opacity').oninput = e => {
    state.opacity = +e.target.value / 100;
    document.getElementById('lbl-opacity').textContent = e.target.value + '%';
  };

  // --- COLOR STUDIO ---
  const svCanvas = document.getElementById('color-sv-canvas');
  const hueCanvas = document.getElementById('color-hue-canvas');
  const svCtx = svCanvas.getContext('2d');
  const hueCtx = hueCanvas.getContext('2d');

  const PALETTES = {
    saved: ['#111111', '#ffffff', '#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#6366f1', '#ec4899', '#8b5cf6', '#78350f'],
    anime: ['#fde4cf', '#f7c59f', '#f29e8e', '#d66853', '#2b2d42', '#8d99ae', '#edf2f4', '#ef233c', '#ffd166', '#06d6a0', '#118ab2', '#073b4c'],
    pastel: ['#ffadad', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#a0c4ff', '#bdb2ff', '#ffc6ff', '#f8edeb', '#e8e8e4', '#d8e2dc', '#ece4db'],
    neon: ['#ff007f', '#ff2a85', '#ff6b00', '#ffee00', '#39ff14', '#00f5ff', '#0088ff', '#7b2cbf', '#b5179e', '#f72585', '#4cc9f0', '#0a0a0f']
  };
  let activePalette = 'saved';

  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100;
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = 60 * (((g - b) / d) % 6);
      else if (max === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : (d / max) * 100;
    const v = max * 100;
    return { h, s, v };
  }

  function drawHueOnCanvas(canvas, ctx) {
    const g = ctx.createLinearGradient(0, 0, canvas.width, 0);
    for (let i = 0; i <= 6; i++) {
      g.addColorStop(i / 6, `hsl(${i * 60}, 100%, 50%)`);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const hx = (state.hsv.h / 360) * canvas.width;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(hx - 3, 1, 6, canvas.height - 2);
  }

  function drawSVOnCanvas(canvas, ctx) {
    const w = canvas.width, h = canvas.height;
    const pure = hsvToRgb(state.hsv.h, 100, 100);
    ctx.fillStyle = `rgb(${pure.r},${pure.g},${pure.b})`;
    ctx.fillRect(0, 0, w, h);

    const wg = ctx.createLinearGradient(0, 0, w, 0);
    wg.addColorStop(0, '#ffffff');
    wg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, h);

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, 'rgba(0,0,0,0)');
    bg.addColorStop(1, '#000000');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const px = Math.max(6, Math.min(w - 6, (state.hsv.s / 100) * w));
    const py = Math.max(6, Math.min(h - 6, (1 - state.hsv.v / 100) * h));
    ctx.beginPath();
    ctx.arc(px, py, 5.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const qpopSvCanvas = document.getElementById('qpop-sv-canvas');
  const qpopHueCanvas = document.getElementById('qpop-hue-canvas');
  const qpopSvCtx = qpopSvCanvas.getContext('2d');
  const qpopHueCtx = qpopHueCanvas.getContext('2d');

  function syncColorUI() {
    const rgb = hsvToRgb(state.hsv.h, state.hsv.s, state.hsv.v);
    const hex = '#' + [rgb.r, rgb.g, rgb.b].map(v => v.toString(16).padStart(2, '0')).join('');
    state.color = hex;
    document.getElementById('active-color-preview').style.background = hex;
    document.getElementById('color-new-box').style.background = hex;
    document.getElementById('inp-hex').value = hex.toUpperCase();
    document.getElementById('qpop-color-box').style.background = hex;
    document.getElementById('qpop-inp-hex').value = hex.toUpperCase();
    document.getElementById('inp-r').value = rgb.r; document.getElementById('val-r').textContent = rgb.r;
    document.getElementById('inp-g').value = rgb.g; document.getElementById('val-g').textContent = rgb.g;
    document.getElementById('inp-b').value = rgb.b; document.getElementById('val-b').textContent = rgb.b;
    syncRangeStepper('inp-r');
    syncRangeStepper('inp-g');
    syncRangeStepper('inp-b');
    drawHueOnCanvas(hueCanvas, hueCtx);
    drawSVOnCanvas(svCanvas, svCtx);
    drawHueOnCanvas(qpopHueCanvas, qpopHueCtx);
    drawSVOnCanvas(qpopSvCanvas, qpopSvCtx);
  }

  function setColorFromHex(hex) {
    if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return;
    const rgb = Brushes.hexToRgb(hex);
    state.hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    syncColorUI();
  }

  function bindCanvasDrag(canvas, handler) {
    let down = false;
    const run = e => {
      const r = canvas.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      handler(x, y);
    };
    canvas.addEventListener('pointerdown', e => { down = true; canvas.setPointerCapture(e.pointerId); run(e); });
    canvas.addEventListener('pointermove', e => { if (down) run(e); });
    canvas.addEventListener('pointerup', () => { down = false; });
  }

  bindCanvasDrag(svCanvas, (nx, ny) => {
    state.hsv.s = nx * 100;
    state.hsv.v = (1 - ny) * 100;
    syncColorUI();
  });
  bindCanvasDrag(hueCanvas, (nx) => {
    state.hsv.h = nx * 359.9;
    syncColorUI();
  });
  bindCanvasDrag(qpopSvCanvas, (nx, ny) => {
    state.hsv.s = nx * 100;
    state.hsv.v = (1 - ny) * 100;
    syncColorUI();
  });
  bindCanvasDrag(qpopHueCanvas, (nx) => {
    state.hsv.h = nx * 359.9;
    syncColorUI();
  });

  ['r', 'g', 'b'].forEach(ch => {
    document.getElementById('inp-' + ch).oninput = () => {
      const r = +document.getElementById('inp-r').value;
      const g = +document.getElementById('inp-g').value;
      const b = +document.getElementById('inp-b').value;
      state.hsv = rgbToHsv(r, g, b);
      syncColorUI();
    };
  });
  document.getElementById('inp-hex').onchange = e => setColorFromHex(e.target.value.trim());
  document.getElementById('qpop-inp-hex').onchange = e => setColorFromHex(e.target.value.trim());

  function renderSwatches() {
    const grid = document.getElementById('swatch-grid');
    grid.innerHTML = '';
    PALETTES[activePalette].forEach(hex => {
      const btn = document.createElement('button');
      btn.className = 'swatch-tile';
      btn.style.background = hex;
      btn.title = hex;
      btn.onclick = () => setColorFromHex(hex);
      grid.appendChild(btn);
    });
    const qgrid = document.getElementById('qpop-swatch-grid');
    if (qgrid) {
      qgrid.innerHTML = '';
      PALETTES[activePalette].forEach(hex => {
        const btn = document.createElement('button');
        btn.className = 'swatch-tile';
        btn.style.background = hex;
        btn.title = hex;
        btn.onclick = () => setColorFromHex(hex);
        qgrid.appendChild(btn);
      });
    }
  }
  document.querySelectorAll('.pal-tab').forEach(tab => {
    tab.onclick = () => {
      activePalette = tab.dataset.pal;
      document.querySelectorAll('.pal-tab').forEach(t => t.classList.toggle('active', t === tab));
      renderSwatches();
    };
  });
  document.getElementById('btn-save-swatch').onclick = () => {
    if (!PALETTES.saved.includes(state.color)) PALETTES.saved.unshift(state.color);
    activePalette = 'saved';
    renderSwatches();
    toast('Warna disimpan ke palet');
  };

  // --- LAYERS UI ---
  // Thumbnail ditunda & digabung agar tidak membebani momen angkat pena/jari
  const pendingThumbLayers = new Set();
  let thumbTimer = 0;
  function refreshLayerThumb(idx) {
    const layer = layerManager.layers[idx];
    if (!layer) return;
    pendingThumbLayers.add(layer);
    if (!thumbTimer) thumbTimer = setTimeout(flushLayerThumbs, 140);
  }
  function flushLayerThumbs() {
    thumbTimer = 0;
    for (const layer of pendingThumbLayers) {
      const idx = layerManager.layers.indexOf(layer);
      if (idx < 0) continue;
      const thumb = document.querySelector(`.layer-row[data-idx="${idx}"] .layer-thumb`);
      if (!thumb) continue;
      const tCtx = thumb.getContext('2d');
      tCtx.clearRect(0, 0, thumb.width, thumb.height);
      tCtx.drawImage(layerManager.getThumbCanvas(layer, thumb.width), 0, 0);
    }
    pendingThumbLayers.clear();
  }

  function moveLayerIndex(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= layerManager.layers.length || toIdx >= layerManager.layers.length) return false;
    pushUndo();
    const activeRef = layerManager.activeLayer;
    const [moved] = layerManager.layers.splice(fromIdx, 1);
    layerManager.layers.splice(toIdx, 0, moved);
    layerManager.activeIndex = Math.max(0, layerManager.layers.indexOf(activeRef));
    if (layerManager.layers[0]) layerManager.layers[0].clipped = false;
    refreshLayerUI();
    needsRender = true;
    return true;
  }

  function bindLayerDragHandle(handle, row, fromIdx) {
    handle.addEventListener('pointerdown', e => {
      e.stopPropagation();
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      row.classList.add('dragging');
      let targetIdx = fromIdx;

      const onMove = ev => {
        const list = row.parentElement;
        if (!list) return;
        const rows = Array.from(list.querySelectorAll('.layer-row[data-idx]'));
        rows.forEach(r => r.classList.remove('drag-over'));
        for (const r of rows) {
          const rect = r.getBoundingClientRect();
          if (ev.clientY >= rect.top && ev.clientY <= rect.bottom) {
            r.classList.add('drag-over');
            targetIdx = +r.dataset.idx;
            break;
          }
        }
      };

      const onUp = () => {
        row.classList.remove('dragging');
        const list = row.parentElement;
        if (list) list.querySelectorAll('.layer-row').forEach(r => r.classList.remove('drag-over'));
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('pointerup', onUp);
        handle.removeEventListener('pointercancel', onUp);
        if (targetIdx !== fromIdx) moveLayerIndex(fromIdx, targetIdx);
      };

      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('pointerup', onUp);
      handle.addEventListener('pointercancel', onUp);
    });
  }

  function refreshLayerUI() {
    const list = document.getElementById('layer-list');
    list.innerHTML = '';
    document.getElementById('lbl-layer-count').textContent = layerManager.layers.length;

    // Show top layer first in list (standard digital art convention)
    for (let i = layerManager.layers.length - 1; i >= 0; i--) {
      const l = layerManager.layers[i];
      const row = document.createElement('div');
      row.className = 'layer-row' + (i === layerManager.activeIndex ? ' active' : '') + (l.clipped ? ' is-clipped' : '');
      row.dataset.idx = i;

      const drag = document.createElement('span');
      drag.className = 'layer-drag-handle';
      drag.textContent = '⋮⋮';
      drag.title = 'Seret untuk pindah posisi layer';
      bindLayerDragHandle(drag, row, i);

      const thumb = document.createElement('canvas');
      thumb.className = 'layer-thumb';
      thumb.width = 40; thumb.height = 40;
      thumb.getContext('2d').drawImage(layerManager.getThumbCanvas(l, 40), 0, 0);

      const meta = document.createElement('div');
      meta.className = 'layer-meta';
      const tags = [];
      if (l.clipped) tags.push('Clip');
      if (l.alphaLock) tags.push('Alpha');
      if (l.animMode === 'on') tags.push('Jiggle:ON');
      if (l.animMode === 'off') tags.push('Statis');
      if (l.blendMode !== 'source-over') tags.push(l.blendMode);
      meta.innerHTML = `<div class="layer-name">${l.name}</div><div class="layer-badges">${Math.round(l.opacity * 100)}% ${tags.length ? '• ' + tags.join(', ') : ''}</div>`;

      const moveBox = document.createElement('div');
      moveBox.className = 'layer-move-btns';
      const upBtn = document.createElement('button');
      upBtn.textContent = '▲';
      upBtn.title = 'Pindah ke Atas';
      upBtn.disabled = i === layerManager.layers.length - 1;
      upBtn.onclick = e => { e.stopPropagation(); moveLayerIndex(i, i + 1); };
      const dnBtn = document.createElement('button');
      dnBtn.textContent = '▼';
      dnBtn.title = 'Pindah ke Bawah';
      dnBtn.disabled = i === 0;
      dnBtn.onclick = e => { e.stopPropagation(); moveLayerIndex(i, i - 1); };
      moveBox.appendChild(upBtn);
      moveBox.appendChild(dnBtn);

      const vis = document.createElement('button');
      vis.className = 'layer-vis-btn' + (l.visible ? '' : ' is-hidden');
      vis.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
      vis.onclick = e => {
        e.stopPropagation();
        l.visible = !l.visible;
        refreshLayerUI();
        needsRender = true;
      };

      row.ondblclick = () => {
        const nextName = prompt('Ubah nama layer:', l.name);
        if (nextName && nextName.trim()) { l.name = nextName.trim(); refreshLayerUI(); }
      };
      row.onclick = () => {
        layerManager.activeIndex = i;
        refreshLayerUI();
      };

      row.appendChild(drag);
      row.appendChild(thumb);
      row.appendChild(meta);
      row.appendChild(moveBox);
      row.appendChild(vis);
      list.appendChild(row);
    }

    const active = layerManager.activeLayer;
    if (active) {
      document.getElementById('sel-blend-mode').value = active.blendMode || 'source-over';
      document.getElementById('inp-layer-op').value = Math.round(active.opacity * 100);
      document.getElementById('val-layer-op').textContent = Math.round(active.opacity * 100) + '%';
      syncRangeStepper('inp-layer-op');
      document.getElementById('btn-layer-clip').classList.toggle('active', active.clipped);
      document.getElementById('btn-layer-alpha').classList.toggle('active', active.alphaLock);
      document.getElementById('sel-layer-anim').value = active.animMode || 'inherit';
    }
    renderQuickLayerList();
  }

  function renderQuickLayerList() {
    const qlist = document.getElementById('qpop-layer-list');
    if (!qlist) return;
    qlist.innerHTML = '';
    for (let i = layerManager.layers.length - 1; i >= 0; i--) {
      const l = layerManager.layers[i];
      const row = document.createElement('div');
      row.className = 'layer-row' + (i === layerManager.activeIndex ? ' active' : '') + (l.clipped ? ' is-clipped' : '');
      row.dataset.idx = i;

      const drag = document.createElement('span');
      drag.className = 'layer-drag-handle';
      drag.textContent = '⋮⋮';
      bindLayerDragHandle(drag, row, i);

      const thumb = document.createElement('canvas');
      thumb.className = 'layer-thumb';
      thumb.width = 32; thumb.height = 32;
      thumb.getContext('2d').drawImage(layerManager.getThumbCanvas(l, 32), 0, 0);

      const meta = document.createElement('div');
      meta.className = 'layer-meta';
      meta.innerHTML = `<div class="layer-name">${l.name}</div><div class="layer-badges">${Math.round(l.opacity * 100)}%</div>`;

      const moveBox = document.createElement('div');
      moveBox.className = 'layer-move-btns';
      const upBtn = document.createElement('button');
      upBtn.textContent = '▲';
      upBtn.disabled = i === layerManager.layers.length - 1;
      upBtn.onclick = e => { e.stopPropagation(); moveLayerIndex(i, i + 1); };
      const dnBtn = document.createElement('button');
      dnBtn.textContent = '▼';
      dnBtn.disabled = i === 0;
      dnBtn.onclick = e => { e.stopPropagation(); moveLayerIndex(i, i - 1); };
      moveBox.appendChild(upBtn);
      moveBox.appendChild(dnBtn);

      const vis = document.createElement('button');
      vis.className = 'layer-vis-btn' + (l.visible ? '' : ' is-hidden');
      vis.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
      vis.onclick = e => {
        e.stopPropagation();
        l.visible = !l.visible;
        refreshLayerUI();
        needsRender = true;
      };

      row.onclick = () => {
        layerManager.activeIndex = i;
        refreshLayerUI();
      };
      row.appendChild(drag);
      row.appendChild(thumb);
      row.appendChild(meta);
      row.appendChild(moveBox);
      row.appendChild(vis);
      qlist.appendChild(row);
    }
  }

  document.getElementById('qpop-layer-add').onclick = () => document.getElementById('btn-layer-add').click();
  document.getElementById('qpop-layer-dup').onclick = () => document.getElementById('btn-layer-dup').click();
  document.getElementById('qpop-layer-up').onclick = () => document.getElementById('btn-layer-up').click();
  document.getElementById('qpop-layer-down').onclick = () => document.getElementById('btn-layer-down').click();
  document.getElementById('qpop-layer-merge').onclick = () => document.getElementById('btn-layer-merge').click();
  document.getElementById('qpop-layer-del').onclick = () => document.getElementById('btn-layer-del').click();

  document.getElementById('btn-layer-add').onclick = () => { pushUndo(); layerManager.addLayer(); refreshLayerUI(); needsRender = true; };
  document.getElementById('btn-layer-dup').onclick = () => { pushUndo(); layerManager.duplicateActive(); refreshLayerUI(); needsRender = true; };
  document.getElementById('btn-layer-merge').onclick = () => {
    if (layerManager.activeIndex === 0) return toast('Tidak ada layer di bawahnya');
    pushUndo(); layerManager.mergeDown(); refreshLayerUI(); needsRender = true;
  };
  document.getElementById('btn-layer-up').onclick = () => { if (layerManager.moveActive(1)) { refreshLayerUI(); needsRender = true; } };
  document.getElementById('btn-layer-down').onclick = () => { if (layerManager.moveActive(-1)) { refreshLayerUI(); needsRender = true; } };
  document.getElementById('btn-layer-clear').onclick = () => { pushUndo(); layerManager.clearActive(); refreshLayerUI(); needsRender = true; };
  document.getElementById('btn-layer-del').onclick = () => {
    if (layerManager.layers.length <= 1) return toast('Minimal 1 layer harus ada');
    pushUndo(); layerManager.deleteActive(); refreshLayerUI(); needsRender = true;
  };

  document.getElementById('sel-blend-mode').onchange = e => { layerManager.activeLayer.blendMode = e.target.value; refreshLayerUI(); needsRender = true; };
  document.getElementById('inp-layer-op').oninput = e => {
    layerManager.activeLayer.opacity = +e.target.value / 100;
    document.getElementById('val-layer-op').textContent = e.target.value + '%';
    needsRender = true;
  };
  document.getElementById('btn-layer-clip').onclick = () => {
    if (layerManager.activeIndex === 0) return toast('Layer paling bawah tidak bisa di-clip');
    layerManager.activeLayer.clipped = !layerManager.activeLayer.clipped;
    refreshLayerUI(); needsRender = true;
  };
  document.getElementById('btn-layer-alpha').onclick = () => {
    layerManager.activeLayer.alphaLock = !layerManager.activeLayer.alphaLock;
    refreshLayerUI();
  };
  document.getElementById('sel-layer-anim').onchange = e => {
    layerManager.activeLayer.animMode = e.target.value;
    layerManager.invalidateLayer(layerManager.activeLayer);
    refreshLayerUI();
    needsRender = true;
  };

  // --- AUTO TRACE (JIPLAK OUTLINE OTOMATIS) ---
  const traceUI = {
    enabled: document.getElementById('chk-autotrace'),
    mode: document.getElementById('sel-trace-mode'),
    sens: document.getElementById('inp-trace-sens'),
    smooth: document.getElementById('inp-trace-smooth'),
    detail: document.getElementById('inp-trace-detail'),
    style: document.getElementById('sel-trace-style'),
    brush: document.getElementById('sel-trace-brush'),
    effect: document.getElementById('sel-trace-effect'),
    thick: document.getElementById('inp-trace-thick'),
    widthVar: document.getElementById('inp-trace-var'),
    curve: document.getElementById('inp-trace-curve'),
    corners: document.getElementById('chk-trace-corners'),
    colorMode: document.getElementById('sel-trace-colormode'),
    color: document.getElementById('inp-trace-color'),
    hide: document.getElementById('chk-trace-hide')
  };
  // Remember last trace so settings can be re-applied (source layer -> trace layer)
  const lastTrace = { sourceId: null, traceId: null };

  // Ready-made looks: brush + thickness + pressure variation + hand effect
  const TRACE_STYLES = [
    { id: 'ink',      label: 'Tinta Halus (Fountain)',  brush: 'fountain-pen',   size: 4,  widthVar: 60, effect: 'none' },
    { id: 'clean',    label: 'Pena Bersih (Felt Pen)',  brush: 'felt-pen',       size: 3,  widthVar: 0,  effect: 'none' },
    { id: 'manga',    label: 'Tinta Manga (G-Pen)',     brush: 'g-pen',          size: 5,  widthVar: 90, effect: 'none' },
    { id: 'technical',label: 'Fineliner Teknis',        brush: 'fineliner',      size: 2,  widthVar: 0,  effect: 'none' },
    { id: 'pencil',   label: 'Pensil Halus (HB)',       brush: 'pencil-hb',      size: 4,  widthVar: 40, effect: 'wobble' },
    { id: 'sketch',   label: 'Sketsa Tangan (Ganda)',   brush: 'pencil-4b',      size: 4,  widthVar: 50, effect: 'double' },
    { id: 'cartoon',  label: 'Kartun Goyang',           brush: 'wobbly-pen',     size: 4,  widthVar: 50, effect: 'wobble' },
    { id: 'marker',   label: 'Marker Tebal',            brush: 'alcohol-marker', size: 7,  widthVar: 0,  effect: 'none' },
    { id: 'calli',    label: 'Kaligrafi',               brush: 'calligraphy',    size: 9,  widthVar: 40, effect: 'none' },
    { id: 'charcoal', label: 'Arang (Charcoal)',        brush: 'charcoal',       size: 7,  widthVar: 60, effect: 'wobble' },
    { id: 'custom',   label: 'Kustom (pilih brush sendiri)' }
  ];

  function populateTraceStyles() {
    traceUI.style.innerHTML = '';
    TRACE_STYLES.forEach(st => {
      const o = document.createElement('option');
      o.value = st.id; o.textContent = st.label;
      traceUI.style.appendChild(o);
    });
  }

  // All brushes of the app (built-in + custom), grouped by their category
  function populateTraceBrushes() {
    const keep = traceUI.brush.value;
    traceUI.brush.innerHTML = '';
    const all = Brushes.getAll();
    const cats = (Brushes.categories || []).filter(c => c.id !== 'all');
    const used = new Set();
    cats.forEach(cat => {
      const list = all.filter(b => b.cat === cat.id);
      if (!list.length) return;
      const grp = document.createElement('optgroup');
      grp.label = cat.label;
      list.forEach(b => {
        const o = document.createElement('option');
        o.value = b.id; o.textContent = b.name;
        grp.appendChild(o); used.add(b.id);
      });
      traceUI.brush.appendChild(grp);
    });
    const rest = all.filter(b => !used.has(b.id));
    if (rest.length) {
      const grp = document.createElement('optgroup');
      grp.label = 'Lainnya';
      rest.forEach(b => {
        const o = document.createElement('option');
        o.value = b.id; o.textContent = b.name;
        grp.appendChild(o);
      });
      traceUI.brush.appendChild(grp);
    }
    if (keep && [...traceUI.brush.options].some(o => o.value === keep)) traceUI.brush.value = keep;
  }

  function setTraceSlider(input, labelId, v) {
    input.value = v;
    document.getElementById(labelId).textContent = v;
    syncRangeStepper(input);
  }

  function applyTraceStyle(id) {
    const st = TRACE_STYLES.find(x => x.id === id);
    if (!st || !st.brush) return;
    traceUI.brush.value = st.brush;
    traceUI.effect.value = st.effect;
    setTraceSlider(traceUI.thick, 'val-trace-thick', st.size);
    setTraceSlider(traceUI.widthVar, 'val-trace-var', st.widthVar);
  }

  populateTraceStyles();
  populateTraceBrushes();
  traceUI.style.value = 'ink';
  applyTraceStyle('ink');

  function getContentBounds(canvas) {
    const w = canvas.width, h = canvas.height;
    const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        if (data[row + x * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < 0) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  }

  function runAutoTrace(sourceLayer, { skipUndo = false } = {}) {
    if (!sourceLayer) return;
    const rendered = layerManager.ensureStaticCache(sourceLayer);
    const box = getContentBounds(rendered);
    if (!box || box.w < 4 || box.h < 4) {
      toast('Layer kosong, tidak ada yang bisa dijiplak');
      refreshLayerUI();
      return;
    }

    // Crop only the picture area so detail isn't wasted on empty canvas
    const crop = document.createElement('canvas');
    crop.width = box.w;
    crop.height = box.h;
    crop.getContext('2d').drawImage(rendered, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);

    const colorMode = traceUI.colorMode.value;
    const strokes = AutoTrace.traceToStrokes(crop, box, {
      mode: traceUI.mode.value,
      sensitivity: +traceUI.sens.value,
      smooth: +traceUI.smooth.value,
      curve: +traceUI.curve.value,
      minLength: +traceUI.detail.value,
      thickness: +traceUI.thick.value,
      widthVar: +traceUI.widthVar.value,
      effect: traceUI.effect.value,
      corners: traceUI.corners.checked,
      colorMode: colorMode,
      color: colorMode === 'brush' ? state.color : traceUI.color.value,
      brushId: traceUI.brush.value || 'felt-pen',
      maxSide: 960,
      animTagged: state.anim.enabled
    }, () => strokeSeqCounter++);

    if (!strokes.length) {
      toast('Outline tidak terdeteksi. Coba naikkan Sensitivitas atau ganti Mode');
      refreshLayerUI();
      return;
    }
    const capped = strokes.length > 6000 ? strokes.slice(0, 6000) : strokes;

    if (!skipUndo) pushUndo();

    // Reuse previous trace layer for the same source (re-trace), else make a new one above the source
    let traceLayer = null;
    if (lastTrace.sourceId === sourceLayer.id) {
      traceLayer = layerManager.layers.find(l => l.id === lastTrace.traceId) || null;
    }
    if (traceLayer) {
      traceLayer.strokes = [];
      traceLayer.baseCanvas.getContext('2d').clearRect(0, 0, layerManager.width, layerManager.height);
    } else {
      const srcIdx = layerManager.layers.indexOf(sourceLayer);
      if (srcIdx >= 0) layerManager.activeIndex = srcIdx;
      traceLayer = layerManager.addLayer('Trace: ' + sourceLayer.name.slice(0, 14));
    }
    traceLayer.strokes = capped;
    traceLayer.visible = true;
    layerManager.invalidateLayer(traceLayer);

    if (traceUI.hide.checked) sourceLayer.visible = false;
    layerManager.invalidateLayer(sourceLayer);

    lastTrace.sourceId = sourceLayer.id;
    lastTrace.traceId = traceLayer.id;
    layerManager.activeIndex = layerManager.layers.indexOf(traceLayer);

    refreshLayerUI();
    needsRender = true;
    toast(`Auto Trace selesai: ${capped.length} garis` + (strokes.length > capped.length ? ' (dibatasi 6000)' : ''));
  }

  const hasLiveTrace = () => !!lastTrace.sourceId && layerManager.layers.some(l => l.id === lastTrace.traceId);

  // Re-run with current settings on the last traced source
  function retraceLast(withUndo) {
    const src = layerManager.layers.find(l => l.id === lastTrace.sourceId);
    if (!src) {
      toast('Belum ada trace sebelumnya. Impor gambar atau pilih layer lalu klik Trace Layer Aktif');
      return;
    }
    runAutoTrace(src, { skipUndo: !withUndo });
  }

  document.getElementById('btn-trace-active').onclick = () => runAutoTrace(layerManager.activeLayer);
  document.getElementById('btn-trace-redo').onclick = () => retraceLast(true);

  // Live labels + auto re-trace when a slider is released
  [['sens', 'val-trace-sens'], ['smooth', 'val-trace-smooth'], ['curve', 'val-trace-curve'],
   ['detail', 'val-trace-detail'], ['thick', 'val-trace-thick'], ['widthVar', 'val-trace-var']].forEach(([k, labelId]) => {
    const input = traceUI[k];
    const label = document.getElementById(labelId);
    input.addEventListener('input', () => { label.textContent = input.value; });
    input.addEventListener('change', () => {
      // changing thickness / pressure by hand means the preset no longer matches exactly
      if (k === 'thick' || k === 'widthVar') traceUI.style.value = 'custom';
      if (hasLiveTrace()) retraceLast(false);
    });
  });

  traceUI.style.addEventListener('change', () => {
    applyTraceStyle(traceUI.style.value);
    if (hasLiveTrace()) retraceLast(false);
  });
  traceUI.brush.addEventListener('focus', populateTraceBrushes); // pick up newly imported custom brushes
  traceUI.brush.addEventListener('change', () => {
    traceUI.style.value = 'custom';
    // suggest a sensible line width for the chosen brush
    const b = Brushes.getById(traceUI.brush.value);
    if (b && b.defaultSize) setTraceSlider(traceUI.thick, 'val-trace-thick', Math.max(2, Math.min(12, Math.round(b.defaultSize * 0.45))));
    if (hasLiveTrace()) retraceLast(false);
  });
  [traceUI.mode, traceUI.effect, traceUI.corners, traceUI.colorMode, traceUI.color].forEach(el => {
    el.addEventListener('change', () => {
      if (el === traceUI.effect) traceUI.style.value = 'custom';
      if (hasLiveTrace()) retraceLast(false);
    });
  });
  traceUI.hide.addEventListener('change', () => {
    const src = layerManager.layers.find(l => l.id === lastTrace.sourceId);
    if (!src) return;
    src.visible = !traceUI.hide.checked;
    layerManager.invalidateLayer(src);
    refreshLayerUI();
    needsRender = true;
  });

  // Import Reference Photo onto new layer
  document.getElementById('btn-layer-import').onclick = () => document.getElementById('inp-import-img').click();
  document.getElementById('inp-import-img').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        pushUndo();
        const l = layerManager.addLayer(file.name.slice(0, 18));
        const scale = Math.min(layerManager.width / img.width, layerManager.height / img.height);
        const dw = img.width * scale, dh = img.height * scale;
        l.baseCanvas.getContext('2d').drawImage(img, (layerManager.width - dw) / 2, (layerManager.height - dh) / 2, dw, dh);
        layerManager.invalidateLayer(l);
        if (traceUI.enabled.checked) {
          runAutoTrace(l, { skipUndo: true });
        } else {
          refreshLayerUI();
          needsRender = true;
          toast('Gambar berhasil diimpor ke layer baru');
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // --- ANIMATION STUDIO UI (SIGNATURE FEATURE) ---
  function renderAnimStyles() {
    const grid = document.getElementById('anim-style-grid');
    grid.innerHTML = '';
    Animator.STYLES.forEach(s => {
      const card = document.createElement('button');
      card.className = 'anim-style-card' + (state.anim.style === s.id ? ' active' : '');
      card.innerHTML = `
        <div><strong>${s.name}</strong><small>${s.desc}</small></div>
        <span class="anim-badge">${s.badge}</span>
      `;
      card.onclick = () => {
        state.anim.style = s.id;
        if (!state.anim.enabled) setAnimEnabled(true);
        layerManager.invalidateAllAnimCaches();
        renderAnimStyles();
        needsRender = true;
      };
      grid.appendChild(card);
    });
  }

  function setAnimEnabled(val) {
    state.anim.enabled = val;
    if (val) state.anim.playing = true;
    document.getElementById('chk-anim-master').checked = val;
    const pill = document.getElementById('jiggle-pill');
    pill.classList.toggle('is-on', val);
    document.getElementById('lbl-jiggle-status').textContent = val ? 'Jiggle: ON' : 'Jiggle: OFF';
    syncPlayPauseIcons();
    layerManager.invalidateAllAnimCaches();
    needsRender = true;
  }

  function syncPlayPauseIcons() {
    const playing = state.anim.playing;
    document.getElementById('icon-play').classList.toggle('hidden', playing);
    document.getElementById('icon-pause').classList.toggle('hidden', !playing);
  }

  document.getElementById('btn-jiggle-toggle').onclick = () => {
    setAnimEnabled(!state.anim.enabled);
    toast(state.anim.enabled ? 'Animasi Live Jiggle AKTIF!' : 'Animasi dimatikan');
  };
  document.getElementById('chk-anim-master').onchange = e => setAnimEnabled(e.target.checked);

  document.getElementById('btn-jiggle-play').onclick = () => {
    if (!state.anim.enabled) {
      setAnimEnabled(true);
      return;
    }
    state.anim.playing = !state.anim.playing;
    syncPlayPauseIcons();
  };

  document.getElementById('btn-open-anim-panel').onclick = () => switchTab('anim');

  document.querySelectorAll('[data-anim-scope]').forEach(btn => {
    btn.onclick = () => {
      state.anim.scope = btn.dataset.animScope;
      document.querySelectorAll('[data-anim-scope]').forEach(b => b.classList.toggle('active', b === btn));
      layerManager.invalidateAllAnimCaches();
      needsRender = true;
    };
  });

  document.getElementById('inp-anim-speed').oninput = e => {
    state.anim.speed = +e.target.value;
    document.getElementById('val-anim-speed').textContent = e.target.value + ' fps';
  };
  document.getElementById('inp-anim-thickness').oninput = e => {
    state.anim.thickness = +e.target.value / 100;
    document.getElementById('val-anim-thickness').textContent = e.target.value + '%';
    layerManager.invalidateAllAnimCaches();
    needsRender = true;
  };
  document.getElementById('inp-anim-amp').oninput = e => {
    state.anim.amplitude = +e.target.value;
    document.getElementById('val-anim-amp').textContent = e.target.value + ' px';
    layerManager.invalidateAllAnimCaches();
    needsRender = true;
  };
  document.getElementById('inp-anim-frames').oninput = e => {
    state.anim.loopFrames = +e.target.value;
    document.getElementById('val-anim-frames').textContent = e.target.value;
    layerManager.invalidateAllAnimCaches();
    needsRender = true;
  };

  document.getElementById('btn-apply-anim-existing').onclick = () => {
    for (const l of layerManager.layers) {
      for (const s of l.strokes) s.animTagged = true;
    }
    setAnimEnabled(true);
    toast('Semua gambar yang sudah dibuat sekarang beranimasi!');
  };

  document.getElementById('btn-bake-static').onclick = () => {
    for (const l of layerManager.layers) {
      for (const s of l.strokes) s.animTagged = false;
    }
    layerManager.invalidateAllAnimCaches();
    needsRender = true;
    toast('Tag animasi per-stroke direset');
  };

  // --- POPOVERS, DRAWER TABS, & TOPBAR CONTROLS ---
  function setDrawerOpen(open) {
    const drawer = document.getElementById('right-drawer');
    const backdrop = document.getElementById('drawer-backdrop');
    const btn = document.getElementById('btn-toggle-drawer');
    drawer.classList.toggle('collapsed', !open);
    if (btn) btn.classList.toggle('active', open);
    if (backdrop) {
      backdrop.classList.toggle('hidden', !(open && window.innerWidth <= 960));
    }
    setTimeout(fitCanvasToViewport, 230);
  }

  function switchTab(tabName) {
    setDrawerOpen(true);
    document.querySelectorAll('.dtab').forEach(t => t.classList.toggle('active', t.dataset.tab === tabName));
    document.querySelectorAll('.drawer-pane').forEach(p => p.classList.toggle('active', p.id === 'pane-' + tabName));
  }

  document.getElementById('btn-toggle-drawer').onclick = () => {
    const isCollapsed = document.getElementById('right-drawer').classList.contains('collapsed');
    setDrawerOpen(isCollapsed);
  };
  document.getElementById('btn-close-drawer').onclick = () => setDrawerOpen(false);
  document.getElementById('drawer-backdrop').onclick = () => setDrawerOpen(false);

  document.querySelectorAll('.dtab').forEach(t => t.onclick = () => switchTab(t.dataset.tab));

  function toggleQuickPopover(popId) {
    const target = document.getElementById(popId);
    const wasHidden = target.classList.contains('hidden');
    closePopovers();
    if (wasHidden) target.classList.remove('hidden');
  }

  document.getElementById('btn-open-brushes').onclick = e => {
    e.stopPropagation();
    renderQuickBrushCats();
    renderQuickBrushGrid();
    toggleQuickPopover('quick-pop-brushes');
  };
  document.getElementById('btn-open-color').onclick = e => {
    e.stopPropagation();
    syncColorUI();
    renderSwatches();
    toggleQuickPopover('quick-pop-color');
  };
  document.getElementById('btn-toggle-layers').onclick = e => {
    e.stopPropagation();
    renderQuickLayerList();
    toggleQuickPopover('quick-pop-layers');
  };
  document.querySelectorAll('.qpop-close').forEach(btn => {
    btn.onclick = () => document.getElementById(btn.dataset.qclose).classList.add('hidden');
  });

  function closePopovers() {
    document.querySelectorAll('.floating-popover, .bottom-quick-popover').forEach(p => p.classList.add('hidden'));
  }

  document.getElementById('btn-stabilizer').onclick = e => {
    e.stopPropagation();
    const pop = document.getElementById('pop-stabilizer');
    const wasHidden = pop.classList.contains('hidden');
    closePopovers();
    if (wasHidden) pop.classList.remove('hidden');
  };
  document.getElementById('btn-symmetry').onclick = e => {
    e.stopPropagation();
    const pop = document.getElementById('pop-symmetry');
    const wasHidden = pop.classList.contains('hidden');
    closePopovers();
    if (wasHidden) pop.classList.remove('hidden');
  };
  document.querySelectorAll('.floating-popover').forEach(p => p.onclick = e => e.stopPropagation());

  document.getElementById('inp-stab').oninput = e => {
    state.stabilizer = +e.target.value;
    document.getElementById('val-stab').textContent = state.stabilizer;
    document.getElementById('lbl-stab').textContent = state.stabilizer;
  };
  document.getElementById('inp-taper-start').oninput = e => {
    state.taperStart = +e.target.value / 100;
    document.getElementById('val-taper-start').textContent = e.target.value + '%';
  };
  document.getElementById('inp-taper-end').oninput = e => {
    state.taperEnd = +e.target.value / 100;
    document.getElementById('val-taper-end').textContent = e.target.value + '%';
  };
  document.getElementById('chk-velocity-pressure').onchange = e => { state.velocityPressure = e.target.checked; };

  document.querySelectorAll('[data-sym]').forEach(btn => {
    btn.onclick = () => {
      state.symmetry = btn.dataset.sym;
      document.querySelectorAll('[data-sym]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('radial-count-wrap').classList.toggle('hidden', state.symmetry !== 'radial');
      document.getElementById('btn-symmetry').classList.toggle('active', state.symmetry !== 'none');
      renderOverlay();
    };
  });
  document.getElementById('inp-radial').oninput = e => {
    state.radialCount = +e.target.value;
    document.getElementById('val-radial').textContent = state.radialCount;
    renderOverlay();
  };
  document.getElementById('chk-grid').onchange = e => { state.showGrid = e.target.checked; renderOverlay(); };

  document.getElementById('btn-flip-view').onclick = () => {
    state.viewFlipped = !state.viewFlipped;
    document.getElementById('btn-flip-view').classList.toggle('active', state.viewFlipped);
    applyViewportTransform();
  };
  document.getElementById('btn-rotate-view').onclick = e => {
    e.stopPropagation();
    const pop = document.getElementById('pop-rotate');
    const wasHidden = pop.classList.contains('hidden');
    closePopovers();
    if (wasHidden) pop.classList.remove('hidden');
  };
  document.getElementById('inp-view-rot').oninput = e => setViewRotation(+e.target.value);
  document.querySelectorAll('#pop-rotate [data-rot]').forEach(btn => {
    btn.onclick = () => {
      const val = +btn.dataset.rot;
      if (val === 0) setViewRotation(0);
      else setViewRotation(state.viewRotDeg + val);
    };
  });
  document.getElementById('btn-reset-view').onclick = fitCanvasToViewport;
  document.getElementById('btn-undo').onclick = undo;
  document.getElementById('btn-redo').onclick = redo;

  // --- MODALS ---
  document.querySelectorAll('.modal-close').forEach(btn => {
    btn.onclick = () => document.getElementById(btn.dataset.close).classList.add('hidden');
  });

  document.getElementById('btn-gallery').onclick = () => document.getElementById('modal-canvas').classList.remove('hidden');
  document.querySelectorAll('.preset-card').forEach(card => {
    card.onclick = () => {
      document.getElementById('new-w').value = card.dataset.w;
      document.getElementById('new-h').value = card.dataset.h;
    };
  });

  document.getElementById('btn-create-canvas').onclick = () => {
    if (!confirmReplace()) return;
    const w = Math.max(128, Math.min(4096, +document.getElementById('new-w').value || 1200));
    const h = Math.max(128, Math.min(4096, +document.getElementById('new-h').value || 1200));
    const bg = document.getElementById('new-bg').value;
    layerManager.resize(w, h, bg);
    layerManager.initDefault();
    history.undo = []; history.redo = [];
    updateHistoryButtons();
    initCanvasBuffers();
    refreshLayerUI();
    document.getElementById('modal-canvas').classList.add('hidden');
    toast(`Kanvas baru ${w}×${h} siap!`);
  };

  document.getElementById('btn-load-project').onclick = () => document.getElementById('inp-load-project').click();
  document.getElementById('inp-load-project').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    if (!confirmReplace()) { e.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const data = JSON.parse(ev.target.result);
        await layerManager.deserialize(data);
        renderBrushCategoryPills();
        renderBrushList();
        renderQuickBrushCats();
        renderQuickBrushGrid();
        afterProjectLoaded();
        document.getElementById('modal-canvas').classList.add('hidden');
        toast('Proyek berhasil dibuka!');
      } catch (err) {
        toast('Gagal membaca file proyek');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // Filters Modal
  document.getElementById('btn-filters').onclick = () => document.getElementById('modal-filters').classList.remove('hidden');
  document.querySelectorAll('.fx-btn').forEach(btn => {
    btn.onclick = () => {
      pushUndo();
      Filters.applyPreset(layerManager, layerManager.activeLayer, btn.dataset.fx);
      refreshLayerThumb(layerManager.activeIndex);
      needsRender = true;
      toast('Efek diterapkan ke layer aktif');
    };
  });
  ['bright', 'contrast', 'sat'].forEach(k => {
    document.getElementById('inp-fx-' + k).oninput = e => {
      document.getElementById('val-fx-' + k).textContent = e.target.value;
    };
  });
  document.getElementById('btn-apply-hsb').onclick = () => {
    pushUndo();
    const b = +document.getElementById('inp-fx-bright').value;
    const c = +document.getElementById('inp-fx-contrast').value;
    const s = +document.getElementById('inp-fx-sat').value;
    Filters.applyHSB(layerManager, layerManager.activeLayer, b, c, s);
    refreshLayerThumb(layerManager.activeIndex);
    needsRender = true;
    document.getElementById('modal-filters').classList.add('hidden');
    toast('Penyesuaian warna diterapkan');
  };

  // Text Modal
  document.getElementById('btn-place-text').onclick = () => {
    const txt = document.getElementById('inp-text-content').value;
    if (!txt.trim()) return;
    pushUndo();
    const layer = layerManager.activeLayer;
    const ctx = layer.baseCanvas.getContext('2d');
    const size = +document.getElementById('inp-text-size').value || 48;
    const font = document.getElementById('inp-text-font').value;
    const outline = document.getElementById('inp-text-outline').checked;
    const pos = pointer.textPos || { x: layerManager.width / 2, y: layerManager.height / 2 };

    ctx.save();
    ctx.font = `700 ${size}px ${font}`;
    ctx.textBaseline = 'middle';
    const lines = txt.split('\n');
    lines.forEach((line, idx) => {
      const y = pos.y + idx * size * 1.2;
      if (outline) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(4, size * 0.14);
        ctx.lineJoin = 'round';
        ctx.strokeText(line, pos.x, y);
      }
      ctx.fillStyle = state.color;
      ctx.fillText(line, pos.x, y);
    });
    ctx.restore();
    layerManager.invalidateLayer(layer);
    refreshLayerThumb(layerManager.activeIndex);
    needsRender = true;
    document.getElementById('modal-text').classList.add('hidden');
  };

  // Export Modal
  document.getElementById('btn-export').onclick = () => document.getElementById('modal-export').classList.remove('hidden');
  function setExportProgress(show, pct, text) {
    const box = document.getElementById('export-progress');
    box.classList.toggle('hidden', !show);
    if (show) {
      document.getElementById('export-progress-bar').style.width = Math.round(pct * 100) + '%';
      document.getElementById('export-progress-text').textContent = text;
    }
  }

  document.getElementById('btn-exp-png').onclick = () => { Export.exportPNG(layerManager, state.anim, false); toast('PNG diunduh'); };
  document.getElementById('btn-exp-png-trans').onclick = () => { Export.exportPNG(layerManager, state.anim, true); toast('PNG Transparan diunduh'); };
  document.getElementById('btn-exp-sheet').onclick = () => { Export.exportSpriteSheet(layerManager, state.anim); toast('Sprite Sheet diunduh'); };
  document.getElementById('btn-exp-json').onclick = () => { Export.exportProjectJSON(layerManager); toast('Proyek JSON disimpan'); };

  document.getElementById('btn-exp-gif').onclick = async () => {
    const dur = +document.getElementById('exp-gif-dur').value || 2;
    const trans = document.getElementById('exp-gif-trans').checked;
    setExportProgress(true, 0.05, 'Merender frame GIF...');
    try {
      await Export.exportGIF(layerManager, state.anim, dur, trans, p => {
        setExportProgress(true, p, `Mengompres GIF (${Math.round(p * 100)}%)...`);
      });
      toast('GIF Animasi berhasil diunduh!');
    } finally {
      setExportProgress(false);
    }
  };

  document.getElementById('btn-exp-webm').onclick = async () => {
    setExportProgress(true, 0.05, 'Merekam video WebM...');
    try {
      await Export.exportWebM(layerManager, state.anim, 3, p => {
        setExportProgress(true, p, `Merekam video (${Math.round(p * 100)}%)...`);
      });
      toast('Video WebM berhasil diunduh!');
    } catch (err) {
      toast('Gagal ekspor video: ' + err.message);
    } finally {
      setExportProgress(false);
    }
  };

  // --- TIMELAPSE REPLAY (animasi tarik garis natural, semua layer) ---
  const timelapse = STUDIO.Timelapse.create({
    canvas: document.getElementById('timelapse-canvas'),
    getLayerManager: () => layerManager,
    getSpeed: () => +document.getElementById('sel-tl-speed').value || 1,
    showTip: () => document.getElementById('chk-tl-tip').checked,
    includeHidden: () => document.getElementById('chk-tl-hidden').checked,
    isOpen: () => !document.getElementById('modal-timelapse').classList.contains('hidden'),
    els: {
      label: document.getElementById('lbl-tl-progress'),
      progress: document.getElementById('tl-progress-bar'),
      pause: document.getElementById('btn-tl-pause'),
      layers: document.getElementById('lbl-tl-layers'),
      layerList: document.getElementById('tl-layer-list')
    }
  });
  document.getElementById('btn-timelapse').onclick = () => {
    document.getElementById('modal-timelapse').classList.remove('hidden');
    timelapse.start();
  };
  document.getElementById('btn-tl-play').onclick = () => timelapse.start();
  document.getElementById('btn-tl-pause').onclick = () => timelapse.togglePause();
  document.getElementById('chk-tl-hidden').onchange = () => timelapse.start();

  // --- KEYBOARD SHORTCUTS ---
  window.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.code === 'Space') { spaceHeld = true; viewportEl.style.cursor = 'grab'; e.preventDefault(); }
    if (e.key === 'Alt') { altHeld = true; }
    if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) { rotateHeld = true; viewportEl.style.cursor = 'alias'; }
    // Event auto-repeat yang menumpuk selama undo berjalan diabaikan (mencegah "undo berkali-kali sendiri")
    const histRepeatBlocked = e.repeat && (performance.now() - lastHistoryOpEnd < 150);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (histRepeatBlocked) return;
      if (e.shiftKey) redo(); else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); if (!histRepeatBlocked) redo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key === '0') { e.preventDefault(); fitCanvasToViewport(); return; }

    const k = e.key.toLowerCase();
    if (k === 'b') setTool('brush');
    else if (k === 'e') setTool('eraser');
    else if (k === 's') setTool('smudge');
    else if (k === 'g') setTool('fill');
    else if (k === 'i') setTool('eyedropper');
    else if (k === 'l') setTool('lasso');
    else if (k === 'v') setTool('transform');
    else if (k === 'u') setTool('shape');
    else if (k === 't') setTool('text');
    else if (k === 'h') setTool('hand');
    else if (k === 'j') document.getElementById('btn-jiggle-toggle').click();
    else if (k === '[' || (!e.ctrlKey && !e.metaKey && k === '-')) {
      const cur = state.tool === 'eraser' ? state.eraserSize : state.size;
      const step = cur <= 10 ? 1 : 3;
      const next = Math.max(1, cur - step);
      if (state.tool === 'eraser') state.eraserSize = next;
      else state.size = next;
      document.getElementById('inp-size').value = next;
      document.getElementById('lbl-size').textContent = next + ' px';
      syncRangeStepper('inp-size');
    } else if (k === ']' || (!e.ctrlKey && !e.metaKey && (k === '=' || k === '+'))) {
      const cur = state.tool === 'eraser' ? state.eraserSize : state.size;
      const step = cur < 10 ? 1 : 3;
      const next = Math.min(200, cur + step);
      if (state.tool === 'eraser') state.eraserSize = next;
      else state.size = next;
      document.getElementById('inp-size').value = next;
      document.getElementById('lbl-size').textContent = next + ' px';
      syncRangeStepper('inp-size');
    }
  });

  window.addEventListener('keyup', e => {
    if (e.code === 'Space') { spaceHeld = false; viewportEl.style.cursor = state.tool === 'hand' ? 'grab' : 'crosshair'; }
    if (e.key === 'Alt') { altHeld = false; }
    if (e.key.toLowerCase() === 'r') { rotateHeld = false; viewportEl.style.cursor = state.tool === 'hand' ? 'grab' : 'crosshair'; }
  });

  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    invalidateViewportRect();
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => { resizeRaf = 0; fitCanvasToViewport(); });
  });

  // --- MAIN ANIMATION & RENDER LOOP ---
  function tick(now) {
    const dt = (now - lastAnimTick) / 1000;
    lastAnimTick = now;

    const anyLayerAnim = layerManager.layers.some(l => Animator.shouldAnimateLayer(l, state.anim));

    if (anyLayerAnim && state.anim.playing) {
      const prevFrame = state.anim.frameIndex;
      state.anim.time += dt;
      state.anim.frameIndex = Math.floor(state.anim.time * (state.anim.speed || 8));
      if (!Animator.isSteppedStyle(state.anim.style)) {
        // Gaya kontinu merender ulang semua goresan tiap frame; di layar sentuh dibatasi ~30 fps
        if (!IS_COARSE_POINTER || now - lastContinuousAnimRender >= 32) {
          lastContinuousAnimRender = now;
          needsRender = true;
        }
      } else if (state.anim.frameIndex !== prevFrame) {
        needsRender = true;
      }
    }

    if (state.selectionMask) {
      overlayPhase = (overlayPhase + dt * 28) % 200;
      // Animasi "marching ants" cukup ~30 fps
      if (now - lastOverlayTick >= 32) {
        lastOverlayTick = now;
        renderOverlay();
      }
    }

    if (needsRender) {
      let livePreview = null;
      if (pointer.liveStrokes) {
        const animStrokeOpts = state.anim.enabled ? Animator.getStrokeAnimOptions(pointer.baseStroke, state.anim) : null;
        livePreview = {
          layerIndex: layerManager.activeIndex,
          strokes: pointer.liveStrokes,
          animOpts: animStrokeOpts
        };
      }
      layerManager.composite(mainCtx, state.anim, livePreview, true);
      needsRender = false;
    }

    requestAnimationFrame(tick);
  }

  // --- CUSTOM MULTI-COLOR BRUSH STUDIO & IMPORT ---
  let cbDraft = null;
  const cbTestCanvas = document.getElementById('cb-test-canvas');
  const cbTestCtx = cbTestCanvas.getContext('2d');
  const cbPadCanvas = document.getElementById('cb-stamp-pad');
  const cbPadCtx = cbPadCanvas.getContext('2d');
  let cbPadEraser = false;

  function makeDefaultCustomDraft(src = null) {
    if (src) return JSON.parse(JSON.stringify(src));
    return {
      id: 'custom-' + Date.now(),
      isCustom: true,
      name: 'Brush Multi-Warna',
      cat: 'custom',
      desc: 'Custom Multi-Warna',
      engine: 'custom',
      tipShape: 'round',
      stampDataUrl: null,
      stampFullColor: false,
      colorMode: 'cycle',
      colors: ['#ff2a85', '#6366f1', '#22d3ee'],
      useActiveAsFirst: false,
      defaultSize: 18,
      spacing: 0.1,
      hardness: 0.92,
      alphaMul: 1,
      pressureSize: 0.45,
      taperStart: 0.2,
      taperEnd: 0.25,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: true,
      scatterCount: 1
    };
  }

  function renderCbColorsList() {
    const box = document.getElementById('cb-colors-list');
    box.innerHTML = '';
    cbDraft.colors.forEach((hex, idx) => {
      const chip = document.createElement('div');
      chip.className = 'cb-color-chip';
      const inp = document.createElement('input');
      inp.type = 'color';
      inp.value = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#6366f1';
      inp.oninput = e => {
        cbDraft.colors[idx] = e.target.value;
        drawCbSamplePreview();
      };
      chip.appendChild(inp);
      if (cbDraft.colors.length > 1) {
        const rm = document.createElement('button');
        rm.textContent = '✕';
        rm.title = 'Hapus warna';
        rm.onclick = () => {
          cbDraft.colors.splice(idx, 1);
          renderCbColorsList();
          drawCbSamplePreview();
        };
        chip.appendChild(rm);
      }
      box.appendChild(chip);
    });
  }

  function drawCbSamplePreview() {
    cbTestCtx.clearRect(0, 0, cbTestCanvas.width, cbTestCanvas.height);
    const pts = [];
    const n = 34;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      pts.push({
        x: 34 + t * (cbTestCanvas.width - 68),
        y: cbTestCanvas.height / 2 + Math.sin(t * Math.PI * 2.4) * 24,
        p: 0.35 + Math.sin(t * Math.PI) * 0.65
      });
    }
    Brushes.renderStroke(cbTestCtx, {
      brushId: cbDraft.id,
      brushOverride: cbDraft,
      color: state.color,
      size: cbDraft.defaultSize,
      opacity: 1,
      taperStart: cbDraft.taperStart,
      taperEnd: cbDraft.taperEnd,
      spacing: cbDraft.spacing,
      jitter: cbDraft.jitter,
      hardness: cbDraft.hardness,
      seed: 123,
      points: pts
    });
  }

  function syncCbFormFromDraft() {
    document.getElementById('cb-name').value = cbDraft.name || 'Brush Custom';
    document.querySelectorAll('#cb-tip-grid [data-tip]').forEach(b => {
      b.classList.toggle('active', b.dataset.tip === cbDraft.tipShape);
    });
    document.getElementById('cb-color-mode').value = cbDraft.colorMode || 'cycle';
    document.getElementById('cb-use-active').checked = !!cbDraft.useActiveAsFirst;
    document.getElementById('cb-stamp-fullcolor').checked = !!cbDraft.stampFullColor;
    document.getElementById('cb-fullcolor-row').classList.toggle('hidden', cbDraft.tipShape !== 'image');

    const mapRange = (id, vid, val, suffix = '%') => {
      document.getElementById(id).value = val;
      document.getElementById(vid).textContent = val + suffix;
    };
    mapRange('cb-size', 'cb-v-size', Math.round(cbDraft.defaultSize || 18), ' px');
    mapRange('cb-spacing', 'cb-v-spacing', Math.round((cbDraft.spacing ?? 0.1) * 100));
    mapRange('cb-hard', 'cb-v-hard', Math.round((cbDraft.hardness ?? 0.9) * 100));
    mapRange('cb-alpha', 'cb-v-alpha', Math.round((cbDraft.alphaMul ?? 1) * 100));
    mapRange('cb-press', 'cb-v-press', Math.round((cbDraft.pressureSize ?? 0.45) * 100));
    mapRange('cb-ts', 'cb-v-ts', Math.round((cbDraft.taperStart ?? 0.2) * 100));
    mapRange('cb-te', 'cb-v-te', Math.round((cbDraft.taperEnd ?? 0.25) * 100));
    mapRange('cb-jpos', 'cb-v-jpos', Math.round((cbDraft.jitter ?? 0) * 100));
    mapRange('cb-jsize', 'cb-v-jsize', Math.round((cbDraft.sizeJitter ?? 0) * 100));
    mapRange('cb-jang', 'cb-v-jang', Math.round((cbDraft.angleJitter ?? 0) * 100));
    mapRange('cb-count', 'cb-v-count', cbDraft.scatterCount || 1, '');
    document.getElementById('cb-follow-angle').checked = cbDraft.followAngle !== false;

    renderCbColorsList();
    drawCbSamplePreview();
    syncAllRangeSteppers();
  }

  function openCustomBrushModal(editBrush = null) {
    closePopovers();
    const isEdit = !!(editBrush && editBrush.isCustom);
    cbDraft = makeDefaultCustomDraft(isEdit ? editBrush : null);
    document.getElementById('cb-modal-title').textContent = isEdit
      ? `Edit Custom Brush: ${editBrush.name}`
      : 'Buat Custom Brush (Multi-Warna)';
    document.getElementById('cb-delete').classList.toggle('hidden', !isEdit);
    document.getElementById('cb-stamp-pad-box').classList.add('hidden');
    syncCbFormFromDraft();
    document.getElementById('modal-custom-brush').classList.remove('hidden');
  }

  document.getElementById('btn-new-custom-brush').onclick = () => openCustomBrushModal(null);
  document.getElementById('qpop-btn-new-brush').onclick = () => openCustomBrushModal(null);

  document.getElementById('cb-name').oninput = e => { cbDraft.name = e.target.value; };
  document.querySelectorAll('#cb-tip-grid [data-tip]').forEach(btn => {
    btn.onclick = () => {
      cbDraft.tipShape = btn.dataset.tip;
      document.querySelectorAll('#cb-tip-grid [data-tip]').forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById('cb-fullcolor-row').classList.toggle('hidden', cbDraft.tipShape !== 'image');
      drawCbSamplePreview();
    };
  });

  document.getElementById('cb-color-mode').onchange = e => {
    cbDraft.colorMode = e.target.value;
    if (cbDraft.colorMode === 'stamp-color') cbDraft.stampFullColor = true;
    drawCbSamplePreview();
  };
  document.getElementById('cb-use-active').onchange = e => { cbDraft.useActiveAsFirst = e.target.checked; drawCbSamplePreview(); };
  document.getElementById('cb-stamp-fullcolor').onchange = e => { cbDraft.stampFullColor = e.target.checked; drawCbSamplePreview(); };
  document.getElementById('cb-add-color').onclick = () => {
    if (cbDraft.colors.length >= 6) return toast('Maksimal 6 warna per brush');
    const extras = ['#facc15', '#4ade80', '#f97316', '#ec4899', '#22d3ee', '#a855f7'];
    cbDraft.colors.push(extras[cbDraft.colors.length % extras.length]);
    renderCbColorsList();
    drawCbSamplePreview();
    syncAllRangeSteppers();
  };

  const bindCbSlider = (id, vid, prop, scale = 1, suffix = '%') => {
    document.getElementById(id).oninput = e => {
      const val = +e.target.value;
      cbDraft[prop] = val * scale;
      document.getElementById(vid).textContent = val + suffix;
      drawCbSamplePreview();
    };
  };
  bindCbSlider('cb-size', 'cb-v-size', 'defaultSize', 1, ' px');
  bindCbSlider('cb-spacing', 'cb-v-spacing', 'spacing', 0.01);
  bindCbSlider('cb-hard', 'cb-v-hard', 'hardness', 0.01);
  bindCbSlider('cb-alpha', 'cb-v-alpha', 'alphaMul', 0.01);
  bindCbSlider('cb-press', 'cb-v-press', 'pressureSize', 0.01);
  bindCbSlider('cb-ts', 'cb-v-ts', 'taperStart', 0.01);
  bindCbSlider('cb-te', 'cb-v-te', 'taperEnd', 0.01);
  bindCbSlider('cb-jpos', 'cb-v-jpos', 'jitter', 0.01);
  bindCbSlider('cb-jsize', 'cb-v-jsize', 'sizeJitter', 0.01);
  bindCbSlider('cb-jang', 'cb-v-jang', 'angleJitter', 0.01);
  bindCbSlider('cb-count', 'cb-v-count', 'scatterCount', 1, '');
  document.getElementById('cb-follow-angle').onchange = e => { cbDraft.followAngle = e.target.checked; drawCbSamplePreview(); };

  // Live interactive drawing on Test Canvas inside Custom Brush Modal
  let cbTesting = false;
  let cbTestPts = [];
  function cbTestPoint(e) {
    const r = cbTestCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * cbTestCanvas.width,
      y: ((e.clientY - r.top) / r.height) * cbTestCanvas.height,
      p: e.pressure > 0 ? e.pressure : 0.7
    };
  }
  cbTestCanvas.addEventListener('pointerdown', e => {
    cbTesting = true;
    cbTestCanvas.setPointerCapture(e.pointerId);
    cbTestPts = [cbTestPoint(e)];
    cbTestCtx.clearRect(0, 0, cbTestCanvas.width, cbTestCanvas.height);
  });
  cbTestCanvas.addEventListener('pointermove', e => {
    if (!cbTesting) return;
    cbTestPts.push(cbTestPoint(e));
    cbTestCtx.clearRect(0, 0, cbTestCanvas.width, cbTestCanvas.height);
    Brushes.renderStroke(cbTestCtx, {
      brushId: cbDraft.id,
      brushOverride: cbDraft,
      color: state.color,
      size: cbDraft.defaultSize,
      opacity: 1,
      taperStart: cbDraft.taperStart,
      taperEnd: cbDraft.taperEnd,
      spacing: cbDraft.spacing,
      jitter: cbDraft.jitter,
      hardness: cbDraft.hardness,
      seed: 123,
      points: cbTestPts
    });
  });
  cbTestCanvas.addEventListener('pointerup', () => { cbTesting = false; });
  document.getElementById('cb-clear-test').onclick = drawCbSamplePreview;

  // Mini Stamp Drawing Pad (draw your own multi-color tip!)
  let cbPadDrawing = false;
  let cbPadLast = null;
  document.getElementById('cb-btn-draw-tip').onclick = () => {
    const box = document.getElementById('cb-stamp-pad-box');
    box.classList.toggle('hidden');
  };
  document.getElementById('cb-pad-eraser').onclick = e => {
    cbPadEraser = !cbPadEraser;
    e.target.classList.toggle('active', cbPadEraser);
  };
  document.getElementById('cb-pad-clear').onclick = () => cbPadCtx.clearRect(0, 0, cbPadCanvas.width, cbPadCanvas.height);

  function padPos(e) {
    const r = cbPadCanvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * cbPadCanvas.width,
      y: ((e.clientY - r.top) / r.height) * cbPadCanvas.height
    };
  }
  cbPadCanvas.addEventListener('pointerdown', e => {
    cbPadDrawing = true;
    cbPadCanvas.setPointerCapture(e.pointerId);
    cbPadLast = padPos(e);
    cbPadCtx.save();
    cbPadCtx.globalCompositeOperation = cbPadEraser ? 'destination-out' : 'source-over';
    cbPadCtx.fillStyle = document.getElementById('cb-pad-color').value;
    const rad = +document.getElementById('cb-pad-size').value / 2;
    cbPadCtx.beginPath(); cbPadCtx.arc(cbPadLast.x, cbPadLast.y, rad, 0, Math.PI * 2); cbPadCtx.fill();
    cbPadCtx.restore();
  });
  cbPadCanvas.addEventListener('pointermove', e => {
    if (!cbPadDrawing) return;
    const p = padPos(e);
    cbPadCtx.save();
    cbPadCtx.globalCompositeOperation = cbPadEraser ? 'destination-out' : 'source-over';
    cbPadCtx.strokeStyle = document.getElementById('cb-pad-color').value;
    cbPadCtx.lineWidth = +document.getElementById('cb-pad-size').value;
    cbPadCtx.lineCap = 'round';
    cbPadCtx.beginPath(); cbPadCtx.moveTo(cbPadLast.x, cbPadLast.y); cbPadCtx.lineTo(p.x, p.y); cbPadCtx.stroke();
    cbPadCtx.restore();
    cbPadLast = p;
  });
  cbPadCanvas.addEventListener('pointerup', () => { cbPadDrawing = false; });

  document.getElementById('cb-pad-apply').onclick = () => {
    const url = cbPadCanvas.toDataURL('image/png');
    cbDraft.tipShape = 'image';
    cbDraft.stampDataUrl = url;
    cbDraft.stampFullColor = true;
    cbDraft.colorMode = 'stamp-color';
    Brushes.warmStampCache(url, drawCbSamplePreview);
    syncCbFormFromDraft();
    document.getElementById('cb-stamp-pad-box').classList.add('hidden');
    toast('Tip gambar kustom diterapkan!');
  };

  // Upload PNG tip inside Custom Brush Modal
  document.getElementById('cb-btn-upload-tip').onclick = () => document.getElementById('cb-inp-upload-tip').click();
  document.getElementById('cb-inp-upload-tip').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      cbDraft.tipShape = 'image';
      cbDraft.stampDataUrl = ev.target.result;
      cbDraft.stampFullColor = true;
      cbDraft.colorMode = 'stamp-color';
      Brushes.warmStampCache(ev.target.result, drawCbSamplePreview);
      syncCbFormFromDraft();
      toast('Gambar tip diunggah!');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  function extractLayerAsBrushTip(layer, selMask = null) {
    layerManager.ensureStaticCache(layer);
    const src = layer.cacheCanvas;
    const ctx = src.getContext('2d');
    const w = src.width, h = src.height;
    const d = ctx.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pos = y * w + x;
        if (selMask && !selMask[pos]) continue;
        if (d[pos * 4 + 3] > 12) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX) return null;
    const bw = maxX - minX + 1, bh = maxY - minY + 1;
    const side = Math.max(bw, bh);
    const out = document.createElement('canvas');
    out.width = 160; out.height = 160;
    const oCtx = out.getContext('2d');
    const sc = 148 / side;
    const dw = bw * sc, dh = bh * sc;
    if (selMask) {
      const masked = document.createElement('canvas');
      masked.width = w; masked.height = h;
      const mCtx = masked.getContext('2d');
      const mImg = mCtx.createImageData(w, h);
      for (let i = 0; i < w * h; i++) {
        if (selMask[i]) {
          const p = i * 4;
          mImg.data[p] = d[p]; mImg.data[p + 1] = d[p + 1]; mImg.data[p + 2] = d[p + 2]; mImg.data[p + 3] = d[p + 3];
        }
      }
      mCtx.putImageData(mImg, 0, 0);
      oCtx.drawImage(masked, minX, minY, bw, bh, (160 - dw) / 2, (160 - dh) / 2, dw, dh);
    } else {
      oCtx.drawImage(src, minX, minY, bw, bh, (160 - dw) / 2, (160 - dh) / 2, dw, dh);
    }
    return out.toDataURL('image/png');
  }

  // Grab Tip directly from Active Canvas Layer (or Selection)!
  document.getElementById('cb-btn-from-layer').onclick = () => {
    const url = extractLayerAsBrushTip(layerManager.activeLayer, state.selectionMask);
    if (!url) return toast('Layer / area seleksi masih kosong!');
    cbDraft.tipShape = 'image';
    cbDraft.stampDataUrl = url;
    cbDraft.stampFullColor = true;
    cbDraft.colorMode = 'stamp-color';
    Brushes.warmStampCache(url, drawCbSamplePreview);
    syncCbFormFromDraft();
    toast(state.selectionMask ? 'Area seleksi dijadikan tip brush!' : 'Gambar di layer dijadikan tip brush!');
  };

  // Paint-on-Canvas-to-Brush Mode (like ibisPaint)
  let brushCaptureSession = null;

  function startCanvasBrushCapture(keepDraft = false) {
    if (brushCaptureSession) return;
    if (!keepDraft || !cbDraft) cbDraft = makeDefaultCustomDraft(null);
    document.getElementById('modal-custom-brush').classList.add('hidden');
    closePopovers();
    if (window.innerWidth <= 960) setDrawerOpen(false);

    const prevVis = layerManager.layers.map(l => l.visible);
    const prevIdx = layerManager.activeIndex;
    layerManager.layers.forEach(l => { l.visible = false; });

    const tipLayer = layerManager.createLayer('Lukis Tip Brush');
    layerManager.layers.push(tipLayer);
    layerManager.activeIndex = layerManager.layers.length - 1;
    brushCaptureSession = { tipLayerId: tipLayer.id, prevVis, prevIdx };

    document.getElementById('brush-capture-hud').classList.remove('hidden');
    setTool('brush');
    refreshLayerUI();
    needsRender = true;
    toast('Lukis bentuk brush di kanvas, lalu klik "Jadikan Brush"!');
  }

  function restoreCanvasCaptureSession() {
    if (!brushCaptureSession) return;
    const { tipLayerId, prevVis, prevIdx } = brushCaptureSession;
    const idx = layerManager.layers.findIndex(l => l.id === tipLayerId);
    if (idx >= 0) layerManager.layers.splice(idx, 1);
    layerManager.layers.forEach((l, i) => {
      l.visible = prevVis[i] !== undefined ? prevVis[i] : true;
    });
    layerManager.activeIndex = Math.max(0, Math.min(prevIdx, layerManager.layers.length - 1));
    brushCaptureSession = null;
    document.getElementById('brush-capture-hud').classList.add('hidden');
    refreshLayerUI();
    needsRender = true;
  }

  document.getElementById('btn-paint-as-brush').onclick = () => startCanvasBrushCapture(false);
  document.getElementById('cb-btn-paint-canvas').onclick = () => startCanvasBrushCapture(true);

  document.getElementById('bcap-cancel').onclick = () => {
    restoreCanvasCaptureSession();
    toast('Mode lukis brush dibatalkan');
  };

  document.getElementById('bcap-finish').onclick = () => {
    if (!brushCaptureSession) return;
    const tipLayer = layerManager.layers.find(l => l.id === brushCaptureSession.tipLayerId);
    const url = tipLayer ? extractLayerAsBrushTip(tipLayer, null) : null;
    if (!url) return toast('Kanvas masih kosong! Gambar sesuatu dulu sebelum menekan Jadikan Brush.');
    restoreCanvasCaptureSession();
    if (!cbDraft) cbDraft = makeDefaultCustomDraft(null);
    cbDraft.tipShape = 'image';
    cbDraft.stampDataUrl = url;
    cbDraft.stampFullColor = true;
    cbDraft.colorMode = 'stamp-color';
    Brushes.warmStampCache(url, drawCbSamplePreview);
    document.getElementById('cb-modal-title').textContent = 'Custom Brush dari Lukisan Kanvas';
    document.getElementById('cb-delete').classList.add('hidden');
    document.getElementById('cb-stamp-pad-box').classList.add('hidden');
    syncCbFormFromDraft();
    document.getElementById('modal-custom-brush').classList.remove('hidden');
    toast('Lukisan berhasil diambil menjadi tip brush!');
  };

  document.getElementById('cb-save').onclick = () => {
    const modeLabels = {
      single: '1 Warna',
      cycle: 'Gradasi Multi-Warna',
      parallel: 'Paralel Multi-Warna',
      outline: 'Inti + Outline',
      random: 'Acak Multi-Warna',
      'stamp-color': 'Stempel Multi-Warna'
    };
    cbDraft.name = (document.getElementById('cb-name').value || 'Brush Custom').trim();
    cbDraft.desc = `Custom • ${modeLabels[cbDraft.colorMode] || 'Multi-Warna'} (${cbDraft.colors.length} warna)`;
    const saved = Brushes.upsertCustomBrush(cbDraft);
    state.brushCat = 'custom';
    renderBrushCategoryPills();
    renderQuickBrushCats();
    selectBrush(saved.id);
    document.getElementById('modal-custom-brush').classList.add('hidden');
    toast(`Brush "${saved.name}" disimpan & aktif!`);
  };

  document.getElementById('cb-delete').onclick = () => {
    if (Brushes.deleteCustomBrush(cbDraft.id)) {
      if (state.brushId === cbDraft.id) selectBrush('felt-pen');
      renderBrushCategoryPills();
      renderBrushList();
      renderQuickBrushCats();
      renderQuickBrushGrid();
      document.getElementById('modal-custom-brush').classList.add('hidden');
      toast('Custom brush dihapus');
    }
  };

  document.getElementById('cb-export-one').onclick = () => {
    const json = Brushes.exportCustomBrush(cbDraft);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(cbDraft.name || 'brush').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ibisbrush.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast('File brush .json diunduh');
  };

  // --- IMPORT BRUSH MODAL (FILE + IBISPAINT QR CODE) ---
  let qrCamStream = null;
  let qrScanTimer = null;
  let qrUploadedImg = null;

  function stopQrCamera() {
    if (qrScanTimer) { clearInterval(qrScanTimer); qrScanTimer = null; }
    if (qrCamStream) {
      qrCamStream.getTracks().forEach(t => t.stop());
      qrCamStream = null;
    }
    document.getElementById('qr-cam-box').classList.add('hidden');
  }

  function setQrStatus(msg, tone = '') {
    const box = document.getElementById('qr-status-box');
    box.textContent = msg;
    box.className = 'qr-status-box' + (tone ? ' ' + tone : '');
    box.classList.remove('hidden');
  }

  function switchImportTab(tabName) {
    document.querySelectorAll('.imp-tab').forEach(b => b.classList.toggle('active', b.dataset.imptab === tabName));
    document.getElementById('imp-pane-file').classList.toggle('active', tabName === 'file');
    document.getElementById('imp-pane-qr').classList.toggle('active', tabName === 'qr');
    if (tabName !== 'qr') stopQrCamera();
  }
  document.querySelectorAll('.imp-tab').forEach(b => {
    b.onclick = () => switchImportTab(b.dataset.imptab);
  });

  function openImportBrushModal() {
    closePopovers();
    document.getElementById('qr-status-box').classList.add('hidden');
    document.getElementById('modal-import-brush').classList.remove('hidden');
  }
  document.getElementById('btn-open-import-brush').onclick = openImportBrushModal;
  document.getElementById('qpop-btn-import-brush').onclick = openImportBrushModal;
  document.querySelectorAll('[data-close="modal-import-brush"]').forEach(btn => {
    btn.addEventListener('click', stopQrCamera);
  });

  function processQrPayload(rawText) {
    const txt = (rawText || '').trim();
    if (!txt) return setQrStatus('Tempel link/teks QR atau unggah gambar QR terlebih dahulu.', 'warn');

    // 1. Try direct JSON or Base64 JSON (IbisMotion / open JSON brush)
    try {
      let jsonStr = txt;
      if (!txt.startsWith('{') && !txt.startsWith('[') && /^[A-Za-z0-9+/=]+$/.test(txt)) {
        jsonStr = atob(txt);
      }
      if (jsonStr.startsWith('{') || jsonStr.startsWith('[')) {
        const parsed = JSON.parse(jsonStr);
        const arr = Array.isArray(parsed) ? parsed : (parsed.brushes || [parsed]);
        const imported = [];
        for (const item of arr) {
          if (item && item.name) {
            imported.push(Brushes.upsertCustomBrush({
              ...item,
              id: 'custom-qr-' + Date.now() + '-' + Math.floor(Math.random() * 999)
            }));
          }
        }
        if (imported.length > 0) {
          state.brushCat = 'custom';
          qpopBrushCat = 'custom';
          renderBrushCategoryPills();
          renderQuickBrushCats();
          selectBrush(imported[0].id);
          document.getElementById('modal-import-brush').classList.add('hidden');
          stopQrCamera();
          toast(`Berhasil mengimpor ${imported.length} brush dari QR!`);
          return;
        }
      }
    } catch (_) { /* not JSON, try ibisPaint URL parsing */ }

    // 2. Parse ibisPaint URL / ibispaint:// scheme
    const isIbis = /ibispaint/i.test(txt) || /^https?:\/\//i.test(txt);
    if (isIbis) {
      let name = 'Brush ibisPaint QR';
      let size = 16;
      let spacing = 0.1;
      let opacity = 1;
      let jitter = 0;
      let colors = ['#111111'];

      try {
        const urlObj = new URL(txt.replace(/^ibispaint:\/\//i, 'https://ibispaint.local/'));
        const p = urlObj.searchParams;
        if (p.get('name') || p.get('title') || p.get('brushName')) {
          name = (p.get('name') || p.get('title') || p.get('brushName')).slice(0, 28);
        }
        if (p.get('size') || p.get('thickness')) size = Math.max(2, Math.min(120, +(p.get('size') || p.get('thickness')) || 16));
        if (p.get('spacing')) spacing = Math.max(0.03, Math.min(1.5, +p.get('spacing') / 100 || 0.1));
        if (p.get('opacity')) opacity = Math.max(0.1, Math.min(1, +p.get('opacity') / 100 || 1));
        if (p.get('jitter')) jitter = Math.max(0, Math.min(1, +p.get('jitter') / 100 || 0));
        if (p.get('colors')) {
          const cols = p.get('colors').split(',').filter(c => /^#[0-9a-fA-F]{6}$/.test(c.trim()));
          if (cols.length) colors = cols;
        }
      } catch (_) {}

      const draft = makeDefaultCustomDraft({
        id: 'custom-ibisqr-' + Date.now(),
        isCustom: true,
        name,
        cat: 'custom',
        desc: 'Diadaptasi dari QR ibisPaint',
        engine: 'custom',
        tipShape: 'round',
        colorMode: colors.length > 1 ? 'cycle' : 'single',
        colors,
        useActiveAsFirst: colors.length === 1,
        defaultSize: size,
        spacing,
        hardness: 0.9,
        alphaMul: opacity,
        pressureSize: 0.55,
        taperStart: 0.3,
        taperEnd: 0.35,
        jitter,
        sizeJitter: 0,
        angleJitter: 0,
        followAngle: true,
        scatterCount: 1
      });

      setQrStatus(
        'QR ibisPaint terbaca! Catatan: data biner/server internal ibisPaint bersifat proprietary & tidak bisa diunduh langsung dari browser. Pengaturan yang terbaca sudah dimasukkan ke Custom Brush Studio — Anda bisa langsung menyesuaikan atau klik "Lukis di Kanvas" / "Ambil Gambar Tip dari Kartu".',
        'warn'
      );
      stopQrCamera();
      document.getElementById('modal-import-brush').classList.add('hidden');
      openCustomBrushModal(draft);
      toast('Parameter QR dibuka di Custom Brush Studio');
      return;
    }

    setQrStatus('Format teks QR tidak dikenali sebagai data brush ibisPaint atau JSON IbisMotion.', 'warn');
  }

  async function scanQrFromImageElement(imgEl) {
    if ('BarcodeDetector' in global) {
      try {
        const detector = new global.BarcodeDetector({ formats: ['qr_code'] });
        const codes = await detector.detect(imgEl);
        if (codes && codes.length > 0 && codes[0].rawValue) {
          document.getElementById('qr-raw-text').value = codes[0].rawValue;
          setQrStatus('QR Code berhasil dipindai: ' + codes[0].rawValue.slice(0, 90), 'ok');
          processQrPayload(codes[0].rawValue);
          return;
        }
        setQrStatus('QR Code tidak terdeteksi di gambar ini. Anda dapat menempel hasil scan QR secara manual di bawah, atau klik "Ambil Gambar Tip dari Kartu".', 'warn');
      } catch (err) {
        setQrStatus('Gagal memindai QR: ' + err.message, 'warn');
      }
    } else {
      setQrStatus('Browser desktop ini belum mendukung API BarcodeDetector bawaan. Scan QR dengan HP/Google Lens lalu tempel link/teksnya di kotak di bawah, atau klik "Ambil Gambar Tip dari Kartu".', 'warn');
    }
  }

  document.getElementById('qr-browse-btn').onclick = () => document.getElementById('qr-file-input').click();
  document.getElementById('qr-file-input').onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        qrUploadedImg = img;
        document.getElementById('qr-use-card-tip').classList.remove('hidden');
        scanQrFromImageElement(img);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  document.getElementById('qr-use-card-tip').onclick = () => {
    if (!qrUploadedImg) return;
    // Extract central / preview portion or full card into custom brush studio so user can use/clean it
    const maxD = 160;
    const sc = Math.min(1, maxD / Math.max(qrUploadedImg.width, qrUploadedImg.height));
    const w = Math.max(16, Math.round(qrUploadedImg.width * sc));
    const h = Math.max(16, Math.round(qrUploadedImg.height * sc));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(qrUploadedImg, 0, 0, w, h);
    const idata = ctx.getImageData(0, 0, w, h);
    const d = idata.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const alpha = Math.max(0, Math.min(255, Math.round((255 - lum) * 1.3)));
      d[i] = 0; d[i + 1] = 0; d[i + 2] = 0; d[i + 3] = alpha;
    }
    ctx.putImageData(idata, 0, 0);
    const draft = makeDefaultCustomDraft({
      id: 'custom-card-' + Date.now(),
      isCustom: true,
      name: 'Brush Kartu ibisPaint',
      cat: 'custom',
      desc: 'Tip diekstrak dari gambar kartu',
      engine: 'custom',
      tipShape: 'image',
      stampDataUrl: c.toDataURL('image/png'),
      stampFullColor: false,
      colorMode: 'single',
      colors: ['#111111'],
      useActiveAsFirst: true,
      defaultSize: 28,
      spacing: 0.16,
      hardness: 0.9,
      alphaMul: 1,
      pressureSize: 0.45,
      taperStart: 0.1,
      taperEnd: 0.1,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: false,
      scatterCount: 1
    });
    document.getElementById('modal-import-brush').classList.add('hidden');
    openCustomBrushModal(draft);
  };

  document.getElementById('qr-cam-btn').onclick = async () => {
    if (!('BarcodeDetector' in global)) {
      return setQrStatus('Scan kamera otomatis memerlukan browser dengan BarcodeDetector (Chrome Android / Chromium). Anda dapat tempel hasil scan QR di kotak bawah.', 'warn');
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      return setQrStatus('Kamera tidak tersedia di perangkat/browser ini.', 'warn');
    }
    try {
      qrCamStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const video = document.getElementById('qr-video');
      video.srcObject = qrCamStream;
      document.getElementById('qr-cam-box').classList.remove('hidden');
      const detector = new global.BarcodeDetector({ formats: ['qr_code'] });
      qrScanTimer = setInterval(async () => {
        if (video.readyState < 2) return;
        try {
          const codes = await detector.detect(video);
          if (codes && codes.length > 0 && codes[0].rawValue) {
            document.getElementById('qr-raw-text').value = codes[0].rawValue;
            stopQrCamera();
            processQrPayload(codes[0].rawValue);
          }
        } catch (_) {}
      }, 280);
    } catch (err) {
      setQrStatus('Izin kamera ditolak / gagal: ' + err.message, 'warn');
    }
  };
  document.getElementById('qr-cam-stop').onclick = stopQrCamera;
  document.getElementById('qr-parse-btn').onclick = () => processQrPayload(document.getElementById('qr-raw-text').value);

  const impInput = document.getElementById('imp-file-input');
  const impDrop = document.getElementById('imp-dropzone');
  document.getElementById('imp-browse-btn').onclick = () => impInput.click();

  async function handleBrushImport(files) {
    if (!files || !files.length) return;
    try {
      const imported = await Brushes.importBrushFiles(files, {
        extractAlpha: document.getElementById('imp-extract-alpha').checked,
        fullColor: document.getElementById('imp-full-color').checked
      });
      if (imported.length > 0) {
        state.brushCat = 'custom';
        qpopBrushCat = 'custom';
        renderBrushCategoryPills();
        renderQuickBrushCats();
        selectBrush(imported[0].id);
        document.getElementById('modal-import-brush').classList.add('hidden');
        toast(`Berhasil mengimpor ${imported.length} brush!`);
      }
    } catch (err) {
      toast('Gagal impor: ' + err.message);
    }
  }

  impInput.onchange = e => { handleBrushImport(e.target.files); e.target.value = ''; };
  impDrop.addEventListener('dragover', e => { e.preventDefault(); impDrop.classList.add('dragover'); });
  impDrop.addEventListener('dragleave', () => impDrop.classList.remove('dragover'));
  impDrop.addEventListener('drop', e => {
    e.preventDefault();
    impDrop.classList.remove('dragover');
    handleBrushImport(e.dataTransfer.files);
  });

  document.getElementById('imp-export-all').onclick = () => {
    const list = Brushes.getCustomList();
    if (!list.length) return toast('Belum ada custom brush untuk diekspor');
    const json = Brushes.exportAllCustomBrushes();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ibismotion-custom-brushes-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 500);
    toast(`${list.length} custom brush diekspor!`);
  };

  // --- SIMPAN & SIMPAN OTOMATIS ---
  function syncStrokeCounter() {
    for (const l of layerManager.layers) {
      for (const s of l.strokes) if (s.id >= strokeSeqCounter) strokeSeqCounter = s.id + 1;
    }
  }

  // Terapkan proyek yang baru dimuat ke tampilan
  function afterProjectLoaded() {
    history.undo = []; history.redo = [];
    updateHistoryButtons();
    state.selectionMask = state.selectionBounds = state.selectionShape = null;
    document.getElementById('selection-actions').classList.add('hidden');
    syncStrokeCounter();
    initCanvasBuffers();
    renderOverlay();
    refreshLayerUI();
  }

  const appEl = document.getElementById('app');
  const autoSave = STUDIO.AutoSave.create({
    button: document.getElementById('btn-save'),
    toast,
    getLayerManager: () => layerManager,
    getAnim: () => state.anim,
    isBusy: () => pointer.active,
    // Saat transform / lukis brush, isi layer sedang sementara: jangan disimpan
    isBlocked: () => !!state.transform || !!brushCaptureSession,
    restore: async data => {
      await layerManager.deserialize(data);
      const a = Object.assign(state.anim, data.anim);
      const set = (key, value, label) => {
        document.getElementById('inp-anim-' + key).value = value;
        document.getElementById('val-anim-' + key).textContent = label;
      };
      set('speed', a.speed, a.speed + ' fps');
      set('thickness', Math.round(a.thickness * 100), Math.round(a.thickness * 100) + '%');
      set('amp', a.amplitude, a.amplitude + ' px');
      set('frames', a.loopFrames, a.loopFrames);
      syncAllRangeSteppers();
      document.querySelectorAll('[data-anim-scope]').forEach(b => b.classList.toggle('active', b.dataset.animScope === a.scope));
      const playing = a.playing;
      setAnimEnabled(a.enabled);
      a.playing = playing;
      syncPlayPauseIcons();
      renderAnimStyles();
      afterProjectLoaded();
    }
  });

  // Kanvas baru / buka file akan menggantikan simpanan otomatis
  function confirmReplace() {
    const hasContent = layerManager.layers.length > 2 ||
      layerManager.layers.some(l => l.strokes.length || l.baseVer > 0);
    return !hasContent || confirm('Gambar sekarang akan diganti, termasuk simpanan otomatisnya. Lanjutkan?\n\nBatalkan dulu bila ingin mencadangkannya lewat Ekspor → Simpan Proyek (.json).');
  }

  // --- INIT ---
  function bootstrap() {
    if (window.innerWidth <= 960) {
      document.getElementById('right-drawer').classList.add('collapsed');
    } else {
      document.getElementById('btn-toggle-drawer').classList.add('active');
    }
    initCanvasBuffers();
    renderBrushCategoryPills();
    renderBrushList();
    renderQuickBrushCats();
    renderQuickBrushGrid();
    selectBrush('felt-pen');
    renderAnimStyles();
    syncColorUI();
    renderSwatches();
    refreshLayerUI();
    updateHistoryButtons();
    enhanceRangeSteppers(document);
    requestAnimationFrame(tick);
    // Kunci input sampai gambar tersimpan selesai dimuat
    appEl.inert = true;
    autoSave.start().finally(() => { appEl.inert = false; });
  }

  bootstrap();
})(window);
