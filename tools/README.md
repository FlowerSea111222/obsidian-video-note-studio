# tools/ —— 开发与发布工具

所有脚本都可以在仓库根目录直接 `node tools/<name>` 运行。`oneoff/` 是历史一次性脚本（已不再维护，仅留档）。

## 最常用（已接入 npm scripts）

| 命令 | 脚本 | 作用 |
|---|---|---|
| `npm run facts` | `gen-readme-facts.mjs` | 从代码/产物重算 README 事实块（版本、体积、设置项数、测试套件数）；`npm test` 会以 `--check` 校验它没过期 |
| `npm run versions` | `sync-versions.mjs` | 同步 `manifest.json` / `package.json` / `versions.json` 等版本号 |
| `npm run check:mixin` | `check-mixin.cjs` | 检查三个 mixin（`asr.js` / `visual.js` / `douyin-page.js`）用到的名字是否都从 `SUBSYS_TOOLS` 注入 |
| `node tools/check-dead-decls.cjs` | `check-dead-decls.cjs` | 顶层声明死代码检查（`npm test` 末尾自动跑）：声明后在整个仓库找不到第二次引用的顶层名字会报错 |
| `npm run docs:settings` | `gen-settings-doc.mjs` | 从 `src/modules/60-settings-sync.js` 导出设置项清单到 `SETTINGS.md`（参数可指定输出路径） |
| `npm run docs:changelog` | `sync-changelog.cjs` | 把 `CHANGELOG.md` 里缺的版本条目补进 `README.md`（幂等） |
| `npm run pdfjs:pack` | `build-pdfjs-bundle.mjs` | 把 `node_modules/pdfjs-dist` 打成 `pdfjs-bundle.b64`（`build.mjs` 缺少该文件时会自动调用它） |
| `npm run smoke:real` | `smoke-cdp.cjs` | 通过 CDP 连真实 Obsidian 做冒烟（需本机开着 Obsidian，默认不跑） |

## 发布相关（需本机凭据，谨慎调用）

| 脚本 | 作用 |
|---|---|
| `push-github.mjs` | 把源码推送到 GitHub（`npm run release` 会调用，需 `--apply` 才真正提交） |
| `release-github.mjs` | 创建 tag 与 GitHub Release 并上传 `main.js` / `manifest.json` / `styles.css` / `pdfjs.pack` / `hls.light.min.js` |

## 一次性 / 归档

`oneoff/` 里的脚本（`pull-check.cjs`、`pull-github.cjs`、`restore-from-gh.cjs`、`unpack-pdfjs.cjs`、`extract-mixin.cjs`、`strip-overview.mjs`、`strip-setting-descs.cjs`、`p-pdfcopy.cjs`、`p-pdfselect.cjs`、`smoke-asr.py`）只在历史会话中使用过，其中几个硬编码了个人路径，不要接入构建或测试。
