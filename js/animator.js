(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  const STYLES = [
    {
      id: 'classic-jiggle',
      name: 'Classic Jiggle (Gaya Video)',
      desc: 'Garis hidup klasik @doodrawapp, boil organik & ketebalan berdenyut',
      badge: 'Video',
      stepped: true
    },
    {
      id: 'squigglevision',
      name: 'Squigglevision (Kartun 90an)',
      desc: 'Goyangan garis ekspresif penuh energi di tiap segmen',
      badge: 'Boil',
      stepped: true
    },
    {
      id: 'flipnote-boil',
      name: 'Flipnote Sketch Boil',
      desc: 'Efek gambar ulang kasar ala animasi Flipnote frame-by-frame',
      badge: 'Sketch',
      stepped: true
    },
    {
      id: 'electric-shiver',
      name: 'Electric / Manga Shock!',
      desc: 'Getaran cepat tajam cocok untuk ekspresi kaget/emosi anime',
      badge: 'Shock',
      stepped: true
    },
    {
      id: 'chromatic-glitch',
      name: 'Chromatic RGB Glitch',
      desc: 'Garis jiggle dengan bayangan Cyan & Magenta bergeser',
      badge: 'FX',
      stepped: true
    },
    {
      id: 'sketch-echo',
      name: 'Sketch Echo (Double Line)',
      desc: 'Garis utama ditambah garis bayangan pensil yang bergetar',
      badge: 'Duo',
      stepped: true
    },
    {
      id: 'breathing-pulse',
      name: 'Breathing Elastic Pulse',
      desc: 'Ketebalan garis mengembang-mengempis halus & mengambang',
      badge: 'Smooth',
      stepped: false
    },
    {
      id: 'liquid-wave',
      name: 'Liquid Wavy Flow',
      desc: 'Gelombang air mengalir lembut sepanjang goresan',
      badge: 'Wave',
      stepped: false
    },
    {
      id: 'neon-shimmer',
      name: 'Neon Aura Shimmer',
      desc: 'Garis berkilau bercahaya dengan denyut neon lembut',
      badge: 'Glow',
      stepped: false
    }
  ];

  // Fast deterministic 2D/3D hash in [-1, 1]
  function hash3(a, b, c) {
    let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647);
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    h = (h ^ (h >>> 16)) >>> 0;
    return (h / 2147483648) - 1; // [-1, 1]
  }

  function createDefaultState() {
    return {
      enabled: false,
      playing: true,
      style: 'classic-jiggle',
      scope: 'all', // 'all' | 'tagged' | 'raster-all'
      speed: 8, // FPS (1..24)
      thickness: 0.35, // 0..1
      amplitude: 2.2, // px
      loopFrames: 4, // 2..8
      time: 0,
      frameIndex: 0
    };
  }

  function isSteppedStyle(styleId) {
    const found = STYLES.find(s => s.id === styleId);
    return found ? found.stepped : true;
  }

  function shouldAnimateLayer(layer, state) {
    if (!state || !state.enabled) {
      return layer.animMode === 'on';
    }
    if (layer.animMode === 'off') return false;
    return true;
  }

  function getCacheSignature(state) {
    return `${state.style}|${state.scope}|${state.thickness.toFixed(2)}|${state.amplitude.toFixed(2)}|${state.loopFrames}`;
  }

  function getStrokeAnimOptions(stroke, state) {
    const f = state.frameIndex % Math.max(2, state.loopFrames || 4);
    const amp = state.amplitude ?? 2.2;
    const thickAmt = state.thickness ?? 0.35;
    const seed = stroke.seed || 101;
    const style = state.style || 'classic-jiggle';
    const tSec = state.time || 0;

    if (style === 'classic-jiggle') {
      const tJitter = 1 + hash3(seed, f, 99) * thickAmt * 0.42;
      return {
        seedOffset: f * 131,
        thicknessScale: tJitter,
        extraJitter: thickAmt * 0.08,
        perturbPoint(pt, idx) {
          // Group neighboring points slightly so curves bend organically instead of spiky noise
          const grp = Math.floor(idx / 2);
          const dx = hash3(seed + grp, f, 11) * amp;
          const dy = hash3(seed + grp, f, 23) * amp;
          return { x: pt.x + dx, y: pt.y + dy, p: pt.p };
        }
      };
    }

    if (style === 'squigglevision') {
      const tJitter = 1 + hash3(seed, f, 404) * thickAmt * 0.55;
      return {
        seedOffset: f * 257,
        thicknessScale: tJitter,
        extraJitter: thickAmt * 0.12,
        perturbPoint(pt, idx) {
          const dx = hash3(seed + idx, f, 31) * amp * 1.35;
          const dy = hash3(seed + idx, f, 47) * amp * 1.35;
          return { x: pt.x + dx, y: pt.y + dy, p: pt.p };
        }
      };
    }

    if (style === 'flipnote-boil') {
      const globalDx = hash3(seed, f, 1) * amp * 0.8;
      const globalDy = hash3(seed, f, 2) * amp * 0.8;
      return {
        seedOffset: f * 509,
        thicknessScale: 1 + hash3(seed, f, 3) * thickAmt * 0.3,
        extraJitter: 0.06,
        perturbPoint(pt, idx) {
          const grp = Math.floor(idx / 3);
          const dx = globalDx + hash3(seed + grp, f, 71) * amp * 0.75;
          const dy = globalDy + hash3(seed + grp, f, 83) * amp * 0.75;
          return { x: pt.x + dx, y: pt.y + dy, p: pt.p };
        }
      };
    }

    if (style === 'electric-shiver') {
      return {
        seedOffset: f * 911,
        thicknessScale: 1 + hash3(seed, f, 19) * thickAmt * 0.65,
        extraJitter: 0.14,
        perturbPoint(pt, idx) {
          const sign = (idx % 2 === 0 ? 1 : -1);
          const dx = hash3(seed + idx * 3, f, 5) * amp * 1.5 * sign;
          const dy = hash3(seed + idx * 3, f, 9) * amp * 1.5;
          return { x: pt.x + dx, y: pt.y + dy, p: pt.p };
        }
      };
    }

    if (style === 'chromatic-glitch') {
      const glitchShift = hash3(seed, f, 777) * amp * 1.9;
      return {
        seedOffset: f * 173,
        thicknessScale: 1 + hash3(seed, f, 202) * thickAmt * 0.3,
        chromaticOffset: { x: glitchShift, y: hash3(seed, f, 778) * amp * 0.7 },
        perturbPoint(pt, idx) {
          const grp = Math.floor(idx / 2);
          return {
            x: pt.x + hash3(seed + grp, f, 15) * amp * 0.7,
            y: pt.y + hash3(seed + grp, f, 29) * amp * 0.7,
            p: pt.p
          };
        }
      };
    }

    if (style === 'sketch-echo') {
      return {
        seedOffset: f * 317,
        thicknessScale: 1 + hash3(seed, f, 18) * thickAmt * 0.25,
        echoOffset: {
          x: hash3(seed, f, 61) * (amp * 1.6 + 2),
          y: hash3(seed, f, 62) * (amp * 1.6 + 2)
        },
        perturbPoint(pt, idx) {
          const grp = Math.floor(idx / 2);
          return {
            x: pt.x + hash3(seed + grp, f, 12) * amp * 0.65,
            y: pt.y + hash3(seed + grp, f, 13) * amp * 0.65,
            p: pt.p
          };
        }
      };
    }

    if (style === 'breathing-pulse') {
      const spd = (state.speed || 8) * 0.45;
      const phase = tSec * spd + (seed % 10);
      const pulse = Math.sin(phase);
      return {
        seedOffset: 0,
        thicknessScale: Math.max(0.45, 1 + pulse * thickAmt * 0.75),
        perturbPoint(pt, idx) {
          const dy = Math.sin(phase + idx * 0.12) * amp * 0.85;
          const dx = Math.cos(phase * 0.8 + idx * 0.1) * amp * 0.45;
          return { x: pt.x + dx, y: pt.y + dy, p: pt.p };
        }
      };
    }

    if (style === 'liquid-wave') {
      const spd = (state.speed || 8) * 0.7;
      const phase = tSec * spd + (seed % 7);
      return {
        seedOffset: 0,
        thicknessScale: 1 + Math.sin(phase) * thickAmt * 0.25,
        perturbPoint(pt, idx) {
          const wave = Math.sin(phase + pt.x * 0.04 + pt.y * 0.03 + idx * 0.22);
          return {
            x: pt.x + wave * amp * 1.25,
            y: pt.y + Math.cos(phase + pt.x * 0.035) * amp * 1.25,
            p: pt.p
          };
        }
      };
    }

    // neon-shimmer
    const spd = (state.speed || 8) * 0.8;
    const phase = tSec * spd + (seed % 11);
    return {
      seedOffset: 0,
      thicknessScale: 1 + Math.sin(phase) * thickAmt * 0.35,
      neonPulse: 0.65 + Math.sin(phase) * 0.35,
      perturbPoint(pt, idx) {
        return {
          x: pt.x + Math.sin(phase + idx * 0.2) * amp * 0.4,
          y: pt.y + Math.cos(phase + idx * 0.2) * amp * 0.4,
          p: pt.p
        };
      }
    };
  }

  function renderStrokeWithAnimation(ctx, stroke, state) {
    const opts = getStrokeAnimOptions(stroke, state);
    const Brushes = STUDIO.Brushes;

    if (opts.chromaticOffset && !stroke.isEraser) {
      const ox = opts.chromaticOffset.x;
      const oy = opts.chromaticOffset.y;
      ctx.save();
      ctx.globalAlpha = (stroke.opacity ?? 1) * 0.55;
      Brushes.renderStroke(ctx, Object.assign({}, stroke, { color: '#00f5ff' }), {
        ...opts,
        perturbPoint: (pt, i, s) => {
          const p = opts.perturbPoint(pt, i, s);
          return { x: p.x - ox, y: p.y - oy, p: p.p };
        }
      });
      Brushes.renderStroke(ctx, Object.assign({}, stroke, { color: '#ff2a85' }), {
        ...opts,
        perturbPoint: (pt, i, s) => {
          const p = opts.perturbPoint(pt, i, s);
          return { x: p.x + ox, y: p.y + oy, p: p.p };
        }
      });
      ctx.restore();
    }

    if (opts.echoOffset && !stroke.isEraser) {
      const ex = opts.echoOffset.x;
      const ey = opts.echoOffset.y;
      ctx.save();
      ctx.globalAlpha = (stroke.opacity ?? 1) * 0.35;
      Brushes.renderStroke(ctx, Object.assign({}, stroke, { size: Math.max(1.5, stroke.size * 0.72) }), {
        ...opts,
        perturbPoint: (pt, i, s) => {
          const p = opts.perturbPoint(pt, i, s);
          return { x: p.x + ex, y: p.y + ey, p: p.p };
        }
      });
      ctx.restore();
    }

    if (opts.neonPulse !== undefined && !stroke.isEraser) {
      ctx.save();
      ctx.shadowColor = stroke.color || '#22d3ee';
      ctx.shadowBlur = 8 + opts.neonPulse * (6 + (state.thickness || 0.35) * 18);
      Brushes.renderStroke(ctx, stroke, opts);
      ctx.restore();
      return;
    }

    Brushes.renderStroke(ctx, stroke, opts);
  }

  // Optional boil for rasterized pixels (flood fills, shapes, imported images) when scope === 'raster-all'
  function drawBoiledRaster(ctx, srcCanvas, state, layerId) {
    const f = state.frameIndex % Math.max(2, state.loopFrames || 4);
    const amp = Math.min(6, (state.amplitude || 2) * 0.85);
    const h = srcCanvas.height;
    const w = srcCanvas.width;
    const strip = 16;
    const seed = layerId ? layerId.charCodeAt(layerId.length - 1) : 7;

    if (isSteppedStyle(state.style)) {
      for (let y = 0; y < h; y += strip) {
        const sh = Math.min(strip, h - y);
        const dx = hash3(seed, y, f) * amp;
        const dy = hash3(seed + 19, y, f) * (amp * 0.35);
        ctx.drawImage(srcCanvas, 0, y, w, sh, dx, y + dy, w, sh);
      }
    } else {
      const phase = (state.time || 0) * (state.speed || 8) * 0.65;
      for (let y = 0; y < h; y += strip) {
        const sh = Math.min(strip, h - y);
        const dx = Math.sin(phase + y * 0.04) * amp;
        ctx.drawImage(srcCanvas, 0, y, w, sh, dx, y, w, sh);
      }
    }
  }

  STUDIO.Animator = {
    STYLES,
    createDefaultState,
    isSteppedStyle,
    shouldAnimateLayer,
    getCacheSignature,
    getStrokeAnimOptions,
    renderStrokeWithAnimation,
    drawBoiledRaster
  };
})(window);
