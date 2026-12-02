"use strict";

(function () {
  const MAX_BATCH = 30;
  const MAX_FILE_BYTES = 30 * 1024 * 1024;

  const byId = (id) => document.getElementById(id);

  // DOM references
  const fileInput = byId("files");
  const targetPlatform = byId("targetPlatform");
  const dropzone = byId("drop");
  const pickBtn = byId("pickBtn");
  const addMoreBtn = byId("addMoreBtn");
  const runBtn = byId("run");
  const clearBtn = byId("clear");
  const countBadge = byId("countBadge");
  const dropTitle = byId("dropTitle");
  const statusEl = byId("status");
  const queueWrap = byId("queueWrap");
  const queueCountEl = byId("queueCount");
  const queueList = byId("queueList");
  const progressTrack = byId("progressTrack");
  const progressFill = byId("progressFill");
  const resultsSection = byId("resultsSection");
  const resultsSummary = byId("resultsSummary");
  const downloadZipBtn = byId("downloadZipBtn");
  const resultsList = byId("results");
  const sizeButtons = Array.from(document.querySelectorAll(".size-opt"));

  // Lightbox references
  const lightbox = byId("lightbox");
  const lightboxClose = byId("lightboxClose");
  const lightboxCounter = byId("lightboxCounter");
  const lightboxBadge = byId("lightboxBadge");
  const lightboxImg = byId("lightboxImg");
  const lightboxName = byId("lightboxName");
  const lightboxSub = byId("lightboxSub");
  const lightboxPrev = byId("lightboxPrev");
  const lightboxNext = byId("lightboxNext");
  const lightboxDownload = byId("lightboxDownload");

  // State
  let queue = []; // { id, file, thumbUrl }
  let resultItems = []; // { id, ok, name, outputName, blob, url, width, height, size, preserved, error }
  let busy = false;
  let maxDimension = 320; // 320 | 240 | 0 (original)
  let dragDepth = 0;
  let nextItemId = 1;
  let lightboxIndex = -1;
  let batchToken = 0;

  /* ==========================================================================
     Utilities
     ========================================================================== */

  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function makeOutputName(originalName, extension) {
    const clean = (originalName || "sticker").trim();
    const base = clean.replace(/\.[^.]+$/, "") || "sticker";
    return `${base}.${extension}`;
  }

  function flashButton(btn, doneLabel, ms = 1800) {
    if (!btn) return;
    if (!btn.dataset.origLabel) {
      btn.dataset.origLabel = btn.textContent;
    }
    btn.textContent = doneLabel;
    btn.classList.add("is-confirmed");
    clearTimeout(btn._flashTimer);
    btn._flashTimer = setTimeout(() => {
      btn.textContent = btn.dataset.origLabel;
      btn.classList.remove("is-confirmed");
    }, ms);
  }

  function triggerDownload(url, filename) {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      el.isContentEditable
    );
  }

  function revokeQueueUrls() {
    queue.forEach((item) => {
      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
    });
  }

  function revokeResultUrls() {
    resultItems.forEach((item) => {
      if (item.url) URL.revokeObjectURL(item.url);
    });
  }

  /* ==========================================================================
     Magic-Byte Format Detection
     ========================================================================== */

  async function detectFormat(file) {
    const buf = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    // GIF87a or GIF89a
    if (
      buf.length >= 6 &&
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) &&
      buf[5] === 0x61
    ) {
      return "gif";
    }
    // PNG
    if (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      return "png";
    }
    // JPEG
    if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return "jpeg";
    }
    // WebP: RIFF....WEBP
    if (
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return "webp";
    }
    // Fallback by MIME / filename

    if (
      file.type === "image/png" ||
      file.type === "image/jpeg" ||
      file.type === "image/webp" ||
      /\.(png|jpe?g|webp)$/i.test(file.name)
    ) {
      return "raster";
    }
    return "unknown";
  }

  /* ==========================================================================
     Adaptive 255/256-Color Median-Cut Quantizer + Variable-Width LZW GIF89a
     ========================================================================== */

  function buildAdaptivePalette(rgba, pixelCount, reserveTransparent) {
    const maxColors = reserveTransparent ? 255 : 256;
    const stride = Math.max(1, Math.floor(pixelCount / 65536));
    const samples = [];

    for (let p = 0; p < pixelCount; p += stride) {
      const idx = p << 2;
      if (reserveTransparent && rgba[idx + 3] < 128) continue;
      samples.push((rgba[idx] << 16) | (rgba[idx + 1] << 8) | rgba[idx + 2]);
    }

    // Palette stored as flat RGB bytes (256 * 3 = 768)
    const palette = new Uint8Array(256 * 3);
    if (samples.length === 0) {
      return { palette, colorCount: reserveTransparent ? 1 : 1 };
    }

    // Median-Cut boxes
    function makeBox(arr) {
      let rMin = 255, rMax = 0;
      let gMin = 255, gMax = 0;
      let bMin = 255, bMax = 0;
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i];
        const r = (c >> 16) & 255;
        const g = (c >> 8) & 255;
        const b = c & 255;
        if (r < rMin) rMin = r;
        if (r > rMax) rMax = r;
        if (g < gMin) gMin = g;
        if (g > gMax) gMax = g;
        if (b < bMin) bMin = b;
        if (b > bMax) bMax = b;
      }
      const rSpan = rMax - rMin;
      const gSpan = gMax - gMin;
      const bSpan = bMax - bMin;
      const maxSpan = Math.max(rSpan, gSpan, bSpan);
      let channel = 0;
      if (gSpan >= rSpan && gSpan >= bSpan) channel = 1;
      else if (bSpan >= rSpan && bSpan >= gSpan) channel = 2;
      return { arr, channel, maxSpan, score: maxSpan * arr.length };
    }

    const boxes = [makeBox(samples)];

    while (boxes.length < maxColors) {
      let bestIdx = -1;
      let bestScore = 0;
      for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i];
        if (box.arr.length > 1 && box.maxSpan > 0 && box.score > bestScore) {
          bestScore = box.score;
          bestIdx = i;
        }
      }
      if (bestIdx === -1) break;

      const box = boxes[bestIdx];
      const shift = box.channel === 0 ? 16 : box.channel === 1 ? 8 : 0;
      box.arr.sort((a, b) => ((a >> shift) & 255) - ((b >> shift) & 255));
      const mid = box.arr.length >> 1;
      const left = box.arr.slice(0, mid);
      const right = box.arr.slice(mid);
      boxes.splice(bestIdx, 1, makeBox(left), makeBox(right));
    }

    const startOffset = reserveTransparent ? 1 : 0;
    for (let i = 0; i < boxes.length; i++) {
      const arr = boxes[i].arr;
      let rSum = 0, gSum = 0, bSum = 0;
      for (let j = 0; j < arr.length; j++) {
        const c = arr[j];
        rSum += (c >> 16) & 255;
        gSum += (c >> 8) & 255;
        bSum += c & 255;
      }
      const n = arr.length || 1;
      const pIdx = (startOffset + i) * 3;
      palette[pIdx] = Math.round(rSum / n);
      palette[pIdx + 1] = Math.round(gSum / n);
      palette[pIdx + 2] = Math.round(bSum / n);
    }

    return { palette, colorCount: startOffset + boxes.length };
  }

  function mapPixelsToPalette(rgba, pixelCount, palette, colorCount, hasTransparency) {
    const indices = new Uint8Array(pixelCount);
    const cache = new Int16Array(32768);
    cache.fill(-1);
    const startIdx = hasTransparency ? 1 : 0;
    const endIdx = Math.max(startIdx + 1, colorCount);

    for (let p = 0; p < pixelCount; p++) {
      const off = p << 2;
      if (hasTransparency && rgba[off + 3] < 128) {
        indices[p] = 0;
        continue;
      }
      const r = rgba[off];
      const g = rgba[off + 1];
      const b = rgba[off + 2];
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      let best = cache[key];
      if (best === -1) {
        let bestDist = Infinity;
        best = startIdx;
        for (let i = startIdx; i < endIdx; i++) {
          const pOff = i * 3;
          const dr = r - palette[pOff];
          const dg = g - palette[pOff + 1];
          const db = b - palette[pOff + 2];
          // Perceptually weighted squared distance
          const dist = dr * dr * 2 + dg * dg * 4 + db * db;
          if (dist < bestDist) {
            bestDist = dist;
            best = i;
            if (dist === 0) break;
          }
        }
        cache[key] = best;
      }
      indices[p] = best;
    }

    return indices;
  }

  function lzwEncode8Bit(indices) {
    const CLEAR = 256;
    const EOI = 257;
    const TABLE_SIZE = 5003; // prime > 4096

    const keys = new Int32Array(TABLE_SIZE);
    const vals = new Int16Array(TABLE_SIZE);
    keys.fill(-1);

    const out = [];
    let bitBuf = 0;
    let bitCount = 0;
    let codeSize = 9;
    let nextCode = 258;

    function writeCode(code) {
      bitBuf |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        out.push(bitBuf & 255);
        bitBuf >>= 8;
        bitCount -= 8;
      }
    }

    function resetTable() {
      keys.fill(-1);
      nextCode = 258;
      codeSize = 9;
    }

    writeCode(CLEAR);
    if (indices.length === 0) {
      writeCode(EOI);
      if (bitCount > 0) out.push(bitBuf & 255);
      return out;
    }

    let prefix = indices[0];

    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const combined = (prefix << 8) | k;
      let slot = ((prefix << 5) ^ k) % TABLE_SIZE;
      if (slot < 0) slot += TABLE_SIZE;
      const step = slot === 0 ? 1 : TABLE_SIZE - slot;

      let found = -1;
      while (keys[slot] !== -1) {
        if (keys[slot] === combined) {
          found = vals[slot];
          break;
        }
        slot -= step;
        if (slot < 0) slot += TABLE_SIZE;
      }

      if (found !== -1) {
        prefix = found;
      } else {
        writeCode(prefix);
        if (nextCode < 4096) {
          keys[slot] = combined;
          vals[slot] = nextCode;
          // Increase bit width right after writing the code that fills current width
          if (nextCode === (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
          nextCode++;
        } else {
          writeCode(CLEAR);
          resetTable();
        }
        prefix = k;
      }
    }

    writeCode(prefix);
    writeCode(EOI);
    if (bitCount > 0) {
      out.push(bitBuf & 255);
    }
    return out;
  }

  function encodeGif89a(width, height, rgba) {
    const pixelCount = width * height;
    let hasTransparency = false;
    for (let i = 3; i < rgba.length; i += 4) {
      if (rgba[i] < 128) {
        hasTransparency = true;
        break;
      }
    }

    const { palette, colorCount } = buildAdaptivePalette(
      rgba,
      pixelCount,
      hasTransparency
    );
    const indices = mapPixelsToPalette(
      rgba,
      pixelCount,
      palette,
      colorCount,
      hasTransparency
    );
    const lzwData = lzwEncode8Bit(indices);

    // Sub-block packing
    const blockCount = Math.ceil(lzwData.length / 255);
    const totalSize =
      6 + // Header
      7 + // Logical Screen Descriptor
      768 + // Global Color Table (256 * 3)
      8 + // Graphic Control Extension
      10 + // Image Descriptor
      1 + // LZW Minimum Code Size
      lzwData.length +
      blockCount + // Sub-block length bytes
      2; // Block Terminator + Trailer

    const buf = new Uint8Array(totalSize);
    let pos = 0;

    // Header: GIF89a
    buf[pos++] = 0x47;
    buf[pos++] = 0x49;
    buf[pos++] = 0x46;
    buf[pos++] = 0x38;
    buf[pos++] = 0x39;
    buf[pos++] = 0x61;

    // Logical Screen Descriptor
    buf[pos++] = width & 0xff;
    buf[pos++] = (width >> 8) & 0xff;
    buf[pos++] = height & 0xff;
    buf[pos++] = (height >> 8) & 0xff;
    buf[pos++] = 0xf7; // Global Color Table Flag=1, Color Res=7, Sort=0, Size=7 (256 colors)
    buf[pos++] = 0x00; // Background Color Index
    buf[pos++] = 0x00; // Pixel Aspect Ratio

    // Global Color Table
    buf.set(palette, pos);
    pos += 768;

    // Graphic Control Extension
    buf[pos++] = 0x21;
    buf[pos++] = 0xf9;
    buf[pos++] = 0x04;
    buf[pos++] = hasTransparency ? 0x01 : 0x00;
    buf[pos++] = 0x00;
    buf[pos++] = 0x00;
    buf[pos++] = 0x00; // Transparent Color Index = 0
    buf[pos++] = 0x00;

    // Image Descriptor
    buf[pos++] = 0x2c;
    buf[pos++] = 0x00;
    buf[pos++] = 0x00;
    buf[pos++] = 0x00;
    buf[pos++] = 0x00;
    buf[pos++] = width & 0xff;
    buf[pos++] = (width >> 8) & 0xff;
    buf[pos++] = height & 0xff;
    buf[pos++] = (height >> 8) & 0xff;
    buf[pos++] = 0x00;

    // LZW Minimum Code Size = 8
    buf[pos++] = 0x08;

    // Sub-blocks
    for (let i = 0; i < lzwData.length; i += 255) {
      const len = Math.min(255, lzwData.length - i);
      buf[pos++] = len;
      for (let j = 0; j < len; j++) {
        buf[pos++] = lzwData[i + j];
      }
    }

    // Block Terminator + GIF Trailer
    buf[pos++] = 0x00;
    buf[pos++] = 0x3b;

    return new Blob([buf.subarray(0, pos)], { type: "image/gif" });
  }

  /* ==========================================================================
     Pure-JS Zero-Dependency Store-Mode ZIP Builder (UTF-8 Safe)
     ========================================================================== */

  const crcTable = (function () {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  async function buildZipBlob(items) {
    const encoder = new TextEncoder();
    const usedNames = new Set();
    const entries = [];
    let offset = 0;

    for (const item of items) {
      let name = item.outputName;
      let suffix = 2;
      while (usedNames.has(name.toLowerCase())) {
        name = item.outputName.replace(/(\.[^.]+)$/, (_, ext) => "_" + suffix++ + ext);
      }
      usedNames.add(name.toLowerCase());

      const nameBytes = encoder.encode(name);
      const data = new Uint8Array(await item.blob.arrayBuffer());
      const crc = crc32(data);

      // Local File Header (30 + nameBytes.length)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // Local header signature
      lv.setUint16(4, 20, true); // Version needed
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // Compression: Store
      lv.setUint16(10, 0, true); // Mod time
      lv.setUint16(12, 0, true); // Mod date
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      entries.push({ nameBytes, data, crc, offset, localHeader });
      offset += localHeader.length + data.length;
    }

    const centralChunks = [];
    let centralSize = 0;

    for (const entry of entries) {
      const ch = new Uint8Array(46 + entry.nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); // Central directory signature
      cv.setUint16(4, 20, true); // Version made by
      cv.setUint16(6, 20, true); // Version needed
      cv.setUint16(8, 0x0800, true); // UTF-8 flag
      cv.setUint16(10, 0, true); // Compression: Store
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, entry.crc, true);
      cv.setUint32(20, entry.data.length, true);
      cv.setUint32(24, entry.data.length, true);
      cv.setUint16(28, entry.nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, entry.offset, true);
      ch.set(entry.nameBytes, 46);
      centralChunks.push(ch);
      centralSize += ch.length;
    }

    // End of Central Directory Record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    const parts = [];
    for (const entry of entries) {
      parts.push(entry.localHeader, entry.data);
    }
    for (const ch of centralChunks) {
      parts.push(ch);
    }
    parts.push(eocd);

    return new Blob(parts, { type: "application/zip" });
  }

  /* ==========================================================================
     Single File Conversion Pipeline
     ========================================================================== */

  async function decodeImageDimensions(blob) {
    const src = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = src;
      await img.decode();
      return {
        img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(src),
      };
    } catch (err) {
      URL.revokeObjectURL(src);
      throw new Error("无法解码图片内容");
    }
  }

  async function convertOneFile(file, targetMaxDim, target) {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error("文件超过 30 MB 上限");
    }

    const fmt = await detectFormat(file);
    if (fmt === "unknown") {
      throw new Error("不支持此格式（仅支持 PNG / JPEG / 静态 WebP / GIF）");
    }

    if (fmt === "gif" || (target === "qq" && (fmt === "png" || fmt === "jpeg"))) {
      // Preserve compatible input bytes without re-encoding.
      let width = 0;
      let height = 0;
      try {
        const decoded = await decodeImageDimensions(file);
        width = decoded.width;
        height = decoded.height;
        decoded.cleanup();
      } catch (_) {
        // Preserve the original even if the browser cannot read its dimensions.
      }
      return {
        blob: file,
        width,
        height,
        preserved: true,
        extension: fmt === "jpeg" ? "jpg" : fmt,
      };
    }

    const decoded = await decodeImageDimensions(file);
    try {
      const { img, width: srcW, height: srcH } = decoded;
      const longest = Math.max(srcW, srcH, 1);
      const scale = targetMaxDim > 0 ? Math.min(1, targetMaxDim / longest) : 1;
      const outW = Math.max(1, Math.round(srcW * scale));
      const outH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, outW, outH);

      const imageData = ctx.getImageData(0, 0, outW, outH);
      const gifBlob = encodeGif89a(outW, outH, imageData.data);
      return {
        blob: gifBlob,
        width: outW,
        height: outH,
        preserved: false,
        extension: "gif",
      };
    } finally {
      decoded.cleanup();
    }
  }

  /* ==========================================================================
     UI Rendering & State Sync
     ========================================================================== */

  function prefersReducedMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  function triggerJelly(el) {
    if (!el || prefersReducedMotion()) return;
    el.classList.remove("is-jelly");
    void el.getBoundingClientRect();
    el.classList.add("is-jelly");
    clearTimeout(el._jellyTimer);
    el._jellyTimer = setTimeout(() => el.classList.remove("is-jelly"), 460);
  }

  function spawnStickerPop(x, y, text) {
    if (prefersReducedMotion() || !document.body || !text) return;
    const bubble = document.createElement("span");
    bubble.className = "sticker-pop-bubble";
    bubble.textContent = text;
    const clampedX = Math.max(76, Math.min(window.innerWidth - 76, x));
    const clampedY = Math.max(48, y - 10);
    bubble.style.left = `${clampedX}px`;
    bubble.style.top = `${clampedY}px`;
    document.body.appendChild(bubble);
    setTimeout(() => bubble.remove(), 780);
  }

  function spawnCelebrationBurst(anchorEl) {
    if (prefersReducedMotion() || !anchorEl || !document.body) return;
    const rect = anchorEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const glyphs = ["✦", "★", "✨", "♥", "🐾", "✦", "★", "✨"];
    const colors = ["#ffd966", "#148f72", "#ee5d52", "#715ce0", "#f7b96b", "#52c4a6", "#ff9e98", "#9c89f5"];

    glyphs.forEach((glyph, idx) => {
      const el = document.createElement("span");
      el.className = "sparkle-particle";
      el.textContent = glyph;
      el.style.color = colors[idx % colors.length];
      el.style.left = `${cx}px`;
      el.style.top = `${cy}px`;
      const angle = (Math.PI * 2 * idx) / glyphs.length + (idx % 2 ? 0.18 : -0.15);
      const dist = 42 + (idx % 3) * 18;
      el.style.setProperty("--dx", `${Math.round(Math.cos(angle) * dist)}px`);
      el.style.setProperty("--dy", `${Math.round(Math.sin(angle) * dist - 22)}px`);
      el.style.setProperty("--rot", `${(idx % 2 ? 1 : -1) * (24 + idx * 9)}deg`);
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 750);
    });
  }

  function clearResultsState() {
    revokeResultUrls();
    resultItems = [];
    resultsList.replaceChildren();
    resultsSection.hidden = true;
    downloadZipBtn.hidden = true;
    dropzone.classList.remove("is-done");
    progressTrack.hidden = true;
    progressTrack.classList.remove("is-sheen");
    progressFill.classList.remove("is-active");
    progressFill.style.transform = "scaleX(0)";
    closeLightbox();
  }

  function syncToolbarAndQueue() {
    const count = queue.length;
    countBadge.textContent = `已选 ${count} / ${MAX_BATCH} 张`;
    queueCountEl.textContent = `待转换队列（${count} 张）`;
    addMoreBtn.hidden = count >= MAX_BATCH || busy;
    queueWrap.hidden = count === 0;

    runBtn.disabled = busy || count === 0;
    clearBtn.disabled = busy || (count === 0 && resultItems.length === 0);
    runBtn.textContent =
      busy
        ? "正在本地转换…"
        : count > 0
          ? `转换为 GIF（${count}）`
          : "转换为 GIF";

    queueList.replaceChildren();
    queue.forEach((entry, idx) => {
      const li = document.createElement("div");
      li.className = entry.isNew ? "queue-item sticker-enter" : "queue-item";
      if (entry.isNew) {
        li.style.animationDelay = `${Math.min(idx * 28, 180)}ms`;
        entry.isNew = false;
      }

      const box = document.createElement("div");
      box.className = "queue-thumb-box";
      const img = document.createElement("img");
      img.src = entry.thumbUrl;
      img.alt = "";
      img.loading = "lazy";
      box.appendChild(img);

      const name = document.createElement("span");
      name.className = "queue-name";
      name.textContent = entry.file.name;
      name.title = entry.file.name;

      const rm = document.createElement("button");
      rm.type = "button";
      rm.className = "queue-remove";
      rm.setAttribute("aria-label", `移除 ${entry.file.name}`);
      rm.textContent = "×";
      rm.disabled = busy;
      rm.addEventListener("click", () => removeQueueItem(entry.id));

      li.append(box, name, rm);
      queueList.appendChild(li);
    });
  }

  function addFilesToQueue(fileList, appendMode) {
    const incoming = Array.from(fileList || []).filter(Boolean);
    if (!incoming.length) return;

    batchToken++;
    clearResultsState();

    if (!appendMode) {
      revokeQueueUrls();
      queue = [];
    }

    const available = MAX_BATCH - queue.length;
    const accepted = incoming.slice(0, Math.max(0, available));
    const trimmed = incoming.length - accepted.length;

    accepted.forEach((file) => {
      queue.push({
        id: nextItemId++,
        file,
        thumbUrl: URL.createObjectURL(file),
        isNew: true,
      });
    });

    syncToolbarAndQueue();

    if (trimmed > 0) {
      statusEl.textContent = `已加入 ${accepted.length} 张，达到每批 ${MAX_BATCH} 张上限（其余 ${trimmed} 张请分批处理）。`;
    } else {
      statusEl.textContent = `已就绪 ${queue.length} 张图片，点「转换为 GIF」即可在本地生成。`;
    }
    dropTitle.textContent = "继续拖入图片，或点击下方开始转换";
  }

  function removeQueueItem(id) {
    if (busy) return;
    const idx = queue.findIndex((item) => item.id === id);
    if (idx === -1) return;
    const [removed] = queue.splice(idx, 1);
    if (removed.thumbUrl) URL.revokeObjectURL(removed.thumbUrl);
    clearResultsState();
    syncToolbarAndQueue();
    if (queue.length === 0) {
      fileInput.value = "";
      dropTitle.textContent = "点这里选图片，或直接拖进表情框";
      statusEl.textContent = "文件仅在当前浏览器本地处理，不上传服务器。建议每批最多 30 张。";
    } else {
      statusEl.textContent = `已移除 1 张，剩余 ${queue.length} 张待转换。`;
    }
  }

  function clearAll() {
    if (busy) return;
    batchToken++;
    fileInput.value = "";
    revokeQueueUrls();
    queue = [];
    clearResultsState();
    syncToolbarAndQueue();
    dropTitle.textContent = "点这里选图片，或直接拖进表情框";
    statusEl.textContent = "已清空。文件仅在当前浏览器本地处理，建议每批最多 30 张。";
  }

  function createResultCard(item, staggerIndex = 0) {
    const li = document.createElement("li");
    li.className = item.ok
      ? "result-card sticker-enter"
      : "result-card result-card--error sticker-enter";
    li.style.animationDelay = `${Math.min(staggerIndex * 32, 200)}ms`;

    if (item.ok) {
      const stageBtn = document.createElement("button");
      stageBtn.type = "button";
      stageBtn.className = "result-stage";
      stageBtn.setAttribute("aria-label", `放大预览 ${item.outputName}`);
      stageBtn.addEventListener("click", () => openLightboxById(item.id));

      const img = document.createElement("img");
      img.className = "result-img";
      img.src = item.url;
      img.alt = item.outputName;

      const badge = document.createElement("span");
      badge.className = item.preserved
        ? "result-badge result-badge--preserved"
        : "result-badge result-badge--converted";
      badge.textContent = item.preserved ? "原样保留" : "已转 GIF";

      stageBtn.append(img, badge);

      const body = document.createElement("div");
      body.className = "result-body";

      const nameEl = document.createElement("div");
      nameEl.className = "result-name";
      nameEl.textContent = item.outputName;
      nameEl.title = item.outputName;

      const metaEl = document.createElement("div");
      metaEl.className = "result-meta";
      const dimText = item.width && item.height ? `${item.width}×${item.height} · ` : "";
      metaEl.textContent = `${dimText}${formatBytes(item.size)}`;

      const actions = document.createElement("div");
      actions.className = "result-actions";

      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.className = "btn btn-primary btn-sm btn-download";
      dlBtn.textContent = "下载 GIF";
      dlBtn.addEventListener("click", () => {
        triggerDownload(item.url, item.outputName);
        flashButton(dlBtn, "✓ 已下载");
      });

      const previewBtn = document.createElement("button");
      previewBtn.type = "button";
      previewBtn.className = "btn btn-secondary btn-sm";
      previewBtn.textContent = "预览";
      previewBtn.addEventListener("click", () => openLightboxById(item.id));

      actions.append(dlBtn, previewBtn);
      body.append(nameEl, metaEl, actions);
      li.append(stageBtn, body);
    } else {
      const stage = document.createElement("div");
      stage.className = "result-stage";
      stage.style.cursor = "default";

      const badge = document.createElement("span");
      badge.className = "result-badge result-badge--error";
      badge.textContent = "未能处理";

      const emoji = document.createElement("div");
      emoji.setAttribute("aria-hidden", "true");
      emoji.style.fontSize = "34px";
      emoji.textContent = "⚠️";

      stage.append(emoji, badge);

      const body = document.createElement("div");
      body.className = "result-body";

      const nameEl = document.createElement("div");
      nameEl.className = "result-name";
      nameEl.textContent = item.name;
      nameEl.title = item.name;

      const errEl = document.createElement("div");
      errEl.className = "result-error-msg";
      errEl.textContent = item.error;

      body.append(nameEl, errEl);
      li.append(stage, body);
    }

    return li;
  }

  async function runConversion() {
    if (busy || queue.length === 0) return;

    const myToken = ++batchToken;
    clearResultsState();

    busy = true;
    fileInput.disabled = targetPlatform.disabled = true;
    dropzone.classList.add("is-busy");
    syncToolbarAndQueue();

    const batch = queue.slice();
    const target = targetPlatform.value;
    resultsSection.hidden = false;
    progressTrack.hidden = false;
    progressTrack.classList.remove("is-sheen");
    progressFill.classList.add("is-active");
    progressFill.style.transform = "scaleX(0.03)";

    let okCount = 0;
    let preservedCount = 0;

    for (let i = 0; i < batch.length; i++) {
      if (myToken !== batchToken) return;
      const entry = batch[i];
      statusEl.textContent = `正在本地处理第 ${i + 1} / ${batch.length} 张：${entry.file.name}`;

      // Yield briefly to keep UI crisp on mobile & desktop
      await new Promise((r) => setTimeout(r, 0));

      try {
        const res = await convertOneFile(entry.file, maxDimension, target);
        if (myToken !== batchToken) return;
        const url = URL.createObjectURL(res.blob);
        const item = {
          id: entry.id,
          ok: true,
          name: entry.file.name,
          outputName: makeOutputName(entry.file.name, res.extension),
          blob: res.blob,
          url,
          width: res.width,
          height: res.height,
          size: res.blob.size,
          preserved: res.preserved,
        };
        resultItems.push(item);
        resultsList.appendChild(createResultCard(item, i));
        okCount++;
        if (res.preserved) preservedCount++;
      } catch (err) {
        if (myToken !== batchToken) return;
        const item = {
          id: entry.id,
          ok: false,
          name: entry.file.name,
          error: err instanceof Error ? err.message : "转换失败",
        };
        resultItems.push(item);
        resultsList.appendChild(createResultCard(item, i));
      }

      const ratio = (i + 1) / batch.length;
      progressFill.style.transform = `scaleX(${ratio})`;
    }

    if (myToken !== batchToken) return;

    busy = false;
    fileInput.disabled = targetPlatform.disabled = false;
    dropzone.classList.remove("is-busy");
    progressFill.classList.remove("is-active");
    if (okCount > 0) {
      dropzone.classList.add("is-done");
      dropTitle.textContent = "转换完成！可点开预览或直接下载";
    }

    const parts = [`已完成 ${okCount} / ${batch.length} 张`];
    if (preservedCount > 0) {
      parts.push(`其中 ${preservedCount} 张 原样保留`);
    }
    const summaryText = parts.join(" · ");
    resultsSummary.textContent = summaryText;
    statusEl.textContent = `${summaryText}。`;

    downloadZipBtn.hidden = okCount < 2;
    syncToolbarAndQueue();

    // Single earned completion sheen + subtle sticker sparkle burst
    if (okCount > 0) {
      void progressTrack.offsetWidth;
      progressTrack.classList.add("is-sheen");
      spawnCelebrationBurst(runBtn);
    }
  }

  /* ==========================================================================
     Lightbox Preview (0ms image swap + directional counter nudge)
     ========================================================================== */

  function getValidResults() {
    return resultItems.filter((item) => item.ok);
  }

  function renderLightbox(direction) {
    const valid = getValidResults();
    if (!valid.length || lightboxIndex < 0 || lightboxIndex >= valid.length) {
      closeLightbox();
      return;
    }

    const item = valid[lightboxIndex];
    // 0ms instant swap on main image canvas
    lightboxImg.src = item.url;
    lightboxImg.alt = item.outputName;
    lightboxName.textContent = item.outputName;
    const dimText = item.width && item.height ? `${item.width} × ${item.height} px · ` : "";
    lightboxSub.textContent = `${dimText}${formatBytes(item.size)}`;

    lightboxBadge.className = item.preserved
      ? "result-badge result-badge--preserved"
      : "result-badge result-badge--converted";
    lightboxBadge.style.position = "static";
    lightboxBadge.textContent = item.preserved ? "原样保留" : "已转 GIF";

    lightboxCounter.textContent = `${lightboxIndex + 1} / ${valid.length}`;
    if (direction) {
      lightboxCounter.classList.remove("nudge-next", "nudge-prev");
      void lightboxCounter.offsetWidth;
      lightboxCounter.classList.add(direction > 0 ? "nudge-next" : "nudge-prev");
    }

    lightboxPrev.disabled = valid.length <= 1;
    lightboxNext.disabled = valid.length <= 1;
  }

  function openLightboxById(id) {
    const valid = getValidResults();
    const idx = valid.findIndex((item) => item.id === id);
    if (idx === -1) return;
    lightboxIndex = idx;
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    renderLightbox(0);
    lightboxClose.focus();
  }

  function closeLightbox() {
    if (lightbox.hidden) return;
    lightbox.hidden = true;
    document.body.style.overflow = "";
    lightboxIndex = -1;
  }

  function stepLightbox(delta) {
    const valid = getValidResults();
    if (valid.length <= 1) return;
    lightboxIndex = (lightboxIndex + delta + valid.length) % valid.length;
    renderLightbox(delta);
  }

  /* ==========================================================================
     Event Listeners
     ========================================================================== */

  let appendNextPick = false;

  fileInput.addEventListener("change", () => {
    const files = fileInput.files;
    if (files && files.length) {
      addFilesToQueue(files, appendNextPick);
    }
    appendNextPick = false;
    fileInput.value = "";
  });

  pickBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (busy) return;
    appendNextPick = false;
    fileInput.click();
  });

  addMoreBtn.addEventListener("click", () => {
    if (busy) return;
    appendNextPick = true;
    fileInput.click();
  });

  dropzone.addEventListener("click", () => {
    if (busy) return;
    appendNextPick = queue.length > 0 && resultItems.length === 0;
    fileInput.click();
  });

  dropzone.addEventListener("keydown", (e) => {
    if (busy) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      appendNextPick = queue.length > 0 && resultItems.length === 0;
      fileInput.click();
    }
  });

  // Drag-and-drop with dragDepth reference counter (zero flicker across children)
  dropzone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    if (busy) return;
    dragDepth++;
    dropzone.classList.add("is-over");
    dropTitle.textContent = "松开鼠标，接住这些表情包！";
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
  });

  dropzone.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      dropzone.classList.remove("is-over");
      dropTitle.textContent =
        queue.length > 0
          ? "继续拖入图片，或点击下方开始转换"
          : "点这里选图片，或直接拖进表情框";
    }
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropzone.classList.remove("is-over");
    if (busy) return;
    const files = e.dataTransfer && e.dataTransfer.files;
    if (files && files.length) {
      const shouldAppend = queue.length > 0 && resultItems.length === 0;
      addFilesToQueue(files, shouldAppend);
    }
  });

  // Clipboard paste support (never hijacks editable fields)
  document.addEventListener("paste", (e) => {
    if (busy || isEditableTarget(document.activeElement)) return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    const files = [];
    for (const item of items) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length) {
      const shouldAppend = queue.length > 0 && resultItems.length === 0;
      addFilesToQueue(files, shouldAppend);
    }
  });

  // Output dimension selector (0ms instant state + spring pill pop)
  sizeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (busy) return;
      maxDimension = Number(btn.dataset.size) || 0;
      sizeButtons.forEach((b) => {
        const active = b === btn;
        b.setAttribute("aria-pressed", String(active));
        b.classList.remove("is-popping");
      });
      if (!prefersReducedMotion()) {
        void btn.offsetWidth;
        btn.classList.add("is-popping");
      }
    });
  });

  // Interactive mascot tap-to-bounce + cute floating sticker speech bubble
  function setupMascotInteractions() {
    const heroStage = byId("heroStage");
    const winCard = byId("windowsMascotCard");
    const lineCounters = new WeakMap();

    function reactMascot(mascotEl, clientX, clientY) {
      if (!mascotEl) return;
      triggerJelly(mascotEl);
      const raw = mascotEl.dataset.mascotLines || "贴贴 +1 ✨";
      const lines = raw.split(",").filter(Boolean);
      const idx = lineCounters.get(mascotEl) || 0;
      lineCounters.set(mascotEl, (idx + 1) % lines.length);
      let x = clientX;
      let y = clientY;
      if ((!x && !y) && typeof mascotEl.getBoundingClientRect === "function") {
        const r = mascotEl.getBoundingClientRect();
        x = r.left + r.width / 2;
        y = r.top + 8;
      }
      spawnStickerPop(x, y, lines[idx]);
    }

    if (heroStage && typeof heroStage.querySelector === "function") {
      heroStage.addEventListener("click", (e) => {
        const target =
          e.target && typeof e.target.closest === "function"
            ? e.target.closest(".mascot-interactive")
            : null;
        if (target) {
          reactMascot(target, e.clientX, e.clientY);
        } else {
          const cat = heroStage.querySelector(".mascot-cat");
          const shiba = heroStage.querySelector(".mascot-shiba");
          triggerJelly(cat);
          triggerJelly(shiba);
          spawnStickerPop(e.clientX, e.clientY, "贴纸小队待命中 ✨");
        }
      });
    }

    if (winCard && typeof winCard.querySelector === "function") {
      winCard.addEventListener("click", (e) => {
        const bunny = winCard.querySelector(".bunny-group");
        reactMascot(bunny, e.clientX, e.clientY);
      });
    }
  }

  // Lightweight below-the-fold scroll reveal (never blocks first paint)
  function setupScrollReveal() {
    if (
      prefersReducedMotion() ||
      typeof IntersectionObserver !== "function" ||
      !document.documentElement
    ) {
      return;
    }
    const targets = Array.from(document.querySelectorAll(".reveal-card"));
    if (!targets.length) return;

    document.documentElement.classList.add("js-ready");

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0.08 }
    );

    targets.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) {
        el.classList.add("is-visible");
      } else {
        io.observe(el);
      }
    });
  }

  runBtn.addEventListener("click", runConversion);
  clearBtn.addEventListener("click", clearAll);

  downloadZipBtn.addEventListener("click", async () => {
    const valid = getValidResults();
    if (valid.length < 2) return;
    downloadZipBtn.disabled = true;
    try {
      const zipBlob = await buildZipBlob(valid);
      const url = URL.createObjectURL(zipBlob);
      const stamp = new Date().toISOString().slice(0, 10);
      triggerDownload(url, `表情包_${stamp}_${valid.length}张.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      flashButton(downloadZipBtn, "✓ 已打包下载");
    } finally {
      downloadZipBtn.disabled = false;
    }
  });

  // Lightbox controls
  lightboxClose.addEventListener("click", closeLightbox);
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  lightboxPrev.addEventListener("click", () => stepLightbox(-1));
  lightboxNext.addEventListener("click", () => stepLightbox(1));
  lightboxDownload.addEventListener("click", () => {
    const valid = getValidResults();
    const item = valid[lightboxIndex];
    if (!item) return;
    triggerDownload(item.url, item.outputName);
    flashButton(lightboxDownload, "✓ 已下载");
  });

  document.addEventListener("keydown", (e) => {
    if (lightbox.hidden || isEditableTarget(document.activeElement)) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeLightbox();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepLightbox(-1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      stepLightbox(1);
    }
  });

  window.addEventListener("beforeunload", () => {
    revokeQueueUrls();
    revokeResultUrls();
  });

  function updateTargetGuide() {
    const guides = {
      wechat: "选择 QQ 导出的图片。静态图转为 GIF，已有 GIF 保留。下载后在微信表情面板进入「我的表情」，用添加入口选择 GIF。",
      qq: "选择微信导出的图片。保留 PNG、JPEG 和 GIF，WebP 转 GIF。下载后在 QQ 表情面板进入收藏或自定义表情，用添加入口选择图片。",
      gif: "选择本地图片生成 GIF。已有 GIF 原样保留。"
    };
    byId("targetGuide").textContent = guides[targetPlatform.value];
  }
  targetPlatform.addEventListener("change", () => {
    updateTargetGuide();
    if (!busy) clearResultsState();
  });
  updateTargetGuide();

  // Initial UI sync & interactive motion setup
  syncToolbarAndQueue();
  setupMascotInteractions();
  setupScrollReveal();

  // Expose encoder helpers for automated self-testing if loaded in a test harness
  window.__stickerConverter = { encodeGif89a, buildZipBlob, detectFormat };
})();
