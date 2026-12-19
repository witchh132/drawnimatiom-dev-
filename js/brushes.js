(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  // Deterministic fast PRNG for reproducible textures & boil frames
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const clean = (hex || '#000000').replace('#', '');
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean.padEnd(6, '0').slice(0, 6);
    const num = parseInt(full, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function hslToCss(h, s, l, a = 1) {
    return `hsla(${((h % 360) + 360) % 360}, ${s}%, ${l}%, ${a})`;
  }

  const BRUSHES = [
    // --- VIDEO SIGNATURE & INK PENS ---
    {
      id: 'felt-pen',
      name: 'Felt Pen',
      cat: 'ink',
      desc: 'Tinta spidol halus (seperti di video)',
      engine: 'round',
      defaultSize: 8,
      spacing: 0.08,
      hardness: 0.92,
      taperStart: 0.25,
      taperEnd: 0.35,
      jitter: 0.02,
      pressureSize: 0.55
    },
    {
      id: 'wobbly-pen',
      name: 'Wobbly Pen',
      cat: 'ink',
      desc: 'Garis organik bergetar natural (video)',
      engine: 'wobbly',
      defaultSize: 7,
      spacing: 0.1,
      hardness: 0.9,
      taperStart: 0.2,
      taperEnd: 0.25,
      jitter: 0.14,
      pressureSize: 0.5
    },
    {
      id: 'sticky-ink',
      name: 'Sticky Ink',
      cat: 'ink',
      desc: 'Tinta pekat ekspresif tebal-tipis (video)',
      engine: 'sticky',
      defaultSize: 10,
      spacing: 0.08,
      hardness: 0.96,
      taperStart: 0.45,
      taperEnd: 0.5,
      jitter: 0.04,
      pressureSize: 0.85
    },
    {
      id: 'g-pen',
      name: 'Dip Pen (G-Pen)',
      cat: 'ink',
      desc: 'Lineart manga klasik ujung tajam',
      engine: 'round',
      defaultSize: 6,
      spacing: 0.06,
      hardness: 1.0,
      taperStart: 0.65,
      taperEnd: 0.75,
      jitter: 0,
      pressureSize: 0.85
    },
    {
      id: 'mapping-pen',
      name: 'Mapping Pen',
      cat: 'ink',
      desc: 'Pena detail manga super halus',
      engine: 'round',
      defaultSize: 3.5,
      spacing: 0.06,
      hardness: 0.98,
      taperStart: 0.6,
      taperEnd: 0.7,
      jitter: 0,
      pressureSize: 0.7
    },
    {
      id: 'genius-pen',
      name: 'Genius Pen',
      cat: 'ink',
      desc: 'Tinta komik bulat mulus anti-patah',
      engine: 'round',
      defaultSize: 9,
      spacing: 0.07,
      hardness: 0.94,
      taperStart: 0.3,
      taperEnd: 0.35,
      jitter: 0,
      pressureSize: 0.4
    },
    {
      id: 'fineliner',
      name: 'Technical Fineliner',
      cat: 'ink',
      desc: 'Ketebalan konsisten untuk arsitek/komik',
      engine: 'round',
      defaultSize: 3,
      spacing: 0.08,
      hardness: 1.0,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0.05
    },
    {
      id: 'calligraphy',
      name: 'Calligraphy Nib',
      cat: 'ink',
      desc: 'Ujung miring 45° ala kaligrafi',
      engine: 'chisel',
      angle: -Math.PI / 4,
      aspect: 0.28,
      defaultSize: 18,
      spacing: 0.05,
      hardness: 0.98,
      taperStart: 0.1,
      taperEnd: 0.1,
      jitter: 0,
      pressureSize: 0.25
    },
    {
      id: 'fountain-pen',
      name: 'Fountain Pen',
      cat: 'ink',
      desc: 'Tinta pulpen klasik dengan bleed halus',
      engine: 'round',
      defaultSize: 5,
      spacing: 0.08,
      hardness: 0.86,
      taperStart: 0.35,
      taperEnd: 0.4,
      jitter: 0.01,
      pressureSize: 0.6
    },

    // --- PENCIL & DRY MEDIA ---
    {
      id: 'charcoal',
      name: 'Charcoal',
      cat: 'pencil',
      desc: 'Arang bertekstur kasar dramatis (video)',
      engine: 'grain',
      grainDensity: 14,
      grainSpread: 0.62,
      defaultSize: 18,
      spacing: 0.14,
      hardness: 0.55,
      taperStart: 0.15,
      taperEnd: 0.2,
      jitter: 0.12,
      pressureSize: 0.5
    },
    {
      id: 'crayon',
      name: 'Crayon',
      cat: 'pencil',
      desc: 'Krayon lilin berbutir hangat (video)',
      engine: 'grain',
      grainDensity: 18,
      grainSpread: 0.52,
      wax: true,
      defaultSize: 16,
      spacing: 0.12,
      hardness: 0.72,
      taperStart: 0.1,
      taperEnd: 0.15,
      jitter: 0.08,
      pressureSize: 0.45
    },
    {
      id: 'pencil-hb',
      name: 'Pencil (HB)',
      cat: 'pencil',
      desc: 'Pensil grafit sketsa standar',
      engine: 'grain',
      grainDensity: 9,
      grainSpread: 0.45,
      defaultSize: 4,
      spacing: 0.1,
      hardness: 0.75,
      taperStart: 0.3,
      taperEnd: 0.35,
      jitter: 0.05,
      pressureSize: 0.45
    },
    {
      id: 'pencil-4b',
      name: 'Sketch Pencil (4B)',
      cat: 'pencil',
      desc: 'Pensil sketsa lembut & gelap untuk shading',
      engine: 'grain',
      grainDensity: 15,
      grainSpread: 0.58,
      defaultSize: 9,
      spacing: 0.1,
      hardness: 0.6,
      taperStart: 0.25,
      taperEnd: 0.3,
      jitter: 0.08,
      pressureSize: 0.55
    },
    {
      id: 'mech-pencil',
      name: 'Mechanical Pencil',
      cat: 'pencil',
      desc: 'Pensil mekanik 0.5mm presisi',
      engine: 'grain',
      grainDensity: 6,
      grainSpread: 0.25,
      defaultSize: 2.5,
      spacing: 0.09,
      hardness: 0.9,
      taperStart: 0.2,
      taperEnd: 0.2,
      jitter: 0.02,
      pressureSize: 0.3
    },
    {
      id: 'chalk',
      name: 'Pastel Chalk',
      cat: 'pencil',
      desc: 'Kapur pastel lembut bertepung',
      engine: 'grain',
      grainDensity: 22,
      grainSpread: 0.75,
      defaultSize: 24,
      spacing: 0.16,
      hardness: 0.35,
      taperStart: 0.1,
      taperEnd: 0.1,
      jitter: 0.15,
      pressureSize: 0.4
    },

    // --- PAINT, MARKER & AIRBRUSH ---
    {
      id: 'alcohol-marker',
      name: 'Alcohol Marker',
      cat: 'paint',
      desc: 'Spidol Copic semi-transparan berlapis',
      engine: 'marker',
      defaultSize: 22,
      spacing: 0.08,
      hardness: 0.85,
      taperStart: 0.05,
      taperEnd: 0.05,
      jitter: 0,
      pressureSize: 0.2,
      alphaMul: 0.48
    },
    {
      id: 'chisel-marker',
      name: 'Chisel Highlighter',
      cat: 'paint',
      desc: 'Stabilo lebar ujung miring',
      engine: 'chisel',
      angle: -0.35,
      aspect: 0.35,
      defaultSize: 28,
      spacing: 0.06,
      hardness: 0.88,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0.1,
      alphaMul: 0.42
    },
    {
      id: 'watercolor-wet',
      name: 'Watercolor (Wet)',
      cat: 'paint',
      desc: 'Cat air basah dengan tepi pigmen lembut',
      engine: 'watercolor',
      defaultSize: 28,
      spacing: 0.14,
      hardness: 0.35,
      taperStart: 0.1,
      taperEnd: 0.15,
      jitter: 0.08,
      pressureSize: 0.45,
      alphaMul: 0.38
    },
    {
      id: 'gouache',
      name: 'Gouache / Watercolor Mix',
      cat: 'paint',
      desc: 'Cat air pekat bergaya lukisan anime',
      engine: 'round',
      defaultSize: 22,
      spacing: 0.1,
      hardness: 0.65,
      taperStart: 0.2,
      taperEnd: 0.2,
      jitter: 0.03,
      pressureSize: 0.55,
      alphaMul: 0.82
    },
    {
      id: 'acrylic',
      name: 'Acrylic Paint',
      cat: 'paint',
      desc: 'Sapuan cat akrilik tebal berkarakter',
      engine: 'bristle',
      bristles: 9,
      defaultSize: 24,
      spacing: 0.08,
      hardness: 0.88,
      taperStart: 0.15,
      taperEnd: 0.25,
      jitter: 0.04,
      pressureSize: 0.5
    },
    {
      id: 'oil-bristle',
      name: 'Oil Bristle',
      cat: 'paint',
      desc: 'Kuas bulu minyak paralel klasik',
      engine: 'bristle',
      bristles: 14,
      defaultSize: 28,
      spacing: 0.07,
      hardness: 0.92,
      taperStart: 0.2,
      taperEnd: 0.3,
      jitter: 0.05,
      pressureSize: 0.55
    },
    {
      id: 'airbrush-soft',
      name: 'Airbrush (Soft)',
      cat: 'paint',
      desc: 'Semprotan gradasi halus untuk blush & glow',
      engine: 'airbrush',
      defaultSize: 48,
      spacing: 0.12,
      hardness: 0.1,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0.3,
      alphaMul: 0.45
    },
    {
      id: 'airbrush-particle',
      name: 'Airbrush (Particle)',
      cat: 'paint',
      desc: 'Semprotan bintik partikel halus',
      engine: 'spray',
      sprayCount: 24,
      defaultSize: 42,
      spacing: 0.18,
      hardness: 0.7,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0.2,
      pressureSize: 0.25
    },
    {
      id: 'ink-splatter',
      name: 'Ink Splatter',
      cat: 'paint',
      desc: 'Cipratan tinta acak ekspresif',
      engine: 'splatter',
      defaultSize: 34,
      spacing: 0.35,
      hardness: 0.95,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0.45,
      pressureSize: 0.4
    },

    // --- FX, PIXEL & MANGA ---
    {
      id: 'pixel-art',
      name: 'Pixel Brush',
      cat: 'fx',
      desc: 'Kuas pixel kotak tajam untuk pixel art',
      engine: 'pixel',
      defaultSize: 8,
      spacing: 0.2,
      hardness: 1.0,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0
    },
    {
      id: 'neon-glow',
      name: 'Neon Glow Pen',
      cat: 'fx',
      desc: 'Garis neon bercahaya terang di inti',
      engine: 'neon',
      defaultSize: 10,
      spacing: 0.08,
      hardness: 0.9,
      taperStart: 0.2,
      taperEnd: 0.25,
      jitter: 0,
      pressureSize: 0.4
    },
    {
      id: 'rainbow-pen',
      name: 'Rainbow Spectrum',
      cat: 'fx',
      desc: 'Warna pelangi berubah otomatis sepanjang garis',
      engine: 'rainbow',
      defaultSize: 12,
      spacing: 0.08,
      hardness: 0.95,
      taperStart: 0.25,
      taperEnd: 0.3,
      jitter: 0,
      pressureSize: 0.5
    },
    {
      id: 'dashed-line',
      name: 'Stitch / Dashed Pen',
      cat: 'fx',
      desc: 'Garis putus-putus / jahitan rapi',
      engine: 'dashed',
      defaultSize: 6,
      spacing: 1.5,
      hardness: 0.98,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0.1
    },
    {
      id: 'screentone',
      name: 'Manga Screentone',
      cat: 'fx',
      desc: 'Pola titik halftone manga klasik',
      engine: 'screentone',
      defaultSize: 32,
      spacing: 0.28,
      hardness: 1.0,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0,
      pressureSize: 0.2
    },
    {
      id: 'sparkle',
      name: 'Sparkle Starlight',
      cat: 'fx',
      desc: 'Taburan kilau bintang anime',
      engine: 'sparkle',
      defaultSize: 26,
      spacing: 0.55,
      hardness: 0.9,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0.55,
      pressureSize: 0.4
    },
    {
      id: 'foliage',
      name: 'Leaf & Foliage',
      cat: 'fx',
      desc: 'Stempel daun acak untuk latar alam',
      engine: 'foliage',
      defaultSize: 28,
      spacing: 0.42,
      hardness: 0.95,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0.5,
      pressureSize: 0.35
    },
    {
      id: 'speed-hatch',
      name: 'Speed Hatching',
      cat: 'fx',
      desc: 'Garis arsiran paralel gaya komik/video',
      engine: 'hatch',
      defaultSize: 18,
      spacing: 0.1,
      hardness: 0.95,
      taperStart: 0.2,
      taperEnd: 0.25,
      jitter: 0.06,
      pressureSize: 0.4
    }
  ];

  const CATEGORIES = [
    { id: 'all', label: 'Semua' },
    { id: 'custom', label: 'Custom & Multi' },
    { id: 'ink', label: 'Tinta & Pen' },
    { id: 'pencil', label: 'Pensil' },
    { id: 'paint', label: 'Cat & Marker' },
    { id: 'fx', label: 'FX & Manga' }
  ];

  const STORAGE_KEY = 'ibismotion_custom_brushes_v1';

  const STARTER_CUSTOM_BRUSHES = [
    {
      id: 'custom-dual-outline',
      isCustom: true,
      name: 'Dual Outline Sticker',
      cat: 'custom',
      desc: 'Multi-warna: Inti + Outline otomatis 2 warna',
      engine: 'custom',
      tipShape: 'round',
      colorMode: 'outline',
      colors: ['#ff4d8d', '#111111'],
      useActiveAsFirst: true,
      defaultSize: 16,
      spacing: 0.08,
      hardness: 0.96,
      alphaMul: 1,
      pressureSize: 0.45,
      taperStart: 0.2,
      taperEnd: 0.25,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: false,
      scatterCount: 1
    },
    {
      id: 'custom-candy-gradient',
      isCustom: true,
      name: 'Cotton Candy Blend',
      cat: 'custom',
      desc: 'Multi-warna: Gradasi halus 3 warna sepanjang garis',
      engine: 'custom',
      tipShape: 'round',
      colorMode: 'cycle',
      colors: ['#ff6b9d', '#7afcff', '#facc15'],
      useActiveAsFirst: false,
      defaultSize: 18,
      spacing: 0.08,
      hardness: 0.9,
      alphaMul: 1,
      pressureSize: 0.5,
      taperStart: 0.25,
      taperEnd: 0.3,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: false,
      scatterCount: 1
    },
    {
      id: 'custom-twin-ribbon',
      isCustom: true,
      name: 'Twin Neon Ribbon',
      cat: 'custom',
      desc: 'Multi-warna: 2 jalur warna paralel sekaligus',
      engine: 'custom',
      tipShape: 'round',
      colorMode: 'parallel',
      colors: ['#6366f1', '#22d3ee'],
      useActiveAsFirst: false,
      defaultSize: 14,
      spacing: 0.07,
      hardness: 0.95,
      alphaMul: 1,
      pressureSize: 0.4,
      taperStart: 0.2,
      taperEnd: 0.2,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: true,
      scatterCount: 1
    },
    {
      id: 'custom-confetti',
      isCustom: true,
      name: 'Party Star Confetti',
      cat: 'custom',
      desc: 'Multi-warna: Taburan bintang 4 warna acak',
      engine: 'custom',
      tipShape: 'star',
      colorMode: 'random',
      colors: ['#ff2a85', '#facc15', '#22d3ee', '#4ade80'],
      useActiveAsFirst: false,
      defaultSize: 22,
      spacing: 0.55,
      hardness: 0.95,
      alphaMul: 1,
      pressureSize: 0.3,
      taperStart: 0,
      taperEnd: 0,
      jitter: 0.65,
      sizeJitter: 0.45,
      angleJitter: 1,
      followAngle: false,
      scatterCount: 2
    }
  ];

  let CUSTOM_BRUSHES = [];
  const _stampImageCache = new Map(); // dataUrl -> { ready, canvas, tinted: Map<color, canvas> }

  function warmStampCache(dataUrl, onReady) {
    if (!dataUrl) return null;
    if (_stampImageCache.has(dataUrl)) {
      const existing = _stampImageCache.get(dataUrl);
      if (!existing.ready && onReady) existing.listeners.push(onReady);
      return existing;
    }
    const entry = { ready: false, canvas: null, tinted: new Map(), listeners: onReady ? [onReady] : [] };
    _stampImageCache.set(dataUrl, entry);
    const img = new Image();
    img.onload = () => {
      const maxD = 160;
      const sc = Math.min(1, maxD / Math.max(img.width || 64, img.height || 64));
      const c = document.createElement('canvas');
      c.width = Math.max(8, Math.round((img.width || 64) * sc));
      c.height = Math.max(8, Math.round((img.height || 64) * sc));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      entry.canvas = c;
      entry.ready = true;
      entry.listeners.forEach(fn => { try { fn(); } catch (_) {} });
      entry.listeners = [];
    };
    img.src = dataUrl;
    return entry;
  }

  function getTintedStamp(entry, color) {
    if (!entry || !entry.ready || !entry.canvas) return null;
    if (entry.tinted.has(color)) return entry.tinted.get(color);
    const c = document.createElement('canvas');
    c.width = entry.canvas.width;
    c.height = entry.canvas.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(entry.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    if (entry.tinted.size > 24) entry.tinted.clear();
    entry.tinted.set(color, c);
    return c;
  }

  function loadCustomBrushes() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        CUSTOM_BRUSHES = JSON.parse(JSON.stringify(STARTER_CUSTOM_BRUSHES));
        saveCustomBrushes();
      } else {
        const parsed = JSON.parse(raw);
        CUSTOM_BRUSHES = Array.isArray(parsed) ? parsed : [];
      }
    } catch (_) {
      CUSTOM_BRUSHES = JSON.parse(JSON.stringify(STARTER_CUSTOM_BRUSHES));
    }
    CUSTOM_BRUSHES.forEach(b => {
      if (b.stampDataUrl) warmStampCache(b.stampDataUrl);
    });
  }

  function saveCustomBrushes() {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(CUSTOM_BRUSHES));
      }
    } catch (_) { /* ignore storage quota errors */ }
  }

  function getAll() {
    return [...CUSTOM_BRUSHES, ...BRUSHES];
  }

  function getById(id) {
    return CUSTOM_BRUSHES.find(b => b.id === id) || BRUSHES.find(b => b.id === id) || BRUSHES[0];
  }

  function upsertCustomBrush(brushObj) {
    const clean = {
      ...brushObj,
      isCustom: true,
      cat: 'custom',
      engine: 'custom',
      colors: (Array.isArray(brushObj.colors) && brushObj.colors.length > 0) ? brushObj.colors.slice(0, 6) : ['#6366f1', '#22d3ee']
    };
    if (clean.stampDataUrl) warmStampCache(clean.stampDataUrl);
    const idx = CUSTOM_BRUSHES.findIndex(b => b.id === clean.id);
    if (idx >= 0) CUSTOM_BRUSHES[idx] = clean;
    else CUSTOM_BRUSHES.unshift(clean);
    saveCustomBrushes();
    return clean;
  }

  function deleteCustomBrush(id) {
    const before = CUSTOM_BRUSHES.length;
    CUSTOM_BRUSHES = CUSTOM_BRUSHES.filter(b => b.id !== id);
    if (CUSTOM_BRUSHES.length !== before) {
      saveCustomBrushes();
      return true;
    }
    return false;
  }

  function exportCustomBrush(brush) {
    return JSON.stringify({ format: 'ibismotion-brush-v1', brushes: [brush] }, null, 2);
  }

  function exportAllCustomBrushes() {
    return JSON.stringify({ format: 'ibismotion-brush-v1', brushes: CUSTOM_BRUSHES }, null, 2);
  }

  function lerpHex(hexA, hexB, t) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    const r = Math.round(a.r + (b.r - a.r) * t);
    const g = Math.round(a.g + (b.g - a.g) * t);
    const bl = Math.round(a.b + (b.b - a.b) * t);
    return `rgb(${r},${g},${bl})`;
  }

  function sampleCycleColor(colors, stepIndex) {
    if (!colors || colors.length === 0) return '#111111';
    if (colors.length === 1) return colors[0];
    const pos = ((stepIndex * 0.045) % colors.length);
    const i0 = Math.floor(pos) % colors.length;
    const i1 = (i0 + 1) % colors.length;
    return lerpHex(colors[i0], colors[i1], pos - Math.floor(pos));
  }

  loadCustomBrushes();

  // Reusable scratch buffer so translucent strokes don't blotch at point joints
  // Ukuran scratch hanya membesar (tidak pernah dikecilkan) supaya tidak terjadi alokasi ulang
  // berulang saat bergantian menggambar di kanvas besar dan thumbnail kecil.
  let _scratch = null;
  function getScratch(w, h) {
    if (!_scratch) _scratch = document.createElement('canvas');
    if (_scratch.width < w || _scratch.height < h) {
      _scratch.width = Math.max(_scratch.width, w);
      _scratch.height = Math.max(_scratch.height, h);
    }
    return _scratch;
  }

  // Batas atas jangkauan visual sebuah goresan (dalam piksel kanvas). Dipakai agar buffer
  // untuk goresan translucent hanya memproses area goresan, bukan seluruh kanvas.
  // Sengaja dibuat konservatif (lebih besar dari jangkauan nyata semua engine kuas).
  function computeStrokeRegion(stroke, brush, workPts, thicknessScale, jitterAmt, W, H) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let rMax = 0;
    const base = (stroke.size || brush.defaultSize) * 0.5;
    const pFactor = brush.pressureSize || 0;
    for (let i = 0; i < workPts.length; i++) {
      const pt = workPts[i];
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
      const pressure = pt.p !== undefined ? pt.p : 0.65;
      const pMult = 1 - pFactor + pFactor * (0.25 + pressure * 1.15);
      const r = Math.max(0.35, base * pMult * thicknessScale); // tanpa taper = batas atas
      if (r > rMax) rMax = r;
    }
    if (!(minX <= maxX) || !isFinite(minX + minY + maxX + maxY + rMax)) return null;

    const rr = rMax * 1.25; // wobbly/sticky dapat membesarkan radius
    let ext;
    if (brush.engine === 'custom') {
      let tipExt = 1.5;
      if (brush.tipShape === 'image' && brush.stampDataUrl) {
        const entry = _stampImageCache.get(brush.stampDataUrl);
        const cv = entry && entry.ready && entry.canvas;
        const aspect = cv ? cv.height / Math.max(1, cv.width) : 1;
        tipExt = Math.max(1.5, Math.hypot(1, aspect));
      }
      const sizeJ = brush.sizeJitter || 0;
      const scatter = brush.scatterCount > 1 ? 1 : 0;
      ext = rr * ((1 + sizeJ * 0.5) * 1.75 * tipExt + 1.3 * jitterAmt + 1.3 + scatter) + 24;
    } else {
      ext = rr * (5 + 1.3 * jitterAmt) + 24;
    }

    const x0 = Math.max(0, Math.floor(minX - ext));
    const y0 = Math.max(0, Math.floor(minY - ext));
    const x1 = Math.min(W, Math.ceil(maxX + ext));
    const y1 = Math.min(H, Math.ceil(maxY + ext));
    if (x1 <= x0 || y1 <= y0) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // Compute tapered radius along normalized stroke index t in [0..1]
  function computePointRadius(stroke, brush, pt, t, thicknessScale = 1) {
    const base = (stroke.size || brush.defaultSize) * 0.5;
    const pFactor = brush.pressureSize || 0;
    const pressure = pt.p !== undefined ? pt.p : 0.65;
    const pMult = 1 - pFactor + pFactor * (0.25 + pressure * 1.15);

    let taperMult = 1;
    const ts = (stroke.taperStart ?? brush.taperStart ?? 0) * 0.35;
    const te = (stroke.taperEnd ?? brush.taperEnd ?? 0) * 0.35;
    if (ts > 0.01 && t < ts) {
      taperMult *= Math.max(0.12, Math.sin((t / ts) * (Math.PI / 2)));
    }
    if (te > 0.01 && t > 1 - te) {
      taperMult *= Math.max(0.12, Math.sin(((1 - t) / te) * (Math.PI / 2)));
    }

    return Math.max(0.35, base * pMult * taperMult * thicknessScale);
  }

  // Draw one brush stamp at (x, y) with radius r
  function drawStamp(ctx, brush, x, y, r, angle, color, rgb, rand, stepIndex, hardness) {
    const eng = brush.engine;

    if (eng === 'round' || eng === 'marker' || eng === 'sticky' || eng === 'wobbly') {
      if (hardness >= 0.88) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        const inner = Math.max(0, r * hardness * 0.8);
        const g = ctx.createRadialGradient(x, y, inner, x, y, r);
        g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},1)`);
        g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    if (eng === 'chisel') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(brush.angle || -Math.PI / 4);
      ctx.fillStyle = color;
      const w = r * 2;
      const h = Math.max(1.2, w * (brush.aspect || 0.3));
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
      return;
    }

    if (eng === 'grain') {
      const count = brush.grainDensity || 12;
      const spread = brush.grainSpread || 0.55;
      ctx.fillStyle = color;
      for (let i = 0; i < count; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = Math.pow(rand(), 0.7) * r * (0.5 + spread);
        const gx = x + Math.cos(ang) * dist;
        const gy = y + Math.sin(ang) * dist;
        const gr = Math.max(0.6, r * (0.14 + rand() * 0.24));
        ctx.globalAlpha = brush.wax ? (0.35 + rand() * 0.55) : (0.22 + rand() * 0.45);
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (eng === 'watercolor') {
      const g = ctx.createRadialGradient(x, y, r * 0.15, x, y, r * 1.15);
      g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},0.35)`);
      g.addColorStop(0.75, `rgba(${rgb.r},${rgb.g},${rgb.b},0.55)`);
      g.addColorStop(0.95, `rgba(${rgb.r},${rgb.g},${rgb.b},0.72)`);
      g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.15, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (eng === 'bristle') {
      const n = brush.bristles || 10;
      const perp = angle + Math.PI / 2;
      ctx.fillStyle = color;
      for (let i = 0; i < n; i++) {
        const frac = (i / (n - 1)) - 0.5;
        const offset = frac * r * 1.85 + (rand() - 0.5) * r * 0.18;
        const bx = x + Math.cos(perp) * offset;
        const by = y + Math.sin(perp) * offset;
        const br = Math.max(0.7, (r / n) * (1.1 + rand() * 0.7));
        ctx.globalAlpha = 0.5 + rand() * 0.5;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (eng === 'airbrush') {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.3);
      g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},0.28)`);
      g.addColorStop(0.5, `rgba(${rgb.r},${rgb.g},${rgb.b},0.1)`);
      g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r * 1.3, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (eng === 'spray') {
      const n = brush.sprayCount || 20;
      ctx.fillStyle = color;
      for (let i = 0; i < n; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = rand() * r * 1.25;
        const sx = x + Math.cos(ang) * dist;
        const sy = y + Math.sin(ang) * dist;
        ctx.globalAlpha = 0.25 + rand() * 0.65;
        ctx.fillRect(sx, sy, 1.4 + rand() * 1.4, 1.4 + rand() * 1.4);
      }
      ctx.globalAlpha = 1;
      return;
    }

    if (eng === 'splatter') {
      ctx.fillStyle = color;
      const drops = 5 + Math.floor(rand() * 6);
      for (let i = 0; i < drops; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = rand() * r * 1.6;
        const dr = Math.max(1, r * (0.08 + rand() * 0.34));
        ctx.beginPath();
        ctx.arc(x + Math.cos(ang) * dist, y + Math.sin(ang) * dist, dr, 0, Math.PI * 2);
        ctx.fill();
      }
      return;
    }

    if (eng === 'pixel') {
      const s = Math.max(2, Math.round(r * 2));
      const px = Math.round(x / s) * s;
      const py = Math.round(y / s) * s;
      ctx.fillStyle = color;
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
      return;
    }

    if (eng === 'neon') {
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = Math.max(8, r * 2.4);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r * 0.95, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.8, r * 0.42), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    if (eng === 'rainbow') {
      ctx.fillStyle = hslToCss(stepIndex * 6, 92, 56, 1);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    if (eng === 'dashed') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = color;
      const len = Math.max(4, r * 2.2);
      const th = Math.max(1.5, r * 0.8);
      ctx.fillRect(-len / 2, -th / 2, len, th);
      ctx.restore();
      return;
    }

    if (eng === 'screentone') {
      const grid = Math.max(5, Math.round(r * 0.38));
      const dotR = Math.max(1.1, grid * 0.34);
      ctx.fillStyle = color;
      const x0 = Math.floor((x - r) / grid) * grid;
      const y0 = Math.floor((y - r) / grid) * grid;
      for (let gx = x0; gx <= x + r; gx += grid) {
        for (let gy = y0; gy <= y + r; gy += grid) {
          const dx = gx - x;
          const dy = gy - y;
          if (dx * dx + dy * dy <= r * r) {
            ctx.beginPath();
            ctx.arc(gx, gy, dotR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      return;
    }

    if (eng === 'sparkle') {
      ctx.save();
      const sx = x + (rand() - 0.5) * r * 1.4;
      const sy = y + (rand() - 0.5) * r * 1.4;
      const sr = Math.max(2.5, r * (0.35 + rand() * 0.65));
      ctx.translate(sx, sy);
      ctx.rotate(rand() * Math.PI);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * sr, Math.sin(a) * sr);
        ctx.lineTo(Math.cos(a + Math.PI / 4) * sr * 0.24, Math.sin(a + Math.PI / 4) * sr * 0.24);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      return;
    }

    if (eng === 'foliage') {
      ctx.save();
      const leaves = 3;
      ctx.fillStyle = color;
      for (let i = 0; i < leaves; i++) {
        const lx = x + (rand() - 0.5) * r * 1.3;
        const ly = y + (rand() - 0.5) * r * 1.3;
        const lr = Math.max(2, r * (0.28 + rand() * 0.32));
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(rand() * Math.PI * 2);
        ctx.globalAlpha = 0.65 + rand() * 0.35;
        ctx.beginPath();
        ctx.ellipse(0, 0, lr, lr * 0.48, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    if (eng === 'hatch') {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.65);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, r * 0.14);
      for (let k = -2; k <= 2; k++) {
        const off = k * r * 0.36;
        ctx.beginPath();
        ctx.moveTo(off, -r * 0.9);
        ctx.lineTo(off, r * 0.9);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawCustomTip(ctx, brush, x, y, r, rotAngle, color, hardness) {
    const shape = brush.tipShape || 'round';

    if (shape === 'image' && brush.stampDataUrl) {
      const entry = warmStampCache(brush.stampDataUrl);
      if (entry && entry.ready && entry.canvas) {
        const useFull = brush.stampFullColor || brush.colorMode === 'stamp-color';
        const stampImg = useFull ? entry.canvas : getTintedStamp(entry, color);
        if (stampImg) {
          const aspect = stampImg.height / Math.max(1, stampImg.width);
          const dw = r * 2;
          const dh = dw * aspect;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(rotAngle);
          ctx.drawImage(stampImg, -dw / 2, -dh / 2, dw, dh);
          ctx.restore();
          return;
        }
      }
      // Fallback circle while image decodes
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      return;
    }

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rotAngle);
    ctx.fillStyle = color;

    if (shape === 'square') {
      ctx.fillRect(-r, -r, r * 2, r * 2);
    } else if (shape === 'chisel') {
      ctx.rotate(-Math.PI / 4);
      ctx.fillRect(-r, -r * 0.3, r * 2, Math.max(1.4, r * 0.6));
    } else if (shape === 'soft') {
      const rgb = hexToRgb(color);
      const inner = Math.max(0, r * hardness * 0.55);
      const g = ctx.createRadialGradient(0, 0, inner, 0, 0, r * 1.15);
      g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},1)`);
      g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill();
    } else if (shape === 'ring') {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, r * 0.32);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2); ctx.stroke();
    } else if (shape === 'triangle') {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = i % 2 === 0 ? r : r * 0.44;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'heart') {
      const s = r * 0.95;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.78);
      ctx.bezierCurveTo(-s * 1.2, s * 0.05, -s * 0.85, -s * 0.95, 0, -s * 0.25);
      ctx.bezierCurveTo(s * 0.85, -s * 0.95, s * 1.2, s * 0.05, 0, s * 0.78);
      ctx.fill();
    } else if (shape === 'leaf') {
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === 'sparkle') {
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.lineTo(Math.cos(a + Math.PI / 4) * r * 0.24, Math.sin(a + Math.PI / 4) * r * 0.24);
      }
      ctx.closePath();
      ctx.fill();
    } else {
      // round
      if (hardness >= 0.88) {
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      } else {
        const rgb = hexToRgb(color);
        const inner = Math.max(0, r * hardness * 0.8);
        const g = ctx.createRadialGradient(0, 0, inner, 0, 0, r);
        g.addColorStop(0, `rgba(${rgb.r},${rgb.g},${rgb.b},1)`);
        g.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }

  function resolveCustomPalette(brush, activeColor) {
    const raw = (brush.colors && brush.colors.length) ? brush.colors.slice() : [activeColor];
    if (brush.useActiveAsFirst && activeColor) raw[0] = activeColor;
    return raw;
  }

  function iterateCustomSteps(workPts, stroke, brush, thicknessScale, spacingFrac, jitterAmt, rand, cb) {
    if (workPts.length === 1) {
      const p0 = workPts[0];
      const r0 = computePointRadius(stroke, brush, p0, 0.5, thicknessScale);
      cb(p0.x, p0.y, r0, 0, 0, 0.5);
      return;
    }
    let stepIndex = 0;
    let carry = 0;
    for (let i = 1; i < workPts.length; i++) {
      const a = workPts[i - 1];
      const b = workPts[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.01) continue;
      const angle = Math.atan2(dy, dx);
      let d = carry;
      while (d <= dist) {
        const segT = d / dist;
        const totalT = (i - 1 + segT) / Math.max(1, workPts.length - 1);
        const ptInterp = {
          x: a.x + dx * segT,
          y: a.y + dy * segT,
          p: (a.p ?? 0.65) + ((b.p ?? 0.65) - (a.p ?? 0.65)) * segT
        };
        const r = computePointRadius(stroke, brush, ptInterp, totalT, thicknessScale);
        const stepDist = Math.max(1.1, r * 2 * spacingFrac);
        const count = Math.max(1, brush.scatterCount || 1);
        for (let c = 0; c < count; c++) {
          const jx = jitterAmt > 0 ? (rand() - 0.5) * r * 2.4 * jitterAmt : 0;
          const jy = jitterAmt > 0 ? (rand() - 0.5) * r * 2.4 * jitterAmt : 0;
          cb(ptInterp.x + jx, ptInterp.y + jy, r, angle, stepIndex, totalT);
        }
        stepIndex++;
        d += stepDist;
      }
      carry = d - dist;
    }
  }

  function renderCustomStroke(ctx, brush, stroke, workPts, activeColor, rand, thicknessScale, spacingFrac, jitterAmt, hardness) {
    const palette = resolveCustomPalette(brush, activeColor);
    const mode = brush.colorMode || 'single';
    const sizeJitter = brush.sizeJitter || 0;
    const angleJitter = brush.angleJitter || 0;
    const followAngle = brush.followAngle !== false;

    const getRot = (angle) => {
      let rot = followAngle ? angle : 0;
      if (angleJitter > 0) rot += (rand() - 0.5) * Math.PI * 2 * angleJitter;
      return rot;
    };
    const getRad = (r) => sizeJitter > 0 ? Math.max(0.5, r * (1 - sizeJitter * 0.5 + rand() * sizeJitter)) : r;

    if (mode === 'outline' && palette.length >= 2) {
      // Seamless multi-pass outline + core rendering
      const passes = palette.length >= 3
        ? [{ col: palette[2], mult: 1.75 }, { col: palette[1], mult: 1.38 }, { col: palette[0], mult: 0.85 }]
        : [{ col: palette[1], mult: 1.42 }, { col: palette[0], mult: 0.86 }];

      for (const pass of passes) {
        const pRand = mulberry32((stroke.seed || 12345) + 17);
        iterateCustomSteps(workPts, stroke, brush, thicknessScale, spacingFrac, jitterAmt, pRand, (x, y, r, angle) => {
          drawCustomTip(ctx, brush, x, y, getRad(r) * pass.mult, getRot(angle), pass.col, hardness);
        });
      }
      return;
    }

    if (mode === 'parallel' && palette.length >= 2) {
      const n = palette.length;
      iterateCustomSteps(workPts, stroke, brush, thicknessScale, spacingFrac, jitterAmt, rand, (x, y, r, angle) => {
        const perp = angle + Math.PI / 2;
        const strandR = Math.max(0.8, (getRad(r) / n) * 1.15);
        const totalSpan = r * 1.5;
        for (let k = 0; k < n; k++) {
          const frac = n === 1 ? 0 : (k / (n - 1)) - 0.5;
          const ox = Math.cos(perp) * frac * totalSpan;
          const oy = Math.sin(perp) * frac * totalSpan;
          drawCustomTip(ctx, brush, x + ox, y + oy, strandR, getRot(angle), palette[k], hardness);
        }
      });
      return;
    }

    iterateCustomSteps(workPts, stroke, brush, thicknessScale, spacingFrac, jitterAmt, rand, (x, y, r, angle, stepIdx) => {
      let col = palette[0];
      if (mode === 'cycle') col = sampleCycleColor(palette, stepIdx);
      else if (mode === 'random') col = palette[Math.floor(rand() * palette.length)];
      drawCustomTip(ctx, brush, x, y, getRad(r), getRot(angle), col, hardness);
    });
  }

  // Render an entire stroke onto targetCtx, optionally using animation perturbations
  function renderStroke(targetCtx, stroke, animOpts = null) {
    const pts = stroke.points;
    if (!pts || pts.length === 0) return;

    const brush = stroke.brushOverride || getById(stroke.brushId);
    const isEraser = !!stroke.isEraser;
    const strokeOpacity = (stroke.opacity ?? 1) * (brush.alphaMul ?? 1);
    const thicknessScale = animOpts?.thicknessScale ?? 1;
    const perturb = animOpts?.perturbPoint || null;
    const extraJitter = animOpts?.extraJitter ?? 0;

    // Determine whether we need offscreen buffer (for eraser or clean opacity without overlap artifacts)
    const needsBuffer = !isEraser && strokeOpacity < 0.99 && brush.engine !== 'marker' && brush.engine !== 'watercolor' && brush.engine !== 'airbrush';

    const color = isEraser ? '#000000' : (stroke.color || '#111111');
    const rgb = hexToRgb(color);
    const rand = mulberry32((stroke.seed || 12345) + (animOpts?.seedOffset || 0));
    const spacingFrac = Math.max(0.03, stroke.spacing ?? brush.spacing ?? 0.1);
    const jitterAmt = (stroke.jitter ?? brush.jitter ?? 0) + extraJitter;
    const hardness = stroke.hardness ?? brush.hardness ?? 0.9;

    // Build perturbed point list
    const workPts = perturb
      ? pts.map((pt, i) => perturb(pt, i, stroke))
      : pts;

    let ctx = targetCtx;
    let scratch = null;
    let region = null;
    // Bila kanvas tujuan memakai bayangan (mis. animasi neon), glow dapat meluas keluar area goresan:
    // pakai jalur penuh seperti semula (scratch dibersihkan penuh & di-blit penuh).
    const shadowed = needsBuffer && (targetCtx.shadowBlur > 0 || targetCtx.shadowOffsetX !== 0 || targetCtx.shadowOffsetY !== 0);
    if (needsBuffer) {
      const W = targetCtx.canvas.width;
      const H = targetCtx.canvas.height;
      region = computeStrokeRegion(stroke, brush, workPts, thicknessScale, jitterAmt, W, H);
      if (!region) region = { x: 0, y: 0, w: W, h: H };
      if (region.w <= 0 || region.h <= 0) return; // goresan sepenuhnya di luar kanvas
      scratch = getScratch(W, H);
      ctx = scratch.getContext('2d');
      // Hanya area goresan yang dibersihkan & boleh digambar (clip) -> hasil identik, jauh lebih murah
      ctx.save();
      if (shadowed) ctx.clearRect(0, 0, W, H);
      else ctx.clearRect(region.x, region.y, region.w, region.h);
      ctx.beginPath();
      ctx.rect(region.x, region.y, region.w, region.h);
      ctx.clip();
    }

    ctx.save();
    if (isEraser) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = stroke.opacity ?? 1;
    } else if (!needsBuffer) {
      ctx.globalAlpha = strokeOpacity;
    }

    if (!isEraser && brush.engine === 'custom') {
      renderCustomStroke(ctx, brush, stroke, workPts, color, rand, thicknessScale, spacingFrac, jitterAmt, hardness);
    } else if (workPts.length === 1) {
      const p0 = workPts[0];
      const r0 = computePointRadius(stroke, brush, p0, 0.5, thicknessScale);
      drawStamp(ctx, brush, p0.x, p0.y, r0, 0, color, rgb, rand, 0, hardness);
    } else {
      let stepIndex = 0;
      let carry = 0;

      for (let i = 1; i < workPts.length; i++) {
        const a = workPts[i - 1];
        const b = workPts[i];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.01) continue;
        const angle = Math.atan2(dy, dx);

        let d = carry;
        while (d <= dist) {
          const segT = d / dist;
          const totalT = (i - 1 + segT) / Math.max(1, workPts.length - 1);
          const ptInterp = {
            x: a.x + dx * segT,
            y: a.y + dy * segT,
            p: (a.p ?? 0.65) + ((b.p ?? 0.65) - (a.p ?? 0.65)) * segT
          };

          let r = computePointRadius(stroke, brush, ptInterp, totalT, thicknessScale);
          if (brush.engine === 'wobbly') {
            r *= 0.85 + Math.sin(stepIndex * 0.9 + (stroke.seed || 1)) * 0.22;
          } else if (brush.engine === 'sticky') {
            r *= 0.8 + Math.abs(Math.sin(stepIndex * 0.45)) * 0.42;
          }

          const stepDist = Math.max(1.1, r * 2 * spacingFrac);
          const jx = jitterAmt > 0 ? (rand() - 0.5) * r * 2.2 * jitterAmt : 0;
          const jy = jitterAmt > 0 ? (rand() - 0.5) * r * 2.2 * jitterAmt : 0;

          drawStamp(ctx, brush, ptInterp.x + jx, ptInterp.y + jy, r, angle, color, rgb, rand, stepIndex, hardness);
          stepIndex++;
          d += stepDist;
        }
        carry = d - dist;
      }
    }

    ctx.restore();

    if (needsBuffer && scratch) {
      ctx.restore(); // lepas clip area goresan
      targetCtx.save();
      targetCtx.globalAlpha = strokeOpacity;
      // Clip (bukan blit sub-rect) agar hasil piksel persis sama dengan blit penuh.
      // Bila kanvas tujuan memakai bayangan (mis. animasi neon), glow boleh meluas keluar area -> jangan di-clip.
      if (!shadowed) {
        targetCtx.beginPath();
        targetCtx.rect(region.x, region.y, region.w, region.h);
        targetCtx.clip();
      }
      targetCtx.drawImage(scratch, 0, 0);
      targetCtx.restore();
    }
  }

  // Generate thumbnail preview for brush list item
  // Cache preview per objek kuas + ukuran kanvas (objek kuas custom diganti baru setiap diedit)
  const _previewCache = new WeakMap();
  function drawCachedPreview(canvas, brush) {
    const m = _previewCache.get(brush);
    const cached = m && m.get(canvas.width + 'x' + canvas.height);
    if (!cached) return false;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(cached, 0, 0);
    return true;
  }

  function renderPreview(canvas, brush) {
    if (drawCachedPreview(canvas, brush)) return;
    if (brush.tipShape === 'image' && brush.stampDataUrl) {
      const entry = warmStampCache(brush.stampDataUrl, () => renderPreview(canvas, brush));
      if (entry && !entry.ready) return;
    }
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const pts = [];
    const n = 22;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      pts.push({
        x: 8 + t * (canvas.width - 16),
        y: canvas.height / 2 + Math.sin(t * Math.PI * 2) * 5.5,
        p: 0.35 + Math.sin(t * Math.PI) * 0.65
      });
    }
    const previewSize = Math.min(13, Math.max(3, (brush.defaultSize || 12) * 0.55));
    renderStroke(ctx, {
      brushId: brush.id,
      brushOverride: brush,
      color: '#1e293b',
      size: previewSize,
      opacity: 1,
      taperStart: brush.taperStart,
      taperEnd: brush.taperEnd,
      spacing: brush.spacing,
      jitter: brush.jitter,
      hardness: brush.hardness,
      seed: 77,
      points: pts
    });

    let m = _previewCache.get(brush);
    if (!m) { m = new Map(); _previewCache.set(brush, m); }
    const copy = document.createElement('canvas');
    copy.width = canvas.width;
    copy.height = canvas.height;
    copy.getContext('2d').drawImage(canvas, 0, 0);
    m.set(canvas.width + 'x' + canvas.height, copy);
  }

  // --- BRUSH IMPORTERS (.json, .png/.jpg/.webp/.svg, GIMP .gbr, Photoshop .abr) ---
  function decodePackBits(bytes, offset, outLen) {
    const out = new Uint8Array(outLen);
    let pos = offset;
    let outPos = 0;
    while (outPos < outLen && pos < bytes.length) {
      const n = bytes[pos++];
      if (n <= 127) {
        const count = n + 1;
        for (let i = 0; i < count && outPos < outLen && pos < bytes.length; i++) {
          out[outPos++] = bytes[pos++];
        }
      } else if (n >= 129) {
        const count = 257 - n;
        const val = pos < bytes.length ? bytes[pos++] : 0;
        for (let i = 0; i < count && outPos < outLen; i++) {
          out[outPos++] = val;
        }
      }
    }
    return out;
  }

  function alphaMaskToDataUrl(w, h, alphaBytes, rgbaBytes = null) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(w, h);
    const d = img.data;
    if (rgbaBytes) {
      for (let i = 0; i < w * h * 4; i++) d[i] = rgbaBytes[i];
    } else {
      for (let i = 0; i < w * h; i++) {
        d[i * 4] = 0; d[i * 4 + 1] = 0; d[i * 4 + 2] = 0;
        d[i * 4 + 3] = alphaBytes[i];
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  }

  function parseGbrFile(buf, fileName) {
    const dv = new DataView(buf);
    if (buf.byteLength < 28) throw new Error('File .gbr tidak valid');
    const headerSize = dv.getUint32(0, false);
    const width = dv.getUint32(8, false);
    const height = dv.getUint32(12, false);
    const bpp = dv.getUint32(16, false);
    const magic = String.fromCharCode(dv.getUint8(20), dv.getUint8(21), dv.getUint8(22), dv.getUint8(23));
    if (magic !== 'GIMP' || width < 1 || height < 1 || width > 2048 || height > 2048) {
      throw new Error('Format .gbr tidak dikenali');
    }
    const spacing = Math.max(0.05, Math.min(1.5, dv.getUint32(24, false) / 100));
    let name = fileName.replace(/\.gbr$/i, '');
    if (headerSize > 28 && headerSize <= buf.byteLength) {
      const nameBytes = new Uint8Array(buf, 28, headerSize - 28);
      const nul = nameBytes.indexOf(0);
      const decoded = new TextDecoder().decode(nul >= 0 ? nameBytes.subarray(0, nul) : nameBytes).trim();
      if (decoded) name = decoded;
    }
    const pixels = new Uint8Array(buf, headerSize);
    let dataUrl;
    let isFullColor = false;
    if (bpp === 1 && pixels.length >= width * height) {
      dataUrl = alphaMaskToDataUrl(width, height, pixels.subarray(0, width * height));
    } else if (bpp === 4 && pixels.length >= width * height * 4) {
      isFullColor = true;
      dataUrl = alphaMaskToDataUrl(width, height, null, pixels.subarray(0, width * height * 4));
    } else {
      throw new Error('Depth warna .gbr tidak didukung');
    }
    return [{
      id: 'custom-imp-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      name,
      desc: `Diimpor dari GIMP .gbr (${width}×${height})`,
      tipShape: 'image',
      stampDataUrl: dataUrl,
      stampFullColor: isFullColor,
      colorMode: isFullColor ? 'stamp-color' : 'single',
      colors: ['#111111'],
      useActiveAsFirst: !isFullColor,
      defaultSize: Math.max(12, Math.min(64, Math.round(Math.max(width, height) * 0.45))),
      spacing,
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
    }];
  }

  function parseAbrFile(buf, fileName) {
    const dv = new DataView(buf);
    const bytes = new Uint8Array(buf);
    if (buf.byteLength < 8) throw new Error('File .abr kosong');
    const ver = dv.getUint16(0, false);
    const results = [];
    const baseName = fileName.replace(/\.abr$/i, '');

    if (ver === 1 || ver === 2) {
      const count = dv.getUint16(2, false);
      let off = 4;
      for (let i = 0; i < count && off + 6 < buf.byteLength; i++) {
        const bType = dv.getUint16(off, false); off += 2;
        const bSize = dv.getUint32(off, false); off += 4;
        const nextOff = off + bSize;
        if (bType === 2 && bSize > 20) {
          let p = off + 4 + 2; // misc(4) + spacing(2)
          if (ver === 2 && p + 4 <= buf.byteLength) {
            const nameLen = dv.getUint32(p, false);
            p += 4 + nameLen * 2;
          }
          p += 1; // antialias
          if (p + 20 <= buf.byteLength) {
            const top = dv.getInt32(p + 8, false);
            const left = dv.getInt32(p + 12, false);
            const bottom = dv.getInt32(p + 16, false);
            const right = dv.getInt32(p + 20, false);
            const depth = dv.getUint16(p + 24, false);
            const comp = dv.getUint8(p + 26);
            const w = right - left, h = bottom - top;
            let dataOff = p + 27;
            if (depth === 8 && w > 0 && h > 0 && w <= 2048 && h <= 2048) {
              let alpha;
              if (comp === 0) {
                alpha = bytes.subarray(dataOff, dataOff + w * h);
              } else {
                // PackBits per scanline with 2-byte row lengths first
                const rowLensOff = dataOff;
                const rleStart = rowLensOff + h * 2;
                let totalRle = 0;
                for (let r = 0; r < h; r++) totalRle += dv.getUint16(rowLensOff + r * 2, false);
                alpha = decodePackBits(bytes, rleStart, w * h);
              }
              if (alpha && alpha.length === w * h) {
                results.push({
                  id: 'custom-abr-' + Date.now() + '-' + i,
                  name: `${baseName} #${i + 1}`,
                  desc: `Diimpor dari Photoshop .abr (${w}×${h})`,
                  tipShape: 'image',
                  stampDataUrl: alphaMaskToDataUrl(w, h, alpha),
                  stampFullColor: false,
                  colorMode: 'single',
                  colors: ['#111111'],
                  useActiveAsFirst: true,
                  defaultSize: Math.max(14, Math.min(64, Math.round(Math.max(w, h) * 0.4))),
                  spacing: 0.14,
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
              }
            }
          }
        }
        off = nextOff;
      }
    } else if (ver >= 6) {
      // Search for 8BIMsamp section in ABR v6+
      let pos = 4;
      while (pos + 12 < bytes.length) {
        const sig = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
        const tag = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]);
        const secLen = dv.getUint32(pos + 8, false);
        pos += 12;
        if (sig !== '8BIM') break;
        const secEnd = pos + secLen;
        if (tag === 'samp') {
          let sp = pos;
          let idx = 1;
          while (sp + 4 < secEnd) {
            const bLen = dv.getUint32(sp, false);
            sp += 4;
            const bEnd = sp + ((bLen + 3) & ~3);
            if (bLen > 300) {
              // Sample header in v6: skip 37-byte Pascal/tag id + 263/rect area depending on subver
              const subVer = dv.getUint16(2, false);
              const hdrSkip = subVer === 1 ? 47 : 301;
              const rOff = sp + hdrSkip;
              if (rOff + 20 < bEnd) {
                const top = dv.getInt32(rOff, false);
                const left = dv.getInt32(rOff + 4, false);
                const bottom = dv.getInt32(rOff + 8, false);
                const right = dv.getInt32(rOff + 12, false);
                const depth = dv.getUint16(rOff + 16, false);
                const comp = dv.getUint8(rOff + 18);
                const w = right - left, h = bottom - top;
                const dOff = rOff + 19;
                if (depth === 8 && w > 0 && h > 0 && w <= 2048 && h <= 2048 && dOff < bEnd) {
                  let alpha;
                  if (comp === 0) alpha = bytes.subarray(dOff, dOff + w * h);
                  else alpha = decodePackBits(bytes, dOff + h * 2, w * h);
                  if (alpha && alpha.length === w * h) {
                    results.push({
                      id: 'custom-abr-' + Date.now() + '-' + idx,
                      name: `${baseName} #${idx}`,
                      desc: `Diimpor dari Photoshop .abr (${w}×${h})`,
                      tipShape: 'image',
                      stampDataUrl: alphaMaskToDataUrl(w, h, alpha),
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
                    idx++;
                  }
                }
              }
            }
            sp = bEnd;
          }
        }
        pos = secEnd;
      }
    }

    if (results.length === 0) {
      throw new Error('Tidak ditemukan bitmap brush yang dapat dibaca pada file .abr ini. Coba ekspor tip brush ke PNG atau .json.');
    }
    return results;
  }

  function processImportedImage(img, fileName, options = {}) {
    const maxD = 160;
    const sc = Math.min(1, maxD / Math.max(img.width || 64, img.height || 64));
    const w = Math.max(8, Math.round((img.width || 64) * sc));
    const h = Math.max(8, Math.round((img.height || 64) * sc));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, w, h);

    if (options.extractAlpha) {
      const idata = ctx.getImageData(0, 0, w, h);
      const d = idata.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const alpha = Math.max(0, Math.min(255, Math.round((255 - lum) * 1.25)));
        d[i] = 0; d[i + 1] = 0; d[i + 2] = 0;
        d[i + 3] = Math.round((d[i + 3] / 255) * alpha);
      }
      ctx.putImageData(idata, 0, 0);
    }

    const fullColor = !!options.fullColor && !options.extractAlpha;
    return {
      id: 'custom-img-' + Date.now() + '-' + Math.floor(Math.random() * 999),
      name: fileName.replace(/\.[^.]+$/, '').slice(0, 26),
      desc: fullColor ? 'Stempel Gambar Multi-Warna (Import)' : 'Tip Brush Gambar (Import)',
      tipShape: 'image',
      stampDataUrl: c.toDataURL('image/png'),
      stampFullColor: fullColor,
      colorMode: fullColor ? 'stamp-color' : (options.multiColor ? 'cycle' : 'single'),
      colors: options.colors || ['#111111', '#6366f1'],
      useActiveAsFirst: !fullColor && !options.multiColor,
      defaultSize: 28,
      spacing: 0.16,
      hardness: 0.9,
      alphaMul: 1,
      pressureSize: 0.4,
      taperStart: 0.1,
      taperEnd: 0.1,
      jitter: 0,
      sizeJitter: 0,
      angleJitter: 0,
      followAngle: false,
      scatterCount: 1
    };
  }

  async function importBrushFiles(fileList, options = {}) {
    const imported = [];
    for (const file of Array.from(fileList)) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.json')) {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const arr = Array.isArray(parsed) ? parsed : (parsed.brushes || [parsed]);
        for (const item of arr) {
          if (!item || !item.name) continue;
          const b = upsertCustomBrush({
            ...item,
            id: 'custom-' + Date.now() + '-' + Math.floor(Math.random() * 9999)
          });
          imported.push(b);
        }
      } else if (lower.endsWith('.gbr')) {
        const buf = await file.arrayBuffer();
        const arr = parseGbrFile(buf, file.name);
        for (const b of arr) imported.push(upsertCustomBrush(b));
      } else if (lower.endsWith('.abr')) {
        const buf = await file.arrayBuffer();
        const arr = parseAbrFile(buf, file.name);
        for (const b of arr) imported.push(upsertCustomBrush(b));
      } else if (/\.(png|jpe?g|webp|svg|gif)$/i.test(lower)) {
        const dataUrl = await new Promise((res, rej) => {
          const r = new FileReader();
          r.onload = () => res(r.result);
          r.onerror = rej;
          r.readAsDataURL(file);
        });
        const img = await new Promise((res, rej) => {
          const i = new Image();
          i.onload = () => res(i);
          i.onerror = rej;
          i.src = dataUrl;
        });
        const b = processImportedImage(img, file.name, options);
        imported.push(upsertCustomBrush(b));
      } else {
        throw new Error(`Format file "${file.name}" tidak didukung. Gunakan .json, .png, .jpg, .svg, .webp, .gbr, atau .abr`);
      }
    }
    return imported;
  }

  STUDIO.Brushes = {
    list: BRUSHES,
    getAll,
    getCustomList: () => CUSTOM_BRUSHES.slice(),
    categories: CATEGORIES,
    getById,
    upsertCustomBrush,
    deleteCustomBrush,
    exportCustomBrush,
    exportAllCustomBrushes,
    importBrushFiles,
    warmStampCache,
    renderStroke,
    renderPreview,
    drawCachedPreview,
    hexToRgb
  };
})(window);
