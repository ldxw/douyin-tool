# 小黄鸭工具站 · Duck Tools

> 抖音 / 快手作品、图文、评论、账号、直播解析下载。Cloudflare Workers + 零依赖前端，游客模式，无需登录。

**在线站点：<https://dytool.cc.cd/>**

[![CI & deploy](https://github.com/xhynice/douyin-tool-cloudflare/actions/workflows/ci-deploy.yml/badge.svg)](https://github.com/xhynice/douyin-tool-cloudflare/actions/workflows/ci-deploy.yml)
[![API health check](https://github.com/xhynice/douyin-tool-cloudflare/actions/workflows/health-check.yml/badge.svg)](https://github.com/xhynice/douyin-tool-cloudflare/actions/workflows/health-check.yml)

小黄鸭工具站是一个可直接部署在 **Cloudflare Workers 免费版** 的抖音工具站：分享口令 / 作品链接解析、多画质视频、封面、音频、单图 / 多图图文、层级评论、抖音号作品、批量直链、直播间多画质与实时弹幕。

前端是零依赖的原生 HTML / CSS / JS，黄色小鸭品牌、浅色 / 深色主题、320px 起的响应式布局；媒体字节直连抖音 CDN，不经过 Worker 转发。Worker 只做签名、JSON 归一化和「视频直链解析」这一步轻量跳转。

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

快手侧全部走 `c.kuaishou.com` 的 SSR 分享页与 H5 接口，不依赖签名：

- 作品：`/fw/photo/{eid}` 的 `window.INIT_STATE`；
- 账号：`/fw/user/{kwaiId}`，必须保留 App 分享时的 `shareToken` 等 query；
- 直播：`/fw/live/{web_rid}`，同上；
- 评论：`POST /rest/wd/photo/comment/list`（GET 只返回空 `{"result":1}`，必须 POST + JSON + 游客 `did`；带 `rootCommentId` 即二级回复）。

已知边界：`www.kuaishou.com`、`m.gifshow.com` 从 Cloudflare 出口是 522，因此一律重写到 `c.kuaishou.com`；`www.kuaishou.com/f/xxx` 只读 302 的 Location，再规范成 `/fw/photo/{eid}`。快手直播弹幕网关 `livejs-ws.kuaishou.cn` 在 443 使用 CF 不信任的证书链（525），80 端口可以完成 Upgrade 但进房帧会被服务端直接断开（1006）；REST 侧 `/rest/k/photo/comment/list` 返回 400002 风控，因此弹幕在纯 CF 路线下不可用，页面显示明确提示。

## 功能

- **作品解析**：粘贴分享口令、`v.douyin.com` 短链、`douyin.com/video|note` 链接，自动提取作品。
- **视频**：封面、原声、15 档官方画质（H.264 / H.265 / 带水印原片），可预览或下载。
- **图文**：单图 / 多图网格、图片预览、逐张下载、全部图片批量下载。
- **评论**：一级评论分页、二级回复展开与继续加载；抖音展示文本表情、表情包与评论图片，快手为纯文字 + 地区 + 点赞。
- **账号**：抖音号 / 主页链接 / `sec_uid` 查询，资料卡、直播状态、作品网格、视频 / 图文筛选、批量选择。
- **直播**：房间信息、点赞总数、多画质 HLS 直链、浏览器内 HLS 播放、FLV 直链、实时弹幕（聊天 / 礼物 / 进场筛选）；支持直播口令与 `v.douyin.com` 直播短链。
- **真正下载**：浏览器 `fetch` 抖音 CDN → Blob → `download`，不经过 Worker 转发。视频下载前通过 `/api/video-url` 换取不需要 Referer 的 CDN 地址，避免 403。
- **作品标题命名**：`标题-1080p.mp4`、`标题-封面.jpg`、`标题-音频.mp3`、`标题-1.jpg`；去掉 `#` 标记，按 Unicode 码点截断，避免切断 emoji。
- **下载进度**：底部固定进度卡显示文件名、已接收 / 总大小、百分比；无 `Content-Length` 时显示持续动画；超过 120MB 提示「需缓存完成后保存」。
- **移动端**：顶部导航累计滚动 26px 收起、反向 10px 恢复，慢速滑动也能触发；切 Tab、回到页首、聚焦输入框自动显示。
- **本地历史与缓存**：最近解析记录、30 分钟结果缓存只存在浏览器 `localStorage`，刷新或从下载页返回可恢复。
- **游客模式**：匿名 Cookie 种子池轮换、失败重试、自动降级，不需要登录任何平台。
- **一次请求拿到结果**：`POST /api/parse?full=1` 把「解析短链 + 取详情」合并成一次往返；快手短链解析结果缓存 30 分钟，作品详情缓存 10 分钟，账号查询后预热前 3 条作品，评论随解析预热，重复打开基本是边缘缓存命中。
- **安全边界**：只接受抖音域名；短链逐跳校验、最多 4 跳、总预算 15 秒；请求体 16KB 上限；只读接口拒绝非 GET/HEAD；按 IP 150 次/分钟轻量限流；500 不泄漏堆栈。

## 目录

```
douyin-tool/
├─ src/
│  ├─ index.js            # Worker 路由 + Cache API + 限流
│  ├─ seeds.js            # 游客 Cookie 种子池（匿名凭证）
│  ├─ live-guard.js       # 直播 ticket-guard 本地公钥
│  └─ lib/
│     ├─ douyin.js        # 抖音接口、签名请求、数据归一化、域名白名单
│     ├─ abogus.js        # a_bogus（SM3 / RC4 / 自定义 Base64）
│     ├─ secsdk.js        # x-secsdk-web-signature
│     ├─ sm3.js / md5.js  # 纯 JS 哈希
│     ├─ device.js        # 浏览器指纹参数
│     └─ proto.js         # 直播 Protobuf wire 解码
├─ public/
│  ├─ index.html          # SEO / GEO meta、JSON-LD、品牌与功能说明
│  ├─ styles.css
│  ├─ app.js
│  ├─ theme.js            # 首屏前应用深浅色，避免闪烁
│  ├─ favicon.svg
│  ├─ og-cover.png        # 1200×630 社交分享图
│  ├─ robots.txt
│  ├─ sitemap.xml
│  ├─ llms.txt            # 面向生成式搜索引擎的站点摘要
│  ├─ site.webmanifest
│  ├─ dytoolcccd2026.txt  # IndexNow 校验文件
│  ├─ _headers            # CSP / HSTS / 缓存头
│  └─ assets/hls.min.js   # 本地 hls.js，仅直播播放时懒加载
├─ scripts/
│  ├─ mint-seeds.mjs      # 用真实浏览器刷新游客 Cookie
│  ├─ test-api.mjs        # 20 项真实作品 / 账号 / 直播端到端测试
│  ├─ check-health.mjs    # 线上接口健康检查（生成 health-report.md）
│  ├─ renew-domain.mjs    # DNSHE 免费域名自动续期
│  └─ indexnow.mjs        # 部署后提交 URL 到 IndexNow
├─ .github/workflows/
│  ├─ ci-deploy.yml       # 本地 Worker 测试 + 部署 + IndexNow
│  ├─ health-check.yml    # 每 6 小时线上健康检查
│  ├─ refresh-seeds.yml   # 每周刷新游客 Cookie
│  └─ domain-renew.yml    # 每周检查 dytool.cc.cd 续期窗口
├─ wrangler.toml
└─ package.json
```

## 本地开发

要求 Node.js 22.19+（Wrangler 4 的硬性要求）。

```bash
npm install
npm run dev          # http://127.0.0.1:8787
```

另开一个终端跑真实数据测试：

```bash
npm test
# 或 BASE=http://127.0.0.1:8787 node scripts/test-api.mjs
```

测试共 **20 项**，覆盖健康检查、作品 / 直播链接解析、作品 15 档画质、`video_id`、`/api/video-url`、非法画质、图文、评论富媒体、二级回复、账号资料 / 作品、直播、非抖音链接、伪域名、超长文本、分块 60KB、405 和直播参数校验。测试对象是公开作品与公开账号；直播间下播时接口仍可访问，不判定为故障。

部署后跑线上健康检查：

```bash
BASE_URL=https://dytool.cc.cd npm run health
```

检查覆盖首页、`/api/health`、作品链接解析、作品 / 图文、视频直链解析、评论、账号资料 / 作品、直播间和弹幕；失败自动重试，报告写入 `health-report.md`。

## 部署到 Cloudflare Workers

### 手动部署

```bash
npx wrangler login
npx wrangler deploy
```

`wrangler.toml` 已配置：

- `name = "xiaohuangya-tool"`
- `main = "src/index.js"`
- `compatibility_date = "2026-12-01"`
- `[assets] directory = "./public" binding = "ASSETS"`
- `routes = [{ pattern = "dytool.cc.cd", custom_domain = true }]`

自定义域 `dytool.cc.cd` 需要已在同一个 Cloudflare 账户中激活。首次部署会自动创建 DNS 记录并签发证书。

### GitHub Actions 自动部署

`.github/workflows/ci-deploy.yml` 在推送到 `main` 时运行：

1. `npm ci`；
2. 启动本地 `wrangler dev`；
3. 跑 20 项 API 测试；
4. 测试通过后 `wrangler deploy` 到生产；
5. 调用 IndexNow 提交首页 URL。

需要在仓库 **Settings → Secrets and variables → Actions** 配置：

| 名称 | 类型 | 用途 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | Workers Scripts / Routes / DNS 编辑权限 |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | Cloudflare 账户 ID |
| `DNSHE_API_KEY` | Secret | DNSHE 域名列表与续期 |
| `DNSHE_API_SECRET` | Secret | DNSHE 域名列表与续期 |
| `DEPLOY_URL` | Variable | 默认 `https://dytool.cc.cd` |
| `INDEXNOW_KEY` | Variable | 默认 `dytoolcccd2026` |

> 所有密钥只放在 GitHub Secrets，不写入仓库、不进构建产物、不出现在日志。`src/seeds.js` 是匿名游客 Cookie，不含账号密码。

## 自动化维护

### 线上健康检查

`.github/workflows/health-check.yml` 每 6 小时运行一次，也可以手动触发。检查失败会创建或更新 Issue「API 健康检查失败｜小黄鸭工具站」，恢复后自动评论并关闭；每次上传 `health-report.md` Artifact。

### 游客 Cookie 刷新

`.github/workflows/refresh-seeds.yml` 每周一 04:00 UTC 运行：

1. Playwright 打开抖音公开页，提取 `ttwid`、`UIFID_TEMP`、`s_v_web_id`、`webid`；
2. 最多重试 3 次，成功后写回 `src/seeds.js`；
3. 有变化才提交并部署；失败时保留旧种子并开 Issue。

### DNSHE 免费域名自动续期

`dytool.cc.cd` 是 DNSHE 的免费二级域名，按年注册。DNSHE 在**到期前 185 天**开放免费续期，API 为：

```text
POST https://api005.dnshe.com/index.php?m=domain_hub&endpoint=subdomains&action=renew
Body: {"subdomain_id": <id>}
```

`scripts/renew-domain.mjs` 会先列出账户下的域名，找到 `dytool.cc.cd`，计算剩余天数；未进入 185 天窗口时直接跳过，进入窗口后调用续期并输出新的到期时间。`.github/workflows/domain-renew.yml` 每周一 03:23 UTC 检查一次，失败会开 Issue 提醒手动续期。

首次部署时域名到期日为 `2027-12-14`，当前剩余约 365 天，因此第一次运行会显示「Not in renewal window yet」并以成功退出；窗口打开后会自动续期。

### IndexNow / 搜索引擎

- `robots.txt` 指向 `sitemap.xml`；
- `sitemap.xml` 声明首页；
- `llms.txt` 给生成式搜索引擎提供结构化站点摘要；
- 首页包含 `WebSite`、`Organization`、`WebApplication`、`FAQPage` JSON-LD；
- 部署后 `scripts/indexnow.mjs` 向 `api.indexnow.org` 提交首页，Bing / Yandex / Seznam / Naver 等会消费 IndexNow。

Google 的 sitemap 提交需要 Search Console 账户授权，仓库不会伪造提交；可在 Search Console 验证 `dytool.cc.cd` 后提交 `https://dytool.cc.cd/sitemap.xml`。百度搜索资源平台同样需要站点验证与主动推送 token。

### 自动化实测记录（2026-12-14）

四条 workflow 均已手动触发跑通：

| Workflow | 结果 | 关键输出 |
| --- | --- | --- |
| `CI & deploy` | ✅ success | Node 22 下 20 项 API 测试通过，`wrangler deploy` 成功，IndexNow 返回 202 |
| `API health check` | ✅ success | 生产 10/10 通过 |
| `Refresh guest seeds & deploy` | ✅ success | 重新签发 3 个匿名游客 Cookie，自动提交并部署 |
| `DNSHE domain renew` | ✅ success | 剩余 365 天，未进入 185 天窗口，安全跳过 |

> 域名真正续期要等到 2027-06 窗口打开后才能实测；当前脚本走的是「未到窗口」分支，已确认不会误报失败。

### 已知限制：Cloudflare 托管 robots.txt

生产 `robots.txt` 由 Cloudflare 边缘自动前置一段 `# BEGIN Cloudflare Managed content`，其中对 `Baiduspider`、`GPTBot`、`ClaudeBot`、`Google-Extended` 等配置了 `Disallow: /`。源站 `public/robots.txt` 的 `Allow` 与 `Sitemap` 虽然保留在文件末尾，但会被这段托管规则覆盖。

当前 API Token 没有 Bot Management 权限，无法通过 API 关闭。需要在 Cloudflare Dashboard 的 **AI Crawl Control / AI Crawler and Agent access policies** 中关闭托管 robots，或允许百度与生成式搜索爬虫；否则百度与多数 AI 搜索引擎无法抓取本站。此为唯一未闭环的 SEO/GEO 项。

## API

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查、种子数量 |
| POST | `/api/parse` | body `{ "text": "分享口令或链接" }` |
| GET | `/api/aweme?id=&fresh=` | 作品详情（视频 / 图文 / 音频 / 画质 / `video_id`） |
| GET | `/api/comments?id=&cursor=&count=&fresh=` | 一级评论（含 `text` / `sticker` / `images`） |
| GET | `/api/replies?id=&comment_id=&cursor=&count=` | 二级回复 |
| GET | `/api/user?q=` | 抖音号 / 主页链接 / sec_uid |
| GET | `/api/user/posts?sec_uid=&cursor=&count=&fresh=` | 账号作品 |
| GET | `/api/video-url?vid=&ratio=` | 把 `video_id` 解析成无需 Referer 的 CDN 直链 |
| GET | `/api/live?rid=` | 直播间、点赞总数与多画质直链 |
| GET | `/api/live/messages?rid=&room_id=&cursor=&internal_ext=` | 直播弹幕（Protobuf 解码后的 JSON） |

错误统一返回 `{ "error": "...", "code": "..." }`，HTTP 状态码对应 400 / 404 / 405 / 413 / 429 / 502 / 504。

## 为什么媒体不走服务器

- 作品视频、封面、音频、图文的 CDN 直链在浏览器直接打开 / 播放；Worker 只返回签名后的 JSON，不转发媒体字节。
- 抖音视频 CDN 会拒绝不带 `Referer: https://www.douyin.com/` 的请求，浏览器页面无法伪造这个头。因此预览使用 `iesdouyin.com/aweme/v1/play/` 播放端点，下载前由 `/api/video-url` 解析出最终 CDN 地址；该地址允许跨域且不校验 Referer。
- 直播 HLS 的 m3u8 与 TS 分片允许跨域，`hls.js` 直连抖音 CDN 播放。
- Worker 不代理、不转码、不打包 ZIP；带宽和 CPU 压力在抖音 CDN 与用户浏览器侧。

跨域 `<a download>` 的 `download` 属性通常会被忽略，所以下载按钮先在浏览器内 `fetch` CDN 文件，转成同源 Blob URL 再触发下载。超大视频会占用设备内存；失败时保留解析结果并提示。

## 适配抖音变更

抖音前端接口会变化。易变点集中在：

- `src/lib/douyin.js`：接口路径、查询字段、Referer、数据归一化；
- `src/lib/device.js`：浏览器指纹与公共 query 参数顺序；
- `src/lib/abogus.js` / `secsdk.js`：签名算法；
- `src/lib/proto.js`：直播弹幕消息类型；
- `src/seeds.js`：游客 Cookie。

修改后跑 `npm test`，用真实作品 / 账号 / 直播间回归。若接口返回 `status_code=2483` 或空响应，优先检查 Cookie 种子和参数顺序，再检查签名。

## 已知限制

- 抖音可能对 Cloudflare 出口 IP 做风控；如果线上 `/api/aweme` 返回 502 / 空响应，先换种子、检查 Cloudflare 账户区域，再考虑自建出口。项目不绕过登录或付费权限。
- 直播间是否可播放取决于主播是否开播、平台是否下发 HLS；下播后显示「直播已结束」。
- 评论 / 回复只能取平台公开数据；删除、审核中、仅作者可见的评论不会出现。
- 批量打开多个直链可能被浏览器拦截，需要允许弹窗；建议优先「复制全部链接」。
- 本地历史与 30 分钟结果缓存只保存在浏览器 `localStorage`，不会上传到 Worker。
- 下载使用浏览器 `fetch` + Blob，超大视频受设备内存限制；超过 120MB 会在进度卡提示。
- 页面通过 `_headers` 下发 CSP（`script-src 'self'`）；主题初始化在独立 `theme.js`，不要把内联 `<script>` 写回 `index.html`。
- 接口限流是单实例内存计数，多实例下实际额度会高于 150 次/分钟；它只用于抑制脚本突发。
- 线上健康检查依赖抖音远端和测试作品 / 直播间；作品被删除或房间下播属于预期变化，可用 Variables 覆盖 `HEALTH_VIDEO`、`HEALTH_IMAGE`、`HEALTH_USER`、`HEALTH_LIVE_RID`。
- 本项目仅供个人学习、内容备份与研究，请尊重创作者版权与抖音服务条款，不要用于批量抓取、商业分发或绕过平台限制。
