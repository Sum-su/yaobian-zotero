# Yaobian for Zotero

<p align="center">
  <a href="README.md"><strong>English</strong></a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <strong>37 palette families for Zotero.</strong><br>
  36 are projected from <a href="https://marketplace.visualstudio.com/items?itemName=tombliboo0226.yaobian-theme">Yaobian for VS Code</a>; the other is a hand-built high-contrast family in pure black and white.<br>
  The library and reader recolor together, with light and dark modes, background images and frosted glass.<br>
  Optionally, let your own AI client design, validate, save and refine custom palettes with you over a local MCP endpoint.
</p>

<p align="center">
  <a href="https://github.com/Sum-su/yaobian-zotero/releases"><img src="https://img.shields.io/github/v/release/Sum-su/yaobian-zotero?color=7BA898&label=release" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7BA898" alt="License"></a>
  <img src="https://img.shields.io/badge/Zotero-7.0--11.x-7BA898" alt="Zotero 7.0–11.x">
  <a href="https://zoteroplugins.org/p/yaobian-zotero"><img src="https://zoteroplugins.org/badge/yaobian-zotero.svg" alt="Zotero Plugins grade"></a>
</p>

<p align="center">
  <a href="docs/pane.png"><img src="docs/pane.png" width="680" alt="Yaobian settings in Zotero 11.0: AI palette design over MCP is enabled, and the custom light theme Warm Rice, saved and applied through MCP, is active"></a>
</p>

<p align="center"><sub>Real Zotero 11.0 settings pane: AI Palettes (MCP) is on and the light variant of “暖米护眼” (Warm Rice), a custom theme saved and applied through MCP, is active.<br>The screenshot uses an isolated demo library. Numbered close-ups are explanatory labels added to real screenshots; the numbers are not interface controls. Click an image to open it at full size.</sub></p>

---

## Contents

- [Install](#install)
- [Other projects by the same author](#other-projects-by-the-same-author)
- [Usage](#usage)
- [AI Palettes over MCP](#ai-palettes-over-mcp)
- [Palette families](#palette-families)
- [What Yaobian leaves untouched](#what-yaobian-leaves-untouched)
- [FAQ](#faq)
- [Build and test](#build-and-test)
- [Project files](#project-files)
- [License](#license)

## Install

1. Download `yaobian.xpi` from [Releases](https://github.com/Sum-su/yaobian-zotero/releases/latest).
2. In Zotero, open **Tools → Plugins** (工具 → 插件) → click the gear icon at the upper right → **Install Plugin From File…** → select the file you just downloaded.
3. Restart Zotero when prompted.

After that the plugin checks for updates itself using this repository's [`updates.json`](updates.json); manual downloads are no longer needed. Zotero 7.0 through 11.x is supported.

## Other projects by the same author

Yaobian also has a life in your code editor, plus an advanced companion for people who like to automate their libraries. The two projects below are independent of one another and optional: **neither is required to install or use Yaobian for Zotero.**

### Yaobian for VS Code — code, papers and everything in between, in the same palette

If you spend the day writing code, taking notes or drafting papers in VS Code, you can bring the same visual calm to your editor. [Yaobian for VS Code](https://marketplace.visualstudio.com/items?itemName=tombliboo0226.yaobian-theme) turns **36 color families** — Qingci (celadon), Chang'an, Monet and more — into **72 complete editor themes**, a matching light and dark variant for every family. The first 36 built-in families in the Zotero edition are projected from these same palettes: pick the same family in both and your editor and library share a tone. Each application selects its own theme; they do not change each other automatically.

- **Install:** search for **窑变** in the VS Code Extensions view, or run `code --install-extension tombliboo0226.yaobian-theme`. Then press Ctrl+K Ctrl+T and choose “青瓷（浅）” (Qingci, light), “青瓷（深）” (Qingci, dark) or another family. The current extension version is 0.3.2 and requires VS Code 1.60 or newer.
- **What it is:** a color-only theme extension covering workbench colors, TextMate syntax highlighting and semantic highlighting. It does not need Zotero to be running. Wallpapers, frosted glass, AI-assisted custom palettes and MCP belong to the Zotero edition. To create your own colors or browse every family, see the [source code and documentation on GitHub](https://github.com/Sum-su/yaobian-theme) and its [Releases](https://github.com/Sum-su/yaobian-theme/releases).

### Zotero JS Bridge — an advanced companion for scripting your library

[Zotero JS Bridge](https://github.com/Sum-su/zotero-js-bridge) is the same author's Zotero automation plugin for advanced users. It lets terminal scripts or Python programs talk directly to a running Zotero: it registers nine HTTP endpoints on Zotero's own `127.0.0.1:23119` local service and ships an optional Python client, `zoterojs.py`. From querying items and running read-only health checks to merging duplicates, batch-editing metadata, filling missing fields, backing up the database, quarantining orphaned attachment folders and repairing broken linked attachments, you can turn it all into repeatable workflows.

- **Install and support:** download `zotero-js-bridge.xpi` from [Releases](https://github.com/Sum-su/zotero-js-bridge/releases/latest) and install it through Zotero's **Tools → Plugins**. Zotero 7 through 11 is supported; v1.15 adds compatibility with Zotero 11.
- **Read the safety notes first:** it is **not a feature of Yaobian, and it is not the MCP endpoint used for Yaobian's AI palettes**; the two plugins are independent. JS Bridge's `exec` runs arbitrary JavaScript inside the Zotero process and can read or write the entire library, **with no sandbox**. The token is a full-privilege credential and belongs only in a trusted local environment. Start with the [README](https://github.com/Sum-su/zotero-js-bridge/blob/main/README.md) and the [security model](https://github.com/Sum-su/zotero-js-bridge/blob/main/README.md#security-model), begin with read-only `ping`, `query` and `doctor`, and keep backups before writing. Note that the CLI `merge` command performs a real merge unless `--dry-run` is passed; `apply` and `enrich` are dry runs unless `--yes` is given. A [Chinese translation](https://github.com/Sum-su/zotero-js-bridge/blob/main/README.zh-CN.md) is also available.

## Usage

Switch to another theme and both the library window and the reader change color together. The screenshot below shows a real library window just after installation, on the default **Qingci light** palette:

<p align="center">
  <a href="docs/images/library-qing-ci.png"><img src="docs/images/library-qing-ci.png" width="860" alt="Zotero 11.0 library in the default Qingci light theme: pale celadon sidebar, original item-type and collection icons, light teal-green selected row and right-hand information pane"></a>
</p>

<p align="center"><sub>Default “青瓷” (Qingci), light: the sidebar, tab bar, selected row and right-hand information pane recolor together, while item-type and collection icons keep Zotero's native appearance. (Demo library; all entries are fictional. Click the image to open it at full size.)</sub></p>

There are two entry points. Change a setting in either one and the other updates immediately:

- **Settings → Yaobian** (设置 → 窑变) — the full pane, with palette swatches and the wallpaper path.
- **Tools → Yaobian** (工具 → 窑变) — the same controls in a menu, for when the settings window is not open.

| Control | What it does |
|---|---|
| **Palette family** | Choose one of 37 built-in families or a saved custom theme. Saved custom themes appear after the built-ins, marked “（自定义）”. The reader page background changes together with the library sidebar, tab bar, toolbar and menus. The six swatches under the palette preview show the current theme's colors; hover over one to see its value. |
| **Light / dark** | Follow system / Light / Dark. This writes Zotero's own appearance setting — the same switch as **Settings → Appearance** — so the reader follows too. |
| **Wallpaper and frosted glass** | When enabled, the interface reveals the chosen image according to your opacity, and the toolbar adds a layer of blur over it. 0% is equivalent to off. |
| **AI Palettes (MCP)** | Off by default. Only after you tick “允许本机 AI 客户端连接窑变” (Allow local AI clients to connect to Yaobian) does it serve a token-authenticated palette MCP endpoint on the local loopback address. See [How to connect](#how-to-connect). |
| **Custom themes** | Themes saved through MCP are listed here with their current revision number. The active theme cannot be deleted; the others can be deleted after confirmation. |

**Every change takes effect immediately** — switching families or light/dark, or dragging opacity, needs no Zotero restart. Readers that are already open recolor on the spot too.

### The title-bar light/dark button

If you use **Zotero Style**, it adds a light/dark toggle to the title bar, just left of “我的文库” (My Library). In Zotero 11, earlier versions of Yaobian left that toggle looking like a blank dark rectangle. Starting with **0.6.1**, Yaobian preserves the button's original click behavior and tooltip and changes only its appearance into a rounded pill that follows the active palette:

- **When clicking would switch to dark**, it shows a solid crescent moon and “深色” (Dark). **When clicking would switch back to light**, it shows a solid sun and “浅色” (Light). Icon and label share one ink color, and the pill background is the current family's accent color: celadon green with deep ink for Qingci; dark blue with white for High Contrast light; amber with black for High Contrast dark.
- Hover adds a matching halo and a subtle shadow, pressing settles the pill down slightly, and keyboard focus gets a clear outer ring. With reduced motion requested by the system, the transitions are turned off. All 37 built-in families and custom themes calculate the readable ink for the actual button background in both modes; text and icon contrast is at least 4.5:1 throughout.
- Only this button, its icon and its label are styled. Zotero Style's files are not modified, no native Zotero icons are repainted, and the library is never read or written. Without Zotero Style the button does not exist, so nothing extra is drawn.

<p align="center">
  <a href="docs/images/titlebar-toggle.png"><img src="docs/images/titlebar-toggle.png" width="960" alt="Real Zotero 11.0 title-bar comparison: Qingci light shows a teal pill with a deep-ink crescent and 深色 (Dark); Qingci dark shows the same teal pill with a deep-ink sun and 浅色 (Light)"></a>
</p>

<sub>Real Zotero 11.0 + Zotero Style: Qingci light on the left, Qingci dark on the right. A moon means clicking switches to dark; a sun means clicking switches back to light. The pill uses Qingci's accent color, with an ink automatically chosen to be readable on it. (Isolated, fictional demo library; the rest of the title bar and the toolbar are unchanged.)</sub>

### About wallpapers

One opacity slider controls two things: how translucent the interface is overall, and how strong the blur layer on the toolbar is (30% corresponds to 4px). Higher values show more of the image but make text harder to read.

The light and dark palettes share the same image. It appears only in the **main window**: context menus and the settings window are separate top-level windows and cannot see the wallpaper behind the main window. Making them translucent would reveal only the desktop, so they stay opaque.

## AI Palettes over MCP

Since 0.6.0, Yaobian can lend its palette expertise to **your own AI client**. In Claude, Codex, Cursor or any other tool that supports MCP, say “make me a warm beige palette that is easy on the eyes”: it can read the current theme, generate light and dark palettes, validate contrast, save and apply them. If you want changes, ask it to keep refining them, or roll back to an earlier revision.

Yaobian **does not bundle a model, does not ask you for an API key, and makes no outbound network requests**. Your AI client supplies the model and credentials; Yaobian only handles palette data, validation and rendering locally. The service is off by default.

### How to connect

1. Make sure you are on 0.6.0 or newer and start Zotero. MCP is available only while Zotero is running and the switch is on.
2. Open **Settings → Yaobian → AI Palettes (MCP)** (设置 → 窑变 → AI 配色（MCP）). Out of the box it is off, as below: the checkbox is empty, the status reads “已关闭：没有注册 MCP 端点。” (Off: no MCP endpoint is registered), and no token has been generated yet.

   ![Real AI Palettes (MCP) pane in its default off state; callout 1 points to the checkbox that allows local AI clients to connect to Yaobian](docs/images/mcp-disabled.png)

   *① is the main switch. It is off by default.*

   Tick **允许本机 AI 客户端连接窑变** (Allow local AI clients to connect to Yaobian), and the pane becomes:

   ![Real AI Palettes (MCP) pane after enabling it: 1 is the checked allow-connections box, 2 is the local address with its copy button, 3 is the hidden access token with copy and reset buttons](docs/images/mcp-enabled.png)

   - **① Switch and status.** Once ticked, the status reads “已开启：只在 Zotero 运行时于本机回环地址提供 MCP。” (On: MCP is provided on the local loopback address only while Zotero is running.) Turning the switch off or quitting Zotero makes the endpoint unavailable; saved themes remain.
   - **② Local address.** `http://127.0.0.1:23119/yaobian/mcp`. Click **Copy address** (复制地址) or enter it manually in your client's URL / Endpoint field.
   - **③ Access token.** Generated automatically the first time you enable the service. The interface only says “已生成，已隐藏” (Generated, hidden) and never displays the token in plain text — not even in tool responses. To connect, click **Copy token** (复制令牌) and put it in the client's `Authorization: Bearer …` request header. If you suspect a leak, click **Reset token** (重置令牌); the old token stops working immediately, so update the client configuration as well.
3. Add an MCP server of type **Streamable HTTP** in your AI client, using the address above and the authentication header `Authorization: Bearer <copied token>`. Your client must allow custom request headers. This version provides only the built-in HTTP endpoint: there is **no stdio launcher and no support for the legacy SSE transport**.
4. Back in Zotero, confirm the switch is still on. Then simply ask in natural language in your client, for example:

> Give me a warm beige palette that is restful for the eyes, with both light and dark variants. Check contrast first, and only save and apply it if it passes.

> Make the dark background a little warmer without washing out the body text. Keep the previous revision after the change so I can compare them.

When AI creates a theme it is first saved as a new **unapplied** custom theme. To see it, ask the AI to call `apply_theme` or select it yourself in the menu. On first use, it can read `get_current_theme` and `list_themes` first.

#### What it looks like in practice

We ran that workflow for real on this machine: the demo client submitted a warm beige proposal through MCP; “暖米护眼” (Warm Rice) passed all 62 blocking checks and was saved as revision 1. The dark variant was applied, then its background was adjusted from `#1F1914` to `#201A15` and updated to revision 2, with the old version kept in history automatically. Finally we switched back to the light variant of the same theme. Below are real Zotero 11.0 library windows at that point, not mockups:

| Warm Rice · Light (revision 2) | Warm Rice · Dark (revision 2) |
|---|---|
| [![Warm Rice light library: creamy beige paper, dark brown text, dark brown selected row with off-white text, native item-type icons](docs/images/warm-light.png)](docs/images/warm-light.png) | [![Warm Rice dark library: warm deep coffee background, cream text, bright amber selected row with deep coffee text, native item-type icons](docs/images/warm-dark.png)](docs/images/warm-dark.png) |

<sub>The same custom theme in light and dark: selected rows, sidebar, information pane and scroll areas all follow the theme; only item-type and collection icons keep Zotero's native drawing. Click either image to open it at full size. Library entries, authors and tags are fictional demo data.</sub>

### Saving, switching and rolling back

- **Named saving, switch any time.** Each custom theme has both light and dark variants. You can save up to **30 themes**, each name up to 48 characters, with no duplicates of existing or built-in names. Once saved it appears in the **Settings → Yaobian** dropdown and the **Tools → Yaobian** menu after the 37 built-ins, marked “（自定义）”. After switching, it works just like a built-in family and does not need AI to be online.
- **Built-in themes are read-only.** The 37 built-in families are starting points, but AI cannot rewrite them; to change one, save it as a new custom theme first.
- **Every change gets a revision number.** A new theme is revision 1; every update or rollback produces a new, larger revision. Each theme keeps its latest **20 old revision snapshots**, and rolling back does not erase the version you were just on. A write carrying a stale revision number is rejected and never overwrites newer content. To roll back with AI, say something like “take my Warm Rice theme back to revision 1 and leave my other themes alone”.
- **Restore the previous theme.** `restore_previous_theme` steps back through application history to the previous family and the light/dark preference in effect at that time (up to 20 records are kept). It can also return to Zotero's original colors from before Yaobian took over. Switching manually from a menu records history too.
- **Deletion is yours to confirm.** The settings pane lists your custom themes and their current revisions. The theme in use cannot be deleted — switch to another first. Unused themes can be removed with **Delete** and a confirmation; their colors and revision history go with them and cannot be undone. AI can delete only inactive custom themes.
- **Themes live in one local file.** The library is stored in `yaobian-themes.json` in Zotero's data directory. It is JSON that belongs to this machine only and **does not sync through your Zotero account**. It holds custom colors, old revisions and application history; it contains no token and no wallpaper. The file is created only after the first successful save. Uninstalling Yaobian clears its plugin preferences and token and hands colors back to Zotero, but **does not delete this theme file**; reinstalling reads it back.

<p align="center">
  <a href="docs/images/custom-themes.png"><img src="docs/images/custom-themes.png" width="769" alt="Custom theme list in the settings pane: Warm Rice revision 2 is active and its Delete button is greyed out; Soft Glow Paper revision 1 is unused and can be deleted"></a>
</p>

<sub>Custom theme list in the real settings window (numbered callouts are explanatory labels): ① “暖米护眼” is at revision 2; because it is in use, its Delete button on the right is greyed out with a hint to switch first. ② “柔光纸页” (Soft Glow Paper) is saved but not in use, at revision 1, and can be deleted directly; deletion happens only after confirmation.</sub>

### What MCP can do

| Tool | Purpose |
|---|---|
| `get_current_theme` | Read the current family, its source, light/dark preference and the light or dark mode actually resolved, raw and effective palettes, contrast report and wallpaper warnings. Reports truthfully even when no Yaobian family has taken over. |
| `list_themes` | List built-in and saved custom themes, optionally filtered by `all` / `builtin` / `custom`, returning id, name, revision and related fields. |
| `get_theme` | Read one built-in or custom theme's role colors, effective values after defaults are derived, contrast report and, for custom themes, revision information. |
| `check_contrast` | **Dry-evaluate** a light + dark proposal. Returns every foreground/background pair with its contrast ratio, grade and blocking status; saves and applies nothing. |
| `create_custom_theme` | Validate the name, color values and contrast; when they pass, save a new **unapplied** custom theme. |
| `update_custom_theme` | Rename or edit the light or dark palette, using the current revision number. The previous version goes into history; if the theme is active, a successful update hot-refreshes the whole UI. |
| `restore_theme_revision` | Restore the content of a retained old revision as a new current revision; refreshes the interface if that theme is active. |
| `delete_custom_theme` | Delete an inactive custom theme by revision number and clean up its own application history. |
| `apply_theme` | Apply a family, optionally with a `light` / `dark` / `auto` preference. Records the state before applying, then refreshes the library UI, settings window, readers and wallpaper layout. |
| `restore_previous_theme` | Pop the most recent application record and restore it, including the previous light/dark preference; can also return to Zotero's original colors. |

Failures return a structured error with `isError: true` (for example `CONTRAST_FAILED`, `REVISION_CONFLICT`, `ACTIVE_THEME`, `BUILTIN_READONLY`, `LIMIT_REACHED`). A failure never quietly saves, applies or overwrites anything. A mismatched expected revision writes no file and changes no UI. A palette that misses its contrast targets cannot be created, updated or restored.

### Expressing colors and where contrast is enforced

Each proposal has ten **required** roles for `light` and ten for `dark`: `background` (canvas and reader page), `foreground` (body text), `side` (sidebar), `tab` (tab bar), `surface` (cards, menus and controls), `ink2` (secondary text), `ink3` (tertiary/subdued text), `line` (borders and separators), `accent` (links, primary buttons, focus) and `select` (selected-row background). Six are optional: `onAccent`, `onSelect`, `azure`, `stripe`, `quaternary` and `quinary`. Colors must be uppercase hexadecimal: `#RRGGBB` for ordinary roles, with `#RRGGBBAA` additionally allowed only for `select`. An omitted optional color is derived from the effective palette, and validation checks the derived result.

Contrast is the sRGB WCAG 2.x relative-luminance ratio. **Each mode has 31 hard gates, 62 across both modes, and all must pass before saving**:

- `foreground`, `ink2`, `ink3` and `accent` when used as link text must reach at least **4.5:1** against each of five backgrounds: `background`, `side`, `tab`, `surface` and `stripe`.
- `onAccent` on `accent` must reach at least **4.5:1**; `onSelect` on `select` must reach at least **4.5:1**. If `select` has alpha, it is first composited over each of the five backgrounds before measuring.
- The composited selected background must reach at least **3:1** against each of the five backgrounds so it remains distinguishable as a selection boundary.

`onAccent` defaults to white `#FFFFFF` (matching Zotero's usual white text on accent fills) and `onSelect` defaults to `foreground`. So when using pale amber or bright gold as an accent, have your AI explicitly supply a dark `onAccent` / `onSelect`, or the gates will reject it. `line`, `azure`, `quaternary` and `quinary` have **3:1** advisories against each of the five backgrounds. The report lists and flags any that miss, but these are recommendations, not save blockers.

**Wallpapers are outside the guarantee.** The calculations above assume opaque paper. When a wallpaper is enabled, the tools include a warning in the current-theme and apply responses, but they will not turn it off for you or factor the image into contrast. For the clearest result from AI, disable the wallpaper first, or remember that what you see may have less contrast than the report says.

### Security boundary

- Off by default. Only after you turn it on does it register on Zotero's **local loopback address**; turning the switch off or uninstalling immediately withdraws the endpoints. Disabling or restarting keeps saved themes and the token. **Resetting the token** invalidates existing connections immediately.
- Every request must carry the correct token. Treat it like a password; tool output never returns it to you. Never paste it into public chats or logs. If in doubt, reset it and update your client configuration.
- The endpoint is a local JSON interface: POST only, browser cross-origin requests carrying `Origin` are rejected, no CORS allow headers are sent, only JSON is accepted and the body limit is 128 KiB. It provides no arbitrary JavaScript/CSS/HTML execution, no file read/write paths, no network requests and no library reads. What AI can submit is limited to names, theme identifiers, revision numbers, enums and color values. Names are displayed as plain text in the interface.
- Your client is still your AI client: which conversations it can see and where it sends requests are governed by that client's configuration and privacy settings. Yaobian only supplies local palette handling.

## Palette families

There are 37. The first 36 are projected from the same palettes as [Yaobian for VS Code](https://github.com/Sum-su/yaobian-theme), so the two can be matched. The 37th, **High Contrast**, was hand-written in this repository for Zotero and is not in the VS Code edition. The default is **青瓷 (Qingci, celadon)**.

The built-in family names shown in the interface are Chinese; below they are listed verbatim: 禅棕、长安、春梅、Claude、丹霞、Dopamine、Dracula、歌蕾蒂娅·返航、汉白玉、湖光、金镶玉、流云、Mint、莫奈、暮山紫、奶茶、Peppa、琵琶、Pulse、**青瓷**、青花、青雾、汝窑蓝、汝窑绿、山水、素宣、天水、Vitesse Soft、宣纸、雁灰、烟雨、胭脂、羊皮纸、窑火、玉石、紫陶。

These 36 palettes are **mostly not original work**: they come from community themes collected by cherrycss (most of them from Chinese-style theme threads on linux.do), and from Dracula, Vitesse Soft and other respective authors. Itemized attribution and license notices are in [NOTICE.md](NOTICE.md).

Every family has both a light and a dark version, switched under **Light / dark** in the pane.

### High Contrast

The 37th family, **High Contrast**, is designed for legibility above all, in both light and dark variants:

- **Dark** is white text on pure black; **light** is black text on pure white. Body text reaches **21:1**. Secondary text (`#E6E6E6` / `#1F1F1F`) and tertiary text (`#CCCCCC` / `#3D3D3D`) each exceed **7:1**, so secondary grays are no longer faint.
- Accent colors are still colorful: bright amber `#FFD60A` with black text in dark mode, deep blue `#0033B3` with white text in light mode. Text on accent fills such as primary buttons and focus outlines reaches about **14.9:1** / **9.9:1** respectively.
- Selected rows also use solid fills. Light-mode selection is deep blue `#0033B3` with white text, about **9.9:1**. Dark-mode selection uses a separate deep blue, `#005EA6`, with white text, about **6.7:1** (above AA's 4.5:1 but below AAA's 7:1), and about **3.15:1** against the pure black page as a selection boundary. Dark-mode bright amber is reserved for text and controls, not as a selected-row background, because Zotero's own white selected icons and text would be hard to read on bright yellow.
- Native item-type and collection icons keep Zotero's own rendering and colors. The plugin does not repaint, mask or replace them. On selection Zotero switches to its own white icon variants, which is why dark mode uses a deep blue selected fill to support them. Disable the plugin and its styles are withdrawn; the icons remain Zotero's native ones. The other 36 families likewise never touch native icons.

The ratios above are WCAG relative-luminance ratios between each text color and its opaque solid background. With wallpapers or frosted glass, backgrounds and translucent controls blend with the image and real contrast drops; turn the wallpaper off for maximum clarity. The other 36 families keep their own character, including their original translucent selection colors.

<p align="center">
  <a href="docs/images/high-contrast-light.png"><img src="docs/images/high-contrast-light.png" width="860" alt="Real Zotero library in High Contrast light: pure white background, pure black text, selected row in deep blue with white text, original-color item-type and collection icons still drawn by Zotero"></a>
</p>

<sub>The built-in High Contrast light theme in action: black on pure white, with a deep-blue selected row and white text; native colored icons are neither masked nor replaced. (The same fictional demo library; click the image to open it at full size.)</sub>

## What Yaobian leaves untouched

- **Themes you added in the reader yourself.** The plugin rewrites only the two entries with fixed ids `custom-yaobian-light` / `custom-yaobian-dark`; everything else is preserved as is.
- **`userContent.css`.** Custom styles for the reader, pdf.js and the note editor continue to work as usual.
- **Windows Mica window material.** That is a system-level effect and the plugin does not interfere with it; the reasons are recorded in [NOTICE.md](NOTICE.md).

## FAQ

**The library UI did not recolor, but the reader did.**

First check for `userChrome.css`. In Gecko, `!important` in the user layer unconditionally beats the author layer, so if `userChrome.css` declares the same color variables, the plugin's stylesheet may as well not exist. Remove the duplicate color declarations from it and the change takes effect immediately. The same reminder appears at the bottom of the pane.

**Why do context menus and the settings window not become translucent?**

They cannot see the wallpaper. `backdrop-filter` can only sample content in the same window, and menus and the settings window are separate top-level windows that cannot see the wallpaper behind the main window. Making them translucent would show only the desktop — worse than opaque. The settings window does follow the active palette family, just not the opacity.

**There are two extra entries, “窑变·浅” and “窑变·深”, in the reader's theme list.**

Those are the plugin's two slots; their names follow the family you choose (pick Qingci and they become “青瓷·浅” / “青瓷·深”). Zotero's reader theme API has no folders, and every theme you add occupies another slot in that little popup — 37 built-in families × 2 is 74 entries, which at three per row makes 25 rows. So the plugin keeps two permanent slots and rewrites them on demand. All 37 built-ins and your saved custom themes live in the Tools menu; switching to a custom theme rewrites those two slots accordingly.

**I switched computers / reinstalled Zotero. Will my colors still be there?**

The reader's two themes (the active family's light and dark slots) live in Zotero's synced settings and follow your Zotero account. The plugin's own preferences (family, wallpaper path) are local; the wallpaper path points to a local file, so choose the image again on a new machine. The custom theme library created and saved by AI, `yaobian-themes.json`, also lives only in the local Zotero data directory and does not sync. To move machines, back up that file too. The MCP token and switch are likewise per-machine.

**I disabled or uninstalled the plugin, but the interface still uses Yaobian's colors.**

That should no longer happen since 0.4.2: on disable or uninstall the plugin restores the three Zotero preferences it changed (`reader.lightTheme`, `reader.darkTheme`, `browser.theme.toolbar-theme`) to their pre-takeover values and removes its two reader theme entries from the theme list. Uninstall also clears `extensions.yaobian.*`.

You can also hand colors back any time without uninstalling: **Tools → Yaobian → Restore Zotero's original colors**, or the **Hand colors back** button at the bottom of the settings pane. Choose another family to take over again.

If you are on 0.4.1 or earlier: on its first start, 0.4.2 recognizes marks left by the old version (those two reader preferences pointing at our theme ids), adopts them as “originally absent”, and also hands `browser.theme.toolbar-theme` back to “follow system”. After that both disable and uninstall restore properly. To return to Zotero's default colors right away, use the entry above.

**After upgrading from an older version to 0.5.0, my colors or wallpaper went back to defaults?**

0.5.0 extended compatibility to Zotero 11.x and fixed the uninstall callback. Zotero's AddonManager also calls the old version's `uninstall` on **upgrade and downgrade** (reasons 7/8), and 0.4.2's `uninstall` did not distinguish the reason: it cleared all `extensions.yaobian.*`, including the snapshots needed to hand Zotero preferences back. 0.5.0 cleans up only on a real uninstall (reason 6); with upgrades and downgrades from 0.5.0 onward, family, mode, wallpaper and snapshots are preserved.

For that one upgrade, though, the callback already installed in the old version runs first and the new package has not taken over yet. So if family, mode or wallpaper reset to defaults the first time you upgrade, simply select them again. Reader themes you added yourself are not deleted. 0.6.0 keeps the same “only clean up on a genuine uninstall” guard. The new AI palettes are off by default, and the separately saved custom-theme file is unaffected by upgrades or uninstall.

## Build and test

```bash
python build.py
```

This first regenerates `src/themes.js` with `src/gen_themes.py`, then packages `src/` into `yaobian.xpi` beside the repository root. Install it as above.

After changing source code you can run the six suites below. None of them needs Zotero to be open:

```bash
node --check src/bootstrap.js
node tests/restore.test.mjs
node tests/high-contrast.test.mjs
node tests/titlebar-toggle.test.mjs
node tests/custom-themes.test.mjs
node tests/mcp.test.mjs
node tests/bootstrap-mcp.test.mjs
```

| Suite | What it checks |
|---|---|
| `restore` | Installs `bootstrap.js` in a `vm` with fake Zotero preferences and readers, simulating enable, disable, quit, uninstall and upgrade/downgrade lifecycles. |
| `high-contrast` | Validates data for all 37 families, the High Contrast contrast targets, CSS declarations for both palettes and selected states, and confirms that apart from the precisely scoped title-bar pill block, generated styles never mask or repaint native Zotero icons. |
| `titlebar-toggle` | Checks the compatibility pill for Zotero Style's title-bar toggle: scope, label/moon/sun mapping, two self-contained SVGs, actual WCAG contrast of button ink on accent across all families in both modes (all ≥ 4.5:1), hover/pressed/focus/reduced-motion rules and main-window wiring. |
| `custom-themes` | Tests the pure palette/storage engine: color values, WCAG blockers and advisories, revision history, concurrent conflicts, rollback, deletion and history cleanup, and storage parsing. |
| `mcp` | Tests JSON-RPC, protocol handshake, notifications, ping, tool catalog/schema, tool calls, unknown methods and error wrapping. |
| `bootstrap-mcp` | Loads all three runtime modules in a `vm` with fake local server, filesystem and windows. Covers authentication, Origin/Host/size limits, all ten tools, real file-write ordering, hot refresh, dynamic menus/pane, failure rollback, disable and uninstall boundaries. |

To exercise the real Zotero HTTP endpoints, rendering and pane, you still need to install the plugin as described above.

Development notes — how Zotero's preference pane loads, the second chrome window, and assorted XUL pitfalls — are in **[docs/internals.md](docs/internals.md)**.

### Project files

| Path | Description |
|---|---|
| `src/bootstrap.js` | Main plugin: enable/hand-back, menus, pane controller, palette application, stylesheet injection, wallpaper, file persistence and local MCP endpoint. |
| `src/custom-themes.js` | Pure palette and theme-library engine: color values/contrast, revision history, storage validation, application-history cleanup. |
| `src/mcp.js` | Pure MCP JSON-RPC layer: protocol versions, ten tools and input schemas, result/error wrapping. |
| `src/themes.js` | Color values for the 37 built-in families (36 projected + 1 handwritten), generated by `gen_themes.py`. Do not edit by hand. |
| `src/prefs.xhtml` | The **Settings → Yaobian** pane: palettes, wallpaper, AI Palettes (MCP) and custom-theme list (an XHTML fragment, not a full document). |
| `src/prefs.js` | Defaults for `extensions.yaobian.*`, including MCP off by default and an empty default token. |
| `src/manifest.json` | Plugin manifest, including `update_url`. |
| `src/gen_themes.py` | Projects 36 palettes from the VS Code edition and hand-writes the Zotero-exclusive High Contrast family to generate `themes.js`. |
| `src/gen_icons.py` | Regenerates icons from source images (not run by `build.py`). |
| `updates.json` | Update manifest fetched by Zotero, at the repository root; **not packaged into the xpi**. |
| `build.py` | Build script. |
| `tests/restore.test.mjs` | Lifecycle tests: when preferences are handed back or preserved on disable, quit, uninstall and upgrade/downgrade. |
| `tests/high-contrast.test.mjs` | High Contrast contrast targets, palette variables, selected states and the regression guard that native icons are not overridden (the exact title-bar pill block is the only exemption). |
| `tests/titlebar-toggle.test.mjs` | Compatibility pill for Zotero Style's title-bar toggle: scope, action labels and moon/sun, self-contained SVGs, all-family contrast, hover/pressed/focus/reduced-motion and main-window wiring. |
| `tests/custom-themes.test.mjs` | Palette engine: defaults/blending, WCAG blockers and advisories, revision history, concurrent conflicts, rollback, deletion/history cleanup and storage parsing. |
| `tests/mcp.test.mjs` | MCP protocol handshake, notifications, ping, tool list/schema, tool calls, unknown methods and error paths. |
| `tests/bootstrap-mcp.test.mjs` | Runtime integration: token auth, Origin/Host/body-size checks, ten-tool calls, atomic-write failures, dynamic menus/pane, hot refresh and uninstall boundaries. |
| `docs/pane.png` | Real settings-pane screenshot at the top of the README (Zotero 11.0, MCP on, Warm Rice light custom theme active). |
| `docs/images/*.png` | Tutorial screenshots: real library and settings windows, Warm Rice light/dark, High Contrast, the title-bar pill in light/dark; `mcp-*.png` and `custom-themes.png` carry explanatory callout numbers. |

`updates.json` is the file `update_url` in the manifest points to. It is maintained by hand outside `src/`, so `build.py` does not package it into the xpi, and editing it does not affect the `update_hash` it declares for the release. Each release must update its `update_link` and `update_hash` together.

## License

[MIT](LICENSE). See [NOTICE.md](NOTICE.md) for third-party attribution and [CONTRIBUTORS.md](CONTRIBUTORS.md) for contributors.
