# Video Note Studio — UI 设计规范

> 写给**后续要改这个插件 UI 的人 / 模型**。目标只有一个：改完之后界面仍然像 Obsidian 自带的，
> 而不是像另一个 App 塞进来的网页。
>
> 适用版本：v1.1.4 起（`src/main.js` + `styles.css` 结构）。
> 配套文件：`src/styles.css`（样式源码，按章节编号组织；根目录 `styles.css` 是 `npm run build` 压出的产物，不要直接改）、`src/main.js`（界面层 DOM 构造）。

**第一次改这个插件？按这个顺序读：**

| 你要做的事 | 读哪几节 |
| --- | --- |
| 加一个新功能，要做界面 | **§9 新增功能 UI 实施手册**（先看 §9.0 决策树） |
| 改某个现有界面的样式 | §0 硬规则 → §3 组件规范 → §6 优先级规则 |
| 觉得某个颜色 / 字号不对 | §2 Token 体系 |
| 按钮 / 输入框被原生样式污染 | §6 优先级规则 + §3.1 按钮白名单 |
| 改完要验收 | §10 自检清单 → §11 验收方式 |
| 想知道某个类名在哪用 | §8 现有组件索引 |

---

## 0. 六条硬规则（违反即视为改坏）

1. **不写死颜色。** 用 Obsidian 变量（`--background-*` / `--text-*` / `--interactive-*`），
   或本插件的 `--vns-*` token（它们本身也是映射到 Obsidian 变量的）。
   *唯一例外*：**内容画布**（视频舞台、PDF 页面、压在封面图上的角标）——这些与主题明暗无关。
2. **不重画原生控件。** 按钮、输入框、下拉、复选框、菜单、弹窗、滚动条 —— 优先用原生元素 + 原生类
   （`button` / `input` / `select.dropdown` / `.menu` / `.clickable-icon` / `.modal`）。
   插件只加**布局**与**少量变体**。
3. **不用 emoji 当图标。** 一律 `setCtlIcon(el, "<lucide-name>")`（内部 `obsidian.setIcon`）。
   日志里的 `✅ / ❌` 是**文字状态标记**，不算图标，不要动。
4. **不用 `!important`。** 压不过原生样式时用**提高选择器优先级**（见 §6）。
   现存的两处 `!important` 在「减少动效」块里，属于无障碍例外，不要模仿。
5. **不动功能逻辑。** UI 改造只改外观与结构；改完必须 `npm run build && npm test` 全绿。
6. **不要"顺手优化"既定决策。** 见 §12，那里列的都是用户明确要求过的东西。

> **机器守卫**：`npm run lint:ui`（`scripts/lint-ui.cjs`，已接进 `npm test`）检查上面规则里能静态判定的部分：
> 写死颜色（内容画布白名单外，R1）、emoji 当图标（R3）、`!important`（R4，阅读器隔离块与减少动效块除外）、
> 布局属性做过渡（R5）、`--vns-*` token 必须声明在 `body` 且被引用（R6）、纯图标按钮必须有 `title`/`aria-label`（R7）、
> 自绘可点 `div` 必须可聚焦（R8）。新增 UI 前后都跑一遍；白名单只加在本插件明确需要的地方，不要为了转绿而放宽。

---

## 1. 仓库结构与改动流程

| 路径 | 说明 |
| --- | --- |
| `src/main.js` | **源码**（可读，13700+ 行）。界面层都在这里改 |
| `main.js` | 构建产物（esbuild 压缩，**不要手改**） |
| `src/styles.css` | **样式源码**，手写维护；根目录 `styles.css` 是构建产物（不要手改） |
| `build.mjs` | `src/main.js` → `main.js`（压缩）、`src/styles.css` → `styles.css`（压缩），同时产出 `pdfjs.pack` |
| `deploy.mjs` | 同步到 vault（`node deploy.mjs` / `--check`） |
| `tests/` | `npm test` = 单元（130）+ 代理（15）+ 产物加载 + 设置页渲染 |
| `DESIGN-SYSTEM.md` | 本文件。**改 UI 前先读，改完记得回来更新** |

**标准流程**

```bash
npm install          # 首次需要（esbuild / pdfjs-dist）
# 改 src/main.js 和/或 src/styles.css
npm run build        # 重新生成 main.js 与 styles.css（务必执行，否则改的是源码不生效）
npm test             # 必须全绿
node deploy.mjs      # 同步到 vault，然后 Obsidian 里 Ctrl+R 重载
```

> ⚠️ 改完 `src/main.js` 或 `src/styles.css` 都必须先 `npm run build`，再 `node deploy.mjs`。根目录的 `styles.css` 也一样要构建，不要直接改它。
> `deploy.mjs` 里那句「本插件没有构建步骤」是旧注释，已经过时。

---

## 2. Token 体系

### 2.1 插件自己的 token（`styles.css` 第 0 节，声明在 `body`）

**新代码一律用 `--vns-*`，不要直接写 Obsidian 变量**，这样换主题 / 调密度时只改一处。

> ### ⚠️ token 必须声明在 `body` 上，绝不能写 `:root`
>
> Obsidian 的原生变量（`--size-4-*` / `--radius-*` / `--font-ui-*` / `--interactive-accent` /
> `--background-modifier-border` …）**全部声明在 `body`**，`:root`（html）上取不到。
> 于是 `var(--x)` 在 `:root` 上求值失败 → 整个 `--vns-*` token 变成「无效值」，
> 引用它的 `border` / `color` / `font-size` 会被**整条丢弃**（表现为：没有边框、没有强调色、
> 进度条不上色、字号回落）。带 fallback 的 token（`var(--size-4-1, 4px)`）会静默用 fallback，
> 所以问题不会一眼看出来。
>
> 2026-12-06 修复：token 块选择器从 `:root` 改为 `body`。
> **改 token 时永远不要把它挪回 `:root`。**

| Token | 映射 | 用途 |
| --- | --- | --- |
| `--vns-space-1..5` | `--size-4-1/2/3/4/6` = 4/8/12/16/24px | 间距 |
| `--vns-radius-s/m/l` | `--radius-s/m/l`（fallback 6/10/14px） | 圆角 |
| `--vns-fs-smaller/small/medium` | `--font-ui-smaller/small/medium` ≈ 12/13/15px | 界面字号 |
| `--vns-fs-body` | `--font-text-size` | 阅读器正文 |
| `--vns-ok / -warn / -bad` | `--color-green / -yellow / -red` | 状态色 |
| `--vns-accent / -hover` | `--interactive-accent / -hover` | 强调色 |
| `--vns-accent-soft / -ring / -glow` | accent 按 14% / 30% / 42% 混透明 | 浅底 / 焦点环 / 光晕 |
| `--vns-border / -hover` | `--background-modifier-border(-hover)` | 边框与分隔线 |
| `--vns-control-h` / `-s` | 30px / 26px | 控件高度（工具栏 30，收藏界面 26） |
| `--vns-shadow-1 / -2 / -pop` | 自定义阴影 | 卡片 / 浮层 / 弹出 |
| `--vns-z-ctl / -menu / -pop / -selbar` | 2 / 20 / 30 / 9000 | 层级（见 §3.12） |
| `--vns-ease` / `--vns-speed` | `cubic-bezier(.25,.6,.3,1)` / `150ms` | 动效（见 §3.13） |
| `--vns-canvas-bg` | `#2b2b2f` | **内容画布底色**（PDF 页面等，与主题无关） |

### 2.2 Obsidian 原生 token 速查（深色 / 浅色实测值）

| Token | 深色 | 浅色 |
| --- | --- | --- |
| `--background-primary` | `#1C1C1C` | `#ffffff` |
| `--background-primary-alt` | `#232323` | `#fafafa` |
| `--background-secondary` | `#282828` | `#f6f6f6` |
| `--background-modifier-border` | `#333333` | `#e4e4e4` |
| `--background-modifier-border-hover` | `#3f3f3f` | `#dadada` |
| `--background-modifier-border-focus` | `#555555` | `#bdbdbd` |
| `--text-normal` / `-muted` / `-faint` | `#dadada` / `#b3b3b3` / `#666666` | `#222222` / `#5c5c5c` / `#ababab` |
| `--interactive-normal` / `-hover` | `#333333` / `#3f3f3f` | `#ffffff` / `#fafafa` |
| `--color-red / -yellow / -green` | `#fb464c` / `#e0de71` / `#44cf6e` | `#e93147` / `#e0ac00` / `#08b94e` |
| `--radius-s / -m / -l` | 4 / 8 / 12px | 同 |
| `--font-ui-smaller / -small / -medium` | 12 / 13 / 15px | 同 |
| `--icon-xs / -s / -m / -l / -xl` | 14 / 16 / 16 / 18 / 32px | 同 |

字体用 `--font-interface`（界面）/ `--font-text`（正文）/ `--font-monospace`（日志），
**不要写 `font-family: system-ui`**。时间码用 `font-variant-numeric: tabular-nums`。

### 2.3 什么时候该新增 token

先问三个问题，**都答"是"才新增**，否则直接用现有 token 或原生变量：

1. 这个值会在**两处以上**用到吗？（只用一次就写 inline，别污染 token 表）
2. 它是**设计意图**而不是某个具体数值吗？（「浮层阴影」是意图；「8px」不是）
3. 它需要**跟随主题**吗？（需要 → 必须映射到 Obsidian 变量，不能写死）

新增时加到 `styles.css` 第 0 节 `body {}` 块里，按现有分组归类并写一行注释说明用途。
**永远不要在具体规则里就地定义 `--vns-xxx`**（会散落各处、无法统一调整）。

---

## 3. 组件规范

### 3.1 按钮

| 场景 | 写法 |
| --- | --- |
| 插件按钮（工具栏 / 操作条 / 弹窗） | `vnsButton(parent, "生成笔记", "", "file-plus")` → `<button class="vns-btn"><span class="vns-btn-icon">svg</span><span class="vns-btn-label">文字</span></button>` |
| 纯图标按钮 | `createEl("button", { cls: "clickable-icon" })` + `setCtlIcon` + `title` / `aria-label` |
| 收藏界面等无类名按钮 | 由第 9 节统一收编，不要单独加样式 |
| 视频叠加层按钮 | `cls: "vns-ctl-btn"`（见 §3.8） |
| 加载中 | 加 `mod-loading`（原生自带转圈） |

**⚠️ 主按钮不填强调色。** `.vns-btn.is-accent` 与普通按钮**外观完全一致**（同为描边风格），
这是用户明确要求过的「视觉零差异」。不要"修"成 accent 实心。

#### 🔴 新增容器里的按钮不会自动被统一（最容易漏）

`styles.css` 里「0.9.42 · 按钮统一」块是**父选择器白名单**，只有列在里面的容器，
其按钮才会拿到统一的 `font-family` / 字色，**`mod-cta` 才会被改成描边风格**：

```
.vns-root  .vns-actionbar  .vns-bili-content  .vns-fav-view  .vns-fav-tools
.vns-fav-foot  .vns-fav-actions  .vns-fav-card-actions  .vns-pdf-bar  .vns-feedback-card
.vns-wb
```

**后果**：新写一个 `.vns-xxx-panel` 面板，里面的按钮会吃 UA 默认值（字体不对、
文字可能变黑），`mod-cta` 会是主题强调色实心——和全站其他按钮不一致。

**做法**：新增带按钮的容器时，**必须把这个容器加进那三个白名单**（普通 / `mod-cta` / `:hover`）。
或者把新面板挂在 `.vns-root` 里面，蹭它的规则。

### 3.2 输入框 / 下拉 / 复选框

- 文本 / 搜索：原生 `input`，插件只管 `flex` / `min-width` / `height`。
- 下拉：`select.dropdown`；收藏界面的下拉统一自绘箭头 + 完整盒模型（第 13 节），
  宽度用 `max-width` 限死（`select.vns-fav-folder` / `select.vns-fav-filter`）。
- 复选框：选片卡片上的勾选框是**自绘**的（第 13 节，选择器 0-3-1），
  因为要压过核心 `input[type=checkbox]`（0-1-1）。新增同类控件请复用这套写法。
- **密钥字段（API Key / token / secret）一律用 `secretSetting(id, name, key, desc)`**，
  禁止用 `text()`：后者会把明文写进 `value`，自检与反馈复制都会带出去。
  `secretSetting` = `input[type=password]` + 「保存 / 清除」+ `.vns-secret-state` 状态行，
  保存走 `saveSettings()`，由 `SECRET_FIELDS` 列表决定哪些字段加密落盘（`vns_enc_v1:` 密文）。
  新增密钥字段：加到 `SECRET_FIELDS`，界面用 `secretSetting`，不要在别处 `JSON.stringify(settings)`。

### 3.3 图标

统一走 `setCtlIcon(el, name)`（`obsidian.setIcon` + emoji 兜底）。常用 Lucide 名：

`play` `pause` `volume-2` `volume-x` `maximize` `camera` `timer` `file-plus` `layout-grid`
`folder-open` `x` `log-in` `refresh-cw` `arrow-right-left` `thumbs-up` `message-circle` `tv` `music`

**禁止**：`▶ ⏸ 🔊 ⏱ ⛶` 这类 emoji / 符号字符当图标。

#### 图标名必须先验证存在

写错名字不会报错——`setCtlIcon` 会静默回退成 `•` 或 emoji 兜底，看起来像"图标没加载"。
**用之前先确认这个 lucide 名在当前 Obsidian 版本里存在**：

```bash
node -e "
const b=require('fs').readFileSync('D:/obsidian/resources/obsidian.asar');
for(const n of ['folder-open','notebook-pen','cpu']) console.log(n.padEnd(18), b.includes(Buffer.from('\"'+n+'\"'))?'OK':'MISSING');
"
```

> `setCtlIcon` 内部有 emoji 兜底（`pause`→`⏸`、`play`→`▶`、`volume-2`→`🔊` 等），
> 那是**历史兼容**，不是让你依赖的。兜底出现就说明图标名写错了。

### 3.4 菜单（画质菜单）

容器加原生 `menu`、条目加 `menu-item`，底色 / 边框 / 圆角 / 阴影 / 层级全部交给 Obsidian：

```js
const menu = createDiv({ cls: "vns-quality-menu menu" });
menu.createDiv({ cls: "vns-quality-item menu-item is-current", text: "1080P 高清" });
```

`styles.css` 只补 `min-width` / `padding` / `overflow-y:auto` / `max-height` 与 `.is-current` / `.is-locked` 配色。

### 3.5 弹窗

- 用 Obsidian `Modal`；宽度用 `modalEl.addClass("vns-xxx-modal")` + `width: min(980px, 92vw)`。
- 表单行优先 `new Setting(containerEl).setName().setDesc().addXxx()`。
- 底部按钮行：`.vns-login-actions`（flex + `justify-content:flex-end` + gap），主按钮放最后。
- **注意**：`.modal-content` 上如果同时挂了别的类，别用 `padding: 0` 简写覆盖（第 13 节踩过坑）。
- **新弹窗必须加进两处白名单**：
  1. 「按钮统一」块（§3.1）—— 否则按钮字体 / 字色不对。
  2. 「减少动效」块（§3.13）—— 否则用户开了"减少动效"你的弹窗还在动。

### 3.6 卡片（抖音 / B站 选片墙）

```
.vns-fav-card            背景 --background-primary，1px --vns-border，圆角 --vns-radius-m
  :hover                 边框 → --vns-border-hover
  .is-selected           边框 + 外环 → --vns-accent，标题 → --vns-accent
  .vns-fav-thumb         封面（抖音 9:13 / B站 16:9），角标压深色半透明底
  .vns-fav-body          内边距 --vns-space-2，标题 2 行截断
```

新卡片**优先复用这套**，改比例用 `.vns-bili-grid .vns-fav-thumb { aspect-ratio: 16/9 }` 这种
"父级 + 覆盖"的方式，不要另起一套卡片样式。

### 3.7 列表行 / 空状态

- 时间戳列表：`.vns-ts-row` 悬停 `--background-modifier-hover`，时间用 `--vns-accent` + `tabular-nums`。
- 空状态：统一走 `showEmpty(text)`（图标由 `.vns-empty::before` 用 CSS 画，不要再塞 svg）。

### 3.8 视频叠加层（允许写死颜色的地方）

控制条、浮层按钮、角标压在**黑色视频画面**上，必须白字压黑底：

- 控制条底：`linear-gradient(to top, rgba(0,0,0,.86), rgba(0,0,0,.45) 55%, transparent)`
- 悬停底：`rgba(255,255,255,.16)`；描边：`rgba(255,255,255,.26)`
- 进度条填充：`--vns-accent`（跟随主题）
- 浮层底：`rgba(0,0,0,.6)` + `backdrop-filter: blur(8px)`

**这些选择器必须带 `.vns-root` 父级**，否则会被原生 button 样式污染（见 §6）。

### 3.9 内容画布

视频舞台 `#000`、PDF 页面 `var(--vns-canvas-bg)`、封面角标 `rgba(0,0,0,.55)` —— 与主题明暗无关，
**这是唯一允许写死颜色的一类**。除此之外的裸色值都算违规。

### 3.10 状态：加载 / 空 / 错误 / 禁用

新功能必须把四种状态都做出来，不能只画"成功"那一种：

| 状态 | 做法 |
| --- | --- |
| **加载中** | 按钮加原生 `mod-loading`（自带转圈）+ `setDisabled(true)`；长任务用 `new Notice("…", 0)` 配 `n.hide()` |
| **空** | `showEmpty(text)` 或 `.vns-summary-empty`；文案要说"怎么让它不空"，不要只写"暂无数据" |
| **错误** | 错误文案**带原因**（`生成失败：${e.message}`），不要只写"失败"；用 `Notice` 时给 8000ms 以上 |
| **禁用** | 原生 `disabled`；不要自己做 `opacity: .5` 假装禁用 |

**别忘了失败路径要恢复按钮**：`try / catch / finally` 里在 `finally` 复位 `setDisabled(false)`，
否则一次失败后按钮永久灰掉。仓库里已有标准写法，抄它。

### 3.11 无障碍与键盘

- 纯图标按钮**必须**有 `title` 或 `aria-label`（仓库现状：`title` 29 处 / `aria-label` 7 处，
  新代码优先补 `aria-label`）。
- 可聚焦元素要有 `:focus-visible` 焦点环。仓库里是**按组件逐个列**的（§22 块），
  **新组件要自己加一行**；深色底（播放器）用白环，主题表面用 `--vns-accent` 环。
- 图标是装饰性的，文字已经说明含义时给 `aria-hidden`；不要让读屏念一遍图标名。
- 颜色**不能是唯一的状态信号**：成功 / 警告 / 失败除了 `--vns-ok/warn/bad`，
  还要有文字或图标（体检面板就是「色点 + 名称 + 详情」三层）。

### 3.12 层级（z-index）

只用这四档，**不要自己发明数字**：

| Token | 值 | 用途 |
| --- | --- | --- |
| `--vns-z-ctl` | 2 | 播放器控制条（压在视频上，但低于浮层） |
| `--vns-z-menu` | 20 | 浮层菜单（画质菜单等） |
| `--vns-z-pop` | 30 | 弹出气泡 |
| `--vns-z-selbar` | 9000 | PDF 选区工具栏 —— 必须压过 Obsidian 1.15 自带的选区工具栏（其层级 > 60） |

隐藏但需要渲染的 webview 用 `z-index: -1`（见 `.vns-hidden-wv`），不要用 `display: none`
（webview 会停止加载）。

### 3.13 动效

- 时长统一 `--vns-speed`（150ms），缓动统一 `--vns-ease`。
  交互反馈（hover / focus）用这个；**位移类动效不要超过 200ms**。
- 尊重 `prefers-reduced-motion`：`styles.css` 第 17 节是**容器白名单**，
  新弹窗 / 新浮层**必须加进去**，否则用户开了"减少动效"它照样动。
- 不要给 `height` / `width` / `top` / `left` 加过渡（触发重排，卡顿）；
  只过渡 `transform` / `opacity` / `background-color` / `border-color`。

---

## 4. 布局规范

### 4.1 播放器视图

```
.vns-root                flex 列，height:100%，背景 --background-primary
├─ .vns-toolbar          输入行：URL 输入框(flex:1) + [播放][本地][×(clickable-icon)]
├─ .vns-stage-wrap       视频舞台（16:9；webview 模式 72vh）
├─ .vns-actionbar        [打时间戳][生成笔记][生成 Canvas] ← spacer → [B站登录]
└─ .vns-summary          flex:1 + 自身滚动；概要 / 时间戳
```

- 工具栏 / 操作条 / 概要面板**统一用 `--background-primary`**，靠 1px `--vns-border` 分隔
  （与 Obsidian 的 `view-header` 一致，不要用侧栏色 `--background-secondary`）。
- 只有 `.vns-summary` 滚动，其余 `flex-shrink: 0`。
- 操作条三个主按钮靠左，右侧留给状态；**B站登录按钮放最右，只在未登录时出现**。

### 4.2 阅读器模式（`.vns-root.vns-reader`）

公众号 / 网页 / PDF / Markdown 走这套：隐藏工具栏，整块工作区给正文，底部只留三键。
正文宽度 `--vns-reader-width`、字号 `--vns-reader-font` 由 JS 从设置注入。

### 4.3 响应式

**三个断点**：`720px`（设置页提示词框 / 模型下拉改 100% 宽；收藏墙搜索框可收缩）、`600px`（操作条收紧内边距，播放/本地按钮只留图标）、`420px`（控制条换行）。

- 窄窗下**降级不隐藏**：按钮组换行（`flex-wrap`），
  不要直接 `display: none` 把功能藏掉。
- 新增横向排列的一组控件时，想一下窄窗下会不会挤成一团或溢出；
  需要时加 `flex-wrap: wrap` 或 `min-width: 0`。
- ⚠️ **媒体查询不会提高优先级**——见 §6 真实案例 3。

---

## 5. 命名规范

| 类型 | 规则 | 例 |
| --- | --- | --- |
| 插件类 | `.vns-` 前缀 | `.vns-fav-card` `.vns-ctl-btn` |
| 状态类 | `is-` 前缀 | `.is-active` `.is-selected` `.is-current` `.is-locked` `.is-hidden` `.is-webview` |
| 局部 token | `--vns-` 前缀 | `--vns-space-2` `--vns-canvas-bg` |
| JS 局部工具 | `vns` / `setCtlIcon` 前缀 | `vnsButton()` `showEmpty()` |

新增组件：**先在 `styles.css` 里加一节并写注释**，再改 `src/main.js`。

---

## 6. 优先级规则（最容易改坏的地方）

原生样式来自 Obsidian `app.css`，插件样式在其后加载；**同优先级时插件赢**，
但原生有些规则选择器更"重"，只写一个类名会被压住。

| 要覆盖的东西 | 原生规则（优先级） | 正确写法 |
| --- | --- | --- |
| `button` 的背景 / 阴影 | `button:not(.clickable-icon)` = (0,1,1) | `.vns-root .vns-ctl-btn` (0,2,0)；或 `button.vns-xxx` (0,1,1) 且插件样式在后 |
| `button:hover` | (0,1,1) | `.vns-root .vns-ctl-btn:hover` (0,2,0) |
| `input[type=checkbox]` 的宽高 / 边框 / 背景 | (0,1,1) | `.vns-fav-card .vns-fav-thumb input.vns-fav-check` (0,3,1) |
| `input[type=range]` 的 `width:100px` | (0,1,1) | `.vns-root input.vns-ctl-vol-slider` (0,2,1) |
| `select.dropdown` 的箭头背景图 | (0,1,1) | `select.vns-model-select` / `.vns-fav-bar select` |
| `svg` 尺寸 | `svg.svg-icon` 用 `var(--icon-size)` | 在父级或自身设 `--icon-size` |

**口诀**：覆盖原生元素（`button` / `input` / `select` / `svg`）时，
选择器里**必须带元素名或父级**，不要只写一个类名。**禁止 `!important`。**

> 真实案例 1：视频控制条按钮原本只写 `.vns-ctl-btn`（0,1,0），
> 被 `button:not(.clickable-icon)` 压住 → 按钮在黑底视频上变成一块块灰色主题底 + `--input-shadow`。
> 加上 `.vns-root` 父级后恢复正常。
>
> 真实案例 2：**纯图标 / 安静按钮直接加原生 `clickable-icon` 类**
> （`.vns-fav-switch`、`.vns-fav-icon-btn`、工具栏「清除」）。
> 一旦带上这个类，`button:not(.clickable-icon)` 整条不生效，透明底 + 悬停高亮由原生保证，
> 比自己写覆盖规则更稳。
>
> 真实案例 3：**媒体查询里的规则同样要比优先级**。
> 窄窗降级原本写 `.vns-set-nav-item { width: auto }`（0,1,0），
> 被上面的 `.vns-settings button.vns-set-nav-item { width: 100% }`（0,2,1）压住 →
> 6 个导航项各占满一整行，只剩第一项可见。媒体查询**不会**提高优先级，
> 改成 `.vns-settings button.vns-set-nav-item { width: auto }` 才生效。

---

## 7. Do / Don't

| ✅ Do | ❌ Don't |
| --- | --- |
| `background: var(--background-primary)` | `background: #1e1e1e` |
| `padding: var(--vns-space-2) var(--vns-space-4)` | `padding: 8px 16px` |
| `border-radius: var(--vns-radius-m)` | `border-radius: 10px` |
| `font-size: var(--vns-fs-small)` | `font-size: 13px` |
| `setCtlIcon(btn, "play")` | `btn.setText("▶")` |
| `vnsButton(parent, "生成笔记", "", "file-plus")` | 手写 `<span>` + `<span>` 拼按钮 |
| 视频/PDF 画布用 `--vns-canvas-bg` / `#000` | 在普通面板上用白色文字 |
| 覆盖原生样式时提优先级 | `!important` |
| 新容器加进「按钮统一」白名单 | 假设按钮会自动继承字体 |
| 层级用 `--vns-z-*` 四档 | 自己发明 `z-index: 999` |
| 改完 `npm run build && npm test` | 只改 `src/main.js` 就直接 deploy |

---

## 8. 现有组件索引（`styles.css` 章节）

| 节 | 内容 | 关键类 |
| --- | --- | --- |
| 0 | 设计令牌 | `body { --vns-* }` ← **不是 `:root`** |
| 1 | 根布局与滚动条 | `.vns-root` |
| 2 | 顶部工具栏 | `.vns-toolbar` `.vns-input-row` `.vns-url` `.vns-btn-group` |
| 3 | 通用按钮 | `.vns-btn` `.vns-btn-icon` `.vns-btn-label` `.is-accent` `.is-ghost` |
| 4 | 原生播放器与控制条 | `.vns-player` `.vns-ctl` `.vns-ctl-btn` `.vns-ctl-progress` `.vns-ctl-vol` `.vns-quality-menu` |
| 5 | 播放器舞台 | `.vns-stage-wrap` `.vns-stage` `.vns-empty` |
| 6 | 操作条 | `.vns-actionbar` `.vns-actionbar-spacer` |
| 7 | 概要面板与时间戳 | `.vns-summary` `.vns-ts-list` `.vns-ts-row` |
| 8 | 设置页 & 登录弹窗 | `.vns-setting-note` `.vns-login-*` |
| 9 | 弹窗通用小按钮 | 收编无类名 `button` |
| 10 | 响应式 | `@media` 窄窗（720px） |
| 11 | 抖音 webview | `.vns-webview-zoom` `.vns-zoom-btn` `.vns-webview-hint` |
| 12 | 抖音收藏同步面板 | `.vns-fav-wrap` `.vns-fav-log` |
| 13 | 收藏选片卡片墙 | `.vns-fav-card` `.vns-fav-thumb` `.vns-fav-check` `.vns-fav-chip` |
| 14 | webview 播放控制条 | `.vns-wv-ctl` `.vns-wv-vol` |
| 15 | 笔记正文播放器 | `.vns-note-player` `.vns-note-bar` |
| 16 | 隐藏 webview | `.vns-hidden-wv` `.vns-fav-wv-host`（后者用内联样式） |
| 17 | 减少动效 | `prefers-reduced-motion`（唯一允许 `!important`，**容器白名单**） |
| 18 | 密钥输入行 | `.vns-secret-row` `.vns-secret-input` `.vns-secret-btn` `.vns-secret-state`（落盘为密文） |
| 17–18 | 设置页单栏布局 / 模型下拉 | `.vns-set-section` `.vns-set-section-icon` `.vns-set-section-count` `.vns-set-group` `.vns-set-group-desc` `select.vns-model-select` |
| 19 | 播放器动效 | `@keyframes vns-*` |
| — | B站收藏夹窗口 | `.vns-bili-modal` `.vns-bili-grid`（复用 `.vns-fav-*`） |
| — | 按钮统一（**容器白名单**） | 见 §3.1 |
| — | 环境体检 / 首次引导 | `.vns-env` `.vns-env-row` `.vns-env-fold-btn` `.vns-inbox-fold` `.vns-welcome-modal` |
| — | 公众号阅读模式 | `.vns-root.vns-reader` |
| — | 文档 / PDF 阅读视图 | `.vns-doc` `.vns-doc-body` `.vns-doc-row` `.vns-pdf-doc` `.vns-pdf-bar` |
| 20–21 | 我的收藏 / 收藏界面头部 | `.vns-fav-head` `.vns-fav-tools`（原 `.vns-hub-*` 小窗口样式已在第九轮删除） |
| 22 | 图标文字对齐 + 键盘焦点环 | `.vns-fav-hub-tab` `.vns-fav-stat` + 统一 `:focus-visible` |
| 23 | 工作台面板（1.9.23 重做，1.9.24 去掉副标题与 kbd 提示行） | `.vns-wb-modal` `.vns-wb-card` `.vns-wb-list` `.vns-wb-entry` `.vns-wb-foot` |

`src/main.js` 里对应的构造点：`setCtlIcon()` / `vnsButton()`（工具函数）、
`VideoPlayerView.render()` / `showEmpty()` / `mountNativePlayer()` / `showQualityMenu()`、
各 `Modal.onOpen()`、`VnsSettingTab.display()`（含 `sub()` / `revealSetting()`）、`renderNotePlayer()`。

---

## 9. 新增功能 UI 实施手册

### 9.0 先做这个判断

新增功能前，先回答"这个功能需要哪几类界面元素"，再照对应小节做。
**绝大多数功能只需要前两类。**

| 你要加的界面元素 | 照着做 | 复杂度 |
| --- | --- | --- |
| 一个配置项（开关 / 输入 / 下拉） | **§9.1** | 最低，90% 的情况 |
| 一个按钮 / 图标按钮 | **§9.2** | 低 |
| 一个新图标 | **§9.6** | 低 |
| 一个新颜色 / 间距 / 字号 | **§9.7** | 低 |
| 一个弹窗 | **§9.4** | 中 |
| 一个卡片 / 列表行 | **§9.5** | 中 |
| 一个新视图 / 面板 | **§9.3** | 高 |
| 一个新设置分区 | **§9.8** | 高（尽量别做，先看 §9.1） |

**通用前置检查**（不管哪类都要过）：

1. 这个界面元素**真的需要新样式吗**？先在 §8 索引里找最接近的现有组件，优先复用 / 覆盖。
2. 它属于"内容画布"还是"界面"？画布才能写死颜色（§3.9）。
3. 它的按钮 / 弹窗**加进白名单了吗**？（§3.1、§3.5、§3.13）
4. 四种状态都做了吗？（§3.10）
5. 窄窗（720px）下会怎样？（§4.3）

### 9.1 新增一个设置项

**第一步：选分区。** 现有 5 个分区，按"用户想做什么"选，不要按代码模块选：

| 分区 | id | 放什么 |
| --- | --- | --- |
| 笔记 | `note` | 笔记存哪、怎么生成、正文放什么 |
| 播放与阅读 | `play` | 播放器行为、平台登录（B站 / 抖音各一个顶层条目，其余选项在条目的展开区里）、PDF 与阅读器 |
| 转录与环境 | `asr` | 字幕、本地 Whisper、转录依赖与环境体检 |
| （已并入「播放与阅读 → 抖音登录情况」展开区） | `fav`→`play` | 登录 / 同步 / 收藏夹加速都在「B站登录情况 / 抖音登录情况」条目的展开区里 |
| 模型 API | `api` | 模型路由、Base URL / Key、模型选择 |
| 支持与反馈 | `help` | 使用习惯统计（反馈入口已移到「转录与环境 → 环境体检」） |

**放不进任何一个？** 先考虑它是不是某个现有分区的子项（用 `sub()` 分组即可）。
**确实独立才新增分区**，且必须同步 `SECTION_ALIAS`（见 §9.8）。

**第二步：选构件。** 设置页里有四个现成 helper，直接用，**不要自己拼 DOM**：

```js
// 文本
text("note", "收件箱目录", "inboxFolder", "贴链接生成的笔记存进这个目录", "Clippings");
// 开关
toggle("play", "打开笔记时自动打开播放器", "autoOpenPlayerOnNote", "说明文字");
// 固定选项下拉
selectSetting("asr", "Whisper 模型", "asrModel", "说明", WHISPER_MODELS);
// 模型下拉（带刷新按钮）
modelSetting("note", "深度笔记模型", "noteModel", "留空用「对话模型」");
// 复杂控件 → 原生 Setting
new Setting(sec("play")).setName("PDF 打开方式")
  .setDesc("说明文字")
  .addDropdown((d) => d.addOption("a", "A").setValue(s.x).onChange(async (v) => {
    s.x = v; await this.plugin.saveSettings();
  }));
```

**第三步：写描述文案。** 这是最容易偷懒但最影响体验的地方：

- `setDesc()` 说**这个设置改变什么行为**，不要重复 `setName()`。
- 有默认值就写出来（「默认 15」「留空 = 跟随收藏笔记目录」）。
- 有副作用要写清（「会弹出同步窗口」「太短容易触发风控」）。
- 涉及多步操作（安装依赖、下载模型）用按钮 + 状态回填，别让用户猜。

**第四步：自检。**

- [ ] 分区选对了，且没有和已有项重复（**搜一下字段名，确认没有第二个控件写同一个 setting**）
- [ ] 需要时用 `sub(分区id, "子标题", "一句话说明")` 分组，别让一个分区平铺十几项
- [ ] `onChange` 里调了 `this.plugin.saveSettings()`
- [ ] 新字段在 `DEFAULT_SETTINGS` 里有默认值
- [ ] 依赖异步状态（探测结果、登录态）的描述用 `Promise.resolve(...).then()` 回填

> ⚠️ **重复设置项是真实踩过的坑**：曾有两个控件写同一个 `pdfEmbedded` 字段
> （一个开关、一个下拉），改一个另一个不刷新。**新增前务必搜字段名。**

### 9.2 新增一个按钮 / 图标按钮

```js
// 带文字 + 图标
const b = vnsButton(parent, "生成笔记", "", "file-plus");
b.addEventListener("click", fn);

// 纯图标（安静按钮）
const b = parent.createEl("button", { cls: "clickable-icon" });
setCtlIcon(b, "refresh-cw");
b.setAttribute("aria-label", "刷新");
b.addEventListener("click", fn);
```

**必查：**

- [ ] 图标名验证过存在（§3.3）
- [ ] 纯图标按钮有 `aria-label` 或 `title`
- [ ] **新容器加进「按钮统一」白名单**（§3.1）—— 最容易漏
- [ ] 异步操作：`setDisabled(true)` + `finally` 里复位（§3.10）
- [ ] 窄窗下会不会把同行按钮挤出去

### 9.3 新增一个视图 / 面板

1. **挂在 `.vns-root` 下**（能蹭到统一的按钮 / 焦点环 / 减少动效规则）。
2. 背景用 `--background-primary`，靠 1px `--vns-border` 与相邻区域分隔——
   **不要用 `--background-secondary`**，那是侧栏色。
3. 滚动区只设一个（`flex: 1; overflow: auto`），其余 `flex-shrink: 0`。
4. 宽度不写死，用 `min-width: 0` + `flex` 防溢出。
5. 样式在 `styles.css` 里**新开一节**，注释写清「用途 / 依赖的原生类 / 覆盖了什么」。
6. 验收时**必须看窄窗**——新面板是最容易在 720px 塌版的地方。

### 9.4 新增一个弹窗

```js
class MyModal extends Modal {
  onOpen() {
    this.modalEl.addClass("vns-my-modal");        // 1. 挂类
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "标题" });
    // 2. 表单行用 Setting
    new Setting(contentEl).setName("选项").addToggle(...);
    // 3. 底部按钮行：主按钮放最后
    const actions = contentEl.createDiv({ cls: "vns-login-actions" });
    actions.createEl("button", { text: "取消" }).onclick = () => this.close();
    actions.createEl("button", { cls: "mod-cta", text: "确定" }).onclick = () => {...};
  }
}
```

**必查：**

- [ ] `modalEl` 挂了 `.vns-xxx-modal` 类，宽度用 `width: min(Npx, 92vw)`
- [ ] **加进「按钮统一」白名单**（§3.1）—— 否则 `mod-cta` 是强调色实心，和全站不一致
- [ ] **加进「减少动效」白名单**（§3.13）
- [ ] 关闭时清理定时器 / 子进程 / 事件监听
- [ ] 长内容给 `max-height` + `overflow: auto`，别让弹窗超出屏幕

### 9.5 新增一个卡片 / 列表行

**卡片优先复用 `.vns-fav-card` 那一套**（§3.6），只覆盖差异：

```css
/* 新卡片：复用 + 覆盖，不要另起一套 */
.vns-my-grid .vns-fav-thumb { aspect-ratio: 4 / 3; }
.vns-my-grid .vns-fav-card { height: 100%; }
```

**列表行**参考 `.vns-ts-row`：悬停 `--background-modifier-hover`，
时间 / 数字用 `tabular-nums`，长文本 `text-overflow: ellipsis`。

**必查：**

- [ ] 悬停 / 选中 / 禁用三种状态都有
- [ ] 图片有 `aspect-ratio` + `object-fit: cover`，不拉伸
- [ ] 长标题截断（`-webkit-line-clamp` 或 `ellipsis`），不撑破卡片
- [ ] 卡片可点击时用 `<button>` 或加 `tabindex` + `:focus-visible`（§3.11）

### 9.6 新增一个图标

1. 想一个语义贴切的名字（`folder-open` 而不是 `folder`）。
2. **用 §3.3 的脚本验证这个名字在当前 Obsidian 里存在**。
3. 调用 `setCtlIcon(el, name)`——**不要**自己塞 `<svg>`，也**不要**用 emoji。
4. 图标尺寸交给 `--icon-size`（父级或自身设），不要写死 `width` / `height`。

### 9.7 新增一个 token

先过 §2.3 的三问。确认要加后：

1. 加到 `styles.css` 第 0 节 `body {}` 块，按现有分组归类。
2. 写一行注释：用途 + 映射到哪个 Obsidian 变量。
3. **必须映射到 Obsidian 变量**（或给 fallback），不要写死值。
4. 用 `var(--vns-xxx)` 引用，**不要**在具体规则里就地定义。

### 9.8 新增一个设置分区（尽量别做）

**先试 `sub()` 分组**——现有 6 个分区 + 15 个子标题，绝大多数需求都能装进去。
确实需要新分区时：

1. `SECTIONS` 数组加一项 `[id, "中文名", "lucide-icon"]`。
2. 图标名验证存在（§3.3）。
3. **同步 `SECTION_ALIAS`**——旧 id 到新 id 的映射表，`openSettingsTo()` 靠它兼容。
4. 分区内容超过 6 项就加 `sub()` 子标题。
5. 如果新分区里有**非 `.setting-item` 的自定义块**（卡片、面板），
   **必须**在 `applyFilter()` 里一起处理，否则搜索时会出现"标题悬着、底下一条没有"的空组。
6. 检查所有 `openSettingsTo("旧id")` 调用点。

### 9.9 改已有功能的 UI

1. **先截图看现状**（§11），别凭想象改。
2. 找到对应的 `styles.css` 章节和 `src/main.js` 构造点（§8 索引）。
3. 改完**对比截图**，确认没有连带影响（共享 class 的其他界面）。
4. 特别小心**共享类**：`.vns-fav-card` 被抖音和 B站两个界面用，
   改它会同时影响两边——要么两处都验收，要么用父级限定（`.vns-bili-grid .vns-fav-card`）。

### 9.10 常见反模式（都是真实踩过的坑）

| 反模式 | 后果 | 正确做法 |
| --- | --- | --- |
| 新容器里的按钮没进白名单 | 字体不对、文字变黑、`mod-cta` 变成强调色实心 | 加进「按钮统一」三处白名单（§3.1） |
| 新弹窗没进减少动效白名单 | 用户开了"减少动效"它还在动 | 加进第 17 节（§3.13） |
| 两个控件写同一个 setting 字段 | 改一个另一个不刷新 | 新增前搜字段名（§9.1） |
| 只写一个类名覆盖原生元素 | 被 `app.css` 压住，样式不生效 | 带元素名或父级（§6） |
| 媒体查询里降级规则优先级不够 | 窄窗样式不生效 | 媒体查询不提高优先级，仍要比（§6 案例 3） |
| token 挪回 `:root` | 整套 `--vns-*` 失效，边框/强调色/字号全丢 | 永远留在 `body`（§2.1） |
| 图标名写错 | 静默回退成 `•` 或 emoji | 用脚本验证存在（§3.3） |
| 异步按钮失败后不复位 | 一次失败后按钮永久灰掉 | `finally` 里 `setDisabled(false)`（§3.10） |
| 用 emoji 当图标 | 字形风格与全站不统一 | `setCtlIcon`（§3.3） |
| 自己发明 `z-index: 999` | 层级关系失控 | 用 `--vns-z-*` 四档（§3.12） |
| 新增分区没同步 `SECTION_ALIAS` | `openSettingsTo()` 旧 id 失效 | 同步映射表（§9.8） |
| 改完只 build 不 test | 测试里的类名 / 分区 id 断言会红 | `npm run build && npm test` |

---

## 10. 提交前自检清单

**Token 与颜色**
- [ ] **没有把 token 块挪回 `:root`**（§2.1）
- [ ] 新增的裸色值只出现在**内容画布 / 视频叠加层**（§3.9）
- [ ] 新 token 加在 `body {}` 块里，且映射到 Obsidian 变量（§9.7）

**组件**
- [ ] 没有新增 `!important`
- [ ] 没有新增 emoji 图标；图标名验证过存在
- [ ] 覆盖 `button` / `input` / `select` / `svg` 时选择器带了元素名或父级，或用了原生 `clickable-icon`
- [ ] **新容器 / 新弹窗加进了「按钮统一」白名单**（§3.1）
- [ ] **新弹窗 / 新浮层加进了「减少动效」白名单**（§3.13）
- [ ] 主按钮没有被改成 accent 实心（§12）
- [ ] 层级用的是 `--vns-z-*` 四档

**功能完整性**
- [ ] 加载 / 空 / 错误 / 禁用四种状态都做了（§3.10）
- [ ] 异步按钮在 `finally` 里复位
- [ ] 纯图标按钮有 `aria-label` 或 `title`；可聚焦元素有 `:focus-visible`
- [ ] 新设置项没有和已有项写同一个字段（§9.1）
- [ ] 新分区同步了 `SECTION_ALIAS`；自定义块在 `applyFilter()` 里被处理

**验证**
- [ ] `npm run build` 通过、`npm test` 全绿（130 + 15）
- [ ] 深色 / 浅色两套主题都截图看过（§11）
- [ ] 窄窗（720px）不塌版、不隐藏功能
- [ ] 改共享类时，两处界面都验收了

---

## 11. 验收方式（不装插件也能看）

插件 UI 依赖 Obsidian 的变量与原生类，直接打开 `styles.css` 看不出效果。推荐搭一个临时预览台：

1. 从本机 Obsidian 安装目录取出官方样式：`D:\obsidian\resources\obsidian.asar` → `app.css`
   （asar = 4 字节头 + JSON 头 + 文件体，用 Node 按偏移解出即可）。
2. 写一个临时 `preview.html`，`link` 引入 `app.css` + 插件 `styles.css`，`body` 上加 `theme-dark` / `theme-light`。
3. 把要验收的 DOM **照 `src/main.js` 里的类名手写一遍**（工具栏 / 舞台 / 控制条 / 操作条 / 概要 / 菜单 / 卡片 / 弹窗）。
4. 图标用内联 `<svg class="svg-icon">` 模拟 `setCtlIcon`。
5. 浏览器截图，深浅各看一遍。

**设置页 / 收藏界面不用手写 DOM**——可以真实渲染：

- 把 `src/main.js` 拷到预览目录，用 `new Function(...)` 抽出 `VnsSettingTab` 类，
  配一套 Obsidian API 桩（`PluginSettingTab` / `Setting` / `Notice` / `setIcon` / `createDiv` 等），
  再调 `display()` 渲染。仓库里 `tests/settings-render.cjs` 就是这套桩，可直接参考。
- 窄窗用注入样式模拟（浏览器窗口改不了尺寸）：
  `?narrow=1` 时往 `<head>` 插一份与 `@media (max-width: 720px)` 等价的规则。
  ⚠️ **注入的规则也要带对优先级前缀**，否则和真实媒体查询表现不一致（§6 案例 3）。

**预览台注意事项**

- 浏览器会缓存 `styles.css`，改完要加 `?v=时间戳` 强制刷新。
- 截图里出现的绿色箭头是**鼠标指针**，不是 UI 元素，别当成 bug 修。
- 预览文件属于临时产物，**不要提交进仓库**。
- 最后仍要 `node deploy.mjs` → Obsidian 里 `Ctrl+R` 做真实环境复核。

---

## 12. 既定决策备忘（不要"顺手优化"掉）

| 决策 | 出处 | 说明 |
| --- | --- | --- |
| **token 声明在 `body` 而不是 `:root`** | `styles.css` §0 | 见 §2.1 警告框，改回去会让整套 token 失效 |
| **主按钮不填强调色** | `styles.css` §3 注释 | 背景与边框与普通按钮完全一致（用户要求「视觉零差异」）；主次靠**字重**区分（主按钮 600，普通 500），不靠颜色 |
| **强调色没有例外** | 第六轮评审 | 用户决定「把例外收回来统一」：PDF 工具条的复制类按钮不再用强调色边框，改字重区分 |
| **设置页不恢复搜索框** | 第六轮评审 | 用户明确「不加回来」；设置项靠分区 + 分组小标题定位，`.vns-set-search*` 样式已删除 |
| 视频舞台 / PDF 页面固定深色 | §3.9 | 内容画布与主题无关 |
| 播放器控件用 lucide 图标 | `setCtlIcon()` | emoji 字形与整体风格不统一；保留 emoji 兜底 |
| 空状态图标用 CSS `::before` 画 | `.vns-empty::before` | 不要改成 JS 塞 svg |
| 选片卡片勾选框自绘 | §13 | 需要压过核心 `input[type=checkbox]` |
| 收藏界面下拉自绘箭头 | §13 | 主题箭头背景图会平铺成一排 |
| 设置页分区标题带图标 | 第八轮评审 | `.vns-set-section-icon`，`aria-hidden`，只做辅助 |
| 设置页单栏（无侧栏导航） | §17 | 用户明确要求去掉左侧导航栏；分区纵向排布，`openSettingsTo()` 改为滚动定位 |
| 平台内容住在设置页，不另开小窗口 | 第九轮 | `VnsHubModal` / `openLoginHub()` / `.vns-hub-*` 已删；顶层只留「B站登录情况」「抖音登录情况」两条概要，其余在 `mountPlatformFold()` 建的展开区里，默认收起 |
| 收藏夹分区并入平台展开区 | 第八轮评审 | 分区只剩一项就并入；`SECTION_ALIAS.fav = "play"` 负责旧跳转 |
| 展开开关键盘可达 | 第八轮评审 | `span[role=button]` + `tabIndex=0` + Enter/空格 + `aria-expanded`，不恢复成不可聚焦的 span |
| 反馈邮件附使用习惯分析 | §17 | mailto 协议带不了附件：正文带模型提炼的建议段，md 文件落盘后在资源管理器定位拖入，全文复制进剪贴板兜底 |
| 减少动效块里的 `!important` | §17 | 无障碍需要，别删 |
| 设置页分区按「用户想做什么」分 | §9.1 | 不按代码模块分；超过 6 项用 `sub()` 分组而不是拆新分区 |
| 工具栏 / 操作条用 `--background-primary` | §4.1 | 与 Obsidian `view-header` 一致，不用侧栏色 |

---

## 13. 合并记录

### 第一轮（v1.1.4，Obsidian 原生风格合并）

**`src/main.js`**
- 新增 `vnsButton()`（图标 + 文字按钮）；工具栏 / 操作条按钮补 Lucide 图标。
- 「清除」改为原生 `.clickable-icon` + `x` 图标。
- B站登录按钮从「绝对定位浮在概要面板右下角」改为**并入操作条最右侧**，加 `log-in` 图标。
- 新增 `showEmpty(text)`，替换 7 处散落的空状态构造。
- 画质菜单加原生 `menu` / `menu-item` 类。
- 标签页标题去掉 `▶ ` 前缀（图标由 `getIcon()` 提供）。

**`styles.css`**
- **修复**：`.vns-ctl-btn` 家族加 `.vns-root` 父级 —— 原来被原生
  `button:not(.clickable-icon)` 压住，视频控制条按钮在黑底上渲染成灰色主题底 + 阴影。
- 画质菜单改用原生 `.menu` 外观（去掉重复的底色 / 边框 / 阴影 / 层级）。
- 补齐缺失样式：`.vns-doc-row`（PDF 退路、视频问答按钮行）。
- 补 `select.vns-fav-filter` 限宽；删除已不再使用的 `.vns-login-inline`。
- 工具栏 / 操作条背景 `--background-secondary` → `--background-primary`。
- 新增 `--vns-canvas-bg` token，PDF 画布不再写死色值。
- 文件头注释从「Linear × Apple」改为「Obsidian 原生」并指向本文件。

### 第二轮（收藏夹头部 + 设置页整理 + token 修复）

**`styles.css`**
- 🔴 **修复 token 全部失效**：token 块选择器 `:root` → `body`（详见 §2.1 的警告框）。
  修复后边框 / 分隔线 / 强调色 / 进度条 / 字号全部恢复跟随主题。
- 收藏夹头部：加 1px 分隔线；新增 `.vns-fav-switch`（平台切换，安静按钮）；
  `.vns-fav-icon-btn` 改为原生 `.clickable-icon` 外观（去掉边框和底色）。
- 设置页：改为两栏（左侧「搜索 + 分区导航」吸顶，右侧内容），
  导航条目用原生 `.vertical-tab-nav-item` + Lucide 图标；≤720px 降级为横向可滚动标签。
- 删除已不再使用的 `.vns-fav-btn-ico`。

**`src/main.js`**
- 抖音 / B站 收藏夹：平台切换按钮从右侧工具区**移到标题旁**，文案改为目标平台名
  （「B站收藏」/「抖音收藏」），样式改为安静按钮。
- 刷新 / 登录图标按钮加原生 `clickable-icon` 类。
- 设置页：`SECTIONS` 增加图标；导航按钮改用 `.vns-set-nav-item` + 图标 + 标题结构；
  新增 `.vns-set-layout` / `.vns-set-side` / `.vns-set-main` 两栏容器；
  「没有匹配」提示改插到内容栏；切换分区时自动把当前项滚动到可见。

**`tests/settings-render.cjs`**
- 夹具补 `setIcon`（设置页导航现在用到模块级的 `setIcon`）。

### 第三轮（设置页分区合并 9 → 6）

分区原则：**按「用户想做什么」分，不按代码模块分**（详见 §9.1）。
一个分区里超过 6 项就用 `sub()` 加子标题分组，不要再拆新分区。

| 分区 | id | 合并来源 | 子标题分组 |
| --- | --- | --- | --- |
| 笔记 | `note` | 原「笔记与目录」+「笔记生成」 | 存放位置 / 生成方式 / 笔记内容 |
| 播放与阅读 | `play` | 原「视频源与播放」+「阅读器」+ basic 里的播放器行为 | 播放器行为 / B站 / 抖音与网页 / PDF 与阅读器 |
| 转录与环境 | `asr` | 原「转录（Whisper）」+「环境体检」 | 字幕与转录 / 本地 Whisper / 转录后校对 / 依赖与模型文件 / 环境体检 |
| 收藏夹 | `fav` | 不变 | 抖音收藏 / B站收藏 |
| 模型 API | `api` | 不变 | — |
| 支持与反馈 | `help` | 原「反馈与支持」+ basic 里的使用习惯统计 | 自查 / 使用习惯统计 |

**为什么这样合**
- 「环境体检」探测的 python / faster-whisper / opencc / 语音模型 / yt-dlp **全是转录依赖**，
  单独占一栏只会让人多跳一次。
- 「阅读器」只有 6 项，且和播放器共用「打开方式」这类语义，并入播放。
- 「笔记与目录」里塞了播放器行为和使用习惯统计，职责错位 —— 各归各位。

**清理掉的重复项**
- 删除 `video` 分区的「PDF 用内置阅读器」开关：它和 `reader` 分区的「PDF 打开方式」下拉
  **写同一个 `pdfEmbedded` 字段**，改一个另一个不刷新。保留下拉（它还会写
  `pdfEmbeddedMigrated`，避免被自动迁移覆盖）。
- 体检面板的「填 Python 路径」原本跳 `asr` 分区，合并后同分区跳转没意义，
  改为 `revealSetting("Python 路径")` 滚动定位 + 短暂高亮。

**兼容性**
`SECTIONS` 上方有 `SECTION_ALIAS` 表，旧 id（`basic` / `gen` / `video` / `reader` / `env`）
仍可用于 `openSettingsTo()`，会被映射到新分区。**新增分区时记得同步这张表。**

**搜索过滤要照顾子标题**
`.vns-set-sub`、`.vns-env`、`.vns-feedback-card` 都不是 `.setting-item`。
`applyFilter()` 里必须一起处理，否则会出现「子标题悬在上面、底下一条都没有」的空组。
判定规则：子标题后面跟着的同组节点里只要还有可见项才显示。

**修掉的窄窗 bug**
窄窗降级规则 `.vns-set-nav-item { width: auto }`（0,1,0）被
`.vns-settings button.vns-set-nav-item { width: 100% }`（0,2,1）压住，
6 个导航项各占满一行只剩第一项可见。媒体查询不提高优先级，
改成带 `.vns-settings button` 前缀后生效（§6 案例 3）。

**`tests/run.cjs`**
- H1 断言里的分区 id `video` → `play`（改分区后必须同步测试）。

### 第四轮（设置页去掉左侧导航栏，改单栏）

用户明确要求：设置页不要左侧那一栏（搜索 + 分区导航）。改动：

- **布局**：`.vns-set-layout` 两栏 grid、`.vns-set-side`（吸顶侧栏）、`.vns-set-nav`
  与 `.vns-set-nav-item` 全部删除。六个分区（`SECTIONS` id 不变）纵向排布，
  分区之间用 `--vns-space-5` 间距分隔；搜索框保留，挪到标题下方通栏。
- **分区切换语义变化**：不再有「当前分区」，搜索时命中的分区保留、未命中的整区隐藏，
  清空搜索恢复全部。`_setSec` 仅用于**滚动定位**：`openSettingsTo()` → `setSection()` →
  `display()` 渲染后 `scrollIntoView(block:"start")` 到目标分区；重渲染回位同理。
- **顺带删除**：`.vns-settings.is-searching`（只为压暗导航存在）、
  窄窗导航降级媒体查询、`.vns-set-nav-item` 的 `:focus-visible` 条目。
- **结构照旧**：`sub()` 子标题、`revealSetting()`、`applyFilter()` 对自定义块
  （`.vns-env` / `.vns-feedback-card` / `.vns-set-sub`）的显隐处理都保留。
- `openSettingsTo()` / `SECTION_ALIAS` / 六个分区 id 完全不动，外部跳转点无需改。

### 第五轮（反馈邮件附使用习惯分析）

用户要求：在邮箱反馈处加一段建议——用内置的「AI 分析使用习惯」功能总结，把生成的 md 文件随邮件发送。改动：

- **`writeHabitNote()` 拆分**：分析文本生成抽为 `buildHabitMd()`（返回 `{ text, target, analysis, rows }`，不落盘），`writeHabitNote()` 与新流程共用，行为不变。
- **新增 `sendFeedbackWithHabits(mail)`**：无统计数据时提示中止；否则 `buildHabitMd()` → 落盘 → 从 `analysis` 里抠「改进建议」一节（遇下一节标题/空行止，≤8 行，失败退回 top 统计概括）→ mailto 正文 = 建议段 + 简要统计 + 文件路径说明；`electron.shell.showItemInFolder()` 在资源管理器里定位 md，全文复制进剪贴板兜底。mailto 协议本身带不了附件，文件由用户拖入。
- **反馈卡**：新增按钮「写邮件（附使用习惯分析）」（生成中禁用防重复点击）；tip 补一句引导文案。
- `HABIT_LABELS` 新增 `"habit-feedback": "写反馈邮件（附使用习惯）"`，让这次操作也进统计。
- 无新样式；`.vns-feedback-actions` 容器照旧。

### 第六轮（UI 评审修复：P0/P1/P2 + lint:ui 守卫）

对插件做了一次双代理 UI 评审（设计评审 + 渲染取证），用户决定：全部修复、强调色例外收回统一、设置页不恢复搜索框、加守卫。改动：

**P0（功能性问题）**
- **收藏墙 `chipsEl` 崩溃**：筛选合并成单个下拉后 `renderGrid()` 仍在读已删除的 `this.chipsEl.children`，每次重绘抛错，后面的缓存落盘与状态刷新被跳过。删除该循环与三个置空字段。
- **播放器状态行可见**：`setStatus()` 原只 `console.debug`，102 处调用的结果用户看不到。改为写入概要面板下方的 `.vns-player-status`（`role=status`，空内容不占高度）。
- **播放器提示条可键盘操作**：`showPlayerMsg` 的 `div` 补 `role=button`、`tabIndex`、Enter/空格触发。
- **音量轨键盘 / 触屏**：`makeVolTrack` 改 Pointer Events（鼠标、触屏、触控笔统一），补 `role=slider`、`aria-valuemin/max/now/text`，方向键 ±5、Home/End。
- **设置说明不再被删**：删除 `KEEP_DESC` + `stripDescs()`（它按关键词整块删掉 50+ 条说明，含登录态、路径这类信息）。
- **设置分组有小标题**：`sub(id, title, desc)` 原丢弃 `title`/`desc`；现渲染 `h4.vns-set-group-title` 与 `p.vns-set-group-desc`。

**P1（可达性 / 防错 / 层级）**
- 键盘可达：章节/时间戳行与「打开笔记」改成真按钮；PDF 目录与搜索结果行是 `button.vns-pdf-side-row`；收藏卡片的封面与标题 `role=button` + Enter/空格；焦点环从「7 项白名单」改为**兜底规则**（`.vns-root/.vns-settings/.vns-fav-view/… :focus-visible`），新控件不必登记。
- 时间戳弹窗：严格解析（`90 / 1:30 / 1:02:03`），非法输入就地报错不再静默变成 0:00；新增「取消」。
- 收藏墙：点封面/标题只播放，生成笔记只走按钮；批量生成的失败明细从 12 秒 Notice 改为底部清单 `.vns-fav-fail`（每条标题 + 原因，「重试失败项」一键重跑）。
- 「我的收藏」入口不再 60ms 后自动跳走；筛选无结果的空状态写明怎么回到有内容的状态；概要面板空状态给出确定动作。
- 画质菜单左右都不出视口；文案里的旧分区名「视频源与播放」统一为「播放与阅读」；点赞/评论图标对读屏隐藏。
- 层级：主按钮靠**字重**（600）与普通按钮（500）区分；PDF 工具条的复制类按钮不再用强调色边框（强调色例外收回统一）；PDF 工具条按「翻页缩放 / 复制 OCR / 搜索目录」用竖线分组并允许换行。

**P2（对比度 / 尺寸 / 清理）**
- 承载信息的小字从 `--text-faint`（深色主题 2.9:1）提到 `--text-muted`（5.85:1）；时间戳文字改为强调色混 25% 正文色（原纯强调色 4.0:1）。
- 控制条按钮统一 30px；提示词框与模型下拉在 720px 以下改 100% 宽（原写死 460px / 240px，420 视口溢出）。
- 删除死样式（设置页搜索框）与死 token（`--vns-control-h-s`、`--vns-accent-hover`、`--vns-accent-glow`）；补声明 `--vns-space-6`。
- 去掉概要面板整块入场动画；空状态浮动动画尊重「减少动态效果」。

**守卫**：新增 `scripts/lint-ui.cjs` 与 `npm run lint:ui`（已接进 `npm test`），规则见 §0。

**未处理（记录在案）**：阅读模式 `.vns-reader .vns-reader-body *` 的 `!important`（用于隔离 Obsidian 主题，改动风险高，lint 以选择器白名单放行，待单独重构）；`this.display()` 整页重画丢滚动位置（已在第八轮用 `captureScroll()/restoreScroll()` 处理）；欢迎弹窗只弹一次与阅读模式隐藏 webview 提示条属有意设计。

### 第七轮（笔记存放位置统一收到「收件箱目录」展开区）

用户要求：展开区改成上下结构（收件箱行在左上角、其余目录贴在其下），并把其它选项里涉及「笔记存哪儿」的设置也移过来。改动：

- **展开区脱离行内**：原 `inboxRow.createEl("div", { cls: "vns-env-fold" })` 把展开区建在 `.setting-item` 内部，被 Obsidian 的 `.setting-item{display:flex}` 拉到行的右侧（左右并排）；`insertAfter(inboxFold, inboxRow)` 拿行自身当参照节点，在真实 DOM 里抛错被 `try/catch` 吞掉。现改为 `noteGroup.createEl("div", { cls: "vns-env-fold vns-inbox-fold" })`，再用 `inboxRow.insertAdjacentElement("afterend", inboxFold)`（带 `insertAfter` / `insertBefore` 兜底）放到收件箱行**之后**、与它同级。环境体检里同名 `.vns-env-fold`（`insertAdjacentElement("afterend", foldEl)`）不受影响。
- **样式**：新增 `.vns-settings .vns-inbox-fold{padding:0;border-top:…}`、`.vns-settings .vns-inbox-fold .setting-item{padding:7px 14px}`、`.vns-settings .vns-inbox-fold + .setting-item{border-top:…}`；补 `.vns-settings .setting-item.is-open .vns-env-fold-btn{transform:rotate(180deg)}`（原先只对 `.vns-env-row.is-open` 生效，设置页箭头不转）。
- **目录统一**：全插件 9 个「笔记存哪儿」的设置现在都在这个展开区里——`inboxFolder`（行本身）、`canvasFolder` / `ocrFolder` / `bookFolder` / `clipperTags`（原有）、`favFolder` / `biliFavFolder` / `favAttachFolder` / `favCacheDir`（从收藏夹分区与「B站与抖音」窗口搬来，各自带清空兜底与缓存索引重读，用原生 `Setting` 保留逻辑）、`habitNote`（从「支持与反馈」搬来）。
- **搬家后的空位**：收藏夹分区只剩「收藏夹加速（缓存 + 预取）」一个开关，「B站与抖音」窗口不再有目录项，两处 `sub()` 描述都写明目录在哪。
- **自检加一条**：新增设置项时搜字段名，确认没有第二个控件写同一个 setting（本轮就是靠这条发现 `biliFavFolder` 在窗口里还有一份）。

### 第八轮（设置页十项打磨：可达性、分区合并、分隔线、滚动位置）

用户先看了一版 13 条优化建议，选定按 1 → 3 → 2 → 7 8 9 10 11 12 13 的顺序做（4 已修改徽标、5 恢复默认、6 展开区分组线索不做）。

- **展开开关键盘可达（1/7）**：「收件箱目录」行的折叠箭头从不可聚焦的 `span` 改成 `role=button` + `tabIndex=0` + Enter/空格触发 + `aria-expanded` / `aria-label` 随状态切换，并加文字「更多目录」与行数徽标；放在输入框左侧，输入框仍贴右，与展开区各行对齐。环境体检的折叠箭头同样处理。
- **分区标题带图标（3）**：`SECTIONS` 里一直声明了 lucide 图标名但渲染时没用；现标题 = 图标（`aria-hidden`）+ h3 + 数量徽标。
- **收藏夹分区并入平台窗口（2）**：`SECTIONS` 删掉 `fav`，加速开关迁入 `buildLoginHub()` 末尾第三组；`SECTION_ALIAS.fav = "play"` 让旧的 `openSettingsTo("fav")` 仍然可用。设置页分区从 6 个变成 5 个。
- **组说明与行说明区分（8）**：`.vns-set-group-desc` 提到正文字重与正文色，并与下方第一行留出一档间距，不再和 `.setting-item-description` 撞脸。
- **目录输入框最小宽度（9）**：目录行 `input[type="text"]` 给 `min-width: 220px`，窄窗（≤720px）归零。
- **清空使用习惯两步确认（10）**：第一次点击变「再点一次确认」，3 秒内再点才清空，超时自动恢复。
- **分隔线改画在下边（11）**：`.setting-item` 由 `+ .setting-item{border-top}` 改为 `border-bottom`，组内最后一条可见行（`:not(:has(~ .setting-item:not(.is-off)))`）不画；展开区同样处理，收起/展开不漏线、不双线。
- **重画保留滚动位置（12）**：`VnsSettingTab` 新增 `captureScroll()` / `restoreScroll()` 类方法与 `_rendered` / `_jump` 标记，`display()` 重画后把滚动位置写回（外部跳转 `openSettingsTo` 走 `_jump`，仍然定位到目标分区）。`hide()` 重置 `_rendered`。
- **胶囊样式统一（13）**：`.vns-set-version` 与 `.vns-set-section-count` 合用一条描边胶囊规则。
- **守卫与测试**：`scripts/lint-ui.cjs` R8 的匹配范围从 `createDiv` 扩到 `createDiv|createSpan`；`tests/run.cjs` 的「分区标题无图标」断言按新决策改成「带 lucide 图标 + 数量徽标」。

### 第九轮（平台小窗口整体迁入设置页）

用户要求把「平台（B站 / 抖音）→ 管理」小窗口的内容全部迁入设置页：顶层只显示「B站登录情况」「抖音登录情况」两个条目（只展示登录状态概要），其余选项放进各自条目的展开区（默认收起），并删除小窗口入口与死代码。

- **删除**：`class VnsHubModal`、`openLoginHub()`、`buildLoginHub()`、`loginSummary()`，以及 styles.css 里整组 `.vns-hub-modal / .vns-hub-title / .vns-hub-lead / .vns-hub-body / .vns-hub …` 规则。全仓已无 `vns-hub` 引用。
- **新增**：`biliLoginSummary()` / `douyinLoginSummary()` 两个概要；`mountPlatformFold(rowEl, groupEl, secId, btnCtl, label, onToggle)` 统一造展开区（`div.vns-env-fold.vns-platform-fold`、`dataset.sec`、放在条目行正后方、默认 `display:none`），开关沿用收件箱展开区那套可聚焦写法（`role=button` + `tabIndex=0` + Enter/空格 + `aria-expanded`）。
- **归属**：B站展开区 4 行（账号 / 播放 / 原生播放器 / 收藏夹）；抖音展开区 9 行（Cookie / 同步模式 / 轻量转录 / 每次条数 / 翻页间隔 / 自动同步 / 定时间隔 / 立即同步 / 收藏夹加速）。同步类参数在代码里都是抖音收藏同步用的，收藏夹加速是收藏墙通用加速，所以都归抖音展开区；没有归属不明的项。
- **跳转**：体检面板「B站登录」、B站收藏夹窗口的登录按钮仍调 `openSettingsTo("play")`，现在会滚到该分区并自动展开 B站条目（`_jumpOpenBili`）；离开设置页后展开区回到默认收起。
- **样式**：小窗口时代的按钮字体统一（`--font-interface` + `--font-medium`）、说明 `text-wrap: pretty`、数字输入框 `width: 120px` 三条规范改挂到 `.vns-platform-fold` 上，放在 styles.css 末尾。
- **测试**：`tests/settings-render.cjs` 的桩元素补了 `cls` / `parentElement` / `attrs`，断言改为「两条顶层条目无按钮、两个展开区与条目同卡、13 行落在各自展开区、默认收起、开关可聚焦、`VnsHubModal` / `openLoginHub` 已删」。

### 第十轮（展开区一律收到卡片末尾，「更多设置」去掉计数徽标）

用户提了两条：① 设置里凡是涉及展开区的选项，全部放到它所属卡片的最下面；②「更多设置」后面不要用数字说明藏了几项。

- **统一收尾**：`display()` 末尾新增 `liftFoldsToBottom()`——整页画完后再按原顺序把三类折叠相关元素挪到各自 `.vns-set-group` 卡片末尾：行内带折叠开关的行（收件箱目录 / B站登录情况 / 抖音登录情况）、紧跟其后的 `.vns-env-fold` 展开区、`<details class="vns-set-fold">` 折叠块。只动 DOM 顺序，不动构建顺序：行的控件、`dataset.sec`、`sec(id)` 的挂载路由都没变，所以展开区里的行仍然落在展开区里。
- **为什么不在构建时排**：卡片内容是一路 `sub()` 追加出来的（同一个分区共用一张卡，`sub()` 还会把 `mount` 指向折叠体），中途插队要改几十处调用顺序；末尾一次性重排一处就够，且组内已有「整块已在末尾就不动 DOM」的判断，重画不会产生多余的重排与滚动抖动。
- **计数徽标**：`mountPlatformFold()` 不再创建 `.vns-inbox-fold-count`，随之删掉 `countFold()` 与两处调用；随后「收件箱目录」的 `9` 也按用户要求去掉（`inboxCount.setText()` 与整条 `.vns-inbox-fold-count` 样式一并删除）。现在「更多目录」「更多设置」后面都不带数字，开关 = 箭头 + 文字。
- **开关只剩箭头（1.8.14 追加）**：文字「更多目录 / 更多设置」也删了（`vns-inbox-fold-label` span 不再创建），开关就一枚 `chevron-down`；语义放 `aria-label`（「展开更多目录 / 收起更多目录」「展开更多设置 / 收起更多设置」），键盘可达与展开旋转逻辑不变。`<details>` 折叠块的 summary 标题（模型备选、其他选项…）保留——那些是名字，不是「更多」占位。
- **「连接细节」折叠块删掉（1.8.14 追加）**：里面只有 `magpieBaseUrl` 一项，折叠等于多一次点击。`sub("api", "连接细节", "", { fold: true })` 与随后的 `sub("api", "", "")` 都去掉，`text("api", "magpie 地址", …)` 直接摆在「使用 magpie 路由」下面；`allFolds` 从 10 个减到 9 个。判断标准：**折叠块里至少两项才折叠**，只有一项的摆明面上。
- **归属规则不变**：`mountPlatformFold()` 造的展开区仍是条目行的兄弟节点（紧跟其后），行内 `flex` 不会把展开区拉到右边；`setOpen` 的 `is-open` / `aria-expanded` / 箭头旋转逻辑未改。
- **测试**：`tests/settings-render.cjs` 增加一条源码断言「展开区统一收到卡片末尾（liftFoldsToBottom）」，并要求它排在 `this._rendered = true` 之前，防止以后有人在末尾插入新 DOM 把它挤到前面。
- **删掉「显示高级选项」总开关（1.8.14）**：它只做一件事——`foldEl.open = advOn()` 把所有 `<details>` 预展开；用户判断「用户自己点击展开就可以了」，于是删掉整块 `Setting`、`ADV_KEY` / `advOn()` 与 `.vns-adv-master` 死类（该 class 从来没有 CSS 规则），`foldEl.open` 固定为 `false`。`tests/run.cjs` 的 R33 改成反向守卫：全仓不得再出现 `ADV_KEY` / `advOn(` / `setName("显示高级选项")`。
### 第十一轮（1.9.3：B 站选集 + 分集字幕 + 笔记原地更新）

用户要求把 PR #1 里真正缺的三块自己实现完整（第 4 块「内容目录归组」放弃）。两处先说清取舍，再动手：

- **字幕放哪**：`.vns/subs/<bvid>[-pN].vtt` —— 与 `panels/` 用同一个 `linkCacheKey`（第 1 集沿用 `bvid`，第 2 集起带 `-pN`），所以「一集一份」是白送的；单独目录是因为 `panels/` 全是 JSON 且有按 `.json` 的清理逻辑，vtt 混进去会互相碍事。字幕另有 300 份的 LRU 清理。
- **Canvas 怎么复用**：**在同一张 `…-拆解.canvas` 上更新**，而不是「新建但不改 note 链接」。理由：旧做法每次 `uniquePath` 会造 `…-拆解 1.canvas`，note 里的 `[[…]]` 还指着第一份，用户的节点散在多个白板里——「保留用户在画布上的东西」只有在同一个文件上更新才成立。插件节点 id 统一 `vns-auto-` 前缀，合并时只换这些；插件一列整体挪到用户节点左侧（`min(user.x) - 420`），避免叠在一起。

实现要点：

- **分集**：`biliPageList()` 走 `x/player/pagelist?bvid=`，30 分钟内存缓存；`resolveBiliStream()` 的 cid 改为「按 `link.page` 从 pagelist 取」，第 2 集起取不到就直接报错，绝不回退成 P1（以前 `view` 接口的 `data.cid` 永远是第 1 集，`?p=2` 被静默丢掉）。`canonicalUrl` 把 `p=1` 归一化掉，`p≥2` 保留。
- **一集一篇笔记**：`pageScopedTitle()` 给第 2 集起补 `P{n}`；`panelKey`、字幕文件名、笔记索引都按 (bvid, p) 分开。
- **字幕**：`fetchTranscript()` 抓到平台字幕后 `saveSubtitleVtt()` 落盘；播放器 `syncSubtitleTrack()` 用 `getResourcePath` 挂 `<track kind="subtitles">`，`toggleSubtitles()` 负责开关与「没有就抓一次」。
- **写笔记统一入口**：`writeAutoNote(link, meta, md, opts)`——`dedupe` 默认开（已有就打开并提示），`force` 走 `mergeAutoRegion()` 只替换 `<!-- vns:auto:start/end -->` 区段、`backupNote()` 先备份到 `.vns/backup/<时间戳>/`（留最近 20 批）。批量收藏夹（`opts.folder` / `from: "bili-fav"`）显式 `dedupe: false`，行为完全不变。
- **旧笔记没有标记**：`mergeAutoRegion()` 走 `insert`——在 frontmatter 之后插入新块，原正文整段留在下方，并提示用户。不猜哪段是插件写的，避免误删手写内容。
- **坑：`link.pages` 有两个来源**。`fetchMeta()` 会把 `meta.pages`（给笔记用的「1. xxx」字符串数组）通过 `Object.assign(link, meta)` 写进链接对象，而分集列表需要的是 `{page, cid, part}` 对象。播放器一律以 `biliPageList()` 的结果为准（30 分钟缓存），`resolveBiliStream()` 向外也只透传对象数组——否则选集下拉会渲染成 `Pundefined`。
- **生成笔记按钮**：有笔记时变「重新生成笔记」（`updateNoteBtn()`），点下去就是 `force` 路径；纯函数与写盘行为都在 `tests/behavior.cjs`（假 vault 真跑：重复导入不建第二个文件、force 后手写段落仍在、备份里有旧版本）。

### 第十二轮（1.9.4 全功能测试修出来的问题）

- **`vnsNotice` 没注入子系统模块**：`visual.js` / `asr.js` 是 `require` 进来的独立模块，只能拿到 `SUBSYS_TOOLS` 里的东西；`vnsNotice` 漏了，于是「读画面文字 / 字幕转写 / 画面文字笔记」跑到第一条通知就 `ReferenceError`。判定标准：**子模块里任何自由引用的入口函数都必须进 `SUBSYS_TOOLS`**，测试 R39 守这一条。
- **插件目录是相对路径**：`manifest.dir` = `.obsidian/plugins/xxx`，直接喂 `fs` 会按进程 cwd 解析 → `pdfjs.pack` 找不到 → 退回 npm 镜像 → PDF 卡死。统一走 `pluginAbsDir()`。
- **本地 PDF 不走网络**：`/local` 代理是跨源读取（pdf.js 用 fetch/XHR），会被浏览器拦成 Failed to fetch；改成直接读字节交给 pdf.js（≤80MB），代理同时补 `Access-Control-Allow-Origin`。
- **CSP 只放行 `img-src app: data:`**：远程封面（douyinpic 等）必然被拦。没有本地缓存时不要标 `is-broken`，而是先建空 `<img>` 登记到 `_coverImgs`，`prefetchCovers()` 落盘后原地换图。
- **收藏墙计数文案**：新增 `favCountLabel(count, total)`——`total` 可能小于已显示条数（跨收藏夹缓存 / 接口口径不同），倒挂时按已知条数算，绝不出现「已显示 3 条缓存 / 共 2 条」。
- **epub 章节名**：`parseEpub()` 原来直接用 zip 里的路径当章节名，现在先取 `<h1>~<h3>`、再 `<title>`、最后正文首行，文件名只兜底（`epubChapterTitle()`）。
- **转录报错要能看懂**：`lastAsrError` 会被写进笔记提示与设置页，原来直接塞 bridge 的 stderr（含 CUDA DLL 路径）；现在过 `asrErrorText()`——丢掉 `[asr]` 日志、`# Video Note Studio — UI 设计规范

> 写给**后续要改这个插件 UI 的人 / 模型**。目标只有一个：改完之后界面仍然像 Obsidian 自带的，
> 而不是像另一个 App 塞进来的网页。
>
> 适用版本：v1.1.4 起（`src/main.js` + `styles.css` 结构）。
> 配套文件：`styles.css`（样式，按章节编号组织）、`src/main.js`（界面层 DOM 构造）。

**第一次改这个插件？按这个顺序读：**

| 你要做的事 | 读哪几节 |
| --- | --- |
| 加一个新功能，要做界面 | **§9 新增功能 UI 实施手册**（先看 §9.0 决策树） |
| 改某个现有界面的样式 | §0 硬规则 → §3 组件规范 → §6 优先级规则 |
| 觉得某个颜色 / 字号不对 | §2 Token 体系 |
| 按钮 / 输入框被原生样式污染 | §6 优先级规则 + §3.1 按钮白名单 |
| 改完要验收 | §10 自检清单 → §11 验收方式 |
| 想知道某个类名在哪用 | §8 现有组件索引 |

---

## 0. 六条硬规则（违反即视为改坏）

1. **不写死颜色。** 用 Obsidian 变量（`--background-*` / `--text-*` / `--interactive-*`），
   或本插件的 `--vns-*` token（它们本身也是映射到 Obsidian 变量的）。
   *唯一例外*：**内容画布**（视频舞台、PDF 页面、压在封面图上的角标）——这些与主题明暗无关。
2. **不重画原生控件。** 按钮、输入框、下拉、复选框、菜单、弹窗、滚动条 —— 优先用原生元素 + 原生类
   （`button` / `input` / `select.dropdown` / `.menu` / `.clickable-icon` / `.modal`）。
   插件只加**布局**与**少量变体**。
3. **不用 emoji 当图标。** 一律 `setCtlIcon(el, "<lucide-name>")`（内部 `obsidian.setIcon`）。
   日志里的 `✅ / ❌` 是**文字状态标记**，不算图标，不要动。
4. **不用 `!important`。** 压不过原生样式时用**提高选择器优先级**（见 §6）。
   现存的两处 `!important` 在「减少动效」块里，属于无障碍例外，不要模仿。
5. **不动功能逻辑。** UI 改造只改外观与结构；改完必须 `npm run build && npm test` 全绿。
6. **不要"顺手优化"既定决策。** 见 §12，那里列的都是用户明确要求过的东西。

> **机器守卫**：`npm run lint:ui`（`scripts/lint-ui.cjs`，已接进 `npm test`）检查上面规则里能静态判定的部分：
> 写死颜色（内容画布白名单外，R1）、emoji 当图标（R3）、`!important`（R4，阅读器隔离块与减少动效块除外）、
> 布局属性做过渡（R5）、`--vns-*` token 必须声明在 `body` 且被引用（R6）、纯图标按钮必须有 `title`/`aria-label`（R7）、
> 自绘可点 `div` 必须可聚焦（R8）。新增 UI 前后都跑一遍；白名单只加在本插件明确需要的地方，不要为了转绿而放宽。

---

## 1. 仓库结构与改动流程

| 路径 | 说明 |
| --- | --- |
| `src/main.js` | **源码**（可读，13700+ 行）。界面层都在这里改 |
| `main.js` | 构建产物（esbuild 压缩，**不要手改**） |
| `styles.css` | 样式，手写维护，**不参与构建** |
| `build.mjs` | `src/main.js` → `main.js`，同时产出 `pdfjs.pack` |
| `deploy.mjs` | 同步到 vault（`node deploy.mjs` / `--check`） |
| `tests/` | `npm test` = 单元（130）+ 代理（15）+ 产物加载 + 设置页渲染 |
| `DESIGN-SYSTEM.md` | 本文件。**改 UI 前先读，改完记得回来更新** |

**标准流程**

```bash
npm install          # 首次需要（esbuild / pdfjs-dist）
# 改 src/main.js 和/或 styles.css
npm run build        # 重新生成 main.js（务必执行，否则改的是源码不生效）
npm test             # 必须全绿
node deploy.mjs      # 同步到 vault，然后 Obsidian 里 Ctrl+R 重载
```

> ⚠️ 只改 `styles.css` 也要 `node deploy.mjs`；只改 `src/main.js` 必须先 `npm run build`。
> `deploy.mjs` 里那句「本插件没有构建步骤」是旧注释，已经过时。

---

## 2. Token 体系

### 2.1 插件自己的 token（`styles.css` 第 0 节，声明在 `body`）

**新代码一律用 `--vns-*`，不要直接写 Obsidian 变量**，这样换主题 / 调密度时只改一处。

> ### ⚠️ token 必须声明在 `body` 上，绝不能写 `:root`
>
> Obsidian 的原生变量（`--size-4-*` / `--radius-*` / `--font-ui-*` / `--interactive-accent` /
> `--background-modifier-border` …）**全部声明在 `body`**，`:root`（html）上取不到。
> 于是 `var(--x)` 在 `:root` 上求值失败 → 整个 `--vns-*` token 变成「无效值」，
> 引用它的 `border` / `color` / `font-size` 会被**整条丢弃**（表现为：没有边框、没有强调色、
> 进度条不上色、字号回落）。带 fallback 的 token（`var(--size-4-1, 4px)`）会静默用 fallback，
> 所以问题不会一眼看出来。
>
> 2026-12-06 修复：token 块选择器从 `:root` 改为 `body`。
> **改 token 时永远不要把它挪回 `:root`。**

| Token | 映射 | 用途 |
| --- | --- | --- |
| `--vns-space-1..5` | `--size-4-1/2/3/4/6` = 4/8/12/16/24px | 间距 |
| `--vns-radius-s/m/l` | `--radius-s/m/l`（fallback 6/10/14px） | 圆角 |
| `--vns-fs-smaller/small/medium` | `--font-ui-smaller/small/medium` ≈ 12/13/15px | 界面字号 |
| `--vns-fs-body` | `--font-text-size` | 阅读器正文 |
| `--vns-ok / -warn / -bad` | `--color-green / -yellow / -red` | 状态色 |
| `--vns-accent / -hover` | `--interactive-accent / -hover` | 强调色 |
| `--vns-accent-soft / -ring / -glow` | accent 按 14% / 30% / 42% 混透明 | 浅底 / 焦点环 / 光晕 |
| `--vns-border / -hover` | `--background-modifier-border(-hover)` | 边框与分隔线 |
| `--vns-control-h` / `-s` | 30px / 26px | 控件高度（工具栏 30，收藏界面 26） |
| `--vns-shadow-1 / -2 / -pop` | 自定义阴影 | 卡片 / 浮层 / 弹出 |
| `--vns-z-ctl / -menu / -pop / -selbar` | 2 / 20 / 30 / 9000 | 层级（见 §3.12） |
| `--vns-ease` / `--vns-speed` | `cubic-bezier(.25,.6,.3,1)` / `150ms` | 动效（见 §3.13） |
| `--vns-canvas-bg` | `#2b2b2f` | **内容画布底色**（PDF 页面等，与主题无关） |

### 2.2 Obsidian 原生 token 速查（深色 / 浅色实测值）

| Token | 深色 | 浅色 |
| --- | --- | --- |
| `--background-primary` | `#1C1C1C` | `#ffffff` |
| `--background-primary-alt` | `#232323` | `#fafafa` |
| `--background-secondary` | `#282828` | `#f6f6f6` |
| `--background-modifier-border` | `#333333` | `#e4e4e4` |
| `--background-modifier-border-hover` | `#3f3f3f` | `#dadada` |
| `--background-modifier-border-focus` | `#555555` | `#bdbdbd` |
| `--text-normal` / `-muted` / `-faint` | `#dadada` / `#b3b3b3` / `#666666` | `#222222` / `#5c5c5c` / `#ababab` |
| `--interactive-normal` / `-hover` | `#333333` / `#3f3f3f` | `#ffffff` / `#fafafa` |
| `--color-red / -yellow / -green` | `#fb464c` / `#e0de71` / `#44cf6e` | `#e93147` / `#e0ac00` / `#08b94e` |
| `--radius-s / -m / -l` | 4 / 8 / 12px | 同 |
| `--font-ui-smaller / -small / -medium` | 12 / 13 / 15px | 同 |
| `--icon-xs / -s / -m / -l / -xl` | 14 / 16 / 16 / 18 / 32px | 同 |

字体用 `--font-interface`（界面）/ `--font-text`（正文）/ `--font-monospace`（日志），
**不要写 `font-family: system-ui`**。时间码用 `font-variant-numeric: tabular-nums`。

### 2.3 什么时候该新增 token

先问三个问题，**都答"是"才新增**，否则直接用现有 token 或原生变量：

1. 这个值会在**两处以上**用到吗？（只用一次就写 inline，别污染 token 表）
2. 它是**设计意图**而不是某个具体数值吗？（「浮层阴影」是意图；「8px」不是）
3. 它需要**跟随主题**吗？（需要 → 必须映射到 Obsidian 变量，不能写死）

新增时加到 `styles.css` 第 0 节 `body {}` 块里，按现有分组归类并写一行注释说明用途。
**永远不要在具体规则里就地定义 `--vns-xxx`**（会散落各处、无法统一调整）。

---

## 3. 组件规范

### 3.1 按钮

| 场景 | 写法 |
| --- | --- |
| 插件按钮（工具栏 / 操作条 / 弹窗） | `vnsButton(parent, "生成笔记", "", "file-plus")` → `<button class="vns-btn"><span class="vns-btn-icon">svg</span><span class="vns-btn-label">文字</span></button>` |
| 纯图标按钮 | `createEl("button", { cls: "clickable-icon" })` + `setCtlIcon` + `title` / `aria-label` |
| 收藏界面等无类名按钮 | 由第 9 节统一收编，不要单独加样式 |
| 视频叠加层按钮 | `cls: "vns-ctl-btn"`（见 §3.8） |
| 加载中 | 加 `mod-loading`（原生自带转圈） |

**⚠️ 主按钮不填强调色。** `.vns-btn.is-accent` 与普通按钮**外观完全一致**（同为描边风格），
这是用户明确要求过的「视觉零差异」。不要"修"成 accent 实心。

#### 🔴 新增容器里的按钮不会自动被统一（最容易漏）

`styles.css` 里「0.9.42 · 按钮统一」块是**父选择器白名单**，只有列在里面的容器，
其按钮才会拿到统一的 `font-family` / 字色，**`mod-cta` 才会被改成描边风格**：

```
.vns-root  .vns-actionbar  .vns-bili-content  .vns-fav-view  .vns-fav-tools
.vns-fav-foot  .vns-fav-actions  .vns-fav-card-actions  .vns-pdf-bar  .vns-feedback-card
.vns-wb
```

**后果**：新写一个 `.vns-xxx-panel` 面板，里面的按钮会吃 UA 默认值（字体不对、
文字可能变黑），`mod-cta` 会是主题强调色实心——和全站其他按钮不一致。

**做法**：新增带按钮的容器时，**必须把这个容器加进那三个白名单**（普通 / `mod-cta` / `:hover`）。
或者把新面板挂在 `.vns-root` 里面，蹭它的规则。

### 3.2 输入框 / 下拉 / 复选框

- 文本 / 搜索：原生 `input`，插件只管 `flex` / `min-width` / `height`。
- 下拉：`select.dropdown`；收藏界面的下拉统一自绘箭头 + 完整盒模型（第 13 节），
  宽度用 `max-width` 限死（`select.vns-fav-folder` / `select.vns-fav-filter`）。
- 复选框：选片卡片上的勾选框是**自绘**的（第 13 节，选择器 0-3-1），
  因为要压过核心 `input[type=checkbox]`（0-1-1）。新增同类控件请复用这套写法。
- **密钥字段（API Key / token / secret）一律用 `secretSetting(id, name, key, desc)`**，
  禁止用 `text()`：后者会把明文写进 `value`，自检与反馈复制都会带出去。
  `secretSetting` = `input[type=password]` + 「保存 / 清除」+ `.vns-secret-state` 状态行，
  保存走 `saveSettings()`，由 `SECRET_FIELDS` 列表决定哪些字段加密落盘（`vns_enc_v1:` 密文）。
  新增密钥字段：加到 `SECRET_FIELDS`，界面用 `secretSetting`，不要在别处 `JSON.stringify(settings)`。

### 3.3 图标

统一走 `setCtlIcon(el, name)`（`obsidian.setIcon` + emoji 兜底）。常用 Lucide 名：

`play` `pause` `volume-2` `volume-x` `maximize` `camera` `timer` `file-plus` `layout-grid`
`folder-open` `x` `log-in` `refresh-cw` `arrow-right-left` `thumbs-up` `message-circle` `tv` `music`

**禁止**：`▶ ⏸ 🔊 ⏱ ⛶` 这类 emoji / 符号字符当图标。

#### 图标名必须先验证存在

写错名字不会报错——`setCtlIcon` 会静默回退成 `•` 或 emoji 兜底，看起来像"图标没加载"。
**用之前先确认这个 lucide 名在当前 Obsidian 版本里存在**：

```bash
node -e "
const b=require('fs').readFileSync('D:/obsidian/resources/obsidian.asar');
for(const n of ['folder-open','notebook-pen','cpu']) console.log(n.padEnd(18), b.includes(Buffer.from('\"'+n+'\"'))?'OK':'MISSING');
"
```

> `setCtlIcon` 内部有 emoji 兜底（`pause`→`⏸`、`play`→`▶`、`volume-2`→`🔊` 等），
> 那是**历史兼容**，不是让你依赖的。兜底出现就说明图标名写错了。

### 3.4 菜单（画质菜单）

容器加原生 `menu`、条目加 `menu-item`，底色 / 边框 / 圆角 / 阴影 / 层级全部交给 Obsidian：

```js
const menu = createDiv({ cls: "vns-quality-menu menu" });
menu.createDiv({ cls: "vns-quality-item menu-item is-current", text: "1080P 高清" });
```

`styles.css` 只补 `min-width` / `padding` / `overflow-y:auto` / `max-height` 与 `.is-current` / `.is-locked` 配色。

### 3.5 弹窗

- 用 Obsidian `Modal`；宽度用 `modalEl.addClass("vns-xxx-modal")` + `width: min(980px, 92vw)`。
- 表单行优先 `new Setting(containerEl).setName().setDesc().addXxx()`。
- 底部按钮行：`.vns-login-actions`（flex + `justify-content:flex-end` + gap），主按钮放最后。
- **注意**：`.modal-content` 上如果同时挂了别的类，别用 `padding: 0` 简写覆盖（第 13 节踩过坑）。
- **新弹窗必须加进两处白名单**：
  1. 「按钮统一」块（§3.1）—— 否则按钮字体 / 字色不对。
  2. 「减少动效」块（§3.13）—— 否则用户开了"减少动效"你的弹窗还在动。

### 3.6 卡片（抖音 / B站 选片墙）

```
.vns-fav-card            背景 --background-primary，1px --vns-border，圆角 --vns-radius-m
  :hover                 边框 → --vns-border-hover
  .is-selected           边框 + 外环 → --vns-accent，标题 → --vns-accent
  .vns-fav-thumb         封面（抖音 9:13 / B站 16:9），角标压深色半透明底
  .vns-fav-body          内边距 --vns-space-2，标题 2 行截断
```

新卡片**优先复用这套**，改比例用 `.vns-bili-grid .vns-fav-thumb { aspect-ratio: 16/9 }` 这种
"父级 + 覆盖"的方式，不要另起一套卡片样式。

### 3.7 列表行 / 空状态

- 时间戳列表：`.vns-ts-row` 悬停 `--background-modifier-hover`，时间用 `--vns-accent` + `tabular-nums`。
- 空状态：统一走 `showEmpty(text)`（图标由 `.vns-empty::before` 用 CSS 画，不要再塞 svg）。

### 3.8 视频叠加层（允许写死颜色的地方）

控制条、浮层按钮、角标压在**黑色视频画面**上，必须白字压黑底：

- 控制条底：`linear-gradient(to top, rgba(0,0,0,.86), rgba(0,0,0,.45) 55%, transparent)`
- 悬停底：`rgba(255,255,255,.16)`；描边：`rgba(255,255,255,.26)`
- 进度条填充：`--vns-accent`（跟随主题）
- 浮层底：`rgba(0,0,0,.6)` + `backdrop-filter: blur(8px)`

**这些选择器必须带 `.vns-root` 父级**，否则会被原生 button 样式污染（见 §6）。

### 3.9 内容画布

视频舞台 `#000`、PDF 页面 `var(--vns-canvas-bg)`、封面角标 `rgba(0,0,0,.55)` —— 与主题明暗无关，
**这是唯一允许写死颜色的一类**。除此之外的裸色值都算违规。

### 3.10 状态：加载 / 空 / 错误 / 禁用

新功能必须把四种状态都做出来，不能只画"成功"那一种：

| 状态 | 做法 |
| --- | --- |
| **加载中** | 按钮加原生 `mod-loading`（自带转圈）+ `setDisabled(true)`；长任务用 `new Notice("…", 0)` 配 `n.hide()` |
| **空** | `showEmpty(text)` 或 `.vns-summary-empty`；文案要说"怎么让它不空"，不要只写"暂无数据" |
| **错误** | 错误文案**带原因**（`生成失败：${e.message}`），不要只写"失败"；用 `Notice` 时给 8000ms 以上 |
| **禁用** | 原生 `disabled`；不要自己做 `opacity: .5` 假装禁用 |

**别忘了失败路径要恢复按钮**：`try / catch / finally` 里在 `finally` 复位 `setDisabled(false)`，
否则一次失败后按钮永久灰掉。仓库里已有标准写法，抄它。

### 3.11 无障碍与键盘

- 纯图标按钮**必须**有 `title` 或 `aria-label`（仓库现状：`title` 29 处 / `aria-label` 7 处，
  新代码优先补 `aria-label`）。
- 可聚焦元素要有 `:focus-visible` 焦点环。仓库里是**按组件逐个列**的（§22 块），
  **新组件要自己加一行**；深色底（播放器）用白环，主题表面用 `--vns-accent` 环。
- 图标是装饰性的，文字已经说明含义时给 `aria-hidden`；不要让读屏念一遍图标名。
- 颜色**不能是唯一的状态信号**：成功 / 警告 / 失败除了 `--vns-ok/warn/bad`，
  还要有文字或图标（体检面板就是「色点 + 名称 + 详情」三层）。

### 3.12 层级（z-index）

只用这四档，**不要自己发明数字**：

| Token | 值 | 用途 |
| --- | --- | --- |
| `--vns-z-ctl` | 2 | 播放器控制条（压在视频上，但低于浮层） |
| `--vns-z-menu` | 20 | 浮层菜单（画质菜单等） |
| `--vns-z-pop` | 30 | 弹出气泡 |
| `--vns-z-selbar` | 9000 | PDF 选区工具栏 —— 必须压过 Obsidian 1.15 自带的选区工具栏（其层级 > 60） |

隐藏但需要渲染的 webview 用 `z-index: -1`（见 `.vns-hidden-wv`），不要用 `display: none`
（webview 会停止加载）。

### 3.13 动效

- 时长统一 `--vns-speed`（150ms），缓动统一 `--vns-ease`。
  交互反馈（hover / focus）用这个；**位移类动效不要超过 200ms**。
- 尊重 `prefers-reduced-motion`：`styles.css` 第 17 节是**容器白名单**，
  新弹窗 / 新浮层**必须加进去**，否则用户开了"减少动效"它照样动。
- 不要给 `height` / `width` / `top` / `left` 加过渡（触发重排，卡顿）；
  只过渡 `transform` / `opacity` / `background-color` / `border-color`。

---

## 4. 布局规范

### 4.1 播放器视图

```
.vns-root                flex 列，height:100%，背景 --background-primary
├─ .vns-toolbar          输入行：URL 输入框(flex:1) + [播放][本地][×(clickable-icon)]
├─ .vns-stage-wrap       视频舞台（16:9；webview 模式 72vh）
├─ .vns-actionbar        [打时间戳][生成笔记][生成 Canvas] ← spacer → [B站登录]
└─ .vns-summary          flex:1 + 自身滚动；概要 / 时间戳
```

- 工具栏 / 操作条 / 概要面板**统一用 `--background-primary`**，靠 1px `--vns-border` 分隔
  （与 Obsidian 的 `view-header` 一致，不要用侧栏色 `--background-secondary`）。
- 只有 `.vns-summary` 滚动，其余 `flex-shrink: 0`。
- 操作条三个主按钮靠左，右侧留给状态；**B站登录按钮放最右，只在未登录时出现**。

### 4.2 阅读器模式（`.vns-root.vns-reader`）

公众号 / 网页 / PDF / Markdown 走这套：隐藏工具栏，整块工作区给正文，底部只留三键。
正文宽度 `--vns-reader-width`、字号 `--vns-reader-font` 由 JS 从设置注入。

### 4.3 响应式

**三个断点**：`720px`（设置页提示词框 / 模型下拉改 100% 宽；收藏墙搜索框可收缩）、`600px`（操作条收紧内边距，播放/本地按钮只留图标）、`420px`（控制条换行）。

- 窄窗下**降级不隐藏**：按钮组换行（`flex-wrap`），
  不要直接 `display: none` 把功能藏掉。
- 新增横向排列的一组控件时，想一下窄窗下会不会挤成一团或溢出；
  需要时加 `flex-wrap: wrap` 或 `min-width: 0`。
- ⚠️ **媒体查询不会提高优先级**——见 §6 真实案例 3。

---

## 5. 命名规范

| 类型 | 规则 | 例 |
| --- | --- | --- |
| 插件类 | `.vns-` 前缀 | `.vns-fav-card` `.vns-ctl-btn` |
| 状态类 | `is-` 前缀 | `.is-active` `.is-selected` `.is-current` `.is-locked` `.is-hidden` `.is-webview` |
| 局部 token | `--vns-` 前缀 | `--vns-space-2` `--vns-canvas-bg` |
| JS 局部工具 | `vns` / `setCtlIcon` 前缀 | `vnsButton()` `showEmpty()` |

新增组件：**先在 `styles.css` 里加一节并写注释**，再改 `src/main.js`。

---

## 6. 优先级规则（最容易改坏的地方）

原生样式来自 Obsidian `app.css`，插件样式在其后加载；**同优先级时插件赢**，
但原生有些规则选择器更"重"，只写一个类名会被压住。

| 要覆盖的东西 | 原生规则（优先级） | 正确写法 |
| --- | --- | --- |
| `button` 的背景 / 阴影 | `button:not(.clickable-icon)` = (0,1,1) | `.vns-root .vns-ctl-btn` (0,2,0)；或 `button.vns-xxx` (0,1,1) 且插件样式在后 |
| `button:hover` | (0,1,1) | `.vns-root .vns-ctl-btn:hover` (0,2,0) |
| `input[type=checkbox]` 的宽高 / 边框 / 背景 | (0,1,1) | `.vns-fav-card .vns-fav-thumb input.vns-fav-check` (0,3,1) |
| `input[type=range]` 的 `width:100px` | (0,1,1) | `.vns-root input.vns-ctl-vol-slider` (0,2,1) |
| `select.dropdown` 的箭头背景图 | (0,1,1) | `select.vns-model-select` / `.vns-fav-bar select` |
| `svg` 尺寸 | `svg.svg-icon` 用 `var(--icon-size)` | 在父级或自身设 `--icon-size` |

**口诀**：覆盖原生元素（`button` / `input` / `select` / `svg`）时，
选择器里**必须带元素名或父级**，不要只写一个类名。**禁止 `!important`。**

> 真实案例 1：视频控制条按钮原本只写 `.vns-ctl-btn`（0,1,0），
> 被 `button:not(.clickable-icon)` 压住 → 按钮在黑底视频上变成一块块灰色主题底 + `--input-shadow`。
> 加上 `.vns-root` 父级后恢复正常。
>
> 真实案例 2：**纯图标 / 安静按钮直接加原生 `clickable-icon` 类**
> （`.vns-fav-switch`、`.vns-fav-icon-btn`、工具栏「清除」）。
> 一旦带上这个类，`button:not(.clickable-icon)` 整条不生效，透明底 + 悬停高亮由原生保证，
> 比自己写覆盖规则更稳。
>
> 真实案例 3：**媒体查询里的规则同样要比优先级**。
> 窄窗降级原本写 `.vns-set-nav-item { width: auto }`（0,1,0），
> 被上面的 `.vns-settings button.vns-set-nav-item { width: 100% }`（0,2,1）压住 →
> 6 个导航项各占满一整行，只剩第一项可见。媒体查询**不会**提高优先级，
> 改成 `.vns-settings button.vns-set-nav-item { width: auto }` 才生效。

---

## 7. Do / Don't

| ✅ Do | ❌ Don't |
| --- | --- |
| `background: var(--background-primary)` | `background: #1e1e1e` |
| `padding: var(--vns-space-2) var(--vns-space-4)` | `padding: 8px 16px` |
| `border-radius: var(--vns-radius-m)` | `border-radius: 10px` |
| `font-size: var(--vns-fs-small)` | `font-size: 13px` |
| `setCtlIcon(btn, "play")` | `btn.setText("▶")` |
| `vnsButton(parent, "生成笔记", "", "file-plus")` | 手写 `<span>` + `<span>` 拼按钮 |
| 视频/PDF 画布用 `--vns-canvas-bg` / `#000` | 在普通面板上用白色文字 |
| 覆盖原生样式时提优先级 | `!important` |
| 新容器加进「按钮统一」白名单 | 假设按钮会自动继承字体 |
| 层级用 `--vns-z-*` 四档 | 自己发明 `z-index: 999` |
| 改完 `npm run build && npm test` | 只改 `src/main.js` 就直接 deploy |

---

## 8. 现有组件索引（`styles.css` 章节）

| 节 | 内容 | 关键类 |
| --- | --- | --- |
| 0 | 设计令牌 | `body { --vns-* }` ← **不是 `:root`** |
| 1 | 根布局与滚动条 | `.vns-root` |
| 2 | 顶部工具栏 | `.vns-toolbar` `.vns-input-row` `.vns-url` `.vns-btn-group` |
| 3 | 通用按钮 | `.vns-btn` `.vns-btn-icon` `.vns-btn-label` `.is-accent` `.is-ghost` |
| 4 | 原生播放器与控制条 | `.vns-player` `.vns-ctl` `.vns-ctl-btn` `.vns-ctl-progress` `.vns-ctl-vol` `.vns-quality-menu` |
| 5 | 播放器舞台 | `.vns-stage-wrap` `.vns-stage` `.vns-empty` |
| 6 | 操作条 | `.vns-actionbar` `.vns-actionbar-spacer` |
| 7 | 概要面板与时间戳 | `.vns-summary` `.vns-ts-list` `.vns-ts-row` |
| 8 | 设置页 & 登录弹窗 | `.vns-setting-note` `.vns-login-*` |
| 9 | 弹窗通用小按钮 | 收编无类名 `button` |
| 10 | 响应式 | `@media` 窄窗（720px） |
| 11 | 抖音 webview | `.vns-webview-zoom` `.vns-zoom-btn` `.vns-webview-hint` |
| 12 | 抖音收藏同步面板 | `.vns-fav-wrap` `.vns-fav-log` |
| 13 | 收藏选片卡片墙 | `.vns-fav-card` `.vns-fav-thumb` `.vns-fav-check` `.vns-fav-chip` |
| 14 | webview 播放控制条 | `.vns-wv-ctl` `.vns-wv-vol` |
| 15 | 笔记正文播放器 | `.vns-note-player` `.vns-note-bar` |
| 16 | 隐藏 webview | `.vns-hidden-wv` `.vns-fav-wv-host`（后者用内联样式） |
| 17 | 减少动效 | `prefers-reduced-motion`（唯一允许 `!important`，**容器白名单**） |
| 18 | 密钥输入行 | `.vns-secret-row` `.vns-secret-input` `.vns-secret-btn` `.vns-secret-state`（落盘为密文） |
| 17–18 | 设置页单栏布局 / 模型下拉 | `.vns-set-section` `.vns-set-section-icon` `.vns-set-section-count` `.vns-set-group` `.vns-set-group-desc` `select.vns-model-select` |
| 19 | 播放器动效 | `@keyframes vns-*` |
| — | B站收藏夹窗口 | `.vns-bili-modal` `.vns-bili-grid`（复用 `.vns-fav-*`） |
| — | 按钮统一（**容器白名单**） | 见 §3.1 |
| — | 环境体检 / 首次引导 | `.vns-env` `.vns-env-row` `.vns-env-fold-btn` `.vns-inbox-fold` `.vns-welcome-modal` |
| — | 公众号阅读模式 | `.vns-root.vns-reader` |
| — | 文档 / PDF 阅读视图 | `.vns-doc` `.vns-doc-body` `.vns-doc-row` `.vns-pdf-doc` `.vns-pdf-bar` |
| 20–21 | 我的收藏 / 收藏界面头部 | `.vns-fav-head` `.vns-fav-tools`（原 `.vns-hub-*` 小窗口样式已在第九轮删除） |
| 22 | 图标文字对齐 + 键盘焦点环 | `.vns-fav-hub-tab` `.vns-fav-stat` + 统一 `:focus-visible` |
| 23 | 工作台面板（1.9.23 重做，1.9.24 去掉副标题与 kbd 提示行） | `.vns-wb-modal` `.vns-wb-card` `.vns-wb-list` `.vns-wb-entry` `.vns-wb-foot` |

`src/main.js` 里对应的构造点：`setCtlIcon()` / `vnsButton()`（工具函数）、
`VideoPlayerView.render()` / `showEmpty()` / `mountNativePlayer()` / `showQualityMenu()`、
各 `Modal.onOpen()`、`VnsSettingTab.display()`（含 `sub()` / `revealSetting()`）、`renderNotePlayer()`。

---

## 9. 新增功能 UI 实施手册

### 9.0 先做这个判断

新增功能前，先回答"这个功能需要哪几类界面元素"，再照对应小节做。
**绝大多数功能只需要前两类。**

| 你要加的界面元素 | 照着做 | 复杂度 |
| --- | --- | --- |
| 一个配置项（开关 / 输入 / 下拉） | **§9.1** | 最低，90% 的情况 |
| 一个按钮 / 图标按钮 | **§9.2** | 低 |
| 一个新图标 | **§9.6** | 低 |
| 一个新颜色 / 间距 / 字号 | **§9.7** | 低 |
| 一个弹窗 | **§9.4** | 中 |
| 一个卡片 / 列表行 | **§9.5** | 中 |
| 一个新视图 / 面板 | **§9.3** | 高 |
| 一个新设置分区 | **§9.8** | 高（尽量别做，先看 §9.1） |

**通用前置检查**（不管哪类都要过）：

1. 这个界面元素**真的需要新样式吗**？先在 §8 索引里找最接近的现有组件，优先复用 / 覆盖。
2. 它属于"内容画布"还是"界面"？画布才能写死颜色（§3.9）。
3. 它的按钮 / 弹窗**加进白名单了吗**？（§3.1、§3.5、§3.13）
4. 四种状态都做了吗？（§3.10）
5. 窄窗（720px）下会怎样？（§4.3）

### 9.1 新增一个设置项

**第一步：选分区。** 现有 5 个分区，按"用户想做什么"选，不要按代码模块选：

| 分区 | id | 放什么 |
| --- | --- | --- |
| 笔记 | `note` | 笔记存哪、怎么生成、正文放什么 |
| 播放与阅读 | `play` | 播放器行为、平台登录（B站 / 抖音各一个顶层条目，其余选项在条目的展开区里）、PDF 与阅读器 |
| 转录与环境 | `asr` | 字幕、本地 Whisper、转录依赖与环境体检 |
| （已并入「播放与阅读 → 抖音登录情况」展开区） | `fav`→`play` | 登录 / 同步 / 收藏夹加速都在「B站登录情况 / 抖音登录情况」条目的展开区里 |
| 模型 API | `api` | 模型路由、Base URL / Key、模型选择 |
| 支持与反馈 | `help` | 使用习惯统计（反馈入口已移到「转录与环境 → 环境体检」） |

**放不进任何一个？** 先考虑它是不是某个现有分区的子项（用 `sub()` 分组即可）。
**确实独立才新增分区**，且必须同步 `SECTION_ALIAS`（见 §9.8）。

**第二步：选构件。** 设置页里有四个现成 helper，直接用，**不要自己拼 DOM**：

```js
// 文本
text("note", "收件箱目录", "inboxFolder", "贴链接生成的笔记存进这个目录", "Clippings");
// 开关
toggle("play", "打开笔记时自动打开播放器", "autoOpenPlayerOnNote", "说明文字");
// 固定选项下拉
selectSetting("asr", "Whisper 模型", "asrModel", "说明", WHISPER_MODELS);
// 模型下拉（带刷新按钮）
modelSetting("note", "深度笔记模型", "noteModel", "留空用「对话模型」");
// 复杂控件 → 原生 Setting
new Setting(sec("play")).setName("PDF 打开方式")
  .setDesc("说明文字")
  .addDropdown((d) => d.addOption("a", "A").setValue(s.x).onChange(async (v) => {
    s.x = v; await this.plugin.saveSettings();
  }));
```

**第三步：写描述文案。** 这是最容易偷懒但最影响体验的地方：

- `setDesc()` 说**这个设置改变什么行为**，不要重复 `setName()`。
- 有默认值就写出来（「默认 15」「留空 = 跟随收藏笔记目录」）。
- 有副作用要写清（「会弹出同步窗口」「太短容易触发风控」）。
- 涉及多步操作（安装依赖、下载模型）用按钮 + 状态回填，别让用户猜。

**第四步：自检。**

- [ ] 分区选对了，且没有和已有项重复（**搜一下字段名，确认没有第二个控件写同一个 setting**）
- [ ] 需要时用 `sub(分区id, "子标题", "一句话说明")` 分组，别让一个分区平铺十几项
- [ ] `onChange` 里调了 `this.plugin.saveSettings()`
- [ ] 新字段在 `DEFAULT_SETTINGS` 里有默认值
- [ ] 依赖异步状态（探测结果、登录态）的描述用 `Promise.resolve(...).then()` 回填

> ⚠️ **重复设置项是真实踩过的坑**：曾有两个控件写同一个 `pdfEmbedded` 字段
> （一个开关、一个下拉），改一个另一个不刷新。**新增前务必搜字段名。**

### 9.2 新增一个按钮 / 图标按钮

```js
// 带文字 + 图标
const b = vnsButton(parent, "生成笔记", "", "file-plus");
b.addEventListener("click", fn);

// 纯图标（安静按钮）
const b = parent.createEl("button", { cls: "clickable-icon" });
setCtlIcon(b, "refresh-cw");
b.setAttribute("aria-label", "刷新");
b.addEventListener("click", fn);
```

**必查：**

- [ ] 图标名验证过存在（§3.3）
- [ ] 纯图标按钮有 `aria-label` 或 `title`
- [ ] **新容器加进「按钮统一」白名单**（§3.1）—— 最容易漏
- [ ] 异步操作：`setDisabled(true)` + `finally` 里复位（§3.10）
- [ ] 窄窗下会不会把同行按钮挤出去

### 9.3 新增一个视图 / 面板

1. **挂在 `.vns-root` 下**（能蹭到统一的按钮 / 焦点环 / 减少动效规则）。
2. 背景用 `--background-primary`，靠 1px `--vns-border` 与相邻区域分隔——
   **不要用 `--background-secondary`**，那是侧栏色。
3. 滚动区只设一个（`flex: 1; overflow: auto`），其余 `flex-shrink: 0`。
4. 宽度不写死，用 `min-width: 0` + `flex` 防溢出。
5. 样式在 `styles.css` 里**新开一节**，注释写清「用途 / 依赖的原生类 / 覆盖了什么」。
6. 验收时**必须看窄窗**——新面板是最容易在 720px 塌版的地方。

### 9.4 新增一个弹窗

```js
class MyModal extends Modal {
  onOpen() {
    this.modalEl.addClass("vns-my-modal");        // 1. 挂类
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "标题" });
    // 2. 表单行用 Setting
    new Setting(contentEl).setName("选项").addToggle(...);
    // 3. 底部按钮行：主按钮放最后
    const actions = contentEl.createDiv({ cls: "vns-login-actions" });
    actions.createEl("button", { text: "取消" }).onclick = () => this.close();
    actions.createEl("button", { cls: "mod-cta", text: "确定" }).onclick = () => {...};
  }
}
```

**必查：**

- [ ] `modalEl` 挂了 `.vns-xxx-modal` 类，宽度用 `width: min(Npx, 92vw)`
- [ ] **加进「按钮统一」白名单**（§3.1）—— 否则 `mod-cta` 是强调色实心，和全站不一致
- [ ] **加进「减少动效」白名单**（§3.13）
- [ ] 关闭时清理定时器 / 子进程 / 事件监听
- [ ] 长内容给 `max-height` + `overflow: auto`，别让弹窗超出屏幕

### 9.5 新增一个卡片 / 列表行

**卡片优先复用 `.vns-fav-card` 那一套**（§3.6），只覆盖差异：

```css
/* 新卡片：复用 + 覆盖，不要另起一套 */
.vns-my-grid .vns-fav-thumb { aspect-ratio: 4 / 3; }
.vns-my-grid .vns-fav-card { height: 100%; }
```

**列表行**参考 `.vns-ts-row`：悬停 `--background-modifier-hover`，
时间 / 数字用 `tabular-nums`，长文本 `text-overflow: ellipsis`。

**必查：**

- [ ] 悬停 / 选中 / 禁用三种状态都有
- [ ] 图片有 `aspect-ratio` + `object-fit: cover`，不拉伸
- [ ] 长标题截断（`-webkit-line-clamp` 或 `ellipsis`），不撑破卡片
- [ ] 卡片可点击时用 `<button>` 或加 `tabindex` + `:focus-visible`（§3.11）

### 9.6 新增一个图标

1. 想一个语义贴切的名字（`folder-open` 而不是 `folder`）。
2. **用 §3.3 的脚本验证这个名字在当前 Obsidian 里存在**。
3. 调用 `setCtlIcon(el, name)`——**不要**自己塞 `<svg>`，也**不要**用 emoji。
4. 图标尺寸交给 `--icon-size`（父级或自身设），不要写死 `width` / `height`。

### 9.7 新增一个 token

先过 §2.3 的三问。确认要加后：

1. 加到 `styles.css` 第 0 节 `body {}` 块，按现有分组归类。
2. 写一行注释：用途 + 映射到哪个 Obsidian 变量。
3. **必须映射到 Obsidian 变量**（或给 fallback），不要写死值。
4. 用 `var(--vns-xxx)` 引用，**不要**在具体规则里就地定义。

### 9.8 新增一个设置分区（尽量别做）

**先试 `sub()` 分组**——现有 6 个分区 + 15 个子标题，绝大多数需求都能装进去。
确实需要新分区时：

1. `SECTIONS` 数组加一项 `[id, "中文名", "lucide-icon"]`。
2. 图标名验证存在（§3.3）。
3. **同步 `SECTION_ALIAS`**——旧 id 到新 id 的映射表，`openSettingsTo()` 靠它兼容。
4. 分区内容超过 6 项就加 `sub()` 子标题。
5. 如果新分区里有**非 `.setting-item` 的自定义块**（卡片、面板），
   **必须**在 `applyFilter()` 里一起处理，否则搜索时会出现"标题悬着、底下一条没有"的空组。
6. 检查所有 `openSettingsTo("旧id")` 调用点。

### 9.9 改已有功能的 UI

1. **先截图看现状**（§11），别凭想象改。
2. 找到对应的 `styles.css` 章节和 `src/main.js` 构造点（§8 索引）。
3. 改完**对比截图**，确认没有连带影响（共享 class 的其他界面）。
4. 特别小心**共享类**：`.vns-fav-card` 被抖音和 B站两个界面用，
   改它会同时影响两边——要么两处都验收，要么用父级限定（`.vns-bili-grid .vns-fav-card`）。

### 9.10 常见反模式（都是真实踩过的坑）

| 反模式 | 后果 | 正确做法 |
| --- | --- | --- |
| 新容器里的按钮没进白名单 | 字体不对、文字变黑、`mod-cta` 变成强调色实心 | 加进「按钮统一」三处白名单（§3.1） |
| 新弹窗没进减少动效白名单 | 用户开了"减少动效"它还在动 | 加进第 17 节（§3.13） |
| 两个控件写同一个 setting 字段 | 改一个另一个不刷新 | 新增前搜字段名（§9.1） |
| 只写一个类名覆盖原生元素 | 被 `app.css` 压住，样式不生效 | 带元素名或父级（§6） |
| 媒体查询里降级规则优先级不够 | 窄窗样式不生效 | 媒体查询不提高优先级，仍要比（§6 案例 3） |
| token 挪回 `:root` | 整套 `--vns-*` 失效，边框/强调色/字号全丢 | 永远留在 `body`（§2.1） |
| 图标名写错 | 静默回退成 `•` 或 emoji | 用脚本验证存在（§3.3） |
| 异步按钮失败后不复位 | 一次失败后按钮永久灰掉 | `finally` 里 `setDisabled(false)`（§3.10） |
| 用 emoji 当图标 | 字形风格与全站不统一 | `setCtlIcon`（§3.3） |
| 自己发明 `z-index: 999` | 层级关系失控 | 用 `--vns-z-*` 四档（§3.12） |
| 新增分区没同步 `SECTION_ALIAS` | `openSettingsTo()` 旧 id 失效 | 同步映射表（§9.8） |
| 改完只 build 不 test | 测试里的类名 / 分区 id 断言会红 | `npm run build && npm test` |

---

## 10. 提交前自检清单

**Token 与颜色**
- [ ] **没有把 token 块挪回 `:root`**（§2.1）
- [ ] 新增的裸色值只出现在**内容画布 / 视频叠加层**（§3.9）
- [ ] 新 token 加在 `body {}` 块里，且映射到 Obsidian 变量（§9.7）

**组件**
- [ ] 没有新增 `!important`
- [ ] 没有新增 emoji 图标；图标名验证过存在
- [ ] 覆盖 `button` / `input` / `select` / `svg` 时选择器带了元素名或父级，或用了原生 `clickable-icon`
- [ ] **新容器 / 新弹窗加进了「按钮统一」白名单**（§3.1）
- [ ] **新弹窗 / 新浮层加进了「减少动效」白名单**（§3.13）
- [ ] 主按钮没有被改成 accent 实心（§12）
- [ ] 层级用的是 `--vns-z-*` 四档

**功能完整性**
- [ ] 加载 / 空 / 错误 / 禁用四种状态都做了（§3.10）
- [ ] 异步按钮在 `finally` 里复位
- [ ] 纯图标按钮有 `aria-label` 或 `title`；可聚焦元素有 `:focus-visible`
- [ ] 新设置项没有和已有项写同一个字段（§9.1）
- [ ] 新分区同步了 `SECTION_ALIAS`；自定义块在 `applyFilter()` 里被处理

**验证**
- [ ] `npm run build` 通过、`npm test` 全绿（130 + 15）
- [ ] 深色 / 浅色两套主题都截图看过（§11）
- [ ] 窄窗（720px）不塌版、不隐藏功能
- [ ] 改共享类时，两处界面都验收了

---

## 11. 验收方式（不装插件也能看）

插件 UI 依赖 Obsidian 的变量与原生类，直接打开 `styles.css` 看不出效果。推荐搭一个临时预览台：

1. 从本机 Obsidian 安装目录取出官方样式：`D:\obsidian\resources\obsidian.asar` → `app.css`
   （asar = 4 字节头 + JSON 头 + 文件体，用 Node 按偏移解出即可）。
2. 写一个临时 `preview.html`，`link` 引入 `app.css` + 插件 `styles.css`，`body` 上加 `theme-dark` / `theme-light`。
3. 把要验收的 DOM **照 `src/main.js` 里的类名手写一遍**（工具栏 / 舞台 / 控制条 / 操作条 / 概要 / 菜单 / 卡片 / 弹窗）。
4. 图标用内联 `<svg class="svg-icon">` 模拟 `setCtlIcon`。
5. 浏览器截图，深浅各看一遍。

**设置页 / 收藏界面不用手写 DOM**——可以真实渲染：

- 把 `src/main.js` 拷到预览目录，用 `new Function(...)` 抽出 `VnsSettingTab` 类，
  配一套 Obsidian API 桩（`PluginSettingTab` / `Setting` / `Notice` / `setIcon` / `createDiv` 等），
  再调 `display()` 渲染。仓库里 `tests/settings-render.cjs` 就是这套桩，可直接参考。
- 窄窗用注入样式模拟（浏览器窗口改不了尺寸）：
  `?narrow=1` 时往 `<head>` 插一份与 `@media (max-width: 720px)` 等价的规则。
  ⚠️ **注入的规则也要带对优先级前缀**，否则和真实媒体查询表现不一致（§6 案例 3）。

**预览台注意事项**

- 浏览器会缓存 `styles.css`，改完要加 `?v=时间戳` 强制刷新。
- 截图里出现的绿色箭头是**鼠标指针**，不是 UI 元素，别当成 bug 修。
- 预览文件属于临时产物，**不要提交进仓库**。
- 最后仍要 `node deploy.mjs` → Obsidian 里 `Ctrl+R` 做真实环境复核。

---

## 12. 既定决策备忘（不要"顺手优化"掉）

| 决策 | 出处 | 说明 |
| --- | --- | --- |
| **token 声明在 `body` 而不是 `:root`** | `styles.css` §0 | 见 §2.1 警告框，改回去会让整套 token 失效 |
| **主按钮不填强调色** | `styles.css` §3 注释 | 背景与边框与普通按钮完全一致（用户要求「视觉零差异」）；主次靠**字重**区分（主按钮 600，普通 500），不靠颜色 |
| **强调色没有例外** | 第六轮评审 | 用户决定「把例外收回来统一」：PDF 工具条的复制类按钮不再用强调色边框，改字重区分 |
| **设置页不恢复搜索框** | 第六轮评审 | 用户明确「不加回来」；设置项靠分区 + 分组小标题定位，`.vns-set-search*` 样式已删除 |
| 视频舞台 / PDF 页面固定深色 | §3.9 | 内容画布与主题无关 |
| 播放器控件用 lucide 图标 | `setCtlIcon()` | emoji 字形与整体风格不统一；保留 emoji 兜底 |
| 空状态图标用 CSS `::before` 画 | `.vns-empty::before` | 不要改成 JS 塞 svg |
| 选片卡片勾选框自绘 | §13 | 需要压过核心 `input[type=checkbox]` |
| 收藏界面下拉自绘箭头 | §13 | 主题箭头背景图会平铺成一排 |
| 设置页分区标题带图标 | 第八轮评审 | `.vns-set-section-icon`，`aria-hidden`，只做辅助 |
| 设置页单栏（无侧栏导航） | §17 | 用户明确要求去掉左侧导航栏；分区纵向排布，`openSettingsTo()` 改为滚动定位 |
| 平台内容住在设置页，不另开小窗口 | 第九轮 | `VnsHubModal` / `openLoginHub()` / `.vns-hub-*` 已删；顶层只留「B站登录情况」「抖音登录情况」两条概要，其余在 `mountPlatformFold()` 建的展开区里，默认收起 |
| 收藏夹分区并入平台展开区 | 第八轮评审 | 分区只剩一项就并入；`SECTION_ALIAS.fav = "play"` 负责旧跳转 |
| 展开开关键盘可达 | 第八轮评审 | `span[role=button]` + `tabIndex=0` + Enter/空格 + `aria-expanded`，不恢复成不可聚焦的 span |
| 反馈邮件附使用习惯分析 | §17 | mailto 协议带不了附件：正文带模型提炼的建议段，md 文件落盘后在资源管理器定位拖入，全文复制进剪贴板兜底 |
| 减少动效块里的 `!important` | §17 | 无障碍需要，别删 |
| 设置页分区按「用户想做什么」分 | §9.1 | 不按代码模块分；超过 6 项用 `sub()` 分组而不是拆新分区 |
| 工具栏 / 操作条用 `--background-primary` | §4.1 | 与 Obsidian `view-header` 一致，不用侧栏色 |

---

## 13. 合并记录

### 第一轮（v1.1.4，Obsidian 原生风格合并）

**`src/main.js`**
- 新增 `vnsButton()`（图标 + 文字按钮）；工具栏 / 操作条按钮补 Lucide 图标。
- 「清除」改为原生 `.clickable-icon` + `x` 图标。
- B站登录按钮从「绝对定位浮在概要面板右下角」改为**并入操作条最右侧**，加 `log-in` 图标。
- 新增 `showEmpty(text)`，替换 7 处散落的空状态构造。
- 画质菜单加原生 `menu` / `menu-item` 类。
- 标签页标题去掉 `▶ ` 前缀（图标由 `getIcon()` 提供）。

**`styles.css`**
- **修复**：`.vns-ctl-btn` 家族加 `.vns-root` 父级 —— 原来被原生
  `button:not(.clickable-icon)` 压住，视频控制条按钮在黑底上渲染成灰色主题底 + 阴影。
- 画质菜单改用原生 `.menu` 外观（去掉重复的底色 / 边框 / 阴影 / 层级）。
- 补齐缺失样式：`.vns-doc-row`（PDF 退路、视频问答按钮行）。
- 补 `select.vns-fav-filter` 限宽；删除已不再使用的 `.vns-login-inline`。
- 工具栏 / 操作条背景 `--background-secondary` → `--background-primary`。
- 新增 `--vns-canvas-bg` token，PDF 画布不再写死色值。
- 文件头注释从「Linear × Apple」改为「Obsidian 原生」并指向本文件。

### 第二轮（收藏夹头部 + 设置页整理 + token 修复）

**`styles.css`**
- 🔴 **修复 token 全部失效**：token 块选择器 `:root` → `body`（详见 §2.1 的警告框）。
  修复后边框 / 分隔线 / 强调色 / 进度条 / 字号全部恢复跟随主题。
- 收藏夹头部：加 1px 分隔线；新增 `.vns-fav-switch`（平台切换，安静按钮）；
  `.vns-fav-icon-btn` 改为原生 `.clickable-icon` 外观（去掉边框和底色）。
- 设置页：改为两栏（左侧「搜索 + 分区导航」吸顶，右侧内容），
  导航条目用原生 `.vertical-tab-nav-item` + Lucide 图标；≤720px 降级为横向可滚动标签。
- 删除已不再使用的 `.vns-fav-btn-ico`。

**`src/main.js`**
- 抖音 / B站 收藏夹：平台切换按钮从右侧工具区**移到标题旁**，文案改为目标平台名
  （「B站收藏」/「抖音收藏」），样式改为安静按钮。
- 刷新 / 登录图标按钮加原生 `clickable-icon` 类。
- 设置页：`SECTIONS` 增加图标；导航按钮改用 `.vns-set-nav-item` + 图标 + 标题结构；
  新增 `.vns-set-layout` / `.vns-set-side` / `.vns-set-main` 两栏容器；
  「没有匹配」提示改插到内容栏；切换分区时自动把当前项滚动到可见。

**`tests/settings-render.cjs`**
- 夹具补 `setIcon`（设置页导航现在用到模块级的 `setIcon`）。

### 第三轮（设置页分区合并 9 → 6）

分区原则：**按「用户想做什么」分，不按代码模块分**（详见 §9.1）。
一个分区里超过 6 项就用 `sub()` 加子标题分组，不要再拆新分区。

| 分区 | id | 合并来源 | 子标题分组 |
| --- | --- | --- | --- |
| 笔记 | `note` | 原「笔记与目录」+「笔记生成」 | 存放位置 / 生成方式 / 笔记内容 |
| 播放与阅读 | `play` | 原「视频源与播放」+「阅读器」+ basic 里的播放器行为 | 播放器行为 / B站 / 抖音与网页 / PDF 与阅读器 |
| 转录与环境 | `asr` | 原「转录（Whisper）」+「环境体检」 | 字幕与转录 / 本地 Whisper / 转录后校对 / 依赖与模型文件 / 环境体检 |
| 收藏夹 | `fav` | 不变 | 抖音收藏 / B站收藏 |
| 模型 API | `api` | 不变 | — |
| 支持与反馈 | `help` | 原「反馈与支持」+ basic 里的使用习惯统计 | 自查 / 使用习惯统计 |

**为什么这样合**
- 「环境体检」探测的 python / faster-whisper / opencc / 语音模型 / yt-dlp **全是转录依赖**，
  单独占一栏只会让人多跳一次。
- 「阅读器」只有 6 项，且和播放器共用「打开方式」这类语义，并入播放。
- 「笔记与目录」里塞了播放器行为和使用习惯统计，职责错位 —— 各归各位。

**清理掉的重复项**
- 删除 `video` 分区的「PDF 用内置阅读器」开关：它和 `reader` 分区的「PDF 打开方式」下拉
  **写同一个 `pdfEmbedded` 字段**，改一个另一个不刷新。保留下拉（它还会写
  `pdfEmbeddedMigrated`，避免被自动迁移覆盖）。
- 体检面板的「填 Python 路径」原本跳 `asr` 分区，合并后同分区跳转没意义，
  改为 `revealSetting("Python 路径")` 滚动定位 + 短暂高亮。

**兼容性**
`SECTIONS` 上方有 `SECTION_ALIAS` 表，旧 id（`basic` / `gen` / `video` / `reader` / `env`）
仍可用于 `openSettingsTo()`，会被映射到新分区。**新增分区时记得同步这张表。**

**搜索过滤要照顾子标题**
`.vns-set-sub`、`.vns-env`、`.vns-feedback-card` 都不是 `.setting-item`。
`applyFilter()` 里必须一起处理，否则会出现「子标题悬在上面、底下一条都没有」的空组。
判定规则：子标题后面跟着的同组节点里只要还有可见项才显示。

**修掉的窄窗 bug**
窄窗降级规则 `.vns-set-nav-item { width: auto }`（0,1,0）被
`.vns-settings button.vns-set-nav-item { width: 100% }`（0,2,1）压住，
6 个导航项各占满一行只剩第一项可见。媒体查询不提高优先级，
改成带 `.vns-settings button` 前缀后生效（§6 案例 3）。

**`tests/run.cjs`**
- H1 断言里的分区 id `video` → `play`（改分区后必须同步测试）。

### 第四轮（设置页去掉左侧导航栏，改单栏）

用户明确要求：设置页不要左侧那一栏（搜索 + 分区导航）。改动：

- **布局**：`.vns-set-layout` 两栏 grid、`.vns-set-side`（吸顶侧栏）、`.vns-set-nav`
  与 `.vns-set-nav-item` 全部删除。六个分区（`SECTIONS` id 不变）纵向排布，
  分区之间用 `--vns-space-5` 间距分隔；搜索框保留，挪到标题下方通栏。
- **分区切换语义变化**：不再有「当前分区」，搜索时命中的分区保留、未命中的整区隐藏，
  清空搜索恢复全部。`_setSec` 仅用于**滚动定位**：`openSettingsTo()` → `setSection()` →
  `display()` 渲染后 `scrollIntoView(block:"start")` 到目标分区；重渲染回位同理。
- **顺带删除**：`.vns-settings.is-searching`（只为压暗导航存在）、
  窄窗导航降级媒体查询、`.vns-set-nav-item` 的 `:focus-visible` 条目。
- **结构照旧**：`sub()` 子标题、`revealSetting()`、`applyFilter()` 对自定义块
  （`.vns-env` / `.vns-feedback-card` / `.vns-set-sub`）的显隐处理都保留。
- `openSettingsTo()` / `SECTION_ALIAS` / 六个分区 id 完全不动，外部跳转点无需改。

### 第五轮（反馈邮件附使用习惯分析）

用户要求：在邮箱反馈处加一段建议——用内置的「AI 分析使用习惯」功能总结，把生成的 md 文件随邮件发送。改动：

- **`writeHabitNote()` 拆分**：分析文本生成抽为 `buildHabitMd()`（返回 `{ text, target, analysis, rows }`，不落盘），`writeHabitNote()` 与新流程共用，行为不变。
- **新增 `sendFeedbackWithHabits(mail)`**：无统计数据时提示中止；否则 `buildHabitMd()` → 落盘 → 从 `analysis` 里抠「改进建议」一节（遇下一节标题/空行止，≤8 行，失败退回 top 统计概括）→ mailto 正文 = 建议段 + 简要统计 + 文件路径说明；`electron.shell.showItemInFolder()` 在资源管理器里定位 md，全文复制进剪贴板兜底。mailto 协议本身带不了附件，文件由用户拖入。
- **反馈卡**：新增按钮「写邮件（附使用习惯分析）」（生成中禁用防重复点击）；tip 补一句引导文案。
- `HABIT_LABELS` 新增 `"habit-feedback": "写反馈邮件（附使用习惯）"`，让这次操作也进统计。
- 无新样式；`.vns-feedback-actions` 容器照旧。

### 第六轮（UI 评审修复：P0/P1/P2 + lint:ui 守卫）

对插件做了一次双代理 UI 评审（设计评审 + 渲染取证），用户决定：全部修复、强调色例外收回统一、设置页不恢复搜索框、加守卫。改动：

**P0（功能性问题）**
- **收藏墙 `chipsEl` 崩溃**：筛选合并成单个下拉后 `renderGrid()` 仍在读已删除的 `this.chipsEl.children`，每次重绘抛错，后面的缓存落盘与状态刷新被跳过。删除该循环与三个置空字段。
- **播放器状态行可见**：`setStatus()` 原只 `console.debug`，102 处调用的结果用户看不到。改为写入概要面板下方的 `.vns-player-status`（`role=status`，空内容不占高度）。
- **播放器提示条可键盘操作**：`showPlayerMsg` 的 `div` 补 `role=button`、`tabIndex`、Enter/空格触发。
- **音量轨键盘 / 触屏**：`makeVolTrack` 改 Pointer Events（鼠标、触屏、触控笔统一），补 `role=slider`、`aria-valuemin/max/now/text`，方向键 ±5、Home/End。
- **设置说明不再被删**：删除 `KEEP_DESC` + `stripDescs()`（它按关键词整块删掉 50+ 条说明，含登录态、路径这类信息）。
- **设置分组有小标题**：`sub(id, title, desc)` 原丢弃 `title`/`desc`；现渲染 `h4.vns-set-group-title` 与 `p.vns-set-group-desc`。

**P1（可达性 / 防错 / 层级）**
- 键盘可达：章节/时间戳行与「打开笔记」改成真按钮；PDF 目录与搜索结果行是 `button.vns-pdf-side-row`；收藏卡片的封面与标题 `role=button` + Enter/空格；焦点环从「7 项白名单」改为**兜底规则**（`.vns-root/.vns-settings/.vns-fav-view/… :focus-visible`），新控件不必登记。
- 时间戳弹窗：严格解析（`90 / 1:30 / 1:02:03`），非法输入就地报错不再静默变成 0:00；新增「取消」。
- 收藏墙：点封面/标题只播放，生成笔记只走按钮；批量生成的失败明细从 12 秒 Notice 改为底部清单 `.vns-fav-fail`（每条标题 + 原因，「重试失败项」一键重跑）。
- 「我的收藏」入口不再 60ms 后自动跳走；筛选无结果的空状态写明怎么回到有内容的状态；概要面板空状态给出确定动作。
- 画质菜单左右都不出视口；文案里的旧分区名「视频源与播放」统一为「播放与阅读」；点赞/评论图标对读屏隐藏。
- 层级：主按钮靠**字重**（600）与普通按钮（500）区分；PDF 工具条的复制类按钮不再用强调色边框（强调色例外收回统一）；PDF 工具条按「翻页缩放 / 复制 OCR / 搜索目录」用竖线分组并允许换行。

**P2（对比度 / 尺寸 / 清理）**
- 承载信息的小字从 `--text-faint`（深色主题 2.9:1）提到 `--text-muted`（5.85:1）；时间戳文字改为强调色混 25% 正文色（原纯强调色 4.0:1）。
- 控制条按钮统一 30px；提示词框与模型下拉在 720px 以下改 100% 宽（原写死 460px / 240px，420 视口溢出）。
- 删除死样式（设置页搜索框）与死 token（`--vns-control-h-s`、`--vns-accent-hover`、`--vns-accent-glow`）；补声明 `--vns-space-6`。
- 去掉概要面板整块入场动画；空状态浮动动画尊重「减少动态效果」。

**守卫**：新增 `scripts/lint-ui.cjs` 与 `npm run lint:ui`（已接进 `npm test`），规则见 §0。

**未处理（记录在案）**：阅读模式 `.vns-reader .vns-reader-body *` 的 `!important`（用于隔离 Obsidian 主题，改动风险高，lint 以选择器白名单放行，待单独重构）；`this.display()` 整页重画丢滚动位置（已在第八轮用 `captureScroll()/restoreScroll()` 处理）；欢迎弹窗只弹一次与阅读模式隐藏 webview 提示条属有意设计。

### 第七轮（笔记存放位置统一收到「收件箱目录」展开区）

用户要求：展开区改成上下结构（收件箱行在左上角、其余目录贴在其下），并把其它选项里涉及「笔记存哪儿」的设置也移过来。改动：

- **展开区脱离行内**：原 `inboxRow.createEl("div", { cls: "vns-env-fold" })` 把展开区建在 `.setting-item` 内部，被 Obsidian 的 `.setting-item{display:flex}` 拉到行的右侧（左右并排）；`insertAfter(inboxFold, inboxRow)` 拿行自身当参照节点，在真实 DOM 里抛错被 `try/catch` 吞掉。现改为 `noteGroup.createEl("div", { cls: "vns-env-fold vns-inbox-fold" })`，再用 `inboxRow.insertAdjacentElement("afterend", inboxFold)`（带 `insertAfter` / `insertBefore` 兜底）放到收件箱行**之后**、与它同级。环境体检里同名 `.vns-env-fold`（`insertAdjacentElement("afterend", foldEl)`）不受影响。
- **样式**：新增 `.vns-settings .vns-inbox-fold{padding:0;border-top:…}`、`.vns-settings .vns-inbox-fold .setting-item{padding:7px 14px}`、`.vns-settings .vns-inbox-fold + .setting-item{border-top:…}`；补 `.vns-settings .setting-item.is-open .vns-env-fold-btn{transform:rotate(180deg)}`（原先只对 `.vns-env-row.is-open` 生效，设置页箭头不转）。
- **目录统一**：全插件 9 个「笔记存哪儿」的设置现在都在这个展开区里——`inboxFolder`（行本身）、`canvasFolder` / `ocrFolder` / `bookFolder` / `clipperTags`（原有）、`favFolder` / `biliFavFolder` / `favAttachFolder` / `favCacheDir`（从收藏夹分区与「B站与抖音」窗口搬来，各自带清空兜底与缓存索引重读，用原生 `Setting` 保留逻辑）、`habitNote`（从「支持与反馈」搬来）。
- **搬家后的空位**：收藏夹分区只剩「收藏夹加速（缓存 + 预取）」一个开关，「B站与抖音」窗口不再有目录项，两处 `sub()` 描述都写明目录在哪。
- **自检加一条**：新增设置项时搜字段名，确认没有第二个控件写同一个 setting（本轮就是靠这条发现 `biliFavFolder` 在窗口里还有一份）。

### 第八轮（设置页十项打磨：可达性、分区合并、分隔线、滚动位置）

用户先看了一版 13 条优化建议，选定按 1 → 3 → 2 → 7 8 9 10 11 12 13 的顺序做（4 已修改徽标、5 恢复默认、6 展开区分组线索不做）。

- **展开开关键盘可达（1/7）**：「收件箱目录」行的折叠箭头从不可聚焦的 `span` 改成 `role=button` + `tabIndex=0` + Enter/空格触发 + `aria-expanded` / `aria-label` 随状态切换，并加文字「更多目录」与行数徽标；放在输入框左侧，输入框仍贴右，与展开区各行对齐。环境体检的折叠箭头同样处理。
- **分区标题带图标（3）**：`SECTIONS` 里一直声明了 lucide 图标名但渲染时没用；现标题 = 图标（`aria-hidden`）+ h3 + 数量徽标。
- **收藏夹分区并入平台窗口（2）**：`SECTIONS` 删掉 `fav`，加速开关迁入 `buildLoginHub()` 末尾第三组；`SECTION_ALIAS.fav = "play"` 让旧的 `openSettingsTo("fav")` 仍然可用。设置页分区从 6 个变成 5 个。
- **组说明与行说明区分（8）**：`.vns-set-group-desc` 提到正文字重与正文色，并与下方第一行留出一档间距，不再和 `.setting-item-description` 撞脸。
- **目录输入框最小宽度（9）**：目录行 `input[type="text"]` 给 `min-width: 220px`，窄窗（≤720px）归零。
- **清空使用习惯两步确认（10）**：第一次点击变「再点一次确认」，3 秒内再点才清空，超时自动恢复。
- **分隔线改画在下边（11）**：`.setting-item` 由 `+ .setting-item{border-top}` 改为 `border-bottom`，组内最后一条可见行（`:not(:has(~ .setting-item:not(.is-off)))`）不画；展开区同样处理，收起/展开不漏线、不双线。
- **重画保留滚动位置（12）**：`VnsSettingTab` 新增 `captureScroll()` / `restoreScroll()` 类方法与 `_rendered` / `_jump` 标记，`display()` 重画后把滚动位置写回（外部跳转 `openSettingsTo` 走 `_jump`，仍然定位到目标分区）。`hide()` 重置 `_rendered`。
- **胶囊样式统一（13）**：`.vns-set-version` 与 `.vns-set-section-count` 合用一条描边胶囊规则。
- **守卫与测试**：`scripts/lint-ui.cjs` R8 的匹配范围从 `createDiv` 扩到 `createDiv|createSpan`；`tests/run.cjs` 的「分区标题无图标」断言按新决策改成「带 lucide 图标 + 数量徽标」。

### 第九轮（平台小窗口整体迁入设置页）

用户要求把「平台（B站 / 抖音）→ 管理」小窗口的内容全部迁入设置页：顶层只显示「B站登录情况」「抖音登录情况」两个条目（只展示登录状态概要），其余选项放进各自条目的展开区（默认收起），并删除小窗口入口与死代码。

- **删除**：`class VnsHubModal`、`openLoginHub()`、`buildLoginHub()`、`loginSummary()`，以及 styles.css 里整组 `.vns-hub-modal / .vns-hub-title / .vns-hub-lead / .vns-hub-body / .vns-hub …` 规则。全仓已无 `vns-hub` 引用。
- **新增**：`biliLoginSummary()` / `douyinLoginSummary()` 两个概要；`mountPlatformFold(rowEl, groupEl, secId, btnCtl, label, onToggle)` 统一造展开区（`div.vns-env-fold.vns-platform-fold`、`dataset.sec`、放在条目行正后方、默认 `display:none`），开关沿用收件箱展开区那套可聚焦写法（`role=button` + `tabIndex=0` + Enter/空格 + `aria-expanded`）。
- **归属**：B站展开区 4 行（账号 / 播放 / 原生播放器 / 收藏夹）；抖音展开区 9 行（Cookie / 同步模式 / 轻量转录 / 每次条数 / 翻页间隔 / 自动同步 / 定时间隔 / 立即同步 / 收藏夹加速）。同步类参数在代码里都是抖音收藏同步用的，收藏夹加速是收藏墙通用加速，所以都归抖音展开区；没有归属不明的项。
- **跳转**：体检面板「B站登录」、B站收藏夹窗口的登录按钮仍调 `openSettingsTo("play")`，现在会滚到该分区并自动展开 B站条目（`_jumpOpenBili`）；离开设置页后展开区回到默认收起。
- **样式**：小窗口时代的按钮字体统一（`--font-interface` + `--font-medium`）、说明 `text-wrap: pretty`、数字输入框 `width: 120px` 三条规范改挂到 `.vns-platform-fold` 上，放在 styles.css 末尾。
- **测试**：`tests/settings-render.cjs` 的桩元素补了 `cls` / `parentElement` / `attrs`，断言改为「两条顶层条目无按钮、两个展开区与条目同卡、13 行落在各自展开区、默认收起、开关可聚焦、`VnsHubModal` / `openLoginHub` 已删」。

### 第十轮（展开区一律收到卡片末尾，「更多设置」去掉计数徽标）

用户提了两条：① 设置里凡是涉及展开区的选项，全部放到它所属卡片的最下面；②「更多设置」后面不要用数字说明藏了几项。

- **统一收尾**：`display()` 末尾新增 `liftFoldsToBottom()`——整页画完后再按原顺序把三类折叠相关元素挪到各自 `.vns-set-group` 卡片末尾：行内带折叠开关的行（收件箱目录 / B站登录情况 / 抖音登录情况）、紧跟其后的 `.vns-env-fold` 展开区、`<details class="vns-set-fold">` 折叠块。只动 DOM 顺序，不动构建顺序：行的控件、`dataset.sec`、`sec(id)` 的挂载路由都没变，所以展开区里的行仍然落在展开区里。
- **为什么不在构建时排**：卡片内容是一路 `sub()` 追加出来的（同一个分区共用一张卡，`sub()` 还会把 `mount` 指向折叠体），中途插队要改几十处调用顺序；末尾一次性重排一处就够，且组内已有「整块已在末尾就不动 DOM」的判断，重画不会产生多余的重排与滚动抖动。
- **计数徽标**：`mountPlatformFold()` 不再创建 `.vns-inbox-fold-count`，随之删掉 `countFold()` 与两处调用；随后「收件箱目录」的 `9` 也按用户要求去掉（`inboxCount.setText()` 与整条 `.vns-inbox-fold-count` 样式一并删除）。现在「更多目录」「更多设置」后面都不带数字，开关 = 箭头 + 文字。
- **开关只剩箭头（1.8.14 追加）**：文字「更多目录 / 更多设置」也删了（`vns-inbox-fold-label` span 不再创建），开关就一枚 `chevron-down`；语义放 `aria-label`（「展开更多目录 / 收起更多目录」「展开更多设置 / 收起更多设置」），键盘可达与展开旋转逻辑不变。`<details>` 折叠块的 summary 标题（模型备选、其他选项…）保留——那些是名字，不是「更多」占位。
- **「连接细节」折叠块删掉（1.8.14 追加）**：里面只有 `magpieBaseUrl` 一项，折叠等于多一次点击。`sub("api", "连接细节", "", { fold: true })` 与随后的 `sub("api", "", "")` 都去掉，`text("api", "magpie 地址", …)` 直接摆在「使用 magpie 路由」下面；`allFolds` 从 10 个减到 9 个。判断标准：**折叠块里至少两项才折叠**，只有一项的摆明面上。
- **归属规则不变**：`mountPlatformFold()` 造的展开区仍是条目行的兄弟节点（紧跟其后），行内 `flex` 不会把展开区拉到右边；`setOpen` 的 `is-open` / `aria-expanded` / 箭头旋转逻辑未改。
- **测试**：`tests/settings-render.cjs` 增加一条源码断言「展开区统一收到卡片末尾（liftFoldsToBottom）」，并要求它排在 `this._rendered = true` 之前，防止以后有人在末尾插入新 DOM 把它挤到前面。
- **删掉「显示高级选项」总开关（1.8.14）**：它只做一件事——`foldEl.open = advOn()` 把所有 `<details>` 预展开；用户判断「用户自己点击展开就可以了」，于是删掉整块 `Setting`、`ADV_KEY` / `advOn()` 与 `.vns-adv-master` 死类（该 class 从来没有 CSS 规则），`foldEl.open` 固定为 `false`。`tests/run.cjs` 的 R33 改成反向守卫：全仓不得再出现 `ADV_KEY` / `advOn(` / `setName("显示高级选项")`。
### 第十一轮（1.9.3：B 站选集 + 分集字幕 + 笔记原地更新）

用户要求把 PR #1 里真正缺的三块自己实现完整（第 4 块「内容目录归组」放弃）。两处先说清取舍，再动手：

- **字幕放哪**：`.vns/subs/<bvid>[-pN].vtt` —— 与 `panels/` 用同一个 `linkCacheKey`（第 1 集沿用 `bvid`，第 2 集起带 `-pN`），所以「一集一份」是白送的；单独目录是因为 `panels/` 全是 JSON 且有按 `.json` 的清理逻辑，vtt 混进去会互相碍事。字幕另有 300 份的 LRU 清理。
- **Canvas 怎么复用**：**在同一张 `…-拆解.canvas` 上更新**，而不是「新建但不改 note 链接」。理由：旧做法每次 `uniquePath` 会造 `…-拆解 1.canvas`，note 里的 `[[…]]` 还指着第一份，用户的节点散在多个白板里——「保留用户在画布上的东西」只有在同一个文件上更新才成立。插件节点 id 统一 `vns-auto-` 前缀，合并时只换这些；插件一列整体挪到用户节点左侧（`min(user.x) - 420`），避免叠在一起。

实现要点：

- **分集**：`biliPageList()` 走 `x/player/pagelist?bvid=`，30 分钟内存缓存；`resolveBiliStream()` 的 cid 改为「按 `link.page` 从 pagelist 取」，第 2 集起取不到就直接报错，绝不回退成 P1（以前 `view` 接口的 `data.cid` 永远是第 1 集，`?p=2` 被静默丢掉）。`canonicalUrl` 把 `p=1` 归一化掉，`p≥2` 保留。
- **一集一篇笔记**：`pageScopedTitle()` 给第 2 集起补 `P{n}`；`panelKey`、字幕文件名、笔记索引都按 (bvid, p) 分开。
- **字幕**：`fetchTranscript()` 抓到平台字幕后 `saveSubtitleVtt()` 落盘；播放器 `syncSubtitleTrack()` 用 `getResourcePath` 挂 `<track kind="subtitles">`，`toggleSubtitles()` 负责开关与「没有就抓一次」。
- **写笔记统一入口**：`writeAutoNote(link, meta, md, opts)`——`dedupe` 默认开（已有就打开并提示），`force` 走 `mergeAutoRegion()` 只替换 `<!-- vns:auto:start/end -->` 区段、`backupNote()` 先备份到 `.vns/backup/<时间戳>/`（留最近 20 批）。批量收藏夹（`opts.folder` / `from: "bili-fav"`）显式 `dedupe: false`，行为完全不变。
- **旧笔记没有标记**：`mergeAutoRegion()` 走 `insert`——在 frontmatter 之后插入新块，原正文整段留在下方，并提示用户。不猜哪段是插件写的，避免误删手写内容。
- **坑：`link.pages` 有两个来源**。`fetchMeta()` 会把 `meta.pages`（给笔记用的「1. xxx」字符串数组）通过 `Object.assign(link, meta)` 写进链接对象，而分集列表需要的是 `{page, cid, part}` 对象。播放器一律以 `biliPageList()` 的结果为准（30 分钟缓存），`resolveBiliStream()` 向外也只透传对象数组——否则选集下拉会渲染成 `Pundefined`。
- **生成笔记按钮**：有笔记时变「重新生成笔记」（`updateNoteBtn()`），点下去就是 `force` 路径；纯函数与写盘行为都在 `tests/behavior.cjs`（假 vault 真跑：重复导入不建第二个文件、force 后手写段落仍在、备份里有旧版本）。

### 第十二轮（1.9.4 全功能测试修出来的问题）

- **`vnsNotice` 没注入子系统模块**：`visual.js` / `asr.js` 是 `require` 进来的独立模块，只能拿到 `SUBSYS_TOOLS` 里的东西；`vnsNotice` 漏了，于是「读画面文字 / 字幕转写 / 画面文字笔记」跑到第一条通知就 `ReferenceError`。判定标准：**子模块里任何自由引用的入口函数都必须进 `SUBSYS_TOOLS`**，测试 R39 守这一条。
- **插件目录是相对路径**：`manifest.dir` = `.obsidian/plugins/xxx`，直接喂 `fs` 会按进程 cwd 解析 → `pdfjs.pack` 找不到 → 退回 npm 镜像 → PDF 卡死。统一走 `pluginAbsDir()`。
- **本地 PDF 不走网络**：`/local` 代理是跨源读取（pdf.js 用 fetch/XHR），会被浏览器拦成 Failed to fetch；改成直接读字节交给 pdf.js（≤80MB），代理同时补 `Access-Control-Allow-Origin`。
- **CSP 只放行 `img-src app: data:`**：远程封面（douyinpic 等）必然被拦。没有本地缓存时不要标 `is-broken`，而是先建空 `<img>` 登记到 `_coverImgs`，`prefetchCovers()` 落盘后原地换图。
- **收藏墙计数文案**：新增 `favCountLabel(count, total)`——`total` 可能小于已显示条数（跨收藏夹缓存 / 接口口径不同），倒挂时按已知条数算，绝不出现「已显示 3 条缓存 / 共 2 条」。
 命令行、含 `site-packages`/`.dll` 的行，只留最后一句人话，全噪声时给兜底文案。
- **收藏笔记的自动区段 / 重新生成**：`buildFavNote()` 正文也包 `<!-- vns:auto -->`；`importFavItem()` 与 `biliFavNote()` 都走 `writeAutoNote({ dedupe: true, force })`，并把 URL→路径 交给 `rememberNote`（否则下一次 `lookupNote` 找不到，又会 `uniquePath` 出一份 `(2)`）。卡片上已生成的条目多一个「重新生成」（force），批量仍按原来的 done 索引跳过。
- **换平台控件残留**：`mountNativePlayer()` 开头统一复位 `partsSelect / subBtn / biliParts`。

### 第十三轮（1.9.5：冒烟 / 依赖注入检查 / 依赖自检 / 文档事实块）

起因：1.9.4 一天里挖出 7 个 bug，其中两个是「整块功能全废」（画面笔记 `ReferenceError`、PDF 阅读器找不到 `pdfjs.pack`），而 372 条契约测试全绿——说明防线建在了「源码里有没有这段字符串」上。这一轮全部补在「证明它能用」：

- **headless 冒烟 `tests/smoke.cjs`（进 npm test）**：加载真实产物后检查关键方法在原型上、三个子系统 mixin 都挂上、`SUBSYS_TOOLS` 注入的名字真的存在、纯函数接线、`pdfjs.pack` 能解出 200+ 文件且含 `pdf.min.mjs` / `pdf.worker.min.mjs` / `pdf_viewer.css`。以后再出现「少注入一个函数」「引擎包路径错」会直接红灯。
- **真机冒烟 `tools/smoke-cdp.cjs`（npm run smoke:real）**：Obsidian 带 `--remote-debugging-port` 启动后，验证插件加载、PDF 引擎解包+`getDocument`、依赖自检 PDF 行、设置页渲染（5 分区 / ≥40 行 / 无「高级选项」）、收藏墙能开、期间没有 vns 异常。注意：收藏面板会开在「当前活动窗口」，所以要先 `app.setting.close()` 再开，否则会落到设置 popout 里。
- **子系统依赖静态检查 `scripts/check-subsys.cjs`**：剥掉注释/字符串后找「裸函数调用」（前面不是点号），排除模块内声明、形参、从 `h` 解构、`require` 的名字，剩下的若「入口/其它模块里确实定义过」却没进 `SUBSYS_TOOLS`，就是漏注入。带 `--self-test`（故意漏一个必须被抓到、带 `this` 的调用不能误报）。**它当场抓到了 `douyin-page.js` 少注入 `setCtlIcon`——webview 播放控件一进来就会 ReferenceError。**
- **契约瘦身原则**：源码正则只守「结构性约束」（例如「全仓只有 vnsNotice 里还直接 new Notice」），纯函数行为一律进 `tests/behavior.cjs` 真调用。本轮把 `biliPartLabel`（分集下拉标签）从播放器里抽成纯函数并补测试，`tsLink / seekUrl / embedFor` 也补了真调用；删掉 1 条已被行为测试覆盖的正则断言。
- **依赖自检与引导**：环境体检的 `pdfjs` 行以前恒为绿（写死「已内嵌进 main.js」），现在真查 `pluginAbsDir()/pdfjs.pack` 与 `pdfjs/.ready`；新增 `checkDependencies()`、`_maybeSelfCheckDeps()`（启动后 3 天一次、静默，缺件时给「设置 → 转录与环境 → 环境体检与安装」这一步）、命令「检查依赖与环境」、以及 `repairPdfjs()`（删掉解开的 `pdfjs/` 按包重解，环境面板里是「修复引擎」按钮）。
- **README 事实块**：`tools/gen-readme-facts.mjs` 从 `manifest.json` 与构建产物算版本 / 必需分发体积 / 完整体积 / 设置项数 / 命令数 / 测试套件数，写进 `<!-- vns:facts:start/end -->`；`npm test` 用 `--check` 守漂移，`npm run facts` 更新。以前 README 里「视觉模型」「3.7 MB 内嵌 pdf.js」这类错就是这样漂出来的。

### 第十三轮补充（1.9.6：行为测试扩容）

用户指出「行为测试仍少于契约测试」。这一轮不删结构性约束，只做两件事：**把已经被正则守着的关键函数改成真调用**（纯函数 + 类方法，用 `tests/harness.cjs` 的 `makeInstance` + 假 vault 真落盘），**再删掉因此重复的正则断言**。

- 新增真调用：mergeLines（合并规则与短句例外）、hashString（稳定性/差异）、headingOf（符号清洗与截断）、glossaryTerms（分隔/过滤/去重/封顶）、correctTranscriptTerms（≥4 字容忍一处错字）、parseVtt（真实 VTT 文本）、scoreMaterialBlock（正文块 > 广告块）、collapseRepeats（空行分隔且 >20 字才折叠）、frontmatterEnd、buildNote（frontmatter + 自动区段 + 模板小节 + 平台标签）、buildFavNote、makeCanvas（复用 + 用户节点保留）、progressKey / panelKey / subtitleVttPath / favNoteDir、coverUrlFor、favNum / favTitle / favCategoryDir / favCoverUrl / hasLlm / douyinCookieInfo。
- 比例：行为 69 → 88，契约 372 → 370。**没有为了凑比例删有效断言**——删掉的 5 条都是「同一事实已被行为测试真跑覆盖」的存在性/取值正则，保留的是 wiring 与结构性约束。
- 守卫：tests/smoke.cjs 断言「行为测试 ≥ 85 条」，防止回退。
- 判定标准补一条：**源码正则只守「接线与不可运行时断言的结构」，凡是能真调用的（纯函数、假 vault 可覆盖的类方法）必须进 behavior.cjs**。

### 第十三轮补充二（1.9.7：视图层纯逻辑抽取）

用户要求「继续做视图层可测化，但不要动已经调好的 UI」。做法：**只把纯逻辑从视图方法里搬出来，DOM 结构与文案一行不动**。

- `50-gallery.visibleItems()` → `filterFavItems(items, { query, filter, sort, index })`：搜索、已生成/未生成、视频/图文、点赞/时长排序，逐字搬运；视图方法只剩一行调用。
- `70-player-favs.loadSummaryPanel()` 的旧笔记兜底解析 → `pickNoteSection` / `parseStampRows` / `panelDataFromNote`：保留原有优先级（`## 时间戳` → 引用块逐字稿 → `## 要点`），章节仍单独给。
- 契约迁移：`favCategoryDir`、`parseVtt`、`douyinTitleFromDesc` 的真调用已在 behavior，删除 6 条重复契约断言；补 `biliQualityLabel`。
- 验证方式：全量测试 + 真机冒烟（设置页 5 分区、收藏墙能开、PDF 引擎、无异常）；**用户可见的 UI 未变**。
- 经验：抽视图逻辑时先确认「测试能否覆盖原语义」（例：callout 里的时间戳行必须带列表符号，`> - [mm:ss] x`，裸 `> [mm:ss] x` 本来就不被解析）。

### 第十三轮补充三（1.9.8：播放器状态机 + 设置迁移）

继续按「只抽逻辑、不动 UI」推进视图层：

- 播放器：`progressLabel` / `progressPercent` / `clockLabel` / `seekPercent` / `qualityItemText` 从 `paintProgress / renderProgress / showQualityMenu` 里抽出，输出逐字一致（行为测试断言具体字符串）。
- 设置：`DEFAULT_SETTINGS` 与 `migrateSettingsSchema` 暴露给测试；用假 `loadData` 真跑 `loadSettings()`，验证 biliNative 迁移、废弃键清理、旧目录名归一、pdfEmbedded 迁移与落盘。这替代了 3 条「源码里有这行字符串」的契约断言。
- 边界修复：`progressLabel(p, 0)` 原来把 0 当「没传」，回退到 `Date.now()`，会显示「已用 499215:46:22」；改用 `Number.isFinite` 判断。这类 bug 只有真调用才抓得到，正是这一系列迁移的意义。

### 第十三轮补充四（1.9.9：播放器控制 + 断言棘轮）

- 播放器：`PLAY_RATES` / `nextPlayRate` / `rateText` / `clampVolume` / `clampSeek` / `muteIconName` 从 `cycleRate / applyRate / setVolume / seek` 抽出，输出逐字一致。
- 数据侧：`pickDouyinMedia`（占位片过滤 + m3u8/mp4/CDN 优先级 + routerPlay 兜底）、`budgetMaterial` 策略、`favNoteDir` 父目录规则，从「源码里有没有这段字符串」升级为真调用断言。
- 棘轮守卫：`tests/smoke.cjs` 现在同时守「行为测试 ≥ 95」与「纯源码字符串断言 ≤ 176（基线，只许降）」。每轮把可运行的行为迁走后，把预算数字继续下调。
- 判断依据：纯源码断言里剩下的大多是 wiring（谁调谁）、UI 文案与不可运行时断言的安全/结构约束；这些留作 smoke + lint 的角色，不再当作「覆盖」。
