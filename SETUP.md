# SETUP —— 换电脑 / 新环境开工清单

这份文档只讲**开发环境怎么搭起来**。只想装插件用的看 [README](README.md)；插件内部实现与历史决策看 [DEV-NOTES](DEV-NOTES.md)；改界面前必读 [DESIGN-SYSTEM](DESIGN-SYSTEM.md)。

适用场景：第二台电脑第一次开工、本机重装、或把目录删掉重新从 GitHub 拉取。

---

## 0. 前提

| 需要 | 版本 | 检查 |
| --- | --- | --- |
| Node.js | 22 或更高（CI 用 22） | `node -v` |
| Git | 任意较新版本 | `git --version` |
| Obsidian 桌面版 | 1.5.0 或更高（`manifest.json` 的 `minAppVersion`） | 设置 → 关于 |

插件是 `isDesktopOnly: true`，移动端跑不了。

---

## 1. 克隆仓库

```bash
git clone --filter=blob:none https://github.com/FlowerSea111222/obsidian-video-note-studio.git "D:/video note studio"
cd "D:/video note studio"
```

仓库是 **public**，clone / pull 不需要任何凭证；只有 `push` 需要 token（见 §7）。

> **为什么带 `--filter=blob:none`**：这是 partial clone，历史完整、`.git` 只有 636 KB、15 秒完成，而且能正常 commit / push。本机 2026-12-08 实测**不带这个参数会卡住，最后报 `fatal: early EOF`**（历史里有多版 3.3 MB 的 `pdfjs.pack`，整包传输在这条网络下会被掐断），`git fetch --unshallow` 同样失败。
>
> `--depth 1` 也能秒下，但那是浅克隆：`git log` 只能看到一条、push 受限，只适合临时看代码，不要用来长期开发。

目录名带空格没问题，但**所有命令都要给路径加引号**。

---

## 2. 装依赖 + 构建 + 自测

```bash
npm ci            # 只装 esbuild 与 pdfjs-dist 两个 devDependency，1~10 秒
node build.mjs    # src/main.js → main.js；首次会顺带生成 pdfjs-bundle.b64（3.3 MB）
npm test          # 必须在 build 之后跑
```

> 如果 `npm ci` 在 Git Bash 里一闪而过、什么也不打印（`exit 126`），是 `npm.cmd` 在 MSYS 下的毛病，绕开它：
>
> ```bash
> node "$(dirname "$(command -v node)")/node_modules/npm/bin/npm-cli.js" ci
> ```
>
> 或者直接在 PowerShell / cmd 里跑 `npm ci`。

**`npm test` 一定要在 build 之后**：`tests/` 下 5 个用例文件都会读取产物 `main.js`，没有产物会直接报找不到文件。

正常输出长这样：

```
没有 pdfjs-bundle.b64，先生成…
文件 209 个
构建完成：src/main.js 631.1 KB → main.js 409.3 KB（206 个 PDF 文件清单，引擎外置为 pdfjs.pack 3343.4 KB）
```

`main.js` 的大小由源码决定（build 是确定性的，同一份 `src/main.js` 在任何机器上产出字节相同），但会随源码改动而变——2026-12-08 时是 424154 字节。判断环境对不对不用死记这个数：连跑两遍 `node build.mjs`，两次产出的字节数一致、且 `git status` 依然干净（产物已被忽略，不会产生 diff），就说明环境没问题。

`npm test` 在新克隆上的基线（2026-12-08 实测，全部 exit 0）：`run` 164 项、`proxy` 15 项、`settings-render` 20 项、`buildnote` 17 项 PASS，`dist-load` 无 PASS 行（它只验证三个文件能否独立加载，输出 `分发目录内容: …` 即正常）。源码改动会带来项数变化，这里只作量级参照。

**构建是确定性的**：同一份 `src/main.js` 在任意机器、任意次构建，产出的 `main.js` 字节完全相同。所以 `git diff` 能可靠地告诉你「源码改了没」，也可以用它核对另一台机器的环境是否正确。

---

## 3. 部署到本机 Obsidian

```bash
node deploy.mjs            # 复制到 vault 的插件目录
node deploy.mjs --check    # 只校验文件齐全，不复制
```

`deploy.mjs` 里有一个默认目标 `C:\Users\Administrator\Documents\Obsidian Vault`，**换电脑必须覆盖**，否则会拷到不存在的路径：

```bash
# Git Bash
OBSIDIAN_VAULT="C:/Users/你/Documents/Obsidian Vault" node deploy.mjs

# PowerShell
$env:OBSIDIAN_VAULT="C:\Users\你\Documents\Obsidian Vault"; node deploy.mjs

# cmd
set OBSIDIAN_VAULT=C:\Users\你\Documents\Obsidian Vault && node deploy.mjs
```

插件目录里还有 `data.json`（API Key、模型路由、习惯统计等设置）。它**不属于源码，deploy 不会覆盖、也不会被同步到另一台电脑**，换机后需要在插件设置里重新填一次。

---

## 4. 让插件真正生效

> **不要按 Ctrl+R** —— 本机 Obsidian 里它没有绑定任何功能，按了只会白按。

三种可行方式，任选一种：

1. 设置 → 第三方插件 → **关闭** Video Note Studio 再**打开**；
2. 命令面板（`Ctrl+P`）搜 **`Reload app without saving`**；
3. 直接退出 Obsidian 再启动。

---

## 5. 日常同步约定

一台机器干完活、离开之前**一定 push**，哪怕只是半成品——否则另一台电脑上是看不见的。

```bash
git pull --rebase                 # 开工第一件事
# ……干活……
git add -A && git commit -m "feat: ..."
git push                          # 收工最后一件事
```

两台电脑不同时使用，所以基本不会冲突。万一出现「A 机没推、B 机改了」：

```bash
# B 机
git commit -am "wip" && git push

# A 机
git stash
git pull --rebase
git stash pop
```

不要用 `git push --force` 覆盖。

---

## 6. 不在仓库里的东西

这张表是「换电脑之后要补什么」的全部答案：

| 内容 | 为什么不进 Git | 换机后怎么来 | 会丢吗 |
| --- | --- | --- | --- |
| `node_modules/` | 平台相关，跨机复用会炸 | `npm ci` | 不会 |
| `main.js` | 构建产物，走 Release 资产分发 | `node build.mjs` | 不会，可字节级重建 |
| `pdfjs.pack` | 同上（3.3 MB 引擎包） | `node build.mjs` 顺带产出 | 不会 |
| `pdfjs-bundle.b64` | 从 `pdfjs-dist` 生成，别占仓库 | `node build.mjs` 首次自动生成 | 不会 |
| `_refs/` | 参考用的第三方插件克隆（6.9 MB） | 自行 `git clone` 那几个参考仓库 | **会丢** |
| `_test/` | 本地探针用的音频 / 素材（7.4 MB） | 自己重新准备 | **会丢** |
| vault 插件目录 + `data.json` | 用户数据，不属于代码 | `node deploy.mjs` + 手填设置 | **设置会丢** |

所以「删掉本地目录、从 GitHub 重拉」在**代码层面是安全的**（所有源码、文档、脚本都在仓库里，clone 后 build + test 全绿），但以上三行标「会丢」的东西要先备份——见 §8。

---

## 7. 常见问题

**`Cannot find module .../main.js` 或测试报找不到 main.js**
→ 还没构建。先 `node build.mjs`，再 `npm test`。

**`deploy.mjs` 报「缺少文件：main.js」**
→ 同上。构建后再执行；`pdfjs.pack` 缺失不致命（`.gitignore` 里它是可选资产），只是首次打开 PDF 时需要联网下载引擎。

**`git clone` 卡住，或报 `fatal: early EOF`**
→ 加上 `--filter=blob:none`（见 §1）；本机不走 partial clone 会失败。

**`git push` 卡着要密码 / 认证失败**
→ 本机 `~/.gitconfig` 是空的、`credential.helper` 没真正生效，必须显式指定：

```bash
GIT_TERMINAL_PROMPT=0 git -c credential.helper=store push origin HEAD:main
```

token 存在 `~/.git-credentials`。第二台电脑要么放同样的文件，要么首次 push 时交互输入一次。

**插件装了但界面没变**
→ 见 §4，多半是没重载；再确认 `deploy.mjs` 的目标 vault 是你在用的那个。

**PDF 能打开但很慢 / 报校验失败**
→ 首次打开会把引擎解到插件目录的 `pdfjs/`，并按 SHA-256 校验。校验失败时删掉插件目录下的 `pdfjs/` 重新打开即可。

---

## 8. 可选：把本机目录删掉重新拉取

想验证「仓库是否自包含 / 环境是否干净」时可以做，但先备份三样不在仓库里的东西：

```bash
cd "D:/video note studio"

# 0) 确认没有未提交的改动
git status --short          # 必须是空的

# 1) 备份未推送的本地分支（如有）
git branch --list 'wip/*'
git bundle create ../vns-wip.bundle wip/ui-native-design

# 2) 备份被忽略但不可重建的素材
mkdir -p ../vns-keep
cp -r _refs _test ../vns-keep/
```

然后：

```bash
cd ..
rm -rf "video note studio"
git clone --filter=blob:none https://github.com/FlowerSea111222/obsidian-video-note-studio.git "video note studio"
cd "video note studio"
npm ci && node build.mjs && npm test
cp -r ../vns-keep/_refs ../vns-keep/_test .
git fetch ../vns-wip.bundle 'refs/heads/*:refs/heads/*'   # 恢复 wip 分支
```

这条路径**已经实测验证过**（2026-12-08）：用 `--filter=blob:none` 克隆后 `npm ci` + `node build.mjs` + 4 个测试文件全绿、`node deploy.mjs --check` 五个文件齐全，产出的 `main.js` 与 Release 资产字节一致。所以删掉本地目录不会丢任何源码。

**唯一的前提是别在克隆失败的状态下就删**：先按 §1 把新目录克隆下来、跑通 build + test，再回来删旧的。本机不走 `--filter=blob:none` 的完整克隆会失败（见 §1），这条要注意。

vault 里的插件目录**不要删**——里面有你填的设置和已解出的 PDF 引擎；重装插件用 `node deploy.mjs` 覆盖三个文件即可。

---

*最后更新：2026-12-08*
