# 开发笔记

[README](../README.md) 面向使用者；这里记的是改这个插件时需要知道的东西：Zotero 的两套主题接口、偏好面板的加载机制、以及几个踩过的坑。大部分是从 Zotero 实际加载出来的源码和行为里读出来的，不是从文档。

## 为什么需要插件

Zotero 有两个互不相干的主题界面，行为完全不一样：

|  | 阅读器 | 界面（书库 / 侧栏） |
|---|---|---|
| 官方扩展点 | **有** —— 主题里的 `+` | 没有 |
| 改完要重启吗 | 不用，热生效 | 手改的话要 |
| 接口规模 | 4 个字段 | 约 24 个 `--material-*` / `--fill-*` 变量 |

阅读器那套是真接口：一套主题就是 `{id, label, background, foreground, invertImages?}`，存在 `Zotero.SyncedSettings` 的 `readerCustomThemes` 下，选中的那套记在 `reader.lightTheme` / `reader.darkTheme` 偏好里。但它没有**目录**——每加一套就多一个色块，那个小弹窗一行三个。37 套 × 2 共 74 项，按一行三个会排成 25 行。

所以插件占住两个槽位，选中家族时改写它们。Zotero 原生的主题列表里始终只有你选的那一套（`青瓷·浅` / `青瓷·深`），37 套则放在工具菜单里。

界面那套没有扩展点，插件做的事和 `userChrome.css` 一样——注入样式表——只是改成**author 层、热更新**，在应用内部完成，而不是 user 层、改完重启。

## 阅读器接口

- **`Zotero.Prefs.get/set` 默认会加 `extensions.zotero.` 前缀**，除非传 `global=true`（`xpcom/prefs.js`：`pref = global ? pref : PREF_BRANCH + pref`）。本插件的偏好都在 `extensions.yaobian.*` 下，所以一律走 `ybGet`/`ybSet`。搞错了是静默失败：v0.1/0.2 把家族偏好写深了一层却照样能用，因为读写两侧用的是同一个错键。`migratePhantomFamilyPref()` 负责清理一次。
- 主题存在 `Zotero.SyncedSettings`（不是偏好）里，所以**会同步到你的 Zotero 账号**；而「当前选中哪一套」是个偏好。
- 直接写 `reader.lightTheme` **到不了已经打开的阅读器**——只有 `customThemes` 上有 SyncedSettings 观察者。这就是 `pushToOpenReaders()` 里要显式调 `internalReader.setLightTheme()` 的原因。
- `internalReader.setCustomThemes()` 需要 `cloneInto(..., reader._iframeWindow)`——阅读器跑在独立的 iframe compartment 里。
- `Zotero.Prefs.set(name || false)` 是为什么没设过的主题偏好读回来是**字符串** `"false"` 而不是布尔值。
- 主窗口的样式表作用域写成 `#main-window` 而不是 `:root`：Zotero 会把主窗口的 `<style>` 复制进子文档，而 `#main-window` 匹配不到阅读器的 `<html>`。

## 第二个 chrome 窗口：设置

**设置不是主窗口的一部分，是第二个顶层 chrome 窗口**，有自己的 document（`preferences.xhtml`）和自己的根 id —— `#zotero-prefs`，不是 `#main-window`。所以一个只作用于主窗口的主题会把它留在 Zotero 的原始配色上，包括插件自己所在的那个面板。它需要自己的一份样式表，对着 `#zotero-prefs` 写。

那份样式表是**不透明**的，即使开着壁纸。半透明只有在背后有图的时候才像毛玻璃，而 `backdrop-filter` 只在单个窗口内采样——主窗口的壁纸从另一个顶层窗口里够不着。让设置窗口变透明只会露出桌面。菜单同理。

**在 chrome 窗口上 `location.reload()` 会换掉它的 global**，挂在 window 对象上的监听器和标记属性随之消失。Zotero 自己会重载设置窗口——`PreferencePanes.register()` 最后一行是 `_refreshPreferences()`——这就是 `startup()` 期间写进去的 `<style>` 转眼不见的原因。唯一能活过这次重载的通知（用一个探针把 `domwindowopened`、`chrome-document-global-created`、`document-loaded`、`xul-window-registered`、`xul-window-visible` 和 `nsIWindowMediator` 的三个回调全试了一遍，只有一个触发）：

```
chrome-document-global-created -> chrome://zotero/content/preferences/preferences.xhtml
```

`domwindowopened` **不会**触发：toplevel 被复用了，只有 global 是新的。

## 偏好面板（`Zotero.PreferencePanes`）

以下全部读自 `chrome/content/zotero/preferences/preferences.js` 的 `_loadPane` / `_initImportedNodesPostInsert`，不是文档：

- `src` 是一个 XHTML **片段**，由 `MozXULElement.parseXULToFragment` 解析。默认命名空间是 XUL，HTML 标签要加 `html:` 前缀。
- **只有 `[oncommand]` 属性会被转成真正的监听器。** 其它 `on*` 属性都是死的标记。所以 `initPane()` 自己挂监听器，不依赖标记里的 `onchange`/`oninput`。
- 唯一会触发的是片段根元素上的 `load`，带 `event.waitUntil` 供异步初始化。这就是根元素上有 `onload` 的原因。
- **不要传 `scripts`。** 面板脚本跑在一个 prototype 是 window 的 `Cu.Sandbox` 里，在那里声明的全局对标记里的内联处理器（编译在 *window* 作用域）不可见。通过 `Zotero.Yaobian` 中转可以绕开——它由 bootstrap.js 设置，而 bootstrap.js 能写真正的 `Zotero`。
- **不要给 int 偏好用 `preference="..."`。** Zotero 的加载器用 `Zotero.Prefs.set(key, value, true)` 绑它，而 `Prefs.set` 按**已有**的偏好类型分派（`xpcom/prefs.js`）：一个 int 偏好拿到 menulist 或 input 传来的字符串会抛错。`browser.theme.toolbar-theme` 和本插件的透明度都是 int，所以面板里先 `Number()`，再走和菜单一样的 apply 函数。
- `menulist` 的条目必须放在 **`menupopup` 子元素**里。直接把 `menuitem` 挂在 menulist 上会把它们全部内联渲染并溢出控件——看起来像样式 bug，其实是结构问题。（范本是 `preferences_export.js` 里的 `buildQuickCopyFormatDropDown`。）
- **`<scale>` 已经不存在了**——应用自己的 `omni.ja` 里既没有 `scale {}` 规则也没有 `MozXULScaleElement`，Zotero 自带面板里一个滑块都没有。透明度控件是 `html:input type="range"`。
- `register()` 传固定 `id` 是热重载不堆叠侧栏条目的原因：重载会再跑一次 startup，而 Zotero 的 shutdown 观察者在这条路径上不触发，不先 `unregister()` 的话每次重载都会多生一个 `plugin-pane-<random>-<pluginID>`。
- 不写 `label`/`image` 会让 Zotero 回退到清单里的插件名和图标——这就是面板侧栏图标是 `icons/icon-48.png` 的原因。

## 接管 Zotero 的偏好与交还

主题插件改的不只是自己的东西。除 `extensions.yaobian.*`，它还写三项**属于 Zotero** 的偏好，而 Zotero 在插件没了之后照样照它们渲染：`extensions.zotero.reader.lightTheme`、`extensions.zotero.reader.darkTheme`（`applyFamily()` 写，指向两个固定主题 id）和 `browser.theme.toolbar-theme`（`applyScheme()` 写，2 跟随系统 / 1 浅 / 0 深）。这就是 issue #1：禁用、卸载之后阅读器还是窑变的配色，而且界面上没有任何入口能改回去。

现在的做法是**写之前先记原值**：`prefSnapshot()` 把原值存成 `"none"`（原本没有用户值）或 `"<类型>:<值>"` 到 `extensions.yaobian.saved.*`，`rememberPref()` 只在记录为空时写（**先记先赢** —— 从记下到交还之间看到的都是我们的值，每次 apply 都重记就等于把窑变归档成用户原选择），`restorePref()` 按记录的**类型**还回去。类型必须记：两个阅读器主题是 string，`browser.theme.toolbar-theme` 是 int，拿 `getStringPref` 读 int 会抛。这三个 `saved.*` 偏好**故意不在 `prefs.js` 里声明**：声明了默认值，`Zotero.Prefs.get()` 就永远不是 `undefined`，"从没记过"这个状态就没了。

交还发生在三处，都走 `revertZoteroPrefs()`：

- `shutdown()` 且 `reason` 是 **4（禁用）** 或 **6（卸载）**。退出（2）和升级（7）不动 —— 下一次启动还是我们，交还再接管只会闪一下。
- `restoreOriginalColors()`：菜单和面板里的「恢复 Zotero 原始配色」。它清掉家族偏好，`applyChrome()` 于是撤掉样式表和壁纸层，再 `revertZoteroPrefs()`。
- `uninstall(data, reason)`：只在 `reason === 6`（真正的卸载）时执行，是第二次机会，另外清掉 `extensions.yaobian.*`（用 `getChildList`），下一次安装不该继承上一次的家族和壁纸。AddonManager 在升级/降级时同样会把 `uninstall` 回调的 reason 传成 7/8；0.4.2 的无条件实现会把用户升级前的家族、深浅、壁纸与交还快照一并抹成默认值，这是 0.5.0 开发时在真机升级中复现到的问题。现在 7/8 直接返回，由 `shutdown()` 的不交还路径保留所有偏好，`tests/restore.test.mjs` 也覆盖了 7/8 后状态原样。正在运行的旧版回调不能被新包替换：首次从旧版升到 0.5.0 仍然执行旧回调，之后的升级/降级才由新守卫保护。

**顺序是偏好先、条目后。** `SyncedSettings` 里的 `readerCustomThemes` 一旦少了 `custom-yaobian-light` / `custom-yaobian-dark`，Zotero 自己会把指向它们的 `reader.lightTheme` / `reader.darkTheme` 清掉（`reader.js` 的 `onSaveCustomThemes`）。先删条目，刚还回去的用户原选择会被这一下正好盖掉。删条目由 `dropOwnedThemes()` 单独做，不能复用 `pushToOpenReaders()` —— 它最后会无条件把我们的 id 重新选上。

**`shutdown()` 里不能 await。** `SyncedSettings.set()` 是异步的，但写库语句在第一个 `await` 之前就排进 Zotero 的数据库队列，所以删条目照样落库，可能丢的只是 `_cache` 更新和 Notifier 广播。因此**用户看得见的偏好还原必须同步做完**，不能指望那一段；`dropOwnedThemes()` 也就按 fire-and-forget 写。

从 0.4.1 升上来的人没有快照，而 `reader.lightTheme` / `darkTheme` 正指着我们两个 id。`startup()` 里的 `adoptLegacyPrefs()` 认这种情况：按 `prefSnapshot()` 把它们记成 `"none"`，`toolbar-theme` 也一并记 `"none"`（那里分不清 1 是用户自己选的还是我们写的，但跟两个 id 一起出现就按我们的算）。这样第一次启动就具备交还能力，不必等用户点一次面板。

禁用时还会置 `extensions.yaobian.reapply = true`，把当时选的深/浅记进 `reapply-scheme`；`startup()` 末尾看到标记就重新 `applyFamily()` 和 `applyScheme()`。没有这个标记的话，要么重启后配色丢了，要么每次启动都 apply —— 那会覆盖掉用户在交还之后自己手选的阅读器主题。

`shutdown()` 清理窗口用的是 `chromeWindows()` 而不是 `Zotero.getMainWindows()`：设置窗口（`#zotero-prefs`）里也有我们贴的样式表，只清主窗口的话，禁用之后它还是窑变的颜色。

## 高对比度：第 37 套，本仓库手写

`src/gen_themes.py` 有两种输入。`load_families()` 先从上游 VS Code 主题目录投影出原来的 36 套，再把 `AUTHORED_FAMILIES` 接在后面。后者只存在于 Zotero 插件里，不依赖上游是否新增主题；第 37 套「高对比度」（id `gao-dui-bi`）就在这里。`src/themes.js` 仍是生成物，不要手改；`NOTICE.md` 里只把前 36 套归给上游的色板来源。

必需角色仍是十项：`background`、`foreground`、`side`、`tab`、`surface`、`ink2`、`ink3`、`line`、`accent`、`select`。手写家族还可选填六个角色字段，缺省时保持投影家族的推导，不产出额外覆盖：

| 可选字段 | 对应的 CSS 变量 | 缺省值 |
|---|---|---|
| `onAccent` | `--yb-on-accent`，并覆盖 Zotero 的 `--color-accent-text`、`--accent-white`、`--color-focus-outer-border` | 不产出 |
| `azure` | `--yb-azure` | `color-mix(in srgb, accent 70%, background)` |
| `quaternary` / `quinary` | `--yb-quaternary` / `--yb-quinary` | 前景色分别混入底色 16% / 9% |
| `onSelect` | `--yb-on-select`，选中行的文字前景（原生图标仍由 Zotero 自己绘制） | `foreground` |
| `stripe` | `--yb-stripe`，再映射给 Zotero 的 `--material-stripe` | 前景色混入底色 4% |

高对比度只覆盖这些值来消除灰阶的歧义：深色 `#000000` 底、`#FFFFFF` 正文；浅色 `#FFFFFF` 底、`#000000` 正文。次级和三级文字在深色分别是 `#E6E6E6` / `#CCCCCC`，在浅色是 `#1F1F1F` / `#3D3D3D`，四级填充 `#757575` 在两种底上都约 4.6:1，五级填充在深色为 `#666666`、浅色为 `#8A8A8A`，既与底可辨，也能承载对比足够的文字。`stripe` 直接等于背景色，所以书库行保持统一的纯底，不回到 Zotero 默认的灰色斑马纹。

**选中为什么用实心底，又为什么和强调色分开。** 投影家族的 `select` 是带 alpha 的釉色，选中后底下仍是家族纸色；这套则取实心底，因为半透明色与纸色叠合后，白字或白图标的余量会被吃掉。浅色选中的实心底取强调色 `#0033B3` 深蓝；深色的强调色 `#FFD60A` 亮琥珀仍然负责文字、焦点和默认按钮等强调填充。`onAccent` 分别为 `#FFFFFF`（浅色）/ `#000000`（深色），也就是深色琥珀上用黑字，不能沿用 Zotero 默认的「强调色上永远写白字」：需要同时覆盖 `--accent-white`（名字叫 white，实际是强调色上的前景）和 `--color-accent-text`。焦点外框改由强调色画，避免原来的白色/黑色外框在纯黑或纯白底上消失。只有手写了 `onAccent` 的家族会多出这几项，其它 36 套和未设该字段的家族不变。

深色的**选中底色不跟强调色相同**，由 `select` 单独给 `#005EA6`，选中行的前景由 `onSelect` 给 `#FFFFFF`。原因是 Zotero 11 在选中且聚焦的文献行与集合行上自己会切到白色的原生图标；若照旧用亮琥珀作底，即使把文字改成黑色，白图标仍然几乎不可见。深蓝 `#005EA6` 上白字与白图标约 6.66:1，和纯黑纸面约 3.15:1，选中范围仍看得出来。最初候选 `#005B9F` 的精确比值是 2.997:1，略低于 3:1 的选中边界门槛，已换色。浅色 `select` 仍是 `#0033B3`、`onSelect` 白，约 9.9:1。`onSelect` 缺省为 `foreground`，普通家族保留半透明釉色选中与各自主文字色；高对比度显式指定 `onAccent`、`onSelect`、`azure`、`quaternary`、`quinary`、`stripe`，深色的 `azure` 与强调色同为琥珀。

这些是**指定前景/背景对的 WCAG 相对亮度比**，不是对整个界面所有像素的认证：高对比度下主文在纸底上为 21:1，次级与三级文字均 ≥7:1；强调填充上的文字约 14.9:1（深色琥珀配黑字）/ 9.9:1（浅色深蓝配白字）；实心选中行的白字与白图标约 6.66:1（深色 `#005EA6`）/ 9.88:1（浅色 `#0033B3`），选中底与纸面的边界分别约 3.15:1 / 9.88:1。壁纸与不透明度会叠上图片和半透明表面，不在这些数值的保证范围内。`tests/high-contrast.test.mjs` 对角色值、派生变量、两种模式生成的 CSS、选中前景与底色做了数值与字符串断言，也检查生成的样式没有覆盖原生图标（0.6.1 起先精确剔除标题栏兼容胶囊自己的规则，再检查其余样式）；改色板时先把目标写进测试。

## Zotero 11：虚拟列表的前景、斑马纹与原生图标

`src/manifest.json` 与 `updates.json` 的兼容范围是 `strict_min_version: "7.0"`、`strict_max_version: "11.*"`；0.5.0 在本机实测的 Zotero 版本是 **11.0**（此前版本曾在 10.0.8 上验证）。Zotero 11 的主界面仍是 Gecko chrome，插件的 `--yb-*` 到 `--material-*` / `--fill-*` 变量映射照常注入，但实际控件有三处不会只靠原有映射自动正确：

- **根文字色。** Zotero 的根元素 `color` 不跟 `--fill-primary` 走，实测 11.0 的深色窗口继承到的是近白 `rgb(251,251,254)`，而不是我们给高对比度的 `#FFFFFF`。`paletteBlock()` 在 selector 根块里加 `color: var(--yb-ink) !important`；`--yb-ink` 仍由深浅两套调色板决定，普通家族用它自己的主文字色。
- **斑马纹。** 虚拟列表奇数行用 `--material-stripe`，原来没有映射，深色高对比度下露出 Zotero 默认的 `#292929`，纯黑纸面被切成灰条。现在映射到 `--yb-stripe`：投影家族默认是前景 4% 混入底色，保持轻微区分；高对比度显式指定 `stripe` 等于背景，奇偶行同色。
- **选中行前景。** Zotero 的虚拟列表对选中、聚焦与 `:not(:focus-within)` 有多条规则；只把背景改成 `--yb-select` 时，开发中高对比度深色实测出现亮琥珀 `rgb(255,214,10)` 底上的白字，仍不达标。现在 `#zotero-items-tree` 与 `#zotero-collections-tree` 的 `.selected` 同时 `!important` 覆盖 `background-color: var(--yb-select)` 和 `color: var(--yb-on-select)`。普通家族的 `onSelect` 缺省是 `foreground`，保留原来的半透明釉色及对应的主文字色；高对比度用实心底，浅色是深蓝 `#0033B3` 配白字，深色则由 `select` 单独给深蓝 `#005EA6`、`onSelect` 给白。深色的亮琥珀 `#FFD60A` 只做强调/按钮/焦点色，不兼任选中底，这样 Zotero 自带的白色选中图标和文字都能看清；选中前景因此不能沿用 `onAccent` 的黑色，两者是有意分开的。

**教训：原生图标保持 Zotero 自己的绘制，不要重涂，更不能把 `white/` 资源当遮罩。** Zotero 11 的原生文献类型图标不是单层图：例如 `item-type/16` 下的 `dark`、`light` 资源本身就是白轮廓加彩色细节的多级透明叠加。Zotero 的样式用多层 `background: image-set(...)` 为每行同时声明亮、暗、选中等图层，再由状态规则选择显示哪一层；集合侧栏的静态图标同理，选中且聚焦的行会自己切到 `white/` 版本。插件只需要决定行的底色和文字色，白色图标出现在选中的深蓝底上就适合阅读。

0.5.0 的开发预览曾走过一条错路：直接给原来的 `background-color` 上墨，会盖住这些彩色多色图标，于是又把 `item-type/16/white/*.svg` 和 `collection-tree/16/white/*.svg` 当作 alpha mask，写了 `nativeIconCSS()`、`YB_TYPE_ICONS`（51 个文献类型）、`YB_COLLECTION_ICONS`（15 个静态集合图标），并清掉原生 `background-image` 后加 `mask` / `-webkit-mask` 与 `--yb-icon`。在运行中的 Zotero 11.0 上，这些元素的 computed `maskImage` 确实指向了正确的 `white/` URL，图标资源也能单独解码，但真实书库每一行的图标却变成了实心小色块——把原生多层 `image-set` 背景清掉后，遮罩没有呈现轮廓，反而把底层填色整个露了出来。这是普通家族也会中招的回归，由用户截图发现。**该方案已整体删除，不留开关、不留降级分支**：样式表不写 `.icon-item-type`、`.icon-css`、`--yb-icon`，也不给原生图标设 `mask`、`background-image`、`color`、`fill` 或 `stroke`。普通家族与高对比度都保留 Zotero 自己的彩色／白色状态图层。0.6.1 的唯一例外是下方标题栏兼容胶囊：它只给自己的 `::before` 显式写 `mask: none` 和自有的实心 SVG，完全不选原生图标；壁纸原有规则仍可对玻璃表面设置 `background-image: none`。

删除后真机复核（Zotero 11.0）读取到的是原生图层而非遮罩：青瓷浅色的选中行，`.icon-item-type` 的 `background-image` 是包含 `item-type/16/light/journal-article.svg` 与 `item-type/16/white/journal-article.svg` 等层的 `image-set`，普通行是 `note.svg` 的原生多层，集合图标是 `collection-tree/16/library.svg` 的 light/white/dark 层；`backgroundColor` 为全透明，`maskImage` 和 `webkitMaskImage` 都是 `none`，插件样式里无任何图标选择器或 mask。高对比度浅／深色与普通青瓷切回后均如此。

`tests/high-contrast.test.mjs` 现在用负向回归守住这条边界：对多个 Zotero 版本（11.0、10.0.8、7.0、空）、普通与高对比度、有／无壁纸生成的 `chromeCSS`，先确认包含当前家族的 `toggleButtonCSS(family)` 并原样剔除，再把剩余规则作为原生图标守卫的对象：不得含 `item-type/16`、`collection-tree/16`、`data-item-type`、`.icon-item-type`、`.icon-css`、非 `none` 的 mask 或 `--yb-icon`；无壁纸的剩余规则不得出现 `background-image`，有壁纸时只允许显式的 `background-image: none !important` 重置。同时保留对原生图标之外的修复断言：根 `color`、斑马纹变量、选中行的背景与前景。真机验收既读 Gecko 计算出的根色、行底色／文字色，也要读原生图标的 `backgroundColor`、`backgroundImage` 与 `maskImage`，不能只凭自己生成的 CSS 字符串或某个遮罩属性存在就判定视觉正确。

## Zotero Style 的标题栏深浅按钮：0.6.1 的兼容胶囊

**是谁在黑块里。** 用户看到的不是 Zotero 的原生红 Z 图标，而是第三方插件 Zotero Style（`zoterostyle@polygon.org`，实测 6.1.14）加在 `#zotero-title-bar` 里的 `button#dark-light-button`，位于 `.tab-bar-inner-container` 第一项、「我的文库」固定标签左边。它的 `data-scheme` 表示点击后将切到的目标：浅色时为 `dark`、提示「切换到深色」，深色时为 `light`、提示「切换到浅色」。原生 `.titlebar-icon` 仍是 `chrome://zotero/skin/z.svg` 的红 Z，不受影响。

**根因是第三方掩模没有呈现轮廓，不是窑变的配色。** 该插件给 `#dark-light-button::before` 设了 18×18 的 `background: currentcolor`，再用 `mask: url(icons/dark.svg)`（亮色态是 `light.svg`）想抠出月牙／太阳。在 Zotero 11.0 的 Gecko 上，计算样式里 `mask-image` 仍指向正确的资源 URL，资源也可取得；但真实窗口的 18×18 像素全部被填成一种前景色，没有任何线条，外形只剩整块实心色。青瓷下它是 `--fill-secondary` 的暗绿 `#5F736D`；在真机临时禁用 `#yaobian-chrome` 后仍是一整块 Zotero 默认前景色 `rgba(0,0,0,.55)`，恢复样式后重现。因此没有用改调色板、把颜色调浅或隐藏按钮来掩盖问题。

**0.6.1 的做法（只做外观兼容，不接管点击）。** `toggleButtonCSS(family)` 由 `chromeCSS()` 追加在主窗口样式末尾，设置页的 `prefsCSS()` 不含它；所有选择器都限定在 `#main-window #dark-light-button` 及其伪类／伪元素上。不改第三方插件包或 CSS，不改按钮的 `data-scheme`、`title`、`aria-label`，也不另加监听器：点击、切换主题和原有键盘行为仍走 Zotero Style 自己的逻辑。

- **不再用 mask 画图标。** 按钮 `::before` 显式 `mask: none`、`-webkit-mask: none`，改用 `buttonIcon()` 生成的两枚自包含实心 SVG（data URI 直接写确定的墨色，不依赖 `currentColor` 或外部资源）：`data-scheme="dark"`（将切到深色）显示月牙，`[data-scheme="light"]`（将切回浅色）显示太阳。`::after` 同步写「深色」／「浅色」，而不是只靠图标让人猜。月牙是闭合实心路径，太阳是实心圆加八条圆头光芒；图标与动作文字用同一个墨色。
- **底色与墨色成对取。** 胶囊底色固定用当前家族的不透明 `--yb-accent`（壁纸时也不透底），文字和图标用 `buttonInk(role)`：显式 `onAccent` 对强调底达到 4.5:1 就优先用它；否则从 `foreground`／`background` 中选对强调底达标且对比最高者；都达不到时按相对亮度阈值回退纯黑或纯白；畸色输入也返回合法的墨色。亮暗两态各自把 ink、月牙、太阳写入 `--yb-dl-ink`、`--yb-dl-moon`、`--yb-dl-sun`，暗态只在 `@media (prefers-color-scheme: dark)` 覆盖这三个变量。青瓷两态都是强调色 `#7BA898` 配深墨 `#2C3635`（约 4.68:1），不是白字；高对比度浅色是 `#0033B3` 深蓝底白字（9.88:1），深色是 `#FFD60A` 琥珀底黑字（14.88:1）。
- **形状与状态。** 圆角 `999px`、高 28px、左右内边距 10px、图标与文字间距 5px、600 字重 12px 单行文字，`inline-flex` 把图标和标签放在同一基线中心；宽度随文案自适应，仍嵌在原来的标题栏位置，不改红 Z、「我的文库」标签或工具栏。悬停保持原来的底色与墨色（避免换色破坏算好的对比度），只加同色半透明光环和轻微阴影；按下回落 1px 并加内阴影；`:focus-visible` 用对标题栏可见的家族 `--yb-ink` 画 2px 外环、偏移 2px，而不是可能和深色标题栏融在一起的按钮内部墨色；`prefers-reduced-motion: reduce` 时取消过渡。

**测试与真机证据。** `tests/titlebar-toggle.test.mjs` 新增 9 项，以独立 WCAG 函数复算全 37 套家族两种模式的按钮配色（最弱是阳皮纸浅色 `#FFFFFF` on `#A3682C`，4.59:1），并验算作用域、布局、两态图标与文案的对应、内嵌 SVG 的自包含性与墨色、自定义主题的优先／回退／兜底、各种伪类状态和主窗接线；`tests/high-contrast.test.mjs` 同步精确放行该块，仍守其余原生图标。全套 74 项通过。真机在 Zotero 11.0（隔离的合成演示库）装上第三方 Zotero Style 6.1.14 和现成候选包后检查：青瓷浅色是淡青标题栏上的青绿胶囊、深墨月牙和「深色」，深色是深青标题栏上同色胶囊、深墨太阳和「浅色」，均目视清楚；高对比度浅／深同样可辨。真实调用 `btn.click()` 时高对比度从浅色 `scheme=1`（蓝底月牙「深色」）切到深色 `scheme=0`（琥珀底黑墨太阳「浅色」），根背景同步变黑，再次点击回到浅色；青瓷也实际从深色切回浅色。键盘以 `focusVisible` 聚焦青瓷深色按钮时，外环实测为标题栏墨色 `rgb(230,239,236)`、实线 2px、偏移 2px，失焦后消失，底色文字不变。悬停与按下的几何效果由专项 CSS 断言覆盖，没有伪称真机鼠标实测；原生剪贴板、文献数据或第三方插件包均未为这项测试改动。

## AI 配色（MCP）：本机接口、纯引擎与单一渲染器

0.6.0 新增的功能拆成三块，边界是刻意收窄的：

| 文件 | 职责 | 不碰什么 |
|---|---|---|
| `src/custom-themes.js` | 纯函数配色/存储状态引擎：色值和默认推导、WCAG 报告、主题创建/更新/回退/删除、应用历史、库的解析与序列化 | 不碰 DOM、Zotero、文件、网络 |
| `src/mcp.js` | 纯 MCP JSON-RPC：协议版本、十个工具及 schema、结果封装 | 不知道 Zotero，也不知道主题存在哪 |
| `src/bootstrap.js` | 文件读写、串行队列、HTTP 端点与鉴权、把工具调用接到引擎和原渲染路径、菜单/设置面板桥 | 不自写第二套换色逻辑 |

`startup()` 在同一个 scope 里先载入 `themes.js`，再载入两个新模块，把引擎放到 `Yaobian.customEngine` / `Yaobian.mcpEngine`，内建 `Yaobian.themes` 仍只有 37 套。当前家族统一走 `ybFamilyById()`：先找内建，再找已保存的自定义主题并用 `toFamily()` 变成同样形状的 `{id,name,nameEn,light,dark}`。所以 `palette()`、`paletteBlock()`、`chromeCSS()`、`prefsCSS()`、壁纸和阅读器同步都不需要知道颜色来自内建还是自定义。保存的主题没有应用前不会进入界面，也不会主动预览。

### 同一套渲染，不在 MCP 里另写换色

- 自定义家族的 `applyFamily(id, { recordHistory })` 仍写阅读器的两个自有槽位、把 `family` 偏好设为 id、刷新 chrome 与设置窗口的样式、同步打开着的阅读器，并重建菜单标签。更新或回退的若是当前主题，先由引擎得到新状态并成功落盘，再调用这条路径整体热刷新；改名也走同一路径，早期只在 `applyFamily()` 里 `syncMenu()` 会只改勾选而不改标签，现在还会 `ybRefreshFamilyViews()` 重建菜单和下拉框。
- 非当前主题的更新、回退、创建、删除只重建菜单/面板，不调用 `applyFamily()`，所以不会借机切换用户当前配色。
- 每次应用前把「原家族 id + 当时深浅偏好」压入应用历史。手动菜单/面板切换由 `applyFamily()` 默认记录；MCP 的 `apply_theme` 自己先记录并落盘再传 `recordHistory:false`，避免重复；启动重放与修改当前主题自身的刷新也不得伪造一次切换。`restore_previous_theme` 弹出记录再按其中的 `scheme` 恢复；空家族 id 表示窑变接管前的状态，走原 `restoreOriginalColors()`。
- `apply_theme` 只会改主题与深浅，不改壁纸开关或路径；返回时带壁纸警告，不自动关壁纸。工具输出和实际界面都由当前 `family`/`scheme` 偏好解析，不以客户端缓存为准。
- 设置面板通过 `Zotero.Yaobian` 的 `mcpStatus`、`setMcpEnabled`、`resetMcpToken`、`copyMcpAddress`、`copyMcpToken`、`deleteCustomTheme` 调用 bootstrap；面板脚本仍不直接碰模块内部。公开对象不返回令牌明文，令牌只用于本机复制按钮。`copyMcpToken()` 只返回布尔值。

### 主题库：文件、内存与失败顺序

库是 `Zotero.DataDirectory.dir` 下的 `yaobian-themes.json`，不在 `extensions.yaobian.*` 偏好里，也不在 `SyncedSettings` 里。schema 为 1，顶层只有 `themes` 和 `applications`。上限来自引擎的 `LIMITS`：主题 30、名称 48 个码点、每个主题的旧修订快照 20、应用历史 20、MCP 请求 131072 字节。

每个自定义主题存 `id`（`custom-` 加 12 位小写 hex，由 6 个随机字节生成）、显示用的 `name`、创建/更新时间、从 1 开始单调增加的 `revision`、用户实际提交的 `light`/`dark` 角色字段，以及 `history` 里旧版本的快照。没有显式给出的可选角色不写进库，读和校验时才按有效值推导。库文件是普通带缩进的 UTF-8 JSON，便于人工备份和排错；它不包含令牌。

- **首次不写文件。** 没有库文件时内存是空库并标记就绪；只有第一次成功创建主题才写入文件。
- **先写盘，再换内存与屏幕。** `ybPersistCustomState(next)` 把引擎序列化的下一状态写到同目录的随机 `.tmp`（`IOUtils.writeUTF8(..., { tmpPath, flush:true })`），成功后替换内存状态再重建菜单；任何工具调用只有在写成功后才允许刷新当前界面。写失败清掉临时文件、内存与界面保持旧状态，报 `STORE_WRITE_FAILED`。**期望修订号不符**在引擎里就被拒绝，根本不进入写盘；对比度或格式失败同理。
- **所有 MCP 调用（包括读）与菜单/面板的删除共用一个 promise 尾队列。** 异步到达的请求不会同时拿到旧快照再互相覆盖。引擎自己的 `expectedRevision` 是第二道乐观并发控制：即使调用者持有旧响应，旧修订号也不能覆盖新的。
- **损坏的文件不覆盖。** JSON 解析或 schema 校验失败时，先用 `IOUtils.move` 把原字节改名成同目录带时间戳的 `yaobian-themes.corrupt-….json`（`noOverwrite`），只有改名成功才以空库启动并标记可写；连隔离都失败就保持只读/不就绪，避免下一次保存把唯一原件冲掉。读错误与解析错误分开处理，缺文件不是错误。
- **状态迁移都是纯函数。** `createTheme`、`updateTheme`、`restoreRevision`、`deleteTheme`、`pushApplication`、`popApplication` 都返回新状态，不改传入对象；`parseStore` 严格校验版本、数量、唯一 id/名称、修订递增、历史快照颜色与时间、应用条目的家族 id/scheme，不自动修补无效库。`serializeStore` 只输出规范化状态。
- `updateTheme` 只能改 `name`/`light`/`dark` 中至少一项，部分更新一个模式仍必须提交该模式全部十个必填角色；成功时旧当前快照进历史，`createdAt` 保留，`revision+1`。`restoreRevision` 从保留历史找目标内容，同样生成比当前更大的新修订，所以回退本身也可再被回退。历史/应用记录都是追加后保留最近 20 条。
- `deleteTheme` 只允许删除非当前的自定义主题；内建 id 返回 `BUILTIN_READONLY`，当前主题 `ACTIVE_THEME`。成功删除时不仅移除主题，还从 `applications` 里过滤掉指向这个 id 的记录，内建与其它顺序不变。**为什么必须过滤：** 真机测试先发现删掉一套非当前自定义主题后，`applications` 仍留着它；下一次 `restore_previous_theme` 弹出已删除 id，应用失败，而失败路径又不该消费这条记录，于是会一直卡在同一项。删除时只清该 id 的历史才是与「已删除主题不再可用」一致的状态迁移，回归在引擎和 bootstrap 两套测试里。
- 卸载只在 `reason === 6` 清理 `extensions.yaobian.*`（包括 MCP 开关和令牌），不删除库文件；文件路径不是由工具参数或名称拼出来的，MCP 没有任何任意文件接口。

### 对比度：先求有效色，再逐对算

颜色由引擎的严格格式把关：六位大写 `#RRGGBB`，`select` 可有 `#RRGGBBAA`；小写、三位缩写、名称都不收。十个必填角色之外允许六个可选覆盖：`onAccent`（缺省 `#FFFFFF`）、`onSelect`（缺省 `foreground`）、`azure`（缺省 accent 70% 混入 background）、`stripe`（前景 4% 混底）、`quaternary`（16%）、`quinary`（9%）。`effectiveRole()` 总是给出 16 个有效色；保存的却只有用户显式给的字段，所以之后渲染与校验看到的是同一份有效值。混色用 sRGB 每通道四舍五入。

WCAG 2.x 的相对亮度比按 sRGB 通道线性化计算。`modeReport()` 对**单个模式**生成 31 个阻断项和 20 个提示项，共 51 对：

| 类别 | 对数/模式 | 硬度 |
|---|---:|---|
| `foreground` / `ink2` / `ink3` / `accent` 分别对五个底（`background`、`side`、`tab`、`surface`、`stripe`） | 4 × 5 = 20 | 阻断，≥4.5:1 |
| `onAccent` 对 `accent` | 1 | 阻断，≥4.5:1 |
| `onSelect` 对 `select` 分别与五个底 alpha 合成后的实色 | 5 | 阻断，≥4.5:1 |
| 合成后的选中底对五个底（选中边界） | 5 | 阻断，≥3:1 |
| `line` / `azure` / `quaternary` / `quinary` 分别对五个底 | 20 | 仅提示，目标 ≥3:1，不阻止保存 |

所以 `contrastReport({light,dark})` 的 `summary.blockingTotal` 是 **62**（2 × 31），不是 100；`advisoryFailed` 是两模式提示未过项之和，最多 40，可能不为零而 `ok` 仍为 true。`pairs[]` 仍逐项列出双方色值、`ratio`、两位小数显示、`grade`、`minimum`、`blocking`、`pass`；`failed[]` 同时含阻断与提示未过项，判断阻断只能看 `blockingFailed`/各项的 `blocking` 或 `mode.ok`。`check_contrast` 结构错误返回 `{valid:false, errors}`（工具调用本身成功、`isError:false`）；创建更新时的颜色/结构错映射成 `INVALID_COLOR` 或 `INVALID_THEME`，`CONTRAST_FAILED` 附带完整报告，均不改库。

这也让内建高对比度经历了一次真数值检验：深色 `#005B9F` 与纯黑按公式是 2.997:1，四舍五入虽显示 3.00，仍低于边界门槛；0.6.0 把它换成 `#005EA6`（约 3.15:1，白字约 6.66:1）。其它 36 套投影主题是参考起点，**不能原样拿去 create/update**，要由 AI 调色后以自定义主题保存。阈值只对有色的纸面和控件成立；壁纸开启时 `get_current_theme`/`apply_theme` 返回 `wallpaper.enabled` 与警告，不把图片纳入比值，更不会自动关壁纸。

### 本机端点：令牌、拒绝规则与 Zotero 的平台边界

地址是 `http://127.0.0.1:23119/yaobian/mcp`，开关 `extensions.yaobian.mcp.enabled` 默认 false，令牌在 `extensions.yaobian.mcp.token`。开启时若没有格式有效的令牌，用 `crypto.getRandomValues`（退回 `nsIRandomGenerator`）取 32 字节自己编码成 43 字符 base64url，只写偏好；启动时只有开关已开且引擎可用才确保令牌并注册端点。关闭只把开关写 false 并注销，不删令牌和主题；重置换新随机值并写偏好，下一次请求立刻按新值比较，所以旧令牌马上失效。真正卸载时由原偏好清理一并移除令牌。

- 注册前检查 `Zotero.Server.Endpoints['/yaobian/mcp']` 是否被占用，不覆盖别人的端点。保存构造器引用，注销只删自己那一个；`shutdown()` 的首件事就是注销。未开启或关闭后真实 POST 得到 Zotero 的 HTTP 404。
- 端点构造器 `supportedMethods=['POST']`，设置 `allowRequestsFromUnsafeWebContent=true` 是为了让带 Mozilla UA 或 `Origin` 的请求仍被交到插件自己的鉴权层，由它明确拒绝；否则 Zotero core 会在不响应的情况下直接断掉，无法得到可测的拒绝结果。允许进入处理函数不等于允许操作。单参 `init(request)` 使用 Zotero 11 的请求对象，返回 `[status, headers, body]`。
- `ybHandleMcpRequest()` 的次序：非 POST → 405 `METHOD_NOT_ALLOWED` 加 `Allow: POST`；Host 不是 `127.0.0.1` / `localhost` / `[::1]`（可带端口）→ 403 `FORBIDDEN_HOST`；**存在任何 `Origin` 头**（包括 `null` 或空值）→ 403 `FORBIDDEN_ORIGIN`，即便令牌正确；Authorization 只接受 `Bearer` 加令牌格式，再做长度匹配的固定长度累积异或，缺/错/格式不对一律 401 `UNAUTHORIZED` 加 `WWW-Authenticate: Bearer`，不回显令牌。令牌从不写日志、不进工具结果、不出现在主题库；本机 HTTP 验收在响应和库文件里做了全量秘密扫描。
- 鉴权后才看内容：`Content-Type` 去参数后必须是 `application/json`（否则 415）；有 `Content-Length` 且超过 131072 或重新序列化的 UTF-8 数据超过上限 → 413。`allowRequestsFromUnsafeWebContent` 不是限流手段。有正文的 JSON 响应统一为 UTF-8，并带 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`，没有任何 CORS `Access-Control-Allow-*`。HTTP 错误正文也是 `{error:{code,message}}`，不含内部栈或令牌。
- 成功解析后交给 `YAOBIAN_MCP.handleRpc()`，运行时只给 `{version, callTool}`；工具实现是 bootstrap 里的 `ybDispatchTool()`，`callTool` 返回结构化 `{ok,data}` 或 `{ok:false,error}`，协议层包成 `result.content[0]` 的 JSON 文本；失败用 `isError:true`。通知（无 id）返回 `null`，HTTP 202 无正文；请求响应 200。只做单个 JSON-RPC 消息，不做批处理、会话 id、SSE、Resources、Prompts 或服务端主动通知。支持 `initialize`、`notifications/initialized`、`ping`、`tools/list`、`tools/call`；未知方法 -32601，坏请求 -32600，错误工具参数 -32602，内部异常 -32603 且不泄漏消息。协议版本列表以 `src/mcp.js` 为准，协商不支持时回默认 `2025-06-18`。`initialize` 只是握手，不调用工具；`tools/list` 也不读令牌或文献库。
- 稳定业务错误码在引擎和调度层：`INVALID_ARGUMENTS`、`INVALID_THEME`、`INVALID_COLOR`、`NAME_TAKEN`、`THEME_NOT_FOUND`、`BUILTIN_READONLY`、`REVISION_CONFLICT`、`REVISION_NOT_FOUND`、`CONTRAST_FAILED`、`ACTIVE_THEME`、`LIMIT_REACHED`、`NO_PREVIOUS_THEME`、`THEME_NOT_AVAILABLE`、`STORE_WRITE_FAILED`。参数、主题 id 与修订号都是校验过的有限类型，不接受 CSS/JS/HTML/任意路径。

**Zotero 的平台边界要如实写。** 真机 Zotero 11.0 实测：未授权的 POST 确实到插件并得到 401；但 `GET`/`PUT`/`DELETE` 被 core 在分发到端点之前就回成 HTTP 400 `text/plain` 的 `Endpoint does not support method`，`OPTIONS` 更是 core 直接回 HTTP 200 空正文；读 `server.js` 可见 `HEAD`/`OPTIONS` 在方法检查前就被提前处理，`endpoint.init` 根本收不到。这些请求不触发任何工具或状态变更，也不带 CORS 放行头，但 OPTIONS 的 200 **不是鉴权通过**，只是 Zotero 自己服务器的自动应答，插件无法把它改成 405/401。畸形 JSON 也在到达端点前被 core 以 400 拒绝。插件的 405 分支留给能交到 `init` 的非 POST，不把平台提前拦截的响应冒充成自己的鉴权结果。

### 动态菜单、设置面板与真机验收

`ybRefreshFamilyViews()` 用「内建在前、自定义随后」的同一有序列表重建工具菜单和设置里的 `<menupopup>`；标签是名称加「（自定义）」。重建时比较 id/来源/标签签名，没变就不动现有节点，免得每次同步都清空重建。设置面板的 MCP 区只显示三态状态、地址、令牌是否已生成（永远隐藏），复制/重置按钮在无有效令牌时禁用；自定义列表每行是 `名称　·　修订 N`，正在使用的行带说明且删除按钮禁用。点删除先 `confirm()` 显示主题名和不可撤销提示，取消不调用工具；确认后走与 MCP 相同的队列/删除工具。所有名称是文本，不用 `innerHTML`。面板通知是异步的：真机从 MCP 切换主题后立即读面板可能还是上一帧，稍等轮询会到正确状态，集成测试和验收都不把一次同步读取当作失败。

验证结果与范围：模块级 `restore` 11、`high-contrast` 11、`custom-themes` 19、`mcp` 9、`bootstrap-mcp` 15（共 65）。真机 Zotero 11.0 上，最终 0.6.0 候选在真实 HTTP 端点完成握手、目录、鉴权/Origin/Host/类型/体积拒绝、对比度拒收、创建、应用到自定义深/浅、修改当前主题热刷新、旧修订恢复、上一套恢复、拒删当前主题、删除非当前及历史清理；HTTP 驱动 83/83 项通过。真实设置窗口打开在 **设置 → 窑变** 后确认 MCP 开关/状态/隐藏令牌、动态自定义行、拒绝确认不删除、确认后真实删除；关闭开关后 POST 404 且令牌仍存。DOM 证据来自 Gecko `getComputedStyle`、实际选中/奇偶行和原生图标图层，不是只看生成的 CSS 字符串。`docs/pane.png` 仍是早期配色面板截图，未把开发候选的自动截图当作目视证据。

## 其它

- `Zotero.FilePicker` **不存在**。文件选择器只能通过 `ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs")` 拿到。
- 壁纸的 `pointer-events: none` 图层画在 `#zotero-pane-stack` 里；让窗口自身背景按同样比例变透明，遮罩才会均匀铺满整个窗口。

## 按键名读偏好（排查用）

在 Zotero 的「高级 → 开发者 → Run JavaScript」里：

```js
const p = k => Zotero.Prefs.get("extensions.yaobian." + k, true);
JSON.stringify({ family: p("family"), on: p("wallpaper.enabled"), path: p("wallpaper.path") });
```

注意 `wallpaper()` 只有在**启用且路径可读且透明度非 0** 时才真的画图；三个条件缺一个就当作没开。所以「启用了但没图」通常是路径空了或文件被移走了。
