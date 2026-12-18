(function (global) {
  'use strict';

  const STUDIO = (global.IbisStudio = global.IbisStudio || {});

  // Pure-JS GIF89a Encoder with Netscape Loop 2.0 + LZW + 256-color Gray+RGB palette
  class GifEncoder {
    constructor(width, height, delayCs = 12, transparent = false) {
      this.width = width;
      this.height = height;
      this.delayCs = Math.max(2, Math.round(delayCs));
      this.transparent = transparent;
      this.bytes = [];
      this._buildPalette();
    }

    _buildPalette() {
      // 216 RGB cube (6x6x6) + 39 grayscale steps + 1 transparent slot (index 255)
      this.palette = new Uint8Array(256 * 3);
      let idx = 0;
      const levels = [0, 51, 102, 153, 204, 255];
      for (let r = 0; r < 6; r++) {
        for (let g = 0; g < 6; g++) {
          for (let b = 0; b < 6; b++) {
            this.palette[idx * 3] = levels[r];
            this.palette[idx * 3 + 1] = levels[g];
            this.palette[idx * 3 + 2] = levels[b];
            idx++;
          }
        }
      }
      // 39 grayscale steps (indices 216..254)
      for (let i = 0; i < 39; i++) {
        const v = Math.round((i / 38) * 255);
        this.palette[idx * 3] = v;
        this.palette[idx * 3 + 1] = v;
        this.palette[idx * 3 + 2] = v;
        idx++;
      }
      // Index 255 reserved for transparency (or pure white)
      this.palette[255 * 3] = 255;
      this.palette[255 * 3 + 1] = 255;
      this.palette[255 * 3 + 2] = 255;
    }

    _writeStr(s) {
      for (let i = 0; i < s.length; i++) this.bytes.push(s.charCodeAt(i));
    }

    _writeShort(v) {
      this.bytes.push(v & 0xff, (v >> 8) & 0xff);
    }

    writeHeader() {
      this._writeStr('GIF89a');
      this._writeShort(this.width);
      this._writeShort(this.height);
      // Global Color Table Flag (1), Color Res (7), Sort (0), Size of GCT (7 => 256 colors)
      this.bytes.push(0xf7, 0, 0);
      for (let i = 0; i < this.palette.length; i++) {
        this.bytes.push(this.palette[i]);
      }
      // Netscape 2.0 Application Extension for infinite looping
      this.bytes.push(0x21, 0xff, 0x0b);
      this._writeStr('NETSCAPE2.0');
      this.bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);
    }

    _quantize(rgba) {
      const n = this.width * this.height;
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const off = i * 4;
        const a = rgba[off + 3];
        if (this.transparent && a < 128) {
          out[i] = 255;
          continue;
        }
        const r = rgba[off];
        const g = rgba[off + 1];
        const b = rgba[off + 2];

        // If near-grayscale, map to smooth 39-step gray ramp (indices 216..254)
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC - minC <= 10) {
          const lum = Math.round((r + g + b) / 3);
          out[i] = 216 + Math.round((lum / 255) * 38);
        } else {
          const ri = Math.round((r / 255) * 5);
          const gi = Math.round((g / 255) * 5);
          const bi = Math.round((b / 255) * 5);
          out[i] = ri * 36 + gi * 6 + bi;
        }
      }
      return out;
    }

    addFrame(imageData) {
      const pixels = this._quantize(imageData.data);

      // Graphic Control Extension
      this.bytes.push(0x21, 0xf9, 0x04);
      const disposal = this.transparent ? 0x09 : 0x04; // restore to bg if transparent
      this.bytes.push(disposal);
      this._writeShort(this.delayCs);
      this.bytes.push(this.transparent ? 255 : 0);
      this.bytes.push(0x00);

      // Image Descriptor
      this.bytes.push(0x2c);
      this._writeShort(0);
      this._writeShort(0);
      this._writeShort(this.width);
      this._writeShort(this.height);
      this.bytes.push(0x00); // No local color table

      // LZW Compression (min code size = 8)
      const minCodeSize = 8;
      this.bytes.push(minCodeSize);
      this._encodeLZW(pixels, minCodeSize);
      this.bytes.push(0x00); // Block terminator
    }

    _encodeLZW(pixels, minCodeSize) {
      const clearCode = 1 << minCodeSize; // 256
      const eoiCode = clearCode + 1;      // 257
      let codeSize = minCodeSize + 1;     // 9
      let nextCode = eoiCode + 1;         // 258
      let dict = new Map();

      let bitBuf = 0;
      let bitCount = 0;
      const subBlock = [];

      const flushSubBlock = () => {
        if (subBlock.length > 0) {
          this.bytes.push(subBlock.length);
          for (let i = 0; i < subBlock.length; i++) this.bytes.push(subBlock[i]);
          subBlock.length = 0;
        }
      };

      const emitCode = (code) => {
        bitBuf |= code << bitCount;
        bitCount += codeSize;
        while (bitCount >= 8) {
          subBlock.push(bitBuf & 0xff);
          if (subBlock.length === 255) flushSubBlock();
          bitBuf >>>= 8;
          bitCount -= 8;
        }
      };

      const resetDict = () => {
        dict.clear();
        codeSize = minCodeSize + 1;
        nextCode = eoiCode + 1;
      };

      emitCode(clearCode);
      let prefix = pixels[0];

      for (let i = 1; i < pixels.length; i++) {
        const k = pixels[i];
        const key = (prefix << 12) | k;
        const found = dict.get(key);
        if (found !== undefined) {
          prefix = found;
        } else {
          emitCode(prefix);
          if (nextCode < 4096) {
            dict.set(key, nextCode++);
            if (nextCode > (1 << codeSize) && codeSize < 12) {
              codeSize++;
            }
          } else {
            emitCode(clearCode);
            resetDict();
          }
          prefix = k;
        }
      }

      emitCode(prefix);
      emitCode(eoiCode);
      if (bitCount > 0) {
        subBlock.push(bitBuf & 0xff);
      }
      flushSubBlock();
    }

    finish() {
      this.bytes.push(0x3b); // GIF Trailer
      return new Uint8Array(this.bytes);
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
  }

  function exportPNG(layerManager, animState, transparent = false) {
    const c = document.createElement('canvas');
    c.width = layerManager.width;
    c.height = layerManager.height;
    const ctx = c.getContext('2d');
    layerManager.composite(ctx, animState, null, !transparent);
    c.toBlob(blob => {
      if (blob) downloadBlob(blob, `ibismotion-${Date.now()}.png`);
    }, 'image/png');
  }

  async function exportGIF(layerManager, animState, durationSec = 2, transparent = false, onProgress) {
    // Cap GIF export dimension cleanly for fast encoding (max 720px on longest side)
    const maxDim = 720;
    const scale = Math.min(1, maxDim / Math.max(layerManager.width, layerManager.height));
    const gw = Math.max(64, Math.round(layerManager.width * scale));
    const gh = Math.max(64, Math.round(layerManager.height * scale));

    const fps = Math.max(4, Math.min(16, animState.speed || 8));
    const totalFrames = Math.max(4, Math.round(durationSec * fps));
    const delayCs = Math.round(100 / fps);

    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = layerManager.width;
    fullCanvas.height = layerManager.height;
    const fullCtx = fullCanvas.getContext('2d');

    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = gw;
    smallCanvas.height = gh;
    const smallCtx = smallCanvas.getContext('2d');

    const encoder = new GifEncoder(gw, gh, delayCs, transparent);
    encoder.writeHeader();

    const exportState = { ...animState, enabled: true };

    for (let f = 0; f < totalFrames; f++) {
      exportState.frameIndex = f % Math.max(2, animState.loopFrames || 4);
      exportState.time = f / fps;

      layerManager.composite(fullCtx, exportState, null, !transparent);
      smallCtx.clearRect(0, 0, gw, gh);
      smallCtx.drawImage(fullCanvas, 0, 0, gw, gh);
      const imgData = smallCtx.getImageData(0, 0, gw, gh);
      encoder.addFrame(imgData);

      if (onProgress) onProgress((f + 1) / totalFrames);
      await new Promise(r => setTimeout(r, 0));
    }

    const bytes = encoder.finish();
    const blob = new Blob([bytes], { type: 'image/gif' });
    downloadBlob(blob, `ibismotion-anim-${Date.now()}.gif`);
  }

  async function exportWebM(layerManager, animState, durationSec = 3, onProgress) {
    const recCanvas = document.createElement('canvas');
    recCanvas.width = layerManager.width;
    recCanvas.height = layerManager.height;
    const ctx = recCanvas.getContext('2d');

    if (typeof recCanvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
      throw new Error('Browser tidak mendukung MediaRecorder / captureStream');
    }

    const stream = recCanvas.captureStream(30);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const done = new Promise(resolve => {
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' });
        downloadBlob(blob, `ibismotion-video-${Date.now()}.webm`);
        resolve();
      };
    });

    recorder.start();
    const start = performance.now();
    const totalMs = durationSec * 1000;
    const exportState = { ...animState, enabled: true };

    await new Promise(resolve => {
      function step(now) {
        const elapsed = now - start;
        exportState.time = elapsed / 1000;
        exportState.frameIndex = Math.floor(exportState.time * (exportState.speed || 8));
        layerManager.composite(ctx, exportState, null, true);
        if (onProgress) onProgress(Math.min(1, elapsed / totalMs));
        if (elapsed < totalMs) {
          requestAnimationFrame(step);
        } else {
          recorder.stop();
          resolve();
        }
      }
      requestAnimationFrame(step);
    });

    await done;
  }

  function exportSpriteSheet(layerManager, animState) {
    const frames = Math.max(2, animState.loopFrames || 4);
    const w = layerManager.width;
    const h = layerManager.height;
    const sheet = document.createElement('canvas');
    sheet.width = w * frames;
    sheet.height = h;
    const sCtx = sheet.getContext('2d');

    const tmp = document.createElement('canvas');
    tmp.width = w; tmp.height = h;
    const tCtx = tmp.getContext('2d');

    const exportState = { ...animState, enabled: true };
    for (let f = 0; f < frames; f++) {
      exportState.frameIndex = f;
      exportState.time = f / Math.max(1, animState.speed || 8);
      layerManager.composite(tCtx, exportState, null, false);
      sCtx.drawImage(tmp, f * w, 0);
    }

    sheet.toBlob(blob => {
      if (blob) downloadBlob(blob, `ibismotion-spritesheet-${frames}f.png`);
    }, 'image/png');
  }

  function exportProjectJSON(layerManager) {
    const data = layerManager.serialize();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    downloadBlob(blob, `ibismotion-project-${Date.now()}.json`);
  }

  STUDIO.Export = {
    exportPNG,
    exportGIF,
    exportWebM,
    exportSpriteSheet,
    exportProjectJSON
  };
})(window);
