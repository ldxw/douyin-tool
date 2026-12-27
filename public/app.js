/* Front-end SPA — no framework, no build step. Branding comes from runtime site config. */
import {
  DEFAULT_CLIENT_SITE_CONFIG, mergeSiteConfig, applySiteConfigToDocument,
} from './site-config-client.js?v=1.12.6';
import { buildZipBlob, crc32 } from './zip.js?v=1.12.6';
import { inspectMp4Codecs } from './mp4-codec.js?v=1.12.6';

const APP_VERSION = '1.12.6';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  view: 'parse',
  aweme: null,
  comments: { cursor: 0, hasMore: false, total: 0, loading: false, items: [] },
  replies: {},
  user: null,
  posts: [],
  postsCursor: 0,
  postsHasMore: false,
  postsLoading: false,
  postsReq: 0,
  postsFilter: 'all',
  selected: new Set(),
  commentsReq: 0,
  live: null,
  liveMessages: [],
  liveFilter: 'all',
  liveCursor: '',
  liveExt: '',
  liveTimer: null,
  liveErrors: 0,
  hls: null,
  liveQuality: '',
  hot: null,
  hotAt: 0,
  hotTask: null,
  lastParseText: '',
  userQuery: '',
  historyModalType: '',
};

// Runtime branding. Defaults mirror the static HTML fallback so the page stays
// sensible before /api/site-config resolves; the server also rewrites the static
// markup per request. Static hosts (EdgeOne Pages) serve index.html untouched,
// so the browser applies the same values to the DOM after fetching the config.
const SITE_CONFIG = mergeSiteConfig({ ...DEFAULT_CLIENT_SITE_CONFIG }, null);

async function loadSiteConfig() {
  const footerVersion = $('#footer-version');
  if (footerVersion) footerVersion.textContent = `v${APP_VERSION}`;
  try {
    const cfg = await api('/api/site-config', { timeout: 8000 });
    if (cfg && typeof cfg === 'object') {
      const merged = mergeSiteConfig({ ...DEFAULT_CLIENT_SITE_CONFIG }, cfg);
      Object.assign(SITE_CONFIG, merged);
      applySiteConfigToDocument(document, SITE_CONFIG);
      applySiteConfigToManifest(SITE_CONFIG);
    }
  } catch { /* keep static fallback branding */ }
  // Refresh the title for whichever view is active once config has settled.
  document.title = `${VIEW_TITLES[state.view] || VIEW_TITLES.parse} · ${SITE_CONFIG.siteName}`;
}

// Static hosting (EdgeOne Pages) serves /site.webmanifest straight from the
// origin, so the platform-wide variable injection never rewrites it. Fetch the
// static manifest and patch name / short_name / icons in place when it still
// carries the default brand.
async function applySiteConfigToManifest(config) {
  try {
    const res = await fetch(config.manifestUrl || '/site.webmanifest', { cache: 'no-store' });
    if (!res.ok) return;
    const text = await res.text();
    const manifest = JSON.parse(text);
    let dirty = false;
    if (manifest.name === DEFAULT_CLIENT_SITE_CONFIG.siteName && config.siteName !== manifest.name) {
      manifest.name = config.siteName;
      dirty = true;
    }
    if (manifest.short_name === DEFAULT_CLIENT_SITE_CONFIG.shortName && config.shortName !== manifest.short_name) {
      manifest.short_name = config.shortName;
      dirty = true;
    }
    const fav = config.faviconUrl;
    if (Array.isArray(manifest.icons) && fav && manifest.icons.some((icon) => icon?.src === DEFAULT_CLIENT_SITE_CONFIG.faviconUrl && icon.src !== fav)) {
      manifest.icons = manifest.icons.map((icon) => (icon?.src === DEFAULT_CLIENT_SITE_CONFIG.faviconUrl ? { ...icon, src: fav } : icon));
      dirty = true;
    }
    if (!dirty) return;
    const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
    const link = document.querySelector('link[rel="manifest"]');
    if (link) link.setAttribute('href', URL.createObjectURL(blob));
  } catch { /* keep the static manifest */ }
}

const ICON = {
  download: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17.5v1.2c0 1.3 1 2.3 2.3 2.3h9.4c1.3 0 2.3-1 2.3-2.3v-1.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="12" height="13" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v9A2.5 2.5 0 0 0 6.5 18H8" stroke="currentColor" stroke-width="1.7"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="none"><path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none"><rect x="3.5" y="4.5" width="17" height="15" rx="3" stroke="currentColor" stroke-width="1.7"/><circle cx="9" cy="10" r="1.7" fill="currentColor"/><path d="m5 18 5-5 3 3 2.5-2.5 3.5 3.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5.5" width="12.5" height="13" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="m15.5 10 5-2.5v9l-5-2.5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  comment: '<svg viewBox="0 0 24 24" fill="none"><path d="M4.5 6.5A2.5 2.5 0 0 1 7 4h10a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 17 16H9l-4.5 4v-4.2A2.5 2.5 0 0 1 4.5 13V6.5Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none"><path d="M12 20s-7-4.4-7-9.2A4 4 0 0 1 12 7.6 4 4 0 0 1 19 10.8C19 15.6 12 20 12 20Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none"><path d="m12 3.8 2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8L12 3.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none"><circle cx="6" cy="12" r="2.3" stroke="currentColor" stroke-width="1.7"/><circle cx="18" cy="6" r="2.3" stroke="currentColor" stroke-width="1.7"/><circle cx="18" cy="18" r="2.3" stroke="currentColor" stroke-width="1.7"/><path d="m8.2 10.8 7.6-3.7M8.2 13.2l7.6 3.7" stroke="currentColor" stroke-width="1.7"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none"><path d="M3.5 12s3-5.5 8.5-5.5S20.5 12 20.5 12s-3 5.5-8.5 5.5S3.5 12 3.5 12Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.7"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none"><path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" fill="none"><path d="m7 9.5 5 5 5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none"><path d="M10 14a4 4 0 0 1 0-5.7l2-2a4 4 0 0 1 5.7 5.7l-1.2 1.2M14 10a4 4 0 0 1 0 5.7l-2 2A4 4 0 0 1 6.3 12l1.2-1.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  music: '<svg viewBox="0 0 24 24" fill="none"><path d="M9 18V6.5l10-2v11" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="6.5" cy="18" r="2.6" stroke="currentColor" stroke-width="1.7"/><circle cx="16.5" cy="15.5" r="2.6" stroke="currentColor" stroke-width="1.7"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none"><circle cx="9" cy="8.5" r="3" stroke="currentColor" stroke-width="1.7"/><path d="M3.8 19c.4-3.2 2.4-5 5.2-5s4.8 1.8 5.2 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="17" cy="9.5" r="2.2" stroke="currentColor" stroke-width="1.6"/><path d="M16 14.6c2.5 0 4.1 1.5 4.4 4.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none"><path d="M20 11a8 8 0 0 0-14.5-4M4 13a8 8 0 0 0 14.5 4M5.5 4v4.5H10M18.5 20v-4.5H14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

const FALLBACK_AVATAR = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="#eceff3"/><circle cx="32" cy="26" r="11" fill="#98a2b3"/><path d="M10 60c1.5-13 10-20 22-20s20.5 7 22 20" fill="#98a2b3"/></svg>');
const FALLBACK_COVER = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ffe3ea"/><stop offset="1" stop-color="#e9f6f8"/></linearGradient></defs><rect width="120" height="160" fill="url(#g)"/><circle cx="60" cy="72" r="24" fill="#fe2c55" opacity=".35"/><path d="M56 58v28l24-14-24-14Z" fill="#fff"/></svg>');
const FALLBACK_LIVE = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="lb" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff3f0"/><stop offset="1" stop-color="#f2f7fb"/></linearGradient></defs><rect width="120" height="120" fill="url(#lb)"/><rect x="28" y="42" width="48" height="36" rx="11" fill="#fe2c55" opacity=".16"/><path d="M76 51l14-7v32l-14-7Z" fill="#fe2c55" opacity=".26"/><circle cx="52" cy="60" r="8" fill="#fe2c55" opacity=".3"/><circle cx="88" cy="31" r="5" fill="#fe2c55" opacity=".55"/></svg>');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- platforms ---------- */
const PLATFORM_LABEL = { douyin: '抖音', kuaishou: '快手' };
const KS_INPUT_RE = /kuaishou\.com|gifshow\.com|chenzhongtech\.com/i;
const DY_INPUT_RE = /douyin\.com|iesdouyin\.com/i;
const platName = (p) => PLATFORM_LABEL[p] || '抖音';
function detectPlatform(text) {
  const s = String(text || '');
  if (KS_INPUT_RE.test(s)) return 'kuaishou';
  if (DY_INPUT_RE.test(s)) return 'douyin';
  return '';
}
const fmt = (n) => {
  const v = Number(n) || 0;
  if (v >= 100000000) return `${(v / 100000000).toFixed(v >= 1000000000 ? 0 : 1).replace(/\.0$/, '')}亿`;
  if (v >= 10000) return `${(v / 10000).toFixed(v >= 100000 ? 0 : 1).replace(/\.0$/, '')}w`;
  return String(v);
};
const fmtDuration = (ms) => {
  const s = Math.round((Number(ms) || 0) / 1000);
  if (!s) return '';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
};
const fmtTime = (ts) => {
  let n = Number(ts) || 0;
  if (!n) return '';
  // Douyin hands out seconds, Kuaishou milliseconds; normalise before diffing.
  if (n > 1e12) n = Math.floor(n / 1000);
  const d = new Date(n * 1000);
  const diff = Math.max(0, Date.now() / 1000 - n);
  if (diff >= 0 && diff < 60) return '刚刚';
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)} 天前`;
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
const avatarFallback = (name = '?') => {
  const ch = esc(String(name || '?').trim().slice(0, 1));
  return `<span class="avatar s34" style="display:grid;place-items:center;background:linear-gradient(135deg,#fe2c55,#ff7b5c);color:#fff;font-weight:700">${ch}</span>`;
};
const avatarTag = (url, name, cls = 's34') => url
  ? `<img class="avatar ${cls}" src="${esc(url)}" alt="${esc(name)}" loading="lazy" referrerpolicy="no-referrer" data-fallback="${FALLBACK_AVATAR}">`
  : avatarFallback(name);

let toastTimer = null;
function toast(msg, type = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2600);
}

async function copyText(text) {
  if (!text) { toast('没有可复制的内容', 'err'); return; }
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制到剪贴板', 'ok');
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok'); }
    catch { toast('复制失败，请手动选择链接', 'err'); }
    ta.remove();
  }
}

/* ================= progress & download ================= */
let loadingDepth = 0;
let progressDoneTimer = null;
function beginLoading() {
  loadingDepth += 1;
  clearTimeout(progressDoneTimer);
  const line = $('#progress-line');
  if (!line) return;
  line.hidden = false;
  line.classList.remove('done');
}
function endLoading() {
  loadingDepth = Math.max(0, loadingDepth - 1);
  if (loadingDepth) return;
  const line = $('#progress-line');
  if (!line) return;
  line.classList.add('done');
  progressDoneTimer = setTimeout(() => {
    line.hidden = true;
    line.classList.remove('done');
  }, 360);
}
function setButtonLoading(btn, on, label = '处理中…') {
  if (!btn) return;
  if (on) {
    if (!btn.dataset.idleHtml) btn.dataset.idleHtml = btn.innerHTML;
    btn.dataset.wasDisabled = btn.disabled ? '1' : '0';
    btn.disabled = true;
    btn.classList.add('is-loading');
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span>${esc(label)}`;
  } else {
    btn.disabled = btn.dataset.wasDisabled === '1';
    btn.classList.remove('is-loading');
    if (btn.dataset.idleHtml) btn.innerHTML = btn.dataset.idleHtml;
    delete btn.dataset.idleHtml;
    delete btn.dataset.wasDisabled;
  }
}
// Count by code point so a cap never splits an emoji / surrogate pair.
function clampText(value, max) {
  const chars = Array.from(String(value || ''));
  return chars.length > max ? chars.slice(0, max).join('') : chars.join('');
}
function safeFileName(name, fallback = 'douyin-media') {
  const raw = String(name || '').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-').replace(/\s+/g, ' ').trim();
  // Clamp the stem, never the extension: an 80-char title must still keep .mp4 / .gif.
  const m = raw.match(/^(.*?)(\.[A-Za-z0-9]{2,5})?$/);
  const stem = (m?.[1] || raw).trim();
  const ext = m?.[2] || '';
  const clean = (clampText(stem, 80).trim() || stem) + ext;
  return clean || fallback;
}
function awemeFileBase(a) {
  // Prefer the work title so video / cover / audio / images from the same
  // post sort together in Downloads. Drop the # marker (keep the words) and
  // collapse whitespace; fall back to the short id when the caption is empty.
  const title = String(a?.desc || '')
    .replace(/#/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return safeFileName(clampText(title, 80) || `douyin-${a?.id || 'media'}`, 'douyin-media');
}
/** 图片扩展名跟直链走：快手图集是 webp，硬编码 .jpg 会让下载下来的文件打不开。 */
const IMG_EXT_RE = /\.(webp|png|gif|jpe?g)(?:[?#]|$)/i;
function imageFileName(base, url, index) {
  const ext = (IMG_EXT_RE.exec(url || '')?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
  return `${base}-${index + 1}.${ext}`;
}
function livePhotoFileName(base, index) {
  return `${base}-${index + 1}-实况.mp4`;
}
function livePhotoGifFileName(base, index) {
  return `${base}-${index + 1}-动态.gif`;
}
function qualityFileName(base, q) {
  const res = String(q?.resolution || '').replace(/\s+/g, '');
  const suffix = res ? (/p$/i.test(res) ? res : `${res}p`) : 'video';
  return `${base}-${suffix}.mp4`;
}
function downloadButtonStart(btn) {
  if (!btn) return null;
  const compact = !!btn.matches?.('.icon-btn, .img-mini-btn');
  if (!compact && !btn.dataset.dlHtml) {
    btn.dataset.dlHtml = btn.innerHTML;
    btn.dataset.dlDisabled = btn.disabled ? '1' : '0';
  }
  btn.dataset.dlDisabled = btn.disabled ? '1' : '0';
  // 不锁按钮：并行下载已经是常态，锁住按钮等于"下着这个就不能点下一个"。
  // 每次点击都是一个独立任务、独立进度卡，重复点多只是多一张卡。
  btn.classList.add('is-loading');
  if (compact) {
    // Keep the round icon button's geometry; the global progress card
    // already shows the percentage, so don't squeeze text into the icon.
    if (!btn.dataset.dlHtml) btn.dataset.dlHtml = btn.innerHTML;
    btn.classList.add('is-icon-loading');
    btn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span>';
    btn.dataset.dlCompact = '1';
  } else {
    btn.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span><span class="dl-text">下载中</span>`;
  }
  return btn;
}
function downloadButtonProgress(btn, pct) {
  const label = btn?.querySelector('.dl-text');
  if (label) label.textContent = pct ? `${pct}%` : '下载中';
}
function downloadButtonEnd(btn) {
  if (!btn) return;
  btn.disabled = btn.dataset.dlDisabled === '1';
  btn.classList.remove('is-loading', 'is-icon-loading');
  if (btn.dataset.dlHtml) btn.innerHTML = btn.dataset.dlHtml;
  delete btn.dataset.dlHtml;
  delete btn.dataset.dlDisabled;
  delete btn.dataset.dlCompact;
}
function fmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
/* ============================================================
   Downloads: several jobs run at the same time, each with its own
   card (name / bar / 暂停 / 取消). Up to DL_MAX_ACTIVE pull bytes in
   parallel; the rest sit in the queue so one file can't starve the
   others and the pipe stays reasonable.
   ============================================================ */
const DL_MAX_ACTIVE = 3;
const DL_IDLE_ABORT = 30000;
const dlJobs = [];
let dlSeq = 0;

const dlStackEl = () => $('#download-stack');
const dlActiveCount = () => dlJobs.filter((j) => j.status === 'active').length;

function dlPump() {
  for (const job of dlJobs) {
    if (dlActiveCount() >= DL_MAX_ACTIVE) return;
    if (job.status !== 'queued') continue;
    job.status = 'active';
    if (job.els) job.els.meta.textContent = '连接平台 CDN…';
    dlSyncJobCard(job);
    job.start?.();
  }
}

function dlCreateJob(name, { canPause = true, btn = null } = {}) {
  const job = {
    id: ++dlSeq, name, canPause, btn,
    status: 'queued', received: 0, total: 0,
    paused: false, canceled: false,
    controller: new AbortController(), resume: null, els: null, start: null,
  };
  job.slot = new Promise((res) => { job.start = res; });
  let idle = null;
  job.armIdle = () => { clearTimeout(idle); idle = setTimeout(() => job.controller.abort(), DL_IDLE_ABORT); };
  job.clearIdle = () => { clearTimeout(idle); idle = null; };

  const stack = dlStackEl();
  if (stack) {
    const el = document.createElement('div');
    el.className = 'dl-card';
    el.dataset.job = String(job.id);
    el.innerHTML = `
      <div class="dl-head"><span class="dl-name"></span><span class="dl-pct"></span></div>
      <div class="dl-track"><div class="dl-bar"></div></div>
      <div class="dl-foot">
        <span class="dl-meta">排队中…</span>
        <span class="dl-actions">
          <button class="dl-btn" type="button" data-dl-pause hidden>暂停</button>
          <button class="dl-btn dl-btn-ghost" type="button" data-dl-cancel>取消</button>
        </span>
      </div>`;
    job.els = {
      root: el,
      name: el.querySelector('.dl-name'),
      pct: el.querySelector('.dl-pct'),
      bar: el.querySelector('.dl-bar'),
      meta: el.querySelector('.dl-meta'),
      pause: el.querySelector('[data-dl-pause]'),
      cancel: el.querySelector('[data-dl-cancel]'),
    };
    job.els.name.textContent = name;
    job.els.pause.addEventListener('click', () => dlTogglePause(job));
    job.els.cancel.addEventListener('click', () => dlCancelJob(job));
    stack.hidden = false;
    stack.appendChild(el);
  }
  dlJobs.push(job);
  dlSyncJobCard(job);
  dlPump();
  return job;
}

function dlSyncJobCard(job) {
  const el = job.els;
  if (!el) return;
  const queued = job.status === 'queued';
  el.root.classList.toggle('is-queued', queued);
  el.root.classList.toggle('is-paused', !!job.paused && !queued);
  el.pause.hidden = queued || !job.canPause;
  el.pause.textContent = job.paused ? '继续' : '暂停';
  if (queued) el.meta.textContent = '排队中 · 前面还有任务在下载';
}

function dlTogglePause(job) {
  if (!job || !job.canPause || job.canceled || job.status !== 'active') return;
  job.paused = !job.paused;
  if (job.paused) {
    // A paused download must not trip the idle abort: the browser stopped
    // asking for bytes, which looks exactly like a dead connection.
    job.clearIdle();
    const info = job.pauseInfo;
    const pct = info ? info.pct : (job.total ? Math.round(job.received / job.total * 100) : null);
    const body = info ? info.text : fmtBytes(job.received);
    job.els.meta.textContent = `${pct === null ? '' : `${Math.round(pct)}% · `}${body} · 已暂停，点「继续」接着下`;
  } else {
    if (job.onProgress) job.onProgress(job.received, job.total);
    else dlProgress(job, job.received, job.total);
    job.armIdle();
    const wake = job.resume;
    job.resume = null;
    wake?.();
  }
  dlSyncJobCard(job);
}

function dlCancelJob(job) {
  if (!job || job.status === 'done') return;
  job.canceled = true;
  const wake = job.resume;
  job.resume = null;
  wake?.();
  job.controller.abort();
  // A queued job never reaches the fetch, so it has to be dropped here.
  if (job.status === 'queued') dlDropJob(job, { message: '已取消' });
}

/** Retire a job: keep the card for a beat (so the result is readable), then remove. */
function dlDropJob(job, { message = '', ok = true, delay = 0 } = {}) {
  if (!job || job.status === 'done') return;
  job.status = 'done';
  job.clearIdle();
  if (job.els) {
    job.els.root.classList.add('is-done');
    job.els.root.classList.toggle('is-error', !ok);
    if (message) job.els.meta.textContent = message;
    job.els.pause.hidden = true;
    job.els.cancel.hidden = true;
  }
  dlPump(); // the slot is free right away, don't wait for the animation
  const drop = () => {
    const i = dlJobs.indexOf(job);
    if (i >= 0) dlJobs.splice(i, 1);
    job.els?.root.remove();
    const stack = dlStackEl();
    if (stack && !dlJobs.length) stack.hidden = true;
  };
  if (delay) setTimeout(drop, delay);
  else drop();
}

function dlProgress(job, received, total) {
  job.received = received;
  job.total = total;
  const el = job.els;
  if (!el) return;
  const pct = total ? Math.min(100, Math.round(received / total * 100)) : null;
  el.root.classList.toggle('is-indeterminate', pct === null);
  el.bar.style.width = pct === null ? '' : `${pct}%`;
  el.pct.textContent = pct === null ? '' : `${pct}%`;
  const large = total > 120 * 1024 * 1024;
  el.meta.textContent = job.paused
    ? `${pct === null ? '' : `${pct}% · `}${fmtBytes(received)} · 已暂停，点「继续」接着下`
    : total
      ? `${fmtBytes(received)} / ${fmtBytes(total)}${large ? ' · 大文件需缓存完成后保存' : ''}`
      : `已接收 ${fmtBytes(received)}`;
  if (job.btn) downloadButtonProgress(job.btn, pct);
}

function dlSaveBlob(blob, filename) {
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 8000);
}

/** Stream one URL into memory, honouring this job's pause / cancel. */
async function dlFetch(job, source, stage = '', onProgress = null) {
  if (stage) job.els.meta.textContent = stage;
  job.onProgress = onProgress;
  job.armIdle();
  const report = (received, total) => {
    job.received = received;
    job.total = total;
    if (onProgress) onProgress(received, total);
    else dlProgress(job, received, total);
  };
  try {
    const res = await fetch(source, { mode: 'cors', credentials: 'omit', cache: 'no-store', signal: job.controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length') || 0);
    const type = res.headers.get('content-type') || 'application/octet-stream';
    report(0, total);
    job.armIdle();
    if (!res.body?.getReader) {
      const blob = await res.blob();
      report(blob.size, blob.size);
      return blob;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    let last = 0;
    for (;;) {
      if (job.canceled) throw new DOMException('canceled', 'AbortError');
      // Pausing just stops pulling: the stream applies backpressure and the
      // network settles instead of buffering the whole file in memory.
      if (job.paused) {
        job.clearIdle();
        await new Promise((wake) => { job.resume = wake; });
        job.armIdle();
      }
      const { done, value } = await reader.read();
      if (done) break;
      job.armIdle();
      if (value?.length) {
        chunks.push(value);
        received += value.length;
        if (performance.now() - last > 240) {
          report(received, total);
          last = performance.now();
        }
      }
    }
    const blob = new Blob(chunks, { type });
    report(total || blob.size, total || blob.size);
    return blob;
  } finally {
    // Never let the 30s network idle timer fire during post-processing (GIF encode etc.).
    job.clearIdle();
  }
}

async function downloadMedia(url, filename, btn = null, { quiet = false, resolve = null, stage = '', pauseable = null, label = '' } = {}) {
  if (!url && !resolve) { toast('没有可用的下载地址', 'err'); return false; }
  const target = safeFileName(filename, 'douyin-media');
  // A 300 KB image finishes before a pause could ever matter; only long media
  // streams get the control.
  const canPause = pauseable === null ? !/\.(jpe?g|png|webp|gif|avif)$/i.test(target) : pauseable;
  // 画质前缀只在名字里出现一次：文件名本身带 -1080p / -576p / -video 尾巴，剥掉再拼
  const shown = label ? `${label} · ${target.replace(/-(?:\d{3,4}p|video)\.mp4$/i, '')}.mp4` : target;
  const job = dlCreateJob(shown, { canPause, btn });
  await job.slot;
  downloadButtonStart(btn);
  try {
    const source = resolve ? await resolve() : url;
    const blob = await dlFetch(job, source, stage || '连接平台 CDN…');
    if (!blob.size) throw new Error('文件为空');
    dlSaveBlob(blob, target);
    dlDropJob(job, { message: '已保存到本地', delay: 1600 });
    return true;
  } catch (err) {
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      if (!quiet) toast('已取消下载', 'ok');
      return false;
    }
    const message = err?.name === 'AbortError' ? '下载超时（30 秒无数据），请重试' : err.message;
    dlDropJob(job, { ok: false, message: `失败：${message}`, delay: 2600 });
    if (!quiet) toast(`下载失败：${message}`, 'err');
    return false;
  } finally {
    job.clearIdle();
    downloadButtonEnd(btn);
  }
}

async function downloadMany(items, baseName = 'douyin', btn = null) {
  const list = (items || []).map((it) => (typeof it === 'string' ? { url: it, name: '' } : it)).filter((it) => it?.url || it?.videoId);
  if (!list.length) { toast('没有可下载的图片', 'err'); return; }
  const total = list.length;
  const zipName = `${safeFileName(baseName, 'douyin-images')}.zip`;
  // One card for the whole batch: every file is cached, then packed into a
  // single ZIP so the browser only saves one file instead of N downloads.
  const job = dlCreateJob(`打包 ${total} 个文件`, { canPause: true, btn });
  await job.slot;
  const paint = (pct, meta) => {
    const el = job.els;
    if (!el) return;
    job.pauseInfo = { pct, text: meta };
    // While paused, keep the paused hint on screen; the in-flight chunk
    // callback would otherwise overwrite it with a normal progress line.
    if (job.paused) return;
    el.root.classList.toggle('is-indeterminate', pct === null);
    el.bar.style.width = pct === null ? '' : `${Math.max(0, Math.min(100, pct))}%`;
    el.pct.textContent = pct === null ? '' : `${Math.round(pct)}%`;
    if (meta) el.meta.textContent = meta;
    if (job.btn) downloadButtonProgress(job.btn, pct === null ? null : Math.round(pct));
  };
  const entries = [];
  let done = 0;
  let failed = 0;
  downloadButtonStart(btn);
  try {
    for (let i = 0; i < total; i++) {
      if (job.canceled) break;
      job.els.name.textContent = `打包文件 ${i + 1}/${total}`;
      const label = `第 ${i + 1}/${total} 个`;
      try {
        const progress = (received, size) => {
          const frac = size ? received / size : 0;
          paint(((i + frac) / total) * 100, `${label} · ${fmtBytes(received)}${size ? ` / ${fmtBytes(size)}` : ''}`);
        };
        const blob = await fetchLiveClipBlob(job, list[i], `${label} · 连接 CDN…`, progress);
        if (!blob.size) throw new Error('文件为空');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        entries.push({ name: list[i].name || imageFileName(baseName, list[i].url, i), chunks: [bytes], size: bytes.length, crc: crc32(bytes) });
        done += 1;
      } catch (err) {
        if (job.canceled) break;
        // A single bad file shouldn't sink the archive; skip it.
        failed += 1;
      }
      paint((i + 1) / total * 100, `${label} · 已缓存 ${done} 个${failed ? `，失败 ${failed} 个` : ''}`);
    }
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      toast(`已取消打包，已缓存 ${done} 个文件`, 'ok');
      return;
    }
    if (!entries.length) throw new Error('文件下载失败');
    paint(null, '正在生成 ZIP…');
    dlSaveBlob(buildZipBlob(entries), zipName);
    const summary = `已保存 ${done} 个${failed ? `，${failed} 个失败` : ''}`;
    paint(100, summary);
    dlDropJob(job, { message: `${zipName} · ${summary}`, delay: 1800 });
  } catch (err) {
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      return;
    }
    const message = err?.name === 'AbortError' ? '下载超时（30 秒无数据），请重试' : err.message;
    dlDropJob(job, { ok: false, message: `打包失败：${message}`, delay: 2600 });
    toast(`打包失败：${message}`, 'err');
  } finally {
    job.clearIdle();
    downloadButtonEnd(btn);
  }
}
function openDirect(url, name = '', btn = null) {
  if (!url) { toast('没有可用的直链', 'err'); return; }
  if (name) return downloadMedia(url, name, btn);
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast('已打开平台 CDN 直链，可右键 / 长按保存', 'ok');
}

/* ============================================================
   Live Photo -> animated GIF (in-browser frame extraction + Worker LZW)
   ============================================================ */
const GIF_MAX_SIDE = 480;
const GIF_FPS = 12;
const GIF_MAX_SECONDS = 15;

function paintGifJob(job, pct, meta) {
  const el = job.els;
  job.pauseInfo = { pct, text: meta };
  if (el) {
    const p = pct === null ? null : Math.max(0, Math.min(100, pct));
    el.root.classList.toggle('is-indeterminate', p === null);
    el.bar.style.width = p === null ? '' : `${p}%`;
    el.pct.textContent = p === null ? '' : `${Math.round(p)}%`;
    if (meta) el.meta.textContent = meta;
  }
  if (job.btn) downloadButtonProgress(job.btn, pct === null ? null : Math.round(pct));
}

async function extractVideoFrames(source, job, onFrac, { crossOrigin = false } = {}) {
  const isBlob = source instanceof Blob;
  const blobUrl = isBlob ? URL.createObjectURL(source) : '';
  const src = isBlob ? blobUrl : String(source || '');
  if (!src) throw new Error('没有可用的视频源');
  const video = document.createElement('video');
  // Direct CDN stream playback needs crossOrigin for canvas readback. blob: URLs are
  // same-origin and must NOT carry crossOrigin (breaks decoding on some Android builds).
  if (!isBlob && crossOrigin) video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  const decodeError = (code = 0) => {
    const text = code === 4 ? '片段编码不被当前浏览器支持'
      : code === 3 ? '视频数据损坏或解码失败'
        : code === 2 ? '视频读取网络错误' : '视频解码失败';
    const err = new Error(`${text}${code ? `（错误码 ${code}）` : ''}`);
    err.decodeFailed = code === 3 || code === 4;
    return err;
  };

  video.src = src;
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        const err = new Error('视频加载超时');
        err.decodeFailed = true;
        reject(err);
      }, 20000);
      const cleanup = () => { clearTimeout(timer); video.removeEventListener('loadeddata', onReady); video.removeEventListener('error', onError); };
      const onReady = () => { cleanup(); resolve(); };
      const onError = () => { const code = video.error?.code || 4; cleanup(); reject(decodeError(code)); };
      video.addEventListener('loadeddata', onReady);
      video.addEventListener('error', onError);
    });
    if (job.canceled) throw new DOMException('canceled', 'AbortError');
    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 480;
    const scale = Math.min(1, GIF_MAX_SIDE / Math.max(vw, vh));
    const w = Math.max(2, Math.round(vw * scale / 2) * 2);
    const h = Math.max(2, Math.round(vh * scale / 2) * 2);
    const duration = Math.min(video.duration && Number.isFinite(video.duration) ? video.duration : 3, GIF_MAX_SECONDS);
    const count = Math.max(1, Math.min(180, Math.round(duration * GIF_FPS)));
    const step = duration / count;
    const delayCs = Math.max(2, Math.round(step * 100));
    const frames = [];
    const delays = [];
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const grab = (delayOverride = delayCs) => {
      ctx.drawImage(video, 0, 0, w, h);
      frames.push(ctx.getImageData(0, 0, w, h).data.buffer);
      delays.push(Math.max(2, Math.min(500, Math.round(delayOverride))));
    };

    if (video.requestVideoFrameCallback) {
      // Capture one distinct decoded frame per rVFC callback and derive per-frame delay
      // from mediaTime deltas. Never duplicate the same frame to fill a target count —
      // repeating identical frames makes the GIF look static after the first few frames.
      await new Promise((resolve, reject) => {
        let nextIdx = 0;
        let lastMediaTime = -1;
        let lastGrabMt = -1;
        const grabbedMts = [];
        let settled = false;
        const finishFrames = () => {
          if (grabbedMts.length === 1) {
            delays[0] = Math.max(2, Math.round((duration / 10) * 100));
          } else {
            for (let i = 0; i < grabbedMts.length; i++) {
              const nextMt = i + 1 < grabbedMts.length ? grabbedMts[i + 1] : Math.min(duration, grabbedMts[i] + (grabbedMts[i] - grabbedMts[i - 1]));
              delays[i] = Math.max(2, Math.round(Math.max(0, nextMt - grabbedMts[i]) * 100));
            }
          }
          onFrac?.(1);
          settle(resolve);
        };
        const onEnded = () => {
          if (settled) return;
          if (frames.length === 0) {
            const err = new Error('视频未解码出画面');
            err.decodeFailed = true;
            settle(reject, err);
            return;
          }
          finishFrames();
        };
        const onVideoError = () => {
          settle(reject, decodeError(video.error?.code || 3));
        };
        const settle = (done, arg) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          video.removeEventListener('ended', onEnded);
          video.removeEventListener('error', onVideoError);
          video.pause();
          done(arg);
        };
        const timer = setTimeout(() => {
          if (frames.length > 0) { finishFrames(); return; }
          const err = new Error('视频抽帧超时');
          err.decodeFailed = true;
          settle(reject, err);
        }, 25000);
        const onFrame = (_now, meta) => {
          if (settled) return;
          if (job.canceled) {
            settle(reject, new DOMException('canceled', 'AbortError'));
            return;
          }
          const mt = meta.mediaTime ?? video.currentTime;
          if (mt <= lastMediaTime + 1e-4) {
            video.requestVideoFrameCallback(onFrame);
            return;
          }
          lastMediaTime = mt;
          if (mt >= duration + 0.05 && frames.length > 0) {
            finishFrames();
            return;
          }
          // Keep roughly GIF_FPS sampling on long clips without duplicating frames.
          if (lastGrabMt < 0 || mt - lastGrabMt >= step * 0.8 || video.ended) {
            grab();
            grabbedMts.push(mt);
            lastGrabMt = mt;
            onFrac?.(Math.min(1, mt / duration));
            if (video.ended) { finishFrames(); return; }
          }
          video.requestVideoFrameCallback(onFrame);
        };
        video.addEventListener('ended', onEnded);
        video.addEventListener('error', onVideoError);
        video.playbackRate = 1;
        video.requestVideoFrameCallback(onFrame);
        video.play().catch((err) => {
          if (err?.name === 'NotSupportedError' && err.decodeFailed === undefined) err.decodeFailed = true;
          settle(reject, err);
        });
      });
    } else {
      for (let i = 0; i < count; i++) {
        if (job.canceled) throw new DOMException('canceled', 'AbortError');
        const t = Math.min(Math.max(0, duration - 0.02), i * step);
        await new Promise((resolve, reject) => {
          const cleanup = () => { clearTimeout(timer); video.removeEventListener('seeked', done); video.removeEventListener('error', onError); };
          const timer = setTimeout(() => { cleanup(); const err = new Error('视频抽帧超时'); err.decodeFailed = true; reject(err); }, 8000);
          const done = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(decodeError(video.error?.code || 3)); };
          video.addEventListener('seeked', done);
          video.addEventListener('error', onError);
          video.currentTime = t;
        });
        grab();
        onFrac?.((i + 1) / count);
      }
    }
    return { frames, delays, width: w, height: h };
  } finally {
    video.removeAttribute('src');
    video.load?.();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

function encodeGifInWorker({ frames, delays, width, height }, job, onFrac) {
  return new Promise((resolve, reject) => {
    if (job.controller.signal.aborted) {
      reject(new DOMException('canceled', 'AbortError'));
      return;
    }
    const worker = new Worker(`/gif-worker.js?v=${APP_VERSION}`, { type: 'module' });
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      worker.terminate();
      job.controller.signal.removeEventListener('abort', onAbort);
    };
    const finish = (done, arg) => {
      if (settled) return;
      settled = true;
      cleanup();
      done(arg);
    };
    const timer = setTimeout(() => finish(reject, new Error('GIF 编码超时')), 90000);
    const onAbort = () => finish(reject, new DOMException('canceled', 'AbortError'));
    job.controller.signal.addEventListener('abort', onAbort);
    worker.onmessage = (ev) => {
      const msg = ev.data || {};
      if (msg.type === 'progress') onFrac?.(msg.value);
      else if (msg.type === 'done') finish(resolve, new Uint8Array(msg.buffer));
      else if (msg.type === 'error') finish(reject, new Error(msg.message || 'GIF 编码失败'));
    };
    worker.onerror = (err) => finish(reject, new Error(err.message || 'GIF 线程异常'));
    worker.postMessage({ id: 1, frames, delays, width, height }, frames);
  });
}

// Probe the MP4 stsd sample entries without downloading the whole clip. Returns
// inspectMp4Codecs() result, or null when moov lies beyond the byte range.
async function probeMp4CodecsRemote(url, signal) {
  try {
    const res = await fetch(url, { headers: { Range: 'bytes=0-262143' }, signal });
    if (!res.ok) { res.body?.cancel(); return null; }
    const info = inspectMp4Codecs(new Uint8Array(await res.arrayBuffer()));
    return info.conclusive ? info : null;
  } catch { return null; }
}

function probeMp4CodecsBlob(blob) {
  if (!blob || !blob.size) return null;
  return blob.slice(0, 262144).arrayBuffer().then((ab) => {
    const info = inspectMp4Codecs(new Uint8Array(ab));
    return info.conclusive ? info : null;
  }).catch(() => null);
}

async function resolveLiveClipUrl(videoId, fallbackUrl = '', ratio = '1080p') {
  const vid = String(videoId || '').trim();
  if (!vid) return fallbackUrl;
  const got = await api(`/api/video-url?vid=${encodeURIComponent(vid)}&ratio=${encodeURIComponent(ratio)}`);
  return got?.url || fallbackUrl;
}

// Returns true only when this failure is a decode/codec failure worth switching source
// (not a user cancel or a network idle abort).
function isDecodeFailure(err, job) {
  if (!err || job.canceled || job.controller.signal.aborted) return false;
  return Boolean(err.decodeFailed || err.name === 'NotSupportedError');
}

async function mp4BlobToGifBytes(blob, job, label, fromPct, spanPct, item = null) {
  const encode = async (src, { crossOrigin = false } = {}) => {
    const sample = await extractVideoFrames(src, job, (p) => {
      paintGifJob(job, fromPct + p * spanPct * 0.45, `${label} · 抽帧中`);
    }, { crossOrigin });
    paintGifJob(job, fromPct + spanPct * 0.45, `${label} · 合成 GIF…`);
    const bytes = await encodeGifInWorker(sample, job, (p) => {
      paintGifJob(job, fromPct + (0.45 + p * 0.55) * spanPct, `${label} · 合成 GIF ${Math.round(p * 100)}%`);
    });
    if (!bytes.length) throw new Error('GIF 为空');
    return bytes;
  };

  // Resolve fresh CDN URLs for H.264 candidates, skipping duplicates and the URL that already failed.
  const usedUrls = new Set();
  const buildCandidates = async () => {
    const list = [];
    const add = (u, mode, tag) => {
      if (!u || usedUrls.has(u) || list.some((c) => c.url === u)) return;
      list.push({ url: u, mode, tag });
    };
    // 1) Explicit non-H.265 gear URLs (play_addr_h264 / bit_rate !is_h265) streamed via crossOrigin <video>.
    for (const u of (Array.isArray(item?.h264Urls) ? item.h264Urls : []).slice(0, 4)) add(u, 'stream', 'H.264 兼容档');
    // 2) iesdouyin play re-sign at lower ratios (transcode may differ from the 1080p stream).
    if (item?.videoId) {
      for (const ratio of ['540p', '360p', '720p']) {
        try {
          add(await resolveLiveClipUrl(item.videoId, '', ratio), 'stream', `转码流 ${ratio}`);
        } catch {}
      }
    }
    return list;
  };

  // Inspect the local blob's stsd first: if it is clearly HEVC/non-avc1, don't waste a
  // failing <video> round — go straight to streaming candidates.
  const initialInfo = await probeMp4CodecsBlob(blob);
  try {
    if (initialInfo?.likelyUnsupported) {
      const err = new Error('片段编码不被当前浏览器支持');
      err.decodeFailed = true;
      throw err;
    }
    return await encode(blob);
  } catch (firstErr) {
    if (!isDecodeFailure(firstErr, job) || !(item?.videoId || item?.url)) throw firstErr;

    let candidates = [];
    try { candidates = await buildCandidates(); } catch {}
    if (!candidates.length) {
      if (job.canceled || job.controller.signal.aborted) throw firstErr;
      throw new Error(`${firstErr.message}（当前安卓浏览器不支持该编码，可改用「下载实况 MP4」）`);
    }

    for (let i = 0; i < candidates.length; i++) {
      if (job.canceled || job.controller.signal.aborted) throw firstErr;
      const c = candidates[i];
      paintGifJob(job, fromPct, `${label} · 换兼容源重试（${i + 1}/${candidates.length}）…`);
      try {
        // Streaming via crossOrigin <video> avoids the blob: media pipeline that mobile
        // Edge/Chromium frequently rejects with MEDIA_ERR_SRC_NOT_SUPPORTED (code 4).
        const codecs = await probeMp4CodecsRemote(c.url, job.controller.signal);
        if (codecs?.likelyUnsupported) continue;
        return await encode(c.url, { crossOrigin: true });
      } catch (err) {
        if (job.canceled || job.controller.signal.aborted) throw firstErr;
        // Non-codec failures (network, timeout) on one candidate shouldn't stop the rest.
        continue;
      }
    }
    throw new Error(`${firstErr.message}（已尝试全部 H.264 兼容源仍失败，可改用「下载实况 MP4」）`);
  }
}
function livePlayUrl(videoId, fallbackUrl = '') {
  if (videoId) {
    return `https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(videoId)}&ratio=1080p&line=0`;
  }
  return fallbackUrl || '';
}
// A work counts as Live Photo only when the clip has a downloadable URL or video_id.
function hasLiveClip(img) {
  return Boolean(img && (img.video_id || img.video_url));
}
async function fetchLiveClipBlob(job, item, label, onProgress) {
  const itemObj = typeof item === 'string' ? { url: item } : item;
  const progress = onProgress || (() => {});
  const retryLabel = label.includes('下载实况') ? label.replace('下载实况', '重新下载实况') : `${label}（重试）`;
  // Try the original play_addr_h264 link first (saves /api/video-url quota);
  // if it expired (403) or failed and we have video_id, re-sign a fresh one.
  const fetchValid = async (u, l) => {
    const b = await dlFetch(job, u, l, progress);
    if (/text\/html|application\/json/i.test(b.type)) throw new Error(`片段响应异常（${b.type}）`);
    return b;
  };
  if (itemObj.url) {
    let firstErr;
    try {
      return await fetchValid(itemObj.url, label);
    } catch (err) {
      if (job.canceled || !itemObj.videoId) throw err;
      firstErr = err;
    }
    try {
      const fresh = await resolveLiveClipUrl(itemObj.videoId, '');
      if (fresh && fresh !== itemObj.url) return await fetchValid(fresh, retryLabel);
    } catch (err2) {
      if (job.canceled) throw err2;
      throw new Error(`${firstErr?.message || '直连失败'}，重签也失败：${err2?.message || '未知错误'}`);
    }
    throw firstErr;
  }
  if (!itemObj.videoId) throw new Error('没有可用的实况地址');
  const fresh = await resolveLiveClipUrl(itemObj.videoId, '');
  if (!fresh) throw new Error('未获取到实况直链');
  return fetchValid(fresh, label);
}

async function downloadLiveGif(url, filename, btn = null, videoId = '', h264Urls = []) {
  if (!url && !videoId) { toast('没有可用的实况视频', 'err'); return false; }
  const target = safeFileName(filename, 'live-photo.gif').replace(/\.mp4$/i, '.gif');
  const job = dlCreateJob(`转 GIF · ${target}`, { canPause: false, btn });
  await job.slot;
  downloadButtonStart(btn);
  try {
    const blob = await fetchLiveClipBlob(job, { url, videoId }, '下载实况片段…', (received, total) => {
      const frac = total ? received / total : 0;
      paintGifJob(job, frac * 35, `下载实况片段 · ${fmtBytes(received)}${total ? ` / ${fmtBytes(total)}` : ''}`);
    });
    const bytes = await mp4BlobToGifBytes(blob, job, '正在转换', 35, 65, { url, videoId, h264Urls });
    if (job.canceled) throw new DOMException('canceled', 'AbortError');
    dlSaveBlob(new Blob([bytes], { type: 'image/gif' }), target);
    dlDropJob(job, { message: `已保存 GIF（${fmtBytes(bytes.length)}）`, delay: 1800 });
    return true;
  } catch (err) {
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      toast('已取消 GIF 转换', 'ok');
      return false;
    }
    const reason = err?.name === 'AbortError' ? '下载超时（30 秒无数据），请重试' : (err?.message || '未知错误');
    dlDropJob(job, { ok: false, message: `失败：${reason}`, delay: 2600 });
    toast(`转 GIF 失败：${reason}`, 'err');
    return false;
  } finally {
    job.clearIdle();
    downloadButtonEnd(btn);
  }
}

async function downloadLiveGifMany(items, baseName = 'live-gif', btn = null) {
  const list = (items || []).filter((it) => it?.url || it?.videoId);
  if (!list.length) { toast('这组图文没有实况动态片段', 'err'); return; }
  const total = list.length;
  const zipName = `${safeFileName(baseName, 'live-gif')}.zip`;
  const job = dlCreateJob(`打包 ${total} 张 GIF 动图`, { canPause: false, btn });
  await job.slot;
  downloadButtonStart(btn);
  const entries = [];
  let done = 0;
  let failed = 0;
  let firstErrMsg = '';
  try {
    for (let i = 0; i < total; i++) {
      if (job.canceled || job.controller.signal.aborted) break;
      const basePct = (i / total) * 100;
      const span = 100 / total;
      const label = `第 ${i + 1}/${total} 张`;
      try {
        const blob = await fetchLiveClipBlob(job, list[i], `${label} · 下载实况…`, (r, t) => {
          paintGifJob(job, basePct + (t ? r / t : 0) * span * 0.35, `${label} · 下载实况 ${fmtBytes(r)}`);
        });
        const bytes = await mp4BlobToGifBytes(blob, job, label, basePct, span, list[i]);
        entries.push({ name: list[i].name || `${i + 1}.gif`, chunks: [bytes], size: bytes.length, crc: crc32(bytes) });
        done += 1;
      } catch (err) {
        if (job.canceled) break;
        failed += 1;
        const reason = err?.name === 'AbortError' ? '下载超时' : (err?.message || '未知错误');
        if (!firstErrMsg) firstErrMsg = reason;
        if (job.controller.signal.aborted) {
          firstErrMsg = firstErrMsg || '下载中断';
          break;
        }
      }
      paintGifJob(job, (i + 1) / total * 100, `已转好 ${done}/${total} 张${failed ? `，失败 ${failed} 张` : ''}`);
    }
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      toast(`已取消，已完成 ${done} 张未打包`, 'ok');
      return;
    }
    if (!entries.length) throw new Error(firstErrMsg ? `全部转换失败（${firstErrMsg}）` : '全部转换失败');
    paintGifJob(job, 100, '正在生成 ZIP…');
    dlSaveBlob(buildZipBlob(entries), zipName);
    const summary = `已保存 ${done} 张 GIF${failed ? `，${failed} 张失败（${firstErrMsg}）` : ''}`;
    dlDropJob(job, { message: `${zipName} · ${summary}`, delay: 2600 });
    toast(summary, failed ? 'err' : 'ok');
  } catch (err) {
    if (job.canceled) {
      dlDropJob(job, { message: '已取消' });
      return;
    }
    dlDropJob(job, { ok: false, message: `打包失败：${err?.message || '未知错误'}`, delay: 2600 });
    toast(`GIF 打包失败：${err?.message || '未知错误'}`, 'err');
  } finally {
    job.clearIdle();
    downloadButtonEnd(btn);
  }
}

function liveGifItems(a) {
  const base = awemeFileBase(a);
  return (a?.images || [])
    .map((x, i) => (hasLiveClip(x) ? { url: x.video_url || '', videoId: x.video_id || '', h264Urls: x.video_h264_urls || [], name: livePhotoGifFileName(base, i) } : null))
    .filter(Boolean);
}

async function api(path, opts = {}) {
  const { timeout = 45000, ...rest } = opts;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(path, { credentials: 'same-origin', signal: controller.signal, ...rest });
    let data = null;
    try { data = await res.json(); } catch { /* non-json */ }
    if (!res.ok) {
      const err = new Error(data?.error || `请求失败（${res.status}）`);
      err.code = data?.code || 'HTTP_ERROR';
      err.status = res.status;
      throw err;
    }
    return data;
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutError = new Error('请求超时，请检查网络后重试');
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function showError(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.hidden = !msg;
}

/* ================= local history ================= */
const HISTORY_KEY = 'dy-history-v1';
const HISTORY_MAX = 48;
const HISTORY_KIND = { parse: '作品', user: '账号', live: '直播' };

function readHistoryStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && HISTORY_KIND[item.type] && typeof item.value === 'string' && item.value.trim())
      .map((item) => ({
        type: item.type,
        value: item.value.trim(),
        label: String(item.label || '').slice(0, 48),
        sub: String(item.sub || '').slice(0, 80),
        ts: Number(item.ts) || 0,
      }))
      .slice(0, HISTORY_MAX);
  } catch { return []; }
}
let historyStore = readHistoryStore();

function saveHistoryStore() {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(historyStore)); } catch { /* storage disabled */ }
}
function historyId(type, value) { return `${type}:${value}`; }
function historyFind(id) { return historyStore.find((item) => historyId(item.type, item.value) === id); }
function historyFor(type) { return historyStore.filter((item) => item.type === type); }
function historyShort(value, max = 28) {
  const s = String(value || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
function historyAdd({ type, value, label, sub = '' }) {
  value = String(value || '').trim();
  if (!HISTORY_KIND[type] || !value) return;
  const id = historyId(type, value);
  historyStore = historyStore.filter((item) => historyId(item.type, item.value) !== id);
  historyStore.unshift({
    type, value, label: String(label || value).slice(0, 48),
    sub: String(sub || '').slice(0, 80), ts: Date.now(),
  });
  historyStore = historyStore.slice(0, HISTORY_MAX);
  saveHistoryStore();
  renderHistory();
}
function historyUpdate(type, value, patch = {}) {
  const item = historyStore.find((x) => x.type === type && x.value === value);
  if (!item) return;
  Object.assign(item, patch);
  item.label = String(item.label || item.value).slice(0, 48);
  item.sub = String(item.sub || '').slice(0, 80);
  saveHistoryStore();
  renderHistory();
}
function historyRemove(id) {
  historyStore = historyStore.filter((item) => historyId(item.type, item.value) !== id);
  saveHistoryStore();
  renderHistory();
  if (state.historyModalType) {
    if (historyFor(state.historyModalType).length) openHistoryModal(state.historyModalType);
    else closeModal();
  }
}
function historyClear(type) {
  historyStore = historyStore.filter((item) => item.type !== type);
  saveHistoryStore();
  renderHistory();
  if (state.historyModalType === type) closeModal();
}
function historyUrlFromInput(text) {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return '';
  let raw = match[0].replace(/[，。,.!?！？)）\]】]+$/g, '');
  try {
    const url = new URL(raw);
    const path = url.pathname.replace(/\/+$/, '');
    const item = path.match(/\/(video|note)\/(\d+)/);
    if (item) return `${url.origin}/${item[1]}/${item[2]}`;
    if (url.hostname.includes('douyin.com')) return `${url.origin}${path}`;
  } catch { /* keep raw */ }
  return raw;
}
function historyChipHtml(item) {
  return `<button class="history-chip" type="button" data-history-open="${esc(historyId(item.type, item.value))}" title="${esc(item.label || item.value)}">
    <span class="history-kind">${HISTORY_KIND[item.type]}</span><span class="h-label">${esc(item.label || item.value)}</span>
  </button>`;
}
function renderHistory() {
  for (const type of Object.keys(HISTORY_KIND)) {
    const strip = $(`#history-${type}`);
    const list = $(`#history-${type}-list`);
    if (!strip || !list) continue;
    const items = historyFor(type);
    strip.hidden = !items.length;
    if (!items.length) { list.innerHTML = ''; continue; }
    const visible = items.slice(0, 6);
    list.innerHTML = visible.map(historyChipHtml).join('') +
      (items.length > visible.length ? `<button class="history-more" type="button" data-history-all="${type}">全部 ${items.length}</button>` : '');
  }
}
function openHistoryModal(type) {
  const items = historyFor(type);
  if (!items.length) { toast('还没有历史记录', 'err'); return; }
  state.historyModalType = type;
  openModal(`<h2 class="modal-title">最近记录 · ${HISTORY_KIND[type]}</h2>
    <p class="modal-sub">只保存在当前浏览器；作品口令只保存链接 URL，不保存整段口令。</p>
    <div class="modal-list history-modal-list">${items.map((item) => `<div class="modal-item">
      <div class="mi-title">${esc(item.label || item.value)}<div class="mi-sub">${HISTORY_KIND[type]} · ${esc(historyShort(item.value, 48))}</div></div>
      <button class="btn ghost small" type="button" data-history-open="${esc(historyId(item.type, item.value))}">打开</button>
      <button class="history-remove" type="button" data-history-remove="${esc(historyId(item.type, item.value))}" aria-label="删除这条记录">删除</button>
    </div>`).join('')}</div>
    <div class="modal-actions"><button class="btn ghost small" type="button" data-history-clear-modal="${type}">清空全部</button><button class="btn primary small" type="button" data-close-modal>关闭</button></div>`);
}

/* ================= view result cache ================= */
const VIEW_CACHE_KEY = 'dy-view-cache-v4';
const VIEW_CACHE_TTL = 30 * 60 * 1000;
function readViewCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(VIEW_CACHE_KEY) || '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    const out = {};
    for (const name of ['parse', 'user', 'live']) {
      const entry = parsed[name];
      if (entry && typeof entry === 'object' && typeof entry.ts === 'number') out[name] = entry;
    }
    return out;
  } catch { return {}; }
}
let viewCache = readViewCache();
function saveViewCache(name, patch) {
  const previous = viewCache[name] || {};
  viewCache[name] = { ...previous, ...patch, ts: Date.now() };
  try { localStorage.setItem(VIEW_CACHE_KEY, JSON.stringify(viewCache)); } catch { /* quota */ }
}
function getViewCache(name) {
  const entry = viewCache[name];
  if (!entry || Date.now() - entry.ts > VIEW_CACHE_TTL) return null;
  return entry;
}
function dropViewCache(name) {
  if (!viewCache[name]) return;
  delete viewCache[name];
  try { localStorage.setItem(VIEW_CACHE_KEY, JSON.stringify(viewCache)); } catch { /* ignore */ }
}
function restoreViewCache(name) {
  const entry = getViewCache(name);
  if (!entry) return false;
  try {
    if (name === 'parse' && entry.aweme?.id) {
      // Older cached payloads predate video_id and contain CDN URLs that now
      // need a Referer; refetch instead of restoring a broken preview.
      if (entry.aweme.type !== 'images' && !entry.aweme.video?.video_id) {
        dropViewCache('parse');
        return false;
      }
      state.comments = { cursor: 0, hasMore: false, total: 0, loading: false, items: [] };
      state.replies = {};
      state.lastParseText = entry.input || '';
      state.aweme = null;
      $('#parse-input').value = entry.input || '';
      renderAweme(entry.aweme);
      toast('已恢复上次解析结果', 'ok');
      return true;
    }
    if (name === 'user' && entry.user?.sec_uid) {
      state.user = entry.user;
      state.posts = Array.isArray(entry.posts) ? entry.posts : [];
      state.postsCursor = Number(entry.cursor) || 0;
      state.postsHasMore = !!entry.hasMore;
      state.postsFilter = 'all';
      state.selected.clear();
      state.userQuery = entry.query || entry.user.unique_id || entry.user.sec_uid;
      $('#user-input').value = state.userQuery;
      renderProfile(entry.user);
      toast('已恢复上次账号结果', 'ok');
      return true;
    }
    if (name === 'live' && entry.room?.room_id) {
      if (entry.room.platform === 'kuaishou') {
        // Show the short room id again, but keep the signed URL it came from so
        // pressing 进入 after a reload still resolves.
        state.ksLiveUrls = state.ksLiveUrls || {};
        const key = entry.room.web_rid || entry.rid || '';
        if (/^https?:/i.test(entry.rid || '')) state.ksLiveUrls[key] = entry.rid;
        state.lastLiveRid = key;
        $('#live-input').value = key;
      } else {
        state.lastLiveRid = entry.rid || entry.room.web_rid || '';
        $('#live-input').value = state.lastLiveRid;
      }
      renderLive(entry.room);
      toast('已恢复上次直播间结果', 'ok');
      return true;
    }
  } catch (err) {
    console.warn('restore cache failed', err);
  }
  return false;
}

/* ================= mobile topbar auto-hide ================= */
const mobileTopbarQuery = window.matchMedia('(max-width: 820px)');
const TOPBAR_HIDE_DISTANCE = 26;
const TOPBAR_SHOW_DISTANCE = 10;
let topbarLastY = window.scrollY;
let topbarTravel = 0;
let topbarDirection = 0;
let topbarTicking = false;
/** 顶栏是 sticky 的，高度会被锚点跳转压在下面；把它量出来写进 --topbar-h。 */
function syncTopbarHeight() {
  const bar = $('.topbar');
  if (!bar) return;
  const h = Math.round(bar.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--topbar-h', `${h}px`);
}

function setTopbarHidden(hidden) {
  const bar = $('.topbar');
  if (!bar) return;
  if (hidden && mobileTopbarQuery.matches) bar.classList.add('is-hidden');
  else bar.classList.remove('is-hidden');
}

/* 移动端多图时结果上方显示「去下载」：5 张起算多图，与网格切 3 列的门槛一致。 */
const JUMP_MIN_IMAGES = 5;
function jumpDownloadVisible() {
  const a = state.aweme;
  return state.view === 'parse'
    && a?.type === 'images'
    && (a.images?.length || 0) >= JUMP_MIN_IMAGES
    && !!$('.result-card .action-row');
}
function syncJumpDownload() {
  const bar = $('#jump-bar');
  if (bar) bar.hidden = !jumpDownloadVisible();
}
function resetTopbarScrollState() {
  topbarLastY = window.scrollY;
  topbarTravel = 0;
  topbarDirection = 0;
}
function onTopbarScroll() {
  if (topbarTicking) return;
  topbarTicking = true;
  requestAnimationFrame(() => {
    const y = window.scrollY;
    const dy = y - topbarLastY;
    const editing = document.activeElement?.matches?.('input, textarea, select');

    // Accumulate distance instead of comparing one frame's delta. A slow
    // 1–2px/frame scroll would never reach the old 8px-per-frame threshold.
    if (dy) {
      const dir = dy > 0 ? 1 : -1;
      if (dir !== topbarDirection) {
        topbarDirection = dir;
        topbarTravel = 0;
      }
      topbarTravel += Math.abs(dy);
    }

    if (!mobileTopbarQuery.matches || editing || y <= 24) {
      setTopbarHidden(false);
    } else if (topbarDirection > 0 && topbarTravel >= TOPBAR_HIDE_DISTANCE && y > 72) {
      // Swipe up / scroll down: reading forward, get the header out of the way.
      setTopbarHidden(true);
    } else if (topbarDirection < 0 && topbarTravel >= TOPBAR_SHOW_DISTANCE) {
      // Swipe down / scroll back: show it as soon as the user starts returning.
      setTopbarHidden(false);
    }
    topbarLastY = y;
    topbarTicking = false;
  });
}
window.addEventListener('scroll', onTopbarScroll, { passive: true });
window.addEventListener('resize', () => {
  if (!mobileTopbarQuery.matches) setTopbarHidden(false);
  resetTopbarScrollState();
  syncTopbarHeight();
});
// 移动端 Tab 折行、系统字体变化都会改高度，量一次不够稳。
if (window.ResizeObserver) {
  const bar = $('.topbar');
  if (bar) new ResizeObserver(syncTopbarHeight).observe(bar);
}
document.fonts?.ready.then(syncTopbarHeight).catch(() => {});
document.addEventListener('focusin', (e) => {
  if (!mobileTopbarQuery.matches || !e.target?.matches?.('input, textarea, select')) return;
  setTopbarHidden(false);
  resetTopbarScrollState();
});

/* ================= view / theme ================= */
const VIEW_TITLES = { parse: '作品解析', user: '账号作品', live: '直播 / 弹幕', hot: '平台热榜' };
function switchView(name, { focus = false } = {}) {
  if (!VIEW_TITLES[name]) name = 'parse';
  state.view = name;
  for (const v of $$('.view')) v.classList.toggle('active', v.id === `view-${name}`);
  for (const t of $$('.tab')) {
    const on = t.dataset.tab === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
  }
  if (location.hash !== `#${name}`) history.replaceState(null, '', `#${name}`);
  document.title = `${VIEW_TITLES[name]} · ${SITE_CONFIG.siteName}`;
  setTopbarHidden(false);
  resetTopbarScrollState();
  syncJumpDownload();
  if (name !== 'live') {
    if (state.liveTimer) { clearTimeout(state.liveTimer); state.liveTimer = null; }
    // Hiding the live view only hides the DOM; without this the HLS stream
    // keeps downloading and playing audio in the background.
    stopLivePlayback();
  } else if (state.live?.is_live && !state.liveTimer) {
    scheduleLive(800);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (name === 'hot') ensureHot();
  if (focus) {
    const input = name === 'parse' ? $('#parse-input') : name === 'user' ? $('#user-input') : name === 'live' ? $('#live-input') : null;
    setTimeout(() => input?.focus(), 120);
  }
}


/* ================= 热榜 ================= */
const HOT_CACHE_KEY = 'hot:douyin:v1';
const HOT_CACHE_TTL = 10 * 60 * 1000;

/** 热度值缩写：1204.3万 / 1.2亿；小于一万给原值。 */
function hotValue(n) {
  const v = Number(n) || 0;
  if (!v) return '';
  if (v >= 1e8) return `${(v / 1e8).toFixed(1).replace(/\.0$/, '')}亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(1).replace(/\.0$/, '')}万`;
  return String(v);
}

function hotClock(ts) {
  const seconds = Number(ts) || 0;
  if (!seconds) return '';
  const d = new Date(seconds * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `更新于 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function readHotCache() {
  try {
    const raw = sessionStorage.getItem(HOT_CACHE_KEY);
    if (!raw) return null;
    const { at, data } = JSON.parse(raw);
    if (!data?.items?.length || Date.now() - at > HOT_CACHE_TTL) return null;
    state.hotAt = at;
    return data;
  } catch {
    return null;
  }
}

function writeHotCache(data) {
  try { sessionStorage.setItem(HOT_CACHE_KEY, JSON.stringify({ at: state.hotAt, data })); } catch { /* quota */ }
}

function renderHotSkeleton(rows = 8) {
  const list = $('#hot-list');
  if (!list) return;
  list.innerHTML = Array.from({ length: rows }, () => '<li class="hot-item hot-sk" aria-hidden="true"><span class="hot-no"></span><span class="hot-main"><span class="hot-sk-line"></span></span></li>').join('');
}

function renderHot() {
  const list = $('#hot-list');
  if (!list) return;
  const data = state.hot;
  const items = data?.items || [];
  if (!items.length) {
    list.innerHTML = `<li class="hot-empty">${esc(data?.error || '榜单暂时取不到，稍后再试')}
      ${state.hotTask ? '' : '<div style="margin-top:14px"><button class="btn ghost small" type="button" data-hot-retry>重新加载</button></div>'}
    </li>`;
  } else {
    list.innerHTML = items.map((it) => {
      const top = it.rank <= 3 ? it.rank : 0;
      return `<li class="hot-item" data-top="${top}" data-hot-sid="${esc(it.meta?.id || '')}" data-hot-word="${esc(it.title)}">
        <span class="hot-no">${top ? `<span class="hot-badge">${top}</span>` : it.rank}</span>
        <a class="hot-main" href="${esc(it.url || 'https://www.douyin.com/hot')}" target="_blank" rel="noopener noreferrer" title="点开在站内解析这条热点的代表作品">
          <span class="hot-title">${esc(it.title)}</span>${it.hot_label ? `<span class="hot-tag">${esc(it.hot_label)}</span>` : ''}
        </a>
        <span class="hot-heat">${hotValue(it.hot_value)}</span>
        <button class="icon-btn hot-copy" type="button" data-hot-copy="${esc(it.title)}" aria-label="复制关键词：${esc(it.title)}" title="复制关键词">${ICON.copy}</button>
      </li>`;
    }).join('');
  }
  const time = $('#hot-time');
  if (time) {
    if (state.hotTask) time.textContent = '加载中…';
    else if (!items.length) time.textContent = '加载失败，点右上角刷新';
    else time.textContent = hotClock(data?.fetched_at || data?.updated_at) || '刚刚更新';
  }
  list.setAttribute('aria-busy', String(!!state.hotTask));
  $('#hot-stale')?.toggleAttribute('hidden', !data?.stale);
}

/**
 * 取榜单。同一时刻只允许一个请求（state.hotTask 就是这个 promise），
 * 刷新按钮、Tab 进入、首屏预取都排在同一队上。之前预取和进入 Tab 两条路
 * 各自维护标志位，预取先回来把数据填进 state 却又判「已有数据」提前退出，
 * 视图就一直停在「正在加载…」——这个排队器是根因修复。
 * prefetch 只负责把数据放进缓存，不弹 toast、不画骨架。
 */
function loadHot({ fresh = false, prefetch = false } = {}) {
  if (state.hotTask) return state.hotTask;
  const btn = $('#hot-refresh');
  btn?.classList.add('spinning');
  btn?.setAttribute('disabled', '');
  if (!prefetch && !state.hot?.items?.length) renderHotSkeleton();
  state.hotTask = (async () => {
    try {
      const data = await api(`/api/hot?platform=douyin${fresh ? '&fresh=1' : ''}`, { timeout: 12000 });
      state.hot = data;
      state.hotAt = Date.now();
      writeHotCache(data);
    } catch (err) {
      if (err.code === 'FRESH_RATE_LIMITED') {
        if (!prefetch) toast('刚刷新过，60 秒后再试', 'err');
      } else if (!state.hot?.items?.length) {
        // 没有可用数据才让错误态顶上去；已有榜单就留着旧的，别把内容清掉。
        state.hot = { items: [], error: err.message || '榜单暂时取不到', failed: true };
        if (!prefetch) toast(err.message || '榜单加载失败', 'err');
      } else if (!prefetch) {
        toast(err.message || '刷新失败，先看这份榜单', 'err');
      }
    } finally {
      state.hotTask = null;
      btn?.classList.remove('spinning');
      btn?.removeAttribute('disabled');
      renderHot();
    }
  })();
  return state.hotTask;
}

/** 进入热榜 Tab 才取数据；10 分钟内复用 sessionStorage，切来切去不重复请求。 */
function ensureHot() {
  // 数据可能来自预取或会话缓存，但视图还没画过——这里必须补一次渲染，
  // 不能因为 state 里已经有数据就当成「已经画好了」。
  if (state.hot?.items?.length || state.hotTask) { renderHot(); return; }
  const cachedHit = readHotCache();
  if (cachedHit) {
    state.hot = cachedHit;
    renderHot();
    return;
  }
  loadHot();
}

/** 首屏空闲时悄悄预热一次，用户点进来基本是秒开。 */
function prefetchHot() {
  if (state.hot?.items?.length || state.hotTask) return;
  if (navigator.connection?.saveData) return;
  if (readHotCache()) return;
  loadHot({ prefetch: true });
}

async function copyHotWord(word) {
  try {
    await navigator.clipboard.writeText(word);
    toast('已复制关键词，去抖音搜一下', 'ok');
  } catch {
    toast('复制失败，请手动选择文本', 'err');
  }
}

/**
 * 热榜条目 → 站内作品解析。
 * 抖音只在 /hot/{id} 的 SSR 里给出该话题的代表作品，所以点一次要等一次上游
 * （约 0.3~1.5s，结果在边缘缓存半小时）。定位不到就退回原站，不让点击落空。
 */
async function openHotTopic(item) {
  const link = item.querySelector('.hot-main');
  const sid = item.dataset.hotSid || '';
  if (!sid || item.dataset.busy === '1') return;
  item.dataset.busy = '1';
  item.classList.add('busy');
  item.setAttribute('aria-busy', 'true');
  try {
    const t = await api(`/api/hot/topic?sentence_id=${encodeURIComponent(sid)}`, { timeout: 20000 });
    const url = `https://www.douyin.com/video/${t.aweme_id}`;
    switchView('parse');
    const input = $('#parse-input');
    if (input) input.value = url;
    // 接口顺带把作品详情一起返回了，命中时直接渲染，省掉一次往返。
    await loadAweme(t.aweme_id, url, 'douyin', t.data || null);
    toast(`来自热榜 · ${item.dataset.hotWord || ''}`.trim(), 'ok');
  } catch (err) {
    toast(err.code === 'HOT_TOPIC_EMPTY' || err.code === 'HOT_AC_EXPIRED'
      ? '这条热点暂时定位不到作品，帮你打开抖音原页'
      : (err.message || '定位失败，已打开抖音原页'), 'err');
    // await 之后 window.open 可能被拦，退化成当前页跳转，等于点了原链接。
    if (!window.open(link?.href || 'https://www.douyin.com/hot', '_blank', 'noopener')) {
      location.href = link?.href || 'https://www.douyin.com/hot';
    }
  } finally {
    item.dataset.busy = '0';
    item.classList.remove('busy');
    item.removeAttribute('aria-busy');
  }
}

function bindHot() {
  $('#hot-refresh')?.addEventListener('click', () => loadHot({ fresh: true }));
  $('#hot-list')?.addEventListener('click', (e) => {
    if (e.target.closest('[data-hot-retry]')) {
      e.preventDefault();
      loadHot({ fresh: true });
      return;
    }
    const copy = e.target.closest('[data-hot-copy]');
    if (copy) {
      e.preventDefault();
      copyHotWord(copy.dataset.hotCopy || '');
      return;
    }
    // 复制按钮之外，只在左键、无修饰键时接管，保留「新标签打开」等原始行为。
    const link = e.target.closest('.hot-main');
    if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    openHotTopic(link.closest('.hot-item'));
  });
}

function setTheme(theme, { persist = true } = {}) {
  document.documentElement.dataset.theme = theme;
  if (persist) try { localStorage.setItem('dy-theme', theme); } catch { /* ignore */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'dark' ? '#090b10' : '#f5f6f8';
}

function initShell() {
  const hash = location.hash.replace('#', '');
  switchView(VIEW_TITLES[hash] ? hash : 'parse');
  $('#theme-btn')?.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  });
  renderHistory();
  restoreViewCache(state.view);
  for (const tab of $$('.tab')) {
    tab.addEventListener('click', () => switchView(tab.dataset.tab, { focus: true }));
    tab.addEventListener('keydown', (e) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(e.key)) return;
      e.preventDefault();
      const tabs = $$('.tab');
      const index = tabs.indexOf(tab);
      const next = e.key === 'Home' ? tabs[0]
        : e.key === 'End' ? tabs[tabs.length - 1]
          : tabs[(index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
      switchView(next.dataset.tab);
      next.focus();
    });
  }
  window.addEventListener('hashchange', () => {
    const name = location.hash.replace('#', '');
    if (VIEW_TITLES[name] && name !== state.view) switchView(name);
  });
}

/* ================= parse / aweme ================= */
function skeletonHtml() {
  return `<div class="skeleton-card">
    <div class="sk sk-video"></div>
    <div>
      <div class="sk sk-line w60"></div><div class="sk sk-line w40"></div>
      <div class="sk sk-line w80" style="margin-top:22px"></div>
      <div class="sk sk-line w80"></div><div class="sk sk-line w60"></div>
      <div class="sk sk-line w40" style="margin-top:22px"></div>
    </div>
  </div><div class="loading-note"><span class="loading-dot"></span>正在解析作品信息…</div>`;
}

function errorCard(title, message, retry = 'parse') {
  return `<div class="empty card">
    <div class="empty-illustration" aria-hidden="true" style="color:var(--accent)">
      <svg viewBox="0 0 120 90" fill="none"><circle cx="60" cy="45" r="30" stroke="currentColor" stroke-width="2" opacity=".18"/><path d="M60 28v22M60 60v.2" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>
    </div>
    <h3>${esc(title)}</h3>
    <p>${esc(message)}</p>
    <p style="margin-top:14px"><button class="btn ghost small" data-retry-${retry}>重试</button></p>
  </div>`;
}

function ratioForResolution(value) {
  const n = Number(value) || 0;
  if (n >= 1080) return '1080p';
  if (n >= 720) return '720p';
  if (n >= 540) return '540p';
  if (n >= 480) return '480p';
  return '360p';
}
// Douyin's CDN now rejects browser requests without a douyin.com Referer,
// which a page cannot forge. This endpoint redirects to a CDN URL that does
// not need it, and that URL is CORS-enabled for Blob downloads.
function videoPlayUrl(a, q) {
  if (a?.platform === 'kuaishou') return q?.url || a?.video?.default_url || '';
  const vid = q?.video_id || a?.video?.video_id || '';
  if (!vid) return q?.url || a?.video?.default_url || '';
  const ratio = ratioForResolution(q?.resolution || a?.video?.height || 1080);
  return `https://www.iesdouyin.com/aweme/v1/play/?video_id=${encodeURIComponent(vid)}&ratio=${ratio}&line=0`;
}

function mediaHtml(a) {
  if (a.type === 'images' && a.images?.length) {
    const n = a.images.length;
    return `<div class="image-grid${n >= 5 ? ' is-many' : ''}" data-count="${n}">${a.images.map((img, i) => {
      const isLive = hasLiveClip(img);
      return `
      <div class="img-cell${isLive ? ' has-live' : ''}" data-lightbox="${esc(img.url)}"${isLive ? ` data-video-url="${esc(img.video_url)}" data-video-id="${esc(img.video_id || '')}"` : ''} data-index="${i}">
        <img src="${esc(img.url)}" alt="图文第 ${i + 1} 张" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="${FALLBACK_COVER}">
        ${isLive ? `<span class="live-badge">${ICON.play} 实况</span>` : ''}
        <div class="img-actions">
          ${isLive ? `<button class="img-mini-btn is-live" type="button" data-live-mp4="${i}" data-name="${esc(livePhotoFileName(awemeFileBase(a), i))}" title="下载第 ${i + 1} 张实况视频 MP4" aria-label="下载第 ${i + 1} 张实况视频">${ICON.video}</button><button class="img-mini-btn is-gif" type="button" data-download-gif="${esc(img.video_url || '')}" data-live-index="${i}" data-name="${esc(livePhotoGifFileName(awemeFileBase(a), i))}" title="转 GIF 动图下载（第 ${i + 1} 张）" aria-label="转 GIF 动图下载第 ${i + 1} 张">GIF</button>` : ''}
          <button class="img-mini-btn" type="button" data-open-url="${esc(img.url)}" data-name="${esc(imageFileName(awemeFileBase(a), img.url, i))}" title="下载第 ${i + 1} 张原图" aria-label="下载第 ${i + 1} 张原图">${ICON.download}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }
  const previewQ = a.video?.qualities?.find((q) => q.codec === 'H.264' && !q.watermark)
    || a.video?.qualities?.[0];
  const src = videoPlayUrl(a, previewQ);
  if (!src) {
    return `<div class="video-frame"><img src="${esc(a.cover?.url || '')}" alt="封面" style="width:100%;height:100%;object-fit:contain" referrerpolicy="no-referrer"></div>`;
  }
  return `<div class="video-frame">
    <video src="${esc(src)}" poster="${esc(a.cover?.url || '')}" controls playsinline preload="metadata" referrerpolicy="no-referrer"></video>
    <span class="media-badge">${ICON.video} 视频</span>
  </div>`;
}

function qualityMenuHtml(a) {
  const qs = a.video?.qualities || [];
  const isKs = a.platform === 'kuaishou';
  return `<div class="dropdown">
    <button class="btn primary" type="button" data-menu-toggle>
      ${ICON.download} 下载视频 ${ICON.chevron}
    </button>
    <div class="menu" data-menu>
      <div class="menu-title">官方画质 · 直连${platName(a.platform)} CDN</div>
      ${qs.map((q) => (isKs
        ? `<button class="menu-item" type="button" data-download-url="${esc(q.url)}" data-name="${esc(qualityFileName(awemeFileBase(a), q))}">
        <span><span class="mi-label">${esc(q.label || '原画')}</span><br><span class="mi-meta">无平台水印${q.resolution ? ` · ${q.resolution}p` : ''}</span></span>
        <span class="mi-icon">${ICON.download}</span>
      </button>`
        : `<button class="menu-item" type="button" data-download-quality data-vid="${esc(q.video_id || a.video?.video_id || '')}" data-ratio="${esc(ratioForResolution(q.resolution))}" data-label="${esc(q.label || (q.resolution ? `${q.resolution}p` : ''))}" data-name="${esc(qualityFileName(awemeFileBase(a), q))}">
        <span><span class="mi-label">${esc(q.label || '默认画质')}</span><br><span class="mi-meta">${q.watermark ? '带水印' : '无水印'}${q.bitrate ? ` · ${q.bitrate} kbps` : ''}</span></span>
        <span class="mi-icon">${ICON.download}</span>
      </button>`)).join('')}
      <button class="menu-item" type="button" data-copy-url="${esc(videoPlayUrl(a, qs[0]) || a.video?.default_url || '')}">
        <span><span class="mi-label">复制默认直链</span><br><span class="mi-meta">可粘贴到下载工具</span></span>
        <span class="mi-icon">${ICON.copy}</span>
      </button>
    </div>
  </div>`;
}

function renderAweme(a) {
  const author = a.author || {};
  const isImages = a.type === 'images';
  const isKs = a.platform === 'kuaishou';
  const defaultUrl = a.video?.default_url || a.video?.qualities?.[0]?.url || '';
  const nImages = a.images?.length || 0;
  const liveCount = (a.images || []).filter(hasLiveClip).length;
  const actions = `${isImages
    ? `<button class="btn primary" type="button" data-open-all-images>${ICON.download} 下载全部 ${nImages} 张</button>
      <button class="btn ghost" type="button" data-download-all-zip>${ICON.download} 打包静态图 ZIP</button>
      ${liveCount ? `<button class="btn primary live-btn" type="button" data-download-all-live title="实况动态片段（MP4）打包下载">${ICON.video} 打包实况视频 ZIP（${liveCount}）</button>
      <button class="btn ghost gif-btn" type="button" data-download-all-gif title="把实况片段在本地转成动态 GIF 后打包">${ICON.image} 转动态 GIF 打包 ZIP（${liveCount}）</button>` : ''}`
    : qualityMenuHtml(a)}
    <button class="btn ghost" type="button" data-open-cover>${ICON.image} 封面</button>
    ${a.music?.url ? `<button class="btn ghost" type="button" data-open-audio>${ICON.music} 音频</button>` : ''}
    <button class="btn ghost" type="button" data-copy-url="${esc(videoPlayUrl(a, a.video?.qualities?.find((q) => q.codec === 'H.264' && !q.watermark) || a.video?.qualities?.[0]) || defaultUrl || a.cover?.url || '')}">${ICON.link} 复制直链</button>
    <a class="btn ghost" href="${esc(a.share_url || '#')}" target="_blank" rel="noopener noreferrer">${ICON.play} 原作品</a>
  `;

  $('#result').innerHTML = `
    <article class="result-card">
      <div class="media-col">${mediaHtml(a)}</div>
      <div class="info-col">
        <div class="author-row">
          ${avatarTag(author.avatar, author.nickname, 's44')}
          <div class="author-name">
            <h3>${esc(author.nickname || `${platName(a.platform)}用户`)} <span class="plat-tag ${a.platform === 'kuaishou' ? 'ks' : 'dy'}">${platName(a.platform)}</span></h3>
            <p>${author.unique_id ? `${platName(a.platform)}号 ${esc(author.unique_id)}` : (author.eid ? `ID ${esc(author.eid)}` : `@${esc((author.sec_uid || '').slice(0, 14))}`)}</p>
          </div>
        </div>
        ${a.desc ? `<p class="desc">${esc(a.desc)}</p>` : ''}
        <div class="stats-row">
          <div class="stat"><b>${fmt(a.stats?.digg)}</b><span>点赞</span></div>
          <div class="stat"><b>${fmt(a.stats?.comment)}</b><span>评论</span></div>
          <div class="stat"><b>${fmt(a.stats?.collect)}</b><span>收藏</span></div>
          <div class="stat"><b>${fmt(a.stats?.share)}</b><span>分享</span></div>
        </div>
        <div class="action-row">${actions}</div>
        ${a.music?.url ? `<div class="audio-box">
          ${a.music.cover ? `<img class="audio-cover" src="${esc(a.music.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" data-fallback="${FALLBACK_COVER}">` : `<span class="audio-cover" style="display:grid;place-items:center;color:var(--muted)">${ICON.music}</span>`}
          <div class="audio-meta"><b>${esc(a.music.title || '原声')}</b><span>${esc(a.music.author || '音频')}</span></div>
          <audio controls preload="none" src="${esc(a.music.url)}"></audio>
          <button class="icon-btn" type="button" data-open-url="${esc(a.music.url)}" data-name="${esc(awemeFileBase(a))}-音频.mp3" title="下载音频" aria-label="下载音频">${ICON.download}</button>
        </div>` : ''}
        <div class="meta-line">
          ${Number(a.stats?.play) > 0 ? `<span>${ICON.eye} ${fmt(a.stats.play)} 播放</span>` : ''}
          <span>${ICON.comment} ${fmt(a.stats?.comment)} 评论</span>
          ${a.create_time ? `<span>${ICON.refresh} ${esc(fmtTime(a.create_time))}</span>` : ''}
          <span>${isImages ? `${ICON.image} 图文 · ${nImages} 张` : `${ICON.video} ${a.video?.qualities?.length || 0} 档画质`}</span>
          <span>ID ${esc(a.id)}</span>
        </div>
      </div>
    </article>
    <section class="comments-card" id="comments-card">
      <div class="comments-head">
        <h3>评论 <span class="count" id="comment-count">${fmt(a.stats?.comment)}</span></h3>
        <button class="text-btn" type="button" data-refresh-comments>${ICON.refresh} 刷新</button>
      </div>
      <div id="comment-list"><div class="comment-empty">正在加载评论…</div></div>
    </section>`;
  state.aweme = a;
  syncJumpDownload();
  loadComments(a.id, true);
}

async function loadAweme(id, historyValue = '', platform = '', preloaded = null) {
  // Opening a work from the account grid is a fresh parse too. Clear any
  // validation/error banner left over from the previous parse attempt.
  showError($('#parse-error'), '');
  if (historyValue) state.lastParseText = historyValue;
  state.commentsReq += 1;
  state.comments = { cursor: 0, hasMore: false, total: 0, loading: false, items: [] };
  state.replies = {};
  $('#result').innerHTML = skeletonHtml();
  syncJumpDownload();
  beginLoading();
  try {
    const a = preloaded || (platform === 'kuaishou'
      ? await api(`/api/ks/photo?id=${encodeURIComponent(id)}`)
      : await api(`/api/aweme?id=${encodeURIComponent(id)}`));
    renderAweme(a);
    saveViewCache('parse', { input: historyValue || state.lastParseText || '', aweme: a });
    if (historyValue) {
      historyAdd({
        type: 'parse',
        value: historyValue,
        label: a.author?.nickname || `${a.type === 'images' ? '图文' : '视频'} · ${a.id}`,
        sub: `${platName(a.platform)}${a.type === 'images' ? '图文' : '视频'} · ${historyShort(a.desc || a.id)}`,
      });
    }
    setTimeout(() => $('#result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    return a;
  } catch (err) {
    $('#result').innerHTML = errorCard('解析失败', err.message || '作品暂不可见', 'parse');
    syncJumpDownload();
  } finally {
    endLoading();
  }
}

async function doParse(text = null) {
  const input = $('#parse-input');
  const value = String(text ?? input.value ?? '').trim();
  if (!value) { toast('先粘贴一条抖音或快手的分享口令 / 链接', 'err'); input.focus(); return; }
  state.lastParseText = value;
  const historyValue = historyUrlFromInput(value);
  showError($('#parse-error'), '');
  const btn = $('#parse-btn');
  setButtonLoading(btn, true, '解析中…');
  beginLoading();
  $('#result').innerHTML = skeletonHtml();
  syncJumpDownload();
  try {
    // full=1 folds "解析 + 取详情" into one round trip, which removes the
    // second network hop the old flow paid on every paste.
    const parsed = await api('/api/parse?full=1', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: value }),
    });
    const platform = parsed.platform || 'douyin';
    const preloaded = parsed.data || null;
    if (parsed.type === 'video') {
      await loadAweme(parsed.id, historyValue, platform, preloaded);
    } else if (parsed.type === 'user') {
      switchView('user');
      $('#result').innerHTML = state.parseEmptyHtml || '';
      const userKey = platform === 'kuaishou' ? (parsed.url || parsed.id) : parsed.sec_uid;
      $('#user-input').value = userKey;
      await loadUser(userKey, preloaded);
    } else if (parsed.type === 'live') {
      switchView('live');
      $('#result').innerHTML = state.parseEmptyHtml || '';
      const liveKey = platform === 'kuaishou' ? (parsed.url || parsed.id) : parsed.web_rid;
      $('#live-input').value = liveKey;
      await loadLive(liveKey, preloaded);
    } else {
      throw new Error('暂不支持这种链接');
    }
  } catch (err) {
    $('#result').innerHTML = errorCard('解析失败', err.message || '链接暂不可用', 'parse');
    showError($('#parse-error'), err.message || '');
    syncJumpDownload();
  } finally {
    setButtonLoading(btn, false);
    endLoading();
  }
}

/* ================= comments ================= */

const EMOJI_MAP = {
  微笑: '🙂', 大笑: '😄', 憨笑: '😁', 看: '👀', 流泪: '😭', 笑哭: '😂',
  比心: '🫶', 赞: '👍', 鼓掌: '👏', 爱心: '❤️', 心碎: '💔', 玫瑰: '🌹',
  礼物: '🎁', 发怒: '😡', 捂脸: '🤦', 灵机一动: '💡', 戳手手: '👉👈',
  尬笑: '😅', 呲牙: '😁', 耶: '✌️', 打call: '🙌', 泣不成声: '😢',
  狗头: '🐶', 舔屏: '😋', 色: '😍', 飞吻: '😘', 抱抱: '🤗', 摸头: '🫳',
  what: '❓', 晕: '😵', 衰: '😞', 睡: '😴', 嘘: '🤫', 思考: '🤔',
  震惊: '😱', 炸弹: '💣', 骷髅: '💀', 白眼: '🙄', 酷拽: '😎', 抠鼻: '🤏',
  黑脸: '🌚', 抱紧自己: '🫂', 抱抱你: '🤗', 发呆: '😳', 惊喜: '🤩',
  星星眼: '🤩', 拜拜: '👋', 听歌: '🎧', 恸: '😭', 杀马特: '🤘',
  赞同: '👍', 躺平: '🛌', 送心: '💝', 大金牙: '😁', 绝: '🤯',
  绝望的凝视: '😑', 666: '🔥', 调皮: '😜', 吐舌: '😛', 鬼脸: '😝',
  惊讶: '😲', 疑问: '❓', 尴尬: '😅', 阴险: '😏', 坏笑: '😏', 偷笑: '🤭',
  可怜: '🥺', 委屈: '🥺', 快哭了: '😢', 抓狂: '😫', 吐血: '🤮',
  傲慢: '😤', 困: '😪', 哈欠: '🥱', 无聊: '😐', 流汗: '😓', 热: '🥵',
  冷: '🥶', 害怕: '😨', 恐惧: '😱', 幽灵: '👻', 外星人: '👽', 机器人: '🤖',
  猪: '🐷', 狗: '🐶', 猫: '🐱', 兔子: '🐰', 熊猫: '🐼', 老虎: '🐯',
  狮子: '🦁', 牛: '🐮', 猴子: '🐵', 鸡: '🐔', 企鹅: '🐧', 章鱼: '🐙',
  鱼: '🐟', 花: '🌸', 太阳: '☀️', 月亮: '🌙', 星星: '⭐', 火: '🔥',
  水: '💧', 雪: '❄️', 雨: '🌧️', 云: '☁️', 彩虹: '🌈', 音乐: '🎵',
  话筒: '🎤', 相机: '📷', 手机: '📱', 电脑: '💻', 书: '📚', 笔: '✏️',
  锁: '🔒', 钥匙: '🔑', 钱: '💰', 钻石: '💎', 皇冠: '👑', 手表: '⌚',
  药: '💊', 医院: '🏥', 车: '🚗', 飞机: '✈️', 房子: '🏠', 树: '🌳',
  草: '🌿', 叶子: '🍃', 苹果: '🍎', 西瓜: '🍉', 草莓: '🍓', 葡萄: '🍇',
  香蕉: '🍌', 桃子: '🍑', 柠檬: '🍋', 米饭: '🍚', 面条: '🍜', 汉堡: '🍔',
  披萨: '🍕', 炸鸡: '🍗', 糖: '🍬', 巧克力: '🍫', 啤酒: '🍺', 茶: '🍵',
  奶: '🥛', 蛋糕: '🎂', 花束: '💐', 气球: '🎈', 彩带: '🎉', 电影: '🎬',
  游戏: '🎮', 足球: '⚽', 篮球: '🏀', 乒乓: '🏓', 健身: '🏋️', 跑步: '🏃',
};

function richText(value) {
  return esc(value).replace(/\[([^\[\]]{1,16})\]/g, (whole, name) => {
    const emoji = EMOJI_MAP[name];
    return emoji
      ? `<span class="c-emoji" role="img" title="${esc(whole)}" aria-label="${esc(name)}">${emoji}</span>`
      : whole;
  });
}

function commentMediaHtml(c) {
  const bits = [];
  if (c.sticker?.url) {
    bits.push(`<button class="c-sticker-btn" type="button" data-lightbox="${esc(c.sticker.url)}" aria-label="查看表情包">
      <img class="c-sticker" src="${esc(c.sticker.url)}" alt="表情包" loading="lazy" referrerpolicy="no-referrer">
    </button>`);
  }
  if (c.images?.length) {
    bits.push(`<div class="c-image-grid" data-count="${c.images.length}">${c.images.map((img) => `
      <button class="c-image-btn" type="button" data-lightbox="${esc(img.url)}" aria-label="查看评论图片">
        <img src="${esc(img.thumb || img.url)}" alt="评论图片" loading="lazy" referrerpolicy="no-referrer">
      </button>`).join('')}</div>`);
  }
  return bits.length ? `<div class="c-media">${bits.join('')}</div>` : '';
}


function commentHtml(c) {
  const hasReplies = (c.reply_total || 0) > 0;
  return `<div class="comment" data-cid="${esc(c.id)}">
    ${avatarTag(c.user?.avatar, c.user?.nickname, 's34')}
    <div class="c-body">
      <div class="c-name">${esc(c.user?.nickname || `${platName(state.aweme?.platform)}用户`)}${c.is_author ? '<span class="author-tag">作者</span>' : ''}</div>
      ${c.text ? `<p class="c-text">${richText(c.text)}</p>` : ''}
      ${commentMediaHtml(c)}
      <div class="c-meta">
        <span>${esc(fmtTime(c.create_time))}</span>
        ${c.ip_label ? `<span>${esc(c.ip_label)}</span>` : ''}
        <span>${ICON.heart} ${fmt(c.likes)}</span>
      </div>
      ${hasReplies ? `<div class="c-actions"><button class="c-reply-btn" type="button" data-load-replies data-cid="${esc(c.id)}" data-total="${c.reply_total}">展开 ${fmt(c.reply_total)} 条回复</button></div>` : ''}
      <div class="replies" data-replies-for="${esc(c.id)}" hidden></div>
    </div>
  </div>`;
}

function renderComments() {
  const list = $('#comment-list');
  if (!list) return;
  const c = state.comments;
  const count = $('#comment-count');
  if (count) count.textContent = fmt(c.total || state.aweme?.stats?.comment || 0);
  if (!c.items.length) {
    list.innerHTML = `<div class="comment-empty">${c.loading ? '正在加载评论…' : '还没有评论，或评论暂不可见'}</div>`;
    return;
  }
  list.innerHTML = c.items.map(commentHtml).join('') + `
    <div class="load-more">
      ${c.hasMore
        ? `<button class="btn ghost small" type="button" data-load-more-comments>${ICON.refresh} 加载更多评论</button>`
        : `<span class="muted" style="font-size:11px">已加载全部评论</span>`}
    </div>`;
  // restore already loaded replies after a re-render
  for (const [cid, r] of Object.entries(state.replies)) {
    if (r.items?.length) renderReplies(cid);
  }
}

async function loadComments(id, reset = false, { fresh = false } = {}) {
  if (state.comments.loading) return;
  if (!reset && !state.comments.hasMore) return;
  const cursor = reset ? 0 : state.comments.cursor;
  const req = ++state.commentsReq;
  state.comments.loading = true;
  try {
    const ks = state.aweme?.platform === 'kuaishou';
    const data = ks
      ? await api(`/api/ks/comments?id=${encodeURIComponent(id)}&cursor=${encodeURIComponent(cursor || '')}`)
      : await api(`/api/comments?id=${encodeURIComponent(id)}&cursor=${cursor}&count=20${fresh ? '&fresh=1' : ''}`);
    // A slower request for a previously opened work must not overwrite the
    // comments of the work that is on screen now.
    if (req !== state.commentsReq || state.aweme?.id !== id) return;
    if (reset) state.comments.items = [];
    state.comments.items.push(...(data.comments || []));
    state.comments.cursor = data.cursor || 0;
    state.comments.hasMore = !!data.has_more;
    state.comments.total = Math.max(state.comments.total || 0, data.total || 0, state.aweme?.stats?.comment || 0);
    renderComments();
  } catch (err) {
    if (req !== state.commentsReq || state.aweme?.id !== id) return;
    const list = $('#comment-list');
    if (list && !state.comments.items.length) list.innerHTML = `<div class="comment-empty">评论加载失败：${esc(err.message)}</div>`;
    toast(`评论加载失败：${err.message}`, 'err');
  } finally {
    if (req === state.commentsReq) state.comments.loading = false;
  }
}

/** Re-poll the room so the viewer counter stays honest without restarting the player. */
async function refreshKsLive() {
  const key = state.lastLiveRid;
  if (!key || state.live?.platform !== 'kuaishou') return;
  try {
    const room = await api(`/api/ks/live?id=${encodeURIComponent(key)}&fresh=1`);
    state.live = { ...state.live, ...room };
    const online = $('#live-online');
    if (online) online.textContent = room.online_str || fmt(room.online);
    const likes = $('#live-likes');
    if (likes) likes.textContent = fmt(room.like_count);
    const badge = document.querySelector('.live-badge');
    if (badge && !room.is_live) {
      badge.classList.add('ended');
      badge.innerHTML = '<span class="dot"></span>已结束';
    }
  } catch { /* transient poll failure is not worth a toast */ }
}

function replyHtml(c) {
  return `<div class="reply">
    ${avatarTag(c.user?.avatar, c.user?.nickname, 's34')}
    <div class="c-body">
      <div class="c-name">${esc(c.user?.nickname || `${platName(state.aweme?.platform)}用户`)}${c.is_author ? '<span class="author-tag">作者</span>' : ''}</div>
      ${c.text ? `<p class="c-text">${richText(c.text)}</p>` : ''}
      ${commentMediaHtml(c)}
      <div class="c-meta"><span>${esc(fmtTime(c.create_time))}</span>${c.ip_label ? `<span>${esc(c.ip_label)}</span>` : ''}<span>${ICON.heart} ${fmt(c.likes)}</span></div>
    </div>
  </div>`;
}

function renderReplies(cid) {
  const box = document.querySelector(`[data-replies-for="${cid}"]`);
  if (!box) return;
  const r = state.replies[cid];
  if (!r) return;
  box.hidden = false;
  box.innerHTML = r.items.map(replyHtml).join('') + `
    <div class="load-more">${r.hasMore
      ? `<button class="text-btn" type="button" data-load-more-replies data-cid="${cid}">加载更多回复</button>`
      : ''}</div>`;
  const btn = document.querySelector(`[data-load-replies][data-cid="${cid}"]`);
  if (btn) btn.textContent = `收起 ${fmt(r.total || r.items.length)} 条回复`;
}

async function loadReplies(cid, reset = false) {
  const id = state.aweme?.id;
  if (!id) return;
  // Kuaishou pages replies through the same comment endpoint; the first page
  // usually ships with the root comment already, so seed it before fetching.
  if (state.aweme?.platform === 'kuaishou') {
    const root = (state.comments.items || []).find((c) => String(c.id) === String(cid));
    const inline = root?.sub_comments || [];
    const total = root?.reply_total || inline.length;
    if (reset || !state.replies[cid]) {
      state.replies[cid] = { items: inline.slice(), cursor: '', hasMore: total > inline.length, loading: false, total };
      renderReplies(cid);
      if (!state.replies[cid].hasMore) return;
    }
    const r = state.replies[cid];
    if (!r.hasMore || r.loading) { renderReplies(cid); return; }
    r.loading = true;
    try {
      const data = await api(`/api/ks/replies?id=${encodeURIComponent(id)}&comment_id=${encodeURIComponent(cid)}&cursor=${encodeURIComponent(r.cursor || '')}`);
      r.items.push(...(data.comments || []));
      r.cursor = data.cursor || '';
      r.hasMore = !!data.has_more;
      r.total = Math.max(r.total || 0, data.total || 0);
      renderReplies(cid);
    } catch (err) {
      toast(`回复加载失败：${err.message}`, 'err');
    } finally {
      r.loading = false;
    }
    return;
  }
  const old = state.replies[cid];
  if (!reset && (!old || old.loading || !old.hasMore)) return;
  const r = reset ? { items: [], cursor: 0, hasMore: true, loading: false, total: 0 } : old;
  state.replies[cid] = r;
  r.loading = true;
  try {
    const data = await api(`/api/replies?id=${encodeURIComponent(id)}&comment_id=${encodeURIComponent(cid)}&cursor=${r.cursor || 0}&count=10`);
    if (state.aweme?.id !== id) return;
    r.items.push(...(data.comments || []));
    r.cursor = data.cursor || 0;
    r.hasMore = !!data.has_more;
    r.total = Math.max(r.total || 0, data.total || r.items.length);
    renderReplies(cid);
  } catch (err) {
    if (state.aweme?.id === id) toast(`回复加载失败：${err.message}`, 'err');
  } finally {
    r.loading = false;
  }
}

/* ================= user / posts ================= */
function userSkeleton() {
  return `<div class="skeleton-card" style="grid-template-columns:auto 1fr">
    <div class="sk" style="width:72px;height:72px;border-radius:50%"></div>
    <div><div class="sk sk-line w40"></div><div class="sk sk-line w60"></div><div class="sk sk-line w80" style="margin-top:14px"></div><div class="sk sk-line w40"></div></div>
  </div><div class="loading-note"><span class="loading-dot"></span>正在查询账号与作品…</div>`;
}

function renderProfile(u) {
  const isKs = u.platform === 'kuaishou';
  const live = u.live_status === 1 && (u.web_rid || u.room_id);
  $('#user-result').innerHTML = `
    <div class="profile-card">
      ${avatarTag(u.avatar, u.nickname, 's72')}
      <div class="p-info">
        <div class="p-name-row">
          <h2>${esc(u.nickname || `${platName(u.platform)}用户`)} <span class="plat-tag ${isKs ? 'ks' : 'dy'}">${platName(u.platform)}</span></h2>
          ${live ? `<span class="author-live"><span class="dot"></span>直播中</span>` : ''}
        </div>
        <div class="p-unique">${u.unique_id ? `${platName(u.platform)}号 ${esc(u.unique_id)}` : (u.eid ? `ID ${esc(u.eid)}` : `sec_uid ${esc((u.sec_uid || '').slice(0, 18))}`)}${isKs && u.eid ? ` · ID ${esc(u.eid)}` : ''}${u.short_id && u.short_id !== '0' ? ` · 短 ID ${esc(u.short_id)}` : ''}</div>
        ${(() => {
          const sign = String(u.signature || '').trim();
          if (!sign) return '';
          const longSign = sign.length > 60;
          return `<p class="p-sign${longSign ? ' clamp' : ''}">${esc(sign)}</p>${longSign ? `<button class="p-sign-toggle" type="button" data-toggle-sign aria-expanded="false">展开签名</button>` : ''}`;
        })()}
        <div class="p-stats">
          ${(isKs && !u.aweme_count)
            ? '<div class="p-stat-note">粉丝、关注与作品数由快手 App 内展示，游客页不下发</div>'
            : `<div class="p-stat"><b>${fmt(u.aweme_count)}</b><span>作品</span></div>`}
          ${(!isKs || u.follower_count) ? `<div class="p-stat"><b>${fmt(u.follower_count)}</b><span>粉丝</span></div>` : ''}
          ${!isKs
            ? `<div class="p-stat"><b>${fmt(u.total_favorited)}</b><span>获赞</span></div>`
            : (u.following_count ? `<div class="p-stat"><b>${fmt(u.following_count)}</b><span>关注</span></div>` : '')}
        </div>
      </div>
      ${live && u.web_rid && !isKs ? `<button class="btn primary p-live-btn" type="button" data-go-live="${esc(u.web_rid)}">${ICON.play} 进入直播间</button>` : ''}
    </div>
    <div class="posts-toolbar">
      <div class="seg" role="tablist" aria-label="作品筛选">
        <button class="active" type="button" data-filter="all" aria-pressed="true">全部</button>
        <button type="button" data-filter="video" aria-pressed="false">视频</button>
        <button type="button" data-filter="images" aria-pressed="false">图文</button>
      </div>
      <div class="toolbar-right">
        <button class="text-btn" type="button" data-select-all>${ICON.check} 全选</button>
        <button class="text-btn" type="button" data-refresh-posts>${ICON.refresh} 刷新</button>
      </div>
    </div>
    <div id="posts-grid" class="posts-grid"></div>
    <div id="posts-more" class="load-more"></div>
    <div id="batch-bar"></div>`;
  renderPosts();
}

function postCardHtml(p) {
  const on = state.selected.has(p.id);
  const isImages = p.type === 'images';
  const n = p.images?.length || 0;
  return `<article class="post-card" data-open-post="${esc(p.id)}" tabindex="0" role="button" aria-label="${esc(p.desc || '作品')}">
    <img src="${esc(p.cover?.url || p.images?.[0]?.url || '')}" alt="${esc(p.desc || '作品封面')}" loading="lazy" decoding="async" referrerpolicy="no-referrer" data-fallback="${FALLBACK_COVER}">
    <div class="pc-shade"></div>
    <button class="pc-check ${on ? 'on' : ''}" type="button" data-select-post="${esc(p.id)}" aria-label="选择作品" aria-pressed="${on}">${ICON.check}</button>
    <span class="pc-badge">${isImages ? `${ICON.image} ${n ? `${n} 图` : '图文'}` : '视频'}</span>
    <div class="pc-info">
      <div class="pc-desc">${esc(p.desc || '无描述')}</div>
      <div class="pc-stats"><span>${ICON.heart} ${fmt(p.stats?.digg)}</span><span>${ICON.comment} ${fmt(p.stats?.comment)}</span>${Number(p.stats?.play) > 0 ? `<span>${ICON.eye} ${fmt(p.stats.play)}</span>` : ''}</div>
    </div>
    ${!isImages && p.duration ? `<span class="pc-duration">${esc(fmtDuration(p.duration))}</span>` : ''}
  </article>`;
}

function filteredPosts() {
  if (state.postsFilter === 'video') return state.posts.filter((p) => p.type === 'video');
  if (state.postsFilter === 'images') return state.posts.filter((p) => p.type === 'images');
  return state.posts;
}

function renderPosts() {
  const grid = $('#posts-grid');
  if (!grid) return;
  const list = filteredPosts();
  grid.innerHTML = list.length
    ? list.map(postCardHtml).join('')
    : `<div class="comment-empty" style="grid-column:1/-1">${state.posts.length ? '没有符合筛选的作品' : '正在加载作品…'}</div>`;
  const more = $('#posts-more');
  if (more) {
    more.innerHTML = state.postsHasMore
      ? `<button class="btn ghost small" type="button" data-load-more-posts>${ICON.refresh} 加载更多作品</button>`
      : (state.posts.length ? `<span class="muted" style="font-size:11px">已加载全部作品</span>` : '');
  }
  updateBatchBar();
}

function updatePostCheck(id) {
  const card = document.querySelector(`[data-open-post="${id}"]`);
  const btn = card?.querySelector(`[data-select-post="${id}"]`);
  if (!btn) return;
  const on = state.selected.has(id);
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
}

function updateBatchBar() {
  const bar = $('#batch-bar');
  if (!bar) return;
  const n = state.selected.size;
  if (!n) { bar.innerHTML = ''; return; }
  bar.innerHTML = `<div class="batch-bar">
    <div class="b-count">已选 <span>${n}</span> 个作品</div>
    <div class="b-actions">
      <button class="btn ghost small" type="button" data-batch-clear>清空</button>
      <button class="btn ghost small" type="button" data-batch-export>导出清单</button>
      <button class="btn primary small" type="button" data-batch-links>${ICON.link} 获取直链</button>
    </div>
  </div>`;
}

async function loadUser(q, preloadedUser = null) {
  state.userQuery = q;
  state.user = null;
  state.posts = [];
  state.postsCursor = 0;
  state.postsHasMore = false;
  state.postsFilter = 'all';
  state.selected.clear();
  $('#user-result').innerHTML = userSkeleton();
  showError($('#user-error'), '');
  const btn = $('#user-btn');
  setButtonLoading(btn, true, '查询中…');
  beginLoading();
  const platform = detectPlatform(q);
  try {
    if (platform === 'kuaishou') {
      const data = preloadedUser || await api(`/api/ks/user?q=${encodeURIComponent(q)}`);
      state.user = data.user;
      state.posts = data.posts || [];
      state.postsCursor = 0;
      state.postsHasMore = false;
      const userValue = String(q || '').trim();
      historyAdd({
        type: 'user',
        value: userValue,
        label: data.user.nickname || userValue,
        sub: data.user.unique_id ? `快手号 ${data.user.unique_id}` : '快手账号',
      });
      renderProfile(data.user);
      renderPosts();
      saveViewCache('user', { query: userValue, user: data.user, posts: state.posts, cursor: 0, hasMore: false });
      return;
    }
    const data = await api(`/api/user?q=${encodeURIComponent(q)}`);
    state.user = data.user;
    const userValue = String(q || '').trim();
    historyAdd({
      type: 'user',
      value: userValue,
      label: data.user.nickname || userValue,
      sub: data.user.unique_id ? `${platName(data.user.platform)}号 ${data.user.unique_id}` : `${platName(data.user.platform)}账号`,
    });
    renderProfile(data.user);
    saveViewCache('user', { query: userValue, user: data.user, posts: state.posts, cursor: 0, hasMore: false });
    await loadPosts(data.user.sec_uid, true);
  } catch (err) {
    $('#user-result').innerHTML = errorCard('查询失败', err.message || '没有找到这个账号', 'user');
    showError($('#user-error'), err.message || '');
  } finally {
    setButtonLoading(btn, false);
    endLoading();
  }
}

async function loadPosts(secUid, reset = false, { fresh = false } = {}) {
  if (!secUid) return;
  if (!reset && state.postsLoading) return;
  const cursor = reset ? 0 : state.postsCursor;
  const req = ++state.postsReq;
  state.postsLoading = true;
  beginLoading();
  try {
    const data = await api(`/api/user/posts?sec_uid=${encodeURIComponent(secUid)}&cursor=${cursor}&count=18${fresh ? '&fresh=1' : ''}`);
    if (req !== state.postsReq || state.user?.sec_uid !== secUid) return;
    if (reset) {
      state.posts = [];
      state.selected.clear();
    }
    const added = data.posts || [];
    state.posts.push(...added);
    state.postsCursor = data.cursor || 0;
    state.postsHasMore = !!data.has_more && added.length > 0;
    renderPosts();
    if (state.user) {
      saveViewCache('user', {
        query: state.userQuery,
        user: state.user,
        posts: state.posts,
        cursor: state.postsCursor,
        hasMore: state.postsHasMore,
      });
    }
  } catch (err) {
    if (req !== state.postsReq || state.user?.sec_uid !== secUid) return;
    const grid = $('#posts-grid');
    if (grid && !state.posts.length) grid.innerHTML = `<div class="comment-empty" style="grid-column:1/-1">作品加载失败：${esc(err.message)}</div>`;
    toast(`作品加载失败：${err.message}`, 'err');
  } finally {
    if (req === state.postsReq) state.postsLoading = false;
    endLoading();
  }
}

function bestVideoUrl(a) {
  const qs = (a.video?.qualities || []).filter((q) => !q.watermark);
  return qs[0]?.url || a.video?.default_url || '';
}

async function buildBatchLinks() {
  const ids = [...state.selected];
  if (!ids.length) return;
  if (ids.length > 50) { toast('一次最多 50 个作品', 'err'); return; }
  openModal(`<h2 class="modal-title">正在获取 ${ids.length} 个作品的直链…</h2><p class="modal-sub">并发请求${platName(state.user?.platform)}接口，请稍候。</p><div class="sk sk-line w80"></div><div class="sk sk-line w60"></div><div class="sk sk-line w40"></div>`);
  const results = [];
  let cursor = 0;
  const worker = async () => {
    while (cursor < ids.length) {
      const idx = cursor++;
      const id = ids[idx];
      try {
        const a = state.user?.platform === 'kuaishou'
          ? await api(`/api/ks/photo?id=${encodeURIComponent(id)}`)
          : await api(`/api/aweme?id=${encodeURIComponent(id)}`);
        const urls = a.type === 'images'
          ? (a.images || []).map((x) => x.url).filter(Boolean)
          : [bestVideoUrl(a)].filter(Boolean);
        results[idx] = { id, desc: a.desc || a.id, type: a.type, urls, cover: a.cover?.url || '' };
      } catch (err) {
        results[idx] = { id, desc: `作品 ${id}`, type: 'error', urls: [], error: err.message };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
  state.batchLinks = results.filter(Boolean);
  renderBatchModal();
}

function renderBatchModal() {
  const rows = state.batchLinks || [];
  const okRows = rows.filter((r) => r.urls.length);
  $('#modal-body').innerHTML = `
    <h2 class="modal-title">批量直链 · ${okRows.length} 个作品</h2>
    <p class="modal-sub">全部直连平台 CDN。浏览器可能拦截连续弹窗，可先复制链接到下载工具。</p>
    <div class="modal-list">
      ${rows.map((r, i) => `<div class="modal-item">
        <div class="mi-title">${esc((r.desc || '').slice(0, 36))}<div class="mi-sub">${r.type === 'images' ? `图文 · ${r.urls.length} 张` : r.type === 'video' ? '视频 · 最高画质' : `失败：${esc(r.error || '')}`}</div></div>
        <button class="btn ghost small" type="button" data-open-batch="${i}" ${r.urls.length ? '' : 'disabled'}>打开</button>
        <button class="btn ghost small" type="button" data-copy-batch="${i}" ${r.urls.length ? '' : 'disabled'}>${ICON.copy} 复制</button>
      </div>`).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn primary" type="button" data-batch-open-all ${okRows.length ? '' : 'disabled'}>${ICON.play} 逐个打开</button>
      <button class="btn ghost" type="button" data-batch-copy-all ${okRows.length ? '' : 'disabled'}>${ICON.copy} 复制全部链接</button>
      <button class="btn ghost" type="button" data-batch-export-modal ${okRows.length ? '' : 'disabled'}>${ICON.download} 下载 .txt 清单</button>
    </div>`;
}

function batchText() {
  return (state.batchLinks || []).filter((r) => r.urls.length)
    .map((r) => `${(r.desc || '').replace(/\s+/g, ' ')}\t${r.urls.join(' ')}`).join('\n');
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('清单已下载', 'ok');
}

/* ================= live ================= */
function liveSkeleton() {
  return `<div class="skeleton-card" style="grid-template-columns:1fr .8fr">
    <div class="sk sk-video"></div>
    <div><div class="sk sk-line w80"></div><div class="sk sk-line w40"></div><div class="sk sk-line w60" style="margin-top:16px"></div><div class="sk sk-line w80"></div></div>
  </div><div class="loading-note"><span class="loading-dot"></span>正在连接直播间…</div>`;
}

function streamChips(room) {
  return room.streams.map((s) => `<button class="stream-chip ${s.quality === state.liveQuality ? 'active' : ''}" type="button" data-stream-quality="${esc(s.quality)}">${esc(s.label || s.quality)}</button>`).join('');
}

function renderLive(room) {
  state.live = room;
  const live = room.is_live;
  const danmakuOff = room.danmaku === false;
  const first = room.streams[0]?.quality || '';
  state.liveQuality = room.streams.some((s) => s.quality === room.default_resolution)
    ? room.default_resolution : first;
  const active = room.streams.find((s) => s.quality === state.liveQuality) || room.streams[0] || {};
  $('#live-result').innerHTML = `
    <div class="live-room-card">
      <img class="lr-cover" src="${esc(room.cover || room.owner?.avatar || FALLBACK_LIVE)}" alt="${esc(room.title || '直播间封面')}" loading="lazy" referrerpolicy="no-referrer" data-fallback="${esc(room.owner?.avatar || FALLBACK_LIVE)}">
      <div class="lr-info">
        <div class="lr-title-row">
          <h2>${esc(room.title || `${platName(room.platform)}直播间`)}</h2>
          <span class="live-badge ${live ? '' : 'ended'}"><span class="dot"></span>${live ? '直播中' : '已结束'}</span>
        </div>
        <p class="lr-sub">${esc(room.owner?.nickname || '主播')} · 房间 ${esc(room.web_rid)}</p>
        <div class="lr-stats">
          <span>在线 <b id="live-online">${esc(room.online_str || (live ? fmt(room.online) : '—'))}</b></span>
          ${room.like_count ? `<span>点赞 <b id="live-likes">${fmt(room.like_count)}</b></span>` : ''}
          <span>画质 <b>${esc(active.label || '—')}</b></span>
          ${room.platform === 'kuaishou' ? '<button class="text-btn" type="button" data-refresh-live>刷新状态</button>' : ''}
        </div>
      </div>
    </div>
    <div class="live-grid">
      <div class="player-card">
        <div class="player-wrap ${live && active.hls ? '' : 'no-stream'}">
          <video id="live-video" ${live && active.hls ? 'controls' : ''} playsinline preload="none" ${room.cover || room.owner?.avatar ? `poster="${esc(room.cover || room.owner.avatar)}"` : ''} referrerpolicy="no-referrer"></video>
          <div class="player-overlay" id="player-overlay">
            ${live && active.hls
              ? `<button class="play-big" type="button" data-play-live aria-label="播放直播">${ICON.play}</button>`
              : `<span style="color:#fff;font-size:13px;text-align:center;padding:0 16px">${live ? '该直播间暂无可用 HLS 直链，可在下方复制 FLV 链接用播放器打开' : '直播已结束'}</span>`}
          </div>
          <div class="player-top-badges">
            <span class="pill">${live ? '直播中' : '已结束'}</span>
            ${active.label ? `<span class="pill" id="player-quality-label">${esc(active.label)}</span>` : ''}
          </div>
        </div>
        ${room.streams.length ? `<div class="stream-strip">
          <span class="label">画质</span>
          ${streamChips(room)}
          ${active.hls ? `<button class="text-btn" type="button" data-copy-stream style="margin-left:auto">${ICON.copy} 复制直链</button>` : ''}
        </div>` : ''}
      </div>
      <div class="danmaku-card">
        <div class="danmaku-head">
          <h3>${danmakuOff ? '弹幕' : '实时弹幕'}</h3>
          <span class="dm-status" id="dm-status"><span class="dot ${danmakuOff ? 'warn' : ''}"></span><span>${danmakuOff ? '暂不支持' : '连接中'}</span></span>
        </div>
        <div class="dm-tabs" ${danmakuOff ? 'hidden' : ''}>
          <button class="dm-tab active" type="button" data-dm-filter="all">全部</button>
          <button class="dm-tab" type="button" data-dm-filter="chat">聊天</button>
          <button class="dm-tab" type="button" data-dm-filter="gift">礼物</button>
          <button class="dm-tab" type="button" data-dm-filter="enter">进场</button>
        </div>
        <div class="dm-list" id="dm-list"><div class="dm-empty${danmakuOff ? ' dm-off' : ''}">${danmakuOff
          ? '<b>快手弹幕暂未开放</b><span>弹幕要先向快手取令牌，游客请求固定返回 result:2 不下发，没有令牌进房会被服务端断开。画面、在线人数与画质不受影响。</span>'
          : (live ? '正在连接弹幕…' : '直播已结束')}</div></div>
        ${danmakuOff ? '' : '<div class="dm-foot"><span class="dot"></span>游客模式 · 仅观看，不发送弹幕</div>'}
      </div>
    </div>`;
  state.liveMessages = [];
  state.liveCursor = '';
  state.liveExt = '';
  state.liveFilter = 'all';
  startDanmaku(room);
  const video = $('#live-video');
  if (video) {
    video.addEventListener('playing', () => $('#player-overlay')?.classList.add('hidden'));
    video.addEventListener('pause', () => {
      if (state.view === 'live') $('#player-overlay')?.classList.remove('hidden');
    });
    video.addEventListener('emptied', () => $('#player-overlay')?.classList.remove('hidden'));
  }
}

async function loadLive(q, preloadedRoom = null) {
  let input = String(q || '').trim();
  if (!input) { toast('请输入直播间链接或 ID', 'err'); return; }
  state.live = null;
  stopDanmaku();
  stopLivePlayback();
  $('#live-result').innerHTML = liveSkeleton();
  showError($('#live-error'), '');
  const btn = $('#live-btn');
  setButtonLoading(btn, true, '连接中…');
  beginLoading();
  let rid = '';
  let key = input;
  let platform = detectPlatform(input)
    // A bare Kuaishou room id carries no domain; the session map still knows it.
    || (state.ksLiveUrls?.[input] ? 'kuaishou' : '');
  try {
    // Accept a bare URL as well as the whole share text from the app
    // ("...正在直播... https://v.douyin.com/xxxx/ ..."). Let the server extract it.
    if (/https?:\/\//i.test(input) && !preloadedRoom) {
      const parsed = await api('/api/parse', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: input }),
      });
      platform = parsed.platform || 'douyin';
      if (platform === 'kuaishou') {
        if (parsed.type !== 'live') throw new Error('这不是快手直播间链接');
        key = parsed.url || parsed.id;
      } else {
        if (parsed.type !== 'live') throw new Error('这不是直播间链接');
        key = parsed.web_rid;
      }
    }
    if (platform === 'kuaishou') {
      // Kuaishou keeps the App share query in the URL; remember the pairing so
      // a short room id in the input still resolves for this session.
      state.ksLiveUrls = state.ksLiveUrls || {};
      if (/^https?:/i.test(key)) state.ksLiveUrls[String(key.match(/\/fw\/live\/([A-Za-z0-9_.-]+)/)?.[1] || '')] = key;
      else key = state.ksLiveUrls[key] || key;
      state.lastLiveRid = key;
      $('#live-input').value = key;
      historyAdd({ type: 'live', value: key, label: '快手直播间', sub: '解析中…' });
      const ksRoom = preloadedRoom || await api(`/api/ks/live?id=${encodeURIComponent(key)}`);
      if (ksRoom.web_rid) {
        state.ksLiveUrls = state.ksLiveUrls || {};
        state.ksLiveUrls[ksRoom.web_rid] = key;
        // Keep the map tiny: a session only ever revisits the last few rooms.
        const keys = Object.keys(state.ksLiveUrls);
        if (keys.length > 20) keys.slice(0, keys.length - 20).forEach((old) => { delete state.ksLiveUrls[old]; });
        // Show the room id in the box; the signed URL stays in state.
        $('#live-input').value = ksRoom.web_rid;
      }
      renderLive(ksRoom);
      historyUpdate('live', key, {
        label: ksRoom.title || '快手直播间',
        sub: ksRoom.is_live ? '直播中' : '直播已结束',
      });
      saveViewCache('live', { rid: key, room: ksRoom });
      return;
    }
    rid = String(key).replace(/\D/g, '');
    if (!/^\d{5,}$/.test(rid)) throw new Error('直播间 ID 不正确');
    state.lastLiveRid = rid;
    $('#live-input').value = rid;
    historyAdd({ type: 'live', value: rid, label: `直播间 ${rid}`, sub: '解析中…' });
    const room = await api(`/api/live?rid=${encodeURIComponent(rid)}`);
    renderLive(room);
    historyUpdate('live', rid, {
      label: room.title || `直播间 ${rid}`,
      sub: room.is_live ? '直播中' : '直播已结束',
    });
    saveViewCache('live', { rid, room });
  } catch (err) {
    if (rid) historyUpdate('live', rid, { sub: '解析失败' });
    $('#live-result').innerHTML = errorCard('直播间解析失败', err.message || '直播间可能已下播', 'live');
    showError($('#live-error'), err.message || '');
  } finally {
    setButtonLoading(btn, false);
    endLoading();
  }
}

// 这个文件是 immutable 缓存一年，所以它有自己的版本常量：只有替换 hls.min.js
// 时才需要 +1，不用跟着站点版本漂（否则每次发版都让播直播的人重下 1 MB）。
const HLS_ASSET_VERSION = '1';
let hlsPromise = null;
function loadHls() {
  if (window.Hls) return Promise.resolve(window.Hls);
  if (hlsPromise) return hlsPromise;
  hlsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `/assets/hls.min.js?v=${HLS_ASSET_VERSION}`;
    s.async = true;
    const fail = () => { hlsPromise = null; reject(new Error('播放器加载失败')); };
    s.onload = () => {
      if (window.Hls) resolve(window.Hls);
      else fail();
    };
    s.onerror = fail;
    document.head.appendChild(s);
  });
  return hlsPromise;
}

async function startPlayer(quality) {
  const room = state.live;
  if (!room) return;
  const stream = room.streams.find((s) => s.quality === quality) || room.streams[0];
  if (!stream) { toast('没有可用的直播直链', 'err'); return; }
  state.liveQuality = stream.quality;
  for (const btn of $$('[data-stream-quality]')) btn.classList.toggle('active', btn.dataset.streamQuality === stream.quality);
  const label = $('#player-quality-label');
  if (label) label.textContent = stream.label || stream.quality;
  const video = $('#live-video');
  if (!video) return;
  if (state.hls) { state.hls.destroy(); state.hls = null; }
  $('#player-overlay')?.classList.remove('hidden');
  if (!stream.hls) {
    toast('该画质没有 HLS 直链，请复制 FLV 链接用播放器打开', 'err');
    return;
  }
  if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = stream.hls;
  } else {
    try {
      const Hls = await loadHls();
      const hls = new Hls({ enableWorker: true, lowLatencyMode: true, backBufferLength: 30, maxBufferLength: 30 });
      state.hls = hls;
      hls.loadSource(stream.hls);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          toast('直播流加载失败，请切换画质或复制直链', 'err');
          $('#player-overlay')?.classList.remove('hidden');
        }
      });
    } catch (err) {
      toast(err.message || '播放器加载失败，可复制直链观看', 'err');
      $('#player-overlay')?.classList.remove('hidden');
    }
  }
  video.play().catch(() => {});
}

function stopDanmaku() {
  if (state.liveTimer) clearTimeout(state.liveTimer);
  state.liveTimer = null;
  state.livePaused = true;
}

function stopLivePlayback() {
  if (state.hls) {
    try { state.hls.destroy(); } catch { /* already detached */ }
    state.hls = null;
  }
  const video = $('#live-video');
  if (video) {
    try { video.pause(); } catch { /* ignore */ }
    video.removeAttribute('src');
    try { video.load(); } catch { /* ignore */ }
  }
  if (state.live?.is_live) $('#player-overlay')?.classList.remove('hidden');
}

function setDmStatus(text, kind = 'ok') {
  const el = $('#dm-status');
  if (!el) return;
  el.innerHTML = `<span class="dot ${kind === 'ok' ? '' : 'warn'}"></span><span>${esc(text)}</span>`;
}

function liveMessageHtml(m) {
  const cls = m.type === 'chat' ? '' : m.type;
  const time = m.time ? (m.time > 1e12 ? new Date(m.time) : new Date(m.time * 1000)) : new Date();
  const clock = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
  let body = '';
  if (m.type === 'chat') body = `<span class="u">${esc(m.user)}</span>：${esc(m.text)}`;
  else if (m.type === 'gift') body = `<span class="u">${esc(m.user)}</span> 送出 <span class="gift">${esc(m.gift)}</span> ×${fmt(m.count)}`;
  else if (m.type === 'enter') body = `<span class="u">${esc(m.user)}</span> 来了`;
  else if (m.type === 'like') body = `<span class="u">${esc(m.user)}</span> 点赞 ×${fmt(m.count)}`;
  else if (m.type === 'notice') body = esc(m.text);
  else if (m.type === 'control') body = esc(m.text);
  else if (m.type === 'social') body = `<span class="u">${esc(m.user)}</span> 分享了直播间`;
  else return '';
  return `<div class="dm-msg ${cls}">${body}<span class="dm-time">${clock}</span></div>`;
}

function dmFilterMatch(m) {
  if (state.liveFilter === 'all') return ['chat', 'gift', 'enter', 'like', 'notice', 'control', 'social'].includes(m.type);
  if (state.liveFilter === 'chat') return m.type === 'chat';
  if (state.liveFilter === 'gift') return m.type === 'gift';
  if (state.liveFilter === 'enter') return m.type === 'enter' || m.type === 'like';
  return true;
}

function appendLiveMessages(msgs) {
  const list = $('#dm-list');
  if (!list) return;
  const empty = list.querySelector('.dm-empty');
  if (empty) empty.remove();
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 50;
  for (const m of msgs) {
    if (m.type === 'stats') {
      if (m.online || m.total) {
        const el = $('#live-online');
        if (el) el.textContent = m.online || fmt(m.total);
      }
      continue;
    }
    if (m.type === 'viewers') {
      if (m.total_str) {
        const el = $('#live-online');
        if (el) el.textContent = m.total_str;
      }
      continue;
    }
    state.liveMessages.push(m);
    if (state.liveMessages.length > 220) state.liveMessages = state.liveMessages.slice(-200);
    if (!dmFilterMatch(m)) continue;
    const html = liveMessageHtml(m);
    if (!html) continue;
    list.insertAdjacentHTML('beforeend', html);
    while (list.children.length > 220) list.removeChild(list.firstElementChild);
  }
  if (atBottom || list.children.length <= 2) list.scrollTop = list.scrollHeight;
}

function renderDanmakuList() {
  const list = $('#dm-list');
  if (!list) return;
  const msgs = state.liveMessages.filter(dmFilterMatch);
  list.innerHTML = msgs.length
    ? msgs.map(liveMessageHtml).join('')
    : `<div class="dm-empty">${state.live?.is_live ? '还没有弹幕，稍等片刻…' : '直播已结束'}</div>`;
  list.scrollTop = list.scrollHeight;
}

async function pollLive() {
  if (!state.live || state.view !== 'live') { scheduleLive(2500); return; }
  if (document.hidden) { setDmStatus('已暂停（后台）', 'warn'); return; }
  try {
    const room = state.live;
    const data = await api(`/api/live/messages?rid=${encodeURIComponent(room.web_rid)}&room_id=${encodeURIComponent(room.room_id)}&cursor=${encodeURIComponent(state.liveCursor || '')}&internal_ext=${encodeURIComponent(state.liveExt || '')}`);
    state.liveCursor = data.cursor || '';
    state.liveExt = data.internal_ext || '';
    state.liveErrors = 0;
    setDmStatus('实时连接');
    if (data.messages?.length) appendLiveMessages(data.messages);
    scheduleLive(2500);
  } catch (err) {
    state.liveErrors += 1;
    setDmStatus(`重连中（${state.liveErrors}）`, 'warn');
    scheduleLive(Math.min(12000, 2200 * state.liveErrors));
  }
}

function scheduleLive(ms) {
  if (state.liveTimer) clearTimeout(state.liveTimer);
  state.liveTimer = setTimeout(pollLive, ms);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (state.liveTimer) { clearTimeout(state.liveTimer); state.liveTimer = null; }
    return;
  }
  if (state.view === 'live' && state.live?.is_live && !state.liveTimer) scheduleLive(300);
});

function startDanmaku(room) {
  stopDanmaku();
  state.livePaused = false;
  state.liveErrors = 0;
  if (room.danmaku === false) { setDmStatus('暂不支持', 'warn'); return; }
  if (!room.is_live) { setDmStatus('已结束', 'warn'); return; }
  setDmStatus('连接中', 'warn');
  scheduleLive(500);
}

/* ================= modal / lightbox ================= */
let modalLastFocus = null;
function openModal(html) {
  const modal = $('#modal');
  if (!modalLastFocus) modalLastFocus = document.activeElement;
  $('#modal-body').innerHTML = html;
  modal.hidden = false;
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => modal.querySelector('.modal-close')?.focus());
}
function closeModal() {
  const modal = $('#modal');
  if (!modal || modal.hidden) { state.historyModalType = ''; return; }
  modal.hidden = true;
  $('#modal-body').innerHTML = '';
  state.historyModalType = '';
  document.body.classList.remove('modal-open');
  if (modalLastFocus?.isConnected) modalLastFocus.focus();
  modalLastFocus = null;
}
let lightboxLastFocus = null;
function openLightbox(url, videoUrl = '', videoId = '') {
  lightboxLastFocus = document.activeElement;
  const hasLive = Boolean(videoId || videoUrl);
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.dataset.closeLightbox = '1';
  let showVideo = hasLive;
  const playerSrc = livePlayUrl(videoId, videoUrl);
  const stageHtml = () => (showVideo
    ? `<video class="lb-media" src="${esc(playerSrc)}" poster="${esc(url)}" controls autoplay loop playsinline referrerpolicy="no-referrer"></video>`
    : `<img class="lb-media" src="${esc(url)}" alt="预览" referrerpolicy="no-referrer">`);
  box.innerHTML = `<button class="lb-close" type="button" data-close-lightbox aria-label="关闭">${ICON.close}</button>
    <div class="lb-stage">${stageHtml()}</div>
    ${hasLive ? `<div class="lb-bar">
      <button class="btn ghost" type="button" data-lb-mode>${showVideo ? '查看原图' : '播放实况'}</button>
      <button class="btn primary" type="button" data-lb-save>${ICON.download} 下载实况 MP4</button>
      <button class="btn primary gif-btn" type="button" data-lb-gif>${ICON.image} 转 GIF 动图</button>
    </div>` : ''}
    <div class="lb-hint">${hasLive ? '实况照片 · 点空白处或 Esc 关闭' : '点击任意处关闭 · 长按图片保存'}</div>`;
  const stage = box.querySelector('.lb-stage');
  stage.addEventListener('click', (ev) => ev.stopPropagation());
  const bar = box.querySelector('.lb-bar');
  if (bar) {
    bar.addEventListener('click', (ev) => ev.stopPropagation());
    bar.querySelector('[data-lb-mode]').addEventListener('click', () => {
      showVideo = !showVideo;
      stage.innerHTML = stageHtml();
      bar.querySelector('[data-lb-mode]').textContent = showVideo ? '查看原图' : '播放实况';
    });
    bar.querySelector('[data-lb-save]').addEventListener('click', (ev) => {
      const idx = Math.max(0, (state.aweme?.images || []).findIndex((x) => x?.url === url && (x?.video_url === videoUrl || x?.video_id === videoId)));
      const item = (state.aweme?.images || [])[idx] || {};
      const vid = item.video_id || videoId;
      const name = livePhotoFileName(awemeFileBase(state.aweme), idx);
      if (vid) {
        downloadMedia('', name, ev.currentTarget, { resolve: () => resolveLiveClipUrl(vid, item.video_url) });
      } else {
        openDirect(videoUrl, name, ev.currentTarget);
      }
    });
    bar.querySelector('[data-lb-gif]').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const idx = Math.max(0, (state.aweme?.images || []).findIndex((x) => x?.url === url && (x?.video_url === videoUrl || x?.video_id === videoId)));
      const vid = (state.aweme?.images || [])[idx]?.video_id || videoId;
      const h264Urls = (state.aweme?.images || [])[idx]?.video_h264_urls || [];
      downloadLiveGif(videoUrl, livePhotoGifFileName(awemeFileBase(state.aweme), idx), ev.currentTarget, vid, h264Urls);
    });
  }
  document.body.appendChild(box);
  document.body.classList.add('modal-open');
  requestAnimationFrame(() => {
    box.classList.add('show');
    box.querySelector('.lb-close')?.focus();
  });
}
function closeLightbox() {
  const boxes = $$('.lightbox');
  if (!boxes.length) return;
  for (const lb of boxes) {
    lb.classList.remove('show');
    setTimeout(() => lb.remove(), 180);
  }
  if ($('#modal')?.hidden) document.body.classList.remove('modal-open');
  if (lightboxLastFocus?.isConnected) lightboxLastFocus.focus();
  lightboxLastFocus = null;
}
function closeAllMenus() {
  for (const m of $$('.menu.open')) m.classList.remove('open');
}

function showImageList(urls, title = '图片直链') {
  state.imageList = urls;
  const base = awemeFileBase(state.aweme);
  const liveCount = (state.aweme?.images || []).filter(hasLiveClip).length;
  openModal(`
    <h2 class="modal-title">${esc(title)} · ${urls.length} 张</h2>
    <p class="modal-sub">${liveCount ? `这里是静态封面图；要下载动态效果，请点下方「打包实况视频 ZIP」或在图片上点实况视频按钮。` : '逐张下载会经过本机浏览器；批量下载若被拦截，请逐张点击，或改用「打包下载 ZIP」。'}</p>
    <div class="modal-list image-list">
      ${urls.map((u, i) => `<div class="modal-item">
        <img src="${esc(u)}" alt="第 ${i + 1} 张" loading="lazy" referrerpolicy="no-referrer" data-fallback="${FALLBACK_COVER}">
        <div class="mi-title">第 ${i + 1} 张</div>
        <button class="btn ghost small" type="button" data-download-url="${esc(u)}" data-name="${esc(imageFileName(base, u, i))}">${ICON.download} 下载</button>
        <button class="btn ghost small" type="button" data-copy-url="${esc(u)}">${ICON.copy}</button>
      </div>`).join('')}
    </div>
    <div class="modal-actions">
      <button class="btn primary" type="button" data-download-image-list>${ICON.download} 打包静态图 ZIP</button>
      ${liveCount ? `<button class="btn primary live-btn" type="button" data-download-all-live>${ICON.video} 打包实况视频 ZIP（${liveCount}）</button>
      <button class="btn ghost gif-btn" type="button" data-download-all-gif>转动态 GIF 打包 ZIP（${liveCount}）</button>` : ''}
      <button class="btn ghost" type="button" data-copy-image-list>${ICON.copy} 复制全部链接</button>
    </div>`);
}

/* ================= events ================= */
function bindInputs() {
  $('#parse-btn')?.addEventListener('click', () => doParse());
  $('#clear-btn')?.addEventListener('click', () => {
    const input = $('#parse-input');
    input.value = '';
    input.focus();
    state.aweme = null;
    state.comments = { cursor: 0, hasMore: false, total: 0, loading: false, items: [] };
    dropViewCache('parse');
    $('#result').innerHTML = state.parseEmptyHtml || '';
    showError($('#parse-error'), '');
    syncJumpDownload();
  });
  $('#paste-btn')?.addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) { toast('剪贴板是空的', 'err'); return; }
      $('#parse-input').value = text;
      toast('已粘贴，点击解析', 'ok');
    } catch {
      toast('浏览器不允许读取剪贴板，请手动粘贴', 'err');
      $('#parse-input').focus();
    }
  });
  // 三个输入框统一成「Enter 就解析」：这是个粘贴框，几乎没人在这里手打多行；
  // 真要换行用 Shift+Enter，Ctrl/⌘+Enter 也保留。
  $('#parse-input')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    if (e.shiftKey) return;
    e.preventDefault();
    doParse();
  });
  $('#user-btn')?.addEventListener('click', () => {
    const q = $('#user-input').value.trim();
    if (!q) { toast('输入抖音号，或粘贴快手主页链接', 'err'); return; }
    loadUser(q);
  });
  $('#user-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#user-btn')?.click(); } });
  $('#live-btn')?.addEventListener('click', () => {
    const q = $('#live-input').value.trim();
    if (!q) { toast('输入直播间链接或 ID', 'err'); return; }
    loadLive(q);
  });
  $('#live-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#live-btn')?.click(); } });
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('.dropdown')) closeAllMenus();
});

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-select-post],[data-open-post],[data-download-quality],[data-open-url],[data-live-mp4],[data-download-url],[data-download-image-list],[data-copy-url],[data-menu-toggle],[data-load-replies],[data-load-more-replies],[data-load-more-comments],[data-refresh-comments],[data-retry-parse],[data-retry-user],[data-retry-live],[data-select-all],[data-filter],[data-refresh-posts],[data-load-more-posts],[data-batch-clear],[data-batch-links],[data-batch-export],[data-open-batch],[data-copy-batch],[data-batch-open-all],[data-batch-copy-all],[data-batch-export-modal],[data-go-live],[data-play-live],[data-stream-quality],[data-copy-stream],[data-dm-filter],[data-close-modal],[data-close-lightbox],[data-lightbox],[data-example],[data-user-example],[data-live-example],[data-history-open],[data-history-all],[data-history-clear],[data-history-remove],[data-history-clear-modal],[data-open-all-images],[data-download-all-zip],[data-download-all-live],[data-download-all-gif],[data-download-gif],[data-jump-download],[data-toggle-sign],[data-open-cover],[data-open-audio],[data-copy-image-list]');
  if (!el) return;
  const ds = el.dataset;
  const has = (k) => ds[k] !== undefined;

  if (ds.selectPost) {
    e.preventDefault(); e.stopPropagation();
    if (state.selected.has(ds.selectPost)) state.selected.delete(ds.selectPost); else state.selected.add(ds.selectPost);
    updatePostCheck(ds.selectPost);
    updateBatchBar();
    return;
  }
  if (ds.openPost) {
    const id = ds.openPost;
    const post = (state.posts || []).find((p) => p.id === id);
    const platform = post?.platform || state.user?.platform || 'douyin';
    switchView('parse');
    const url = platform === 'kuaishou'
      ? `https://www.kuaishou.com/short-video/${id}`
      : `https://www.douyin.com/video/${id}`;
    $('#parse-input').value = url;
    state.lastParseText = url;
    loadAweme(id, url, platform);
    return;
  }
  if (has('menuToggle')) {
    e.stopPropagation();
    const menu = el.parentElement.querySelector('[data-menu]');
    const isOpen = menu?.classList.contains('open');
    closeAllMenus();
    if (!isOpen) menu?.classList.add('open');
    return;
  }
  if (has('downloadQuality')) {
    closeAllMenus();
    const a = state.aweme;
    const vid = ds.vid || a?.video?.video_id || '';
    const ratio = ds.ratio || '1080p';
    const name = ds.name || `${awemeFileBase(a)}-${ratio}.mp4`;
    if (!vid) { toast('缺少视频参数，请重新解析后再试', 'err'); return; }
    downloadMedia('', name, el, {
      label: ds.label || ratio,
      stage: '解析视频直链…',
      resolve: async () => {
        const got = await api(`/api/video-url?vid=${encodeURIComponent(vid)}&ratio=${encodeURIComponent(ratio)}`);
        if (!got?.url) throw new Error('没有拿到视频直链');
        return got.url;
      },
    });
    return;
  }
  if (ds.openUrl) { closeAllMenus(); openDirect(ds.openUrl, ds.name || '', el); return; }
  if (ds.downloadUrl) { closeAllMenus(); openDirect(ds.downloadUrl, ds.name || '', el); return; }
  if (ds.copyUrl) { closeAllMenus(); copyText(ds.copyUrl); return; }
  if (has('toggleSign')) {
    const sign = document.querySelector('.profile-card .p-sign');
    if (sign) {
      const collapsed = sign.classList.toggle('clamp');
      el.textContent = collapsed ? '展开签名' : '收起签名';
      el.setAttribute('aria-expanded', String(!collapsed));
    }
    return;
  }
  if (has('openCover')) {
    const a = state.aweme;
    openDirect(a?.cover?.url || '', `${awemeFileBase(a)}-封面.jpg`, el);
    return;
  }
  if (has('openAudio')) {
    const a = state.aweme;
    openDirect(a?.music?.url || '', `${awemeFileBase(a)}-音频.mp3`, el);
    return;
  }
  if (has('openAllImages')) {
    const urls = (state.aweme?.images || []).map((x) => x.url).filter(Boolean);
    if (urls.length === 1) openDirect(urls[0], imageFileName(awemeFileBase(state.aweme), urls[0], 0), el);
    else if (urls.length) showImageList(urls, '下载全部图片');
    return;
  }
  if (has('downloadAllZip')) {
    const urls = (state.aweme?.images || []).map((x) => x.url).filter(Boolean);
    if (urls.length) downloadMany(urls, awemeFileBase(state.aweme), el);
    return;
  }
  if (ds.liveMp4 !== undefined) {
    const item = (state.aweme?.images || [])[Number(ds.liveMp4)];
    if (!hasLiveClip(item)) { toast('这张图片没有实况动态片段', 'err'); return; }
    const idx = Number(ds.liveMp4);
    if (item.video_id) {
      downloadMedia('', ds.name || livePhotoFileName(awemeFileBase(state.aweme), idx), el, {
        resolve: () => resolveLiveClipUrl(item.video_id, item.video_url),
      });
    } else openDirect(item.video_url, ds.name || livePhotoFileName(awemeFileBase(state.aweme), idx), el);
    return;
  }
  if (has('downloadAllLive')) {
    const base = awemeFileBase(state.aweme);
    const items = (state.aweme?.images || [])
      .map((x, i) => (hasLiveClip(x) ? { url: x.video_url || '', videoId: x.video_id || '', name: livePhotoFileName(base, i) } : null))
      .filter(Boolean);
    if (items.length) downloadMany(items, `${base}-实况`, el);
    else toast('这组图文没有实况动态片段', 'err');
    return;
  }
  if (has('downloadImageList')) { downloadMany(state.imageList || [], awemeFileBase(state.aweme), el); return; }
  if (has('downloadGif')) {
    const liveIdx = ds.liveIndex !== undefined ? (state.aweme?.images || [])[Number(ds.liveIndex)] : null;
    const vid = liveIdx?.video_id || '';
    downloadLiveGif(ds.downloadGif || liveIdx?.video_url || '', ds.name || 'live-photo.gif', el, vid, liveIdx?.video_h264_urls || []);
    return;
  }
  if (has('downloadAllGif')) {
    const items = liveGifItems(state.aweme);
    if (items.length) downloadLiveGifMany(items, `${awemeFileBase(state.aweme)}-动态GIF`, el);
    else toast('这组图文没有实况动态片段', 'err');
    return;
  }
  if (has('jumpDownload')) {
    const row = $('.result-card .action-row');
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row.classList.remove('is-flash');
    // 重启动画需要一次 reflow，否则连续点击不会再闪。
    void row.offsetWidth;
    row.classList.add('is-flash');
    setTimeout(() => row.classList.remove('is-flash'), 1700);
    return;
  }
  if (ds.lightbox) { openLightbox(ds.lightbox, ds.videoUrl || '', ds.videoId || ''); return; }
  if (has('loadReplies')) {
    const cid = ds.cid;
    const box = document.querySelector(`[data-replies-for="${cid}"]`);
    const r = state.replies[cid];
    if (box && !box.hidden && r?.items?.length) {
      box.hidden = true;
      el.textContent = `展开 ${fmt(r.total || r.items.length)} 条回复`;
      return;
    }
    if (r?.items?.length) { box.hidden = false; renderReplies(cid); }
    else loadReplies(cid, true);
    return;
  }
  if (has('loadMoreReplies')) { loadReplies(ds.cid, false); return; }
  if (has('refreshLive')) { refreshKsLive(); return; }
  if (has('loadMoreComments')) { loadComments(state.aweme?.id, false); return; }
  if (has('refreshComments')) { loadComments(state.aweme?.id, true, { fresh: true }); return; }
  if (has('retryParse')) { doParse(state.lastParseText); return; }
  if (has('retryUser')) { loadUser(state.userQuery); return; }
  if (has('retryLive')) { loadLive(state.lastLiveRid); return; }
  if (has('selectAll')) {
    const list = filteredPosts();
    const allOn = list.every((p) => state.selected.has(p.id));
    for (const p of list) { if (allOn) state.selected.delete(p.id); else state.selected.add(p.id); }
    renderPosts();
    return;
  }
  if (ds.filter) {
    state.postsFilter = ds.filter;
    for (const b of $$('[data-filter]')) {
      const on = b.dataset.filter === ds.filter;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    renderPosts();
    return;
  }
  if (has('refreshPosts')) {
    if (state.user?.platform === 'kuaishou') { loadUser(state.userQuery); return; }
    const sec = state.user?.sec_uid;
    if (sec) loadPosts(sec, true, { fresh: true });
    return;
  }
  if (has('loadMorePosts')) {
    const sec = state.user?.sec_uid;
    if (sec) loadPosts(sec, false);
    return;
  }
  if (has('batchClear')) { state.selected.clear(); renderPosts(); return; }
  if (has('batchLinks')) { buildBatchLinks(); return; }
  if (has('batchExport')) {
    try {
      await buildBatchLinks();
      if (state.batchLinks?.length) downloadText('douyin-links.txt', batchText());
    } catch (err) {
      toast(err.message || '批量链接生成失败', 'err');
    }
    return;
  }
  if (ds.openBatch !== undefined) {
    const r = state.batchLinks?.[Number(ds.openBatch)];
    if (r?.urls?.length) {
      let i = 0;
      const next = () => { if (i < r.urls.length) { window.open(r.urls[i++], '_blank', 'noopener,noreferrer'); setTimeout(next, 700); } };
      next();
    }
    return;
  }
  if (ds.copyBatch !== undefined) {
    const r = state.batchLinks?.[Number(ds.copyBatch)];
    if (r?.urls?.length) copyText(r.urls.join('\n'));
    return;
  }
  if (has('batchOpenAll')) {
    const all = (state.batchLinks || []).flatMap((r) => r.urls);
    let i = 0;
    const next = () => { if (i < all.length) { window.open(all[i++], '_blank', 'noopener,noreferrer'); setTimeout(next, 800); } };
    next();
    toast(`正在逐个打开 ${all.length} 个直链，请允许弹窗`, 'ok');
    return;
  }
  if (has('batchCopyAll')) { copyText(batchText()); return; }
  if (has('batchExportModal')) { downloadText('douyin-links.txt', batchText()); return; }
  if (ds.goLive) {
    switchView('live');
    $('#live-input').value = ds.goLive;
    loadLive(ds.goLive);
    return;
  }
  if (has('playLive')) {
    startPlayer(state.liveQuality);
    return;
  }
  if (ds.streamQuality) {
    startPlayer(ds.streamQuality);
    return;
  }
  if (has('copyStream')) {
    const s = state.live?.streams.find((x) => x.quality === state.liveQuality);
    if (s) copyText(s.hls || s.flv || '');
    return;
  }
  if (ds.dmFilter) {
    state.liveFilter = ds.dmFilter;
    for (const b of $$('[data-dm-filter]')) b.classList.toggle('active', b.dataset.dmFilter === ds.dmFilter);
    renderDanmakuList();
    return;
  }
  if (has('closeModal')) { closeModal(); return; }
  if (has('closeLightbox')) { closeLightbox(); return; }
  if (ds.historyOpen) {
    const item = historyFind(ds.historyOpen);
    if (!item) return;
    closeModal();
    if (item.type === 'parse') { switchView('parse'); $('#parse-input').value = item.value; doParse(item.value); }
    else if (item.type === 'user') { switchView('user'); $('#user-input').value = item.value; loadUser(item.value); }
    else if (item.type === 'live') { switchView('live'); $('#live-input').value = item.value; loadLive(item.value); }
    return;
  }
  if (ds.historyAll) { openHistoryModal(ds.historyAll); return; }
  if (ds.historyClear) { historyClear(ds.historyClear); return; }
  if (ds.historyRemove) { historyRemove(ds.historyRemove); return; }
  if (ds.historyClearModal) { historyClear(ds.historyClearModal); return; }
  if (ds.example) { switchView('parse'); $('#parse-input').value = ds.example; doParse(ds.example); return; }
  if (ds.userExample) { switchView('user'); $('#user-input').value = ds.userExample; loadUser(ds.userExample); return; }
  if (ds.liveExample) { switchView('live'); $('#live-input').value = ds.liveExample; loadLive(ds.liveExample); return; }
  if (has('copyImageList')) { copyText((state.imageList || []).join('\n')); return; }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeLightbox(); closeModal(); closeAllMenus(); return; }
  if (e.key !== 'Tab') return;
  const modal = $('#modal');
  if (!modal || modal.hidden) return;
  const items = [...modal.querySelectorAll('button:not([disabled]), a[href], input, textarea, select, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
    e.preventDefault(); last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault(); first.focus();
  }
});

function init() {
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || img.dataset.failed) return;
    img.dataset.failed = '1';
    if (img.dataset.fallback) img.src = img.dataset.fallback;
    else img.style.visibility = 'hidden';
  }, true);
  try { state.parseEmptyHtml = $('#parse-empty')?.outerHTML || ''; } catch { state.parseEmptyHtml = ''; }
  syncTopbarHeight();
  initShell();
  bindInputs();
  loadSiteConfig();
  bindHot();
  const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1500));
  idle(() => prefetchHot());
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', { persist: false });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
