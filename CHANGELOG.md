# 更新日志

## 1.16.2 — 2026-12-29

**移除图文操作区单独的「打包静态图 ZIP」按钮**

- 点击「下载全部 N 张」已弹出图片列表弹窗，弹窗底部自带「打包静态图 ZIP」入口；去掉操作区里重复的按钮，避免两个打包入口并存。
- 「下载全部 N 张」弹窗里的「打包静态图 ZIP」「打包实况视频 ZIP」「复制全部链接」移到图片列表上方，打开弹窗即可看到，无需滚到底部；新增 `.top-actions` 间距样式。
- 清理对应的点击分发分支与选择器，弹窗说明文案同步对齐；实况视频 ZIP 与弹窗内打包入口保留。
- 资源版本号统一升到 `1.16.2`。

## 1.16.1 — 2026-12-27

**修复抖音作品「下载音频」返回 HTTP 400**

- 抖音归一化结果（作品、主页、直播间、分享解析）补上 `platform: 'douyin'`，前端 `proxiedMediaUrl` 对抖音恢复正常直连 CDN，不再误走媒体代理。
- `/api/media/proxy` 白名单新增 `douyinstatic.com`（音频 CDN）、`douyinpic.com`（封面）、`douyincdn.com`，并为其配置 `Referer: https://www.douyin.com/`，旧页面缓存（缺 `platform`）走代理也能下载。
- 抖音音频补充 `music.ext` 扩展名（按直链后缀识别 mp3 / m4a / aac / wav / ogg / flac，缺省 `mp3`），下载文件名扩展名与真实格式一致。
- 抖音音频 CDN 节点出口不稳定时（`sfN-cdn-tos.douyinstatic.com` 超时）自动回退到 `sf3` / `sf6` 备用节点，首字节超时降到 8 秒，避免代理拉流 504。
- 服务端作品缓存键升到 `aweme:v6`，前端解析缓存键升到 `dy-view-cache-v6`，避免读到缺字段的旧缓存；补充单测与 API 端到端抖音音频代理拉流断言，资源版本号统一升到 `1.16.1`。

## 1.16.0 — 2026-12-27

**新增即梦 AI、豆包 AI、网易云音乐三个平台的免登录解析下载**

- 新增数据层模块 `src/lib/jimeng.js`（`jimeng.jianying.com` / `v.jimeng.aiseet.atry.com` 链接、作品 ID，调 `mweb/v1/get_item_info` 免登录接口取无水印视频流与 AI 生图原图，接口要求会话时自动获取游客 Cookie 重试）、`src/lib/doubao.js`（`doubao.com/thread/{id}`、`?share_id=` 链接与纯 `share_id`，自动获取并缓存 10 分钟游客 `ttwid`，按首字母路由 `alice` / `collection` / `bookmark` / `im` / `snapshot` 分享接口并以分享页 SSR 数据兜底，AI 生图经 `get_file_url` 签名原图链接，AI 视频解码 `qAAB` `main_url` 并剔除水印地址、优先原画）与 `src/lib/netease.js`（`music.163.com/song?id=` / `/song/{id}` / `163cn.tv` 短链与纯歌曲 ID，拒绝歌单/电台链接，经典免登录 `player/url` 接口取 320k（备选 128k）MP3 直链、歌词与封面）。
- 新增只读接口 `/api/jimeng/item`、`/api/doubao/post`、`/api/netease/song`；`/api/parse`（含 `full=1`）自动识别三平台链接与分享口令；`handleApi` 新增 `env` 参数由三个部署入口透传。
- `/api/media/proxy` 白名单新增 `vlabvod.com`（即梦视频）、`music.126.net` / `music.163.com`（网易云音频与封面）、`doubaocdn.com` / `doubao.com`（豆包视频与图片），对应配置 Referer；网易云 MP3 直链带约 20 分钟时效签名，缓存 TTL 设为 600 秒。
- 前端新增 `type: 'music'` 音乐卡片（封面 + 内嵌播放器 + 下载音频 / 复制音频直链，文件名带真实扩展名），三平台标签配色，并修复 `doParse` 仅放行 `video` 导致 `images` 类型报错的问题；非抖音平台的默认直链复制与封面/音频下载统一走媒体代理。
- 豆包少数纯生成视频分享未附带公开 `fallback_api` 播放地址时，可选配置服务端环境变量 `DOUBAO_COOKIE`（完整登录 Cookie）换取无水印原画地址；不配置时其余免登录能力不受影响，用户侧无需配置任何游客 Cookie。
- 补充三平台链接解析、域名白名单、`qAAB` AES-CBC 解密向量、水印 URL 过滤单测与 API 端到端 / 代理拉流用例；资源版本号统一升到 `1.16.0`。

## 1.15.0 — 2026-12-27

**新增皮皮搞笑、皮皮虾、最右三个平台的「作品 + 图文」免登录解析下载**

- 新增数据层模块 `src/lib/pipigx.js`（`h5.pipigx.com` / `ippzone.com` 帖子链接、带 `pid` / `mid` 链接、纯 `pid`，调免登录 `fetch_content` 接口取无水印视频流与多档画质、原图档位，自动补取作者信息）、`src/lib/pipixia.js`（`/item/`、`/ppx/item/`、`cell_id` 链接与短链、纯作品 ID，H5 `RENDER_DATA` 与 `api.pipix.com` 评论页作品节点双源互补，优先 `video_high` 无水印流与 `item_id_str` 防大整数精度丢失）与 `src/lib/zuiyou.js`（`izuiyou.com` / `xiaochuankeji.cn` 带 `pid` 链接与短链，调 `detail_h5` 免登录接口取无水印视频与 `origin` 原图）。
- 新增只读接口 `/api/pipigx/post`、`/api/pipixia/item`、`/api/zuiyou/post`；`/api/parse`（含 `full=1`）自动识别三平台链接与分享口令。
- `/api/media/proxy` 白名单新增 `szsttkj.com`、`ippzone.com`、`pipigx.com`、`izuiyou.com`、`xiaochuankeji.cn`、`ppxvod.com`、`zjcdn.com`，三平台的视频、封面与图文预览 / 下载统一经媒体代理绕过跨域限制；作者头像所在 `byteimg.com` 已在白名单内。
- 前端结果卡新增「皮皮搞笑」「皮皮虾」「最右」标签与浅 / 深色配色，复用画质菜单、封面 / 原图下载与打包 ZIP，不显示评论卡片；三平台均只做作品与图文解析，不含账号主页、评论与直播。最右媒体直链带时效 `auth_key`，缓存 TTL 设为 300 秒。
- 补充三平台域名白名单、链接解析与参数守卫单测及 API 端到端用例（含媒体代理拉流验证）；资源版本号统一升到 `1.15.0`。

## 1.14.0 — 2026-12-27

**新增 B站、小红书、微博、西瓜视频 / 今日头条四个平台的「作品 + 图文」解析下载**

- 新增数据层模块 `src/lib/bilibili.js`（BV / av / 分 P、`b23.tv` 短链、`view` + `playurl` 接口）、`src/lib/xiaohongshu.js`（笔记链接与 `xhslink.com` 短链、`__INITIAL_STATE__` 图文 / 视频流提取，兼容 `new Set(...)` 序列化格式）、`src/lib/weibo.js`（正文 bid / mid、`tv/show` fid、`t.cn` 短链，自动访客通行证 `genvisitor` / `incarnate` 换取 `SUB`/`SUBP`）与 `src/lib/toutiao.js`（西瓜 / 头条作品链接与短链，优先走免登录 `m.toutiao.com/i{id}/info/` 的 `play_auth_token_v2` 换取火山 VOD 无水印 MP4，页面 `RENDER_DATA` 兜底），公共解析工具收敛在 `src/lib/parse-utils.js`。
- 新增只读接口 `/api/bili/video`、`/api/xhs/note`、`/api/weibo/status`、`/api/xigua/video`；`/api/parse`（含 `full=1`）自动识别四平台链接与分享口令。
- 新增 `/api/media/proxy` 媒体流式中转：严格校验域名白名单与协议、最多 8 跳手动跟随重定向、透传 `Range`、返回 CORS `*`。小红书 / 微博 / 西瓜的预览与下载走该接口避免跨域和 Referer 限制；B站媒体保持浏览器直连 CDN。
- 前端结果卡支持六个平台标签与主题配色，统一非抖音平台的画质菜单、封面 / 原图下载与打包 ZIP（文件名按原始图片 URL 推断）；新平台不加载评论卡片。抖音与快手的评论、主页、直播能力保持不变。
- 平台边界：B站、微博、西瓜均支持纯游客免登录解析（B站最高 720P）；小红书国内网页 SSR 本身免登录，但强制要求分享链接带 `xsec_token`，且境外 IP 会被分流到国际版 `rednote.com` 要求登录，建议使用带 `xsec_token` 的完整分享链接并在国内节点访问。
- 补充四平台链接解析与域名白名单纯函数单测、API 端到端用例（含媒体代理白名单拦截与 B站图片代理验证）；资源版本号统一升到 `1.14.0`。

## 1.13.0 — 2026-12-27

**移除实况「转 GIF」与「转动态 GIF 打包 ZIP」功能，保留实况视频 MP4 能力**

- 移除格子右下角的「GIF」小按钮、灯箱「转 GIF 动图」按钮，以及操作区与图片列表弹窗的「转动态 GIF 打包 ZIP」入口和点击分发分支。
- 删除前端抽帧、Worker 编码与换源重试代码，删除 `public/gif.js`、`public/gif-worker.js`（仅服务 GIF 转码）及只用于 GIF 编码预检的 `public/mp4-codec.js`，同步清理 `_headers` / `edgeone.json` 缓存规则与相关单测、样式。
- 后端去掉仅为 GIF 换源准备的 `pickLiveH264Urls` 与 `video_h264_urls` 字段，作品接口缓存键升至 `aweme:v5`，前端结果缓存升至 `dy-view-cache-v5`。
- 保留抖音实况照片全部 MP4 能力：格子「实况」角标与单张实况 MP4 下载按钮、灯箱自动循环播放实况与「播放实况 / 查看原图」切换及「下载实况 MP4」、操作区与图片列表弹窗「打包实况视频 ZIP（N）」，直链过期仍自动按 `video_id` 重签回退。
- 资源版本号统一升到 `1.13.0`。

## 1.12.6 — 2026-12-27

**修复实况转 GIF 颜色断层（灰粉色块）与画面几乎不动**

- 调色板根因：旧 `NeuQuant` 实现中初始邻域半径少乘半径偏移系数、邻域更新公式除数偏大且采样步长与输入长度成整数倍，导致 256 色调色板大量退化为灰阶色，画面被压成灰粉色斑。`public/gif.js` 改为跨多帧均匀采样的中位切分（Median Cut）256 色调色板 + 32×32×32 最近邻查找表映射，编码更快且颜色还原准确。
- 抽帧重复根因：原 rVFC 抽帧按 `playbackRate` 2~4 倍速播放并在一次回调里用 `while` 循环补抓多张当前画面、`ended` 时再补抓一批最后一帧，大量帧内容完全相同，导致 GIF 播一点后就停住不动。现改为 1 倍速播放、每次 `requestVideoFrameCallback` 最多抓一个真实解码帧，每帧延迟直接取相邻 `mediaTime` 差值，不重复垫帧。
- 资源版本号统一升到 `1.12.6`。

## 1.12.5 — 2026-12-27

**修复安卓 Edge 等浏览器实况转 GIF 报「片段编码不被当前浏览器支持（错误码 4）」**

- 根因：实况片段常见为 HEVC（H.265）编码，`play_addr` / `download_addr` 与 `play_addr_h264` 常共用同一 `uri`，仅按 `uri` 重签 `iesdouyin play` 拿到的仍是同一编码文件；同时部分移动浏览器对 `blob:` 媒体管道的兼容性差于直连 `https:` 流，下载完成换源重下后仍在 `<video>` 阶段报错误码 4。
- `normalizeAweme` 新增每张实况的 `video_h264_urls`（`pickLiveH264Urls`）：优先收集 `play_addr_h264` 与 `bit_rate` 中明确标记非 H.265 / 非 ByteVC1 档位的直链，排除 HEVC 源；作品接口缓存键升至 `aweme:v4`，前端结果缓存升至 `dy-view-cache-v4`。
- 新增 `public/mp4-codec.js`：纯 JS 解析 MP4 box 树定位 `stsd` sample entry，读取真实视频编码 fourcc（`avc1`/`avc3` 与 `hvc1`/`hev1`），不再靠字节搜索（避免 `ftyp` brand 误判与大 `moov` 漏判）。已下载 Blob 预检明确为非 H.264 时直接跳过必败解码进入换源；候选流下载前也先做 Range 预检。
- 换源策略改为多候选流式直连：优先用非 H.265 档 CDN 直链（自带 `Access-Control-Allow-Origin: *`），以 `<video crossorigin="anonymous">` 直接流式拉流抽帧，绕开 `blob:` 解码路径；再补充 `540p` / `360p` / `720p` 重签转码流。只有取消任务才中断重试，单个候选失败会继续尝试后续候选，并给出明确兜底提示。
- `<video>` 的 `error` 监听覆盖 `loadeddata` 初始加载与整个抽帧过程（含 `requestVideoFrameCallback` 与 seek 分支），解码中途失败立即按可换源错误处理，不再干等超时。
- 资源版本号统一升到 `1.12.5`。

## 1.12.4 — 2026-12-27

**页脚显示版本号，「上游项目」改名为「原项目」**

- 页脚第一行末尾新增 `#footer-version`（`v<版本>`），静态 HTML 直接渲染，`app.js` 启动时再用 `APP_VERSION` 同步一次；`scripts/lint.mjs` 校验它与 `package.json` 一致。
- 页脚链接文案「上游项目」改为「原项目」（链接地址仍跟随站点变量配置）。
- 资源版本号统一升到 `1.12.4`。

## 1.12.3 — 2026-12-27

**修复部分实况单独转 GIF 报「视频解码失败」，解码失败自动换源重试**

- 根因：转 GIF 拉流优先用作品自带的 `video_url` 原链直连（`play_addr_h264` 缺失时会回退到 `play_addr` / `download_addr`，部分片段可能是 H.265/HEVC），部分手机浏览器 `<video>` 不支持解码该编码，导致下载完成后在 35% 处报「视频解码失败」；而灯箱预览走 `iesdouyin` play 接口（302 到转码后的 H.264），所以出现「预览能播、转 GIF 失败」。
- `mp4BlobToGifBytes` 新增解码失败自动换源：单张与批量转 GIF 首次抽帧遇到 `<video>` 解码错误（`MEDIA_ERR_SRC_NOT_SUPPORTED` / `MEDIA_ERR_DECODE` 或 `NotSupportedError`）且存在 `video_id` 时，自动通过 `/api/video-url` 重签 `iesdouyin` play 兼容 H.264 源重新下载并转码；进度条显示「换兼容源重试」。
- `<video>` 报错按 `MediaError.code` 区分提示（4 编码不被支持、3 数据损坏、2 网络错误）并附错误码，不再统一显示「视频解码失败」。
- `fetchLiveClipBlob` 增加 `content-type` 兜底校验：CDN 返回 HTTP 200 但内容其实是 `text/html` 错误页或 JSON 时视为直连失败并触发重签回退。
- 资源版本号统一升到 `1.12.3`。

## 1.12.2 — 2026-12-27

**修复实况转 GIF 误报取消 / 批量全部失败，并透出真实失败原因**

- 根因：`dlFetch` 下载结束后没有清除 30 秒无数据空闲计时器，进入抽帧 / GIF 编码阶段超过 30 秒仍会触发 `job.controller.abort()`——单张编码中途被中断且被误判为「已取消」；批量第 1 张触发后 `job.controller.signal` 永久处于 aborted 状态，后续所有片段下载立即 AbortError，全部失败后只提示「全部转换失败」。现在 `dlFetch` 在 `finally` 统一 `job.clearIdle()`，且 `done` 前不再续期空闲计时器，30 秒空闲保护只管下载阶段。
- 单张 / 批量取消判断统一只看 `job.canceled`（用户主动点取消），非主动中断按真实原因展示（如「下载超时（30 秒无数据），请重试」）；GIF Worker 增加 90 秒编码超时保护，超时主动 terminate 并报「GIF 编码超时」，不再无限挂起。
- 实况拉流改为先用作品自带的 `play_addr_h264` 原链直连（节省 `/api/video-url` 150 次/分钟配额），403 / 过期 / 直连失败时再按 `video_id` 重签新直链；重签接口报错时回退并附上原直连错误。`downloadMany` 的实况打包也统一走这条回退链路。
- 批量转 GIF 记录首个失败原因：全部失败时提示「全部转换失败（原因）」，部分失败时 toast 附上首个原因；若 `job.controller.signal` 已异常中断立即停止后续循环，不再空跑把剩余全部计为失败。
- 抽帧 `ended` 边界修复：视频播完但一帧都没抓到（`nextIdx === 0`）时立即报错返回，不再干等 25 秒超时；统一 `settled` 标志并移除 `ended` 监听，防止重复 settle。
- 资源版本号统一升到 `1.12.2`。

## 1.12.1 — 2026-12-27

**修复实况照片动态片段 403，并收紧实况按钮显隐**

- 根因：抖音实况片段 `play_addr.url_list` 里的 `zjcdn` 直链签名只有约 1 小时有效期，超过后直连返回 HTTP 403；作品缓存、前端本地缓存或页面停留过久都会让直链过期，导致灯箱播放失败、下载实况 MP4 和转 GIF 报错。
- `normalizeAweme` 为每张动态图额外输出 `video_id`（取 `play_addr_h264` / `play_addr` / `download_addr` 的 `uri`），作品缓存键升到 `aweme:v3`，前端本地结果缓存升到 `dy-view-cache-v3`，旧缓存自动作废。
- 前端所有实况拉流（单张实况 MP4、灯箱「下载实况 MP4」、单张转 GIF、打包实况视频 ZIP、转动态 GIF 打包 ZIP）在下载前都先通过 `/api/video-url` 按 `video_id` 换一张新鲜 CORS 直链；批量下载中途若仍遇失败，自动重签一次再拉。灯箱 `<video>` 预览改为直连 `iesdouyin` play 302 地址，不依赖会过期的签名 URL。
- 按钮显隐统一收在 `hasLiveClip(img)`（要求 `video_id` 或 `video_url` 至少一项非空）与 `liveCount` 上：只有作品确实带实况动态片段时才出现「打包实况视频 ZIP」「转动态 GIF 打包 ZIP」、格子实况小按钮和灯箱实况操作栏；普通图文一律不显示。
- 顺手修复 `safeFileName`：80 字符截断原先会把长标题后面的 `-N-实况.mp4` / `-动态.gif` 扩展名一起切掉，现在只截断标题主干、保留扩展名。
- 资源版本号统一升到 `1.12.1`。

## 1.12.0 — 2026-12-27

**CI 自动打包并发布 GitHub Releases（带更新日志）**

- `ci-deploy.yml` 新增 `release` job：`test` 通过后并行于三路部署执行，按 `package.json` 版本生成 tag `v<版本>` 的 GitHub Release。
- 新增 `scripts/package-release.mjs`：把当前版本在 `CHANGELOG.md` 里的条目抽成 Release 正文，同时用零依赖的 `public/zip.js` 打出完整部署包 `douyin-tool-<版本>.zip`（排除 `node_modules` / `.wrangler` / `.edgeone` 等本地产物）和 `SHA256SUMS.txt` 一起上传。
- 已存在同版本 Release 时不会覆盖：push `main` 只跳过，push `v*` tag 只更新附件。
- `scripts/lint.mjs` 新增守卫：`package.json` 升版本时 `CHANGELOG.md` 必须有对应 `## X.Y.Z` 段落，否则 CI 测试直接拦下。
- 资源版本号统一升到 `1.12.0`。

## 1.11.0 — 2026-12-26

**实况照片直接转 GIF 动图下载**

- 新增纯 JS GIF89a 编码器 `public/gif.js`（NeuQuant 全局 256 色量化 + GIF LZW，零依赖、不跑 wasm），放在独立 Worker `public/gif-worker.js` 里编码，不卡页面交互。
- 实况图格子右下角新增橙色「GIF」按钮：把实况 MP4 拉下来后在本机浏览器抽帧（最长边 480px、12fps、上限 15 秒）转成循环 GIF，保存为 `<标题>-N-动态.gif`；触屏设备常显。
- 灯箱底部新增「转 GIF 动图」，操作区与图片列表弹窗新增「转动态 GIF 打包 ZIP（N）」，全部在本地转好后打成一个 ZIP。进度卡实时显示下载 / 抽帧 / 合成 GIF 进度，支持取消。
- 资源版本号统一升到 `1.11.0`。

## 1.10.0 — 2026-12-26

**抖音实况照片（Live Photo / 动态图）下载与预览**

- 之前图文只取 `images[].url_list`（静态封面），丢掉了 `images[].video`（动态 mp4 片段），所以下载下来的不是动态的。现在后端 `normalizeAweme` 为每张图额外输出 `video_url`（优先 `play_addr_h264` → `play_addr` → `download_addr`）。
- 网格里有动态片段的图左上角显示「实况」角标，右下角多一个红色视频按钮：直接下载该张的实况 MP4（文件名 `<标题>-N-实况.mp4`）；触屏设备上按钮常显。
- 点开带「实况」的图，灯箱自动循环播放动态片段，可在「播放实况 / 查看原图」之间切换，并一键「下载实况 MP4」。
- 操作区新增醒目的「打包实况视频 ZIP（N）」：一次缓存全部动态片段并在浏览器内合成 ZIP（entry 名带序号，不覆盖）；原「下载全部 N 张」和「打包静态图 ZIP」保留。图片列表弹窗同步提示「这里是静态封面」，并修正逐张下载扩展名按直链推导（不再写死 `.jpg`）。
- 资源版本号统一升到 `1.10.0`。

## 1.9.1 — 2026-12-24

**「去下载」挪到结果上方**

- 1.9.0 把「去下载」放在顶栏右侧，和品牌、主题按钮挤在一行；现在改成结果卡片上方一条通栏按钮（`#jump-bar`），仍在移动端（≤820px）且图文 ≥ 5 张时才出现，桌面端不显示。
- 点击行为不变：平滑滚到操作区并高亮 1.7 秒；切 Tab、清空、换作品自动隐藏。
- 资源版本号统一升到 `1.9.1`。

## 1.9.0 — 2026-12-24

**移动端多图：顶栏「去下载」+ 网格 3 列**

- 图文 ≥ 5 张时，移动端（≤820px）顶栏右侧出现「去下载」按钮：点一下平滑滚到操作区（打包下载 ZIP 那一行）并闪烁高亮 1.7 秒；切到别的 Tab、清空、换作品时自动隐藏。桌面端不显示。
- 多图网格不再按 5~9 张逐档写死列数：≥5 张统一 `repeat(3, 1fr)`，10 张以上不再退化成单列；手机端多图格改 1:1 裁切，长图页高度大约砍掉 1/3。3 张的「首图跨 2 列」保留，5/7/8 张的「首图跨 3 列」去掉。
- 资源版本号（theme.js / styles.css / app.js / zip.js 的 `?v=`）统一升到 `1.9.0`。

## 1.8.0 — 2026-12-24

**图文打包下载 ZIP**

- 图文作品新增「打包下载 ZIP」按钮：逐张缓存平台 CDN 图片后，在浏览器内用 `public/zip.js`（STORE，无依赖）合成单个 `<标题>.zip`，一次保存全部图片。
- 进度卡复用现有下载栈，显示整批百分比、当前张数与字节数，支持暂停 / 继续 / 取消；单张失败会跳过并在完成提示里标出数量。
- 图片列表弹窗的「下载全部」同样改为打包下载；原有逐张下载与「下载全部 N 张」弹窗入口保留。
- 资源版本号（theme.js / styles.css / app.js / zip.js 的 `?v=`）统一升到 `1.8.0`。

## 1.7.0 — 2026-12-17

**合并上游功能 + 保留本地定制**

- 合入上游 v1.4.0~v1.6.1 的全部功能：抖音热榜（Tab / 三层缓存 / cron 预热 / 话题落地作品）、多任务并行下载（暂停 / 继续 / 取消）、快手图集多图解析与逐图尺寸、播放器脚本版本常量与输入框交互统一等。
- 保留小窝工具箱品牌（dk-toolc.aixlin.de）与全套 SITE_CONFIG 站点变量体系、EdgeOne 适配与 CI 部署改造、`run_worker_first` 站点变量注入。
- 资源版本号（theme.js / styles.css / app.js 的 `?v=`）统一升到 `1.7.0`。

## 1.6.1 — 2026-12-15

修掉「热榜首次进入一直显示正在加载」的 bug，并做了一轮全站机制审查。

- **卡加载的根因**：首屏空闲预取和「进入热榜 Tab」各跑一条独立请求。预取先回来时只把数据写进 `state`、不渲染；随后 `ensureHot()` 看到「已有数据」就直接 return，视图永远停在骨架屏和「正在加载…」。现在两条路合并成同一个 `state.hotTask` promise，进入 Tab 必定补一次渲染。实测「先预取、后点热榜」100 ms 出 50 条。
- 失败态不再清空已有榜单：有旧数据就保留旧数据 + toast，没数据才显示错误态，并加了「重新加载」按钮（原来只有一行灰字，用户只能刷新整页）。
- `#hot-time` 的三种状态分开：加载中 / 加载失败 / 更新时间，不再把失败显示成「刚刚更新」。
- 热榜点开作品的链路少一次往返：`/api/hot/topic` 现在顺带返回该作品详情，前端直接渲染。实测点击 → 出结果 377 ms（映射与详情都命中缓存时）。
- 修「评论区刷新」名不副实：`/api/comments` 之前忽略 `fresh=1`，点了刷新还是 5 分钟内的缓存，现在会真的直取上游；`/api/user/posts` 同样补齐。
- 播放器脚本不再写死 `?v=1.5.20`（静态文件走 ETag），避免升级站点后它单独陈旧。
- 批量导出等异步点击补了错误兜底，不再出现未捕获的 Promise 拒绝。
- 三个输入框统一交互：解析框从「只能 Ctrl/⌘+Enter」改成 **Enter 直接解析、Shift+Enter 换行**，和主页 / 直播输入框一致。
- 直播播放器脚本改用自己的版本常量（该文件是 `immutable` 一年缓存，不能跟着站点版本每次重下 1 MB，也不能没有版本号）。

## 1.6.0 — 2026-12-15

热榜条目现在能点进「作品」直接解析：点一条热点，站点会去定位这条话题的代表作品，解析成功的作品就是抖音原站点开该热点后落到的那条视频。

- 之前的判断「热榜无法落地站内」只对了一半：公开接口（`hot/search/detail`、`billboard/aweme`、`hot/search/aweme/list`）对游客确实全空或 404，但 `/hot/{sentence_id}` 这个页面的**服务端渲染**里带着一条 `/video/<id>`，正是原站点进去的作品。
- 该页面对游客默认只回 72 914 字节空壳，带上有效的 `__ac_nonce` / `__ac_signature` 才会给完整 SSR（约 900 KB）。已实测从 Cloudflare 出口同样有效，凭证不绑 IP。
- 新增 `GET /api/hot/topic?sentence_id=`：返回 `{sentence_id, aweme_id, url}`，映射缓存 30 分钟，5 分钟一次的 cron 顺手预热榜单前三条，所以最热的几条点进去基本是秒开。
- 前端：点热榜标题 → 行内变暗显示「定位中…」 → 自动切到「作品」并填好链接、直接把解析结果渲染出来，底部提示「来自热榜 · 话题词」。定位不到（话题暂无作品或凭证过期）则退回打开抖音原页；右键/中键/⌘ 点击仍是原链接的默认行为。
- 凭证放在 `src/seeds.js` 的 `HOT_AC`，和访客种子一起由 `scripts/mint-seeds.mjs` 铸；过期后页面退回空壳，接口抛 `HOT_AC_EXPIRED`（404）由前端降级，不会报 500。
- 测试：单元测试补 `pickTopicVideoId` 与空壳阈值断言（9 组），e2e 补「hot topic video / 缓存头 / 参数守卫」三项，共 37 项全绿。

## 1.5.2 — 2026-12-15

顶部 Tab 文案统一成两个字的短标签：`作品解析 → 作品`、`账号作品 → 主页`、`直播 / 弹幕 → 直播`、`热榜` 不变。

- 短标签只改可见文案；`VIEW_TITLES` 里的「作品解析 / 账号作品 / 直播 / 弹幕 / 平台热榜」保留，`document.title` 与 `#hash` 仍用完整说法，不影响搜索结果里的标题。
- 副作用是移动端四个 Tab 终于不会挤成两行，单行还能留出点击留白。

## 1.5.1 — 2026-12-15

热榜排查「是否分社会榜 / 网络榜」的结论：**抖音公开热榜只有总榜，没有分类分榜**，所以不做类别 Tab。

- 实测：`board_type=1/2/3` 返回同一条 49 条榜单，`4` 以上返回空；再穷举 `board_sub_type`、`sub_board`、`hot_board_type`、`category_id`、`tag_id`、`sentence_tag` 各 1–3，18 组参数结果完全一致（首条都是同一条），说明服务端忽略这些参数。
- 条目里只有数字标签：`sentence_tag`（21 种，如 3001 / 16000）、`word_sub_board`（仅 14 条有 `[3]`），没有可读分类名，硬按数字分类会误分，不做。
- `www.douyin.com/hot` 与分享页 `iesdouyin.com/share/billboard/?id=0..3` 都只出现「抖音热点榜」一个榜名。
- 刷新限流从 isolate 内存 Map 改成 Cache API 标记：Worker 会同时在多个 isolate 上跑，内存版换个节点就失效（e2e 实测第二次刷新仍 200），现在按 IP 60 秒稳定返回 429。
- 顺手摘掉热榜页里那个永远点不动的「快手热榜 · 待接入」灰按钮，改成静态标签「抖音 · 热搜榜」，页面文案仍保留快手未开放的说明；同时删掉因此闲置的 `.seg-btn` 样式。

## 1.5.0 — 2026-12-15

新增抖音热榜（纯游客，无签名依赖登录）：

- `GET /api/hot?platform=douyin`：主源走站点统一的 `signedGet`（abogus + secsdk），主源空/失败自动切 `iesdouyin` 老版 billboard 接口，双源都空才报错。
- 归一化收在 `src/lib/hot.js`：名次按下标重排（上游 `position` 会重复，甚至用 0 表示置顶），输出恒为 1..N；热度值、`爆/热/新/沸` 角标、封面、原站落地页一次给全。
- 缓存三层：边缘 300s（`s-maxage=300`）、一天内的 LKG 快照（上游抖动时返回旧榜并带 `stale:true`，不弹错）、前端 `sessionStorage` 10 分钟。
- 新增 `*/5` cron 预热，用户请求基本直接命中边缘缓存；`fresh=1` 手动刷新按 IP 限 60 秒一次（超限 429）。
- 前端新增「热榜」Tab：进入才请求、首屏空闲预取、骨架屏抗布局跳动、1–3 名渐变徽章、热度万/亿缩写、行尾复制关键词、`stale` 黄条提示。
- 快手热榜未开放：需要登录票据才能签名，接口返回 `PLATFORM_NOT_READY`。
- 测试：单测 7 组（新增 2 组归一化断言）、e2e 34 项（新增 4 项：榜单形状、平台守卫、刷新限流）。

## 1.4.4 — 2026-12-15

快手弹幕复测，更正根因（结论不变：游客做不到）：

- 新增实测：`GET https://live.kuaishou.com/live_api/liveroom/websocketinfo?liveStreamId=<id>` 对游客固定返回 `{"data":{"result":2}}`，不下发 `token`；3 个在播房间（最高 1603 人在看）全部同样结果。没有令牌，进房帧必然被 1006 断开——这才是此前"连上就被踢"的原因。
- 顺带确认：`/rest/wd/live/comment/list`、`/rest/wd/liveroom/comment/list` 等未签名 REST 兜底全部 404，`v.m.chenzhongtech.com/live_api/...` 404，直播 H5 SSR 里只有 `shareToken`，没有弹幕令牌。
- 站内文案与 README 的「已知限制」从"网关只接受 App 客户端"改为真实根因"游客拿不到弹幕令牌"，不再把问题归到 Cloudflare 网络上。
- 附带发现（未接入）：`https://live.kuaishou.com/live_api/home/list` 与 `/live_api/liveroom/recommend` 游客可用，返回直播间列表（liveStreamId、主播 eid、标题、在线人数、FLV 直链），可做「快手直播广场」。

## 1.4.3 — 2026-12-15

快手图集实测确认（样本 `5255982458694010725`，`photoType: HORIZONTAL_ATLAS`）：

- 图集数据实测位置是 `ext_params.atlas`，形状 `{cdn:[...], list:[8 个 .webp 路径], size:[{w,h}...]}`；`1.4.2` 的解析路径正确，本次补上逐图尺寸与前端下载扩展名。
- `images[]` 每张图用 `atlas.size[i]` 的宽高（不再所有图共用作品宽高），瀑布流与灯箱比例正确。
- 前端图片下载不再硬编码 `.jpg`：扩展名跟直链走（`webp/png/gif/jpg`），图集下载下来的文件能直接打开。
- e2e 新增 2 项：图集必须返回多张、每张都有 https 直链与正宽高（现 30 项）。

## 1.4.2 — 2026-12-15

快手图集（多图图文）不再只出第一张：

- 新增 `kuaishouAtlasImages()`，按快手 photo 节点的图集结构 `{cdn, list:[path]}` 还原全部图片；`photo.atlas` 与 `photo.ext_params.atlas` 两种位置都兼容，`cdn` 支持字符串或数组，`list` 支持纯路径、绝对地址与 `{url}`。
- 单图作品（`SINGLE_PICTURE`）没有 `atlas`，仍走 `coverUrls[0]` 兜底；视频作品不受影响。
- 图集作品的封面在 `coverUrls` 缺失时用第一张图兜底。
- 单测补 `kuaishouAtlasImages` 三组形状断言（含单图 / 空列表 / 空对象）。

## 1.4.1 — 2026-12-15

第二轮审查，修边界与速度：

- `INIT_STATE` 抽取改为「逐个出现位置尝试」，快手壳页里先出现空 `{}` 时不再误判 404。
- 抖音作品 `full=1` 也预热首屏评论（此前只有快手），实测打开评论区从数百毫秒降到十几毫秒。
- 回复接口缓存键统一走 `keyOf`，超长 `comment_id` 不再撑大缓存键。
- 快手作品 / 评论 / 回复的 ID 与 `comment_id` 加 64 字符上限，异常输入直接 400。
- 同时点第二个下载会静默中止上一个任务，避免两个下载抢同一张进度卡。
- 快手直播间映射表最多保留 20 条，长会话不会无限增长。
- 账号页图文的角标：没有图片数时显示「图文」，不再出现「0 图」。

## 1.4.0 — 2026-12-15

- 首页标语「一键解析」的感叹号并入渐变，不再单独显示为黑色。
- 下载进度卡新增**暂停 / 继续**与**取消**：
  - 暂停 = 停止读流（背压），不下载字节、不占带宽，暂停时不会触发 30 秒空闲中断；
  - 取消 = `AbortController.abort()`，丢弃半成品，按钮状态还原；
  - 批量下载图片时取消会中断剩余队列，并提示还剩多少张；
  - 图片等小文件不显示暂停（几百 KB 没有暂停的意义），只保留取消。
- 暂停 / 取消按钮在进度卡底部右侧，`hidden` 状态下不占位；暂停时进度条降透明度、百分比转灰色。

## 1.3.5 — 2026-12-15

**一个变量写全套站点配置**

- 新增统一 JSON 变量 `SITE_CONFIG`：把站点名、品牌、域名、描述、关键词、作者、仓库地址、社交封面、favicon、apple-touch-icon、manifest、logo、短名一次性写进一个 JSON，`src/site-config.js` 的 `loadSiteConfig()` 解析后与单个变量同等生效（键可写 camelCase 或变量名；单个变量优先于 JSON；非法 JSON 忽略）。
- 配置项从 10 个扩到 15 个，新增 `FAVICON_URL`、`APPLE_TOUCH_ICON`、`MANIFEST_URL`、`LOGO_URL`、`SHORT_NAME`；`appleTouchIcon` 默认跟随 favicon，`logoUrl` 由 favicon 与站点根补齐，`shortName` 默认 `示例`、站名改动后跟随 `SITE_NAME`。
- `applySiteConfigToText()` 同步替换 `<link rel="icon">`（含按扩展名推导的 `type`）、`apple-touch-icon`、`manifest`、`site.webmanifest` 的 `icons[].src` 与 `short_name`、JSON-LD 的 `logoUrl`。
- `public/site-config-client.js` 同步 5 个新字段，`applySiteConfigToDocument()` 更新 icon / apple-touch-icon / manifest 链接与 Organization 的 `logo`，静态托管下浏览器端同样生效。
- README 补充 `SITE_CONFIG` 统一变量示例与 15 个变量表；版本号升到 `1.3.5`。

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

- 生产 Worker `douyin-tool` 上线快手全链路；临时预览站 `douyin-tool-preview` 与本轮一起删除（配置文件 `wrangler.preview.toml` 保留，可随时重建）。

## 1.2.0 — 2026-12-14

- 快手支持：作品、图文、评论与二级回复、账号首屏、直播间画面与在线人数（全部游客态、无签名）。
- 解析链路合并为 `POST /api/parse?full=1`，快手短链缓存 30 分钟，账号 / 评论预热。
- 快手直播弹幕经协议桥实测不可行，清理相关代码并在页面标注原因。

## 1.1.0 — 2026-12-13

- 品牌、SEO / GEO、深色主题、移动端顶栏自动收起、本地历史与结果缓存。

## 1.0.0 — 2026-12-13

- 首个可用版本：抖音作品 / 图文 / 评论 / 账号 / 直播 / 弹幕解析，部署在 Cloudflare Workers。
