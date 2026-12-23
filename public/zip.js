/* Store-only ZIP writer (no compression, no deps). Images are already
   compressed, so STORE keeps the code tiny and the archive standard. */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Init() {
  return 0xFFFFFFFF;
}

export function crc32Update(crc, bytes) {
  let c = crc;
  for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return c;
}

export function crc32Final(crc) {
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

export function crc32(bytes) {
  return crc32Final(crc32Update(crc32Init(), bytes));
}

const MAX_UINT32 = 0xFFFFFFFF;
const MAX_UINT16 = 0xFFFF;
// Bit 11 of the general purpose flags: file names are UTF-8.
const FLAG_UTF8 = 0x0800;

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * Build a ZIP Blob from entries: [{ name, chunks, size, crc }].
 * `chunks` is an array of Uint8Array / Blob whose total byte length is `size`.
 */
export function buildZipBlob(entries, { type = 'application/zip' } = {}) {
  if (!entries?.length) throw new Error('压缩包没有内容');
  if (entries.length > MAX_UINT16) throw new Error('文件数量超出 ZIP 限制');
  const enc = new TextEncoder();
  const stamp = dosDateTime(new Date());
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    if (entry.size > MAX_UINT32 || offset > MAX_UINT32) throw new Error('文件太大，无法打包成 ZIP');
    const name = enc.encode(entry.name);
    if (name.length > MAX_UINT16) throw new Error('文件名太长');
    const header = new Uint8Array(30 + name.length);
    const dv = new DataView(header.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, FLAG_UTF8, true);
    dv.setUint16(8, 0, true);
    dv.setUint16(10, stamp.time, true);
    dv.setUint16(12, stamp.date, true);
    dv.setUint32(14, entry.crc >>> 0, true);
    dv.setUint32(18, entry.size, true);
    dv.setUint32(22, entry.size, true);
    dv.setUint16(26, name.length, true);
    dv.setUint16(28, 0, true);
    header.set(name, 30);
    parts.push(header);
    for (const chunk of entry.chunks) parts.push(chunk);
    central.push({ name, size: entry.size, crc: entry.crc >>> 0, offset, time: stamp.time, date: stamp.date });
    offset += header.length + entry.size;
  }
  const cdStart = offset;
  for (const c of central) {
    const rec = new Uint8Array(46 + c.name.length);
    const dv = new DataView(rec.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, FLAG_UTF8, true);
    dv.setUint16(10, 0, true);
    dv.setUint16(12, c.time, true);
    dv.setUint16(14, c.date, true);
    dv.setUint32(16, c.crc, true);
    dv.setUint32(20, c.size, true);
    dv.setUint32(24, c.size, true);
    dv.setUint16(28, c.name.length, true);
    dv.setUint16(30, 0, true);
    dv.setUint16(32, 0, true);
    dv.setUint16(34, 0, true);
    dv.setUint16(36, 0, true);
    dv.setUint32(38, 0, true);
    dv.setUint32(42, c.offset, true);
    rec.set(c.name, 46);
    parts.push(rec);
    offset += rec.length;
  }
  const cdSize = offset - cdStart;
  const eocd = new Uint8Array(22);
  const dv = new DataView(eocd.buffer);
  dv.setUint32(0, 0x06054b50, true);
  dv.setUint16(4, 0, true);
  dv.setUint16(6, 0, true);
  dv.setUint16(8, central.length, true);
  dv.setUint16(10, central.length, true);
  dv.setUint32(12, cdSize, true);
  dv.setUint32(16, cdStart, true);
  dv.setUint16(20, 0, true);
  parts.push(eocd);
  return new Blob(parts, { type });
}
