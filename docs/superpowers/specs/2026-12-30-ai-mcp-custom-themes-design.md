# 窑变 · AI‑MCP 自定义配色设计

日期：2026-12-30　状态：设计已确认，待实现验证

## 1. 目标与范围

普通用户在自己的 AI 客户端里用自然语言描述想要的配色。客户端中的模型通过窑变提供的本机 MCP 工具读取当前配色、生成浅色与深色两套角色色、校验对比度、保存并应用，再按反馈迭代。模型与 API Key 属于用户的 AI 客户端；窑变不调用模型、不联网、不保存凭据。

第一版包含：插件内置的本机 MCP 服务（Streamable HTTP，JSON 响应）；多套命名的自定义家族（每套有浅色与深色）；纯文本颜色和 WCAG 对比度校验；创建、更新、删除、应用、修订回退与上一次应用回退；设置里的连接开关、地址、令牌与自定义主题列表；自定义家族出现在现有菜单和设置下拉框，可与内置家族一样切换。

第一版不包含：`stdio` 适配器、SSE 推送或服务端通知、插件内模型/API Key、在设置里手工选色调色、自定义代码或CSS注入、同步自定义家族文件、修改壁纸或恢复壁纸设置。支持 Streamable HTTP 且能发送自定义鉴权头的客户端可直接接入；只有 `stdio` 的客户端不在首版范围。

## 2. 架构

- `src/custom-themes.js`（新增）：无 Zotero 依赖的配色引擎。角色表、格式校验、有效色值推导、WCAG 计算、自定义主题库状态迁移与持久化格式校验。
- `src/mcp.js`（新增）：无 Zotero 依赖的 MCP JSON-RPC 分发器与工具 JSON Schema。只负责协议和参数外层检查，工具实现由 bootstrap 注入。
- `src/bootstrap.js`：载入以上两个模块；管理本地主题库文件、串行写入、Zotero 渲染刷新、原生菜单/设置视图、MCP 端点与鉴权；把新能力挂到 `Zotero.Yaobian` 供设置面板调用。
- `src/prefs.xhtml`：新增「AI 配色（MCP）」设置节与自定义主题列表。
- 渲染继续走 `palette()`、`chromeCSS()`、`prefsCSS()`、`applyFamily()` 与现有阅读器主题槽位，不再实现第二套主题渲染器。内置 37 个家族保持只读与原有行为。

MCP 端点复用 Zotero 本地服务器，与已有插件的本机端点走同一注册机制；Yobian 只注册自己的固定路径，并在停用、关闭或卸载时还原。

## 3. 数据模型

自定义主题库是 Zotero 数据目录里的独立本地 JSON 文件 `yaobian-themes.json`，格式带 `schema: 1`。它不放进 Zotero 同步设置，不上传；卸载保留文件，重装后仍能看到和使用。首次运行没有该文件时是空库，不主动写文件。文件损坏时另存带时间戳的损坏副本并记录错误，以空库启动，不覆盖原件。

每套记录包含：服务端生成的稳定标识 `custom-<12位十六进制>`、显示名、创建/更新时间、单调递增修订号、当前浅色与深色角色，以及最多 20 个旧修订快照。最多保存 30 套；显示名去除首尾空白后按 Unicode 码点计 1–48 个字符，拒绝控制字符、忽略大小写后与任何内置或其他自定义名重复。

每个模式的角色：

- 必填 10 项：`background`、`foreground`、`side`、`tab`、`surface`、`ink2`、`ink3`、`line`、`accent`、`select`。
- 可选 6 项：`onAccent`、`onSelect`、`azure`、`stripe`、`quaternary`、`quinary`。
- 所有颜色为不含函数或空白的大写 `#RRGGBB`；只有 `select` 可以是 `#RRGGBBAA`。未知角色、缺失必填角色均拒绝。
- 有效色值：`onAccent` 缺省按 Zotero 默认白字 `#FFFFFF`；`onSelect` 缺省取 `foreground`；`azure=blend(accent,70%,background)`；`stripe=blend(foreground,4%,background)`；`quaternary=blend(foreground,16%,background)`；`quinary=blend(foreground,9%,background)`。混色为 sRGB 线性通道按百分比加权，与现有 `color-mix(in srgb, …)` 对应。校验与返回的派生值都按有效值计算；保存时保留作者实际给出的可选字段。

自定义主题库的状态只由引擎的纯函数迁移：create、update、restoreRevision、delete、pushApplication、popApplication。每次修改生成新状态，bootstrap 原子写入成功后才替换内存并刷新界面。所有 MCP 调用串行化；更新与回退要求 `expectedRevision` 匹配，冲突返回当前修订号。

## 4. 工具契约

所有工具只接受 JSON 对象。成功返回 JSON 文本；失败用 MCP 的 `isError: true`，文本内是 `{error:{code,message,details?}}`。稳定错误码包括 `INVALID_ARGUMENTS`、`INVALID_THEME`、`INVALID_COLOR`、`NAME_TAKEN`、`THEME_NOT_FOUND`、`BUILTIN_READONLY`、`REVISION_CONFLICT`、`REVISION_NOT_FOUND`、`CONTRAST_FAILED`、`ACTIVE_THEME`、`LIMIT_REACHED`、`NO_PREVIOUS_THEME`、`THEME_NOT_AVAILABLE`、`STORE_WRITE_FAILED`。

| 工具 | 参数 | 行为 |
|---|---|---|
| `get_current_theme` | 无 | 返回当前家族 id、名称、来源、修订号（自定义时）、深浅偏好与解析后的实际明暗、生效色板、对比度报告、壁纸开关及提示。无家族处于接管状态时 `active` 为 null。 |
| `list_themes` | 可选 `kind: all/builtin/custom` | 返回当前 id、内置主题的 id/名称、自定义主题的 id/名称/修订号/时间及上限。 |
| `get_theme` | `id` | 内置或自定义的主题详情：原始角色、有效色值与对比度报告（内置只读，报告仅供查看）。 |
| `check_contrast` | `light`、`dark` | 纯检查，不保存不应用。结构有效时返回规范化候选与报告；结构错误返回 `valid:false` 和逐项错误。 |
| `create_custom_theme` | `name`、`light`、`dark` | 校验格式、重名与对比度；通过后保存为未应用的新主题，修订 1。 |
| `update_custom_theme` | `id`、`expectedRevision`，以及 `name`/`light`/`dark` 至少一项 | 更新自定义主题，生成下一修订并把旧快照放入历史。若该主题正被使用，写入成功后整体刷新一次；不修改内置。对比度失败不写入不刷新。 |
| `delete_custom_theme` | `id`、`expectedRevision` | 仅删除未被使用的自定义主题；正在使用时须先应用其他主题。内置不可删。 |
| `apply_theme` | `id`，可选 `scheme: auto/light/dark` | 应用内置或自定义主题；省略 scheme 保持当前深浅。记录应用前状态到应用历史（最多 20 条）；不改壁纸。 |
| `restore_theme_revision` | `id`、`toRevision`、`expectedRevision` | 自定义主题内容回到历史修订，但以新的单调修订号保存（例如 rev 3 → 回到 rev 1 的内容 → 新 rev 4），当前版本仍可再回退；正在使用时整体刷新。 |
| `restore_previous_theme` | 无 | 弹出最近一条应用历史，恢复之前的家族与深浅；若之前是“交还 Zotero 原始配色”，则恢复该状态。无历史时报 `NO_PREVIOUS_THEME`。 |

校验失败、并发修订冲突、删除失败都不会改变保存状态或正在渲染的界面。应用历史仅在成功应用后记录；回退出队成功后才持久化。

## 5. 对比度规则

使用 WCAG 2.x 相对亮度比，输入为 8 位 sRGB。半透明 `select` 先对每个可能作为行底的基色做 alpha 合成，文字与边界都针对合成后的实色计算。对浅、深分别计算并汇总。

硬门槛（`blocking: true`，任一不通过则 `ok:false`，不能保存或应用自定义主题）：

- `foreground`、`ink2`、`ink3` 分别在 `background`、`side`、`tab`、`surface`、`stripe` 上 ≥ 4.5:1。
- `accent` 作为链接式文字在以上五种底上 ≥ 4.5:1。
- `onAccent` 在 `accent` 上 ≥ 4.5:1。
- `onSelect` 在 `select` 对每种底合成后的颜色上 ≥ 4.5:1。
- 合成后的 `select` 与该底色的对比 ≥ 3:1，使选中状态可辨。

提示项（`blocking:false`，给出数值但不阻止保存）：`line`、`azure`、`quaternary`、`quinary` 对底色。报告每对含 foreground/background、生效对比度、四舍五入两位的 ratio、grade（`AAA`≥7、`AA`≥4.5、`AA-large`≥3、`below`）、minimum、blocking、pass，另含 blocking 通过数与失败对。

以上是配色基线，不是完整界面认证；壁纸、图片与第三方插件硬编码颜色不在保证内。只要壁纸开关为开，读取/应用结果都带警告说明实际对比取决于图片；校验本身仍按不透明纸面计算，不自动关壁纸。

## 6. 本机服务与安全边界

- 设置 → 窑变新增「AI 配色（MCP）」。默认关闭；首次开启时生成 32 字节密码学随机数的 base64url 令牌，存于插件本机偏好 `extensions.yaobian.mcp.token`。关闭不删令牌/主题；重置令牌使旧连接立即失效；真正卸载清插件偏好，主题文件保留。
- 地址 `http://127.0.0.1:23119/yaobian/mcp`。服务仅随 Zotero 运行；禁用/卸载立即移除端点。端点只在开关打开时注册。
- 只接受 POST；支持 MCP Streamable HTTP 的 JSON 响应模式。实现 initialize、notifications/initialized（202 无正文）、ping、tools/list、tools/call；不需要会话 ID、GET SSE、DELETE、Resources 或 Prompts。协议版本从已支持的公开版本中协商，返回服务端选定版本。
- 每个请求要求 `Authorization: Bearer <token>`，对固定长度令牌用不泄漏内容的累积异或比较；失败返回 HTTP 401，不区分缺失或错误。校验 Host 只为本机名称；拒绝任何带 `Origin` 的浏览器请求；不返回 CORS 放行头。请求上限 128 KiB。不要在日志输出令牌或完整 Authorization。
- 工具输入只有名称、标识、整数修订、枚举、十六进制颜色；不提供任意 CSS、JS、HTML、路径、网络请求或文献库 API。名称显示用 textContent，不拼 HTML。

## 7. 界面与生命周期

- 工具菜单的家族项成为动态列表：内置 37 项在前，自定义项随后（标签带「（自定义）」区分）。设置的下拉框同样包含自定义项。删除、创建、更新或载入后重建这些列表；切到自定义项仍由 `applyFamily()` 写阅读器浅/深两槽并刷新 chrome。
- 设置面板 MCP 区：启用复选框、地址、令牌的掩码状态、复制地址/复制令牌按钮、重置令牌按钮、连接状态文字。操作经 `Zotero.Yaobian` 暴露的方法完成，不内联脚本。
- 设置面板自定义主题列表：每项名称、当前修订号、删除按钮；正在使用的主题删除按钮禁用并说明先切换。删除前提示确认。没有自定义主题时显示简短空状态。
- 更新正在用的自定义主题或回退其修订，写入成功后调用现有应用路径刷新主窗、设置窗、打开中的阅读器和阅读器主题定义；否则只刷新菜单列表。手动从工具菜单切换仍即时生效并取消接管状态由现有逻辑处理。
- 禁用/卸载的还原语义保持：还 Zotero 偏好、移除我们的阅读器槽、清界面样式与端点。自定义文件不被当成配置清除。启动不主动应用预览，当前家族偏好指向的自定义主题照旧由现有启动逻辑展示。

## 8. 验证计划

- 纯引擎单测：颜色/角色校验、有效色推导、透明选中合成、每个硬门槛可失败、通过/失败报告、创建/重名/上限、更新修订与历史、恢复旧修订生成新修订、删除限制、并发修订冲突、应用历史、坏存档拒绝与序列化往返。
- 协议单测：initialize/版本协商/通知 202、ping、tools/list 模式、tools/call 成功与 isError、未知工具/方法/参数、畸形请求；bootstrap HTTP 层鉴权、Origin/Host/大小/方法边界与禁用注销可用集成方式验证。
- 回归：现有 `tests/restore.test.mjs` 11 项、`tests/high-contrast.test.mjs` 11 项继续通过；新增测试覆盖动态菜单/设置同步（用假 DOM）及自定义主题仍走原渲染路径。
- 真机：在 Zotero 11 安装候选，开启 MCP，通过真实 HTTP 完成握手、列表、校验失败、创建、应用、微调自动刷新、回退、删除拒绝；读取真实 Gecko computed style 与原生菜单/面板结构确认自定义主题实际生效，内置青瓷回归正常；检查令牌不泄漏、关闭后端点不可用。Zotero 自动截图能力此前不可靠，不用陈旧灰图作证；用真实 HTTP 与 DOM/Gecko 结果并如实说明未能目视的部分。最后恢复 Zotero 原配色、停用 MCP、清理测试主题，退出 Zotero。
- 更新 README、docs/internals.md、NOTICE.md（原创代码无新第三方依赖则只说明许可范围）、版本号与候选包哈希；不自动 push、tag、发 release 或回 issue，先报告并征求发布授权。
