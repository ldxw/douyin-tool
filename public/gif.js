
function medianCutPalette(frames, width, height, maxColors = 256) {
  const frameStride = Math.max(1, Math.floor(frames.length / 8));
  const step = Math.max(1, Math.round(Math.sqrt((width * height) / 16384)));
  const hist = new Map();
  for (let f = 0; f < frames.length; f += frameStride) {
    const data = frames[f];
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const o = (y * width + x) * 4;
        const r = data[o], g = data[o + 1], b = data[o + 2];
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const e = hist.get(key);
        if (e) { e.n++; e.rs += r; e.gs += g; e.bs += b; }
        else hist.set(key, { n: 1, rs: r, gs: g, bs: b });
      }
    }
  }
  const pts = [];
  for (const e of hist.values()) pts.push({ r: e.rs / e.n, g: e.gs / e.n, b: e.bs / e.n, w: e.n });
  if (!pts.length) return new Uint8Array(maxColors * 3);
  const boxes = [pts];
  while (boxes.length < maxColors) {
    let pick = -1, pickScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.length < 2) continue;
      let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0, wSum = 0;
      for (const p of box) {
        if (p.r < minR) minR = p.r; if (p.r > maxR) maxR = p.r;
        if (p.g < minG) minG = p.g; if (p.g > maxG) maxG = p.g;
        if (p.b < minB) minB = p.b; if (p.b > maxB) maxB = p.b;
        wSum += p.w;
      }
      const dr = maxR - minR, dg = maxG - minG, db = maxB - minB;
      const spread = Math.max(dr, dg, db);
      if (spread < 1) continue;
      const score = spread * Math.sqrt(wSum);
      if (score > pickScore) { pickScore = score; pick = i; }
    }
    if (pick < 0) break;
    const box = boxes[pick];
    let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0, totalW = 0;
    for (const p of box) {
      if (p.r < minR) minR = p.r; if (p.r > maxR) maxR = p.r;
      if (p.g < minG) minG = p.g; if (p.g > maxG) maxG = p.g;
      if (p.b < minB) minB = p.b; if (p.b > maxB) maxB = p.b;
      totalW += p.w;
    }
    const axis = (maxR - minR >= maxG - minG && maxR - minR >= maxB - minB) ? "r" : (maxG - minG >= maxB - minB ? "g" : "b");
    box.sort((a, b) => a[axis] - b[axis]);
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length; i++) {
      acc += box[i].w;
      if (acc >= totalW / 2) { cut = Math.max(1, Math.min(box.length - 1, i + 1)); break; }
    }
    boxes.splice(pick, 1, box.slice(0, cut), box.slice(cut));
  }
  const palette = new Uint8Array(maxColors * 3);
  for (let i = 0; i < boxes.length; i++) {
    let rs = 0, gs = 0, bs = 0, wSum = 0;
    for (const p of boxes[i]) { rs += p.r * p.w; gs += p.g * p.w; bs += p.b * p.w; wSum += p.w; }
    palette[i * 3] = Math.round(rs / wSum);
    palette[i * 3 + 1] = Math.round(gs / wSum);
    palette[i * 3 + 2] = Math.round(bs / wSum);
  }
  return palette;
}

function buildLut(palette) {
  const pr = new Int32Array(256), pg = new Int32Array(256), pb = new Int32Array(256);
  for (let i = 0; i < 256; i++) { pr[i] = palette[i*3]; pg[i] = palette[i*3+1]; pb[i] = palette[i*3+2]; }
  const lut = new Uint8Array(32768);
  for (let r = 0; r < 32; r++) for (let g = 0; g < 32; g++) {
    const rr = r * 8 + 4, gg = g * 8 + 4;
    const base = (r << 10) | (g << 5);
    for (let b = 0; b < 32; b++) {
      const bb = b * 8 + 4;
      let best = 0, bestD = 1 << 30;
      for (let i = 0; i < 256; i++) {
        const dr = rr - pr[i], dg = gg - pg[i], db = bb - pb[i];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) { bestD = d; best = i; }
      }
      lut[base | b] = best;
    }
  }
  return lut;
}

function mapFrameWithLut(rgba, lut) {
  const out = new Uint8Array(rgba.length >> 2);
  for (let s = 0, p = 0; s < rgba.length; s += 4, p++) {
    out[p] = lut[((rgba[s] >> 3) << 10) | ((rgba[s + 1] >> 3) << 5) | (rgba[s + 2] >> 3)];
  }
  return out;
}

/** Standard GIF LZW compressor. Returns byte stream WITH sub-block framing. */
export function lzwEncode(indexed, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let nextCode = eoiCode + 1;
  let codeSize = minCodeSize + 1;
  let cur = 0;
  let bits = 0;
  const bytes = [];

  const emit = (code) => {
    cur |= code << bits;
    bits += codeSize;
    while (bits >= 8) {
      bytes.push(cur & 0xff);
      cur >>>= 8;
      bits -= 8;
    }
  };

  let table = new Map();
  emit(clearCode);

  if (indexed.length) {
    let prefix = indexed[0];
    for (let i = 1; i < indexed.length; i++) {
      const k = indexed[i];
      const key = (prefix << 8) | k;
      const found = table.get(key);
      if (found !== undefined) {
        prefix = found;
        continue;
      }
      emit(prefix);
      if (nextCode < 4096) {
        table.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        table = new Map();
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = k;
    }
    emit(prefix);
  }
  emit(eoiCode);
  if (bits > 0) bytes.push(cur & 0xff);

  const framed = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const slice = bytes.slice(i, i + 255);
    framed.push(slice.length, ...slice);
  }
  framed.push(0);
  return Uint8Array.from(framed);
}

/** Encode one or more RGBA frames (Uint8Array/Uint8ClampedArray) into a looping GIF Blob/bytes. */
export function encodeGif(frames, width, height, delaysCs, { onProgress = null } = {}) {
  if (!frames?.length || !width || !height) throw new Error('GIF 帧为空');
  const palette = medianCutPalette(frames, width, height, 256);
  const lut = buildLut(palette);

  const out = [];
  const pushStr = (s) => { for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i)); };
  const push16 = (v) => { out.push(v & 0xff, (v >> 8) & 0xff); };

  pushStr('GIF89a');
  push16(width);
  push16(height);
  out.push(0xf7, 0, 0); // global 256-color palette, no GCE transparency
  for (let i = 0; i < palette.length; i++) out.push(palette[i]);
  out.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);

  for (let f = 0; f < frames.length; f++) {
    const delay = Math.max(2, Math.round(delaysCs?.[f] ?? 10));
    out.push(0x21, 0xf9, 4, 0x04, delay & 0xff, (delay >> 8) & 0xff, 0, 0);
    out.push(0x2c);
    push16(0);
    push16(0);
    push16(width);
    push16(height);
    out.push(0); // full frame, no local palette, no interlace
    const lzw = lzwEncode(mapFrameWithLut(frames[f], lut), 8);
    for (let i = 0; i < lzw.length; i++) out.push(lzw[i]);
    onProgress?.((f + 1) / frames.length);
  }
  out.push(0x3b);
  return new Uint8Array(out);
}
