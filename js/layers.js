(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  let _uid = 1;
  function nextId() { return 'L' + (_uid++); }

  function createCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  // Perangkat sentuh / RAM kecil mendapat anggaran memori cache animasi yang lebih hemat.
  const IS_LOW_MEM = (() => {
    try {
      const coarse = !!(global.matchMedia && global.matchMedia('(pointer: coarse)').matches);
      const dm = global.navigator && global.navigator.deviceMemory;
      return coarse || (!!dm && dm <= 4);
    } catch (e) { return false; }
  })();
  const ANIM_CACHE_BUDGET = (IS_LOW_MEM ? 96 : 288) * 1024 * 1024;

  class LayerManager {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.bgColor = '#ffffff'; // '#ffffff' | 'transparent' | hex
      this.layers = [];
      this.activeIndex = 0;

      // Offscreen buffers for clipping masks & raster boil
      this._groupBuf = createCanvas(width, height);
      this._clipBuf = createCanvas(width, height);
      this._compBuf = createCanvas(width, height);
    }

    initDefault() {
      this.layers = [];
      const bg = this.createLayer('Latar / Sketsa');
      const ink = this.createLayer('Lineart (Layer 2)');
      this.layers.push(bg, ink);
      this.activeIndex = 1;
    }

    createLayer(name) {
      const layer = {
        id: nextId(),
        name: name || `Layer ${this.layers.length + 1}`,
        visible: true,
        opacity: 1,
        blendMode: 'source-over',
        clipped: false,
        alphaLock: false,
        animMode: 'inherit', // 'inherit' | 'on' | 'off'
        baseCanvas: createCanvas(this.width, this.height),
        cacheCanvas: createCanvas(this.width, this.height),
        cacheDirty: true,
        strokes: [],
        animFrameCache: new Map(), // frameKey -> canvas (LRU)
        animCacheSig: '',
        // --- penanda performa (tidak mengubah perilaku) ---
        baseVer: 0,            // naik setiap kali baseCanvas berpotensi diubah (getContext dipanggil)
        cachedStrokeCount: 0,  // jumlah goresan yang sudah tergambar di cacheCanvas
        cacheRev: 0,           // naik setiap isi cacheCanvas berubah (untuk cache thumbnail)
        _thumbs: null
      };
      // Semua modifikasi piksel baseCanvas wajib lewat getContext('2d'); dengan membungkusnya,
      // snapshot undo cukup menyalin kanvas ketika benar-benar berubah (copy-on-write).
      const base = layer.baseCanvas;
      const nativeGetContext = base.getContext;
      base.getContext = function () {
        layer.baseVer++;
        return nativeGetContext.apply(this, arguments);
      };
      return layer;
    }

    get activeLayer() {
      return this.layers[this.activeIndex] || this.layers[0];
    }

    resize(w, h, bgColor) {
      this.width = w;
      this.height = h;
      if (bgColor !== undefined) this.bgColor = bgColor;
      this._groupBuf = createCanvas(w, h);
      this._clipBuf = createCanvas(w, h);
      this._compBuf = createCanvas(w, h);
    }

    invalidateLayer(layer) {
      if (!layer) return;
      layer.cacheDirty = true;
      layer.animFrameCache.clear();
    }

    invalidateAllAnimCaches() {
      for (const l of this.layers) {
        l.animFrameCache.clear();
      }
    }

    addLayer(name) {
      const layer = this.createLayer(name);
      this.layers.splice(this.activeIndex + 1, 0, layer);
      this.activeIndex = this.activeIndex + 1;
      return layer;
    }

    duplicateActive() {
      const src = this.activeLayer;
      if (!src) return null;
      const copy = this.createLayer(src.name + ' Salinan');
      copy.visible = src.visible;
      copy.opacity = src.opacity;
      copy.blendMode = src.blendMode;
      copy.clipped = src.clipped;
      copy.alphaLock = src.alphaLock;
      copy.animMode = src.animMode;
      copy.baseCanvas.getContext('2d').drawImage(src.baseCanvas, 0, 0);
      copy.strokes = JSON.parse(JSON.stringify(src.strokes));
      this.layers.splice(this.activeIndex + 1, 0, copy);
      this.activeIndex++;
      return copy;
    }

    deleteActive() {
      if (this.layers.length <= 1) return false;
      this.layers.splice(this.activeIndex, 1);
      this.activeIndex = Math.max(0, Math.min(this.activeIndex, this.layers.length - 1));
      if (this.layers[0]) this.layers[0].clipped = false;
      return true;
    }

    clearActive() {
      const l = this.activeLayer;
      if (!l) return;
      l.baseCanvas.getContext('2d').clearRect(0, 0, this.width, this.height);
      l.strokes = [];
      this.invalidateLayer(l);
    }

    moveActive(delta) {
      const idx = this.activeIndex;
      const target = idx + delta;
      if (target < 0 || target >= this.layers.length) return false;
      const [item] = this.layers.splice(idx, 1);
      this.layers.splice(target, 0, item);
      this.activeIndex = target;
      if (this.layers[0]) this.layers[0].clipped = false;
      return true;
    }

    mergeDown() {
      if (this.activeIndex <= 0) return false;
      const top = this.layers[this.activeIndex];
      const bottom = this.layers[this.activeIndex - 1];
      this.ensureStaticCache(bottom);
      this.ensureStaticCache(top);

      const bCtx = bottom.baseCanvas.getContext('2d');
      // Bake bottom strokes into bottom.baseCanvas first
      bCtx.clearRect(0, 0, this.width, this.height);
      bCtx.drawImage(bottom.cacheCanvas, 0, 0);
      bottom.strokes = [];

      bCtx.save();
      bCtx.globalAlpha = top.opacity;
      bCtx.globalCompositeOperation = top.blendMode || 'source-over';
      bCtx.drawImage(top.cacheCanvas, 0, 0);
      bCtx.restore();

      this.invalidateLayer(bottom);
      this.layers.splice(this.activeIndex, 1);
      this.activeIndex--;
      return true;
    }

    _paintStrokeToCache(ctx, layer, s) {
      if (layer.alphaLock && !s.isEraser) {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        STUDIO.Brushes.renderStroke(ctx, s, null);
        ctx.restore();
      } else {
        STUDIO.Brushes.renderStroke(ctx, s, null);
      }
    }

    ensureStaticCache(layer) {
      const strokes = layer.strokes;
      if (layer.cacheDirty) {
        // Rebuild penuh: base + seluruh goresan
        const ctx = layer.cacheCanvas.getContext('2d');
        ctx.clearRect(0, 0, this.width, this.height);
        ctx.drawImage(layer.baseCanvas, 0, 0);
        for (let i = 0; i < strokes.length; i++) this._paintStrokeToCache(ctx, layer, strokes[i]);
        layer.cachedStrokeCount = strokes.length;
        layer.cacheDirty = false;
        layer.cacheRev++;
        return layer.cacheCanvas;
      }
      // Cache masih valid, tapi mungkin ada goresan baru yang cuma ditambahkan di akhir:
      // gambar hanya goresan baru (hasil piksel identik dengan rebuild penuh).
      if (layer.cachedStrokeCount < strokes.length) {
        const ctx = layer.cacheCanvas.getContext('2d');
        for (let i = layer.cachedStrokeCount; i < strokes.length; i++) this._paintStrokeToCache(ctx, layer, strokes[i]);
        layer.cachedStrokeCount = strokes.length;
        layer.cacheRev++;
      }
      return layer.cacheCanvas;
    }

    // Dipanggil setelah goresan DITAMBAHKAN di akhir layer.strokes (tanpa mengubah base/goresan lama).
    // Cache statis tidak perlu dibuang; hanya frame animasi yang harus dibuat ulang.
    markStrokesAppended(layer) {
      if (!layer) return;
      layer.animFrameCache.clear();
    }

    // Thumbnail kecil yang di-cache per ukuran; hanya digambar ulang bila isi layer berubah.
    getThumbCanvas(layer, size) {
      this.ensureStaticCache(layer);
      if (!layer._thumbs) layer._thumbs = {};
      let t = layer._thumbs[size];
      if (!t) t = layer._thumbs[size] = { canvas: createCanvas(size, size), rev: -1 };
      if (t.rev !== layer.cacheRev) {
        const c = t.canvas.getContext('2d');
        c.clearRect(0, 0, size, size);
        c.drawImage(layer.cacheCanvas, 0, 0, size, size);
        t.rev = layer.cacheRev;
      }
      return t.canvas;
    }

    // Get rendered canvas for a layer at current animation frame/time
    getLayerRenderCanvas(layer, animState) {
      const Animator = STUDIO.Animator;
      const shouldAnim = Animator && Animator.shouldAnimateLayer(layer, animState);

      if (!shouldAnim) {
        return this.ensureStaticCache(layer);
      }

      const sig = Animator.getCacheSignature(animState);
      if (layer.animCacheSig !== sig) {
        layer.animFrameCache.clear();
        layer.animCacheSig = sig;
      }

      const canCacheDiscrete = Animator.isSteppedStyle(animState.style);
      // Gaya "stepped" hanya bergantung pada frameIndex % loopFrames (lihat Animator),
      // jadi kunci cache memakai sisa bagi agar frame benar-benar dipakai ulang.
      const loops = Math.max(2, animState.loopFrames || 4);
      const frameKey = canCacheDiscrete ? (animState.frameIndex % loops) : -1;

      if (canCacheDiscrete) {
        const hit = layer.animFrameCache.get(frameKey);
        if (hit) {
          layer.animFrameCache.delete(frameKey); // segarkan urutan LRU
          layer.animFrameCache.set(frameKey, hit);
          return hit;
        }
      }

      let outCanvas;
      if (canCacheDiscrete) {
        const frameBytes = this.width * this.height * 4;
        let animLayers = 0;
        for (const l of this.layers) if (Animator.shouldAnimateLayer(l, animState)) animLayers++;
        const cap = Math.max(1, Math.min(loops, Math.floor(ANIM_CACHE_BUDGET / frameBytes / Math.max(1, animLayers))));
        // Buang frame paling lama bila melebihi kapasitas; kanvas pertama yang dibuang dipakai ulang
        let reuse = null;
        while (layer.animFrameCache.size >= cap) {
          const oldestKey = layer.animFrameCache.keys().next().value;
          const oldCanvas = layer.animFrameCache.get(oldestKey);
          layer.animFrameCache.delete(oldestKey);
          if (!reuse) reuse = oldCanvas;
        }
        outCanvas = reuse || createCanvas(this.width, this.height);
      } else {
        outCanvas = this._compBuf;
      }
      const ctx = outCanvas.getContext('2d');
      ctx.clearRect(0, 0, this.width, this.height);

      // 1. Render baseCanvas (with optional raster boil if scope === 'raster-all')
      if (animState.scope === 'raster-all') {
        Animator.drawBoiledRaster(ctx, layer.baseCanvas, animState, layer.id);
      } else {
        ctx.drawImage(layer.baseCanvas, 0, 0);
      }

      // 2. Render strokes (either animated or static depending on scope)
      for (const s of layer.strokes) {
        const animStroke = animState.scope !== 'tagged' || s.animTagged || layer.animMode === 'on';
        if (layer.alphaLock && !s.isEraser) {
          ctx.save();
          ctx.globalCompositeOperation = 'source-atop';
          if (animStroke) {
            Animator.renderStrokeWithAnimation(ctx, s, animState);
          } else {
            STUDIO.Brushes.renderStroke(ctx, s, null);
          }
          ctx.restore();
        } else {
          if (animStroke) {
            Animator.renderStrokeWithAnimation(ctx, s, animState);
          } else {
            STUDIO.Brushes.renderStroke(ctx, s, null);
          }
        }
      }

      if (canCacheDiscrete) {
        layer.animFrameCache.set(frameKey, outCanvas);
      }
      return outCanvas;
    }

    // Composite all visible layers + optional live stroke onto targetCtx
    composite(targetCtx, animState, livePreview = null, includeBg = true) {
      const w = this.width;
      const h = this.height;
      targetCtx.clearRect(0, 0, w, h);

      if (includeBg && this.bgColor && this.bgColor !== 'transparent') {
        targetCtx.fillStyle = this.bgColor;
        targetCtx.fillRect(0, 0, w, h);
      }

      let i = 0;
      while (i < this.layers.length) {
        const base = this.layers[i];
        // Collect consecutive clipped layers above base
        let j = i + 1;
        while (j < this.layers.length && this.layers[j].clipped) {
          j++;
        }

        if (!base.visible) {
          i = j;
          continue;
        }

        const hasClips = j > i + 1;

        if (!hasClips) {
          const lc = this.getLayerRenderCanvas(base, animState);
          targetCtx.save();
          targetCtx.globalAlpha = base.opacity;
          targetCtx.globalCompositeOperation = base.blendMode || 'source-over';
          targetCtx.drawImage(lc, 0, 0);
          if (livePreview && livePreview.layerIndex === i) {
            this._drawLiveOnCtx(targetCtx, livePreview);
          }
          targetCtx.restore();
        } else {
          // Composite clipping group into _groupBuf
          const gCtx = this._groupBuf.getContext('2d');
          gCtx.clearRect(0, 0, w, h);
          const baseCanvas = this.getLayerRenderCanvas(base, animState);
          gCtx.drawImage(baseCanvas, 0, 0);
          if (livePreview && livePreview.layerIndex === i) {
            this._drawLiveOnCtx(gCtx, livePreview);
          }

          for (let k = i + 1; k < j; k++) {
            const clipLayer = this.layers[k];
            if (!clipLayer.visible) continue;
            const cCtx = this._clipBuf.getContext('2d');
            cCtx.clearRect(0, 0, w, h);
            cCtx.drawImage(this.getLayerRenderCanvas(clipLayer, animState), 0, 0);
            if (livePreview && livePreview.layerIndex === k) {
              this._drawLiveOnCtx(cCtx, livePreview);
            }
            // Mask to base alpha
            cCtx.save();
            cCtx.globalCompositeOperation = 'destination-in';
            cCtx.drawImage(baseCanvas, 0, 0);
            cCtx.restore();

            gCtx.save();
            gCtx.globalAlpha = clipLayer.opacity;
            gCtx.globalCompositeOperation = clipLayer.blendMode || 'source-over';
            gCtx.drawImage(this._clipBuf, 0, 0);
            gCtx.restore();
          }

          targetCtx.save();
          targetCtx.globalAlpha = base.opacity;
          targetCtx.globalCompositeOperation = base.blendMode || 'source-over';
          targetCtx.drawImage(this._groupBuf, 0, 0);
          targetCtx.restore();
        }

        i = j;
      }
    }

    _drawLiveOnCtx(ctx, livePreview) {
      if (!livePreview || !livePreview.strokes) return;
      for (const s of livePreview.strokes) {
        STUDIO.Brushes.renderStroke(ctx, s, livePreview.animOpts || null);
      }
    }

    // Export / snapshot serialization
    serialize() {
      return {
        version: 1,
        width: this.width,
        height: this.height,
        bgColor: this.bgColor,
        activeIndex: this.activeIndex,
        customBrushes: STUDIO.Brushes.getCustomList ? STUDIO.Brushes.getCustomList() : [],
        layers: this.layers.map(l => ({
          id: l.id,
          name: l.name,
          visible: l.visible,
          opacity: l.opacity,
          blendMode: l.blendMode,
          clipped: l.clipped,
          alphaLock: l.alphaLock,
          animMode: l.animMode,
          baseDataUrl: l.baseCanvas.toDataURL('image/png'),
          strokes: l.strokes
        }))
      };
    }

    async deserialize(data) {
      if (Array.isArray(data.customBrushes) && STUDIO.Brushes.upsertCustomBrush) {
        data.customBrushes.forEach(b => STUDIO.Brushes.upsertCustomBrush(b));
      }
      this.resize(data.width || 1200, data.height || 1200, data.bgColor || '#ffffff');
      this.layers = [];
      for (const item of data.layers) {
        const l = this.createLayer(item.name);
        l.visible = item.visible !== false;
        l.opacity = item.opacity ?? 1;
        l.blendMode = item.blendMode || 'source-over';
        l.clipped = !!item.clipped;
        l.alphaLock = !!item.alphaLock;
        l.animMode = item.animMode || 'inherit';
        l.strokes = Array.isArray(item.strokes) ? item.strokes : [];
        if (item.baseDataUrl) {
          await new Promise(res => {
            const img = new Image();
            img.onload = () => { l.baseCanvas.getContext('2d').drawImage(img, 0, 0); res(); };
            img.onerror = () => res();
            img.src = item.baseDataUrl;
          });
        }
        this.invalidateLayer(l);
        this.layers.push(l);
      }
      if (this.layers.length === 0) this.initDefault();
      this.activeIndex = Math.max(0, Math.min(data.activeIndex ?? 0, this.layers.length - 1));
    }
  }

  STUDIO.LayerManager = LayerManager;
})(window);
