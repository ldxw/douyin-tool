// Pure helpers to inspect MP4 codec boxes (stsd sample entries) and pick H.264 sources
// for Live Photo clips. Shared by the browser and offline unit tests.

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);

export function parseStsdCodecs(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  const out = [];
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const walk = (start, end, depth) => {
    if (depth > 8) return;
    let pos = start;
    while (pos + 8 <= end) {
      let size = view.getUint32(pos);
      const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
      let hdr = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        const big = view.getBigUint64(pos + 8);
        if (big > BigInt(end - pos)) break;
        size = Number(big);
        hdr = 16;
      }
      if (size === 0) size = end - pos;
      if (size < hdr || pos + size > end) break;
      if (type === 'stsd') {
        // FullBox: 4 bytes version/flags, 4 bytes entry_count
        let ep = pos + hdr + 8;
        while (ep + 8 <= pos + size) {
          const esz = view.getUint32(ep);
          if (esz < 8 || ep + esz > pos + size) break;
          const fmt = String.fromCharCode(buf[ep + 4], buf[ep + 5], buf[ep + 6], buf[ep + 7]);
          out.push(fmt);
          ep += esz;
        }
      }
      if (CONTAINERS.has(type)) walk(pos + hdr, pos + size, depth + 1);
      pos += size;
    }
  };
  walk(0, buf.byteLength, 0);
  return out;
}

export function isHevcFormat(fmt) {
  return fmt === 'hvc1' || fmt === 'hev1';
}

export function isAvcFormat(fmt) {
  return fmt === 'avc1' || fmt === 'avc3';
}

// Inspect an MP4 prefix (or full file). Returns null when stsd isn't inside the slice yet
// (e.g. a large moov placed at the end of the file), so callers know the check was inconclusive.
export function inspectMp4Codecs(bytes) {
  const codecs = parseStsdCodecs(bytes);
  const videoCodecs = codecs.filter((c) => c !== 'mp4a' && c !== 'alac' && c !== 'ac-3' && c !== 'ec-3');
  const hasAvc = videoCodecs.some(isAvcFormat);
  const hasHevc = videoCodecs.some(isHevcFormat);
  return {
    codecs,
    videoCodecs,
    hasAvc,
    hasHevc,
    conclusive: videoCodecs.length > 0,
    // Non-H.264 video track (HEVC / AV1 etc.) that <video> on mobile Edge often rejects with code 4.
    likelyUnsupported: !hasAvc && videoCodecs.length > 0,
  };
}
