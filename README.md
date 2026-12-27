# 小窝工具箱 · DK Tools

> 抖音 / 快手 / B站 / 小红书 / 微博 / 西瓜头条 / 皮皮搞笑 / 皮皮虾 / 最右 / 即梦 AI / 豆包 AI / 网易云音乐，一键解析。Cloudflare Workers / EdgeOne + 零依赖前端，游客模式，无需登录。

**在线站点：<https://dk-toolc.aixlin.de/>**

小窝工具箱是一个可直接部署在 **Cloudflare Workers 免费版** 或 **EdgeOne（海外 / 国内 Makers）** 的多平台解析站：抖音、快手、B站、小红书、微博、西瓜视频 / 今日头条、皮皮搞笑、皮皮虾、最右、即梦 AI、豆包 AI 的作品解析下载与网易云音乐单曲音频下载，以及抖音 / 快手的多画质视频、封面、音频、层级评论、账号首屏作品、批量直链、直播间多画质与（抖音）实时弹幕。同一套前端与 API 形状同时支持 Cloudflare Workers 与 EdgeOne 部署，平台差异收敛在各自的数据层模块里。

前端是零依赖的原生 HTML / CSS / JS，浅色 / 深色主题、320px 起的响应式布局。抖音、快手、B站媒体直连平台 CDN；小红书、微博、西瓜 / 头条、皮皮搞笑、皮皮虾、最右、即梦 AI、豆包 AI、网易云音乐媒体经同源 `/api/media/proxy` 流式中转以绕过跨域与 Referer 限制。

## 来源与致谢

本项目基于 [xhynice/douyin-tool-cloudflare](https://github.com/xhynice/douyin-tool-cloudflare) 改造，保留原项目的解析思路与 API 形状，并在此基础上完成品牌独立、EdgeOne 真适配、三入口共享核心与运行时配置。原作者仓库：<https://github.com/xhynice/douyin-tool-cloudflare>。

## 平台支持

| 能力 | 抖音 | 快手 |
| --- | --- | --- |
| 作品 / 图文 | ✅ | ✅ 分享短链、`/f/` 短链、`/fw/photo` |
| 多画质直链 | ✅ | ✅（官方 2 档，多为 720p / 1080p） |
| 评论 + 二级回复 | ✅ 含表情、评论图片 | ✅ 纯文字，含地区、点赞数 |
| 账号首屏作品 | ✅ 分页 | ✅ 首屏 15 条 |
| 粉丝 / 关注 / 作品数 | ✅ | — 游客页不下发 `ownerCount` |
| 直播间画面 / 在线人数 | ✅ | ✅ 含 HLS / FLV 与观众数 |
| 直播弹幕 | ✅ | ✖ 网关只接受 App 内客户端 |

另外七个平台支持「作品 + 图文」解析与下载（不支持账号主页、评论、直播）：

| 平台 | 支持链接形态 | 解析方式与媒体 | 已知边界 |
| --- | --- | --- | --- |
| B站 | `bilibili.com/video/BV…`、`/video/av…`（含 `?p=` 分 P）、`b23.tv` 短链、纯 BV/av 号 | `view` + `playurl` 接口；视频与封面直连 B站 CDN | 游客 HTML5 通道最高 720P，多段 `durl` 只取第 1 段；触发 412 风控需稍后重试 |
| 小红书 | `/explore/{id}`、`/discovery/item/{id}`（含 `xsec_token`）、`xhslink.com` 短链、24 位笔记 ID | 抓页面 `__INITIAL_STATE__`（无需登录态 Cookie），视频取 H.264 流或原片 key；媒体走 `/api/media/proxy` | 不带 `xsec_token` 直接要求登录；境外 IP 会被 302 分流到 `rednote.com`（国际版强制登录），建议部署在国内可达节点并粘贴 App 分享的完整链接 |
| 微博 | 正文链接（`/{uid}/{bid}`、`/status/{mid}`）、`/tv/show/{oid}`、`t.cn` 短链、`fid=` 链接 | 自动通过访客通行证（`genvisitor` / `incarnate` 取 `SUB`/`SUBP`）访问 `m.weibo.cn/statuses/show` 与 `weibo.com/ajax/statuses/show`；`tv/show` 走 `tv/api/component`；媒体走 `/api/media/proxy` | 不支持纯图文无 bid 外链等极冷门形态；游客接口偶有限流 |
| 西瓜 / 头条 | `ixigua.com/{id}`、`toutiao.com/video|article/{id}`、16–20 位纯 ID、分享短链 | 免登录调 `m.toutiao.com/i{id}/info/` 取 `play_auth_token_v2` 预签名凭证，向火山 VOD `GetPlayInfo` 换取多清晰度无水印 MP4；页面 `RENDER_DATA` 与 PC 详情兜底；媒体走 `/api/media/proxy` | 纯文字头条文章返回提示；仅带图文的头条文章按图集返回 |
| 皮皮搞笑 | `h5.pipigx.com/pp/post/{pid}`、`ippzone.com` 链接、带 `?pid=&mid=` 链接、纯 `pid` | 免登录调 `h5.pipigx.com/ppapi/share/fetch_content` 取 `urlsrc` 无水印流与多档画质、`imgs` 多档图片；媒体走 `/api/media/proxy` | 已删除或私密帖子返回 404；图文原图若上游只给 540 档则按最高可用档位返回 |
| 皮皮虾 | `h5.pipix.com/ppx/item/{id}`、`/item/{id}`、`h5.pipix.com/s/…` 短链、`cell_id` 链接、纯作品 ID | `h5.pipix.com/ppx/item/{id}` 的 `RENDER_DATA` 与 `api.pipix.com/bds/cell/cell_comment/` 双源互补，优先 `video_high` 无水印 MP4 与 `item_id_str`；媒体走 `/api/media/proxy` | 图片帖依赖 `note.multi_image`；部分纯文字帖无媒体会返回解析失败 |
| 最右 | `izuiyou.com/?pid={pid}`（含 `www.` / `redirect` 形式）、`xiaochuankeji.cn` 分享链接、纯 `pid` | 免登录 `POST share.xiaochuankeji.cn/planck/share/post/detail_h5` 取 `videos` 无水印视频与 `origin` 原图；媒体走 `/api/media/proxy` | 直链带 `auth_key` 时效签名，详情缓存 300 秒；不含纯文字帖媒体 |
| 即梦 AI | `jimeng.jianying.com/ai-tool/detail/{id}`（含 `?item_id=`）、`v.jimeng.aiseet.atry.com` 短链、纯作品 ID | 免登录 `POST jimeng.jianying.com/mweb/v1/get_item_info` 取无水印视频（多档）与 AI 生图原图；接口要求会话时自动获取游客 Cookie 重试，用户无需配置 Cookie；媒体走 `/api/media/proxy` | 不支持草稿或未发布任务 ID（上游报 `itemId not exist` 时换已发布作品链接）；视频 CDN `vlabvod.com`、图片 CDN `byteimg.com` |
| 豆包 AI | `doubao.com/thread/{id}`、`?share_id=` / `?video_id=` 链接、纯 `share_id` | 后端自动获取并缓存 10 分钟游客 `ttwid`，按首字母路由 `alice` / `collection` / `bookmark` / `im` / `snapshot` 分享接口并以分享页 SSR 数据兜底；图片经 `get_file_url` 签名原图；视频解码 `qAAB` `main_url` 并过滤水印地址；媒体走 `/api/media/proxy` | 用户侧无需任何 Cookie；极少数纯生成视频未附带公开 `fallback_api` 时，需在服务端配置可选环境变量 `DOUBAO_COOKIE`（登录 Cookie）才能换原画；分享已失效返回 404/502 |
| 网易云音乐 | `music.163.com/song?id={id}`、`/song/{id}`、`163cn.tv` 短链、纯歌曲 ID | 免登录 `POST interface3.music.163.com/api/v3/song/detail` 取歌曲详情，经典 `/api/song/enhance/player/url` 取 320k（备选 128k）MP3 直链与歌词；前端出音乐卡片（封面 + 播放器 + 下载音频），媒体走 `/api/media/proxy` | 只支持单曲，不支持歌单 / 电台 / MV；MP3 直链 `expi` 约 1200 秒，详情缓存 600 秒 |

快手侧全部走 `c.kuaishou.com` 的 SSR 分享页与 H5 接口，不依赖签名：

- 作品：`/fw/photo/{eid}` 的 `window.INIT_STATE`；
- 账号：`/fw/user/{kwaiId}`，必须保留 App 分享时的 `shareToken` 等 query；
- 直播：`/fw/live/{web_rid}`，同上；
- 评论：`POST /rest/wd/photo/comment/list`（GET 只返回空 `{"result":1}`，必须 POST + JSON + 游客 `did`；带 `rootCommentId` 即二级回复）。

已知边界：`www.kuaishou.com`、`m.gifshow.com` 从 Cloudflare 出口是 522，因此一律重写到 `c.kuaishou.com`；`www.kuaishou.com/f/xxx` 只读 302 的 Location，再规范成 `/fw/photo/{eid}`。快手直播弹幕网关 `livejs-ws.kuaishou.cn` 在 443 使用 CF 不信任的证书链（525），80 端口可以完成 Upgrade 但进房帧会被服务端直接断开（1006）；REST 侧 `/rest/k/photo/comment/list` 返回 400002 风控，因此弹幕在纯 CF 路线下不可用，页面显示明确提示。

## 功能

- **热榜**：抖音热门话题榜（`/api/hot`），5 分钟更新，热度值 / 爆热新沸角标 / 复制关键词；点任意一条会定位该话题的代表作品，直接在「作品」里解析（`/api/hot/topic`），定位不到才跳抖音原站。
- **一键解析**：一个输入框自动识别平台——粘贴抖音、快手、B站、小红书、微博、西瓜 / 头条、皮皮搞笑、皮皮虾、最右、即梦 AI、豆包 AI 的分享口令或链接，或网易云音乐单曲链接，直接出作品 / 图文 / 音乐（抖音与快手另支持账号、直播间）结果，不需要先选平台再选类型。
- **作品解析**：识别作品 ID，`?full=1` 一次往返同时返回「解析结果 + 详情」。
- **视频**：封面、原声、15 档官方画质（H.264 / H.265 / 带水印原片），可预览或下载。
- **图文**：单图 / 多图网格、图片预览、逐张下载、全部图片下载、静态图打包 ZIP 下载（浏览器内 `zip.js` 生成，带进度与暂停 / 取消）；抖音实况照片（Live Photo）会识别每张图的 `video_url` 动态片段，灯箱自动循环预览实况视频，支持单张下载实况 MP4 或一键「打包实况视频 ZIP」（静态封面原图下载仍保留）。快手图集（`HORIZONTAL_ATLAS` / `VERTICAL_ATLAS`）按 `ext_params.atlas.{cdn, list, size}` 还原全部原图（webp，逐张独立宽高），不再只出封面那一张。移动端 5 张起网格切 3 列（方图裁切），结果卡片上方出现「去下载」按钮，一键滚到操作区并高亮。
- **评论**：一级评论分页、二级回复展开与继续加载；抖音展示文本表情、表情包与评论图片，快手为纯文字 + 地区 + 点赞（同一套渲染，字段同构）。
- **账号**：抖音号 / 主页链接 / `sec_uid`，或快手 App 分享的主页链接；资料卡、直播状态、作品网格、视频 / 图文筛选、批量选择。快手游客页不下发粉丝 / 作品数时显示说明而不是 0。
- **直播**：房间信息、多画质 HLS 直链、浏览器内 HLS 播放、FLV 直链；抖音含点赞与实时弹幕（聊天 / 礼物 / 进场筛选），快手含在线人数与「刷新状态」（不重开播放器）。快手弹幕卡片明确标注不可用及原因。
- **真正下载**：浏览器 `fetch` 平台 CDN → Blob → `download`，不经过 Worker 转发。抖音视频下载前通过 `/api/video-url` 换取不需要 Referer 的 CDN 地址，避免 403。
- **作品标题命名**：`标题-1080p.mp4`、`标题-封面.jpg`、`标题-音频.mp3`、`标题-1.jpg`；去掉 `#` 标记，按 Unicode 码点截断，避免切断 emoji。
- **下载进度**：底部固定进度卡显示文件名、已接收 / 总大小、百分比；无 `Content-Length` 时显示持续动画；超过 120MB 提示「需缓存完成后保存」。卡片右侧可**暂停 / 继续**与**取消**：暂停靠读流背压，浏览器不再向 CDN 取字节，暂停期间不触发 30 秒空闲超时；取消走 `AbortController`，直接丢弃半成品（截断的 mp4 无法播放），批量下图时取消会停下剩余队列并提示还剩几张。
- **移动端**：顶部导航累计滚动 26px 收起、反向 10px 恢复，慢速滑动也能触发；切 Tab、回到页首、聚焦输入框自动显示。
- **本地历史与缓存**：最近解析记录、30 分钟结果缓存只存在浏览器 `localStorage`，刷新或从下载页返回可恢复。
- **游客模式**：匿名 Cookie 种子池轮换、失败重试、自动降级，不需要登录任何平台。
- **一次请求拿到结果**：`POST /api/parse?full=1` 把「解析短链 + 取详情」合并成一次往返；快手短链解析结果缓存 30 分钟，作品详情缓存 10 分钟，账号查询后预热前 3 条作品，评论随解析预热，重复打开基本是边缘缓存命中。
- **安全边界**：只接受已接入平台的域名（各平台 `is*Host` 严格后缀匹配，拒绝 `evil-kuaishou.com`、`bilibili.com.evil.dev` 这类伪装）；短链逐跳校验重定向目标域名；`/api/media/proxy` 同样只允许白名单媒体域名并逐跳校验，拒绝开放代理与 SSRF；请求体 16KB 上限；只读接口拒绝非 GET/HEAD；按 IP 150 次/分钟轻量限流；500 不泄漏堆栈；页面 CSP 限制 `script-src` / `object-src` / `frame-ancestors`。

## 性能

关键路径只用一次网络往返（`POST /api/parse?full=1`），其余靠边缘缓存：

| 场景 | 首次（冷） | 命中缓存 |
| --- | --- | --- |
| 快手作品 `full=1` | ~2.7s | 0.86–0.93s |
| 抖音作品 `full=1` | ~1.4s | 0.4–0.7s |
| 快手评论首页 | ~2.0s | ~0.9s |
| 快手二级回复 | ~2.0s | ~0.9s |
| 快手账号首屏 | ~1.9s | ~0.4s |

- 缓存 TTL：作品 10 分钟、账号 5 分钟、评论 / 回复 5 分钟、直播 15 秒（可 `fresh=1` 绕过）、快手短链解析 30 分钟。
- 预热：打开账号页后台预热前 3 条作品；解析快手作品时后台预热评论首页，所以点开评论区基本不等待。
- 缓存键：长 URL（快手直播分享链接 700+ 字符）按房间号归一，其余超长输入用 53 位哈希收敛，避免 URL 型缓存键膨胀。

## 目录

```
douyin-tool/
├─ src/
│  ├─ index.js            # Cloudflare Workers 入口（绑定 ASSETS 与 Cache API）
│  ├─ site-config.js      # 运行时配置：变量读取、HTML/文本注入、公开配置
│  ├─ core/
│  │  └─ api.js           # 平台无关的共享 API 管线（路由、限流、缓存）
│  ├─ seeds.js            # 游客 Cookie 种子池（匿名凭证）
│  ├─ live-guard.js       # 直播 ticket-guard 本地公钥
│  └─ lib/
│     ├─ douyin.js        # 抖音接口、签名请求、数据归一化、域名白名单
│     ├─ kuaishou.js      # 快手 SSR 解析、H5 评论接口、findDeep 取值
│     ├─ bilibili.js      # B站 BV/av/分 P 解析、view/playurl 接口、b23.tv 短链
│     ├─ xiaohongshu.js   # 小红书笔记解析（__INITIAL_STATE__）与 xhslink 短链
│     ├─ weibo.js         # 微博正文 / tv/show / fid 解析与 t.cn 短链
│     ├─ toutiao.js       # 西瓜视频 / 今日头条作品解析与多路兜底
│     ├─ pipigx.js        # 皮皮搞笑作品 / 图文免登录解析（fetch_content）
│     ├─ pipixia.js       # 皮皮虾作品免登录解析（RENDER_DATA + API 双源）
│     ├─ zuiyou.js        # 最右作品 / 图文免登录解析（detail_h5）
│     ├─ jimeng.js         # 即梦 AI 视频 / AI 生图免登录解析（get_item_info）
│     ├─ doubao.js         # 豆包 AI 对话分享解析（游客 ttwid + 分享接口 + qAAB 解码 + 图片签名）
│     ├─ netease.js        # 网易云音乐单曲免登录解析（歌曲详情 + 320k MP3 直链 + 歌词）
│     ├─ parse-utils.js   # 各扩展平台共用的域名白名单、URL 提取与短链跟随工具
│     ├─ abogus.js        # a_bogus（SM3 / RC4 / 自定义 Base64）
│     ├─ secsdk.js        # x-secsdk-web-signature
│     ├─ sm3.js / md5.js  # 纯 JS 哈希
│     ├─ device.js        # 浏览器指纹参数
│     └─ proto.js         # 直播 Protobuf wire 解码
├─ public/
│  ├─ index.html          # SEO / GEO meta、JSON-LD、品牌与功能说明（静态兜底）
│  ├─ styles.css
│  ├─ app.js
│  ├─ theme.js            # 首屏前应用深浅色，避免闪烁
│  ├─ favicon.svg
│  ├─ og-cover.png        # 1200×630 社交分享图
│  ├─ robots.txt
│  ├─ sitemap.xml
│  ├─ llms.txt            # 面向生成式搜索引擎的站点摘要
│  ├─ site.webmanifest
│  ├─ indexnowkey0001.txt  # IndexNow 校验文件
│  ├─ _headers            # CSP / HSTS / 缓存头
│  └─ assets/
│     ├─ hls.min.js       # 本地 hls.js，仅直播播放时懒加载
│     └─ hls.min.js.LICENSE.txt
├─ scripts/
│  ├─ mint-seeds.mjs      # 用 Playwright 刷新游客 Cookie（npm run seed）
│  ├─ mint-toolbox-seed.mjs # 铸新 ck 推送到外部工具站插件落盘
│  ├─ test-api.mjs        # 50+ 项真实作品 / 账号 / 直播 / 快手 / 新四平台端到端测试
│  ├─ test-unit.mjs       # 纯函数单测（链接解析、域名白名单）
│  ├─ lint.mjs            # 语法 / 资源版本号 / CHANGELOG 版本条目 / 调试日志 / CSP 守卫
│  ├─ package-release.mjs # 生成 GitHub Release 部署 zip 与 CHANGELOG 更新日志正文
│  ├─ check-health.mjs    # 线上接口健康检查（生成 health-report.md）
│  ├─ renew-domain.mjs    # DNSHE 免费域名自动续期
│  └─ indexnow.mjs        # 部署后提交 URL 到 IndexNow
├─ .github/workflows/
│  ├─ ci-deploy.yml       # 本地 Worker 测试 + CF / EdgeOne 海外 / EdgeOne 国内三路并行部署 + Release 打包发布 + IndexNow
│  ├─ health-check.yml    # 每 6 小时线上健康检查
│  ├─ refresh-seeds.yml   # 每周刷新游客 Cookie，并部署 CF / EdgeOne 海外 / EdgeOne 国内
│  ├─ refresh-toolbox-seed.yml # 每周把新 ck 推送到外部工具站插件
│  └─ domain-renew.yml    # 每周检查 dk-toolc.aixlin.de 续期窗口
├─ edge-functions/
│  └─ api/[[default]].js  # EdgeOne Makers（国际版）边缘函数入口
├─ edgeone-site/
│  └─ index.js            # EdgeOne 站点（国内版）边缘函数入口
├─ edgeone.json           # EdgeOne Makers 配置（输出目录与响应头）
├─ wrangler.toml          # Cloudflare Workers 生产配置（自定义域由 --domain 传入）
├─ wrangler.preview.toml  # 临时预览站配置（自定义域由 --domain 传入）
├─ CHANGELOG.md
├─ package.json
└─ package-lock.json
```

## 本地开发

要求 Node.js 22.19+（Wrangler 4 的硬性要求）。

```bash
npm install            # 本地首次安装依赖（CI 用 npm ci，走 package-lock.json 精确复现）

# 以 Cloudflare Worker 环境运行（零额外依赖）
npm run dev-cf         # http://127.0.0.1:8787

# 以 EdgeOne Functions 环境运行（需 EdgeOne 鉴权，见下）
npm run dev-eo         # http://localhost:8088
```

`npm run dev` 与 `npm run dev-cf` 等价（同为 `wrangler dev`），保留 `dev` 为旧习惯的短名。

三套入口共用 `src/core/api.js`：`src/index.js`（Workers）、`edge-functions/api/[[default]].js`（EdgeOne Makers 国际版）、`edgeone-site/index.js`（EdgeOne 站点国内版）。

`npm run dev-eo`（即 `edgeone makers dev`）需要先鉴权，否则 CLI 直接退出并提示
`You are not authenticated ... Please provide a token via -t <token> or set the EDGEONE_PAGES_API_TOKEN`：

```bash
# 方式一：环境变量（CI / 非交互）
export EDGEONE_PAGES_API_TOKEN=<token>
npm run dev-eo

# 方式二：一次性登录，凭据落盘后 dev-eo 直接可用
npx edgeone login -t <token>
npm run dev-eo
```

它起的是**云端调试函数**（CLI 调 `CreateDebugFunction` 建一个远端调试实例再本地转发），
不是纯离线 runner，所以断网或无 token 时无法启动；离线验证 API 语义请用 `npm run dev-cf`
（同样的 `src/core/api.js`），或直接跑 `npm run test:e2e`。

### 刷新游客 Cookie（可选）

`src/seeds.js` 里的游客 Cookie 会过期，需要时用真实浏览器重签：

```bash
npx playwright install --with-deps chromium   # 首次安装浏览器（CI 里每轮现装）
PLAYWRIGHT_CHROMIUM_PATH=/usr/local/bin/chromium npm run seed
# 等价 node scripts/mint-seeds.mjs，默认签 3 个（SEED_COUNT 可改）
```

### npm scripts 速查

| 脚本 | 实际命令 | 用途 |
| --- | --- | --- |
| `npm run dev-cf` / `dev` | `wrangler dev` | 本地起 Workers 环境 `127.0.0.1:8787` |
| `npm run dev-eo` | `edgeone makers dev --skip-env-sync --skip-ai-gateway-sync` | 本地起 EdgeOne Makers 环境（需 token） |
| `npm run build-eo` | `edgeone makers build` | 生成 `.edgeone/`（静态资源 + 边缘函数） |
| `npm run deploy` / `deploy-cf` | `wrangler deploy` | 部署到 Cloudflare Workers（无独立 build；自定义域用 `-- --domain <域名>`） |
| `npm run deploy-eo` | `edgeone makers deploy ./ -n douyin-tool -e production` | 上传 `.edgeone/` 到 EdgeOne Pages |
| `npm run lint` | `node scripts/lint.mjs` | 语法 / 资源版本号 / CHANGELOG 版本条目 / 调试日志 / CSP 守卫 |
| `npm run release:pack` | `node scripts/package-release.mjs` | 在 `dist/` 生成部署 zip、`SHA256SUMS.txt` 和 `release-notes.md`（CI Release 同款） |
| `npm run test:unit` | `node --test scripts/test-unit.mjs` | 纯函数单测 |
| `npm run test:e2e` / `test` | `node scripts/test-api.mjs` | 28 项真实数据端到端（需先起 dev-cf） |
| `npm run check` | `npm run lint && npm run test:unit` | CI 门禁（lint + 单测） |
| `npm run health` | `node scripts/check-health.mjs` | 线上健康检查，写 `health-report.md` |
| `npm run seed` | `node scripts/mint-seeds.mjs` | 用真实浏览器刷新游客 Cookie |

### 检查与测试

检查与测试分三层，全都不需要额外依赖：

```bash
npm run lint        # 语法、资源版本号一致性、调试日志、CSP 关键指令
npm run test:unit   # 纯函数单测：短链提取、页面识别、域名白名单、host 重写
npm run test:e2e    # 真实数据端到端（需先 npm run dev-cf）
# 或 BASE=http://127.0.0.1:8787 node scripts/test-api.mjs
```

- **lint**：`node --check` 扫 `src/`、`scripts/`、`edge-functions/`、`edgeone-site/`、`public/*.js`；校验 `index.html` 的 `?v=` 与 `package.json` 版本一致；禁止请求路径代码里出现 `console.log`；确认 `_headers` 与 `edgeone.json` 的 CSP 关键指令没被改动。
- **单测**：离线纯函数测试（`node:test`），覆盖快手页面形态与 host 重写、各扩展平台的域名白名单反例、口令中 URL 提取（剥离中文标点与后续文案）、BV/av 与分 P、小红书笔记路径与 `xsec_token`、微博 fid/mid/bid、西瓜与头条 ID 提取、皮皮搞笑 `pid/mid`、皮皮虾长链 / `cell_id` 与最右 `pid` 解析、即梦 / 豆包 / 网易云域名白名单与链接解析、豆包 `qAAB` AES-CBC 解密向量与水印地址过滤，以及站点配置合并、热榜归一化、实况字段与 ZIP 构建。
- **端到端**：抖音健康检查、作品 / 直播链接解析、多档画质、`video_id`、`/api/video-url`、非法画质、图文、评论富媒体、二级回复、账号资料 / 作品、直播；快手解析、作品、`full=1` 单次往返、评论、二级回复与参数校验；扩展平台的 B站实时榜单作品 `full=1` 与 `/api/bili/video`、小红书 / 微博 / 西瓜的「200 成功或结构化平台错误（非 500 INTERNAL）」断言、皮皮搞笑 / 皮皮虾 / 最右的真实作品 `full=1`、详情接口、参数守卫与媒体代理拉流验证；以及非平台链接、伪域名、超长文本、分块 60KB、405 等安全用例。

测试对象是公开作品与公开账号，快照类断言只用稳定字段（不比对点赞数）；直播间下播时接口仍可访问，不判定为故障。

部署后跑线上健康检查（自动化与失败告警见「自动化维护」的「线上健康检查」）：

```bash
BASE_URL=https://dk-toolc.aixlin.de npm run health
```

## 运行时配置（变量驱动）

站点名、品牌名、域名、上游仓库地址等都可以用环境变量覆盖，不必改代码。生效时机分两条路线：直接在平台控制台配的运行时变量（或 `npm run dev-cf` 的本地 shell 环境变量）**下一个请求即生效**；配在仓库 Variables 里的则要重跑一次对应部署，由 workflow 注入后才生效——Cloudflare 侧是 `wrangler deploy --var`，EdgeOne 侧是 `edgeone makers env set` 后重新部署（详见「Cloudflare 与 EdgeOne 变量分开配置」）。`public/index.html` 保留默认品牌作为静态兜底（SEO / 无配置场景），三个入口在每次请求时把当前变量值注入 HTML 与文本响应，`/api/site-config` 把同一份配置下发给前端。

配置读取逻辑在 `src/site-config.js`，三个入口共用。变量优先级从高到低：平台注入的环境对象 → `globalThis.__SITE_CONFIG_ENV__` / `globalThis.env` → `process.env`（本地）→ 默认值。

### 站点变量一览

单个变量与整套 `SITE_CONFIG` 都能驱动配置；单变量与 `SITE_CONFIG` 同时存在时，**单变量优先**。在 GitHub 仓库 Variables 里按平台加前缀（`CF_` / `EO_`），未设时回退同名裸变量（详见「Cloudflare 与 EdgeOne 变量分开配置」）。

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `SITE_NAME` | `小窝工具箱` | 站点名（标题、页脚、JSON-LD）；`BRAND_NAME` / `SITE_AUTHOR` / `SHORT_NAME` 未设时跟随它 |
| `BRAND_NAME` | `小窝工具箱` | 品牌显示名 |
| `BRAND_EN` | `DK Tools` | 英文品牌名 |
| `SITE_URL` | `https://dk-toolc.aixlin.de` | 站点绝对地址（canonical、og:url、绝对链接前缀） |
| `SITE_DESCRIPTION` | 见 `src/site-config.js` | meta description 与 JSON-LD 描述 |
| `SITE_KEYWORDS` | `抖音解析,快手解析,…` | meta keywords |
| `SITE_AUTHOR` | `小窝工具箱` | meta author |
| `UPSTREAM_REPO_URL` | `https://github.com/xhynice/douyin-tool-cloudflare` | 页脚上游仓库链接 |
| `OG_IMAGE` | `${SITE_URL}/og-cover.png` | 社交分享图；显式设置 `FAVICON_URL` 时自动跟随它 |
| `FAVICON_URL` | `/favicon.svg` | 统一图标源：favicon，也是其他图标字段的默认来源，可填相对路径或完整外部 URL |
| `APPLE_TOUCH_ICON` | 跟随 `FAVICON_URL` | apple-touch-icon 路径 |
| `MANIFEST_URL` | `/site.webmanifest` | webmanifest 路径 |
| `LOGO_URL` | `${SITE_URL}/favicon.svg` | 页面头部品牌 logo 与 JSON-LD logo 绝对地址；跟随 `FAVICON_URL` |
| `SHORT_NAME` | `小窝` | manifest `short_name` |

### 一个变量写全套：`SITE_CONFIG`

不想逐项填写时，把全部站点信息写进一个 JSON 变量（运行时读的是原名 `SITE_CONFIG`），一次配置好。三个部署平台（Cloudflare Workers、EdgeOne Pages/Makers、EdgeOne 站点国内版边缘函数）都识别它——入口共用 `src/site-config.js` 的读取逻辑。在 GitHub 仓库 Variables 里则按平台前缀分别建 `CF_SITE_CONFIG` / `EO_SITE_CONFIG` / `EOCN_SITE_CONFIG`（回退 `SITE_CONFIG`）：`ci-deploy.yml`、`refresh-seeds.yml` 部署时把各自前缀的值以原名 `SITE_CONFIG` 注入到对应平台，三个平台可以给不同的站点配置——三份 JSON 字段相同，但 **`siteUrl` 要按平台各填自己的访问地址**（图标地址若用相对路径则不用改，用绝对 URL 时也按平台各写一份）。平台控制台或本地开发直接配原名 `SITE_CONFIG` 即可：

```json
{
  "siteName": "小窝工具箱",
  "brandName": "小窝工具箱",
  "brandEn": "DK Tools",
  "siteUrl": "https://dk-toolc.aixlin.de",
  "description": "小窝工具箱：抖音、快手一键解析。",
  "keywords": "抖音解析,快手解析",
  "author": "小窝工具箱",
  "upstreamRepoUrl": "https://github.com/xhynice/douyin-tool-cloudflare",
  "faviconUrl": "/favicon.ico",
  "manifestUrl": "/site.webmanifest",
  "shortName": "小窝"
}
```

键可以写 camelCase（`siteName`）也可以用变量名（`SITE_NAME`），两种写法都认；JSON 解析失败、值为空或数组时按未设置处理，不影响其余变量。`SITE_NAME`、`SITE_URL` 等单独变量与 `SITE_CONFIG` 并存时，**单独变量优先**；同一项只取第一个非空值。

图标只需一个 `faviconUrl`：`appleTouchIcon`（apple-touch-icon）/`logoUrl`（页面头部品牌 logo、JSON-LD）/`ogImage`（社交分享图）不填时都跟随它，所以示例里没列。想换成外部图标，把 `faviconUrl` 填成完整 URL 即可，这几项会自动一起变。

#### 一行版实例（Cloudflare / EdgeOne 通用）

EdgeOne 边缘运行时不支持多行变量值，`SITE_CONFIG` 必须压成一行 JSON；Cloudflare 侧 `CF_SITE_CONFIG` 同样用这一份一行 JSON。下面这份是当前站点默认值的完整实例，整行复制到平台控制台的 `SITE_CONFIG`（EdgeOne 项目「环境变量 → production」，或 Workers 控制台「Settings → Variables」），或填到仓库 Variables 的 `EO_SITE_CONFIG` / `EOCN_SITE_CONFIG` / `CF_SITE_CONFIG`（`ci-deploy.yml` / `refresh-seeds.yml` 同步 EdgeOne 海外/国内，同一批 workflow 也用 `--var` 注入 Cloudflare；三平台站点配置不同时用平台前缀，见下面「Cloudflare 与 EdgeOne 变量分开配置」）。三平台的 JSON 字段相同，但 **`siteUrl` 要按平台各写自己地址**：

```json
{"siteName":"小窝工具箱","brandName":"小窝工具箱","brandEn":"DK Tools","siteUrl":"https://dk-toolc.aixlin.de","description":"小窝工具箱（dk-toolc.aixlin.de）：抖音、快手一键解析，粘贴分享口令即可查看作品与图文、评论区、账号主页、直播间，支持多画质视频、封面、音频和原图下载。游客模式，无需登录，媒体直连平台 CDN。","keywords":"抖音解析,快手解析,抖音去水印,快手去水印,视频下载,图文下载,直播解析,抖音弹幕,小窝工具箱","author":"小窝工具箱","upstreamRepoUrl":"https://github.com/xhynice/douyin-tool-cloudflare","faviconUrl":"/favicon.svg","manifestUrl":"/site.webmanifest","shortName":"小窝"}
```

只改值、保留键名。换成自己的站点至少改 `siteName`、`siteUrl` 和 `description` / `keywords`，其余可省——`faviconUrl` 统一图标，`appleTouchIcon` / `logoUrl` / `ogImage` 都跟随它；`shortName` / `brandName` / `author` 跟随 `siteName`。最小可用版：

```json
{"siteName":"小窝工具箱","siteUrl":"https://dk-toolc.aixlin.de"}
```

改完两端任一侧的变量（仓库 Variables 里的 `CF_SITE_CONFIG` / `EO_SITE_CONFIG` 或控制台手改）都要重跑一次对应部署才会生效：EdgeOne 同步后重新部署（`env set` 后 `build-eo` + `deploy`），Cloudflare 由 workflow 在 `wrangler deploy` 时用 `--var NAME:VALUE` 注入（见下面「Cloudflare 与 EdgeOne 变量分开配置」）。手动在本地跑 `npm run deploy` 不带 `--var`，不会注入仓库 Variables。

配置位置：

- **Cloudflare Workers**：仓库 Variables 的 `CF_SITE_CONFIG` / `CF_SITE_NAME` 等（`ci-deploy.yml` 与 `refresh-seeds.yml` 部署时转成 `--var` 传给 `wrangler deploy`），或在 Workers 控制台「Settings → Variables」里改。注意 `wrangler deploy` 不带 `--keep-vars` 时以本次部署的变量集合为准，控制台手改的旧变量会被清理，以 GitHub Variables 为准。
- **EdgeOne Pages（Makers / `douyin-tool.edgeone.dev` 这类站点）**：仓库 Variables 的 `EO_SITE_CONFIG` / `EO_SITE_NAME` 等（workflow 同步到 EdgeOne 项目 `production` 环境），或在控制台「项目设置 → 环境变量」里加 `SITE_CONFIG`（一个 JSON 字符串写完全部字段）或单个 `SITE_NAME` / `SITE_URL` 等。Makers 运行时把这些变量挂到 `context.env` 与全局对象上，入口已同时从两处读取；改完**需要重新触发一次部署**（EO 的环境变量在函数实例冷启动时注入）。注意 EO 边缘运行时不支持多行变量值，`SITE_CONFIG` 请压成一行 JSON。
- **EdgeOne 站点国内版（腾讯云边缘函数）**：控制台「边缘函数 → 变量」或环境变量注入点，变量以全局对象形式出现在边缘函数运行时，入口通过 `globalThis` 读取。
- **本地**：直接设 shell 环境变量后跑 `npm run dev-cf`。

### Cloudflare 与 EdgeOne 变量分开配置

三个平台同时部署时，GitHub 仓库级 Variables 是共用的，但站点域名、站点名等可能不同（Cloudflare Workers 与 EdgeOne 海外/国内访问地址不同）。用平台前缀分开：

- Cloudflare 侧读 `CF_` 前缀变量：自定义域 `CF_CUSTOM_DOMAIN`（回退 `CUSTOM_DOMAIN`，CI 拼成 `--domain <域名>` 传给 `wrangler deploy`，不设则只走 `workers.dev`）、访问地址 `CF_DEPLOY_URL`（健康检查 / IndexNow 目标，回退 `DEPLOY_URL`）、IndexNow Key `CF_INDEXNOW_KEY`（回退 `INDEXNOW_KEY`），以及整套 `CF_SITE_CONFIG` 与 14 个 `CF_*` 站点单变量（`CF_SITE_NAME` / `CF_BRAND_NAME` / `CF_SITE_URL` …，各回退同名裸变量，共 15 项站点 env）。`ci-deploy.yml` 与 `refresh-seeds.yml` 把非空值转成 `wrangler deploy --var NAME:VALUE` 传回原变量名，Worker 运行时仍只认 `SITE_CONFIG` / `SITE_NAME` 等原名。
- EdgeOne 侧读 `EO_` 前缀变量：整套 `EO_SITE_CONFIG` 与 14 个 `EO_*` 站点单变量（`EO_SITE_NAME` / `EO_BRAND_NAME` / `EO_SITE_URL` …，各回退同名裸变量，共 15 项站点 env）；`ci-deploy.yml` 与 `refresh-seeds.yml` 把它们 `edgeone makers env set` 到 EdgeOne 项目 `production` 环境，写入时仍用 `SITE_CONFIG` / `SITE_NAME` 等原名。两平台的整套 JSON（`CF_SITE_CONFIG` / `EO_SITE_CONFIG`）字段相同，但 `siteUrl` 要按各自访问地址分别填写。
- 裸变量（不带平台前缀）是三平台共用的兜底值：`SITE_CONFIG` / `SITE_NAME` / `DEPLOY_URL` 等在对应带前缀变量未设时生效；任一平台要不同配置时必须建带前缀的变量（Cloudflare `CF_`、EdgeOne 海外 `EO_`、EdgeOne 国内 `EOCN_`）。

前端标题、meta、canonical、og、上游项目链接、域名都由这一套变量驱动；变量生效后刷新页面即可看到新品牌，无需清缓存（注入响应带 `cache-control: no-store`）。前端拿不到 `/api/site-config` 时保留 `public/index.html` 里的静态默认值。

**静态托管场景（EdgeOne Pages / 纯静态 CDN）**：`index.html` 由平台直出、不经过边缘函数注入，浏览器侧会在加载时请求 `/api/site-config`，由 `public/site-config-client.js` 把 14 个变量应用到标题、meta、canonical、og、JSON-LD、favicon / 图标 / manifest 链接、页面头部品牌 logo、品牌文本、页脚与仓库链接（`applySiteConfigToDocument`，用 `textContent` / `setAttribute` 写入）。这只影响浏览器渲染后的页面；SEO 爬虫抓到的 HTML 仍是静态默认值，需要爬虫可见时请走带边缘函数注入的部署方式（Cloudflare Workers / EdgeOne 站点国内版）。

### 仓库 Secrets 与 Variables 一览

在仓库 **Settings → Secrets and variables → Actions** 配置。所有密钥只放在 GitHub Secrets，不写入仓库、不进构建产物、不出现在日志；`src/seeds.js` 是匿名游客 Cookie，不含账号密码。

#### Secrets（三平台各自独立）

| 名称 | 用途 |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | Workers Scripts / Routes / DNS 编辑权限 |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账户 ID |
| `EDGEONE_PAGES_API_TOKEN` | EdgeOne 国际站 Makers API Token（海外版 link / env set / deploy） |
| `EDGEONE_CN_API_TOKEN` | EdgeOne 国内站 Makers API Token（国内版 link / env set / deploy）；国际站与国内站账号独立，token 不通用，需分别生成 |
| `DNSHE_API_KEY` | DNSHE 域名列表与续期 |
| `DNSHE_API_SECRET` | DNSHE 域名列表与续期 |
| `TOOLBOX_SEED_TOKEN` | 工具站插件 ck 推送令牌，须与站点 `douyintool_seed_token` 一致 |

#### Cloudflare Variables（`CF_*`，各自回退同名裸变量）

| 名称 | 用途 |
| --- | --- |
| `CF_CUSTOM_DOMAIN` | Cloudflare Workers 自定义域，回退 `CUSTOM_DOMAIN`；非空时 CI 以 `--domain` 绑定（多个用英文逗号分隔），不设则只走 `workers.dev` |
| `CF_DEPLOY_URL` | Cloudflare Workers 访问地址，回退 `DEPLOY_URL`，再默认 `https://dk-toolc.aixlin.de` |
| `CF_INDEXNOW_KEY` | Cloudflare 侧 IndexNow Key，回退 `INDEXNOW_KEY`，默认 `indexnowkey0001` |
| `CF_SITE_CONFIG` | Cloudflare 侧站点配置一行 JSON，回退 `SITE_CONFIG`；与单变量同时存在时单变量优先 |
| `CF_SITE_NAME` / `CF_BRAND_NAME` / `CF_BRAND_EN` / `CF_SITE_URL` / `CF_SITE_DESCRIPTION` / `CF_SITE_KEYWORDS` / `CF_SITE_AUTHOR` / `CF_UPSTREAM_REPO_URL` / `CF_OG_IMAGE` / `CF_FAVICON_URL` / `CF_APPLE_TOUCH_ICON` / `CF_MANIFEST_URL` / `CF_LOGO_URL` / `CF_SHORT_NAME` | Cloudflare 侧 14 个站点配置单变量，各自回退同名裸变量（见 `src/site-config.js`） |

#### EdgeOne Variables（`EO_*`，各自回退同名裸变量）

| 名称 | 用途 |
| --- | --- |
| `EDGEONE_PROJECT` | EdgeOne 项目名，默认 `douyin-tool` |
| `EDGEONE_AREA` | 加速区域，默认 `overseas`（可选 `global` / `chinese-mainland`） |
| `EDGEONE_LINK_MODE` | `link` 模式，默认 `auto`（项目不存在时自动新建 upload 项目；可设 `link_existing` 强制只连已有项目） |
| `EO_SITE_CONFIG` | EdgeOne 海外版站点配置一行 JSON，回退 `SITE_CONFIG`；与单变量同时存在时单变量优先 |
| `EO_SITE_NAME` / `EO_BRAND_NAME` / `EO_BRAND_EN` / `EO_SITE_URL` / `EO_SITE_DESCRIPTION` / `EO_SITE_KEYWORDS` / `EO_SITE_AUTHOR` / `EO_UPSTREAM_REPO_URL` / `EO_OG_IMAGE` / `EO_FAVICON_URL` / `EO_APPLE_TOUCH_ICON` / `EO_MANIFEST_URL` / `EO_LOGO_URL` / `EO_SHORT_NAME` | EdgeOne 海外版 14 个站点配置单变量，各自回退同名裸变量（见 `src/site-config.js`） |

#### EdgeOne 国内 Variables（`EOCN_*`，各自回退同名裸变量）

国内版用独立的 `EDGEONE_CN_API_TOKEN` 与独立项目（`chinese-mainland` 区域），CI 里通过 `EDGEONE_PAGES_API_REGION=china` 走国内站 API 端点；站点变量用 `EOCN_*` 前缀与海外版隔离。`EOCN_SITE_CONFIG` 的实例与海外版 `EO_SITE_CONFIG` 的「一行版实例」字段完全一致，只需把 `siteUrl` 换成国内版访问地址，其余字段照抄即可。

| 名称 | 用途 |
| --- | --- |
| `EDGEONE_CN_PROJECT` | EdgeOne 国内版项目名，默认 `douyin-tool-cn`（区域固定 `chinese-mainland`） |
| `EOCN_SITE_CONFIG` | EdgeOne 国内版站点配置一行 JSON，回退 `SITE_CONFIG`；与单变量同时存在时单变量优先 |
| `EOCN_SITE_NAME` / `EOCN_BRAND_NAME` / `EOCN_BRAND_EN` / `EOCN_SITE_URL` / `EOCN_SITE_DESCRIPTION` / `EOCN_SITE_KEYWORDS` / `EOCN_SITE_AUTHOR` / `EOCN_UPSTREAM_REPO_URL` / `EOCN_OG_IMAGE` / `EOCN_FAVICON_URL` / `EOCN_APPLE_TOUCH_ICON` / `EOCN_MANIFEST_URL` / `EOCN_LOGO_URL` / `EOCN_SHORT_NAME` | EdgeOne 国内版 14 个站点配置单变量，各自回退同名裸变量（见 `src/site-config.js`） |

#### 裸变量兜底（三平台共用）

| 名称 | 用途 |
| --- | --- |
| `CUSTOM_DOMAIN` | `CF_CUSTOM_DOMAIN` 未设时使用 |
| `DEPLOY_URL` | `CF_DEPLOY_URL` 未设时使用 |
| `INDEXNOW_KEY` | `CF_INDEXNOW_KEY` 未设时使用 |
| `SITE_CONFIG` | `CF_SITE_CONFIG` / `EO_SITE_CONFIG` / `EOCN_SITE_CONFIG` 未设时使用 |
| `SITE_NAME` / `BRAND_NAME` / `BRAND_EN` / `SITE_URL` / `SITE_DESCRIPTION` / `SITE_KEYWORDS` / `SITE_AUTHOR` / `UPSTREAM_REPO_URL` / `OG_IMAGE` / `FAVICON_URL` / `APPLE_TOUCH_ICON` / `MANIFEST_URL` / `LOGO_URL` / `SHORT_NAME` | 裸变量兜底：带前缀变量未设时使用（三平台各自回退同一裸名） |

#### 工具站插件推送 Variables

| 名称 | 用途 |
| --- | --- |
| `TOOLBOX_SEED_URL` | 外部工具站插件根 URL，`refresh-toolbox-seed.yml` 自动拼 `/api/douyintool/seedRefresh`；未配时推送脚本直接退出 |

站点变量流转：`ci-deploy.yml` 与 `refresh-seeds.yml` 每次部署时把 `EO_*`（回退裸名）的非空值同步到 EdgeOne 项目 `production` 环境；同一批 workflow 也把 `CF_*`（回退裸名）的非空值转成 `--var` 传给 `wrangler deploy`，并把 `CF_CUSTOM_DOMAIN`（回退 `CUSTOM_DOMAIN`）转成 `--domain`。

## 部署到 Cloudflare Workers

### 手动部署

```bash
npx wrangler login     # 首次登录；CI 里改用 CLOUDFLARE_API_TOKEN
npm run deploy         # 等价 npx wrangler deploy，npm run deploy-cf 同义
```

Cloudflare Workers 没有单独的构建步骤：`wrangler deploy` 一次完成打包与上传——打包 `src/index.js` 及其依赖，同时上传 `./public` 作为静态资源（`[assets]` 绑定 `ASSETS`，`run_worker_first = true` 保证请求先经过 Worker）。

手动跑 `npm run deploy` 只在命令行显式写 `--var NAME:VALUE` 才会带变量，不会读 GitHub 仓库 Variables。要走仓库 Variables 里的 `CF_SITE_CONFIG` / `CF_SITE_NAME` 等，用 CI 部署（见下面「GitHub Actions 自动部署（Cloudflare）」），或手动把同一组 `--var` 补在命令后（结构见该节第 5 步）。

`wrangler.toml` 已配置：

- `name = "douyin-tool"`
- `main = "src/index.js"`
- `compatibility_date = "2026-12-01"`
- `[assets] directory = "./public" binding = "ASSETS"`

`wrangler.toml` 不再写死自定义域，而是由部署参数 `--domain` 传入。CI 从仓库 Variables 的 `CF_CUSTOM_DOMAIN`（回退 `CUSTOM_DOMAIN`）读取域名，多个域名用英文逗号分隔，非空时自动拼成 `--domain <域名>` 传给 `wrangler deploy`。该变量不设时只部署到 `workers.dev` 地址，不绑自定义域。

手动绑自定义域：

```bash
npm run deploy -- --domain your-domain.example.com
```

该域名需已在同一个 Cloudflare 账户中作为 zone 激活（NS 指向 Cloudflare）。首次带 `--domain` 部署会自动创建 DNS 记录并签发证书。

临时预览站用另一份配置（默认不部署，按需临时起）：

```bash
npm run deploy -- --config wrangler.preview.toml --domain preview.example.com
npx wrangler delete --config wrangler.preview.toml  # 用完即删
```

### GitHub Actions 自动部署（Cloudflare）

#### Cloudflare 首次配置（GitHub 侧，一次性）

1. 在仓库 **Secrets** 新建 `CLOUDFLARE_API_TOKEN`（Workers Scripts / Routes / DNS 编辑权限）与 `CLOUDFLARE_ACCOUNT_ID`。
2. 在 **Variables** 新建 `CF_CUSTOM_DOMAIN`（要绑定的自定义域，如 `your-domain.example.com`，多个用英文逗号分隔；该域名需已在同一个 Cloudflare 账户中作为 zone 激活）。不设时只部署到 `workers.dev` 地址。
3. 在 **Variables** 新建 `CF_SITE_CONFIG`，粘贴上面「一行版实例」的一行 JSON，并把里面的 `siteUrl` 换成 Cloudflare Workers 的地址，例如 `https://dk-toolc.aixlin.de`；需要覆盖个别字段时再按需新建 `CF_SITE_NAME` 等单变量（单变量优先）。
4. 在 **Variables** 新建 `CF_DEPLOY_URL`（Cloudflare 访问地址，健康检查 / IndexNow 目标）与 `CF_INDEXNOW_KEY`（IndexNow Key，可省）。
5. 三平台仅共用裸变量时才建 `SITE_CONFIG` / `SITE_NAME` 等裸变量；配置不同时一律用 `CF_` / `EO_` / `EOCN_` 前缀。

用 `gh` CLI 一次配完（`CF_SITE_CONFIG` 的一行 JSON 照抄「一行版实例」，只改 `siteUrl` 等地址）：

```bash
gh secret set CLOUDFLARE_API_TOKEN -R <owner>/<repo> --body "<token>"
gh secret set CLOUDFLARE_ACCOUNT_ID -R <owner>/<repo> --body "<account-id>"
gh variable set CF_CUSTOM_DOMAIN -R <owner>/<repo> --body "your-domain.example.com"
gh variable set CF_SITE_CONFIG -R <owner>/<repo> --body '<一行 JSON，siteUrl 换成 Cloudflare 地址>'
gh variable set CF_DEPLOY_URL -R <owner>/<repo> --body "https://dk-toolc.aixlin.de"
gh variable set CF_INDEXNOW_KEY -R <owner>/<repo> --body "indexnowkey0001"
```

仓库 Secrets 与 Variables 的完整清单见上文「仓库 Secrets 与 Variables 一览」。

#### Cloudflare 部署步骤（每次改动后）

`.github/workflows/ci-deploy.yml` 在推送到 `main` 时运行（也可在 **Actions → CI & deploy → Run workflow** 手动触发）：

1. `npm ci`；
2. `npm run check`（lint + 单测）；
3. 启动本地 `wrangler dev`；
4. 跑 28 项端到端测试；
5. 测试通过后把仓库 Variables 里的 `CF_SITE_CONFIG`（回退 `SITE_CONFIG`）与 14 个 `CF_*` 站点单变量（回退裸名）的非空值组装成 `--var NAME:VALUE` 参数，并把 `CF_CUSTOM_DOMAIN`（回退 `CUSTOM_DOMAIN`，逗号分隔）拆成多个 `--domain <域名>`，执行 `npm run deploy -- "${args[@]}"`（即 `npx wrangler deploy --var … --domain …`）到生产；
6. 配了 `CF_INDEXNOW_KEY`（回退 `INDEXNOW_KEY`）时用 `CF_DEPLOY_URL`（回退 `DEPLOY_URL`，再默认 `https://dk-toolc.aixlin.de`）调用 IndexNow 提交首页 URL。

任一步失败都不会触发部署。

如果没有配置 Cloudflare 凭据（`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` 任一为空），
`test` 仍照常跑 lint、单测与端到端测试，但 `deploy` 里的「Deploy to Cloudflare Workers」和
「Submit URL to IndexNow」两步会被跳过并打 `::notice::`，workflow 以成功结束，不会因为
`wrangler deploy` 拿不到凭据而失败。`refresh-seeds.yml` 的 CF / EdgeOne 部署步骤同理，种子仍会提交到仓库。

## 部署到 EdgeOne

同一套 `src/core/api.js` 通过三个入口适配不同运行时，平台差异只在入口文件里：

| 目标 | 入口 | 运行时形态 | 静态资源 |
| --- | --- | --- | --- |
| Cloudflare Workers | `src/index.js` | `export default { fetch }` | `env.ASSETS.fetch`（绑定 `./public`） |
| EdgeOne Makers（国际版） | `edge-functions/api/[[default]].js` | `export default onRequest(context)` | `edgeone.json` 的 `outputDirectory: ./public` |
| EdgeOne 站点（国内版） | `edgeone-site/index.js` | `addEventListener('fetch', …)` | 站点自身 `fetch(request)` 回源 |

三套入口都用 `caches.open('douyin-tool')` 作为缓存命名空间（同源实例内互相隔离于默认站点缓存），IP 来源分别是 `cf-connecting-ip` / `request.eo.clientIp` / `request.eo.clientIp`。

### 手动部署

```bash
# token 来自 EdgeOne 控制台 API Token
export EDGEONE_PAGES_API_TOKEN=<token>

# 1. link 项目（项目不存在且 --mode auto 时会自动新建）
npx edgeone makers link -t "$EDGEONE_PAGES_API_TOKEN" -n douyin-tool -a overseas --mode auto --skip-env-sync --json

# 2. 写运行时环境变量（运行时名；仓库 Variables 里用 EO_ 前缀）
npx edgeone makers env set SITE_NAME "小窝工具箱" -e production -t "$EDGEONE_PAGES_API_TOKEN"
npx edgeone makers env set SITE_CONFIG '<一行 JSON，siteUrl 换成 EdgeOne 地址>' -e production -t "$EDGEONE_PAGES_API_TOKEN"

# 3. 构建：把 public 与 edge-functions/ 编译进 .edgeone/
npm run build-eo          # 等价 edgeone makers build

# 4. 部署：上传 .edgeone/
npm run deploy-eo -- -a overseas   # 等价 edgeone makers deploy ./ -n douyin-tool -e production
# -a global | overseas | chinese-mainland 选择加速区域，国际版站点用 overseas
```

国内版同样走 Makers CLI，只是区域用 `chinese-mainland`、项目与 token 独立（见「GitHub Actions 自动部署（EdgeOne）」）；CI 已自动化，手动部署见下「EdgeOne Makers（国内版）」。若国内站点没有走 Makers，仍可用控制台「边缘函数」贴入口文件的方式（见下「EdgeOne 站点边缘函数（国内版，备用」）。

### EdgeOne Makers（国际版）

`edgeone.json` 已声明输出目录与全部安全响应头（CSP / HSTS / nosniff / frame-ancestors 等），lint 会校验这些关键指令没有被改动。构建与部署命令见上文「手动部署」。

`edgeone makers deploy <目录>` 传了目录参数就会跳过自动构建、直接上传该目录内容。
必须传 `./`（或 `.edgeone`）而不是 `./public`，否则只会上传静态文件，
不会带上 `edge-functions` 打包产物，部署后 `/api/*` 全部 404。
`edgeone makers deploy` 不传目录时也会在远端自动执行 build 再上传 `.edgeone/`，
本地显式两步（`build-eo` + `deploy-eo ./`）与 `OpenList-APIPages` 的写法一致，结果可本地检查。

Makers 的路由文件名大小写敏感，`edge-functions/api/[[default]].js` 是兜底函数，覆盖 `/api/*` 全部路径。

### EdgeOne Makers（国内版）

国内版与海外版共用 `npm run build-eo` 的构建产物，CI 里用独立 token 与独立项目走国内站 API 端点部署：

```bash
export EDGEONE_CN_API_TOKEN=<国内站 token>
export EDGEONE_PAGES_API_REGION=china
npm run build-eo
npx edgeone makers deploy ./ -n douyin-tool-cn -e production -a chinese-mainland -t "$EDGEONE_CN_API_TOKEN" --json --skip-ai-gateway-sync
```

token 来自 EdgeOne **国内站**控制台，与海外版国际站 token 不通用；`-a chinese-mainland` 固定国内区域。首次需先 `npx edgeone makers link -t "$EDGEONE_CN_API_TOKEN" -n douyin-tool-cn -a chinese-mainland --mode auto --skip-env-sync --json`，并用 `EOCN_` 前缀变量同步站点配置（`env set`）。

### EdgeOne 站点边缘函数（国内版，备用）

如果国内站点不走 Makers，可改用**边缘函数**方式，入口是 `edgeone-site/index.js`，采用
`addEventListener('fetch', event => …)` 形式（该运行时没有 `export default` 约定）。
`/api/*` 交给共享管线，其余路径 `fetch(request)` 回源到站点静态资源。

- 需要已备案域名并在腾讯云 EdgeOne 控制台创建站点；
- 在「边缘函数」里新建函数，粘贴 / 打包 `edgeone-site/index.js` 及其依赖的 `src/`；
- 绑定触发规则要让**所有页面路径**经过该函数（至少 `/`、`*.html`、`/llms.txt`、`/robots.txt`、`/sitemap.xml`、`/site.webmanifest`），不能只绑 `/api/*`。入口对 `/api/*` 走共享管线，其余路径 `fetch(request)` 回源后再注入运行时配置；只绑 `/api/*` 会让静态页面拿不到动态品牌。
- `edge-functions/` 目录只给 Makers 用，国内版站点不要把它当作入口。
- 运行时变量在控制台「边缘函数 → 变量 / 环境变量」里设置，入口从 `globalThis.env` / `globalThis.__SITE_CONFIG_ENV__` 读取；变量在实例冷启动时注入，改完重新部署一次（或等实例重建）后生效。`SITE_CONFIG` 同样可用（一行 JSON）。

#### EdgeOne 运行时兼容性（2026-12 实测）

EO 边缘函数运行时与 Cloudflare Workers 有两处差异，代码已适配——① `request.body` 流可能被锁定或立即关闭，`readLimitedText()` 探测失败时自动回退 `request.text()`；② `AbortSignal.timeout()` 未实现，所有上游 fetch 用 `timeoutSignal()`（AbortController + setTimeout）代替。使用低于此修复版本的部署产物时，`POST /api/parse` 会返回 400、抖音解析返回 502，重新 `npm run build-eo` + 部署即可。

### GitHub Actions 自动部署（EdgeOne）

变量不用去 EdgeOne 控制台手填，留在 GitHub 仓库 Variables 里即可（海外版用 `EO_`、国内版用 `EOCN_` 前缀，与 Cloudflare 侧分开，见「Cloudflare 与 EdgeOne 变量分开配置」）；`ci-deploy.yml` 与 `refresh-seeds.yml` 每次部署时把 `EO_*` / `EOCN_*`（回退裸名）非空值分别同步到 EdgeOne 海外版与国内版项目的 `production` 环境。两版用各自独立的 API Token（`EDGEONE_PAGES_API_TOKEN` / `EDGEONE_CN_API_TOKEN`）和独立项目，国内版走 `chinese-mainland` 区域。

#### EdgeOne 首次配置（GitHub 侧，一次性）

1. 在仓库 **Settings → Secrets and variables → Actions → Secrets** 新建 `EDGEONE_PAGES_API_TOKEN`（国际站 API Token，海外版用）与 `EDGEONE_CN_API_TOKEN`（国内站 API Token，国内版用）。国际站与国内站是两套独立账号，token 不通用，需分别到各自控制台生成。
2. 在 **Variables** 新建 `EDGEONE_PROJECT`（海外项目名，默认 `douyin-tool`）、`EDGEONE_AREA`（默认 `overseas`）、`EDGEONE_LINK_MODE`（默认 `auto`）、`EDGEONE_CN_PROJECT`（国内项目名，默认 `douyin-tool-cn`），需要改默认值时才建。
3. 在 **Variables** 新建 `EO_SITE_CONFIG` 与 `EOCN_SITE_CONFIG`，各粘贴上面「一行版实例」的一行 JSON，并把里面的 `siteUrl` 分别换成 EdgeOne 海外版与国内版站点地址；需要覆盖个别字段时再按需新建 `EO_*` / `EOCN_*` 单变量（单变量优先）。两版仅共用裸变量时才建 `SITE_CONFIG` / `SITE_NAME`。

用 `gh` CLI 一次配完（`EO_SITE_CONFIG` 照抄「一行版实例」，只把 `siteUrl` 等地址换成 EdgeOne 站点地址）：

```bash
gh secret set EDGEONE_PAGES_API_TOKEN -R <owner>/<repo> --body "<intl-token>"
gh secret set EDGEONE_CN_API_TOKEN -R <owner>/<repo> --body "<cn-token>"
gh variable set EDGEONE_PROJECT -R <owner>/<repo> --body "douyin-tool"
gh variable set EDGEONE_AREA -R <owner>/<repo> --body "overseas"
gh variable set EDGEONE_LINK_MODE -R <owner>/<repo> --body "auto"
gh variable set EDGEONE_CN_PROJECT -R <owner>/<repo> --body "douyin-tool-cn"
gh variable set EO_SITE_CONFIG -R <owner>/<repo> --body '{"siteName":"小窝工具箱","brandName":"小窝工具箱","brandEn":"DK Tools","siteUrl":"https://dk-toolc.aixlin.de","description":"小窝工具箱（dk-toolc.aixlin.de）：抖音、快手一键解析，粘贴分享口令即可查看作品与图文、评论区、账号主页、直播间，支持多画质视频、封面、音频和原图下载。游客模式，无需登录，媒体直连平台 CDN。","keywords":"抖音解析,快手解析,抖音去水印,快手去水印,视频下载,图文下载,直播解析,抖音弹幕,小窝工具箱","author":"小窝工具箱","upstreamRepoUrl":"https://github.com/xhynice/douyin-tool-cloudflare","faviconUrl":"/favicon.svg","manifestUrl":"/site.webmanifest","shortName":"小窝"}'
gh variable set EOCN_SITE_CONFIG -R <owner>/<repo> --body '{"siteName":"小窝工具箱","brandName":"小窝工具箱","brandEn":"DK Tools","siteUrl":"https://<国内版地址>","description":"小窝工具箱（dk-toolc.aixlin.de）：抖音、快手一键解析，粘贴分享口令即可查看作品与图文、评论区、账号主页、直播间，支持多画质视频、封面、音频和原图下载。游客模式，无需登录，媒体直连平台 CDN。","keywords":"抖音解析,快手解析,抖音去水印,快手去水印,视频下载,图文下载,直播解析,抖音弹幕,小窝工具箱","author":"小窝工具箱","upstreamRepoUrl":"https://github.com/xhynice/douyin-tool-cloudflare","faviconUrl":"/favicon.svg","manifestUrl":"/site.webmanifest","shortName":"小窝"}'
```

#### EdgeOne 部署步骤（每次改动后）

部署已并入 `ci-deploy.yml`，`deploy-cf`、`deploy-eo`（海外）、`deploy-eo-cn`（国内）三个 job 并行、互不等待；三者都在 `test` job 通过后触发，各自独立判断凭据，某一路没配密钥只跳过自己那一路、不影响其他路，也不会让 workflow 失败。三路分别用 `CLOUDFLARE_*`、`EDGEONE_PAGES_API_TOKEN`（海外）、`EDGEONE_CN_API_TOKEN`（国内）。每周的 **Refresh guest seeds & deploy** 刷新完 `src/seeds.js` 并有变化时仍会单独走一遍三路部署。

1. `git push origin main`，或到 **Actions → CI & deploy → Run workflow** 手动触发；
2. `npm ci`；
3. `Check EdgeOne credentials` 检查 `secrets.EDGEONE_PAGES_API_TOKEN`（海外）与 `Check EdgeOne CN credentials` 检查 `secrets.EDGEONE_CN_API_TOKEN`（国内），未配置的那一版后续步骤全部跳过并打 `::notice::`，workflow 仍成功结束；
4. `Link EdgeOne project` / `Link EdgeOne CN project` 执行 `edgeone makers link -n <项目> -a <区域> --mode auto --skip-env-sync --json` 写入 `.edgeone/project.json`（3 次重试）；海外区域取 `EDGEONE_AREA`（默认 `overseas`），国内固定 `chinese-mainland`，国内步骤用 `EDGEONE_PAGES_API_REGION=china` 走国内站 API 端点；
5. `Sync site variables to EdgeOne` / `Sync site variables to EdgeOne CN` 把仓库 Variables 里的 `EO_SITE_CONFIG` / `EOCN_SITE_CONFIG`（回退 `SITE_CONFIG`）与 14 个 `EO_*` / `EOCN_*` 站点单变量（回退裸名）逐个 `edgeone makers env set` 到对应项目的 `production` 环境（空值跳过）；
6. `Build EdgeOne output` / `Build EdgeOne CN output` 执行 `npm run build-eo` 生成 `.edgeone/`；
7. `Deploy to EdgeOne Makers` / `Deploy to EdgeOne CN` 执行 `edgeone makers deploy ./ -n <项目> -e production -a <区域> --json --skip-ai-gateway-sync` 上传；
8. 看 workflow 日志确认 link / env set / build / deploy 各步成功；改完变量同样跑一次部署（或等下一次 push），EO 变量在冷启动时注入，才会生效。

`auto` 模式在项目不存在时会自动新建 upload 项目（对应报错 `PROJECT_NOT_FOUND`）；如果不想让 CI 新建，
把 `vars.EDGEONE_LINK_MODE` 改成 `link_existing`，并先在 EdgeOne 控制台创建同名项目，或把
`vars.EDGEONE_PROJECT` 设为控制台里已有的项目名。`create_upload` 在项目已存在时会报 `PROJECT_ALREADY_EXISTS`。

EdgeOne Pages 控制台也支持连接 GitHub 自动部署（官方说明：<https://edgeone.ai/products/pages>，
快速上手 <https://edgeone.ai/document/54208>），当前仓库采用上面的 Actions 方式；如果改用控制台连接，
填写：安装命令 `npm install`、构建命令 `npm run build-eo`、输出目录 `public`、根目录 `./`、
Node 版本 22，站点变量在控制台「环境变量」里设置。

## 自动化维护

### GitHub Releases 自动打包

`ci-deploy.yml` 的 `release` job 在 `test` 通过后与三路部署并行执行（push `main`、push `v*` tag 或手动触发都会跑）：

- **Release 正文**：自动抽取 `CHANGELOG.md` 中 `package.json` 当前版本的 `## X.Y.Z` 段落；`scripts/lint.mjs` 会校验 `package.json` 升版本时 `CHANGELOG.md` 必须有对应条目，漏写直接测试失败。
- **tag 与 Release 名**：`v<版本>`（例如 `v1.12.0`）。同版本 Release 已存在时，push `main` 只跳过不覆盖；push 同版本 `v*` tag 只覆盖上传附件。需要发新版时先改 `package.json` `version` + 补 `CHANGELOG.md` 再 push。
- **附件**：`douyin-tool-<版本>.zip`（完整源码与 `public/`、`src/` 等部署所需文件，解压后 `npm ci` 即可部署）和 `SHA256SUMS.txt`。
- 本地预览打包产物：`npm run release:pack`，结果在 `dist/`（不提交仓库）。

### 线上健康检查

`.github/workflows/health-check.yml` 每 6 小时运行一次，也可以手动触发。检查目标取 `CF_DEPLOY_URL`（回退 `DEPLOY_URL`，默认 `https://dk-toolc.aixlin.de`），Issue 标题里的站名取 `CF_SITE_NAME`（回退 `SITE_NAME`）。检查失败会创建或更新 Issue「API 健康检查失败｜小窝工具箱」，恢复后自动评论并关闭；每次上传 `health-report.md` Artifact。

### 游客 Cookie 刷新

`.github/workflows/refresh-seeds.yml` 每周一 04:00 UTC 运行，也可以在 **Actions → Refresh guest seeds & deploy → Run workflow** 手动触发：

1. Playwright 打开抖音公开页，提取 `ttwid`、`UIFID_TEMP`、`s_v_web_id`、`webid`；
2. 最多重试 3 次，成功后写回 `src/seeds.js`；
3. 有变化才提交，并部署 Cloudflare（配了 CF 凭据时）、EdgeOne 海外版（配了 `EDGEONE_PAGES_API_TOKEN` 时）与 EdgeOne 国内版（配了 `EDGEONE_CN_API_TOKEN` 时），两版 EdgeOne 各走 link → 同步站点变量 → `build-eo` → `deploy ./`；任一路未配凭据时跳过该路并打 `::notice::`，workflow 仍成功；失败时保留旧种子并开 Issue。

另有一套 `.github/workflows/refresh-toolbox-seed.yml` 与之完全解耦，每周一 04:30 UTC（北京 12:30）或手动触发，只铸新 ck 推送到外部工具站插件落盘，不写 `src/seeds.js`、不提交、不部署。`scripts/mint-toolbox-seed.mjs` 把新 seeds POST 到 `${TOOLBOX_SEED_URL}/api/douyintool/seedRefresh`，站点校验 `TOOLBOX_SEED_TOKEN` 后原子写入 `runtime/douyintool_seeds.json`，插件优先读新凭证、失败回退。需配 Variables `TOOLBOX_SEED_URL` 与 Secrets `TOOLBOX_SEED_TOKEN`（须与站点 `douyintool_seed_token` 一致），`TOOLBOX_SEED_COUNT` 默认 3；未配 URL 时直接退出，不影响原版。

### DNSHE 免费域名自动续期

`dk-toolc.aixlin.de` 是 DNSHE 的免费二级域名，按年注册。DNSHE 在**到期前 185 天**开放免费续期，API 为：

```text
POST https://api005.dnshe.com/index.php?m=domain_hub&endpoint=subdomains&action=renew
Body: {"subdomain_id": <id>}
```

`scripts/renew-domain.mjs` 会先列出账户下的域名，找到 `dk-toolc.aixlin.de`，计算剩余天数；未进入 185 天窗口时直接跳过，进入窗口后调用续期并输出新的到期时间。`.github/workflows/domain-renew.yml` 每周一 03:23 UTC 检查一次，失败会开 Issue 提醒手动续期。

首次部署时域名到期日为 `2027-12-14`，当前剩余约 365 天，因此第一次运行会显示「Not in renewal window yet」并以成功退出；窗口打开后会自动续期。

### IndexNow / 搜索引擎

- `robots.txt` 指向 `sitemap.xml`；
- `sitemap.xml` 声明首页；
- `llms.txt` 给生成式搜索引擎提供结构化站点摘要；
- 首页包含 `WebSite`、`Organization`、`WebApplication`、`FAQPage` JSON-LD；
- 部署后 `scripts/indexnow.mjs` 向 `api.indexnow.org` 提交首页，Bing / Yandex / Seznam / Naver 等会消费 IndexNow。

Google 的 sitemap 提交需要 Search Console 账户授权，仓库不会伪造提交；可在 Search Console 验证 `dk-toolc.aixlin.de` 后提交 `https://dk-toolc.aixlin.de/sitemap.xml`。百度搜索资源平台同样需要站点验证与主动推送 token。

### 自动化实测记录（2026-12-14）

四条既有 workflow 已手动触发跑通（`ci-deploy.yml` 的 `deploy-eo` / `deploy-eo-cn` job 与 `refresh-seeds.yml` 的 EdgeOne 海外/国内部署步骤尚未实测，需分别配置 `EDGEONE_PAGES_API_TOKEN` 与 `EDGEONE_CN_API_TOKEN` 后触发验证）：

| Workflow | 结果 | 关键输出 |
| --- | --- | --- |
| `CI & deploy` | ✅ success | Node 22 下 lint + 单测 + 28 项 API 测试通过，`wrangler deploy` 成功，IndexNow 返回 202 |
| `API health check` | ✅ success | 生产 10/10 通过 |
| `Refresh guest seeds & deploy` | ✅ success | 重新签发 3 个匿名游客 Cookie，自动提交并部署 |
| `DNSHE domain renew` | ✅ success | 剩余 365 天，未进入 185 天窗口，安全跳过 |
| `CI & deploy` 的 `deploy-eo` / `deploy-eo-cn` job | ⏳ 待实测 | 未配对应 token 时各自跳过并成功；配 `EDGEONE_PAGES_API_TOKEN` 验证海外 link / env set / build / deploy，配 `EDGEONE_CN_API_TOKEN` 验证国内同链路 |

> 域名真正续期要等到 2027-06 窗口打开后才能实测；当前脚本走的是「未到窗口」分支，已确认不会误报失败。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查、种子数量 |
| POST | `/api/parse` | body `{ "text": "分享口令或链接" }`；`?full=1` 同时返回详情（推荐） |
| GET | `/api/aweme?id=&fresh=` | 作品详情（视频 / 图文 / 音频 / 画质 / `video_id`） |
| GET | `/api/hot?platform=douyin&fresh=` | 抖音热榜（话题、热度值、原站落地页）；`fresh=1` 手动刷新，按 IP 限 60 秒 |
| GET | `/api/hot/topic?sentence_id=` | 热榜话题的代表作品（`aweme_id` + 作品链接），缓存 30 分钟；话题无作品或凭证过期时 404 |
| GET | `/api/comments?id=&cursor=&count=&fresh=` | 一级评论（含 `text` / `sticker` / `images`） |
| GET | `/api/replies?id=&comment_id=&cursor=&count=` | 二级回复 |
| GET | `/api/user?q=` | 抖音号 / 主页链接 / sec_uid |
| GET | `/api/user/posts?sec_uid=&cursor=&count=&fresh=` | 账号作品 |
| GET | `/api/video-url?vid=&ratio=` | 把 `video_id` 解析成无需 Referer 的 CDN 直链 |
| GET | `/api/live?rid=` | 直播间、点赞总数与多画质直链 |
| GET | `/api/live/messages?rid=&room_id=&cursor=&internal_ext=` | 直播弹幕（Protobuf 解码后的 JSON） |
| GET | `/api/ks/photo?id=&fresh=` | 快手作品（`id` 用 eid 或 photoId） |
| GET | `/api/ks/user?q=` | 快手主页，`q` 必须是 App 分享链接（裸快手号返回 `NEED_SHARE_LINK`） |
| GET | `/api/ks/live?id=&fresh=` | 快手直播，`id` 为分享链接或 `web_rid` |
| GET | `/api/ks/comments?id=&cursor=` | 快手一级评论（`cursor` 为 `pcursor`） |
| GET | `/api/ks/replies?id=&comment_id=&cursor=` | 快手二级回复 |
| GET | `/api/bili/video?id=&p=` | B站视频（`id` 为 BV/av 号或视频 URL，`p` 为分 P 序号） |
| GET | `/api/xhs/note?q=` | 小红书笔记（`q` 为笔记链接、24 位 ID 或分享口令） |
| GET | `/api/weibo/status?q=` | 微博作品（`q` 为正文 / tv 链接、fid:、mid: 或 bid） |
| GET | `/api/xigua/video?q=` | 西瓜 / 头条作品（`q` 为作品链接、16–20 位 ID 或分享口令） |
| GET | `/api/pipigx/post?q=` | 皮皮搞笑帖子（`q` 为帖子链接、纯 `pid` 或分享口令） |
| GET | `/api/pipixia/item?q=` | 皮皮虾作品（`q` 为作品链接、纯作品 ID 或分享口令） |
| GET | `/api/zuiyou/post?q=` | 最右帖子（`q` 为带 `pid` 链接、纯 `pid` 或分享口令） |
| GET | `/api/jimeng/item?q=` | 即梦 AI 作品（`q` 为作品链接、纯作品 ID 或分享口令，视频或 AI 生图） |
| GET | `/api/doubao/post?q=` | 豆包 AI 分享（`q` 为分享链接、纯 `share_id` 或分享口令；可选环境变量 `DOUBAO_COOKIE` 用于少数无公开播放信息的视频换原画） |
| GET | `/api/netease/song?q=` | 网易云音乐单曲（`q` 为单曲链接、纯歌曲 ID 或分享口令） |
| GET | `/api/media/proxy?url=` | 白名单媒体流式中转（带平台 Referer、透传 Range、返回 `access-control-allow-origin: *`；白名单后缀含 `byteimg.com`、`douyinstatic.com`、`douyinpic.com`、`douyincdn.com`、`zjcdn.com`、`vlabvod.com`、`doubaocdn.com`、`doubao.com`、`music.126.net`、`music.163.com` 及各扩展平台 CDN） |

错误统一返回 `{ "error": "...", "code": "..." }`，HTTP 状态码对应 400 / 404 / 405 / 413 / 429 / 502 / 504。

## 媒体直连与中转

- 抖音、快手与 B站：视频、封面、音频、图文的 CDN 直链允许跨域且带 `Access-Control-Allow-Origin: *`，在浏览器直接播放与下载，不消耗 Worker 流量。
- 抖音视频部分 CDN 地址会拒绝不带 `Referer: https://www.douyin.com/` 的请求，浏览器页面无法伪造这个头。因此预览使用 `iesdouyin.com/aweme/v1/play/` 播放端点，下载前由 `/api/video-url` 解析出最终 CDN 地址；该地址允许跨域且不校验 Referer。
- 小红书、微博、西瓜 / 头条、皮皮搞笑、皮皮虾、最右、即梦 AI、豆包 AI、网易云音乐：CDN 跨域策略或 Referer 校验不允许网页直接 `fetch`，预览与下载统一走 `/api/media/proxy` 流式中转（只透传字节与 Range，不转码；ZIP 打包仍在浏览器内完成）。
- 直播 HLS 的 m3u8 与 TS 分片允许跨域，`hls.js` 直连抖音 CDN 播放。

跨域 `<a download>` 的 `download` 属性通常会被忽略，所以下载按钮先在浏览器内 `fetch` CDN 文件，转成同源 Blob URL 再触发下载。超大视频会占用设备内存；失败时保留解析结果并提示。

## 适配抖音变更

抖音前端接口会变化。易变点集中在：

- `src/lib/douyin.js`：接口路径、查询字段、Referer、数据归一化；
- `src/lib/device.js`：浏览器指纹与公共 query 参数顺序；
- `src/lib/abogus.js` / `secsdk.js`：签名算法；
- `src/lib/proto.js`：直播弹幕消息类型；
- `src/seeds.js`：游客 Cookie；
- `src/lib/kuaishou.js`：快手 SSR 页的 `window.INIT_STATE` 结构与 H5 评论接口字段（页面上层键名是混淆的，取值一律走 `findDeep` 谓词，结构变了先改谓词）。

修改后跑 `npm test`，用真实作品 / 账号 / 直播间回归。若接口返回 `status_code=2483` 或空响应，优先检查 Cookie 种子和参数顺序，再检查签名。

## 已知限制

- 抖音可能对 Cloudflare 出口 IP 做风控；如果线上 `/api/aweme` 返回 502 / 空响应，先换种子、检查 Cloudflare 账户区域，再考虑自建出口。项目不绕过登录或付费权限。
- 直播间是否可播放取决于主播是否开播、平台是否下发 HLS；下播后显示「直播已结束」。
- 评论 / 回复只能取平台公开数据；删除、审核中、仅作者可见的评论不会出现。
- **快手弹幕不可用（游客）**：弹幕必须先取令牌 `GET https://live.kuaishou.com/live_api/liveroom/websocketinfo?liveStreamId=<id>`，游客请求固定返回 `{"data":{"result":2}}`、不下发 `token`（实测 3 个在播房间，最高 1603 人在看，全部 result:2）。没有令牌时进房帧会被服务端以 1006 断开，这才是「连上就被踢」的根因，不是 Cloudflare 的网络限制；`livejs-ws.kuaishou.cn` 另有 CF 不信任的私有证书链（525），`/rest/wd/live/comment/list` 等 REST 兜底全部 404。要弹幕必须带登录票据，或在 CF 之外挂 sidecar。
- 快手只有首屏作品（约 15 条）：更多作品、搜索需要 `__NS_hxfalcon` 签名，游客路线拿不到。
- 快手粉丝 / 关注 / 作品数不下发（`ownerCount` 在 CF 变体里缺失），页面显示说明文案而不是 0。
- 批量打开多个直链可能被浏览器拦截，需要允许弹窗；建议优先「复制全部链接」。
- 本地历史与 30 分钟结果缓存只保存在浏览器 `localStorage`，不会上传到 Worker。
- 下载使用浏览器 `fetch` + Blob，超大视频受设备内存限制；超过 120MB 会在进度卡提示。
- 页面通过 `_headers` 下发 CSP（`script-src 'self'`）；主题初始化在独立 `theme.js`，不要把内联 `<script>` 写回 `index.html`。
- 接口限流是单实例内存计数，多实例下实际额度会高于 150 次/分钟；它只用于抑制脚本突发。
- 线上健康检查依赖抖音远端和测试作品 / 直播间；作品被删除或房间下播属于预期变化，可用 Variables 覆盖 `HEALTH_VIDEO`、`HEALTH_IMAGE`、`HEALTH_USER`、`HEALTH_LIVE_RID`。
- **Cloudflare 托管 robots.txt**：生产 `robots.txt` 由 Cloudflare 边缘自动前置一段 `# BEGIN Cloudflare Managed content`，其中对 `Baiduspider`、`GPTBot`、`ClaudeBot`、`Google-Extended` 等配置了 `Disallow: /`。源站 `public/robots.txt` 的 `Allow` 与 `Sitemap` 虽然保留在文件末尾，但会被这段托管规则覆盖。当前 API Token 没有 Bot Management 权限，无法通过 API 关闭，需要在 Cloudflare Dashboard 的 **AI Crawl Control / AI Crawler and Agent access policies** 中关闭托管 robots，或允许百度与生成式搜索爬虫；否则百度与多数 AI 搜索引擎无法抓取本站。此为唯一未闭环的 SEO/GEO 项。
- 本项目仅供个人学习、内容备份与研究，请尊重创作者版权与抖音服务条款，不要用于批量抓取、商业分发或绕过平台限制。
