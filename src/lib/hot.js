/**
 * 热榜归一化（平台无关）。
 *
 * 各平台数据层只负责把原始列表取回来，字段映射、排序、兜底全部收在这里，
 * 前端只认 items[] 这一种形状。加小红书 / B 站时只加一个采集函数。
 */

/** 抖音 label 枚举：1 新、2 热、3 爆、5 沸；未知值一律留空，不猜。 */
const HOT_LABELS = { 1: '新', 2: '热', 3: '爆', 5: '沸' };

const num = (v) => (typeof v === 'number' ? v : Number(v) || 0);
const str = (v) => (typeof v === 'string' ? v : '');

const firstCover = (cover) => {
  const list = Array.isArray(cover?.url_list) ? cover.url_list : [];
  return str(list[0]);
};

/** 榜单条目的原站落地页；没有 sentence_id 时退回热点首页。 */
function landingUrl(platform, raw) {
  const id = str(raw.sentence_id);
  if (platform === 'douyin') return id ? `https://www.douyin.com/hot/${encodeURIComponent(id)}` : 'https://www.douyin.com/hot';
  return '';
}

/**
 * @param {'douyin'} platform
 * @param {any[]} rawList 上游 word_list
 * @param {{ activeTime?: number, limit?: number }} opts
 */
export function normalizeHotList(platform, rawList, { activeTime = 0, limit = 50 } = {}) {
  const items = [];
  (Array.isArray(rawList) ? rawList : []).forEach((raw, index) => {
    const title = str(raw?.word || raw?.title).trim();
    if (!title) return;
    items.push({
      // position 会重复（要闻置顶与榜单首条可能都写 1），也可能给 0 表示置顶；
      // 先按 position 稳定排序，再按下标发名次，保证前端看到 1..N 连续。
      pos: raw?.position === 0 || raw?.position ? num(raw.position) : index + 1 + 1000,
      title,
      hot_value: num(raw.hot_value),
      hot_label: HOT_LABELS[num(raw.label)] || '',
      cover: firstCover(raw.word_cover),
      url: landingUrl(platform, raw),
      stats: { videos: num(raw.video_count), discuss: num(raw.discuss_video_count) },
      meta: { id: str(raw.sentence_id), group_id: str(raw.group_id) },
    });
  });
  // 上游偶发 position 乱序，排一次保证「1..N 连续」这条验收标准稳定成立。
  items.sort((a, b) => a.pos - b.pos);
  return {
    platform,
    board: 'hot_search',
    updated_at: num(activeTime),
    items: items.slice(0, limit).map((item, i) => {
      const { pos, ...rest } = item;
      return { rank: i + 1, ...rest, meta: { ...rest.meta, position: pos } };
    }),
  };
}