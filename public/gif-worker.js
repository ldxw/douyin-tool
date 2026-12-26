import { encodeGif } from './gif.js?v=1.12.0';

self.onmessage = (ev) => {
  const { id, frames, width, height, delays } = ev.data || {};
  try {
    const rgba = (frames || []).map((buf) => new Uint8Array(buf));
    const bytes = encodeGif(rgba, width, height, delays, {
      onProgress: (p) => self.postMessage({ id, type: 'progress', value: p }),
    });
    self.postMessage({ id, type: 'done', buffer: bytes.buffer }, [bytes.buffer]);
  } catch (err) {
    self.postMessage({ id, type: 'error', message: err?.message || 'GIF 编码失败' });
  }
};
