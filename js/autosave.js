(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});
  const DB_NAME = 'drawnimation_studio';
  const STORE = 'project';
  const KEY = 'current';
  const IDLE_MS = 2000;      // simpan setelah 2 detik tidak ada perubahan baru
  const MAX_WAIT_MS = 15000; // tetap simpan walau perubahan terus berlanjut

  let dbPromise = null;
  function openDB() {
    if (!dbPromise) {
      dbPromise = new Promise((res, rej) => {
        const req = global.indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
  }

  async function idb(mode, run) {
    const db = await openDB();
    return new Promise((res, rej) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => res(req.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  }

  // hooks: getLayerManager, getAnim, isBusy, isBlocked, restore(data), toast, button
  function create(hooks) {
    let savedSig = '', seenSig = '', changedAt = 0, dirtyAt = 0;
    let ready = false, autoEnabled = true, queue = Promise.resolve();
    const serials = new WeakMap();
    let serial = 0;
    const serialOf = o => {
      if (!serials.has(o)) serials.set(o, ++serial);
      return serials.get(o);
    };

    // Sidik isi proyek: murah dihitung, berubah bila ada yang perlu disimpan
    function signature() {
      const lm = hooks.getLayerManager();
      const { time, frameIndex, playing, ...anim } = hooks.getAnim();
      return JSON.stringify([lm.width, lm.height, lm.bgColor, lm.activeIndex, anim,
        lm.layers.map(l => {
          let h = 0;
          for (const s of l.strokes) h = (Math.imul(h, 31) + serialOf(s.points) * 2 + (s.animTagged ? 1 : 0)) | 0;
          return [l.id, l.name, l.visible, l.opacity, l.blendMode, l.clipped, l.alphaLock, l.animMode, l.baseVer, l.strokes.length, h];
        })]);
    }

    // PNG layer hanya dibuat ulang bila kanvas dasarnya berubah
    function layerBlob(l) {
      if (!l._saveBlob || l._saveBlobVer !== l.baseVer) {
        l._saveBlobVer = l.baseVer;
        l._saveBlob = new Promise((res, rej) =>
          l.baseCanvas.toBlob(b => (b ? res(b) : rej(new Error('Gagal membuat PNG'))), 'image/png'));
        l._saveBlob.catch(() => { l._saveBlob = null; });
      }
      return l._saveBlob;
    }

    function setStatus(kind, text) {
      hooks.button.dataset.save = kind;
      hooks.button.title = `Simpan (Ctrl+S). ${text}`;
    }
    const clock = t => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

    async function write() {
      if (hooks.isBlocked()) return false;
      // Semua data diambil serentak (sinkron) supaya satu simpanan konsisten
      const lm = hooks.getLayerManager();
      const sig = signature();
      const { time, frameIndex, ...anim } = hooks.getAnim();
      const blobs = lm.layers.map(layerBlob);
      const data = {
        version: 1, savedAt: Date.now(), width: lm.width, height: lm.height,
        bgColor: lm.bgColor, activeIndex: lm.activeIndex, anim,
        layers: lm.layers.map(l => ({
          name: l.name, visible: l.visible, opacity: l.opacity, blendMode: l.blendMode,
          clipped: l.clipped, alphaLock: l.alphaLock, animMode: l.animMode,
          strokes: l.strokes.map(s => ({ ...s }))
        }))
      };
      setStatus('saving', 'Menyimpan…');
      (await Promise.all(blobs)).forEach((b, i) => { data.layers[i].base = b; });
      await idb('readwrite', store => store.put(data, KEY));
      savedSig = sig;
      setStatus('saved', `Tersimpan ${clock(data.savedAt)}`);
      return true;
    }

    // Penyimpanan diantrekan agar tidak saling menimpa
    function save() {
      const job = queue.then(write);
      queue = job.catch(() => {});
      return job;
    }

    let failNotified = false;
    function fail(err) {
      console.error('Simpan gagal:', err);
      setStatus('error', 'Gagal menyimpan');
      if (!failNotified) {
        failNotified = true;
        hooks.toast('Gagal menyimpan di browser. Cadangkan lewat Ekspor → Simpan Proyek (.json)');
      }
    }

    async function saveNow() {
      if (!ready) return;
      if (hooks.isBlocked()) return hooks.toast('Selesaikan Transform / mode lukis brush dulu');
      try {
        await save();
        autoEnabled = true;
        failNotified = false;
        hooks.toast('Gambar tersimpan');
      } catch (err) { failNotified = false; fail(err); }
    }

    function poll() {
      if (!autoEnabled || hooks.isBlocked() || hooks.isBusy()) return;
      const sig = signature();
      const now = Date.now();
      if (sig === savedSig) { dirtyAt = 0; seenSig = sig; return; }
      if (!dirtyAt) dirtyAt = now;
      if (sig !== seenSig) {
        seenSig = sig;
        changedAt = now;
        setStatus('dirty', 'Ada perubahan belum tersimpan');
      }
      if (now - changedAt >= IDLE_MS || now - dirtyAt >= MAX_WAIT_MS) {
        dirtyAt = changedAt = now;
        save().catch(fail);
      }
    }

    async function start() {
      try {
        const data = await idb('readonly', store => store.get(KEY));
        if (data) {
          const urls = [];
          try {
            data.layers.forEach(l => { if (l.base) urls.push(l.baseDataUrl = URL.createObjectURL(l.base)); });
            await hooks.restore(data);
          } finally { urls.forEach(u => URL.revokeObjectURL(u)); }
          setStatus('saved', `Tersimpan ${clock(data.savedAt)}`);
          hooks.toast('Gambar terakhir dipulihkan');
        } else {
          setStatus('saved', 'Simpan otomatis aktif');
        }
        savedSig = seenSig = signature();
      } catch (err) {
        // Jangan menimpa simpanan lama yang gagal dibaca
        autoEnabled = false;
        console.error('Muat gagal:', err);
        setStatus('error', 'Simpan otomatis nonaktif');
        hooks.toast('Simpanan tidak bisa dibaca. Simpan otomatis dimatikan');
      }
      ready = true;
      setInterval(poll, 500);
    }

    hooks.button.onclick = saveNow;
    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopImmediatePropagation(); // agar tidak berpindah ke tool Smudge
        if (!e.repeat) saveNow();
      }
    }, true);

    const pending = () => ready && !hooks.isBlocked() && signature() !== savedSig;
    const flush = () => { if (autoEnabled && pending()) save().catch(fail); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
    window.addEventListener('pagehide', flush);
    window.addEventListener('beforeunload', e => {
      if (ready && (hooks.isBlocked() || signature() !== savedSig)) {
        flush();
        e.preventDefault();
        e.returnValue = '';
      }
    });

    return { start, saveNow };
  }

  STUDIO.AutoSave = { create };
})(window);
