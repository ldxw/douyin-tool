# 热榜（抖音 / 快手）设计方案

> 适用范围：小黄鸭工具站（Cloudflare Worker + 静态前端，游客态，零登录）。
> 目标：新增「平台热榜」——热门话题 / 热门作品榜，**不含直播间榜单**。
> 文档状态：抖音部分已实现（v1.5.0），快手部分仍是设计。

---

## 1. 可行性结论（先看这张表）

| 平台 | 数据源 | 游客可用 | 需签名 | 纯 CF 可行 | 备注 |
| --- | --- | --- | --- | --- | --- |
| 抖音 | `GET /aweme/v1/web/hot/search/list/` | ✅ | 可选（带上更稳） | ✅ | 实测 49 条，字段完整；站点已有 `signedGet()` + `abogus` |
| 抖音 | `GET iesdouyin.com/web/api/v2/hotsearch/billboard/word/` | ✅ | 否 | ✅ | 兜底源，只有 `word` + `hot_value`，无 `sentence_id` / 封面 |
| 快手 | 官方热榜 GraphQL（`visionHotRank` 一类） | ❌ | **必须** `__NS_hxfalcon` | ❌ | 参考库 `KuaiShou-Spider` 未收录该查询；web 端是 SPA 壳 |
| 快手 | `/rest/wd/*` 未签名兜底 | ❌ | — | ❌ | `/hot/rank`、`/brilliant/rank`、`/topic/hot` 等全部 404 |
| 快手 | `live_api/home/list`（直播列表） | ✅ | 否 | ✅ | 是**直播间榜**，本需求明确排除 |

结论：**抖音热榜今天就能做，快手热榜当前无游客路径**。快手要做得先解决签名，见第 8 节。

---

## 2. 产品形态：不做第四个输入框，做第四个 Tab

现有前端是一个输入框自动识别「作品 / 账号 / 直播」。热榜不是输入型功能——用户没有东西可粘贴，所以：

- 顶部 Tab 从 3 个变 4 个：`作品解析 / 账号作品 / 直播 / 热榜`。
- 进入「热榜」视图后，输入框**收起**（`hidden`），原地换成一条工具条：平台分段控件 + 更新时间 + 刷新按钮。
- 切回其它 Tab 时输入框恢复、自动聚焦，逻辑不变（`setTab()` 里已有 `hidden` 切换的先例，改动很小）。
- 热榜条目点击**跳原站**，不试图在站内解析——热榜是「话题词」，拿不到可解析的作品 ID。这是本方案最重要的一条克制：不做“点热榜 → 编造一个作品解析”的假链路。

---

## 3. 数据模型（两平台同构）

```js
// GET /api/hot?platform=douyin
{
  platform: 'douyin',
  board: 'hot_search',        // hot_search | hot_video（后续）
  updated_at: 1797288254,     // 上游数据时间（秒）
  fetched_at: 1797288301,     // Worker 抓取时间（秒）
  stale: false,               // true = 上游失败，返回的是上一次快照
  items: [
    {
      rank: 1,
      title: '甘肃会宁救援持续进行中',
      hot_value: 12042598,
      hot_label: '',          // 爆 / 热 / 新 / 沸（取上游 label，缺省空）
      cover: 'https://p3-sign.douyinpic.com/...',   // 可能为空
      url: 'https://www.douyin.com/hot/2805243',    // 原站落地页
      stats: { videos: 11, discuss: 1 },
      meta: { id: '2805243', group_id: '7718314774215955731' }
    }
  ]
}
```

字段映射（抖音 `word_list[]` → 上面的 `items[]`）：

| 目标 | 来源 |
| --- | --- |
| `rank` | `position`（缺失时按数组下标 +1） |
| `title` | `word` |
| `hot_value` | `hot_value` |
| `cover` | `word_cover.url_list[0]` |
| `url` | `https://www.douyin.com/hot/${sentence_id}` |
| `stats.videos` | `video_count` |
| `stats.discuss` | `discuss_video_count` |
| `meta.id` | `sentence_id` |

`hot_label` 从 `label`（数字枚举）映射，映射表放常量，未知值一律空字符串，不猜。

---

## 4. 后端设计

### 4.1 数据层 `src/lib/douyin.js`

```js
const HOT_LABEL = { 1: '新', 2: '热', 3: '爆', 5: '沸' };

export async function getHotSearch(limit = 50) {
  // 1) 主源：站点现成的签名请求通道，abogus 已经在 signedGet 里处理
  const json = await signedGet('/aweme/v1/web/hot/search/list/', {
    params: { device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web', detail_list: '1' },
    timeout: 8000,
  });
  const words = json?.data?.word_list || json?.word_list || [];
  if (!words.length) throw new Error('HOT_EMPTY');
  return normalizeHot('douyin', words, json?.data?.active_time, limit);
}

// 2) 兜底源：老版 billboard 接口，字段少但长期稳定
export async function getHotSearchFallback(limit = 50) { ... }
```

要点：

- **复用 `signedGet`**，不新写一套请求/重试/种子逻辑；该函数已有超时、重试、`did` cookie 管理与 abogus 签名。
- 归一化函数 `normalizeHot(platform, list, activeTime, limit)` 放在 `src/lib/hot.js`（新文件，平台无关，便于以后加小红书 / B 站），两个平台的数据层只负责“取原始列表”。
- 主源失败（`HOT_EMPTY`、非 200、JSON 异常）→ 自动切兜底源，兜底也失败才抛错。

### 4.2 路由 `src/index.js`

```js
if (path === '/api/hot') {
  if (method !== 'GET') return err(405, 'METHOD_NOT_ALLOWED');
  const platform = url.searchParams.get('platform') || 'douyin';
  if (platform !== 'douyin') return err(400, 'PLATFORM_NOT_READY', '快手热榜还在接入');
  const fresh = url.searchParams.get('fresh') === '1';
  const data = await readThrough(ctx, 'hot:douyin:v1', 300, () => getHotSearch(), fresh);
  return json(data, { 'cache-control': 'public, max-age=120, s-maxage=300' });
}
```

- **TTL 300s**：热榜本身分钟级更新，5 分钟足够；比作品详情（600s）短、比评论（300s）一致。
- **`s-maxage=300`** 让 CF 边缘直接吃缓存，回源只在缓存过期后发生，Worker CPU 与上游请求都省。
- `fresh=1` 只给前端「手动刷新」按钮用，且**限流**：同一 IP 60s 内只允许一次 `fresh=1`（复用现有 rate limit 结构；若没有则用 Cache API 打一个 `hot:fresh:<ip>` 60s 标记）。
- 失败降级：`readThrough` 抛错时，读取长 TTL 快照 `hot:douyin:last`（1 天），命中则返回 `stale: true`，前端显示「网络抖动，展示 x 分钟前的榜单」。两份都空才 502。

### 4.3 预热（可选但推荐）

`wrangler.toml` 加 `[triggers] crons = ["*/5 * * * *"]`，`scheduled()` 里只做一件事：`ctx.waitUntil(getHotSearch())` 写入同一缓存键。

收益：用户请求永远命中缓存（p95 从 300–800ms 降到 20ms 内），且上游压力恒定。免费版 cron 每天 10 万次额度，5 分钟一次一天 288 次，忽略不计。

### 4.4 安全与合规

- 只读、游客态、不代理媒体字节（封面图直接给 CDN 直链，不在 Worker 里转发）。
- `platform` 白名单硬编码；所有上游响应走归一化，**不透传原始 JSON**（防止夹带无关字段）。
- 输出里不含任何用户标识（热榜是公共数据）。

---

## 5. 前端设计

### 5.1 结构

```
#view-hot
├── .hot-bar            平台分段控件 + 更新时间 + 刷新
├── .hot-list           榜单容器（role="list"）
│   └── .hot-item ×N    .hot-no / .hot-main / .hot-heat / .hot-go
└── .hot-foot           数据来源说明 + "榜单来自平台公开接口"
```

复用现有 Tab 骨架：`<button class="tab" data-tab="hot">热榜</button>` + `<section id="view-hot">`，`setTab()` 里加一条分支即可；`VIEW_TITLES` 增加 `hot: '平台热榜'`。

### 5.2 渲染函数（`public/app.js`）

```js
async function loadHot({ fresh = false, platform = state.hotPlatform } = {}) {
  renderHotSkeleton();                       // 8 行骨架，避免布局跳动
  const data = await api(`/api/hot?platform=${platform}${fresh ? '&fresh=1' : ''}`);
  state.hot = data;
  renderHot();
}

function renderHot() { /* 只做 DOM 拼接，状态全在 state.hot */ }
```

- 首次进入 Tab 才请求（懒加载），不做首页预请求——热榜不是首屏内容，别拖慢 LCP。
- 结果写一份到 `sessionStorage`（`hot:douyin`，10 分钟），切 Tab 来回不重复请求。
- 刷新按钮：`disabled` + 转圈 1.5s，期间忽略重复点击。

### 5.3 UI 线框

桌面（≥720px）：

```
┌──────────────────────────────────────────────────────────────┐
│  [ 抖音热榜 ]  [ 快手热榜 · 即将开放 ]     更新于 06:45  ⟳   │
├──────────────────────────────────────────────────────────────┤
│  1  甘肃会宁救援持续进行中            1204.3万   爆      →   │
│  2  全国多地迎来今冬最强降雪           986.1万           →   │
│  3  这届年轻人的早餐有多敷衍           742.8万   热      →   │
│  4  考研倒计时10天                     658.4万           →   │
│ …                                                            │
└──────────────────────────────────────────────────────────────┘
```

移动（<720px）：热度值下移到标题第二行，序号列固定 28px，标题两行截断。

样式约定（沿用现有 CSS 变量）：

- `.hot-no`：`font-variant-numeric: tabular-nums`；1–3 名用主题色渐变圆形徽章（金/银/铜由 `--rank-1/2/3` 三个变量控制，暗色模式各给一套）。
- `.hot-item`：`display: grid; grid-template-columns: 28px 1fr auto auto;`，行高 52px，`border-bottom: 1px solid var(--line)`，hover 背景 `--bg-hover`，`:focus-visible` 有描边（键盘可达）。
- `.hot-heat`：`color: var(--muted)`，`font-size: 13px`，用 `万/亿` 缩写；`<10000` 显示原值。
- `.hot-item[data-top="1"] .hot-main` 加 `font-weight: 600`。
- 骨架：`.hot-item.sk` 三块灰条，`animation: pulse 1.2s infinite`。

### 5.4 交互

| 行为 | 结果 |
| --- | --- |
| 点整行 | 新标签打开原站热榜落地页（`rel="noopener noreferrer"`） |
| 行尾「⧉」按钮 | 复制关键词到剪贴板，toast「已复制，去抖音搜一下」 |
| 刷新 | 带 `fresh=1`，5 分钟内被限流则 toast「刚刷新过，稍后再试」 |
| 上游失败但命中快照 | 顶部黄条 `stale`：「上游限流，这是 06:40 的榜单」，不弹错误 toast |
| 快手 Tab | 按钮可点，显示空态文案 + 「为什么要登录才能拿快手热榜」的可展开说明（把限制讲清楚，而不是灰掉不给点） |

### 5.5 无障碍与性能

- `.hot-list` 用 `role="list"`，行 `role="listitem"`，整行是 `<a>` 而不是 div 加 onclick。
- 49 行 DOM 很轻，不做虚拟滚动；但给容器加 `content-visibility: auto` 兜底。
- 图片（`word_cover`）只在有值时才渲染 32×32 缩略图，`loading="lazy"`；默认不渲染图，避免一屏 49 个外链图片拖慢首屏。

---

## 6. SEO / 增长（P1）

- 独立落地页 `/hot`（静态 HTML，`title=抖音热榜 · 实时热点话题 | 小黄鸭工具站`），Tab 视图与落地页共用同一渲染函数。
- JSON-LD `ItemList` + `position` + `name`，`dateModified` 取 `updated_at`。
- 页面底部交叉链接到「抖音作品解析 / 快手解析」，把热榜流量导回主功能。
- 注意：站点 `robots.txt` 被 Cloudflare 托管规则覆盖的问题仍未闭环（见 README），落地页收益要等这个问题解决才体现。

---

## 7. 快手热榜：三条路，成本递增

| 方案 | 做法 | 工作量 | 风险 |
| --- | --- | --- | --- |
| A. 移植 falcon 到 JS | 把 `KuaiShou-Spider/utils/sign/falcon_pure.py`（577 行纯算法：BLAKE + ChaCha + XOR 常量表，无 WebView 依赖）翻成 JS，Worker 里给 `/rest/v/*` 榜单接口签名 | 2–3 天 | 中高：快手换 bundle 就要重推，且要先逆出热榜接口名与相位 |
| B. sidecar | 一台小 VPS 跑 Python 签名 + 抓取，Worker 反代 JSON | 1 天（含运维） | 低技术风险，但引入 CF 之外的依赖与月成本 5–10 元 |
| C. 换指标 | 不做热榜，做「快手热门直播」——`live_api/home/list` 已验证游客可用（48 个房间、在线人数、FLV 直链） | 0.5 天 | 无；但这是直播榜，需你确认是否接受 |

建议：**先按 A 做可行性验证（只验签名能否跑通热榜接口，不做全量）**，跑不通再退 B；C 可以作为同期的小功能并行上，不冲突。

---

## 8. 里程碑与验收

| 版本 | 内容 | 验收 |
| --- | --- | --- |
| 1.5.0 | 抖音热榜 API + 热榜 Tab（骨架 / stale / 复制关键词 / 限流刷新） | `npm run test:e2e` 增 3 项：`/api/hot` 返回 ≥20 条且 rank 连续、非法 platform 400、`fresh=1` 二次请求 429 |
| 1.5.1 | `/hot` 落地页 + cron 预热 + JSON-LD | 落地页 Lighthouse 性能 ≥90；缓存命中后 p95 < 50ms |
| 1.6.0 | 快手热榜（方案 A 或 B 定论后） | 两条榜单同构，前端零改动（只加平台枚举） |

---

## 9. 风险清单

1. **抖音接口字段漂移**：`word_list` / `hot_value` 属高频字段，风险低；`label` 枚举会变，已按“未知值置空”处理。
2. **CF 出口被抖音风控**：主源走签名通道（与现有作品接口同一条链路，已验证稳定），兜底源无签名但字段少，双源降低单点风险。
3. **热榜无“可解析内容”**：产品预期要提前对齐——热榜解决“看热点”，不解决“下视频”。若想要“点热榜进作品”，只能做抖音「热点视频榜」（`/aweme/v1/web/hot/search/list` 的 `trending_list` 或热点详情接口），属于 P3。
4. **快手签名长期维护成本**：方案 A 一旦上线，每季度大概率要复查一次，需在 README 写明维护责任。