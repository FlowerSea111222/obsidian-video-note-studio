# 上架提交清单

本文件是提交到 Chrome Web Store、Microsoft Edge Add-ons、Firefox AMO 的操作清单。扩展的包、截图和文案已经准备好；**开发者账号注册、隐私政策公开托管和最终提交需要你本人完成**（涉及账号、付款和身份验证）。

## 0. 提交前检查

- [ ] 版本号已更新：`vns-browser-extension/package.json` 的 `version`（构建时写入两个 manifest）。
- [ ] `npm test` 全部通过（当前 56 项）。
- [ ] `npm run build` 成功。
- [ ] `npm run lint:firefox`：0 error / 0 warning。
- [ ] `npm run package` 生成：
  - `dist/vns-browser-extension-chrome-1.1.0.zip`
  - `dist/vns-browser-extension-firefox-1.1.0.zip`
  - `dist/vns-browser-extension-source-1.1.0.zip`（AMO 源码包）
- [ ] `node scripts/e2e.mjs` 通过（需要本机 Edge；`27125` 未被其他桥接占用）。
- [ ] 真实插件联调通过（可选但推荐）：Obsidian 运行、插件 ≥ 1.12.0、桥接开启，`VNS_PAIR_CODE` 指向当前配对码，运行 `node scripts/e2e-real.mjs`。
- [ ] 截图与 `store/screenshots/` 一致，不含真实 Cookie 值 / 私人笔记。
- [ ] 隐私政策已托管到公开 URL，且链接可匿名访问。

### 隐私政策 URL

`PRIVACY.md` 位于插件仓库根目录。仓库公开后可使用：

```
https://github.com/FlowerSea111222/obsidian-video-note-studio/blob/main/PRIVACY.md
```

如果仓库不是公开的，请把 `PRIVACY.md` 放到 GitHub Pages / 任意公开静态页面，并把实际 URL 填入商店后台与扩展设置页的「关于」链接。

> 扩展设置页「关于」目前链接到上述 GitHub blob 地址。若实际 URL 不同，请改 `src/options/options.html` 中「隐私政策」链接后重新构建。

## 1. Chrome Web Store

1. 注册 Chrome Web Store 开发者账号（一次性 $5，需邮箱与发布者验证）。
2. 打开 [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)，创建新项目。
3. 上传 `dist/vns-browser-extension-chrome-1.1.0.zip`。
4. **Store listing**：填写 `store/chrome-listing.md` 中的名称、短描述、详细描述、类别、语言、主页、支持 URL。
5. **Graphics**：上传 `store/screenshots/` 下的 1280×800 截图（1–5 张）和 `store/promo-440x280.png`。
6. **Privacy practices**：
   - 单一用途：填写 `store/chrome-listing.md` 的「单一用途说明」。
   - 数据使用：如实勾选 `Authentication information` 与 `Website content`；说明仅在本机发送到用户的 Obsidian 插件、不传给开发者 / 第三方。其余选项按表单如实填写（不出售、不用于无关用途、不用于信用评估）。
   - 远程代码：选择「否」。
   - 隐私政策 URL：填入公开 URL。
   - 权限理由：逐项复制 `store/chrome-listing.md` 的「权限理由」。
7. **Test instructions**：复制 `store/chrome-listing.md` 的「审核测试说明」。
8. 提交审核。审核时间通常数小时到数天；若被拒，按拒绝原因修改文案 / 权限说明，不要反复原样提交。

## 2. Microsoft Edge Add-ons

1. 注册 [Microsoft Partner Center](https://partner.microsoft.com/) 开发者账号（免费）。
2. 创建新扩展提交，上传同一个 Chrome zip（`dist/vns-browser-extension-chrome-1.1.0.zip`）。
3. 填写商店信息（可直接复用 Chrome 文案）、截图、隐私政策 URL。
4. 在「权限」/「隐私」部分说明 Cookie 与网页内容的本地处理方式。
5. 提交审核。Edge 审核通常也需要说明与外部 Obsidian 插件的关系；可复用 Chrome 的审核测试说明。

## 3. Firefox AMO

1. 登录 [Firefox Add-ons Developer Hub](https://addons.mozilla.org/developers/)。
2. 点击「Submit a New Add-on」。
3. 上传 `dist/vns-browser-extension-firefox-1.1.0.zip`。
4. 选择发布方式：
   - **On this site**（AMO 列表公开）——推荐，用户可直接搜索安装。
   - **On your own site**（仅签名，不公开列表）——如果你要自己分发。
5. 填写 `store/firefox-listing.md` 中的名称、摘要、详细描述、类别、主页、支持 URL、隐私政策 URL。
6. 数据收集权限：确认 manifest 已声明 `["none"]`（按 AMO 定义，数据仅在本机与用户自己的 Obsidian 插件之间流转，不传输到开发者或第三方服务器），并在后台备注中说明这一点。
7. 上传截图（`store/screenshots/` 下 1280×800）。
8. 如审核要求源代码：上传 `dist/vns-browser-extension-source-1.1.0.zip`，并备注构建命令 `npm install && npm run build`、无混淆 / 无远程代码。
9. 提交审核。首次提交可能被要求补充权限 / 数据流说明；按 `store/firefox-listing.md` 的「审核备注」回复。

## 4. 常见审核风险与应对

| 风险 | 应对 |
| --- | --- |
| 读取 Cookie 被质疑 | 明确：仅在用户点击抓取 + 站点权限授权后读取；先展示清单、用户勾选确认；只发本机 `127.0.0.1`；不保存 Cookie 值；隐私政策披露 authenticationInfo。 |
| 广泛可选主机权限 | 说明安装时零主机权限，实际按当前站点申请；代码中 `permissions.request` 只请求 `permissionOriginsFor()` 计算出的域名。 |
| 需要外部应用才能完整使用 | 说明扩展可独立完成剪藏（复制 / 下载 Markdown）与 Cookie 抓取（复制请求头）；完整写入 Obsidian 需要用户自己的插件，插件开源可安装；不绕过登录 / 付费墙。 |
| 远程代码 | 没有远程脚本 / eval / 动态 import；CSP 限制为 `self`；所有 JS 都在安装包内。 |
| 权限与功能不符 | `tabs`、`history`、`webRequest` 等均未申请；`clipboardWrite`、`notifications` 只用于用户可见操作。 |
| 截图误导 | 截图使用本地测试页 / 测试 Cookie 名称（无真实值），并展示确认清单；不使用「官方认证」等误导文案。 |

## 5. 上架后

- [ ] 把商店链接补到插件 README / 扩展 README / 插件设置页说明。
- [ ] 在插件 GitHub Release 中附上扩展 zip 与更新日志。
- [ ] 如需更新扩展：修改 `package.json` 版本 → `npm run package` → 重新提交；插件端兼容版本写入 `vns-browser-extension/README.md` 与 `CHANGELOG.md`。
- [ ] 定期检查插件 / 扩展的 `PRIVACY.md` 是否仍与实现一致。

## 6. 不要提交的内容

- `node_modules/`、`dist/chrome-e2e/`、本地 Edge profile、真实 Cookie / 配对码 / API Key。
- 真实 Obsidian 库中的笔记或用户数据。
- 任何测试生成的临时文件（`plugin-test.log` 等）。

