/* 窑变 (Yaobian) for Zotero -- bootstrap.js
 *
 * Four jobs, all riding on things Zotero already owns:
 *
 *   1. 主题家族 -- writes exactly two custom themes into Zotero's own
 *      reader-theme store (SyncedSettings "readerCustomThemes"): the picked
 *      family's light and dark pair. The reader's native swatch list then
 *      shows just those two, so it stays usable no matter how many families
 *      we ship. Themes we own are tagged with our own ids and are the only
 *      entries we ever touch -- hand-made ones ("绿", "青", ...) survive.
 *
 *   2. 深浅 -- sets Zotero's own appearance pref, browser.theme.toolbar-theme
 *      (2 = 跟随系统, 1 = 浅色, 0 = 深色). The reader resolves its scheme from
 *      the window's prefers-color-scheme media query, so flipping this one
 *      pref recolours the library AND every open reader, live.
 *
 *   3. 界面 -- injects a <style> into each main window that maps the picked
 *      family's VS Code role colours onto Zotero's --material-* / --fill-* /
 *      --accent-* variables. This is what used to need a hand-written
 *      userChrome.css plus a restart; here it is hot.
 *
 *   4. 壁纸与毛玻璃 -- optionally paints a user-chosen image behind the pane
 *      stack and turns the surfaces translucent so it shows through, with
 *      backdrop-filter on the toolbars for the frosted look. The design
 *      (layer element, the surface list, the single opacity knob) follows
 *      endoretic/zotero-wallpaper, MIT -- see NOTICE.md.
 *
 * The reader theme object is only ever {id, label, background, foreground}
 * plus an optional invertImages -- see ThemePopup.handleSave in
 * resource/reader/reader.js.
 */

var Yaobian;

const YB_FAMILY_PREF = "extensions.yaobian.family";
const YB_LIGHT_ID = "custom-yaobian-light";
const YB_DARK_ID = "custom-yaobian-dark";
const YB_SCHEME_PREF = "browser.theme.toolbar-theme"; // 2 auto / 1 light / 0 dark
const YB_MENU_ID = "yaobian-menu";
const YB_CHROME_ID = "yaobian-chrome";
const YB_WALLPAPER_ID = "yaobian-wallpaper";
const YB_PANE_ID = "yaobian-pane";
const YB_XHTML_NS = "http://www.w3.org/1999/xhtml";
// 设置 is its own top-level XUL window (windowtype "zotero:pref", root id
// #zotero-prefs), not a child of the main window. Everything here used to be
// scoped to #main-window, so that window got Zotero's stock palette -- even
// the pane this plugin lives in.
const YB_PREFS_ID = "zotero-prefs";
const YB_CHROME_ROOTS = ["main-window", YB_PREFS_ID];

const YB_WP_PATH = "extensions.yaobian.wallpaper.path";
const YB_WP_ON = "extensions.yaobian.wallpaper.enabled";
const YB_WP_OPACITY = "extensions.yaobian.wallpaper.opacity";
// One knob drives 界面半透明程度 and the blur radius together, like
// zotero-wallpaper's slider: 0 = 完全不透明（等于没开壁纸）, 90 = 几乎只剩图.
const YB_WP_STEPS = [0, 15, 30, 45, 60, 75, 90];
const YB_WP_DEFAULT_OPACITY = 30;

/* Zotero 自己那三项被接管的偏好：写进去之前先记原值（见 prefSnapshot()）。
 * 它们都不在 extensions.yaobian.* 下，也都不在 prefs.js 里声明 —— 声明了默认值
 * 就等于永远"记过"，快照再也存不进去。 */
const YB_SAVED_PREFIX = "extensions.yaobian.saved.";
const YB_OWNED_PREFS = [
	["extensions.zotero.reader.lightTheme", YB_SAVED_PREFIX + "reader.lightTheme"],
	["extensions.zotero.reader.darkTheme", YB_SAVED_PREFIX + "reader.darkTheme"],
	[YB_SCHEME_PREF, YB_SAVED_PREFIX + "toolbar-theme"],
];
// 禁用之后再启用要不要把配色接回来，看这个标记；退出/升级不置它。
const YB_REAPPLY_PREF = "extensions.yaobian.reapply";
// Firefox bootstrap API 的 reason（Zotero 传的是同一套数字，别的插件都用
// `reason === APP_SHUTDOWN` 这么判）：1 启动 / 2 退出 / 3 启用 / 4 禁用 /
// 5 安装 / 6 卸载 / 7 升级 / 8 降级。
const YB_REASON_DISABLE = 4;
const YB_REASON_UNINSTALL = 6;
// 禁用时把当时选的深浅也记下来，重新启用时接回；退出/升级不记。
const YB_REAPPLY_SCHEME_PREF = "extensions.yaobian.reapply-scheme";

// AI 配色（MCP）只监听回环地址；令牌和开关都是插件自己的偏好。
const YB_MCP_ENABLED_PREF = "extensions.yaobian.mcp.enabled";
const YB_MCP_TOKEN_PREF = "extensions.yaobian.mcp.token";
const YB_MCP_PATH = "/yaobian/mcp";
const YB_MCP_ADDRESS = "http://127.0.0.1:23119" + YB_MCP_PATH;
const YB_MCP_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:[0-9]{1,5})?$/i;
const YB_MCP_WALLPAPER_WARNING = "壁纸已开启：实际对比度取决于图片；配色门槛只按不透明纸面计算。";

// 自定义主题库只在 bootstrap 里持有；磁盘是唯一持久来源。首次加载前为 null。
let ybCustomState = null;
let ybStoreReady = false;
let ybMcpEndpoint = null;
let ybMcpTail = Promise.resolve();

function ybLog(msg) {
	Zotero.debug("[窑变] " + msg);
}

/* Zotero.Prefs.get/set do `pref = global ? pref : "extensions.zotero." + pref`
 * (xpcom/prefs.js). Ours live under extensions.yaobian.*, outside that branch,
 * so they MUST go through here -- a bare Zotero.Prefs.get() would silently read
 * a phantom key and return undefined. Same trap as browser.theme.toolbar-theme.
 * (Zotero's own reader.lightTheme / reader.darkTheme *are* under that branch,
 * so those keep the plain calls.) */
function ybGet(key) {
	return Zotero.Prefs.get(key, true);
}

function ybSet(key, value) {
	return Zotero.Prefs.set(key, value, true);
}

/* ------------------------------------------------ AI 配色：本机状态、文件与队列 */

/* 随机数只用于库内标识和本机 MCP 令牌。优先用 Web Crypto；非常老的
 * Gecko 没有 crypto.getRandomValues 时退到 Zotero 自带的系统随机源。令牌
 * 只在偏好与设置窗复制按钮之间流转，不写日志、不进工具结果。 */
function ybRandomBytes(length) {
	let bytes = new Uint8Array(length);
	let webCrypto = null;
	try {
		webCrypto = typeof crypto !== "undefined" ? crypto : globalThis.crypto;
	} catch (e) {}
	if (webCrypto && typeof webCrypto.getRandomValues === "function") {
		webCrypto.getRandomValues(bytes);
		return bytes;
	}
	let generator = Components.classes["@mozilla.org/security/random-generator;1"]
		.getService(Components.interfaces.nsIRandomGenerator);
	let raw = generator.generateRandomBytes(length);
	for (let i = 0; i < length; i++) {
		bytes[i] = raw[i] & 255;
	}
	return bytes;
}

function ybHex(bytes) {
	let out = "";
	for (let i = 0; i < bytes.length; i++) {
		out += (bytes[i] & 255).toString(16).padStart(2, "0");
	}
	return out;
}

function ybBase64Url(bytes) {
	let alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		let a = bytes[i] & 255;
		let b = i + 1 < bytes.length ? bytes[i + 1] & 255 : 0;
		let c = i + 2 < bytes.length ? bytes[i + 2] & 255 : 0;
		let n = (a << 16) | (b << 8) | c;
		out += alphabet[(n >> 18) & 63] + alphabet[(n >> 12) & 63];
		if (i + 1 < bytes.length) out += alphabet[(n >> 6) & 63];
		if (i + 2 < bytes.length) out += alphabet[n & 63];
	}
	return out;
}

function ybCustomStorePath() {
	let dir = Zotero.DataDirectory && Zotero.DataDirectory.dir;
	if (typeof dir !== "string" || !dir) {
		throw new Error("Zotero data directory is unavailable");
	}
	let sep = dir.includes("\\") && !dir.includes("/") ? "\\" : "/";
	return dir.replace(/[\\/]+$/, "") + sep + "yaobian-themes.json";
}

function ybIo() {
	let io = typeof IOUtils !== "undefined" ? IOUtils : globalThis.IOUtils;
	if (!io) {
		throw new Error("IOUtils is unavailable");
	}
	return io;
}

function ybIsNotFound(e) {
	if (!e) return false;
	return (
		e.name === "NotFoundError" ||
		/NS_ERROR_FILE_NOT_FOUND|NS_ERROR_FILE_UNRECOGNIZED_PATH/.test(
			String(e.message || e)
		)
	);
}

/* 文件是主题库的唯一持久来源。读不到/损坏时绝不用空库覆盖它：
 * 缺文件 = 正常空库；坏存档先改名保留原字节；改名都失败就只用只读空库。 */
async function ybLoadCustomStore() {
	let C = Yaobian.customEngine;
	ybCustomState = C.emptyStore();
	ybStoreReady = false;
	Yaobian.customThemes = ybCustomState.themes;
	let path = ybCustomStorePath();
	let io = ybIo();
	let text;
	try {
		text = await io.readUTF8(path);
	} catch (e) {
		if (ybIsNotFound(e)) {
			ybStoreReady = true; // 第一次运行：还没有文件，不主动写。
			return;
		}
		Zotero.logError(e);
		ybLog("custom theme library could not be read; edits are disabled to protect it");
		return;
	}
	let parsed = C.parseStore(text);
	if (parsed.ok) {
		ybCustomState = parsed.state;
		Yaobian.customThemes = ybCustomState.themes;
		ybStoreReady = true;
		return;
	}
	Zotero.logError(new Error("[窑变] invalid custom theme library: " + parsed.error.code));
	let stamp = new Date().toISOString().replace(/[:.]/g, "-");
	let base = path.replace(/yaobian-themes\.json$/i, "");
	let backup = base + "yaobian-themes.corrupt-" + stamp + ".json";
	try {
		await io.move(path, backup, { noOverwrite: true });
	} catch (e) {
		Zotero.logError(e);
		ybLog("damaged custom theme library could not be preserved; original left untouched, edits disabled");
		return;
	}
	// 损坏原件已经原样移到带时间戳的副本里；之后的新库写回正常文件名，副本不再动。
	ybStoreReady = true;
	ybLog("damaged custom theme library preserved as " + backup);
}

function ybStoreWriteFailure() {
	return {
		ok: false,
		error: {
			code: "STORE_WRITE_FAILED",
			message: ybStoreReady
				? "无法保存自定义主题库，本次更改没有生效；磁盘上的旧文件保留原样。"
				: "自定义主题库当前受保护（读取或隔离损坏文件失败），本次更改没有生效。",
		},
	};
}

/* 先写同目录临时文件，再由 IOUtils 原子换名。只有这一步成功才替换内存；
 * 失败时调用者拿到的仍是旧 ybCustomState，界面因此不会被半边新状态染色。 */
async function ybPersistCustomState(next) {
	let C = Yaobian.customEngine;
	if (!C || !ybStoreReady || !ybCustomState) {
		return ybStoreWriteFailure();
	}
	let io;
	let path;
	try {
		io = ybIo();
		path = ybCustomStorePath();
	} catch (e) {
		Zotero.logError(e);
		return ybStoreWriteFailure();
	}
	let tmp = path + "." + ybHex(ybRandomBytes(8)) + ".tmp";
	try {
		await io.writeUTF8(path, C.serializeStore(next), { tmpPath: tmp, flush: true });
	} catch (e) {
		Zotero.logError(e);
		try {
			await io.remove(tmp, { ignoreAbsent: true });
		} catch (ignored) {}
		return ybStoreWriteFailure();
	}
	ybCustomState = next;
	Yaobian.customThemes = ybCustomState.themes;
	return { ok: true };
}

function ybReservedNames() {
	let names = [];
	for (let family of Yaobian.themes) {
		names.push(family.name);
		if (family.nameEn) names.push(family.nameEn);
	}
	return names;
}

function ybNewCustomId(C) {
	for (let attempt = 0; attempt < 32; attempt++) {
		let id = "custom-" + ybHex(ybRandomBytes(6));
		if (!C.findTheme(ybCustomState, id)) return id;
	}
	throw new Error("could not allocate a unique custom theme id");
}

function ybSerial(task) {
	let run = ybMcpTail.then(task, task);
	ybMcpTail = run.then(
		() => undefined,
		() => undefined
	);
	return run;
}

/* 所有 MCP 调用（包括只读）共用一条队列；界面的删除和应用也走这里，
 * 避免 AI 写入与手动切换在 await 之间互相踩内存状态。 */
function ybCallMcpTool(name, args) {
	return ybSerial(async () => {
		try {
			return await ybDispatchTool(name, args);
		} catch (e) {
			Zotero.logError(e);
			throw e;
		}
	});
}

/* 内置只读；自定义来自独立的本地库。Yaobian.themes 始终只装 37 个内置，
 * 旧的生命周期测试与交还逻辑不需要知道自定义库存在。 */
function ybAllFamilyEntries() {
	let entries = Yaobian.themes.map((f) => ({
		id: f.id,
		name: f.name,
		nameEn: f.nameEn || "",
		source: "builtin",
	}));
	for (let t of Yaobian.customThemes || []) {
		entries.push({
			id: t.id,
			name: t.name,
			nameEn: "",
			source: "custom",
			revision: t.revision,
		});
	}
	return entries;
}

function ybFamilyLabel(entry) {
	let label = entry.nameEn ? entry.name + "  " + entry.nameEn : entry.name;
	return entry.source === "custom" ? label + "（自定义）" : label;
}

function ybFamilyById(familyId) {
	let builtin = Yaobian.themes.find((f) => f.id === familyId);
	if (builtin) return builtin;
	let C = Yaobian.customEngine;
	if (!C || !ybCustomState) return null;
	let theme = C.findTheme(ybCustomState, familyId);
	return theme ? C.toFamily(theme) : null;
}

function ybRefreshFamilyViews() {
	for (let win of Zotero.getMainWindows()) {
		if (!win.ZoteroPane) continue;
		try {
			rebuildFamilyMenu(win);
		} catch (e) {
			Zotero.logError(e);
		}
	}
	// syncMenu 会勾上当前项并通知设置窗（含下拉与自定义主题列表）。
	syncMenu();
}

/* v0.1/0.2 read and wrote the family pref through Zotero.Prefs *without*
 * global=true, so it landed one level too deep, at
 * extensions.zotero.extensions.yaobian.family. That was self-consistent
 * (same wrong key on both sides) so it worked -- and hid the bug. Carry the
 * value over once, then drop the phantom. */
function migratePhantomFamilyPref() {
	let phantom = "extensions.zotero." + YB_FAMILY_PREF;
	if (!Services.prefs.prefHasUserValue(phantom)) {
		return;
	}
	let value = Services.prefs.getStringPref(phantom, "");
	if (value && !ybGet(YB_FAMILY_PREF)) {
		ybSet(YB_FAMILY_PREF, value);
		ybLog("migrated family pref from " + phantom + " -> " + value);
	}
	Services.prefs.clearUserPref(phantom);
}

/* ------------------------------- 接管 Zotero 自己的偏好（issue #1） */

/* 主题插件改的不只是自己的东西。除 extensions.yaobian.*，它还写三项**属于
 * Zotero** 的偏好，而 Zotero 在插件没了以后照样照它们渲染：
 *
 *     extensions.zotero.reader.lightTheme     applyFamily()
 *     extensions.zotero.reader.darkTheme      applyFamily()
 *     browser.theme.toolbar-theme             applyScheme()
 *
 * 这就是 issue #1：禁用了、卸掉了，阅读器还是窑变的配色、界面还是深色，而且
 * 界面上没有任何地方能把它们改回去。所以每次写入之前先记一次原值，交还时把
 * 原值放回去 —— 不是挑一个"看起来正常"的值，是它原来的那一个。
 *
 * 记录存在一个字符串偏好里：没有 = 从没记过（不动），"none" = 原本就没有用户
 * 值（要从头上抹掉），其余是 "<类型>:<值>"。类型必须记：两个阅读器主题是
 * string，browser.theme.toolbar-theme 是 int，拿 getStringPref 读 int 会抛。 */
function prefSnapshot(name) {
	if (!Services.prefs.prefHasUserValue(name)) {
		return "none";
	}
	switch (Services.prefs.getPrefType(name)) {
		case 64: // nsIPrefBranch.PREF_INT
			return "int:" + Services.prefs.getIntPref(name);
		case 128: // nsIPrefBranch.PREF_BOOL
			return "bool:" + Services.prefs.getBoolPref(name);
		default: { // nsIPrefBranch.PREF_STRING
			let value = Services.prefs.getStringPref(name, "");
			// 指向我们自己的主题的那条不是"用户原来的"：从 0.4.x 升上来的人，
			// reader.lightTheme 里存的正是我们的 id，记下来等于把问题存成答案。
			if (value === YB_LIGHT_ID || value === YB_DARK_ID) {
				return "none";
			}
			return "string:" + value;
		}
	}
}

/* 先记先赢。从记下到交还之间，这三个偏好里看到的一直是我们的值；每次 apply 都
 * 重记一遍，就等于把窑变的配色归档成"用户原来用的"。 */
function rememberPref(name, savedKey) {
	if (ybGet(savedKey) !== undefined) {
		return;
	}
	ybSet(savedKey, prefSnapshot(name));
}

function rememberOwnedPref(name) {
	let pair = YB_OWNED_PREFS.find((p) => p[0] === name);
	if (!pair) {
		// 名字写错的话快照会静默地永不发生，问题要等到卸载那天才现形。
		throw new Error("not an owned preference: " + name);
	}
	rememberPref(pair[0], pair[1]);
}

function restorePref(name, savedKey) {
	let saved = ybGet(savedKey);
	if (saved === undefined) {
		return false;
	}
	Services.prefs.clearUserPref(savedKey);
	if (saved === "none") {
		Services.prefs.clearUserPref(name);
		return true;
	}
	let split = saved.indexOf(":");
	let type = saved.slice(0, split);
	let value = saved.slice(split + 1);
	if (type === "int") {
		Services.prefs.setIntPref(name, parseInt(value, 10));
	} else if (type === "bool") {
		Services.prefs.setBoolPref(name, value === "true");
	} else {
		Services.prefs.setStringPref(name, value);
	}
	return true;
}

/* 只删我们两个固定 id 的条目，用户自己手写的主题原样留着。不能拿
 * pushToOpenReaders() 干这个：它最后会无条件把我们的 id 重新选上，正好反着来。 */
function dropOwnedThemes() {
	let libraryID = Zotero.Libraries.userLibraryID;
	let existing = Zotero.SyncedSettings.get(libraryID, "readerCustomThemes");
	if (!Array.isArray(existing)) {
		return;
	}
	let next = existing.filter((t) => t.id !== YB_LIGHT_ID && t.id !== YB_DARK_ID);
	if (next.length === existing.length) {
		return;
	}
	for (let reader of Zotero.Reader._readers) {
		try {
			reader._internalReader.setCustomThemes(
				Components.utils.cloneInto(next, reader._iframeWindow)
			);
		} catch (e) {
			Zotero.logError(e);
		}
	}
	Zotero.SyncedSettings.set(libraryID, "readerCustomThemes", next).catch((e) =>
		Zotero.logError(e)
	);
}

/* 先还偏好，再删条目 —— 顺序有讲究。Zotero 自己会清理（reader.js
 * onSaveCustomThemes）：reader.lightTheme / darkTheme 指向的自定义主题一旦从
 * 列表里消失，它就把偏好 clear 掉。先删条目，刚还回去的用户原选择会被这一下
 * 正好盖掉。
 *
 * SyncedSettings.set 是异步的，而 shutdown() 不能 await。写库语句在第一个 await
 * 之前就排进 Zotero 的数据库队列，所以删条目照样落库；可能丢的是 _cache 更新和
 * Notifier 广播。因此**用户看得见的偏好还原必须同步做完**，不能指望这一段。 */
function revertZoteroPrefs() {
	for (let [name, savedKey] of YB_OWNED_PREFS) {
		try {
			restorePref(name, savedKey);
		} catch (e) {
			Zotero.logError(e);
		}
	}
	try {
		dropOwnedThemes();
	} catch (e) {
		Zotero.logError(e);
	}
}

/* 工具菜单和面板里的"恢复 Zotero 原始配色"：东西全交还，插件留着。清掉家族偏好
 * 之后 applyChrome() 会撤掉样式表和壁纸层，界面立刻回到 Zotero 自己的样子；
 * 再选一个家族就等于重新接管 —— 那时 applyFamily() 把当下的值记成新的"原来"。 */
function restoreOriginalColors() {
	ybSet(YB_FAMILY_PREF, "");
	revertZoteroPrefs();
	refreshChrome();
	syncMenu();
	ybLog("handed the colours back to Zotero");
}


/* 0.4.2 之前没有快照，但旧版早就在用户机器上写下了我们的值：从 0.4.1 升上来
 * 的人，reader.lightTheme / darkTheme 正指着我们两个 id。那不是"用户原来的"
 * 选择，记成 none —— 否则禁用那天什么都还不回去，正是 issue #1 里升级用户的
 * 处境。toolbar-theme 认不出是谁写的（1 也可能是用户自己选的深色），但它既然
 * 跟我们的两个 id 一起出现，就按"跟随系统"交还。 */
function adoptLegacyPrefs() {
	if (ybGet(YB_SAVED_PREFIX + "reader.lightTheme") !== undefined) {
		return; // 0.4.2 之后的生命周期，快照由 apply* 负责
	}
	let light = Services.prefs.getStringPref("extensions.zotero.reader.lightTheme", "");
	let dark = Services.prefs.getStringPref("extensions.zotero.reader.darkTheme", "");
	if (light !== YB_LIGHT_ID && dark !== YB_DARK_ID) {
		return; // 我们没在这台机器上留下过配色
	}
	ybSet(YB_SAVED_PREFIX + "reader.lightTheme", prefSnapshot("extensions.zotero.reader.lightTheme"));
	ybSet(YB_SAVED_PREFIX + "reader.darkTheme", prefSnapshot("extensions.zotero.reader.darkTheme"));
	ybSet(YB_SAVED_PREFIX + "toolbar-theme", "none");
	ybLog("adopted the prefs 0.4.1 left behind");
}

function install() {}

/* 卸载时 uninstall 是第二次机会（禁用那条路在 shutdown 里已经还过一遍）。清掉
 * extensions.yaobian.*：下一次安装不该继承上一个安装的家族和壁纸。
 *
 * 但 AddonManager 在升级/降级时也会调 uninstall（reason 7/8），紧接着就启动新
 * 版本。那不是卸载：这里若照常清偏好，会把用户刚升级前的家族、深/浅、壁纸
 * 一起抹掉（开发 0.5.0 时在真机上复现了旧版无条件 uninstall 的这个
 * 问题）。只有真正的卸载（reason 6）才清理。 */
function uninstall({ id, version, rootURI } = {}, reason) {
	if (reason !== YB_REASON_UNINSTALL) {
		return;
	}
	try {
		revertZoteroPrefs();
		for (let name of Services.prefs.getChildList("extensions.yaobian.")) {
			Services.prefs.clearUserPref(name);
		}
	} catch (e) {
		Zotero.logError(e);
	}
}

async function startup({ id, version, rootURI }) {
	Yaobian = { id, version, rootURI, themes: [], customEngine: null, customThemes: [], mcpEngine: null };

	// themes.js is generated by gen_themes.py; load it into our own scope so
	// YAOBIAN_THEMES lands on Yaobian rather than on the global window.
	let scope = { Yaobian };
	try {
		Services.scriptloader.loadSubScript(rootURI + "themes.js", scope);
		Yaobian.themes = scope.YAOBIAN_THEMES || [];
	} catch (e) {
		Zotero.logError(e);
	}
	// 自定义配色引擎与 MCP JSON-RPC 层都是独立的纯模块，同样载入本 scope；它们
	// 不引用 Zotero 全局，文件、网络和渲染仍只由这份 bootstrap.js 负责。
	try {
		Services.scriptloader.loadSubScript(rootURI + "custom-themes.js", scope);
		Yaobian.customEngine = scope.YAOBIAN_CUSTOM || null;
	} catch (e) {
		Zotero.logError(e);
	}
	try {
		Services.scriptloader.loadSubScript(rootURI + "mcp.js", scope);
		Yaobian.mcpEngine = scope.YAOBIAN_MCP || null;
	} catch (e) {
		Zotero.logError(e);
	}
	if (Yaobian.customEngine) {
		try {
			await ybLoadCustomStore();
		} catch (e) {
			Zotero.logError(e);
			ybCustomState = null;
			ybStoreReady = false;
			ybLog("custom theme library could not be initialized; edits are disabled");
		}
	}
	ybLog("started, " + Yaobian.themes.length + " built-in families loaded");
	migratePhantomFamilyPref();
	// 从 0.4.1 升上来的人，pref 里还留着我们的值：先认领成"原本没有"，
	// 这样禁用/卸载时才还得回去。
	adoptLegacyPrefs();

	for (let win of Zotero.getMainWindows()) {
		if (!win.ZoteroPane) {
			continue;
		}
		addToWindow(win);
	}
	// MCP 开关默认关闭；只在这个会话里注册端点。令牌若被手动删掉，开启时补发新的。
	if (ybGet(YB_MCP_ENABLED_PREF) && Yaobian.mcpEngine && Yaobian.customEngine) {
		try {
			ybEnsureMcpToken();
			if (!ybRegisterMcpEndpoint()) ybLog("MCP is enabled in prefs but the endpoint could not be registered");
			else ybLog("local MCP endpoint listening at " + YB_MCP_ADDRESS);
		} catch (e) {
			Zotero.logError(e);
			ybUnregisterMcpEndpoint();
		}
	}
	// 设置 opens later than we do and is not a main window, so nothing else
	// would ever style it.
	Services.obs.addObserver(onChromeDocumentCreated, "chrome-document-global-created");
	refreshChrome();
	ybLog("chrome layer: " + (currentFamily() ? currentFamily().name : "none"));

	// The preferences pane reaches us through Zotero.Yaobian -- the pane's
	// inline handlers are compiled in the *window* scope, while bootstrap.js
	// runs in the bootstrap scope, so nothing here is visible to them
	// otherwise. (Contrast the pane's own script sandbox, which Zotero creates
	// with the window as prototype; that one is reachable from here, not there.)
	exposeAPI();
	await registerPane();

	// 禁用之后再启用：把配色接回来。这个标记就是为此存在的 —— 每次启动都
	// applyFamily() 会覆盖掉用户在交还之后自己手选的阅读器主题。
	if (ybGet(YB_REAPPLY_PREF)) {
		ybSet(YB_REAPPLY_PREF, false);
		let familyId = ybGet(YB_FAMILY_PREF);
		if (familyId) {
			await applyFamily(familyId, { recordHistory: false });
		}
		// applyFamily 只管家族；深/浅是另一条偏好，要单独接回。
		let scheme = ybGet(YB_REAPPLY_SCHEME_PREF);
		if (scheme === "0" || scheme === "1") {
			applyScheme(Number(scheme));
			ybSet(YB_REAPPLY_SCHEME_PREF, "");
		}
	}
}

function shutdown({ id, version, rootURI } = {}, reason) {
	// 端点、令牌、界面接管都随这份 bootstrap 实例存活；先撤 MCP，再还颜色。
	// 卸载（6）的 uninstall 会清 extensions.yaobian.*（含令牌）；自定义主题文件不动。
	ybUnregisterMcpEndpoint();
	Services.obs.removeObserver(onChromeDocumentCreated, "chrome-document-global-created");
	// chromeWindows() 而不是 getMainWindows()：设置窗口里也有我们贴的样式表，
	// 只清主窗口会让它在禁用之后继续是窑变的颜色。
	for (let win of chromeWindows()) {
		try {
			removeFromWindow(win);
		} catch (e) {
			Zotero.logError(e);
		}
	}
	ybPaneDocs.clear();
	delete Zotero.Yaobian;
	Yaobian = undefined;

	// 禁用（4）和卸载（6）要把 Zotero 自己的东西还回去 —— 那正是 issue #1：
	// 插件没了，pref 还在，界面和阅读器照旧是窑变的颜色。退出（2）和升级（7）
	// 不动：下一次启动还是我们，交还再接管只会闪一下。
	if (reason === YB_REASON_DISABLE || reason === YB_REASON_UNINSTALL) {
		if (reason === YB_REASON_DISABLE) {
			ybSet(YB_REAPPLY_PREF, true);
			// 深/浅是用户选的，重新启用时接回来；2 是"跟随系统"，不用记。
			let scheme = Number(ybGet(YB_SCHEME_PREF));
			ybSet(YB_REAPPLY_SCHEME_PREF, scheme === 0 || scheme === 1 ? String(scheme) : "");
		}
		revertZoteroPrefs();
	}
}

function onMainWindowLoad({ window }) {
	addToWindow(window);
}

function onMainWindowUnload({ window }) {
	removeFromWindow(window);
}

/* ------------------------------------------------------------------ menu */

function addToWindow(win) {
	let doc = win.document;
	if (doc.getElementById(YB_MENU_ID)) {
		return;
	}
	let toolsPopup = doc.getElementById("menu_ToolsPopup");
	if (!toolsPopup) {
		ybLog("no menu_ToolsPopup in this window, skipping menu");
		return;
	}

	let menu = doc.createXULElement("menu");
	menu.id = YB_MENU_ID;
	menu.setAttribute("label", "窑变");

	let popup = doc.createXULElement("menupopup");
	popup.id = YB_MENU_ID + "-popup";

	for (let entry of ybAllFamilyEntries()) {
		popup.appendChild(ybCreateFamilyMenuItem(doc, entry));
	}

	popup.appendChild(doc.createXULElement("menuseparator"));

	let submenu = (label) => {
		let menu = doc.createXULElement("menu");
		menu.setAttribute("label", label);
		let sub = doc.createXULElement("menupopup");
		menu.appendChild(sub);
		popup.appendChild(menu);
		return sub;
	};

	let schemePopup = submenu("深浅");
	for (let [label, value] of [["跟随系统", 2], ["浅色", 1], ["深色", 0]]) {
		let item = doc.createXULElement("menuitem");
		item.setAttribute("type", "radio");
		item.setAttribute("label", label);
		item.setAttribute("data-yaobian-scheme", String(value));
		item.addEventListener("command", () => applyScheme(value));
		schemePopup.appendChild(item);
	}

	let wpPopup = submenu("壁纸");
	let choose = doc.createXULElement("menuitem");
	choose.setAttribute("label", "选择图片…");
	choose.addEventListener("command", () => chooseWallpaper());
	wpPopup.appendChild(choose);

	let clear = doc.createXULElement("menuitem");
	clear.setAttribute("label", "清除");
	clear.addEventListener("command", () => clearWallpaper());
	wpPopup.appendChild(clear);

	wpPopup.appendChild(doc.createXULElement("menuseparator"));

	let enabled = doc.createXULElement("menuitem");
	enabled.setAttribute("type", "checkbox");
	enabled.setAttribute("label", "启用");
	enabled.setAttribute("data-yaobian-wp-enabled", "1");
	enabled.addEventListener("command", () => setWallpaperEnabled(!ybGet(YB_WP_ON)));
	wpPopup.appendChild(enabled);

	wpPopup.appendChild(doc.createXULElement("menuseparator"));

	let opacityMenu = doc.createXULElement("menu");
	opacityMenu.setAttribute("label", "透明度");
	let opacityPopup = doc.createXULElement("menupopup");
	for (let value of YB_WP_STEPS) {
		let item = doc.createXULElement("menuitem");
		item.setAttribute("type", "radio");
		item.setAttribute("label", value + "%");
		item.setAttribute("data-yaobian-wp-opacity", String(value));
		item.addEventListener("command", () => setWallpaperOpacity(value));
		opacityPopup.appendChild(item);
	}
	opacityMenu.appendChild(opacityPopup);
	wpPopup.appendChild(opacityMenu);

	popup.appendChild(doc.createXULElement("menuseparator"));

	// 交还 Zotero 自己的配色。东西全还回去，插件留着 —— 想再接管就再选一个
	// 家族。issue #1 里的人要的正是这个：他们的界面已经改不回去了。
	let restore = doc.createXULElement("menuitem");
	restore.setAttribute("label", "恢复 Zotero 原始配色");
	restore.addEventListener("command", () => restoreOriginalColors());
	popup.appendChild(restore);

	menu.appendChild(popup);
	toolsPopup.appendChild(menu);
	syncMenu(win);
	applyChrome(win);
}

/* 家族项是弹出菜单里唯一带 data-yaobian-family 的直接子项，顺序固定在内置
 * 之后的自定义段。重建只动这一段，深浅/壁纸子菜单与“恢复原始配色”原封不动。 */
function ybCreateFamilyMenuItem(doc, entry) {
	let item = doc.createXULElement("menuitem");
	item.setAttribute("type", "radio");
	item.setAttribute("data-yaobian-family", entry.id);
	item.setAttribute("label", ybFamilyLabel(entry));
	item.addEventListener("command", () => ybRequestApply(entry.id));
	return item;
}

function rebuildFamilyMenu(win) {
	let doc = win.document;
	let popup = doc.getElementById(YB_MENU_ID + "-popup");
	if (!popup) return;
	let old = Array.from(popup.children || []).filter(
		(node) => node.hasAttribute && node.hasAttribute("data-yaobian-family")
	);
	let anchor = old.length ? old[old.length - 1].nextSibling : popup.firstChild;
	for (let node of old) node.remove();
	for (let entry of ybAllFamilyEntries()) {
		popup.insertBefore(ybCreateFamilyMenuItem(doc, entry), anchor);
	}
}

function ybRequestApply(familyId) {
	return ybSerial(() => applyFamily(familyId));
}

function removeFromWindow(win) {
	let menu = win.document.getElementById(YB_MENU_ID);
	if (menu) {
		menu.remove();
	}
	let style = win.document.getElementById(YB_CHROME_ID);
	if (style) {
		style.remove();
	}
	let layer = win.document.getElementById(YB_WALLPAPER_ID);
	if (layer) {
		layer.remove();
	}
}

function syncMenu(win) {
	let family = ybGet(YB_FAMILY_PREF);
	// Second arg = global: Zotero.Prefs prefixes with extensions.zotero. by
	// default, and browser.theme.toolbar-theme lives outside that branch.
	let scheme = String(ybGet(YB_SCHEME_PREF));
	let wins = win ? [win] : Zotero.getMainWindows();
	for (let w of wins) {
		if (!w.ZoteroPane) {
			continue;
		}
		for (let item of w.document.querySelectorAll("[data-yaobian-family]")) {
			item.setAttribute(
				"checked",
				String(item.getAttribute("data-yaobian-family") === family)
			);
		}
		for (let item of w.document.querySelectorAll("[data-yaobian-scheme]")) {
			item.setAttribute(
				"checked",
				String(item.getAttribute("data-yaobian-scheme") === scheme)
			);
		}
		let on = String(!!ybGet(YB_WP_ON));
		let opacity = String(ybGet(YB_WP_OPACITY));
		for (let item of w.document.querySelectorAll("[data-yaobian-wp-enabled]")) {
			item.setAttribute("checked", on);
		}
		for (let item of w.document.querySelectorAll("[data-yaobian-wp-opacity]")) {
			item.setAttribute(
				"checked",
				String(item.getAttribute("data-yaobian-wp-opacity") === opacity)
			);
		}
	}
	// Every mutator already ends in syncMenu(), so this is the one place that
	// keeps the preferences pane in step with the Tools menu. Both are views
	// onto the same prefs; neither owns the state.
	notifyPane();
}

/* ------------------------------------------------------------ wallpaper */

async function chooseWallpaper() {
	// Zotero.FilePicker does not exist -- the picker is only reachable as an
	// ES module (Zotero 10's replacement for the old nsIFilePicker).
	let { FilePicker } = ChromeUtils.importESModule(
		"chrome://zotero/content/modules/filePicker.mjs"
	);
	let picker = new FilePicker();
	picker.init(
		Zotero.getMainWindows().find((w) => w.ZoteroPane),
		"选择背景图片",
		picker.modeOpen
	);
	picker.appendFilter("图片", "*.avif; *.bmp; *.gif; *.jpg; *.jpeg; *.png; *.webp");
	if ((await picker.show()) !== picker.returnOK) {
		return;
	}
	ybSet(YB_WP_PATH, picker.file);
	ybSet(YB_WP_ON, true);
	if (!ybGet(YB_WP_OPACITY)) {
		ybSet(YB_WP_OPACITY, YB_WP_DEFAULT_OPACITY);
	}
	refreshChrome();
	syncMenu();
	ybLog("wallpaper -> " + picker.file);
}

function clearWallpaper() {
	ybSet(YB_WP_PATH, "");
	ybSet(YB_WP_ON, false);
	refreshChrome();
	syncMenu();
}

function setWallpaperEnabled(on) {
	ybSet(YB_WP_ON, !!on);
	refreshChrome();
	syncMenu();
}

function setWallpaperOpacity(value) {
	ybSet(YB_WP_OPACITY, value);
	refreshChrome();
	syncMenu();
}

/* --------------------------------------------------------------- chrome */

/* The main window's colour contract, reverse-engineered in
 * zotero-usertheme-chrome-css: ~20 variables on the root element drive
 * everything, and they inherit through shadow roots, so overriding the root
 * is enough. --material-border is a whole shorthand, not a width.
 *
 * This lives at author level (a <style> in the window) rather than user
 * level (userChrome.css). Zotero's own root rules are author-normal, so
 * coming later in document order wins. Anything left in a userChrome.css
 * is user level and would still beat us -- hence the note in README.md.
 *
 * Scoped to #main-window, not :root: Zotero copies main-window <style>
 * elements into sub-documents (readers, note editor), and those documents
 * have their own --color-* palette we must not stomp on. #main-window does
 * not match them.
 */

function mix(color, percent) {
	return "color-mix(in srgb, " + color + " " + percent + "%, transparent)";
}

function blend(color, percent, into) {
	return "color-mix(in srgb, " + color + " " + percent + "%, " + into + ")";
}

function palette(role, wp) {
	// wp = { opacity } while a wallpaper is showing; surfaces then go
	// translucent so the image comes through, and toolbars stay twice as
	// opaque as the rest so text on them keeps its contrast.
	//
	// Popups deliberately do NOT go translucent: XUL menupopups are separate
	// native windows, so there is no wallpaper behind them to blend with --
	// they would just show the desktop through the menu.
	let surface = (c) => (wp ? mix(c, 100 - wp.opacity) : c);
	let bar = (c) => (wp ? mix(c, 100 - wp.opacity / 2) : c);
	return [
		// -- 调色板：全部来自该家族的 VS Code 角色色
		"--yb-bg: " + surface(role.background),
		"--yb-side: " + surface(role.side),
		"--yb-toolbar: " + bar(role.side),
		"--yb-tab: " + surface(role.tab),
		"--yb-surface: " + role.surface,
		"--yb-ink: " + role.foreground,
		"--yb-ink-2: " + role.ink2,
		"--yb-ink-3: " + role.ink3,
		"--yb-line: " + role.line,
		"--yb-accent: " + role.accent,
		"--yb-select: " + role.select,
		// 选中行的文字：普通家族沿用主题自己的前景墨色；高对比度深色
		// 选中底是深蓝，文字用白色 onSelect（亮琥珀强调色底仍是黑字）。
		"--yb-on-select: " + (role.onSelect || role.foreground),
		// 斑马纹：普通家族在底色上掺 4% 墨色，保留行与行的轻微区分；高对比
		// 家族显式给背景色，奇数行、偶数行都是同一张纯黑/纯白纸。
		"--yb-stripe: " + (role.stripe || blend(role.foreground, 4, role.background)),
		// -- 派生：投影来的家族不必逐个手调；手写家族（高对比度）可以给
		// azure / quaternary / quinary 显式值，缺省时仍走原来的混色公式。
		"--yb-menu: " + mix(role.surface, 92),
		"--yb-azure: " + (role.azure || blend(role.accent, 70, role.background)),
		"--yb-quaternary: " + (role.quaternary || blend(role.foreground, 16, role.background)),
		"--yb-quinary: " + (role.quinary || blend(role.foreground, 9, role.background)),
	].concat(role.onAccent ? [
		// 高对比度家族的强调色是亮琥珀/深蓝，底色上的字不能沿用 Zotero 默认的
		// 白字：--color-accent-text 管选中项和列表，--accent-white 管默认按钮与
		// 输入框选区。两者换成家族指定的前景色；焦点环改由强调色自己画，
		// 否则黑底上的黑色外环会直接消失。其它家族不产出这几项，保持原样。
		"--yb-on-accent: " + role.onAccent,
		"--color-accent-text: " + role.onAccent,
		"--accent-white: " + role.onAccent,
		"--color-focus-outer-border: " + role.accent,
	] : []);
}

const YB_MAPPING = [
	// -- 面
	"--material-background: var(--yb-bg)",
	"--material-sidepane: var(--yb-side)",
	"--material-toolbar: var(--yb-toolbar)",
	"--material-tabbar: var(--yb-tab)",
	"--material-menu: var(--yb-menu)",
	// Zotero 11 的虚拟列表用 --material-stripe 画奇数行，不映射它就会露出
	// Zotero 自带灰（白底上的 whitesmoke / 黑底上的 #292929），与所选家族无关。
	"--material-stripe: var(--yb-stripe)",
	"--material-border: 1px solid var(--yb-line)",
	"--material-accent: var(--yb-accent)",
	// -- 字
	"--fill-primary: var(--yb-ink)",
	"--fill-secondary: var(--yb-ink-2)",
	"--fill-tertiary: var(--yb-ink-3)",
	"--fill-quaternary: var(--yb-quaternary)",
	"--fill-quinary: var(--yb-quinary)",
	// -- 强调色：选中 / 链接 / 进度
	"--color-accent: var(--yb-accent)",
	"--color-background: var(--yb-bg)",
	"--accent-blue: var(--yb-accent)",
	"--accent-azure: var(--yb-azure)",
	// -- Firefox 侧：弹窗与窗口底色
	"--arrowpanel-background: var(--yb-surface)",
	"--arrowpanel-color: var(--yb-ink)",
	"--arrowpanel-border-color: var(--yb-line)",
	"--toolbar-bgcolor: var(--yb-toolbar)",
	"--toolbar-color: var(--yb-ink)",
	"--lwt-accent-color: var(--yb-toolbar)",
	"--lwt-selected-tab-background-color: var(--yb-bg)",
	"--tabpanel-background-color: var(--yb-bg)",
];

/* Everything that paints its own opaque background instead of following
 * --material-*. Without this the wallpaper is simply hidden behind these.
 * Selector list adapted from endoretic/zotero-wallpaper (MIT) -- see
 * NOTICE.md. Kept as-is rather than re-derived: it is the empirically
 * tested answer for Zotero 10's pane stack. */
const YB_GLASS_SURFACES = [
	"#tabs-deck", "#tabs-deck > browser", "#tabs-deck > iframe", "#zotero-pane",
	"#zotero-pane #zotero-trees", "#zotero-pane #zotero-layout-switcher",
	"#zotero-pane #zotero-collections-pane",
	"#zotero-pane #zotero-collections-tree-container",
	"#zotero-pane #zotero-tag-selector-container",
	"#zotero-pane #zotero-items-pane-container", "#zotero-pane #zotero-items-pane",
	"#zotero-pane #zotero-items-tree", "#zotero-pane #zotero-item-pane",
	"#zotero-pane #zotero-item-pane-content",
	"#zotero-pane .virtualized-table-container", "#zotero-pane .virtualized-table",
	"#zotero-pane .virtualized-table-header", "#zotero-pane .virtualized-table .body",
	"#zotero-pane .item-pane-content", "#zotero-pane .zotero-view-item-main",
	"#zotero-pane .item-details", "#zotero-pane item-details",
];

function wallpaperCSS(wp) {
	// The frosted part. depth scales with the transparency knob so the two
	// feel like one control: 30% -> 4px (the value zotero-wallpaper ships).
	let blur = Math.max(2, Math.round(wp.opacity / 7));
	let list = (sels, body) => sels.map((s) => "#main-window " + s).join(",\n") + " {\n" + body + "\n}\n";
	return (
		list(YB_GLASS_SURFACES, "\tbackground-color: transparent !important;\n\tbackground-image: none !important;") +
		list(
			[
				"#zotero-pane .virtualized-table .row:not(.selected):not(:hover)",
				"#zotero-pane .virtualized-table .row:not(.selected):not(:hover) .cell",
			],
			"\tbackground-color: transparent !important;"
		) +
		list(
			[".zotero-toolbar", "#zotero-context-pane-sidenav"],
			"\tbackdrop-filter: blur(" + blur + "px);"
		)
	);
}

/* The wallpaper layer itself. #zotero-pane-stack is already position:relative
 * in Zotero 10, so all this adds is the isolation that gives backdrop-filter
 * something of its own to sample. */
const YB_LAYER_CSS =
	"#main-window #zotero-pane-stack {\n\tisolation: isolate;\n}\n" +
	"#main-window #" + YB_WALLPAPER_ID + " {\n" +
	"\tposition: absolute;\n\tinset: 0;\n\tz-index: 0;\n" +
	"\toverflow: hidden;\n\tpointer-events: none;\n}\n" +
	"#main-window #" + YB_WALLPAPER_ID + " > div {\n\tposition: absolute;\n\tinset: 0;\n}\n" +
	// Lift the siblings above the layer. The tooltip is deliberately left
	// out: it is position:fixed, and forcing `relative` onto it (which a
	// blanket :not() rule does) breaks where the native tooltip lands.
	"#main-window #zotero-pane-stack > :not(#" + YB_WALLPAPER_ID + "):not(#html-tooltip) {\n" +
	"\tposition: relative;\n\tz-index: 1;\n}\n";

/* The colour contract is the same in every chrome window, so it is written
 * once per window against that window's own root. `wp` is the one thing that
 * is NOT shared: only the main window has a wallpaper layer, and translucent
 * surfaces with no image behind them just show the desktop. */
function paletteBlock(family, wp, selector) {
	let decls = (list) => list.map((d) => "\t" + d + " !important;").join("\n");
	return (
		selector + " {\n" +
		// Firefox 自己的根 color 是近白 #fbfbfe / 近黑，不随 --fill-primary 走；
		// 列表标题、未选中的行都继承它。把根的文字色也接到家族墨色上。
		"\tcolor: var(--yb-ink) !important;\n" +
		decls(palette(family.light, wp).concat(YB_MAPPING)) +
		"\n}\n" +
		// Deep/shallow is Zotero's own 外观 setting; it drives this media query.
		"@media (prefers-color-scheme: dark) {\n" +
		selector + " {\n" +
		decls(palette(family.dark, wp)) +
		"\n}\n}\n"
	);
}

/* --------------------------------------------------- title-bar toggle */

/* 标题栏的深浅按钮来自 Zotero Style，不属于 Zotero 的原生工具条。它把线稿
 * SVG 的 currentColor 交给 CSS mask，在 Zotero 11 的 Gecko 里形状画不出来，
 * 只剩一个用 currentColor 填满的圆，看起来就是块没有含义的色方块。
 *
 * 不修改第三方插件，也不动 Zotero 的原生图标：只给这个按钮换一套自己绘制
 * 的实色图标（月牙=切到深色，太阳=切到浅色），把圆点改成带动作文字的胶囊。
 * 按钮本体、data-scheme、点击事件和 title/aria-label 都留给 Zotero Style。
 * 图标用内嵌 SVG 背景绘制，并把原来的 mask 明确关掉，不再依赖它能否加载。
 * 底色用当前家族的 accent；文字与图标选一个在该 accent 上真实可读的墨色
 * （自定义/高对比度家族优先用作者配好的 onAccent）。胶囊的底色不随 hover
 * 改变，所以所有状态都保留同一对通过 AA 校验的底色与前景。 */
const YB_TOGGLE_SELECTOR = "#main-window #dark-light-button";

function hexLuminance(hex) {
	let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || "");
	if (!m) {
		return null;
	}
	let channels = [m[1], m[2], m[3]].map(function (part) {
		let c = parseInt(part, 16) / 255;
		return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastOn(hex, other) {
	let a = hexLuminance(hex);
	let b = hexLuminance(other);
	if (a === null || b === null) {
		return 0;
	}
	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function buttonInk(role) {
	// 作者明确给了 onAccent 就用它（高对比度的深蓝配白、琥珀配黑；自定义
	// 家族也经过同一门槛校验）。没有时先从家族自己的墨色/纸色里选，保留
	// 配色气质；都不够 4.5:1 才退回对比最高的纯黑或纯白。
	let explicit = role.onAccent && contrastOn(role.accent, role.onAccent) >= 4.5;
	if (explicit) {
		return role.onAccent.toUpperCase();
	}
	let themed = [role.foreground, role.background].filter(function (c) {
		return contrastOn(role.accent, c) >= 4.5;
	}).sort(function (a, b) {
		return contrastOn(role.accent, b) - contrastOn(role.accent, a);
	});
	if (themed.length) {
		return themed[0].toUpperCase();
	}
	let l = hexLuminance(role.accent);
	return l !== null && l > 0.179 ? "#000000" : "#FFFFFF";
}

function buttonIcon(kind, ink) {
	let art;
	if (kind === "moon") {
		art = "<path fill='" + ink + "' d='M6 .278a.768.768 0 0 1 .08.858 7.208 7.208 0 0 0-.878 3.46c0 4.021 3.278 7.277 7.318 7.277.527 0 1.04-.055 1.533-.16a.787.787 0 0 1 .81.316.733.733 0 0 1-.031.893A8.349 8.349 0 0 1 8.344 16C3.734 16 0 12.286 0 7.71 0 4.266 2.114 1.312 5.124.06A.752.752 0 0 1 6 .278z'/>";
	} else {
		// 自绘的实心太阳与八道圆头光芒；16px 下轮廓仍然清楚。
		art = "<circle cx='8' cy='8' r='2.9' fill='" + ink + "'/><g stroke='" + ink + "' stroke-width='1.55' stroke-linecap='round'><path d='M8 1.35v1.55M8 13.1v1.55M1.35 8h1.55M13.1 8h1.55M3.29 3.29l1.1 1.1M11.61 11.61l1.1 1.1M12.71 3.29l-1.1 1.1M4.39 11.61l-1.1 1.1'/></g>";
	}
	let svg = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>" + art + "</svg>";
	return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
}

function toggleButtonCSS(family) {
	if (!family || !family.light || !family.dark) {
		return "";
	}
	let vars = function (role) {
		let ink = buttonInk(role);
		return "\t--yb-dl-ink: " + ink + ";\n" +
			"\t--yb-dl-moon: " + buttonIcon("moon", ink) + ";\n" +
			"\t--yb-dl-sun: " + buttonIcon("sun", ink) + ";\n";
	};
	let s = YB_TOGGLE_SELECTOR;
	return (
		"/* 标题栏深浅切换（兼容 Zotero Style）：主题色胶囊 + 实色月牙/太阳 + 动作文字 */\n" +
		s + " {\n" +
		vars(family.light) +
		"\tbox-sizing: border-box !important;\n" +
		"\tdisplay: inline-flex !important;\n" +
		"\talign-items: center !important;\n" +
		"\tjustify-content: center !important;\n" +
		"\tgap: 5px !important;\n" +
		"\tflex: 0 0 auto !important;\n" +
		"\twidth: auto !important;\n" +
		"\tmin-width: 0 !important;\n" +
		"\theight: 28px !important;\n" +
		"\tmax-height: none !important;\n" +
		"\tmargin: 0 10px 0 5px !important;\n" +
		"\tpadding: 0 10px !important;\n" +
		"\tborder: 0 !important;\n" +
		"\tborder-radius: 999px !important;\n" +
		"\tappearance: none !important;\n" +
		"\tbackground-color: var(--yb-accent) !important;\n" +
		"\tbackground-image: none !important;\n" +
		"\tcolor: var(--yb-dl-ink) !important;\n" +
		"\tfont-family: inherit !important;\n" +
		"\tfont-size: 12px !important;\n" +
		"\tfont-style: normal !important;\n" +
		"\tfont-weight: 600 !important;\n" +
		"\tline-height: 1 !important;\n" +
		"\tletter-spacing: 0.04em !important;\n" +
		"\twhite-space: nowrap !important;\n" +
		"\tcursor: pointer !important;\n" +
		"\tpointer-events: auto !important;\n" +
		"\tbox-shadow: 0 1px 2px rgba(0, 0, 0, 0.2) !important;\n" +
		"\ttransition: box-shadow 160ms ease, transform 120ms ease !important;\n" +
		"}\n" +
		"@media (prefers-color-scheme: dark) {\n" +
		s + " {\n" + vars(family.dark) + "}\n}\n" +
		// ::before 是图标。只在这个按钮上把第三方失效的 mask 关掉，换成自己的
		// 背景图；data-scheme 是"点击后切到哪一种"，所以 dark 显示月牙（去深色），
		// light 显示太阳（去浅色）。
		s + "::before {\n" +
		"\tdisplay: block !important;\n" +
		"\tflex: 0 0 16px !important;\n" +
		"\tbox-sizing: border-box !important;\n" +
		"\twidth: 16px !important;\n" +
		"\theight: 16px !important;\n" +
		"\tmargin: 0 !important;\n" +
		"\tpadding: 0 !important;\n" +
		"\tcontent: \"\" !important;\n" +
		"\tbackground-color: transparent !important;\n" +
		"\tbackground-image: var(--yb-dl-moon) !important;\n" +
		"\tbackground-position: center !important;\n" +
		"\tbackground-repeat: no-repeat !important;\n" +
		"\tbackground-size: 16px 16px !important;\n" +
		"\topacity: 1 !important;\n" +
		"\t-webkit-mask: none !important;\n" +
		"\tmask: none !important;\n" +
		"}\n" +
		s + "[data-scheme=\"light\"]::before {\n" +
		"\tbackground-image: var(--yb-dl-sun) !important;\n}\n" +
		// ::after 只显示动作，不含完整标题；读屏仍读原按钮的 aria-label/title。
		s + "::after {\n" +
		"\tdisplay: block !important;\n" +
		"\tcontent: \"深色\" !important;\n" +
		"\tcolor: inherit !important;\n" +
		"\tfont: inherit !important;\n" +
		"\tline-height: 1 !important;\n" +
		"\tletter-spacing: inherit !important;\n" +
		"\twhite-space: nowrap !important;\n" +
		"}\n" +
		s + "[data-scheme=\"light\"]::after {\n" +
		"\tcontent: \"浅色\" !important;\n}\n" +
		// 悬停/按下用光环、抬升与回弹反馈，不再像原生插件那样把底色换成另一档。
		s + ":hover {\n" +
		"\tbackground-color: var(--yb-accent) !important;\n" +
		"\tcolor: var(--yb-dl-ink) !important;\n" +
		"\tbox-shadow: 0 0 0 2px color-mix(in srgb, var(--yb-accent) 50%, transparent), 0 2px 4px rgba(0, 0, 0, 0.24) !important;\n" +
		"}\n" +
		s + ":active {\n" +
		"\ttransform: translateY(1px) !important;\n" +
		"\tbox-shadow: 0 1px 2px rgba(0, 0, 0, 0.18), inset 0 1px 2px rgba(0, 0, 0, 0.18) !important;\n" +
		"}\n" +
		// 键盘焦点：用家族在标题栏上的墨色画外环（不是按钮内部的字色，
		// 深色青瓷的按钮字是深墨，外环若也用它就会在深标题栏上看不见）。
		s + ":focus-visible {\n" +
		"\toutline: 2px solid var(--yb-ink) !important;\n" +
		"\toutline-offset: 2px !important;\n" +
		"}\n" +
		"@media (prefers-reduced-motion: reduce) {\n" +
		s + " {\n\t\ttransition: none !important;\n\t}\n" +
		"}\n"
	);
}

function cssHeader(family, wp) {
	let header =
		"/* 窑变 · " + family.name + (wp ? " + 壁纸 " + wp.opacity + "%" : "") +
		" -- generated by bootstrap.js, do not edit */\n";
	header +=
		"/* 只要这个 <style> 还在，界面就归插件管；userChrome.css 里别再写同一批变量 */\n";
	return header;
}

function chromeCSS(family, wp) {
	if (!family) {
		return "";
	}
	return (
		cssHeader(family, wp) +
		YB_LAYER_CSS +
		paletteBlock(family, wp, "#main-window") +
		// 选中行：Zotero 11 的虚拟列表给 .selected 的行底色用 --color-accent，但
		// 文字颜色由聚焦/未聚焦两条规则争抢，实际并不稳定吃 --color-accent-text。
		// 以前这里只覆写底色，高对比深色下就出现黄底白字。底色和前景一起定，
		// 普通家族用主题墨色，高对比家族用 onSelect（对各自的实心选中底色
		// 校验过：深色选中是深蓝，不是亮琥珀强调色）。
		"#main-window #zotero-items-tree .selected,\n" +
		"#main-window #zotero-collections-tree .selected {\n" +
		"\tbackground-color: var(--yb-select) !important;\n" +
		"\tcolor: var(--yb-on-select) !important;\n}\n" +
		// 原生图标（文献类型、集合状态、展开箭头）保持 Zotero 自己的绘制，
		// 不写 mask/background-image/color 覆盖：Zotero 11 已按主题与选中态
		// 自己切换预着色图层。这里只决定行底与文字色。
		// 兼容按钮只作用于第三方标题栏控件，不会给任何原生图标加蒙版。
		toggleButtonCSS(family) +
		(wp ? wallpaperCSS(wp) : "")
	);
}

/* 设置窗口。这里没有壁纸层可透，所以永远拿不透明的那一套——同一批颜色，
 * 只是 surface() 不掺透明。毛玻璃在这边也无从谈起：它是独立的顶层窗口，
 * backdrop-filter 只能采样同一个窗口里的内容，而窗口里没有图。 */
function prefsCSS(family) {
	if (!family) {
		return "";
	}
	return (
		cssHeader(family, null) +
		paletteBlock(family, null, "#" + YB_PREFS_ID)
	);
}

/* ------------------------------------------------------------ wallpaper */

function wallpaper() {
	// Returns { opacity } only when a wallpaper should actually be painted;
	// null means "no wallpaper", which is also how the pref defaults read.
	if (!ybGet(YB_WP_ON)) {
		return null;
	}
	let path = ybGet(YB_WP_PATH);
	if (!path || !isReadableFile(path)) {
		return null;
	}
	let opacity = Number(ybGet(YB_WP_OPACITY));
	if (!Number.isFinite(opacity)) {
		opacity = YB_WP_DEFAULT_OPACITY;
	}
	opacity = Math.min(90, Math.max(0, opacity));
	if (!opacity) {
		// 0% must mean "off", not "surfaces opaque but the content area still
		// forced transparent" -- the content-area overrides in wallpaperCSS
		// are unconditional, so nothing else would hide the image.
		return null;
	}
	return { path, opacity };
}

function isReadableFile(path) {
	try {
		let file = Zotero.File.pathToFile(path);
		return file.exists() && file.isFile();
	} catch (e) {
		return false;
	}
}

function applyWallpaper(win) {
	let doc = win.document;
	let wp = wallpaper();
	let layer = doc.getElementById(YB_WALLPAPER_ID);

	if (!wp) {
		if (layer) {
			layer.remove();
		}
		return;
	}
	let stack = doc.getElementById("zotero-pane-stack");
	if (!stack) {
		return;
	}
	if (!layer || layer.parentNode !== stack) {
		if (layer) {
			layer.remove();
		}
		layer = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
		layer.id = YB_WALLPAPER_ID;
		let image = doc.createElementNS("http://www.w3.org/1999/xhtml", "div");
		layer.appendChild(image);
		stack.prepend(layer);
	}
	let image = layer.firstElementChild;
	let uri = Services.io.newFileURI(Zotero.File.pathToFile(wp.path)).spec;
	if (image.style.backgroundImage !== 'url("' + uri + '")') {
		image.style.backgroundImage = 'url("' + uri + '")';
		image.style.backgroundSize = "cover";
		image.style.backgroundPosition = "center";
		image.style.backgroundRepeat = "no-repeat";
	}
}

/* A <style> we write into a window dies with that window's document, and
 * Zotero reloads the preferences window on its own schedule -- notably from
 * inside our own startup(), where PreferencePanes.register() ends in
 * _refreshPreferences() -> location.reload(). Writing the style once is not
 * enough; the window has to restyle itself when it comes back. Attached
 * once per window and never removed, because the point is to outlive the
 * document. */
function watchWindow(win) {
	if (win.__yaobianWatched) {
		return;
	}
	win.__yaobianWatched = true;
	win.addEventListener("load", () => {
		if (!isThemedWindow(win)) {
			return;
		}
		try {
			applyChrome(win);
		} catch (e) {
			Zotero.logError(e);
		}
	});
}

function applyChrome(win) {
	watchWindow(win);
	let family = currentFamily();
	let isMain = win.document.documentElement.id === "main-window";
	let style = win.document.getElementById(YB_CHROME_ID);
	if (!family) {
		if (style) {
			style.remove();
		}
		// 交还之后壁纸层也不能留：没有我们的半透明规则，它只会被压在内容后面
		// 白画，还继续跟着窗口 resize。
		let layer = win.document.getElementById(YB_WALLPAPER_ID);
		if (layer) {
			layer.remove();
		}
		return;
	}
	if (!style) {
		style = win.document.createElementNS(YB_XHTML_NS, "style");
		style.id = YB_CHROME_ID;
		win.document.documentElement.appendChild(style);
	}
	// The layer and the glass both need #zotero-pane-stack, which only the
	// main window has -- applyWallpaper() bails on its own if it is missing.
	style.textContent = isMain ? chromeCSS(family, wallpaper()) : prefsCSS(family);
	if (isMain) {
		applyWallpaper(win);
	}
}

function isThemedWindow(win) {
	try {
		let root = win.document && win.document.documentElement;
		return !!root && YB_CHROME_ROOTS.includes(root.id);
	} catch (e) {
		// A window whose document is gone or not yet created.
		return false;
	}
}

/* Zotero.getMainWindows() is main windows only, so it can never return 设置.
 * Walking the window mediator gets both, and the id check keeps everything
 * else (devtools, other extensions' windows) out. */
function chromeWindows() {
	let wins = [];
	for (let win of Services.wm.getEnumerator(null)) {
		if (isThemedWindow(win)) {
			wins.push(win);
		}
	}
	return wins;
}

function refreshChrome() {
	for (let win of chromeWindows()) {
		try {
			applyChrome(win);
		} catch (e) {
			Zotero.logError(e);
		}
	}
}

/* What actually catches 设置, both when it opens and when its document is
 * replaced. Measured rather than assumed -- with a probe listening on
 * domwindowopened, chrome-document-global-created, document-loaded,
 * xul-window-registered, xul-window-visible and nsIWindowMediator's three
 * callbacks, a preferences reload fired exactly one of them:
 *
 *     chrome-document-global-created -> preferences.xhtml
 *
 * domwindowopened does NOT fire: reload() reuses the same toplevel, so the
 * window is never reopened -- it just gets a new global, which is also why
 * anything we park on the old window object (a listener, a marker property)
 * is gone by the time it comes back. Every path therefore goes through
 * watchWindow(), which attaches to whatever window object is current and
 * lets the load handler decide whether it is ours. */
function onChromeDocumentCreated(win) {
	try {
		watchWindow(win);
	} catch (e) {
		// Not a window we can listen on; nothing to style either.
	}
}

function currentFamily() {
	// 内置在前，自定义追加；设置面板、工具菜单和 MCP 看到的是同一个来源。
	return ybFamilyById(ybGet(YB_FAMILY_PREF));
}

/* --------------------------------------------------------------- apply  */

/* options.recordHistory=false 用于三类“不是用户新应用”的刷新：MCP 已经先记了
 * 应用历史；更新/回退正在用的自定义主题只换色、不该多出一条历史；启动时接回
 * 禁用前的家族也不是一次新选择。手动菜单、设置下拉走 ybRequestApply，会记录。 */
async function applyFamily(familyId, options = {}) {
	let family = ybFamilyById(familyId);
	if (!family) {
		ybLog("unknown family " + familyId);
		return false;
	}
	let recordHistory = !options || options.recordHistory !== false;
	let previous = null;
	if (recordHistory && Yaobian.customEngine && ybCustomState) {
		previous = {
			familyId: String(ybGet(YB_FAMILY_PREF) || ""),
			scheme: ybSchemePreference(),
		};
	}

	let light = {
		id: YB_LIGHT_ID,
		label: family.name + "·浅",
		background: family.light.background,
		foreground: family.light.foreground,
	};
	let dark = {
		id: YB_DARK_ID,
		label: family.name + "·深",
		background: family.dark.background,
		foreground: family.dark.foreground,
	};

	let libraryID = Zotero.Libraries.userLibraryID;
	let existing = Zotero.SyncedSettings.get(libraryID, "readerCustomThemes") || [];
	// Drop only what we own; anything hand-made stays put.
	let next = existing.filter((t) => t.id !== YB_LIGHT_ID && t.id !== YB_DARK_ID);
	next.push(light, dark);

	await Zotero.SyncedSettings.set(libraryID, "readerCustomThemes", next);

	// 先记原值，再写 —— 这三项是 Zotero 的，交还时按记录放回去。
	rememberOwnedPref("extensions.zotero.reader.lightTheme");
	rememberOwnedPref("extensions.zotero.reader.darkTheme");
	ybSet(YB_FAMILY_PREF, familyId);
	Zotero.Prefs.set("reader.lightTheme", YB_LIGHT_ID);
	Zotero.Prefs.set("reader.darkTheme", YB_DARK_ID);

	pushToOpenReaders(next, true);
	refreshChrome();
	// Also redraw labels: editing or restoring the active custom theme can rename it.
	ybRefreshFamilyViews();
	if (previous) {
		try {
			let C = Yaobian.customEngine;
			let following = C.pushApplication(ybCustomState, previous);
			let saved = await ybPersistCustomState(following);
			if (!saved.ok) {
				ybLog("applied the theme but could not record application history (" + saved.error.code + ")");
			}
		} catch (e) {
			Zotero.logError(e);
		}
	}
	ybLog("applied " + family.name + " (" + familyId + ")");
	return true;
}

function applyScheme(value) {
	// Zotero's own 外观 preference; the reader follows it via
	// prefers-color-scheme, so this needs no per-reader plumbing.
	// Third arg = global (see syncMenu).
	rememberOwnedPref(YB_SCHEME_PREF);
	ybSet(YB_SCHEME_PREF, value);
	syncMenu();
	ybLog("scheme -> " + value + " (2 auto / 1 light / 0 dark)");
}

/* ---------------------------------------------------- AI 配色：工具实现 */

function ybFail(code, message, details) {
	let error = { code, message };
	if (details !== undefined) error.details = details;
	return { ok: false, error };
}

function ybArgsOnly(args, allowed) {
	if (!args || typeof args !== "object" || Array.isArray(args)) return "参数必须是对象";
	for (let key of Object.keys(args)) {
		if (!allowed.includes(key)) return "未知参数：" + key;
	}
	return null;
}

// Zotero 的 browser.theme.toolbar-theme：0 深色 / 1 浅色 / 2 跟随系统。
function ybSchemePreference() {
	let n = Number(ybGet(YB_SCHEME_PREF));
	return n === 0 || n === 1 ? n : 2;
}

function ybSchemeName(value) {
	return value === 0 ? "dark" : value === 1 ? "light" : "auto";
}

function ybSchemeValue(name) {
	return name === "dark" ? 0 : name === "light" ? 1 : 2;
}

function ybResolvedScheme(preference) {
	if (preference === 0) return "dark";
	if (preference === 1) return "light";
	try {
		for (let win of Zotero.getMainWindows()) {
			if (win && typeof win.matchMedia === "function") {
				return win.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
			}
		}
	} catch (e) {}
	return "light";
}

function ybWallpaperInfo() {
	let enabled = !!ybGet(YB_WP_ON);
	let info = { enabled };
	if (enabled) info.warning = YB_MCP_WALLPAPER_WARNING;
	return info;
}

function ybClone(value) {
	return JSON.parse(JSON.stringify(value));
}

/* 原始角色是作者/内置写下的字段（派生项可以缺省）；effective 是实际交给渲染
 * 器的 16 项；contrast 对两者按有效色计算。内置的对比度只供参考，门禁只拦
 * 自定义主题的保存/应用。 */
function ybThemeDetail(id) {
	let C = Yaobian.customEngine;
	let builtin = Yaobian.themes.find((f) => f.id === id);
	let theme = null;
	let source = builtin ? "builtin" : "custom";
	if (builtin) theme = builtin;
	else if (ybCustomState) theme = C.findTheme(ybCustomState, id);
	if (!theme) return null;
	let raw = { light: ybClone(theme.light), dark: ybClone(theme.dark) };
	let effective = { light: C.effectiveRole(raw.light), dark: C.effectiveRole(raw.dark) };
	let contrast = C.contrastReport(raw);
	if (source === "builtin") {
		return { id: theme.id, name: theme.name, source, readOnly: true, raw, effective, contrast };
	}
	let detail = {
		id: theme.id,
		name: theme.name,
		source,
		revision: theme.revision,
		createdAt: theme.createdAt,
		updatedAt: theme.updatedAt,
		current: (ybGet(YB_FAMILY_PREF) || "") === theme.id,
		raw,
		effective,
		contrast,
		history: ybClone(theme.history || []),
	};
	return detail;
}

function ybCurrentThemeData() {
	let id = String(ybGet(YB_FAMILY_PREF) || "");
	let family = id ? ybFamilyById(id) : null;
	let wallpaper = ybWallpaperInfo();
	if (!family) return { active: null, wallpaper };
	let detail = ybThemeDetail(id);
	let preference = ybSchemePreference();
	let active = {
		id: family.id,
		name: family.name,
		source: detail.source,
		scheme: { preference: ybSchemeName(preference), resolved: ybResolvedScheme(preference) },
	};
	if (detail.source === "custom") active.revision = detail.revision;
	return { active, raw: detail.raw, effective: detail.effective, contrast: detail.contrast, wallpaper };
}

async function ybRollbackState(old) {
	try {
		let rolled = await ybPersistCustomState(old);
		if (!rolled.ok) {
			Zotero.logError(new Error("[窑变] could not restore previous in-memory theme state"));
			return false;
		}
		return true;
	} catch (e) {
		Zotero.logError(e);
		return false;
	}
}

async function ybDispatchTool(name, args) {
	let C = Yaobian.customEngine;
	if (!C) throw new Error("custom theme engine is unavailable");
	if (!args || typeof args !== "object" || Array.isArray(args)) {
		return ybFail("INVALID_ARGUMENTS", "参数必须是对象");
	}

	if (name === "get_current_theme") {
		let bad = ybArgsOnly(args, []);
		if (bad) return ybFail("INVALID_ARGUMENTS", bad);
		return { ok: true, data: ybCurrentThemeData() };
	}

	if (name === "list_themes") {
		let bad = ybArgsOnly(args, ["kind"]);
		if (bad) return ybFail("INVALID_ARGUMENTS", bad);
		let kind = args.kind === undefined ? "all" : args.kind;
		if (kind !== "all" && kind !== "builtin" && kind !== "custom") {
			return ybFail("INVALID_ARGUMENTS", "kind 只能是 all、builtin 或 custom");
		}
		let themes = [];
		if (kind !== "custom") {
			for (let f of Yaobian.themes) {
				themes.push({ id: f.id, name: f.name, source: "builtin", readOnly: true });
			}
		}
		if (kind !== "builtin") {
			for (let t of ybCustomState.themes) themes.push(C.summarizeTheme(t));
		}
		return {
			ok: true,
			data: {
				current: ybGet(YB_FAMILY_PREF) || null,
				kind,
				themes,
				limits: { themes: C.LIMITS.themes, history: C.LIMITS.history, applications: C.LIMITS.applications },
				store: { ready: ybStoreReady, customCount: ybCustomState.themes.length },
			},
		};
	}

	if (name === "get_theme") {
		let bad = ybArgsOnly(args, ["id"]);
		if (bad) return ybFail("INVALID_ARGUMENTS", bad);
		if (typeof args.id !== "string" || !args.id || args.id.length > 80) {
			return ybFail("INVALID_ARGUMENTS", "id 必须是 1–80 个字符的主题标识");
		}
		let detail = ybThemeDetail(args.id);
		if (!detail) return ybFail("THEME_NOT_FOUND", "找不到主题：" + args.id);
		return { ok: true, data: detail };
	}

	if (name === "check_contrast") {
		// checkContrast 对结构/颜色错误不抛异常，而是返回 valid:false + errors；纯检查不写盘。
		return { ok: true, data: C.checkContrast(args) };
	}

	if (name === "create_custom_theme") {
		let id = ybNewCustomId(C);
		let result = C.createTheme(ybCustomState, args, {
			id,
			now: Date.now(),
			reservedNames: ybReservedNames(),
		});
		if (!result.ok) return result;
		let saved = await ybPersistCustomState(result.state);
		if (!saved.ok) return saved;
		ybRefreshFamilyViews();
		return {
			ok: true,
			data: {
				theme: C.summarizeTheme(result.theme),
				applied: false,
				report: result.report,
				message: "已保存为未应用的新主题；先用 apply_theme 应用，或在窑变菜单里选择它。",
			},
		};
	}

	if (name === "update_custom_theme") {
		let result = C.updateTheme(ybCustomState, args, {
			now: Date.now(),
			reservedNames: ybReservedNames(),
		});
		if (!result.ok) return result;
		let old = ybCustomState;
		let saved = await ybPersistCustomState(result.state);
		if (!saved.ok) return saved;
		let active = (ybGet(YB_FAMILY_PREF) || "") === result.theme.id;
		if (active) {
			try {
				let applied = await applyFamily(result.theme.id, { recordHistory: false });
				if (!applied) throw new Error("active custom theme could not be resolved");
			} catch (e) {
				Zotero.logError(e);
				await ybRollbackState(old);
				return ybFail("THEME_NOT_AVAILABLE", "主题已保存但界面刷新失败；已尝试保留保存前的版本。");
			}
		} else {
			ybRefreshFamilyViews();
		}
		return {
			ok: true,
			data: {
				theme: C.summarizeTheme(result.theme),
				refreshed: active,
				report: result.report,
				message: active ? "正在使用的主题已整体刷新，修订已递增。" : "已保存并更新主题列表；它当前没有被应用。",
			},
		};
	}

	if (name === "restore_theme_revision") {
		let result = C.restoreRevision(ybCustomState, args, {
			now: Date.now(),
			reservedNames: ybReservedNames(),
		});
		if (!result.ok) return result;
		let old = ybCustomState;
		let saved = await ybPersistCustomState(result.state);
		if (!saved.ok) return saved;
		let active = (ybGet(YB_FAMILY_PREF) || "") === result.theme.id;
		if (active) {
			try {
				let applied = await applyFamily(result.theme.id, { recordHistory: false });
				if (!applied) throw new Error("active custom theme could not be resolved");
			} catch (e) {
				Zotero.logError(e);
				await ybRollbackState(old);
				return ybFail("THEME_NOT_AVAILABLE", "主题已保存但界面刷新失败；已尝试保留保存前的版本。");
			}
		} else {
			ybRefreshFamilyViews();
		}
		return {
			ok: true,
			data: {
				theme: C.summarizeTheme(result.theme),
				restoredFrom: result.restoredFrom,
				refreshed: active,
				report: result.report,
				message: "旧内容已恢复为新的、更大的修订号；当前版本也在历史里，可以再回退。",
			},
		};
	}

	if (name === "delete_custom_theme") {
		let activeId = ybGet(YB_FAMILY_PREF) || null;
		let result = C.deleteTheme(ybCustomState, args, { activeId });
		if (!result.ok) return result;
		let saved = await ybPersistCustomState(result.state);
		if (!saved.ok) return saved;
		ybRefreshFamilyViews();
		return { ok: true, data: { deleted: C.summarizeTheme(result.theme) } };
	}

	if (name === "apply_theme") {
		let bad = ybArgsOnly(args, ["id", "scheme"]);
		if (bad) return ybFail("INVALID_ARGUMENTS", bad);
		if (typeof args.id !== "string" || !args.id || args.id.length > 80) {
			return ybFail("INVALID_ARGUMENTS", "id 必须是 1–80 个字符的主题标识");
		}
		let targetPref = ybSchemePreference();
		if (args.scheme !== undefined) {
			if (args.scheme !== "auto" && args.scheme !== "light" && args.scheme !== "dark") {
				return ybFail("INVALID_ARGUMENTS", "scheme 只能是 auto、light 或 dark");
			}
			targetPref = ybSchemeValue(args.scheme);
		}
		let family = ybFamilyById(args.id);
		if (!family) return ybFail("THEME_NOT_FOUND", "找不到主题：" + args.id);
		let old = ybCustomState;
		let previous = {
			familyId: String(ybGet(YB_FAMILY_PREF) || ""),
			scheme: ybSchemePreference(),
		};
		let following;
		try {
			following = C.pushApplication(ybCustomState, previous);
		} catch (e) {
			return ybFail("INVALID_ARGUMENTS", "当前应用历史状态无效，无法记录这次切换");
		}
		// 先让历史落盘，校验/写入失败时界面完全没动；实际应用失败再把历史恢复原样。
		let saved = await ybPersistCustomState(following);
		if (!saved.ok) return saved;
		try {
			let applied = await applyFamily(args.id, { recordHistory: false });
			if (!applied) throw new Error("family disappeared before apply");
			if (args.scheme !== undefined) applyScheme(targetPref);
		} catch (e) {
			Zotero.logError(e);
			await ybRollbackState(old);
			return ybFail("THEME_NOT_AVAILABLE", "无法应用这个主题；没有更改当前配色与应用历史。");
		}
		let current = ybCurrentThemeData();
		return { ok: true, data: { applied: current.active, current, wallpaper: current.wallpaper } };
	}

	if (name === "restore_previous_theme") {
		let bad = ybArgsOnly(args, []);
		if (bad) return ybFail("INVALID_ARGUMENTS", bad);
		let popped = C.popApplication(ybCustomState);
		if (!popped.ok) return popped;
		let previous = popped.previous;
		if (previous.familyId !== "" && !ybFamilyById(previous.familyId)) {
			return ybFail("THEME_NOT_AVAILABLE", "上一次使用的主题已经不存在，无法恢复；应用历史保持不变。", {
				themeId: previous.familyId,
			});
		}
		let old = ybCustomState;
		let saved = await ybPersistCustomState(popped.state);
		if (!saved.ok) return saved;
		try {
			if (previous.familyId === "") {
				// “原始配色”包括 Zotero 当初的深浅偏好：交还函数按快照原样还原。
				restoreOriginalColors();
			} else {
				let applied = await applyFamily(previous.familyId, { recordHistory: false });
				if (!applied) throw new Error("previous family unavailable");
				applyScheme(previous.scheme);
			}
		} catch (e) {
			Zotero.logError(e);
			await ybRollbackState(old);
			return ybFail("THEME_NOT_AVAILABLE", "无法恢复上一次的配色；应用历史保持不变。");
		}
		let current = ybCurrentThemeData();
		return { ok: true, data: { restored: previous, current, wallpaper: current.wallpaper } };
	}

	throw new Error("Unknown tool: " + name);
}

/* ---------------------------------------------------- AI 配色：本机 HTTP 端点与令牌 */

/* Zotero.Server.Endpoints 是全局 pathname → 构造器表；只有开关打开时我们才在
 * 表里放自己的条目，关闭/卸载/退出立刻 delete。端点不联网、不带 CORS 放行头。
 * 令牌是 32 字节随机数的 base64url（43 字符），只在偏好和“复制令牌”按钮之间
 * 流转；这里任何日志、返回值、错误文本都不含它。 */
function ybMcpTokenFormatOk(value) {
	return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

function ybEnsureMcpToken() {
	let token = ybGet(YB_MCP_TOKEN_PREF);
	if (ybMcpTokenFormatOk(token)) return token;
	let next = ybBase64Url(ybRandomBytes(32));
	ybSet(YB_MCP_TOKEN_PREF, next);
	return next;
}

function ybHeader(headers, name) {
	if (!headers) return undefined;
	let target = name.toLowerCase();
	if (typeof headers.get === "function") {
		let v = headers.get(name);
		if (v !== null && v !== undefined) return v;
	}
	for (let key of Object.keys(headers)) {
		if (key.toLowerCase() === target) return headers[key];
	}
	return undefined;
}

// 固定长度累积异或：即使前缀错了也不提前 return，不把正确前缀的长度作为时序信号。
function ybTokenMatches(given, expected) {
	if (!ybMcpTokenFormatOk(expected) || typeof given !== "string") return false;
	let diff = given.length ^ expected.length;
	let n = expected.length;
	for (let i = 0; i < n; i++) {
		let code = given.length ? given.charCodeAt(i % given.length) : 0;
		diff |= expected.charCodeAt(i) ^ code;
	}
	return diff === 0;
}

function ybMcpHeaders(extra) {
	return Object.assign(
		{
			"Content-Type": "application/json; charset=utf-8",
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "no-referrer",
		},
		extra || {}
	);
}

function ybMcpHttpError(status, code, message, extra) {
	return [status, ybMcpHeaders(extra), JSON.stringify({ error: { code, message } })];
}

function ybUtf8ByteLength(text) {
	if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
	return unescape(encodeURIComponent(text)).length;
}

async function ybHandleMcpRequest(request) {
	request = request || {};
	let method = String(request.method || "");
	if (method !== "POST") {
		return ybMcpHttpError(405, "METHOD_NOT_ALLOWED", "只接受 POST。", { Allow: "POST" });
	}
	let headers = request.headers || {};
	let host = ybHeader(headers, "host");
	if (typeof host !== "string" || !YB_MCP_HOST_RE.test(host)) {
		return ybMcpHttpError(403, "FORBIDDEN_HOST", "只接受本机回环地址。");
	}
	// 任何 Origin（包括 null、同源、空串）都不是本机原生客户端：拒绝且不放行 CORS。
	if (ybHeader(headers, "origin") !== undefined) {
		return ybMcpHttpError(403, "FORBIDDEN_ORIGIN", "不接受带 Origin 的请求。");
	}
	let expected = ybGet(YB_MCP_TOKEN_PREF);
	let authorization = ybHeader(headers, "authorization");
	let match = typeof authorization === "string" ? /^Bearer ([A-Za-z0-9_-]+)$/.exec(authorization) : null;
	if (!match || !ybTokenMatches(match[1], expected)) {
		// 缺失和错误不作区分，也不回显任何令牌内容。
		return ybMcpHttpError(401, "UNAUTHORIZED", "需要有效的本机访问令牌。", { "WWW-Authenticate": "Bearer" });
	}
	let contentType = ybHeader(headers, "content-type");
	let mediaType = typeof contentType === "string" ? contentType.split(";")[0].trim().toLowerCase() : "";
	if (mediaType !== "application/json") {
		return ybMcpHttpError(415, "UNSUPPORTED_MEDIA_TYPE", "请求体必须是 application/json。");
	}
	let limit = Yaobian.customEngine.LIMITS.requestBytes;
	let declared = ybHeader(headers, "content-length");
	if (declared !== undefined) {
		let n = Number(declared);
		if (Number.isFinite(n) && n > limit) {
			return ybMcpHttpError(413, "PAYLOAD_TOO_LARGE", "请求体超过 " + limit + " 字节上限。");
		}
	}
	let bodyBytes;
	try {
		bodyBytes = ybUtf8ByteLength(JSON.stringify(request.data === undefined ? null : request.data));
	} catch (e) {
		return ybMcpHttpError(400, "INVALID_REQUEST", "无法读取请求体。");
	}
	if (bodyBytes > limit) {
		return ybMcpHttpError(413, "PAYLOAD_TOO_LARGE", "请求体超过 " + limit + " 字节上限。");
	}
	let MCP = Yaobian.mcpEngine;
	let response;
	try {
		response = await MCP.handleRpc(request.data, {
			version: Yaobian.version,
			callTool: (name, args) => ybCallMcpTool(name, args),
		});
	} catch (e) {
		Zotero.logError(e); // 只记错误对象；请求体和 Authorization 从不进日志。
		response = { jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } };
	}
	if (response === null) {
		// 通知（含 notifications/initialized）不执行工具、不返回 JSON-RPC 响应正文。
		return [202, { "Cache-Control": "no-store" }, ""];
	}
	return [200, ybMcpHeaders(), JSON.stringify(response)];
}

function ybRegisterMcpEndpoint() {
	if (ybMcpEndpoint) return true;
	if (!Zotero.Server || !Zotero.Server.Endpoints) {
		ybLog("MCP endpoint unavailable: Zotero.Server is not ready");
		return false;
	}
	let table = Zotero.Server.Endpoints;
	if (Object.prototype.hasOwnProperty.call(table, YB_MCP_PATH)) {
		ybLog("MCP endpoint unavailable: path already owned by another plugin");
		return false;
	}
	class YaobianMcpEndpoint {
		constructor() {
			this.supportedMethods = ["POST"];
			// Zotero 核心默认对 Mozilla UA / 带 Origin 的请求直接断线而不进插件；
			// 打开这个开关是为了让请求到达本端点后由我们以 403 明确拒绝任何 Origin。
			// 校验仍在 init 里：Host 回环、无 Origin、Bearer、单飞 JSON-RPC。
			this.allowRequestsFromUnsafeWebContent = true;
		}
		// 必须恰好一个形参：Zotero.Server 以 init.length===1 走新式 request 对象接口。
		init(request) {
			return ybHandleMcpRequest(request);
		}
	}
	table[YB_MCP_PATH] = YaobianMcpEndpoint;
	ybMcpEndpoint = YaobianMcpEndpoint;
	return true;
}

function ybUnregisterMcpEndpoint() {
	try {
		let table = Zotero.Server && Zotero.Server.Endpoints;
		if (table && ybMcpEndpoint && table[YB_MCP_PATH] === ybMcpEndpoint) {
			delete table[YB_MCP_PATH];
		}
	} catch (e) {
		// 退出/卸载阶段 Zotero.Server 可能已经先一步收走；没什么可还的。
	}
	ybMcpEndpoint = null;
}

function ybMcpStatus() {
	let enabled = !!ybGet(YB_MCP_ENABLED_PREF);
	return {
		enabled,
		registered: !!ybMcpEndpoint,
		address: YB_MCP_ADDRESS,
		tokenReady: ybMcpTokenFormatOk(ybGet(YB_MCP_TOKEN_PREF)),
	};
}

/* 面板的启用开关。先准备令牌、再注册、最后才写 enabled：注册失败不会留下
 * “偏好说开着、实际没监听”的半开状态。关闭不删令牌，下次开启仍可沿用。 */
function setMcpEnabled(enabled) {
	let want = !!enabled;
	try {
		if (want) {
			ybEnsureMcpToken();
			if (!ybRegisterMcpEndpoint()) {
				ybSet(YB_MCP_ENABLED_PREF, false);
				notifyPane();
				return false;
			}
			ybSet(YB_MCP_ENABLED_PREF, true);
			ybLog("local MCP endpoint enabled");
		} else {
			ybSet(YB_MCP_ENABLED_PREF, false);
			ybUnregisterMcpEndpoint();
			ybLog("local MCP endpoint disabled");
		}
	} catch (e) {
		Zotero.logError(e);
		try {
			ybSet(YB_MCP_ENABLED_PREF, false);
		} catch (ignored) {}
		ybUnregisterMcpEndpoint();
		notifyPane();
		return false;
	}
	notifyPane();
	return true;
}

function resetMcpToken() {
	ybSet(YB_MCP_TOKEN_PREF, ybBase64Url(ybRandomBytes(32)));
	ybLog("local MCP token was rotated");
	notifyPane();
	return true;
}

function ybCopyText(value) {
	try {
		let clipboard = Zotero.Utilities && Zotero.Utilities.Internal && Zotero.Utilities.Internal.copyTextToClipboard;
		if (typeof clipboard === "function") {
			clipboard(value);
			return true;
		}
	} catch (e) {
		Zotero.logError(e);
	}
	return false;
}

function copyMcpAddress() {
	return ybCopyText(YB_MCP_ADDRESS);
}

// 返回值只有成功与否，绝不把令牌本身交给调用方（按钮点击时粘贴板才有）。
function copyMcpToken() {
	let token = ybGet(YB_MCP_TOKEN_PREF);
	if (!ybMcpTokenFormatOk(token)) return false;
	return ybCopyText(token);
}

// 面板 UI 的删除也串行，读取待删修订与写入之间不会被 MCP 调用插队。
function deleteCustomTheme(id) {
	return ybSerial(async () => {
		let theme = Yaobian.customEngine && ybCustomState ? Yaobian.customEngine.findTheme(ybCustomState, id) : null;
		if (!theme) return ybFail("THEME_NOT_FOUND", "找不到自定义主题：" + id);
		try {
			return await ybDispatchTool("delete_custom_theme", {
				id,
				expectedRevision: theme.revision,
			});
		} catch (e) {
			Zotero.logError(e);
			throw e;
		}
	});
}

/* ------------------------------------------------- 设置里的管理面板 */

/* The pane (src/prefs.xhtml) is a XHTML *fragment* loaded by Zotero's own
 * preference code -- XUL is the default namespace, HTML needs the html: prefix.
 *
 * Three things about that loader shaped the code below (all read out of
 * chrome/content/zotero/preferences/preferences.js, not guessed):
 *
 *   1. It converts ONLY [oncommand] attributes into real listeners
 *      (_initImportedNodesPostInsert). Every other on* attribute is left as
 *      inert markup, so the range input's input/change handlers have to be
 *      attached by hand. Those are attached in initPane(), not in the markup,
 *      precisely so there is one mechanism instead of two.
 *
 *   2. It dispatches a `load` event on the fragment root, with event.waitUntil
 *      as the async-init hook. That IS reliable, and it is the only hook --
 *      hence onload on the root element in the markup.
 *
 *   3. It converts a `preference="..."` attribute into two-way pref binding,
 *      but Zotero.Prefs.set dispatches on the EXISTING pref type
 *      (xpcom/prefs.js): an int pref handed a string from a menulist/input
 *      throws. browser.theme.toolbar-theme and our opacity are both ints, so
 *      no control here uses `preference` -- everything goes through the same
 *      apply* functions the Tools menu uses. That also keeps the two views
 *      from drifting.
 *
 * There is deliberately no `scripts` entry: pane scripts run in a sandbox
 * whose prototype is the window, so a global declared there is invisible to
 * the markup's inline handlers (they are compiled in the window scope). Going
 * through Zotero.Yaobian sidesteps the whole question.
 */

const ybPaneDocs = new Set();

function exposeAPI() {
	Zotero.Yaobian = {
		version: Yaobian.version,
		initPane,
		// 交还配色也走 API：面板、菜单和 zotero-js-bridge 用同一条路。
		restoreOriginalColors,
		// AI 配色设置区用这些方法；令牌原文只进剪贴板，不出现在状态/返回值里。
		mcpStatus: ybMcpStatus,
		setMcpEnabled,
		resetMcpToken,
		copyMcpAddress,
		copyMcpToken,
		deleteCustomTheme,
		state: () => ({
			family: ybGet(YB_FAMILY_PREF),
			scheme: Number(ybGet(YB_SCHEME_PREF)),
			wallpaper: {
				enabled: !!ybGet(YB_WP_ON),
				path: ybGet(YB_WP_PATH) || "",
				opacity: Number(ybGet(YB_WP_OPACITY)),
			},
		}),
	};
}

async function registerPane() {
	try {
		if (
			!Zotero.PreferencePanes ||
			typeof Zotero.PreferencePanes.register !== "function"
		) {
			ybLog("no PreferencePanes here, skipping the preferences pane");
			return;
		}
		// Unregister first. A hot reload runs startup() again, and Zotero's
		// shutdown observer does not fire on that path -- without a fixed id
		// each register() mints a fresh random one (plugin-pane-<random>-<id>)
		// and the sidebar grows another 窑变 entry per reload. unregister() on
		// an unknown id is just a filter, so it needs no guard.
		//
		// No label/image on purpose: Zotero falls back to the manifest's name
		// and icon, which is one less place to keep in sync.
		Zotero.PreferencePanes.unregister(YB_PANE_ID);
		await Zotero.PreferencePanes.register({
			pluginID: Yaobian.id,
			id: YB_PANE_ID,
			src: Yaobian.rootURI + "prefs.xhtml",
		});
		ybLog("preferences pane registered");
	} catch (e) {
		Zotero.logError(e);
	}
}

/* The prefs window can be opened and closed repeatedly; there is no unload
 * hook we can rely on (see the note above), so the set is pruned on notify
 * instead -- a closed window's document has no defaultView. */
function notifyPane() {
	for (let doc of Array.from(ybPaneDocs)) {
		if (!doc.defaultView) {
			ybPaneDocs.delete(doc);
			continue;
		}
		try {
			syncPane(doc);
		} catch (e) {
			Zotero.logError(e);
		}
	}
}

/* 设置面板始终从同一份状态重建视图：内置 + 自定义的家族菜单、自定义列表、MCP
 * 开关状态。MCP 写成功会经 refreshChrome/syncMenu 进 notifyPane；面板自己的删除
 * 也走同一条队列与同一个 dispatch，不存在第二套存储或渲染。 */
function rebuildPaneFamilies(doc) {
	let list = doc.getElementById("yb-family");
	if (!list) return;
	let popup = list.querySelector("menupopup");
	if (!popup) {
		popup = doc.createXULElement("menupopup");
		list.appendChild(popup);
	}
	let entries = ybAllFamilyEntries();
	let signature = entries.map((e) => e.id + "\u0000" + e.source + "\u0000" + ybFamilyLabel(e)).join("\u0001");
	if (popup.getAttribute("data-yb-signature") === signature) return;
	while (popup.firstChild) popup.removeChild(popup.firstChild);
	for (let entry of entries) {
		let item = doc.createXULElement("menuitem");
		item.setAttribute("value", entry.id);
		// 用户主题名走纯文本 attribute，不拼 HTML/CSS。
		item.setAttribute("label", ybFamilyLabel(entry));
		popup.appendChild(item);
	}
	popup.setAttribute("data-yb-signature", signature);
}

function setPaneNotice(doc, text) {
	let notice = doc.getElementById("yb-mcp-notice");
	if (notice) notice.setAttribute("value", text || "");
}

function syncCustomThemeList(doc) {
	let host = doc.getElementById("yb-custom-list");
	if (!host) return;
	let themes = Yaobian.customThemes || [];
	let empty = doc.getElementById("yb-custom-empty");
	if (empty) {
		if (themes.length) empty.setAttribute("hidden", "true");
		else empty.removeAttribute("hidden");
	}
	host.textContent = "";
	let active = String(ybGet(YB_FAMILY_PREF) || "");
	for (let theme of themes) {
		let row = doc.createXULElement("hbox");
		row.setAttribute("align", "center");
		row.setAttribute("data-yb-custom-theme", theme.id);
		let label = doc.createXULElement("label");
		label.setAttribute("flex", "1");
		label.setAttribute("crop", "end");
		let isActive = theme.id === active;
		let text = theme.name + "　·　修订 " + theme.revision;
		if (isActive) text += "　·　正在使用（先切换到别的主题再删除）";
		label.setAttribute("value", text);
		row.appendChild(label);
		let button = doc.createXULElement("button");
		button.setAttribute("data-yb-delete-theme", theme.id);
		button.setAttribute("label", "删除");
		button.disabled = isActive;
		if (isActive) button.setAttribute("tooltiptext", "正在使用的自定义主题不能删除。");
		else button.setAttribute("tooltiptext", "删除这个自定义主题");
		row.appendChild(button);
		host.appendChild(row);
	}
}

function syncMcpPane(doc) {
	let status = ybMcpStatus();
	let enabled = doc.getElementById("yb-mcp-enabled");
	if (enabled) enabled.checked = status.enabled;
	let state = doc.getElementById("yb-mcp-state");
	if (state) {
		state.setAttribute(
			"value",
			status.enabled && status.registered
				? "已开启：只在 Zotero 运行时于本机回环地址提供 MCP。"
				: status.enabled
					? "开启失败：本机接口此刻不可用。关闭后再试，或查看错误控制台。"
					: "已关闭：没有注册 MCP 端点。"
		);
	}
	let address = doc.getElementById("yb-mcp-address");
	if (address) {
		address.setAttribute("value", status.address);
		address.setAttribute("tooltiptext", status.address);
	}
	let token = doc.getElementById("yb-mcp-token-state");
	if (token) {
		token.setAttribute(
			"value",
			status.tokenReady ? "已生成，已隐藏；需要时点「复制令牌」。" : "尚未生成；第一次开启时自动创建。"
		);
	}
	let copyToken = doc.getElementById("yb-mcp-copy-token");
	if (copyToken) copyToken.disabled = !status.tokenReady;
	let reset = doc.getElementById("yb-mcp-reset-token");
	if (reset) reset.disabled = !status.tokenReady;
}

function initPane(root) {
	let doc = root.ownerDocument;
	ybPaneDocs.add(doc);
	// The items go in a menupopup CHILD, not on the menulist itself. Putting
	// them straight on the menulist renders every label inline, spilling out
	// of the control -- it looks like a styling bug but it is a structural one.
	// Zotero's own drop-downs do it this way (preferences_export.js
	// buildQuickCopyFormatDropDown). 37 个内置 + 用户保存的自定义主题都由同一
	// 个 rebuildPaneFamilies 填入，创建/改名/删除后整体重建。
	rebuildPaneFamilies(doc);

	let on = (id, type, fn) => {
		let el = doc.getElementById(id);
		if (el) {
			el.addEventListener(type, fn);
		}
	};
	on("yb-family", "command", (e) => ybRequestApply(e.target.value));
	on("yb-scheme", "command", () => {
		applyScheme(Number(doc.getElementById("yb-scheme").value));
	});
	on("yb-wp-on", "command", (e) => setWallpaperEnabled(e.target.checked));
	on("yb-wp-choose", "command", () => chooseWallpaper());
	on("yb-wp-clear", "command", () => clearWallpaper());
	// Live readout while dragging, commit on release. The value is a string
	// from the input; Number() here is what keeps the int pref an int.
	on("yb-wp-opacity", "input", (e) => showOpacity(doc, Number(e.target.value)));
	on("yb-wp-opacity", "change", (e) => setWallpaperOpacity(Number(e.target.value)));
	on("yb-restore", "command", () => restoreOriginalColors());
	on("yb-mcp-enabled", "command", (e) => {
		let want = !!e.target.checked;
		let ok = setMcpEnabled(want);
		setPaneNotice(doc, ok ? (want ? "已开启。请把上方地址和令牌交给本机 AI 客户端。" : "已关闭；旧连接不再可用，自定义主题和令牌仍保留。") : "开启失败；本机接口此刻不可用。");
	});
	on("yb-mcp-copy-address", "command", () => {
		setPaneNotice(doc, copyMcpAddress() ? "地址已复制到剪贴板。" : "复制失败，请手动选择上方地址。");
	});
	on("yb-mcp-copy-token", "command", () => {
		setPaneNotice(doc, copyMcpToken() ? "令牌已复制到剪贴板；请只交给信任的 AI 客户端。" : "没有可复制的令牌，先开启开关。");
	});
	on("yb-mcp-reset-token", "command", () => {
		resetMcpToken();
		setPaneNotice(doc, "令牌已重置。旧令牌和旧客户端连接立即失效，请把新令牌重新交给客户端。");
	});
	on("yb-custom-list", "click", async (e) => {
		let target = e.target;
		while (target && target !== doc && !(target.getAttribute && target.getAttribute("data-yb-delete-theme"))) {
			target = target.parentNode;
		}
		let id = target && target.getAttribute ? target.getAttribute("data-yb-delete-theme") : null;
		if (!id) return;
		let theme = (Yaobian.customThemes || []).find((t) => t.id === id);
		if (!theme) return;
		let win = doc.defaultView;
		let okToDelete =
			win && typeof win.confirm === "function"
				? win.confirm("确定删除自定义主题「" + theme.name + "」吗？\n这会删除它的全部配色和修订历史，不能撤销；正在使用的主题不能删除。")
				: false;
		if (!okToDelete) return;
		try {
			let result = await deleteCustomTheme(id);
			if (result && result.ok) setPaneNotice(doc, "已删除自定义主题「" + theme.name + "」。");
			else if (result && result.error) setPaneNotice(doc, "没有删除：" + result.error.message);
		} catch (err) {
			Zotero.logError(err);
			setPaneNotice(doc, "删除失败；主题库保持原样。");
		}
		notifyPane();
	});

	syncPane(doc);
}

function showOpacity(doc, value) {
	let out = doc.getElementById("yb-wp-opacity-value");
	if (out) {
		out.setAttribute("value", value + "%");
	}
}

function syncPane(doc) {
	let list = doc.getElementById("yb-family");
	if (!list) {
		return;
	}
	rebuildPaneFamilies(doc);
	let family = currentFamily();
	list.value = family ? family.id : "";

	let scheme = doc.getElementById("yb-scheme");
	if (scheme) {
		scheme.value = String(ybGet(YB_SCHEME_PREF));
	}

	let enabled = doc.getElementById("yb-wp-on");
	if (enabled) {
		enabled.checked = !!ybGet(YB_WP_ON);
	}
	let path = ybGet(YB_WP_PATH) || "";
	let pathLabel = doc.getElementById("yb-wp-path");
	if (pathLabel) {
		// A bare filename is useless here -- two pictures called 壁纸.png are
		// indistinguishable -- so show the whole path and let crop=center chew
		// the middle out when it does not fit.
		pathLabel.setAttribute("value", path || "（未选择）");
		pathLabel.setAttribute("tooltiptext", path || "（未选择）");
	}
	let clear = doc.getElementById("yb-wp-clear");
	if (clear) {
		clear.disabled = !path;
	}
	let opacity = Number(ybGet(YB_WP_OPACITY));
	if (!Number.isFinite(opacity)) {
		opacity = YB_WP_DEFAULT_OPACITY;
	}
	let slider = doc.getElementById("yb-wp-opacity");
	if (slider && doc.activeElement !== slider) {
		slider.value = String(opacity);
	}
	showOpacity(doc, opacity);

	renderSwatches(doc, family);

	let status = doc.getElementById("yb-status");
	if (status) {
		let exists = path ? isReadableFile(path) : false;
		let bits = [
			"插件 v" + Yaobian.version + " · Zotero " + Zotero.version,
			Yaobian.themes.length + " 个内置家族 · " + (Yaobian.customThemes || []).length + " 个自定义主题",
			"壁纸：" + (!path ? "未选择" : exists ? "已就绪" : "文件找不到了"),
		];
		status.setAttribute("value", bits.join("　·　"));
	}
	syncCustomThemeList(doc);
	syncMcpPane(doc);
}

/* The role names a user sees, in the order the chips are drawn. These are also
 * the tooltips, which is why they are not the internal keys -- "surface" means
 * nothing to anyone who has not read themes.js. */
const YB_ROLE_ORDER = [
	["background", "底色"],
	["side", "侧栏"],
	["tab", "标签栏"],
	["surface", "浮层"],
	["accent", "强调色"],
	["foreground", "文字"],
];

/* A row of chips: the picked family's role colours for whichever scheme is
 * actually in effect. matchMedia, not a second read of the pref -- "跟随系统"
 * is a real case and only the media query knows how it resolved. */
function renderSwatches(doc, family) {
	let host = doc.getElementById("yb-swatches");
	if (!host) {
		return;
	}
	host.textContent = "";
	if (!family) {
		return;
	}
	let win = doc.defaultView;
	let dark = !!(win && win.matchMedia && win.matchMedia("(prefers-color-scheme: dark)").matches);
	let role = dark ? family.dark : family.light;
	for (let [key, label] of YB_ROLE_ORDER) {
		let chip = doc.createElementNS(YB_XHTML_NS, "div");
		chip.setAttribute(
			"style",
			"width:20px;height:20px;border-radius:4px;margin-inline-end:4px;" +
				"box-shadow:inset 0 0 0 1px rgba(128,128,128,.45);" +
				"background:" + role[key] + ";"
		);
		chip.setAttribute("title", label + " " + role[key]);
		host.appendChild(chip);
	}
}

function pushToOpenReaders(themes, alsoThemes) {
	for (let reader of Zotero.Reader._readers) {
		let internal = reader._internalReader;
		if (!internal) {
			continue;
		}
		try {
			if (alsoThemes) {
				// SyncedSettings has an observer that does this too, but it is
				// async -- doing it here means the swatch list is right the
				// moment the menu closes.
				internal.setCustomThemes(
					Components.utils.cloneInto(themes, reader._iframeWindow)
				);
			}
			internal.setLightTheme(YB_LIGHT_ID);
			internal.setDarkTheme(YB_DARK_ID);
		} catch (e) {
			Zotero.logError(e);
		}
	}
}
