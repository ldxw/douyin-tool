# 更新日志

## 1.3.4 — 2026-12-15

**静态托管下的前端运行时配置**

- 新增 `public/site-config-client.js`：浏览器侧拉取 `/api/site-config` 后，把 10 个站点变量应用到 `title`、meta description/keywords/author、canonical、og/twitter、JSON-LD、品牌文本、FAQ 标题、页脚与仓库链接（`textContent` / `setAttribute` 写入）。
- `public/app.js` 启动时调用 `loadSiteConfig()`，`SITE_CONFIG` 从 4 字段扩到完整 10 字段，切 Tab 时的标题也跟随 `siteName`。
- `public/index.html` 补齐 `#ld-json`、`#faq-login-summary`、`#footer-brand`、`#footer-site-link`、`#repo-link`、`#upstream-link` 等锚点 id，资源版本号升到 `?v=1.3.4`。
- `_headers` 与 `edgeone.json` 为 `/site-config-client.js` 增加 `Cache-Control: max-age=300`。
- 新增 4 组 `site-config-client` 纯函数单测（默认值一致、合并、派生、JSON-LD 替换）。

## 1.3.3 — 2026-12-14

**文案与定位**

- 首页主标语改为「抖音 / 快手，一键解析！」；`title`、`og:title`、`twitter:title`、JSON-LD 同步为双平台。
- 一个输入框自动识别平台与类型（作品 / 图文 / 账号 / 直播间），不再需要先选 Tab 再粘贴。
- 清除前端残留的抖音专属文案：下载进度、CDN 提示、昵称兜底、批量直链说明、历史记录副标题。

**代码质量**

- `src/index.js`：新增 `readThrough()` 统一「缓存 / 绕过缓存」两条分支，6 个路由去重；长 URL 缓存键用 53 位哈希收敛；快手直播缓存键按房间号归一（分享链接 700+ 字符不再进键）。
- `src/lib/kuaishou.js`：删除重复正则与后面的重复 `safeId` 定义；`isShortShare()` 收拢短链判断；评论归一化改为两层展开，不再递归；更正过时的「评论需要签名」注释。
- `public/app.js`：弹幕卡片按平台渲染标题、空态与底部说明，快手展示不可用原因而不是空白列表。
- 顶部资源版本号改为跟随 `package.json`（`?v=1.3.0`），由 lint 强制校验。

**测试与 CI**

- 新增 `scripts/test-unit.mjs`（4 组纯函数单测：短链提取、页面识别、host 白名单、host 重写）。
- 新增 `scripts/lint.mjs`（语法检查、版本号一致性、Worker 调试日志、CSP 关键指令）。
- `scripts/test-api.mjs` 从 20 项扩到 28 项，新增快手解析、作品、`full=1`、评论字段形状、二级回复、裸快手号引导、参数校验。
- `ci-deploy.yml` 在启动 Worker 前先跑 `npm run check`，测试不通过不部署。

**细节修复**

- 快手弹幕卡片补齐 `.dm-off` 排版（标题 / 说明分两行）、隐藏无意义的筛选标签。
- 下播直播间在线人数显示「—」而不是「0」。
- 快手直播页刷新后输入框仍显示房间号，签名 URL 留在会话映射里，按「进入」仍可解析。

**部署**

- 生产 Worker `xiaohuangya-tool` 上线快手全链路；临时预览站 `dytool-preview` 与本轮一起删除（配置文件 `wrangler.preview.toml` 保留，可随时重建）。

## 1.2.0 — 2026-12-14

- 快手支持：作品、图文、评论与二级回复、账号首屏、直播间画面与在线人数（全部游客态、无签名）。
- 解析链路合并为 `POST /api/parse?full=1`，快手短链缓存 30 分钟，账号 / 评论预热。
- 快手直播弹幕经协议桥实测不可行，清理相关代码并在页面标注原因。

## 1.1.0 — 2026-12-13

- 品牌、SEO / GEO、深色主题、移动端顶栏自动收起、本地历史与结果缓存。

## 1.0.0 — 2026-12-13

- 首个可用版本：抖音作品 / 图文 / 评论 / 账号 / 直播 / 弹幕解析，部署在 Cloudflare Workers。
