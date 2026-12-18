(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  // Scanline Flood Fill with Tolerance, Reference Mode, & Expand
  function floodFill(layerManager, activeLayer, startX, startY, fillHex, opts) {
    const w = layerManager.width;
    const h = layerManager.height;
    const sx = Math.floor(startX);
    const sy = Math.floor(startY);
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;

    // Build reference image data
    const refCanvas = document.createElement('canvas');
    refCanvas.width = w;
    refCanvas.height = h;
    const refCtx = refCanvas.getContext('2d');

    const referMode = opts.referMode || (opts.referAll ? 'all' : 'active');
    if (referMode === 'all') {
      layerManager.composite(refCtx, { enabled: false }, null, true);
    } else if (referMode === 'above') {
      const startIdx = Math.max(0, layerManager.layers.indexOf(activeLayer));
      for (let li = startIdx; li < layerManager.layers.length; li++) {
        const l = layerManager.layers[li];
        if (!l.visible) continue;
        layerManager.ensureStaticCache(l);
        refCtx.save();
        refCtx.globalAlpha = l.opacity;
        refCtx.globalCompositeOperation = l.blendMode || 'source-over';
        refCtx.drawImage(l.cacheCanvas, 0, 0);
        refCtx.restore();
      }
    } else {
      layerManager.ensureStaticCache(activeLayer);
      refCtx.drawImage(activeLayer.cacheCanvas, 0, 0);
    }

    const refData = refCtx.getImageData(0, 0, w, h).data;
    const idx0 = (sy * w + sx) * 4;
    const sr = refData[idx0], sg = refData[idx0 + 1], sb = refData[idx0 + 2], sa = refData[idx0 + 3];

    const rgb = STUDIO.Brushes.hexToRgb(fillHex);
    const tol = Math.max(1, (opts.tolerance ?? 18) * 1.35);

    const visited = new Uint8Array(w * h);
    const mask = new Uint8Array(w * h);
    const sel = opts.selectionMask || null;

    function matches(pos) {
      if (sel && !sel[pos]) return false;
      const i = pos * 4;
      const dr = Math.abs(refData[i] - sr);
      const dg = Math.abs(refData[i + 1] - sg);
      const db = Math.abs(refData[i + 2] - sb);
      const da = Math.abs(refData[i + 3] - sa);
      // Detect transparent vs colored boundaries strictly, and check per-channel color difference
      if ((sa < 12 && refData[i + 3] > 32) || (sa > 32 && refData[i + 3] < 12)) return false;
      return dr <= tol && dg <= tol && db <= tol && da <= tol * 1.4;
    }

    if (!matches(sy * w + sx)) return false;

    const stack = [sx, sy];
    while (stack.length > 0) {
      const y = stack.pop();
      const x = stack.pop();
      let lx = x;
      while (lx >= 0 && !visited[y * w + lx] && matches(y * w + lx)) lx--;
      lx++;
      let rx = x;
      while (rx < w && !visited[y * w + rx] && matches(y * w + rx)) rx++;
      rx--;

      let spanUp = false;
      let spanDown = false;
      for (let cx = lx; cx <= rx; cx++) {
        const pos = y * w + cx;
        visited[pos] = 1;
        mask[pos] = 1;

        if (y > 0) {
          const upMatch = !visited[(y - 1) * w + cx] && matches((y - 1) * w + cx);
          if (!spanUp && upMatch) { stack.push(cx, y - 1); spanUp = true; }
          else if (spanUp && !upMatch) spanUp = false;
        }
        if (y < h - 1) {
          const downMatch = !visited[(y + 1) * w + cx] && matches((y + 1) * w + cx);
          if (!spanDown && downMatch) { stack.push(cx, y + 1); spanDown = true; }
          else if (spanDown && !downMatch) spanDown = false;
        }
      }
    }

    // Optional 1-2px expand to eliminate anti-alias gap around lineart
    const expand = opts.expand ?? 1;
    let finalMask = mask;
    if (expand > 0) {
      finalMask = new Uint8Array(mask);
      for (let pass = 0; pass < expand; pass++) {
        const prev = pass === 0 ? mask : new Uint8Array(finalMask);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const p = y * w + x;
            if (prev[p]) continue;
            if (sel && !sel[p]) continue;
            if (prev[p - 1] || prev[p + 1] || prev[p - w] || prev[p + w]) {
              finalMask[p] = 1;
            }
          }
        }
      }
    }

    // Paint fill into an offscreen buffer and composite onto activeLayer.baseCanvas
    const fillCanvas = document.createElement('canvas');
    fillCanvas.width = w; fillCanvas.height = h;
    const fCtx = fillCanvas.getContext('2d');
    const outImg = fCtx.createImageData(w, h);
    const od = outImg.data;
    const alphaByte = Math.round((opts.opacity ?? 1) * 255);

    for (let p = 0; p < w * h; p++) {
      if (!finalMask[p]) continue;
      const i = p * 4;
      od[i] = rgb.r;
      od[i + 1] = rgb.g;
      od[i + 2] = rgb.b;
      od[i + 3] = alphaByte;
    }
    fCtx.putImageData(outImg, 0, 0);

    const bCtx = activeLayer.baseCanvas.getContext('2d');
    bCtx.save();
    if (activeLayer.alphaLock) bCtx.globalCompositeOperation = 'source-atop';
    bCtx.drawImage(fillCanvas, 0, 0);
    bCtx.restore();

    layerManager.invalidateLayer(activeLayer);
    return true;
  }

  // Generate symmetry-mirrored stroke variants
  function expandSymmetryStrokes(baseStroke, symmetryMode, radialCount, w, h) {
    if (!symmetryMode || symmetryMode === 'none' || symmetryMode === 'line') {
      return [baseStroke];
    }

    const cloneWithMap = (fn, seedDelta) => ({
      ...baseStroke,
      seed: (baseStroke.seed || 100) + seedDelta,
      points: baseStroke.points.map((pt, i) => ({ ...fn(pt, i), p: pt.p }))
    });

    if (symmetryMode === 'vertical') {
      return [
        baseStroke,
        cloneWithMap(pt => ({ x: w - pt.x, y: pt.y }), 17)
      ];
    }
    if (symmetryMode === 'horizontal') {
      return [
        baseStroke,
        cloneWithMap(pt => ({ x: pt.x, y: h - pt.y }), 29)
      ];
    }
    if (symmetryMode === 'quad') {
      return [
        baseStroke,
        cloneWithMap(pt => ({ x: w - pt.x, y: pt.y }), 17),
        cloneWithMap(pt => ({ x: pt.x, y: h - pt.y }), 29),
        cloneWithMap(pt => ({ x: w - pt.x, y: h - pt.y }), 43)
      ];
    }
    if (symmetryMode === 'radial') {
      const n = Math.max(3, radialCount || 6);
      const cx = w / 2;
      const cy = h / 2;
      const out = [];
      for (let k = 0; k < n; k++) {
        const ang = (k * Math.PI * 2) / n;
        const cos = Math.cos(ang);
        const sin = Math.sin(ang);
        out.push(cloneWithMap(pt => {
          const dx = pt.x - cx;
          const dy = pt.y - cy;
          return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
        }, k * 13));
      }
      return out;
    }
    return [baseStroke];
  }

  // Sample geometric shapes into stroke points (so shapes can also boil/animate!)
  function buildShapePoints(shapeType, x0, y0, x1, y1) {
    const pts = [];
    const pushLine = (ax, ay, bx, by, steps = 16) => {
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        pts.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, p: 0.7 });
      }
    };

    if (shapeType === 'line') {
      pushLine(x0, y0, x1, y1, 24);
      return pts;
    }

    const left = Math.min(x0, x1), right = Math.max(x0, x1);
    const top = Math.min(y0, y1), bottom = Math.max(y0, y1);
    const w = right - left, h = bottom - top;

    if (shapeType === 'rect') {
      pushLine(left, top, right, top, 14);
      pushLine(right, top, right, bottom, 14);
      pushLine(right, bottom, left, bottom, 14);
      pushLine(left, bottom, left, top, 14);
      return pts;
    }

    if (shapeType === 'circle') {
      const cx = (left + right) / 2, cy = (top + bottom) / 2;
      const rx = w / 2, ry = h / 2;
      const steps = 48;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, p: 0.7 });
      }
      return pts;
    }

    if (shapeType === 'star') {
      const cx = (left + right) / 2, cy = (top + bottom) / 2;
      const rx = w / 2, ry = h / 2;
      const verts = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const sc = i % 2 === 0 ? 1 : 0.42;
        verts.push({ x: cx + Math.cos(a) * rx * sc, y: cy + Math.sin(a) * ry * sc });
      }
      for (let i = 0; i < verts.length; i++) {
        const a = verts[i], b = verts[(i + 1) % verts.length];
        pushLine(a.x, a.y, b.x, b.y, 8);
      }
      return pts;
    }

    if (shapeType === 'bubble') {
      // Comic speech bubble with tail
      const cx = (left + right) / 2, cy = top + h * 0.44;
      const rx = w / 2, ry = h * 0.42;
      const steps = 44;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const a = t * Math.PI * 2;
        if (a > 1.85 && a < 2.35) {
          if (i === Math.floor(steps * 0.31)) {
            pts.push({ x: left + w * 0.22, y: bottom, p: 0.75 });
          }
          continue;
        }
        pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, p: 0.7 });
      }
      pts.push(pts[0]);
      return pts;
    }

    return pts;
  }

  function createSelectionMaskFromRect(w, h, x0, y0, x1, y1) {
    const mask = new Uint8Array(w * h);
    const lx = Math.max(0, Math.floor(Math.min(x0, x1)));
    const rx = Math.min(w - 1, Math.floor(Math.max(x0, x1)));
    const ty = Math.max(0, Math.floor(Math.min(y0, y1)));
    const by = Math.min(h - 1, Math.floor(Math.max(y0, y1)));
    for (let y = ty; y <= by; y++) {
      for (let x = lx; x <= rx; x++) {
        mask[y * w + x] = 1;
      }
    }
    return mask;
  }

  function createSelectionMaskFromPolygon(w, h, polyPts) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    polyPts.forEach((p, idx) => idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
    ctx.closePath();
    ctx.fill();
    const data = ctx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (data[i * 4 + 3] > 127) mask[i] = 1;
    }
    return mask;
  }

  STUDIO.Tools = {
    floodFill,
    expandSymmetryStrokes,
    buildShapePoints,
    createSelectionMaskFromRect,
    createSelectionMaskFromPolygon
  };
})(window);
