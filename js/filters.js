(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  function bakeLayerForFilter(layerManager, layer) {
    layerManager.ensureStaticCache(layer);
    const bCtx = layer.baseCanvas.getContext('2d');
    bCtx.clearRect(0, 0, layer.baseCanvas.width, layer.baseCanvas.height);
    bCtx.drawImage(layer.cacheCanvas, 0, 0);
    layer.strokes = [];
    layerManager.invalidateLayer(layer);
  }

  function applyPixelTransform(canvas, fn) {
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      fn(d, i);
    }
    ctx.putImageData(img, 0, 0);
  }

  function applyPreset(layerManager, layer, fxName) {
    bakeLayerForFilter(layerManager, layer);
    const canvas = layer.baseCanvas;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    if (fxName === 'grayscale') {
      applyPixelTransform(canvas, (d, i) => {
        const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = d[i + 1] = d[i + 2] = lum;
      });
    } else if (fxName === 'invert') {
      applyPixelTransform(canvas, (d, i) => {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      });
    } else if (fxName === 'sepia') {
      applyPixelTransform(canvas, (d, i) => {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        d[i] = Math.min(255, r * 0.393 + g * 0.769 + b * 0.189);
        d[i + 1] = Math.min(255, r * 0.349 + g * 0.686 + b * 0.168);
        d[i + 2] = Math.min(255, r * 0.272 + g * 0.534 + b * 0.131);
      });
    } else if (fxName === 'line-extract') {
      // Classic ibisPaint Extract Line Drawing: white background becomes transparent, dark lines stay dark
      applyPixelTransform(canvas, (d, i) => {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const alpha = Math.max(0, Math.min(255, Math.round((255 - lum) * 1.4)));
        d[i] = d[i + 1] = d[i + 2] = 0;
        d[i + 3] = Math.round((d[i + 3] / 255) * alpha);
      });
    } else if (fxName === 'halftone') {
      const img = ctx.getImageData(0, 0, w, h);
      const d = img.data;
      ctx.clearRect(0, 0, w, h);
      const step = 10;
      ctx.fillStyle = '#111111';
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          const idx = (Math.floor(y) * w + Math.floor(x)) * 4;
          const a = d[idx + 3] / 255;
          if (a < 0.05) continue;
          const lum = (0.299 * d[idx] + 0.587 * d[idx + 1] + 0.114 * d[idx + 2]) / 255;
          const darkness = (1 - lum) * a;
          const rad = darkness * (step * 0.48);
          if (rad > 0.4) {
            ctx.beginPath();
            ctx.arc(x, y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    } else if (fxName === 'pixelate') {
      const block = Math.max(6, Math.round(Math.min(w, h) / 70));
      const tmp = document.createElement('canvas');
      tmp.width = Math.max(1, Math.floor(w / block));
      tmp.height = Math.max(1, Math.floor(h / block));
      const tCtx = tmp.getContext('2d');
      tCtx.drawImage(canvas, 0, 0, tmp.width, tmp.height);
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
    } else if (fxName === 'blur') {
      const tmp = document.createElement('canvas');
      tmp.width = w; tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.filter = 'blur(5px)';
      ctx.drawImage(tmp, 0, 0);
      ctx.filter = 'none';
    } else if (fxName === 'glow') {
      const tmp = document.createElement('canvas');
      tmp.width = w; tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.save();
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 18;
      ctx.drawImage(tmp, 0, 0);
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    } else if (fxName === 'drop-shadow') {
      const tmp = document.createElement('canvas');
      tmp.width = w; tmp.height = h;
      tmp.getContext('2d').drawImage(canvas, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetX = 8;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(tmp, 0, 0);
      ctx.restore();
    }

    layerManager.invalidateLayer(layer);
  }

  function applyHSB(layerManager, layer, brightness, contrast, saturation) {
    bakeLayerForFilter(layerManager, layer);
    const canvas = layer.baseCanvas;
    const ctx = canvas.getContext('2d');
    const tmp = document.createElement('canvas');
    tmp.width = canvas.width;
    tmp.height = canvas.height;
    tmp.getContext('2d').drawImage(canvas, 0, 0);

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const bVal = 100 + brightness;
    const cVal = 100 + contrast;
    const sVal = 100 + saturation;
    ctx.filter = `brightness(${bVal}%) contrast(${cVal}%) saturate(${sVal}%)`;
    ctx.drawImage(tmp, 0, 0);
    ctx.filter = 'none';
    layerManager.invalidateLayer(layer);
  }

  STUDIO.Filters = { applyPreset, applyHSB };
})(window);
