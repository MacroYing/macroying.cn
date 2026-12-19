# macroying.cn

<p align="center">
  <a href="https://macroying.cn"><img alt="Live site" src="https://img.shields.io/badge/LIVE-macroying.cn-10b981?style=for-the-badge&labelColor=1f2937&logo=googlechrome&logoColor=white"></a>
  <a href="https://github.com/MacroYing/macroying.cn/blob/main/changelog.json"><img alt="Version" src="https://img.shields.io/badge/dynamic/json?style=for-the-badge&url=https%3A%2F%2Fraw.githubusercontent.com%2FMacroYing%2Fmacroying.cn%2Fmain%2Fchangelog.json&query=%24.releases%5B0%5D.version&labelColor=1f2937&color=8b5cf6&label=Version"></a>
  <a href="https://github.com/MacroYing/macroying.cn/actions/workflows/deploy.yml"><img alt="Deploy" src="https://img.shields.io/github/actions/workflow/status/MacroYing/macroying.cn/deploy.yml?style=for-the-badge&labelColor=1f2937&color=22c55e&label=Deploy&branch=main"></a>
  <a href="https://github.com/MacroYing/macroying.cn/blob/main/LICENSE"><img alt="License" src="https://img.shields.io/github/license/MacroYing/macroying.cn?style=for-the-badge&labelColor=1f2937&color=f59e0b&label=License"></a>
</p>

<p align="center">
  <a href="https://github.com/MacroYing/macroying.cn/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=f59e0b&label=Stars"></a>
  <a href="https://github.com/MacroYing/macroying.cn/forks"><img alt="Forks" src="https://img.shields.io/github/forks/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=3b82f6&label=Forks"></a>
  <a href="https://github.com/MacroYing/macroying.cn/watchers"><img alt="Watchers" src="https://img.shields.io/github/watchers/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=06b6d4&label=Watchers"></a>
  <a href="https://github.com/MacroYing/macroying.cn/graphs/contributors"><img alt="Contributors" src="https://img.shields.io/github/contributors/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=8b5cf6&label=Contributors"></a>
  <a href="https://github.com/MacroYing/macroying.cn/issues"><img alt="Issues" src="https://img.shields.io/github/issues/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=f97316&label=Issues"></a>
  <a href="https://github.com/MacroYing/macroying.cn/pulls"><img alt="Pull Requests" src="https://img.shields.io/github/issues-pr/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=10b981&label=Pull%20Requests"></a>
</p>

<p align="center">
  <a href="https://github.com/MacroYing/macroying.cn/blob/main/changelog.json"><img alt="Build" src="https://img.shields.io/badge/dynamic/json?style=flat-square&url=https%3A%2F%2Fraw.githubusercontent.com%2FMacroYing%2Fmacroying.cn%2Fmain%2Fchangelog.json&query=%24.releases%5B0%5D.date&labelColor=1f2937&color=0ea5e9&label=Build"></a>
  <a href="https://github.com/MacroYing/macroying.cn/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/MacroYing/macroying.cn/main?style=flat-square&labelColor=1f2937&color=ec4899&label=Last%20Commit"></a>
  <a href="https://github.com/MacroYing/macroying.cn/graphs/commit-activity"><img alt="Commits per year" src="https://img.shields.io/github/commit-activity/t/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=f59e0b&label=Commits"></a>
  <a href="https://github.com/MacroYing/macroying.cn"><img alt="Repo size" src="https://img.shields.io/github/repo-size/MacroYing/macroying.cn?style=flat-square&labelColor=1f2937&color=64748b&label=Size"></a>
  <a href="https://macroying.cn"><img alt="Comments" src="https://img.shields.io/badge/dynamic/json?style=flat-square&url=https%3A%2F%2Fraw.githubusercontent.com%2FMacroYing%2Fmacroying.cn%2Fmain%2Fdata%2Fcomments.json&query=%24.comments.length&labelColor=1f2937&color=f43f5e&label=Comments&cacheSeconds=300"></a>
  <a href="https://github.com/MacroYing/macroying.cn/blob/main/api/comment.php"><img alt="Comment API" src="https://img.shields.io/badge/API-PHP-777bb4?style=flat-square&labelColor=1f2937&logo=php&logoColor=white"></a>
</p>

MacroYing 的个人站点 —— **只送大脑。**

原生 HTML + CSS + ES Modules 写的静态站：没有构建步骤、没有框架、没有外部 CDN，
字体、图片、音频全部自托管，国内可直接访问。

当前版本 **v0.4.1**（构建日期 2026-12-19）。本仓库是从线上站点
<https://macroying.cn> 抓取归档的源码，抓取范围、改动与缺口见 [MIRROR-NOTES.md](MIRROR-NOTES.md)。

## 页面

| 页面 | 文件 | 内容 |
| --- | --- | --- |
| 首页 | `index.html` | 全屏点阵屏 → 个人资料 → 作品集 → 留言墙 → Outro |
| 关于 | `about.html` | 版本信息、赞助、偏好设置、更新日志 |
| 状态 | `status.html` | 站主状态，点阵屏 + 头像 |
| 节日 | `festival.html` | 圣诞树（three.js 三渲二）、查看祝福、三步提交祝福 |
| 404 | `404.html` | 独立错误页 |

## 目录结构

```
.
├─ index.html / about.html / status.html / festival.html / 404.html
├─ changelog.json          更新日志数据（新增 / 改动 / 优化 / 修复 四类标签）
├─ data/
│  ├─ comments.json        留言墙数据（静态回退用）
│  ├─ blessing.json        节日祝福数据
│  └─ photos.json          照片墙数据（5 张）
├─ assets/
│  ├─ css/                 设计令牌、基础样式、导航、页脚与各模块样式（20 个）
│  ├─ js/
│  │  ├─ boot.js           全站启动入口（主题 → 导航/页脚 → 光标 → 终端 → 页面模块）
│  │  ├─ core/             主题、音频、图标、Toast、点阵引擎、终端、光标、捐赠、Markdown（13 个）
│  │  ├─ home/             首页各区块模块（hero / profile / works / wall / dock，5 个）
│  │  ├─ festival/         节日页的圣诞树场景与礼物模型（2 个）
│  │  ├─ vendor/           three.js（r160，本地自托管）
│  │  └─ pages/            各页面入口模块（home / about / status / festival / 404，5 个）
│  ├─ fonts/               自托管字体（Montserrat / Sarasa Gothic SC ×4 字重 / JetBrains Mono）
│  ├─ img/                 头像、OG 图、网站图标、照片墙、作品、站点图标、赞助码
│  └─ audio/bgm.mp3        背景音乐
├─ api/                    留言与祝福云函数（comment.php / blessing.php）
├─ docs/readme.rendered.html   线上站点 README 的渲染存档
├─ tools/
│  ├─ build_fonts.py       重新生成更纱黑体 SC 子集（通用规范汉字表 + GB2312）
│  ├─ fonts/subset-chars.txt   子集用字表
│  ├─ sync-comments.ts     部署前同步线上留言
│  └─ sync-blessings.ts    部署前同步线上祝福
└─ VERSION.txt             版本与部署自检清单
```

共 91 个文件 / 约 11 MB。

## 本地预览

必须用静态服务器打开（`file://` 直接双击会被浏览器拦掉 ES Modules）：

```bash
python3 -m http.server 8123
# 或
npx serve .
```

然后访问 <http://127.0.0.1:8123/index.html>。

本地静态服务器不会执行 PHP：留言仍能正常展示（回退读取 `data/comments.json`），
但「提交留言」会失败。要调试提交，需要 `php -S 127.0.0.1:8123` 或部署到带 PHP 的环境。

## 数据文件

- **`changelog.json`** — `releases: [{ version, date, badge, summary, changes: [{ type, text }] }]`，
  `type` 支持「新增 / 改动 / 优化 / 修复」，关于页按类别着色展示。
- **`data/photos.json`** — `photos: [{ location, description, date }]`，按日期从早到晚排列。
- **`data/comments.json`** — `comments: [{ content, name, is_displayed, date, parent? }]`，
  `is_displayed: false` 不出现在首页墙上，但仍会出现在「所有留言」窗口中；
  `parent` 是回复的留言序号（0 起），回复会显示在对方留言下方。

## 修改指引

- **导航栏 / 页脚**：只在 `assets/js/core/components.js` 维护，所有页面自动同步。
- **版本号 / 构建日期**：`assets/js/core/site.js`（关于页、终端 `version` 共用）；
  发版时同时更新 `changelog.json`、`VERSION.txt`，并把 HTML / JS 里的 `?v=` 参数统一改成新版本。
- **留言弹窗 / 回复**：结构与提交逻辑在 `assets/js/home/wall.js`，样式在 `assets/css/wall.css`；
  回复数据由 `api/comment.php` 的 `parent` 字段写入。
- **中文字体**：`tools/build_fonts.py` 用 `tools/fonts/subset-chars.txt` 重新生成
  `assets/fonts/sarasa-gothic-sc-<字重>.woff2`（每个字重约 1.2 MB，需先准备完整 TTF）。
- **颜色 / 圆角 / 动效曲线**：`assets/css/tokens.css`。
- **图片**：直接替换 `assets/img/` 下的对应文件。
- **中文字体**：正文使用更纱黑体 SC 的子集。改了中文文案后需重新生成子集，
  否则新增汉字会回退到系统字体（`tools/` 脚本未归档，见 MIRROR-NOTES.md）。

## 功能细节

- **主题**：浅色 / 深色双主题，跟随系统并记忆用户选择（`localStorage: ms.theme`）。
- **点阵屏**：Canvas 绘制小圆点阵列，支持鼠标径向高光、音频频谱律动、逐字打字与像素动画。
- **动效**：统一 `--ease` / `--ease-spring` 曲线，尊重 `prefers-reduced-motion`。
- **终端彩蛋**：解锁后可在任意页面打开，支持 `help`、`display`、`nb`、`love` 等命令。
- **留言墙**：首页固定展示最新 12 条，「所有留言」窗口支持搜索与时间排序。

## 部署

站点托管在**热铁盒网页托管**，域名 `macroying.cn`（解析到热铁盒控制台给出的 CNAME 目标），
通过 GitHub Actions 自动部署：推送到 `main` 即发布，也可在 Actions 页手动触发。

- 部署配置：`rth-host.json`（`outdir` 为仓库根目录，`site` 为 `macroying.cn`）
- 工作流：`.github/workflows/deploy.yml`
  1. `actions/checkout` 拉取仓库
  2. `deno run -A tools/sync-comments.ts` 先抓一次线上留言写回 `data/comments.json`，
     避免部署把云函数新写入的留言覆盖掉（抓取失败时保留仓库版本，不阻断部署）
  3. `deno -Ar https://host.retiehe.com/cli deploy` 上传站点，凭据来自仓库 Secret
     `RTH_API_KEY`（热铁盒 API 密钥）
- 本地手动部署：先 `deno run -A tools/sync-comments.ts`，再
  `RTH_API_KEY=... deno -Ar https://host.retiehe.com/cli deploy`

也可以部署到任意静态托管（对象存储 / CDN / 静态服务器），没有构建步骤需要生成。

留言功能依赖 `api/comment.php`（PHP 云函数，读写 `data/comments.json`）。注意：

- 自动部署会用仓库里的 `data/comments.json` 覆盖线上文件；工作流已内置部署前同步线上留言的步骤，
  正常情况下不会丢留言。手动用 CLI 部署时请记得先运行 `tools/sync-comments.ts`。
- 换成纯静态托管时，读取会回退到静态 `data/comments.json`，提交不可用，需要自备
  Serverless Function / 留言服务（如 Giscus）替换 `assets/js/home/wall.js` 里的接口调用。

本仓库**未启用 GitHub Pages**。

## 许可与致谢

本项目采用双许可：

| 范围 | 许可 | 文件 |
| --- | --- | --- |
| 代码：`assets/js/`、`assets/css/`、页面骨架、目录结构 | **MIT** | [LICENSE](LICENSE) |
| 内容：文案、照片、作品图、OG 图、界面设计 | **CC BY-NC-SA 4.0** | [LICENSE-CONTENT.md](LICENSE-CONTENT.md) |

内容许可要求：**署名**（标注 macroying.cn · MacroYing 并链接）、**非商业性使用**、
**相同方式共享**。商业使用或另行授权请联系 <mailto:2864297054@qq.com>。

不在上述范围内、遵循各自许可的第三方素材：

- Montserrat、Sarasa Gothic SC、JetBrains Mono：SIL Open Font License 1.1。
- Material Symbols：Apache License 2.0；Simple Icons：CC0 1.0。
- 背景音乐《Shape of You》版权归 Ed Sheeran 及相关权利人所有，仅作个人站点展示用途，不可再分发。
