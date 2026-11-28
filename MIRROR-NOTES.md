# macroying.cn 站点点镜像说明

- 抓取时间：2026-11-22（Asia/Shanghai）
- 来源：https://macroying.cn/（托管平台 retinbox / cdn.rthe.cn）
- 站点版本：v0.3.3，构建日期 2026-11-18（见 VERSION.txt、assets/js/core/site.js）

## 已抓取（本地可独立运行）

| 类别 | 内容 |
| --- | --- |
| 页面 | index.html、about.html、status.html、404.html |
| 数据 | changelog.json、data/comments.json、data/photos.json |
| 样式 | assets/css/ 17 个文件（含 tokens / base / nav / 各模块） |
| 脚本 | assets/js/boot.js + core/(13) + home/(5) + pages/(4) |
| 字体 | Montserrat、JetBrains Mono、Sarasa Gothic SC ×4 字重（整包，约 1.1 MB） |
| 图片 | 头像、OG 图、网站图标、照片墙 5 张、作品 2 张、站点图标 7 个、赞助码 2 张 |
| 音频 | assets/audio/bgm.mp3（3.7 MB） |
| 其他 | VERSION.txt、sitemap.xml、docs/readme.rendered.html |

约 80 个文件 / 6.4 MB。已在本地用 `python3 -m http.server` 验证：页面与资源全部 200，
所有 ES Module 相对引用均可解析。

## 抓不到的文件（源站本身没有以可下载形式提供）

1. **api/comment.php 源码**——托管平台把 PHP 当云函数执行，只返回 JSON。
   已把接口的实际响应存为 `api/comment.get.json` 作为样例。
   现在的 `api/comment.php` 是按站点 README 记录的行为（GET 返回 `{comments}`、POST 校验
   名称 24 字 / 内容 800 字后追加）**重写的兼容实现**，接口字段与 `assets/js/home/wall.js` 对齐。
2. **tools/build_font_chunks.py 等 tools/ 下脚本**——服务器执行这些文件，
   直接请求返回 500，拿不到源码。
3. **README.md 原始 Markdown**——托管平台把 Markdown 渲染成 HTML 页面返回，
   原文无法直接下载；已原样保存渲染结果到 `docs/readme.rendered.html`。
4. **中文字体分包 `sarasa-gothic-sc-<字重>-<NN>.woff2`**——源站就没生成：
   `assets/css/fonts-cjk.css` 仍是占位说明，HTML 里 preload 的 `-400-00` / `-700-00`
   在源站同样 404。整包字体已全部拿到，显示效果不受影响。
5. **assets/img/sites/github.png**——源站 404，页面回退到「首字母 + 品牌色」图标。

## 对文件做过的改动

- 所有 `https://cdn.rthe.cn/cached-<hash>/macroying.cn/...` 绝对地址
  改写为站内相对路径（`assets/...`），因此不依赖原 CDN。
- 页面里指向 `https://macroying.cn/...` 的绝对链接改写为根相对路径。
- 去掉文件名上的 `?v=0.3.3` 查询串（内容不变），其余内容保持原样。

## 部署提示

- 纯静态托管（GitHub Pages / 任意静态服务器）可直接跑，无需构建步骤。
- 留言功能依赖 `api/comment.php`：静态托管下读取会回退到 `data/comments.json`，
  提交留言不可用。若要保留留言，需要换成 PHP 环境，或改用 Serverless Function /
  Giscus 之类的方案。
- `assets/audio/bgm.mp3` 是 Ed Sheeran《Shape of You》，版权归原权利人，
  站点 README 说明仅作个人展示；放进公开仓库前请自行确认。
