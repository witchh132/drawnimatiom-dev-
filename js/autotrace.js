(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  // ---------------------------------------------------------------------------
  // 1. Image preparation helpers
  // ---------------------------------------------------------------------------

  function gaussianBlur(src, w, h, sigma) {
    if (sigma < 0.3) return src;
    const r = Math.max(1, Math.ceil(sigma * 2.5));
    const k = new Float32Array(r * 2 + 1);
    let sum = 0;
    for (let i = -r; i <= r; i++) {
      const v = Math.exp(-(i * i) / (2 * sigma * sigma));
      k[i + r] = v;
      sum += v;
    }
    for (let i = 0; i < k.length; i++) k[i] /= sum;

    const tmp = new Float32Array(w * h);
    const dst = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let i = -r; i <= r; i++) {
          let xx = x + i;
          if (xx < 0) xx = 0; else if (xx >= w) xx = w - 1;
          acc += src[row + xx] * k[i + r];
        }
        tmp[row + x] = acc;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let acc = 0;
        for (let i = -r; i <= r; i++) {
          let yy = y + i;
          if (yy < 0) yy = 0; else if (yy >= h) yy = h - 1;
          acc += tmp[yy * w + x] * k[i + r];
        }
        dst[y * w + x] = acc;
      }
    }
    return dst;
  }

  // Zhang-Suen thinning: reduces thick strokes / staircase edges to 1px skeleton
  function thinZhangSuen(img, w, h) {
    const del = [];
    let changed = true;
    let guard = 0;
    while (changed && guard++ < 60) {
      changed = false;
      for (let step = 0; step < 2; step++) {
        del.length = 0;
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const i = y * w + x;
            if (!img[i]) continue;
            const p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
            const p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
            const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
            if (B < 2 || B > 6) continue;
            const A =
              (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) +
              (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
            if (A !== 1) continue;
            if (step === 0) {
              if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
            } else {
              if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
            }
            del.push(i);
          }
        }
        for (let n = 0; n < del.length; n++) img[del[n]] = 0;
        if (del.length) changed = true;
      }
    }
  }

  // Chamfer distance transform: distance of every mask pixel to the nearest background pixel.
  // Used to measure how thick the original ink strokes were.
  function distanceTransform(mask, w, h) {
    const d = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 1e6 : 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!mask[i]) continue;
        let v = d[i];
        if (x === 0 || y === 0) v = 1;
        else {
          v = Math.min(v, d[i - 1] + 1, d[i - w] + 1, d[i - w - 1] + 1.414, d[i - w + 1] + 1.414);
        }
        d[i] = v;
      }
    }
    for (let y = h - 1; y >= 0; y--) {
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!mask[i]) continue;
        let v = d[i];
        if (x === w - 1 || y === h - 1) v = Math.min(v, 1);
        else {
          v = Math.min(v, d[i + 1] + 1, d[i + w] + 1, d[i + w + 1] + 1.414, d[i + w - 1] + 1.414);
        }
        d[i] = v;
      }
    }
    return d;
  }

  // Approximate percentile of an array using a histogram (fast for big images)
  function percentile(arr, q, maxVal) {
    const bins = 600;
    const hist = new Uint32Array(bins);
    let total = 0;
    const scale = (bins - 1) / maxVal;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v <= 0) continue;
      hist[Math.min(bins - 1, (v * scale) | 0)]++;
      total++;
    }
    if (!total) return 0;
    const target = total * q;
    let acc = 0;
    for (let b = 0; b < bins; b++) {
      acc += hist[b];
      if (acc >= target) return (b + 0.5) / scale;
    }
    return maxVal;
  }

  // ---------------------------------------------------------------------------
  // 2. Edge map: Canny (gaussian + sobel + NMS + hysteresis) or adaptive ink
  // ---------------------------------------------------------------------------

  function extractEdgeMap(srcCanvas, opts = {}) {
    const maxSide = opts.maxSide || 960;
    const scale = Math.min(1, maxSide / Math.max(srcCanvas.width, srcCanvas.height));
    const w = Math.max(16, Math.round(srcCanvas.width * scale));
    const h = Math.max(16, Math.round(srcCanvas.height * scale));

    const work = document.createElement('canvas');
    work.width = w; work.height = h;
    const wCtx = work.getContext('2d');
    wCtx.imageSmoothingQuality = 'high';
    wCtx.drawImage(srcCanvas, 0, 0, w, h);
    const rgba = wCtx.getImageData(0, 0, w, h).data;

    let lum = new Float32Array(w * h);
    const alpha = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const p = i * 4;
      const a = rgba[p + 3] / 255;
      alpha[i] = rgba[p + 3];
      // Blend over white so transparent backgrounds stay clean
      const r = rgba[p] * a + 255 * (1 - a);
      const g = rgba[p + 1] * a + 255 * (1 - a);
      const b = rgba[p + 2] * a + 255 * (1 - a);
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }

    const smooth = Math.max(0, Math.min(5, opts.smooth ?? 2));
    const mode = opts.mode || 'edges'; // 'edges' | 'ink'
    const sens = Math.max(5, Math.min(100, opts.sensitivity ?? 55));
    const edges = new Uint8Array(w * h);
    let strength = null;      // per-pixel line strength / thickness (for variable width)
    let strengthKind = 'mag';
    let highThresh = 0;

    if (mode === 'ink') {
      // Light blur only: keeps thin pencil lines
      const sigma = 0.35 + smooth * 0.22;
      const blurred = gaussianBlur(lum, w, h, sigma);

      const integ = new Float64Array((w + 1) * (h + 1));
      for (let y = 1; y <= h; y++) {
        let rowSum = 0;
        for (let x = 1; x <= w; x++) {
          rowSum += blurred[(y - 1) * w + (x - 1)];
          integ[y * (w + 1) + x] = integ[(y - 1) * (w + 1) + x] + rowSum;
        }
      }
      const rad = Math.max(6, Math.round(Math.max(w, h) / 90));
      const diffThresh = 40 - (sens / 100) * 32; // 8..40
      const globalCut = 110 + (sens / 100) * 110;
      for (let y = 0; y < h; y++) {
        const y1 = Math.max(0, y - rad);
        const y2 = Math.min(h - 1, y + rad);
        for (let x = 0; x < w; x++) {
          if (alpha[y * w + x] < 20) continue;
          const x1 = Math.max(0, x - rad);
          const x2 = Math.min(w - 1, x + rad);
          const area = (x2 - x1 + 1) * (y2 - y1 + 1);
          const sum =
            integ[(y2 + 1) * (w + 1) + (x2 + 1)] -
            integ[y1 * (w + 1) + (x2 + 1)] -
            integ[(y2 + 1) * (w + 1) + x1] +
            integ[y1 * (w + 1) + x1];
          const v = blurred[y * w + x];
          if ((v < sum / area - diffThresh && v < 235) || v < globalCut * 0.45) {
            edges[y * w + x] = 1;
          }
        }
      }
      // Ink lines are thick blobs -> measure their thickness, then reduce to centre-line skeleton
      strength = distanceTransform(edges, w, h);
      strengthKind = 'thick';
      thinZhangSuen(edges, w, h);
    } else {
      const sigma = 0.7 + smooth * 0.5;
      lum = gaussianBlur(lum, w, h, sigma);

      const mag = new Float32Array(w * h);
      const dir = new Uint8Array(w * h); // 0:0deg 1:45deg 2:90deg 3:135deg
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const tl = lum[i - w - 1], tc = lum[i - w], tr = lum[i - w + 1];
          const ml = lum[i - 1], mr = lum[i + 1];
          const bl = lum[i + w - 1], bc = lum[i + w], br = lum[i + w + 1];
          const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
          const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
          let m = Math.hypot(gx, gy);

          // Silhouette of cut-out PNGs (alpha contour)
          const agx = Math.abs(alpha[i + 1] - alpha[i - 1]);
          const agy = Math.abs(alpha[i + w] - alpha[i - w]);
          m = Math.max(m, (agx + agy) * 1.2);
          mag[i] = m;

          let ang = (Math.atan2(gy, gx) * 180) / Math.PI;
          if (ang < 0) ang += 180;
          if (ang < 22.5 || ang >= 157.5) dir[i] = 0;
          else if (ang < 67.5) dir[i] = 1;
          else if (ang < 112.5) dir[i] = 2;
          else dir[i] = 3;
        }
      }

      // Absolute threshold, but adapt to low-contrast images so they never come out blank
      const highAbs = 190 - (sens / 100) * 160;   // 30..185
      const p98 = percentile(mag, 0.985, 1500);
      const high = Math.min(highAbs, Math.max(16, p98 * (0.95 - sens * 0.0065)));
      const low = high * 0.42;
      highThresh = high;
      strength = mag;
      // 0 none, 1 weak candidate, 2 strong
      const cand = new Uint8Array(w * h);
      const stack = [];
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          const m = mag[i];
          if (m < low) continue;
          let m1, m2;
          const d = dir[i];
          if (d === 0) { m1 = mag[i - 1]; m2 = mag[i + 1]; }
          else if (d === 1) { m1 = mag[i - w - 1]; m2 = mag[i + w + 1]; }
          else if (d === 2) { m1 = mag[i - w]; m2 = mag[i + w]; }
          else { m1 = mag[i - w + 1]; m2 = mag[i + w - 1]; }
          if (m < m1 || m < m2) continue;
          if (m >= high) { cand[i] = 2; stack.push(i); }
          else cand[i] = 1;
        }
      }
      // Hysteresis: weak edges survive only when connected to a strong one
      while (stack.length) {
        const i = stack.pop();
        if (edges[i]) continue;
        edges[i] = 1;
        const x = i % w, y = (i - x) / w;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 1 || ny < 1 || nx >= w - 1 || ny >= h - 1) continue;
            const ni = ny * w + nx;
            if (cand[ni] && !edges[ni]) stack.push(ni);
          }
        }
      }
      // Remove stair-step doubled pixels
      thinZhangSuen(edges, w, h);
    }

    return { edges, width: w, height: h, scale, strength, strengthKind, high: highThresh, rgba, alpha };
  }

  // ---------------------------------------------------------------------------
  // 3. Pixel chain tracing
  // ---------------------------------------------------------------------------

  const NEIGHBORS = [
    [1, 0], [1, 1], [0, 1], [-1, 1],
    [-1, 0], [-1, -1], [0, -1], [1, -1]
  ];

  function pixelChains(edges, w, h) {
    const visited = new Uint8Array(w * h);
    const chains = [];

    function countNeighbors(i) {
      const x = i % w, y = (i - x) / w;
      let n = 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + NEIGHBORS[d][0], ny = y + NEIGHBORS[d][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (edges[ny * w + nx]) n++;
      }
      return n;
    }

    function near(a, b) { return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1; }

    // Walk from (x0,y0) as far as possible, preferring to keep going straight.
    function walk(x0, y0, pts, startDir, other) {
      let cx = x0, cy = y0, lastDir = startDir;
      while (pts.length < 6000) {
        let best = -1, bestScore = 999;
        for (let d = 0; d < 8; d++) {
          const nx = cx + NEIGHBORS[d][0], ny = cy + NEIGHBORS[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const ni = ny * w + nx;
          if (!edges[ni] || visited[ni]) continue;
          let turn = Math.abs(d - lastDir);
          turn = Math.min(turn, 8 - turn);
          const score = turn + (d % 2 ? 0.3 : 0);
          if (score < bestScore) { bestScore = score; best = d; }
        }
        if (best === -1) break;
        lastDir = best;
        cx += NEIGHBORS[best][0];
        cy += NEIGHBORS[best][1];
        visited[cy * w + cx] = 1;
        pts.push({ x: cx, y: cy });
      }

      // Touch an already-visited neighbour (junction / loop closing) so lines connect
      if (pts.length >= 1) {
        const last = pts[pts.length - 1];
        let bestD = 99, bp = null;
        for (let d = 0; d < 8; d++) {
          const nx = last.x + NEIGHBORS[d][0], ny = last.y + NEIGHBORS[d][1];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (!edges[ny * w + nx] || !visited[ny * w + nx]) continue;
          const cand = { x: nx, y: ny };
          let recent = false;
          for (let k = Math.max(0, pts.length - 4); k < pts.length; k++) if (near(cand, pts[k]) && k >= pts.length - 3) { recent = true; break; }
          if (!recent && other) {
            for (let k = 0; k < Math.min(4, other.length); k++) if (cand.x === other[k].x && cand.y === other[k].y) { recent = true; break; }
          }
          if (recent) continue;
          const dd = (d % 2) ? 1.4 : 1;
          if (dd < bestD) { bestD = dd; bp = cand; }
        }
        if (bp && pts.length >= 3) pts.push(bp);
      }
    }

    function trace(startIdx) {
      if (visited[startIdx]) return;
      const x = startIdx % w, y = (startIdx - x) / w;
      visited[startIdx] = 1;
      const fwd = [{ x, y }];
      walk(x, y, fwd, 0, null);
      const back = [];
      walk(x, y, back, 4, fwd);
      const raw = back.reverse().concat(fwd);
      if (raw.length >= 2) chains.push(raw);
    }

    // Endpoints first => lines start at their real ends, not mid-way
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (edges[i] && !visited[i] && countNeighbors(i) === 1) trace(i);
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (edges[i] && !visited[i]) trace(i);
      }
    }
    return chains;
  }

  // ---------------------------------------------------------------------------
  // 4. Join near-by chain ends (closes tiny gaps => fewer broken lines)
  // ---------------------------------------------------------------------------

  function endTangent(c, atEnd) {
    const n = c.length;
    const k = Math.min(6, n - 1);
    const a = atEnd ? c[n - 1] : c[0];
    const b = atEnd ? c[n - 1 - k] : c[k];
    let dx = a.x - b.x, dy = a.y - b.y;
    const l = Math.hypot(dx, dy) || 1;
    return { x: dx / l, y: dy / l };
  }

  function joinChains(chains, gap) {
    if (gap < 1) return chains;
    for (let round = 0; round < 8; round++) {
      let merged = false;
      const cell = Math.max(2, gap);
      const grid = new Map();
      const key = (x, y) => Math.floor(x / cell) + ',' + Math.floor(y / cell);
      chains.forEach((c, ci) => {
        if (!c || c.length < 2) return;
        [0, 1].forEach(e => {
          const p = e ? c[c.length - 1] : c[0];
          const k = key(p.x, p.y);
          if (!grid.has(k)) grid.set(k, []);
          grid.get(k).push({ ci, e, x: p.x, y: p.y });
        });
      });
      const used = new Set();

      for (let ci = 0; ci < chains.length; ci++) {
        const A = chains[ci];
        if (!A || A.length < 2 || used.has(ci)) continue;
        for (let e = 1; e >= 0; e--) {
          if (used.has(ci)) break;
          const pa = e ? A[A.length - 1] : A[0];
          const ta = endTangent(A, !!e);
          let best = null, bestD = gap + 0.01;
          const cx = Math.floor(pa.x / cell), cy = Math.floor(pa.y / cell);
          for (let gy = -1; gy <= 1; gy++) {
            for (let gx = -1; gx <= 1; gx++) {
              const list = grid.get((cx + gx) + ',' + (cy + gy));
              if (!list) continue;
              for (const cd of list) {
                if (used.has(cd.ci) || !chains[cd.ci]) continue;
                if (cd.ci === ci && cd.e === e) continue;
                const B = chains[cd.ci];
                if (cd.ci === ci && B.length < 14) continue; // don't self-close tiny bits
                const dx = cd.x - pa.x, dy = cd.y - pa.y;
                const dist = Math.hypot(dx, dy);
                if (dist > bestD) continue;
                if (dist > 1.5) {
                  // must continue roughly in the direction the line was heading
                  if ((dx * ta.x + dy * ta.y) / dist < 0.2) continue;
                  const tb = endTangent(B, !!cd.e);
                  if (-(ta.x * tb.x + ta.y * tb.y) < -0.1) continue;
                }
                bestD = dist; best = cd;
              }
            }
          }
          if (!best) continue;
          if (best.ci === ci) {
            // close a loop
            A.push({ x: A[0].x, y: A[0].y });
            used.add(ci);
            merged = true;
            continue;
          }
          const B = chains[best.ci];
          const left = e ? A : A.slice().reverse();      // tail is the joining end
          const right = best.e ? B.slice().reverse() : B; // head is the joining end
          chains[ci] = left.concat(right);
          chains[best.ci] = null;
          used.add(ci); used.add(best.ci);
          merged = true;
        }
      }
      chains = chains.filter(Boolean);
      if (!merged) break;
    }
    return chains;
  }

  // ---------------------------------------------------------------------------
  // 5. Curve smoothing, corner detection, pressure
  // ---------------------------------------------------------------------------

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

  // Gaussian-weighted moving average over a chain. Open chains keep their end points pinned;
  // closed chains (last == first) wrap around. Carries pressure (p) along.
  function smoothChain(pts, radius, passes, closed) {
    const n = pts.length;
    if (n < 4 || radius < 1) return pts;
    const period = n - 1;
    let cur = pts.map(p => ({ x: p.x, y: p.y, p: p.p }));
    const sig = Math.max(0.8, radius / 2);
    const weights = new Float32Array(radius + 1);
    for (let k = 0; k <= radius; k++) weights[k] = Math.exp(-(k * k) / (2 * sig * sig));

    for (let pass = 0; pass < passes; pass++) {
      const nxt = new Array(n);
      for (let i = 0; i < n; i++) {
        let r = radius;
        if (!closed) r = Math.min(radius, i, n - 1 - i);
        if (r < 1) { nxt[i] = cur[i]; continue; }
        let sx = 0, sy = 0, sp = 0, sw = 0;
        for (let k = -r; k <= r; k++) {
          let j = i + k;
          if (closed) j = ((j % period) + period) % period;
          const wgt = weights[Math.abs(k)];
          sx += cur[j].x * wgt; sy += cur[j].y * wgt;
          sp += (cur[j].p ?? 0.65) * wgt; sw += wgt;
        }
        nxt[i] = { x: sx / sw, y: sy / sw, p: sp / sw };
      }
      if (closed) nxt[n - 1] = { x: nxt[0].x, y: nxt[0].y, p: nxt[0].p };
      cur = nxt;
    }
    return cur;
  }

  // Adaptive smoothing: gentle stretches get a much stronger blur (removes 1px pixel steps on
  // long flat curves), tight turns keep the lighter blur so real detail survives.
  function adaptiveSmooth(pts, radius, passes, closed, amount) {
    const n = pts.length;
    const light = smoothChain(pts, radius, passes, closed);
    if (n < 30 || amount <= 0) return light;
    const heavy = smoothChain(pts, 16, 3, closed);
    const period = n - 1;
    const k = 7;
    const at = i => (closed ? light[((i % period) + period) % period] : light[clamp(i, 0, n - 1)]);
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = at(i - k), b = light[i], c = at(i + k);
      const v1x = b.x - a.x, v1y = b.y - a.y, v2x = c.x - b.x, v2y = c.y - b.y;
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      let turn = 0;
      if (l1 > 0.5 && l2 > 0.5) turn = (Math.acos(clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1)) * 180) / Math.PI;
      const wH = (1 - clamp((turn - 6) / 28, 0, 1)) * amount;
      out[i] = {
        x: light[i].x + (heavy[i].x - light[i].x) * wH,
        y: light[i].y + (heavy[i].y - light[i].y) * wH,
        p: light[i].p
      };
    }
    if (closed) out[n - 1] = { x: out[0].x, y: out[0].y, p: out[0].p };
    return out;
  }

  function smoothScalar(arr, radius) {
    const n = arr.length;
    if (n < 3 || radius < 1) return arr;
    const out = new Float32Array(n);
    const sig = Math.max(0.8, radius / 2);
    for (let i = 0; i < n; i++) {
      const r = Math.min(radius, i, n - 1 - i);
      let s = 0, ws = 0;
      for (let k = -r; k <= r; k++) {
        const wgt = Math.exp(-(k * k) / (2 * sig * sig));
        s += arr[i + k] * wgt; ws += wgt;
      }
      out[i] = s / ws;
    }
    return out;
  }

  // Ramer-Douglas-Peucker (iterative, safe for long chains)
  function simplifyRDP(pts, eps) {
    const n = pts.length;
    if (n <= 2) return pts;
    const keep = new Uint8Array(n);
    keep[0] = keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let maxD = 0, idx = -1;
      const ax = pts[a].x, ay = pts[a].y;
      const dx = pts[b].x - ax, dy = pts[b].y - ay;
      const lenSq = dx * dx + dy * dy;
      for (let i = a + 1; i < b; i++) {
        let d;
        if (lenSq < 1e-9) d = Math.hypot(pts[i].x - ax, pts[i].y - ay);
        else {
          const t = clamp(((pts[i].x - ax) * dx + (pts[i].y - ay) * dy) / lenSq, 0, 1);
          d = Math.hypot(pts[i].x - (ax + t * dx), pts[i].y - (ay + t * dy));
        }
        if (d > maxD) { maxD = d; idx = i; }
      }
      if (idx !== -1 && maxD > eps) {
        keep[idx] = 1;
        stack.push([a, idx], [idx, b]);
      }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i]);
    return out;
  }

  // Centripetal Catmull-Rom subdivision: silky curve through the points WITHOUT the overshoot /
  // little loops that the uniform version makes when point spacing is uneven. Pressure is interpolated.
  function curveInterpolate(pts, maxStep, closed) {
    const n = pts.length;
    if (n < 3) return pts;
    const period = n - 1;
    const get = i => {
      if (closed) return pts[((i % period) + period) % period];
      return pts[clamp(i, 0, n - 1)];
    };
    const knot = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)));
    const out = [pts[0]];
    for (let i = 0; i < n - 1; i++) {
      const p0 = get(i - 1), p1 = pts[i], p2 = pts[i + 1], p3 = get(i + 2);
      const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const steps = Math.max(1, Math.ceil(len / maxStep));
      const pa = p1.p ?? 0.65, pb = p2.p ?? 0.65;
      const t0 = 0, t1 = t0 + knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
      for (let st = 1; st <= steps; st++) {
        const f = st / steps;
        const u = t1 + (t2 - t1) * f;
        const lerp2 = (a, b, ta, tb) => {
          const k = (u - ta) / (tb - ta);
          return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        };
        const A1 = lerp2(p0, p1, t0, t1);
        const A2 = lerp2(p1, p2, t1, t2);
        const A3 = lerp2(p2, p3, t2, t3);
        const B1 = lerp2(A1, A2, t0, t2);
        const B2 = lerp2(A2, A3, t1, t3);
        const C = lerp2(B1, B2, t1, t2);
        out.push({ x: C.x, y: C.y, p: pa + (pb - pa) * f });
      }
    }
    return out;
  }

  // Evenly spaced points (keeps both end points). The brush renderer tapers line ends by point
  // INDEX, so spacing must be uniform or straight sides (few points) would look thin / faint.
  function resampleUniform(pts, step) {
    const n = pts.length;
    if (n < 2) return pts;
    const out = [pts[0]];
    let carry = step;
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i];
      const seg = Math.hypot(b.x - a.x, b.y - a.y);
      if (seg < 1e-6) continue;
      const pa = a.p ?? 0.65, pb = b.p ?? 0.65;
      let d = carry;
      while (d <= seg) {
        const t = d / seg;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: pa + (pb - pa) * t });
        d += step;
      }
      carry = d - seg;
    }
    const last = pts[n - 1];
    const tail = out[out.length - 1];
    if (Math.hypot(last.x - tail.x, last.y - tail.y) > step * 0.35) out.push(last);
    else out[out.length - 1] = last;
    return out;
  }

  function chainLength(c) {
    let l = 0;
    for (let i = 1; i < c.length; i++) l += Math.hypot(c[i].x - c[i - 1].x, c[i].y - c[i - 1].y);
    return l;
  }

  // Find sharp corners (turn angle > threshold) so smoothing doesn't round them off
  function detectCorners(pts, closed, thresholdDeg) {
    const n = pts.length;
    if (n < 14) return [];
    const m = closed ? n - 1 : n;
    const s = smoothChain(pts, 2, 1, closed);
    const k = 5;
    const at = i => (closed ? s[((i % m) + m) % m] : s[clamp(i, 0, n - 1)]);
    const ang = new Float32Array(m);
    for (let i = 0; i < m; i++) {
      if (!closed && (i < k || i > n - 1 - k)) continue;
      const a = at(i - k), b = at(i), c = at(i + k);
      const v1x = b.x - a.x, v1y = b.y - a.y, v2x = c.x - b.x, v2y = c.y - b.y;
      const l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l1 < 1 || l2 < 1) continue;
      const cs = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
      ang[i] = (Math.acos(cs) * 180) / Math.PI;
    }
    const out = [];
    for (let i = 0; i < m; i++) {
      if (ang[i] < thresholdDeg) continue;
      let isMax = true;
      for (let j = -k; j <= k && isMax; j++) {
        if (!j) continue;
        const jj = closed ? (((i + j) % m) + m) % m : i + j;
        if (jj < 0 || jj >= m) continue;
        if (ang[jj] > ang[i] || (ang[jj] === ang[i] && j < 0)) isMax = false;
      }
      if (isMax) out.push(i);
    }
    return out;
  }

  // Cut a chain at its corners => list of {pts, closed}
  function splitAtCorners(pts, closed, corners) {
    const n = pts.length;
    if (!corners.length) return [{ pts, closed }];
    let arr = pts;
    let idx;
    if (closed) {
      const c0 = corners[0];
      const m = n - 1;
      arr = pts.slice(c0, m).concat(pts.slice(0, c0 + 1)); // starts and ends at the first corner
      idx = corners.map(c => (c - c0 + m) % m).sort((a, b) => a - b);
      idx.push(arr.length - 1);
    } else {
      idx = [0, ...corners, n - 1];
    }
    const segs = [];
    for (let i = 0; i < idx.length - 1; i++) {
      const part = arr.slice(idx[i], idx[i + 1] + 1);
      if (part.length >= 2) segs.push({ pts: part, closed: false });
    }
    return segs;
  }

  // Smooth low-frequency sideways drift => "drawn by hand" feel
  function wobblePoints(pts, amp, seed, fade) {
    const n = pts.length;
    if (n < 3 || amp <= 0) return pts;
    const ph1 = (seed * 12.9898) % 6.2831, ph2 = (seed * 78.233) % 6.2831;
    const lam1 = 75, lam2 = 27;
    let total = 0;
    const arc = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      arc[i] = total;
    }
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      let tx = b.x - a.x, ty = b.y - a.y;
      const l = Math.hypot(tx, ty) || 1;
      tx /= l; ty /= l;
      let f = 1;
      if (fade) {
        const edge = Math.min(arc[i], total - arc[i]);
        const t = clamp(edge / 14, 0, 1);
        f = t * t * (3 - 2 * t);
      }
      const off = amp * f * (0.65 * Math.sin((arc[i] / lam1) * 6.2831 + ph1) + 0.35 * Math.sin((arc[i] / lam2) * 6.2831 + ph2));
      out[i] = { x: pts[i].x - ty * off, y: pts[i].y + tx * off, p: pts[i].p };
    }
    return out;
  }

  // Outline colour sampled from the picture: take the darker side of the edge, then deepen it
  function sampleOutlineColor(map, chain, mode) {
    const { width: w, height: h, rgba } = map;
    const n = chain.length;
    const picks = Math.min(14, n);
    let r = 0, g = 0, b = 0, cnt = 0;
    const px = (x, y) => {
      const xi = clamp(Math.round(x), 0, w - 1), yi = clamp(Math.round(y), 0, h - 1);
      const o = (yi * w + xi) * 4;
      const a = rgba[o + 3] / 255;
      return [rgba[o] * a + 255 * (1 - a), rgba[o + 1] * a + 255 * (1 - a), rgba[o + 2] * a + 255 * (1 - a)];
    };
    const lumOf = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
    for (let k = 0; k < picks; k++) {
      const i = Math.floor((k + 0.5) * n / picks);
      const p = chain[i];
      let c;
      if (mode === 'ink') {
        c = px(p.x, p.y);
      } else {
        const a = chain[Math.max(0, i - 2)], bq = chain[Math.min(n - 1, i + 2)];
        let tx = bq.x - a.x, ty = bq.y - a.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l; ty /= l;
        const c1 = px(p.x - ty * 3, p.y + tx * 3);
        const c2 = px(p.x + ty * 3, p.y - tx * 3);
        c = lumOf(c1) < lumOf(c2) ? c1 : c2;
      }
      r += c[0]; g += c[1]; b += c[2]; cnt++;
    }
    const k = mode === 'ink' ? 0.9 : 0.55;
    const to = v => Math.round(clamp((v / cnt) * k, 0, 255)).toString(16).padStart(2, '0');
    return '#' + to(r) + to(g) + to(b);
  }

  // ---------------------------------------------------------------------------
  // 6. Public: trace to vector strokes
  // ---------------------------------------------------------------------------

  function traceToStrokes(srcCanvas, destRect, opts = {}, nextSeqId = () => Date.now()) {
    const map = extractEdgeMap(srcCanvas, opts);
    const { edges, width: w, height: h, strength, strengthKind, high, rgba } = map;

    let chains = pixelChains(edges, w, h);
    const minLen = Math.max(3, Math.round(opts.minLength ?? 10));
    chains = joinChains(chains, opts.joinGap ?? 4);
    chains = chains.filter(c => c.length >= 2 && chainLength(c) >= minLen);

    // Reference strength = what counts as a "full" line (92nd percentile over the edge pixels)
    const vals = [];
    for (let i = 0; i < w * h; i++) if (edges[i]) vals.push(strength[i]);
    vals.sort((a, b) => a - b);
    const ref = Math.max(1e-3, vals[Math.floor(vals.length * 0.92)] || 1);
    const strAt = (x, y) => {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = clamp(y + dy, 0, h - 1);
        for (let dx = -1; dx <= 1; dx++) {
          const v = strength[yy * w + clamp(x + dx, 0, w - 1)];
          if (v > m) m = v;
        }
      }
      return m;
    };

    // Options
    const curve = clamp(opts.curve ?? 6, 0, 10);
    const radius = curve === 0 ? 0 : Math.round(1 + curve * 0.7);
    const passes = curve >= 7 ? 3 : curve >= 3 ? 2 : 1;
    const varAmt = clamp(opts.widthVar ?? 0, 0, 100) / 100;
    const keepCorners = opts.corners !== false;
    const effect = opts.effect || 'none'; // none | wobble | double
    const colorMode = opts.colorMode || 'fixed';

    const sx = destRect.w / w;
    const sy = destRect.h / h;
    const ox = destRect.x, oy = destRect.y;

    const brushId = opts.brushId || 'felt-pen';
    const brush = (STUDIO.Brushes && STUDIO.Brushes.getById) ? STUDIO.Brushes.getById(brushId) : null;
    const fixedColor = opts.color || '#111111';
    const size = Math.max(1, opts.thickness ?? 3);
    const animTagged = !!opts.animTagged;
    // Tapered ends follow the brush's own character, scaled by how much width variation is wanted
    const taperMul = 0.25 + 0.75 * varAmt;
    const taperS = brush && brush.taperStart != null ? brush.taperStart * taperMul : 0.1;
    const taperE = brush && brush.taperEnd != null ? brush.taperEnd * taperMul : 0.1;

    const strokes = [];
    let order = 0;
    for (let idx = 0; idx < chains.length; idx++) {
      const chain = chains[idx];

      // line strength / thickness along the chain
      const raw = new Float32Array(chain.length);
      let meanRaw = 0;
      for (let i = 0; i < chain.length; i++) {
        const v = strAt(Math.round(chain[i].x), Math.round(chain[i].y));
        raw[i] = v;
        meanRaw += v;
      }
      meanRaw /= chain.length;
      // Short + weak = texture noise, not a real contour
      if (strengthKind === 'mag' && chainLength(chain) < minLen * 2.5 && meanRaw < high * 1.35) continue;

      const t = smoothScalar(raw.map(v => Math.min(1, v / ref)), 7);
      let pts = chain.map((q, i) => ({
        x: q.x + 0.5,
        y: q.y + 0.5,
        p: 0.65 + (0.2 + 0.7 * Math.pow(t[i], 0.85) - 0.65) * varAmt
      }));

      let closed = pts.length > 12 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1.6;
      if (closed && (pts[0].x !== pts[pts.length - 1].x || pts[0].y !== pts[pts.length - 1].y)) {
        pts.push({ x: pts[0].x, y: pts[0].y, p: pts[0].p });
      }

      // Off = only extreme hairpin spikes stay sharp; everything else is rounded
      const corners = detectCorners(pts, closed, keepCorners ? 58 : 115);
      const segs = splitAtCorners(pts, closed, corners);
      let out = [];
      for (const seg of segs) {
        let c = seg.pts;
        if (radius > 0) c = adaptiveSmooth(c, radius, passes, seg.closed, curve / 10);
        c = simplifyRDP(c, 0.3 + curve * 0.02);
        if (curve > 0) c = curveInterpolate(c, 2.2, seg.closed);
        c = resampleUniform(c, 2.0);
        out = out.length ? out.concat(c.slice(1)) : c;
      }
      if (out.length < 2) continue;

      let color = fixedColor;
      if (colorMode === 'image') color = sampleOutlineColor(map, pts, strengthKind === 'thick' ? 'ink' : 'edge');

      const base = out.map(q => ({ x: ox + q.x * sx, y: oy + q.y * sy, p: clamp(q.p ?? 0.65, 0.12, 1.1) }));
      const seed = 1000 + idx * 17;

      // A closed contour has no real start/end: don't taper it (would leave a thin spot at the seam)
      const tS = closed ? 0 : taperS;
      const tE = closed ? 0 : taperE;
      const makeStroke = (points, sz, opacity, seedOff) => ({
        id: nextSeqId(),
        brushId,
        isEraser: false,
        color,
        size: sz,
        opacity,
        taperStart: tS,
        taperEnd: tE,
        animTagged,
        seed: seed + seedOff,
        points
      });

      // Hand-drift amplitudes are capped so thick brushes don't turn into chaos
      if (effect === 'double') {
        strokes.push(makeStroke(wobblePoints(base, Math.min(1.6, size * 0.25 + 0.4), seed, true), size, 1, 0));
        strokes.push(makeStroke(wobblePoints(base, Math.min(3.2, size * 0.7 + 0.6), seed + 91, true), Math.max(1, size * 0.65), 0.72, 5));
      } else if (effect === 'wobble') {
        strokes.push(makeStroke(wobblePoints(base, Math.min(2, size * 0.3 + 0.5), seed, false), size, 1, 0));
      } else {
        strokes.push(makeStroke(base, size, 1, 0));
      }
      order++;
    }
    // Longest lines first: important contours get drawn (and survive caps) first
    strokes.sort((a, b) => b.points.length - a.points.length);
    return strokes;
  }

  // Raster preview helper (kept for compatibility)
  function traceToRasterCanvas(srcCanvas, targetW, targetH, destRect, opts = {}) {
    const map = extractEdgeMap(srcCanvas, opts);
    const { edges, width: w, height: h } = map;
    const rgb = STUDIO.Brushes.hexToRgb(opts.color || '#111111');

    const thick = Math.max(1, Math.round(opts.thickness ?? 2));
    let mask = edges;
    if (thick > 1) {
      const passes = Math.min(4, Math.floor(thick / 2));
      for (let pass = 0; pass < passes; pass++) {
        const next = new Uint8Array(mask);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const p = y * w + x;
            if (mask[p]) continue;
            if (mask[p - 1] || mask[p + 1] || mask[p - w] || mask[p + w]) next[p] = 1;
          }
        }
        mask = next;
      }
    }

    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    const sCtx = small.getContext('2d');
    const img = sCtx.createImageData(w, h);
    const d = img.data;
    for (let i = 0; i < w * h; i++) {
      if (!mask[i]) continue;
      const p = i * 4;
      d[p] = rgb.r; d[p + 1] = rgb.g; d[p + 2] = rgb.b; d[p + 3] = 255;
    }
    sCtx.putImageData(img, 0, 0);

    const out = document.createElement('canvas');
    out.width = targetW; out.height = targetH;
    out.getContext('2d').drawImage(small, destRect.x, destRect.y, destRect.w, destRect.h);
    return out;
  }

  STUDIO.AutoTrace = {
    extractEdgeMap,
    traceToStrokes,
    traceToRasterCanvas
  };
})(window);
