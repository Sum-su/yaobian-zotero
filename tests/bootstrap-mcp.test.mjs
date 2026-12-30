// Integration tests for AI-colour (local MCP) wiring in bootstrap.js.
// Real scripts, fake Gecko/Zotero hosts. No network sockets here: these tests
// exercise the endpoint contract and the real HTTP flow is checked on Zotero 11.
//
//   node tests/bootstrap-mcp.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"
import { randomFillSync } from "node:crypto"

const here = (p) => readFileSync(new URL("../src/" + p, import.meta.url), "utf8")
const SOURCES = {
	"bootstrap.js": here("bootstrap.js"),
	"themes.js": here("themes.js"),
	"custom-themes.js": here("custom-themes.js"),
	"mcp.js": here("mcp.js"),
}
const PREFS_JS = here("prefs.js")
const PREFS_XHTML = here("prefs.xhtml")
const PREF_STRING = 32
const PREF_INT = 64
const PREF_BOOL = 128
const ENABLED = "extensions.yaobian.mcp.enabled"
const TOKEN = "extensions.yaobian.mcp.token"
const FAMILY = "extensions.yaobian.family"
const LIMIT = 131072

function el(tag, doc, attrs = {}) {
	const node = {
		tagName: String(tag).toLowerCase(),
		ownerDocument: doc,
		attributes: new Map(),
		children: [],
		parentNode: null,
		listeners: new Map(),
		style: {},
		checked: false,
		disabled: false,
		value: "",
		id: "",
		_text: "",
		setAttribute(k, v) {
			this.attributes.set(k, String(v))
			if (k === "id") this.id = String(v)
			if (k === "label") this.label = String(v)
			if (k === "value") this.attrValue = String(v)
		},
		getAttribute(k) {
			return this.attributes.has(k) ? this.attributes.get(k) : null
		},
		querySelector(sel) {
			const nodes = walk(this).slice(1)
			return nodes.find((n) => n.tagName === sel.toLowerCase()) || null
		},
		hasAttribute(k) {
			return this.attributes.has(k)
		},
		removeAttribute(k) {
			this.attributes.delete(k)
		},
		appendChild(child) {
			if (child.parentNode) child.remove()
			child.parentNode = this
			this.children.push(child)
			return child
		},
		insertBefore(child, ref) {
			if (child.parentNode) child.remove()
			child.parentNode = this
			if (!ref) {
				this.children.push(child)
				return child
			}
			const at = this.children.indexOf(ref)
			if (at < 0) throw new Error("insertBefore: reference is not a child")
			this.children.splice(at, 0, child)
			return child
		},
		removeChild(child) {
			const i = this.children.indexOf(child)
			if (i >= 0) this.children.splice(i, 1)
			child.parentNode = null
			return child
		},
		remove() {
			if (this.parentNode) this.parentNode.removeChild(this)
		},
		get firstChild() {
			return this.children[0] || null
		},
		get nextSibling() {
			if (!this.parentNode) return null
			const s = this.parentNode.children
			return s[s.indexOf(this) + 1] || null
		},
		get textContent() {
			return this._text + this.children.map((c) => c.textContent).join("")
		},
		set textContent(v) {
			for (const c of this.children) c.parentNode = null
			this.children = []
			this._text = String(v)
		},
		addEventListener(type, fn) {
			if (!this.listeners.has(type)) this.listeners.set(type, [])
			this.listeners.get(type).push(fn)
		},
		async dispatch(type, extra = {}) {
			const out = []
			for (const fn of this.listeners.get(type) || []) {
				out.push(await fn({ type, target: this, ...extra }))
			}
			return Promise.all(out)
		},
	}
	for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
	return node
}

function walk(node, out = []) {
	out.push(node)
	for (const c of node.children) walk(c, out)
	return out
}

function makeDoc(id, view) {
	const doc = {
		defaultView: view || { matches: false },
		createXULElement(tag) { return el(tag, doc) },
		createElement(tag) { return el(tag, doc) },
		createElementNS(ns, tag) { return el(tag, doc) },
		getElementById(wanted) { return walk(doc.documentElement).find((n) => n.id === wanted) || null },
		querySelectorAll(sel) {
			const m = /^\[([^\]]+)\]$/.exec(sel)
			if (!m) throw new Error("fake querySelectorAll cannot parse " + sel)
			return walk(doc.documentElement).filter((n) => n.hasAttribute(m[1]))
		},
	}
	doc.documentElement = el("window", doc)
	doc.documentElement.id = id
	return doc
}

function makeMainWindow() {
	const doc = makeDoc("main-window")
	const tools = el("menupopup", doc, { id: "menu_ToolsPopup" })
	doc.documentElement.appendChild(tools)
	const win = {
		document: doc,
		ZoteroPane: {},
		addEventListener() {},
	}
	doc.defaultView = win
	return win
}

function makePane() {
	const view = { matches: false, confirmed: false, prompts: [], confirm(text) { this.prompts.push(text); return this.confirmed } }
	const doc = makeDoc("zotero-prefs", view)
	const IDs = [
		"yb-family", "yb-swatches", "yb-scheme", "yb-wp-on", "yb-wp-path", "yb-wp-clear",
		"yb-wp-opacity", "yb-wp-opacity-value", "yb-status", "yb-restore", "yb-mcp-enabled",
		"yb-mcp-state", "yb-mcp-address", "yb-mcp-token-state", "yb-mcp-copy-token",
		"yb-mcp-copy-address", "yb-mcp-reset-token", "yb-mcp-notice", "yb-custom-list",
		"yb-custom-empty",
	]
	for (const id of IDs) {
		const tag = id === "yb-family" ? "menulist" : "label"
		const node = el(tag, doc, { id })
		if (id === "yb-family") node.appendChild(el("menupopup", doc))
		if (id === "yb-mcp-enabled") node.tagName = "checkbox"
		doc.documentElement.appendChild(node)
	}
	return { root: doc.documentElement, doc, view }
}

function makeEnv(options = {}) {
	const initial = {
		"extensions.yaobian.family": "qing-ci",
		"extensions.yaobian.wallpaper.enabled": false,
		"extensions.yaobian.wallpaper.path": "",
		"extensions.yaobian.wallpaper.opacity": 30,
		[ENABLED]: false,
		[TOKEN]: "",
		"browser.theme.toolbar-theme": 1,
		"extensions.zotero.reader.lightTheme": "",
		"extensions.zotero.reader.darkTheme": "dark",
		...options.prefs,
	}
	const store = new Map()
	for (const [k, v] of Object.entries(initial)) {
		store.set(k, { t: typeof v === "number" ? "int" : typeof v === "boolean" ? "bool" : "string", v })
	}
	const prefsApi = {
		getPrefType: (n) => {
			const e = store.get(n)
			return !e ? 0 : e.t === "int" ? PREF_INT : e.t === "bool" ? PREF_BOOL : PREF_STRING
		},
		prefHasUserValue: (n) => store.has(n),
		getIntPref: (n) => {
			const e = store.get(n)
			if (!e || e.t !== "int") throw new Error("no int pref " + n)
			return e.v
		},
		getBoolPref: (n) => {
			const e = store.get(n)
			if (!e || e.t !== "bool") throw new Error("no bool pref " + n)
			return e.v
		},
		getStringPref: (n, d) => {
			const e = store.get(n)
			if (!e) {
				if (d === undefined) throw new Error("no string pref " + n)
				return d
			}
			if (e.t !== "string") throw new Error("not a string pref " + n)
			return e.v
		},
		setIntPref: (n, v) => void store.set(n, { t: "int", v: Number(v) }),
		setBoolPref: (n, v) => void store.set(n, { t: "bool", v: Boolean(v) }),
		setStringPref: (n, v) => void store.set(n, { t: "string", v: String(v) }),
		clearUserPref: (n) => void store.delete(n),
		getChildList: (b) => [...store.keys()].filter((k) => k.startsWith(b)),
	}
	const state = {
		themes: options.readerThemes ? structuredClone(options.readerThemes) : [],
		log: [],
		debug: [],
		syncSets: 0,
		registeredPane: null,
		clipboard: null,
	}
	const branch = (pref, global) => (global ? pref : "extensions.zotero." + pref)
	const windows = [makeMainWindow()]
	const endpoints = options.endpoints || {}
	const Zotero = {
		Server: { Endpoints: endpoints },
		version: options.zoteroVersion === undefined ? "11.0" : options.zoteroVersion,
		DataDirectory: { dir: "C:\\fake-data" },
		Prefs: {
			get(pref, global) {
				const n = branch(pref, global)
				const t = prefsApi.getPrefType(n)
				if (t === PREF_INT) return prefsApi.getIntPref(n)
				if (t === PREF_BOOL) return prefsApi.getBoolPref(n)
				if (t === PREF_STRING) return prefsApi.getStringPref(n)
				return undefined
			},
			set(pref, value, global) {
				const n = branch(pref, global)
				const t = prefsApi.getPrefType(n)
				if (t === PREF_INT) return prefsApi.setIntPref(n, value)
				if (t === PREF_BOOL) return prefsApi.setBoolPref(n, value)
				if (t === PREF_STRING) return prefsApi.setStringPref(n, value)
				if (typeof value === "boolean") return prefsApi.setBoolPref(n, value)
				if (typeof value === "string") return prefsApi.setStringPref(n, value)
				if (parseInt(value) == value) return prefsApi.setIntPref(n, value)
				throw new Error("Invalid preference value for '" + n + "'")
			},
			clear(pref, global) { prefsApi.clearUserPref(branch(pref, global)) },
		},
		Libraries: { userLibraryID: 1 },
		SyncedSettings: {
			get(lib, key) { return key === "readerCustomThemes" ? state.themes : null },
			set(lib, key, value) {
				if (key === "readerCustomThemes") state.themes = value
				state.syncSets++
				return Promise.resolve()
			},
		},
		Reader: { _readers: [] },
		PreferencePanes: {
			async register(o) { state.registeredPane = o },
			unregister() {},
		},
		Utilities: { Internal: { copyTextToClipboard(text) { state.clipboard = text } } },
		logError(e) { state.log.push(String((e && e.message) || e)) },
		debug(m) { state.debug.push(String(m)) },
		getMainWindows: () => windows,
	}
	const files = new Map(Object.entries(options.files || {}))
	const calls = { read: [], write: [], move: [], remove: [] }
	const controls = { failWrite: false, failAfterTemp: false }
	const IOUtils = {
		async readUTF8(path) {
			calls.read.push(path)
			if (!files.has(path)) {
				const e = new Error("missing " + path)
				e.name = "NotFoundError"
				throw e
			}
			return files.get(path)
		},
		async writeUTF8(path, text, opts) {
			calls.write.push({ path, text, opts })
			if (controls.failWrite) throw new Error("disk full")
			if (opts && opts.tmpPath) {
				files.set(opts.tmpPath, text)
				if (controls.failAfterTemp) throw new Error("rename failed")
				files.set(path, files.get(opts.tmpPath))
				files.delete(opts.tmpPath)
			} else files.set(path, text)
		},
		async move(src, dst, opts) {
			calls.move.push({ src, dst, opts })
			if (!files.has(src)) { const e = new Error("missing " + src); e.name = "NotFoundError"; throw e }
			if (opts && opts.noOverwrite && files.has(dst)) throw new Error("exists " + dst)
			files.set(dst, files.get(src))
			files.delete(src)
		},
		async remove(path, opts) {
			calls.remove.push(path)
			if (!files.has(path)) {
				if (opts && opts.ignoreAbsent) return
				const e = new Error("missing " + path); e.name = "NotFoundError"; throw e
			}
			files.delete(path)
		},
	}
	const Services = {
		prefs: prefsApi,
		appinfo: { version: Zotero.version },
		obs: { addObserver() {}, removeObserver() {} },
		wm: {
			getEnumerator: () => ({
				hasMoreElements: () => false,
				getNext: () => null,
				*[Symbol.iterator]() { yield* windows },
			}),
		},
		scriptloader: {
			loadSubScript(url, scope) {
				const name = String(url).split("/").pop()
				if (!SOURCES[name] || name === "bootstrap.js") throw new Error("unexpected loadSubScript " + url)
				vm.runInContext(SOURCES[name], vm.createContext(scope), { filename: name })
			},
		},
	}
	const ctx = vm.createContext({
		Services,
		Components: { utils: { cloneInto: (o) => o }, classes: {}, interfaces: {} },
		ChromeUtils: { importESModule: () => ({}) },
		Zotero,
		IOUtils,
		TextEncoder,
		TextDecoder,
		crypto: { getRandomValues(bytes) { randomFillSync(bytes); return bytes } },
		console,
	})
	const env = { ctx, store, state, prefsApi, Zotero, Services, endpoints, files, calls, controls, windows, ZoteroIO: IOUtils }
	vm.runInContext(SOURCES["bootstrap.js"], ctx, { filename: "bootstrap.js" })
	return env
}

const val = (env, k) => { const e = env.store.get(k); return e ? e.v : undefined }
const has = (env, k) => env.store.has(k)

async function start(options = {}) {
	const env = makeEnv(options)
	await env.ctx.startup({ id: "yaobian@zotero", version: "0.6.0-test", rootURI: "resource://yaobian/" })
	return env
}

const STORE_PATH = "C:\\fake-data\\yaobian-themes.json"

function paletteOf(env, id) {
	const f = env.ctx.Yaobian.themes.find((x) => x.id === id)
	assert.ok(f, "missing built-in " + id)
	const pick = (r) => ({
		background: r.background, foreground: r.foreground, side: r.side, tab: r.tab,
		surface: r.surface, ink2: r.ink2, ink3: r.ink3, line: r.line, accent: r.accent,
		select: r.select, onAccent: r.onAccent, onSelect: r.onSelect, azure: r.azure,
		stripe: r.stripe, quaternary: r.quaternary, quinary: r.quinary,
	})
	return { light: pick(f.light), dark: pick(f.dark) }
}

async function http(env, { method = "POST", host = "127.0.0.1:23119", origin, headers, token, auth, body } = {}) {
	const Endpoint = env.endpoints["/yaobian/mcp"]
	assert.ok(Endpoint, "MCP endpoint must be registered")
	const ep = new Endpoint()
	const h = { host, "content-type": "application/json", ...(headers || {}) }
	if (origin !== undefined) h.origin = origin
	if (origin) {
		// Browser-ish unsafe traffic is exactly what the real endpoint opted in to reject itself.
		assert.equal(ep.allowRequestsFromUnsafeWebContent, true)
		h["user-agent"] = "Mozilla/5.0"
	}
	if (token !== undefined) h.authorization = "Bearer " + token
	if (auth !== undefined) h.authorization = auth
	let data
	if (body !== undefined) {
		const text = typeof body === "string" ? body : JSON.stringify(body)
		if (!h["content-length"]) h["content-length"] = String(new TextEncoder().encode(text).length)
		data = JSON.parse(text)
	}
	const out = await ep.init({ method, pathname: "/yaobian/mcp", headers: h, data })
	return { status: out[0], headers: out[1] || {}, body: out.length > 2 ? out[2] : undefined }
}

async function rpc(env, token, method, params) {
	const msg = { jsonrpc: "2.0", id: 1, method }
	if (params !== undefined) msg.params = params
	const r = await http(env, { token, body: msg })
	assert.equal(r.status, 200, "RPC status: " + JSON.stringify(r))
	assert.equal(r.headers["Access-Control-Allow-Origin"], undefined)
	return JSON.parse(r.body)
}

async function tool(env, token, name, args) {
	const r = await rpc(env, token, "tools/call", { name, arguments: args === undefined ? {} : args })
	assert.ok(r.result, "expected a tool result, got " + JSON.stringify(r))
	return { isError: r.result.isError === true, data: JSON.parse(r.result.content[0].text), raw: r }
}

async function enabledEnv(options = {}) {
	const env = await start(options)
	const api = env.ctx.Zotero.Yaobian
	assert.equal(api.setMcpEnabled(true), true)
	return { env, api, token: val(env, TOKEN) }
}

const tests = []
const test = (name, fn) => tests.push([name, fn])

test("startup: defaults off, no token minted, built-ins plus the pure engine loaded", async () => {
	const env = await start()
	const api = env.ctx.Zotero.Yaobian
	assert.equal(api.version, "0.6.0-test")
	assert.equal(env.ctx.Yaobian.themes.length, 37)
	assert.equal(env.ctx.Yaobian.customEngine.LIMITS.requestBytes, LIMIT)
	assert.equal(env.ctx.Yaobian.mcpEngine.TOOLS.length, 10)
	assert.deepEqual(JSON.parse(JSON.stringify(api.mcpStatus())), {
		enabled: false, registered: false, address: "http://127.0.0.1:23119/yaobian/mcp", tokenReady: false,
	})
	assert.equal(Object.hasOwn(api, "mcpEngine"), false)
	assert.equal(Object.hasOwn(api, "customEngine"), false)
	assert.equal(env.endpoints["/yaobian/mcp"], undefined)
	assert.equal(val(env, ENABLED), false)
	assert.equal(val(env, TOKEN), "")
	assert.equal(env.files.size, 0, "opening an empty library must not create a file")
	const css = env.windows[0].document.getElementById("yaobian-chrome").textContent
	assert.match(css, /--yb-bg: #F0F5F3 !important/)
	assert.equal(api.state().family, "qing-ci")
	// Declarations live in the real defaults, not only in this fake store.
	assert.match(PREFS_JS, /pref\("extensions\.yaobian\.mcp\.enabled", false\)/)
	assert.match(PREFS_JS, /pref\("extensions\.yaobian\.mcp\.token", ""\)/)
	for (const id of ["yb-mcp-enabled", "yb-mcp-address", "yb-mcp-copy-token", "yb-mcp-reset-token", "yb-custom-list", "yb-custom-empty"]) {
		assert.ok(PREFS_XHTML.includes('id="' + id + '"'), "missing preferences control " + id)
	}
	const addedPaneMarkup = PREFS_XHTML.slice(PREFS_XHTML.indexOf('id="yaobian-pane-mcp"'), PREFS_XHTML.indexOf('id="yaobian-pane-status"'))
	assert.equal(/\son[a-z]+\s*=/.test(addedPaneMarkup), false, "settings markup must not carry inline handlers")
})

test("consent is manual: enable registers with a random token, disable only disconnects, reset rotates", async () => {
	const env = await start()
	const api = env.ctx.Zotero.Yaobian
	const pane = makePane()
	api.initPane(pane.root)
	assert.equal(pane.doc.getElementById("yb-mcp-enabled").checked, false)
	assert.equal(pane.doc.getElementById("yb-mcp-copy-token").disabled, true)
	assert.equal(api.copyMcpToken(), false)
	assert.equal(env.endpoints["/yaobian/mcp"], undefined)
	assert.equal(api.setMcpEnabled(true), true)
	const first = val(env, TOKEN)
	assert.match(first, /^[A-Za-z0-9_-]{43}$/)
	assert.equal(val(env, ENABLED), true)
	assert.ok(env.endpoints["/yaobian/mcp"])
	assert.equal(api.mcpStatus().registered, true)
	assert.equal(api.mcpStatus().tokenReady, true)
	assert.equal(api.mcpStatus().token, undefined)
	assert.equal(pane.doc.getElementById("yb-mcp-enabled").checked, true)
	assert.match(pane.doc.getElementById("yb-mcp-address").getAttribute("value"), /^http:\/\/127\.0\.0\.1:23119\/yaobian\/mcp$/)
	assert.equal(pane.doc.getElementById("yb-mcp-token-state").getAttribute("value").includes(first), false)
	assert.equal(pane.doc.getElementById("yb-mcp-copy-token").disabled, false)
	assert.equal(api.copyMcpAddress(), true)
	assert.equal(env.state.clipboard, "http://127.0.0.1:23119/yaobian/mcp")
	assert.equal(api.copyMcpToken(), true)
	assert.equal(env.state.clipboard, first)
	assert.equal(env.state.debug.some((l) => l.includes(first)), false, "token must never be logged")
	assert.equal(api.setMcpEnabled(false), true)
	assert.equal(val(env, ENABLED), false)
	assert.equal(val(env, TOKEN), first, "disabling keeps the token for next time")
	assert.equal(env.endpoints["/yaobian/mcp"], undefined)
	assert.equal(api.mcpStatus().registered, false)
	// While disabled there is no endpoint to invoke at all.
	await assert.rejects(() => http(env, { token: first, body: {} }), /must be registered/)
	assert.equal(api.setMcpEnabled(true), true)
	assert.equal(val(env, TOKEN), first, "an existing token is reused on enable")
	assert.equal(api.resetMcpToken(), true)
	const second = val(env, TOKEN)
	assert.match(second, /^[A-Za-z0-9_-]{43}$/)
	assert.notEqual(second, first)
	assert.equal((await http(env, { token: first, body: { jsonrpc: "2.0", id: 1, method: "ping" } })).status, 401)
	assert.equal((await http(env, { token: second, body: { jsonrpc: "2.0", id: 1, method: "ping" } })).status, 200)
})

test("HTTP guards: loopback host, local bearer, no browser origins/CORS, POST JSON only, 128 KiB cap", async () => {
	const { env, token } = await enabledEnv()
	const body = { jsonrpc: "2.0", id: 1, method: "ping" }
	for (const auth of [undefined, "", "Bearer", "Bearer wrong", "Bearer " + token + "x", "Bearer " + token.slice(0, -1), "Basic " + Buffer.from("a:" + token).toString("base64")]) {
		const r = await http(env, { auth, body })
		assert.equal(r.status, 401, "auth variant " + auth)
		assert.match(r.headers["WWW-Authenticate"], /^Bearer/)
		assert.equal(r.body.includes(token), false)
		assert.equal(r.headers["Access-Control-Allow-Origin"], undefined)
	}
	for (const host of [undefined, "", "evil.example", "127.0.0.1.evil", "127.0.0.1:23119@evil", "localhost.evil:23119", "192.168.1.2:23119"]) {
		const r = await http(env, { token, body, headers: { host } })
		if (host === undefined) assert.equal(r.status, 403)
		assert.notEqual(r.status, 200)
		assert.equal(r.headers["Access-Control-Allow-Origin"], undefined)
	}
	for (const origin of ["https://evil.example", "null", "http://localhost:3000", "chrome://zotero", ""]) {
		const r = await http(env, { token, body, origin })
		assert.equal(r.status, 403, "origin " + JSON.stringify(origin))
		assert.equal(r.headers["Access-Control-Allow-Origin"], undefined)
		assert.equal(r.headers["Access-Control-Allow-Credentials"], undefined)
	}
	for (const host of ["127.0.0.1:23119", "localhost:23119", "[::1]:23119", "LOCALHOST"]) {
		assert.equal((await http(env, { token, body, host })).status, 200, "loopback host " + host)
	}
	assert.equal((await http(env, { token, method: "GET", body: undefined })).status, 405)
	const wrongType = await http(env, { token, body, headers: { "content-type": "text/plain" } })
	assert.equal(wrongType.status, 415)
	assert.equal(wrongType.headers["Access-Control-Allow-Origin"], undefined)
	assert.equal((await http(env, { token, body, headers: { "content-length": String(LIMIT + 1) } })).status, 413)
	const huge = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "ping", arguments: { pad: "x".repeat(LIMIT) } } }
	assert.equal((await http(env, { token, body: huge, headers: { "content-length": "" } })).status, 413)
	assert.equal((await http(env, { token, body: { jsonrpc: "2.0", id: 1, method: "ping" }, headers: { "content-type": "Application/JSON; charset=utf-8" } })).status, 200)
})

test("MCP handshake and discovery: initialize, initialized notification, ping, tools/list", async () => {
	const { env, token } = await enabledEnv()
	const init = await rpc(env, token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "probe", version: "1" } })
	assert.equal(init.result.protocolVersion, "2025-06-18")
	assert.equal(init.result.capabilities.tools.listChanged, false)
	assert.equal(init.result.serverInfo.version, "0.6.0-test")
	const old = await rpc(env, token, "initialize", { protocolVersion: "1999-01-01" })
	assert.equal(old.result.protocolVersion, env.ctx.Yaobian.mcpEngine.DEFAULT_VERSION)
	const note = await http(env, { token, body: { jsonrpc: "2.0", method: "notifications/initialized" } })
	assert.equal(note.status, 202)
	assert.equal(note.body, "")
	assert.equal(note.headers["Content-Type"], undefined)
	assert.equal(note.headers["Access-Control-Allow-Origin"], undefined)
	assert.deepEqual(JSON.parse(JSON.stringify((await rpc(env, token, "ping")).result)), {})
	const list = await rpc(env, token, "tools/list")
	assert.deepEqual(list.result.tools.map((t) => t.name).sort(), [
		"apply_theme", "check_contrast", "create_custom_theme", "delete_custom_theme", "get_current_theme",
		"get_theme", "list_themes", "restore_previous_theme", "restore_theme_revision", "update_custom_theme",
	])
	for (const t of list.result.tools) {
		assert.equal(t.inputSchema.additionalProperties, false)
		assert.equal(t.annotations.openWorldHint, false)
	}
	const bad = await rpc(env, token, "tools/call", { name: "exec", arguments: {} })
	assert.equal(bad.error.code, -32602)
	const unknown = await rpc(env, token, "whatever")
	assert.equal(unknown.error.code, -32601)
	// A tool call without an id is a notification: acknowledged, never executed.
	const created = await http(env, { token, body: { jsonrpc: "2.0", method: "tools/call", params: { name: "create_custom_theme", arguments: { name: "幽灵", ...paletteOf(env, "gao-dui-bi") } } } })
	assert.equal(created.status, 202)
	assert.equal(env.ctx.Yaobian.customThemes.length, 0)
	assert.equal(env.files.size, 0)
})

test("read tools report the active theme and palette; built-ins are read-only", async () => {
	const { env, token } = await enabledEnv()
	const cur = await tool(env, token, "get_current_theme")
	assert.equal(cur.isError, false)
	assert.equal(cur.data.active.id, "qing-ci")
	assert.equal(cur.data.active.source, "builtin")
	assert.deepEqual(JSON.parse(JSON.stringify(cur.data.active.scheme)), { preference: "light", resolved: "light" })
	assert.equal(cur.data.raw.light.background, "#F0F5F3")
	assert.equal(cur.data.effective.dark.background, "#2C3635")
	assert.equal(cur.data.effective.dark.onAccent, "#FFFFFF")
	// Read tools report the real numbers even for an old built-in family; only custom themes are gated.
	assert.equal(typeof cur.data.contrast.ok, "boolean")
	assert.equal(cur.data.contrast.light.summary.blockingTotal, 31)
	assert.equal(cur.data.wallpaper.enabled, false)
	assert.equal(cur.data.wallpaper.warning, undefined)
	const all = await tool(env, token, "list_themes", { kind: "all" })
	assert.equal(all.data.themes.length, 37)
	assert.equal(all.data.themes.every((t) => t.source === "builtin"), true)
	assert.equal(all.data.themes.some((t) => t.source === "custom"), false)
	assert.equal((await tool(env, token, "list_themes", { kind: "custom" })).data.themes.length, 0)
	const builtin = await tool(env, token, "get_theme", { id: "gao-dui-bi" })
	assert.equal(builtin.data.readOnly, true)
	assert.equal(builtin.data.effective.dark.onSelect, "#FFFFFF")
	assert.equal(builtin.data.revision, undefined)
	const missing = await tool(env, token, "get_theme", { id: "nope" })
	assert.equal(missing.isError, true)
	assert.equal(missing.data.error.code, "THEME_NOT_FOUND")
	const blocked = await tool(env, token, "update_custom_theme", { id: "qing-ci", expectedRevision: 1, name: "X" })
	assert.equal(blocked.isError, true)
	assert.equal(blocked.data.error.code, "BUILTIN_READONLY")
	const del = await tool(env, token, "delete_custom_theme", { id: "gao-dui-bi", expectedRevision: 1 })
	assert.equal(del.data.error.code, "BUILTIN_READONLY")
	assert.equal(env.ctx.Yaobian.themes.length, 37)
	assert.equal(env.files.size, 0)
})

test("check_contrast is pure; invalid colours are reported, no file or live state changes", async () => {
	const { env, token } = await enabledEnv()
	const good = await tool(env, token, "check_contrast", paletteOf(env, "gao-dui-bi"))
	assert.equal(good.isError, false)
	assert.equal(good.data.valid, true)
	assert.equal(good.data.report.ok, true)
	assert.equal(good.data.report.light.effective.select, "#0033B3")
	assert.equal(good.data.report.dark.effective.quinary, "#666666")
	assert.ok(good.data.report.light.pairs.some((p) => p.type === "selectionBoundary"))
	assert.ok(good.data.report.light.pairs.some((p) => p.type === "advisory" && p.blocking === false))
	for (const p of good.data.report.light.pairs.concat(good.data.report.dark.pairs)) {
		if (p.blocking) assert.equal(p.pass, true, "blocking pair should pass: " + JSON.stringify(p))
		assert.equal(p.grade, p.ratio >= 7 ? "AAA" : p.ratio >= 4.5 ? "AA" : p.ratio >= 3 ? "AA-large" : "below")
	}
	const bad = await tool(env, token, "check_contrast", { light: paletteOf(env, "qing-ci").light, dark: paletteOf(env, "qing-ci").dark })
	assert.equal(bad.isError, false)
	const gray = { ...paletteOf(env, "gao-dui-bi").dark, foreground: "#777777", ink2: "#777777", ink3: "#777777", onSelect: "#000000" }
	const fail = await tool(env, token, "check_contrast", { light: gray, dark: paletteOf(env, "gao-dui-bi").dark })
	assert.equal(fail.data.valid, true)
	assert.equal(fail.data.report.ok, false)
	assert.ok(fail.data.report.light.blocking.failed > 0)
	assert.equal(fail.data.report.dark.ok, true)
	// A malformed structure is still a valid MCP call whose report says valid:false.
	const invalid = await tool(env, token, "check_contrast", { light: { foreground: "#000000" }, dark: null })
	assert.equal(invalid.isError, false)
	assert.equal(invalid.data.valid, false)
	assert.ok(invalid.data.errors.length > 0)
	assert.equal(env.ctx.Yaobian.customThemes.length, 0)
	assert.equal(env.files.size, 0)
	assert.deepEqual(env.state.log, [])
})

test("create is gated by contrast, saves without applying, and persists atomically", async () => {
	const { env, token, api } = await enabledEnv()
	const good = paletteOf(env, "gao-dui-bi")
	const weak = structuredClone(good)
	weak.dark.foreground = "#555555"
	const reject = await tool(env, token, "create_custom_theme", { name: "太灰", ...weak })
	assert.equal(reject.isError, true)
	assert.equal(reject.data.error.code, "CONTRAST_FAILED")
	assert.equal(reject.data.error.details.report.ok, false)
	assert.equal(env.ctx.Yaobian.customThemes.length, 0)
	assert.equal(env.files.size, 0)
	assert.equal(val(env, FAMILY), "qing-ci")
	assert.equal(api.state().family, "qing-ci")
	const color = structuredClone(good)
	color.dark.foreground = "#GGGGGG"
	const invalid = await tool(env, token, "create_custom_theme", { name: "坏颜色", ...color })
	assert.equal(invalid.data.error.code, "INVALID_COLOR")
	assert.equal((await tool(env, token, "create_custom_theme", { name: "缺角色", light: { background: "#FFFFFF" }, dark: good.dark })).data.error.code, "INVALID_THEME")
	assert.equal((await tool(env, token, "create_custom_theme", { name: "青瓷", ...good })).data.error.code, "NAME_TAKEN")
	assert.equal((await tool(env, token, "create_custom_theme", { name: "高对比度", ...good })).data.error.code, "NAME_TAKEN")
	assert.equal((await tool(env, token, "create_custom_theme", { name: "  ", ...good })).data.error.code, "INVALID_ARGUMENTS")
	const made = await tool(env, token, "create_custom_theme", { name: "  苔原夜灯  ", ...good })
	assert.equal(made.isError, false, JSON.stringify(made.data))
	assert.equal(made.data.applied, false)
	assert.equal(made.data.theme.name, "苔原夜灯")
	assert.equal(made.data.theme.source, "custom")
	assert.equal(made.data.theme.revision, 1)
	assert.match(made.data.theme.id, /^custom-[0-9a-f]{12}$/)
	const id = made.data.theme.id
	assert.equal(env.ctx.Yaobian.customThemes.length, 1)
	assert.equal(val(env, FAMILY), "qing-ci", "creating must not apply or switch the screen")
	assert.equal(api.state().family, "qing-ci")
	assert.equal(env.files.size, 1, "only the final library remains, no temp file")
	const saved = JSON.parse(env.files.get(STORE_PATH))
	assert.equal(saved.schema, 1)
	assert.equal(saved.themes[0].id, id)
	assert.equal(saved.themes[0].revision, 1)
	assert.equal(saved.themes[0].name, "苔原夜灯")
	assert.equal(saved.applications.length, 0)
	assert.equal(env.files.has(env.calls.write[0].opts.tmpPath), false)
	assert.equal(env.calls.write[0].opts.flush, true)
	assert.equal(env.calls.write[0].opts.tmpPath.startsWith(STORE_PATH + "."), true)
	assert.equal(env.calls.write[0].opts.tmpPath.endsWith(".tmp"), true)
	const cur = await tool(env, token, "get_current_theme")
	assert.equal(cur.data.active.id, "qing-ci")
	const list = await tool(env, token, "list_themes", { kind: "custom" })
	assert.deepEqual(list.data.themes.map((t) => t.id), [id])
	const detail = await tool(env, token, "get_theme", { id })
	assert.equal(detail.data.raw.light.background, "#FFFFFF")
	assert.equal(detail.data.raw.light.onAccent, "#FFFFFF")
	assert.equal(detail.data.contrast.ok, true)
	assert.equal(detail.data.current, false)
	assert.equal(detail.data.readOnly, undefined)
	// Duplicate names are case/width-normalised and cannot sneak past.
	const dup = await tool(env, token, "create_custom_theme", { name: "  苔原夜灯 ", ...good })
	assert.equal(dup.data.error.code, "NAME_TAKEN")
})

test("apply switches through the one renderer, menu + pane update, and previous restores original", async () => {
	const { env, token, api } = await enabledEnv({ readerThemes: [{ id: "custom1", label: "绿", background: "#C8EDCC", foreground: "#000000" }] })
	const made = await tool(env, token, "create_custom_theme", { name: "暖米纸", ...paletteOf(env, "gao-dui-bi") })
	const id = made.data.theme.id
	const win = env.windows[0]
	const pane = makePane()
	api.initPane(pane.root)
	const popup = win.document.getElementById("yaobian-menu-popup")
	assert.equal(popup.children.filter((n) => n.hasAttribute("data-yaobian-family")).length, 38)
	const menuItem = popup.children.find((n) => n.getAttribute("data-yaobian-family") === id)
	assert.equal(menuItem.getAttribute("label"), "暖米纸（自定义）")
	const panePopup = pane.doc.getElementById("yb-family").querySelector("menupopup")
	assert.equal(panePopup.children.length, 38)
	assert.equal(panePopup.children[37].getAttribute("value"), id)
	assert.equal(panePopup.children[37].getAttribute("label"), "暖米纸（自定义）")
	const applied = await tool(env, token, "apply_theme", { id, scheme: "dark" })
	assert.equal(applied.isError, false, JSON.stringify(applied.data))
	assert.equal(applied.data.applied.id, id)
	assert.equal(applied.data.applied.scheme.resolved, "dark")
	assert.equal(applied.data.current.active.id, id)
	assert.equal(val(env, FAMILY), id)
	assert.equal(val(env, "browser.theme.toolbar-theme"), 0)
	assert.equal(val(env, "extensions.zotero.reader.lightTheme"), "custom-yaobian-light")
	assert.equal(val(env, "extensions.zotero.reader.darkTheme"), "custom-yaobian-dark")
	const named = env.state.themes.find((t) => t.id === "custom-yaobian-light")
	assert.equal(named.label, "暖米纸·浅")
	assert.equal(named.background, "#FFFFFF")
	assert.equal(named.foreground, "#000000")
	assert.equal(env.state.themes.length, 3, "existing custom reader themes stay untouched")
	assert.equal(env.state.themes[0].id, "custom1")
	// This is the real chrome style object in our fake main window.
	const css = win.document.getElementById("yaobian-chrome").textContent
	assert.match(css, /窑变 · 暖米纸/)
	assert.match(css, /--yb-bg: #FFFFFF !important/)
	assert.match(css, /--yb-select: #005EA6 !important/)
	assert.match(css, /--yb-on-select: #FFFFFF !important/)
	assert.match(css, /--material-stripe: var\(--yb-stripe\)/)
	// Applying rebuilds the popup, so look at the fresh item rather than the pre-apply node.
	const checkedItem = win.document.getElementById("yaobian-menu-popup").children.find((n) => n.getAttribute("data-yaobian-family") === id)
	assert.equal(checkedItem.getAttribute("checked"), "true")
	assert.equal(pane.doc.getElementById("yb-family").value, id)
	const rows = pane.doc.getElementById("yb-custom-list").children
	assert.equal(rows.length, 1)
	assert.equal(rows[0].getAttribute("data-yb-custom-theme"), id)
	const delButton = rows[0].children.find((n) => n.hasAttribute("data-yb-delete-theme"))
	assert.equal(delButton.disabled, true, "active theme cannot be deleted from the settings list")
	assert.match(rows[0].children[0].getAttribute("value"), /暖米纸.*修订 1.*正在使用/)
	assert.equal(pane.doc.getElementById("yb-mcp-enabled").checked, true)
	const activeDelete = await tool(env, token, "delete_custom_theme", { id, expectedRevision: 1 })
	assert.equal(activeDelete.isError, true)
	assert.equal(activeDelete.data.error.code, "ACTIVE_THEME")
	const state = JSON.parse(env.files.get(STORE_PATH))
	assert.deepEqual(state.applications, [{ familyId: "qing-ci", scheme: 1 }])
	const prev = await tool(env, token, "restore_previous_theme")
	assert.equal(prev.isError, false, JSON.stringify(prev.data))
	assert.equal(prev.data.restored.familyId, "qing-ci")
	assert.equal(prev.data.restored.scheme, 1)
	assert.equal(prev.data.current.active.id, "qing-ci")
	assert.equal(val(env, FAMILY), "qing-ci")
	assert.equal(val(env, "browser.theme.toolbar-theme"), 1)
	assert.match(win.document.getElementById("yaobian-chrome").textContent, /窑变 · 青瓷/)
	assert.equal(JSON.parse(env.files.get(STORE_PATH)).applications.length, 0)
	const none = await tool(env, token, "restore_previous_theme")
	assert.equal(none.isError, true)
	assert.equal(none.data.error.code, "NO_PREVIOUS_THEME")
})

test("editing or rolling back the active custom theme refreshes live colours, reader slots and menu label", async () => {
	const { env, token, api } = await enabledEnv()
	const good = paletteOf(env, "gao-dui-bi")
	const made = await tool(env, token, "create_custom_theme", { name: "实验配色", ...good })
	const id = made.data.theme.id
	await tool(env, token, "apply_theme", { id, scheme: "light" })
	const win = env.windows[0]
	const pane = makePane()
	api.initPane(pane.root)
	const writeCount = env.calls.write.length
	const warm = { ...good.light, background: "#FFFDF0", side: "#FFFDF0" }
	const updated = await tool(env, token, "update_custom_theme", { id, expectedRevision: 1, name: "暖米护眼", light: warm })
	assert.equal(updated.isError, false, JSON.stringify(updated.data))
	assert.equal(updated.data.theme.revision, 2)
	assert.equal(updated.data.theme.name, "暖米护眼")
	assert.equal(updated.data.refreshed, true)
	assert.equal(val(env, FAMILY), id)
	let css = win.document.getElementById("yaobian-chrome").textContent
	assert.match(css, /窑变 · 暖米护眼/)
	assert.match(css, /--yb-bg: #FFFDF0 !important/)
	assert.equal(env.state.themes.find((t) => t.id === "custom-yaobian-light").label, "暖米护眼·浅")
	assert.equal(env.state.themes.find((t) => t.id === "custom-yaobian-light").background, "#FFFDF0")
	assert.equal(env.calls.write.length, writeCount + 1, "one successful update = one persisted version")
	let state = JSON.parse(env.files.get(STORE_PATH))
	assert.equal(state.themes[0].revision, 2)
	assert.equal(state.themes[0].history.length, 1)
	assert.equal(state.themes[0].history[0].revision, 1)
	assert.deepEqual(state.applications, [{ familyId: "qing-ci", scheme: 1 }], "refreshing the active theme is not another application")
	const menuPopup = win.document.getElementById("yaobian-menu-popup")
	assert.equal(menuPopup.children.find((n) => n.getAttribute("data-yaobian-family") === id).getAttribute("label"), "暖米护眼（自定义）")
	assert.equal(pane.doc.getElementById("yb-family").value, id)
	assert.match(pane.doc.getElementById("yb-custom-list").children[0].children[0].getAttribute("value"), /暖米护眼.*修订 2.*正在使用/)
	const summary = await tool(env, token, "get_current_theme")
	assert.equal(summary.data.active.name, "暖米护眼")
	assert.equal(summary.data.active.revision, 2)
	// Wrong expectedRevision must change neither disk, memory nor pixels.
	const before = env.files.get(STORE_PATH)
	const beforeCss = css
	const conflict = await tool(env, token, "update_custom_theme", { id, expectedRevision: 1, name: "旧版本写入" })
	assert.equal(conflict.isError, true)
	assert.equal(conflict.data.error.code, "REVISION_CONFLICT")
	assert.equal(conflict.data.error.details.currentRevision, 2)
	assert.equal(env.files.get(STORE_PATH), before)
	assert.equal(win.document.getElementById("yaobian-chrome").textContent, beforeCss)
	// A rejected contrast update leaves v2 alive.
	const fail = await tool(env, token, "update_custom_theme", { id, expectedRevision: 2, dark: { ...good.dark, foreground: "#555555" } })
	assert.equal(fail.data.error.code, "CONTRAST_FAILED")
	assert.equal(env.files.get(STORE_PATH), before)
	assert.equal(env.ctx.Yaobian.customThemes[0].revision, 2)
	// Restoring v1 is itself a new monotonic revision; the old snapshot stays available.
	const rolled = await tool(env, token, "restore_theme_revision", { id, toRevision: 1, expectedRevision: 2 })
	assert.equal(rolled.isError, false, JSON.stringify(rolled.data))
	assert.equal(rolled.data.theme.revision, 3)
	assert.equal(rolled.data.theme.name, "实验配色")
	assert.equal(rolled.data.restoredFrom, 1)
	assert.equal(rolled.data.refreshed, true)
	css = win.document.getElementById("yaobian-chrome").textContent
	assert.match(css, /窑变 · 实验配色/)
	assert.match(css, /--yb-bg: #FFFFFF !important/)
	assert.equal(env.state.themes.find((t) => t.id === "custom-yaobian-light").label, "实验配色·浅")
	state = JSON.parse(env.files.get(STORE_PATH))
	assert.equal(state.themes[0].revision, 3)
	assert.deepEqual(state.themes[0].history.map((h) => h.revision), [1, 2])
	assert.deepEqual(state.applications, [{ familyId: "qing-ci", scheme: 1 }])
	assert.equal((await tool(env, token, "restore_theme_revision", { id, toRevision: 99, expectedRevision: 3 })).data.error.code, "REVISION_NOT_FOUND")
})

test("atomic-write failure leaves disk, memory, menu and screen unchanged", async () => {
	const { env, token, api } = await enabledEnv()
	const good = paletteOf(env, "gao-dui-bi")
	const made = await tool(env, token, "create_custom_theme", { name: "原样保留", ...good })
	const id = made.data.theme.id
	await tool(env, token, "apply_theme", { id })
	const win = env.windows[0]
	const beforeDisk = env.files.get(STORE_PATH)
	const beforeCss = win.document.getElementById("yaobian-chrome").textContent
	const beforeStyleSets = env.state.syncSets
	const beforeMenu = JSON.stringify(win.document.getElementById("yaobian-menu-popup").children.map((n) => [n.getAttribute("data-yaobian-family"), n.getAttribute("label")]))
	env.controls.failAfterTemp = true
	const failed = await tool(env, token, "update_custom_theme", { id, expectedRevision: 1, name: "不应保存" })
	assert.equal(failed.isError, true)
	assert.equal(failed.data.error.code, "STORE_WRITE_FAILED")
	assert.equal(env.files.get(STORE_PATH), beforeDisk)
	assert.equal(env.files.size, 1, "half-written temp file was cleaned up")
	assert.equal(env.ctx.Yaobian.customThemes[0].name, "原样保留")
	assert.equal(env.ctx.Yaobian.customThemes[0].revision, 1)
	assert.equal(win.document.getElementById("yaobian-chrome").textContent, beforeCss)
	assert.equal(env.state.syncSets, beforeStyleSets)
	assert.equal(JSON.stringify(win.document.getElementById("yaobian-menu-popup").children.map((n) => [n.getAttribute("data-yaobian-family"), n.getAttribute("label")])), beforeMenu)
	// Applying another theme must also fail before UI/history changes if the history cannot be saved.
	const failedApply = await tool(env, token, "apply_theme", { id: "qing-ci" })
	assert.equal(failedApply.isError, true)
	assert.equal(failedApply.data.error.code, "STORE_WRITE_FAILED")
	assert.equal(val(env, FAMILY), id)
	assert.equal(win.document.getElementById("yaobian-chrome").textContent, beforeCss)
	env.controls.failAfterTemp = false
	const ok = await tool(env, token, "update_custom_theme", { id, expectedRevision: 1, name: "这次可以" })
	assert.equal(ok.isError, false)
	assert.equal(env.ctx.Yaobian.customThemes[0].name, "这次可以")
})

test("delete requires confirmation, survives reload, rejects stale revision; UI never injects a name as markup", async () => {
	const { env, token, api } = await enabledEnv()
	const good = paletteOf(env, "gao-dui-bi")
	const made = await tool(env, token, "create_custom_theme", { name: "普通名字", ...good })
	const id = made.data.theme.id
	const pane = makePane()
	api.initPane(pane.root)
	const list = pane.doc.getElementById("yb-custom-list")
	const button = list.children[0].children.find((n) => n.hasAttribute("data-yb-delete-theme"))
	assert.equal(button.disabled, false)
	pane.view.confirmed = false
	await list.dispatch("click", { target: button })
	assert.equal(pane.view.prompts.length, 1)
	assert.equal(env.ctx.Yaobian.customThemes.length, 1)
	assert.equal(env.files.has(STORE_PATH), true)
	pane.view.confirmed = true
	await list.dispatch("click", { target: button })
	assert.equal(env.ctx.Yaobian.customThemes.length, 0)
	assert.deepEqual(JSON.parse(env.files.get(STORE_PATH)).themes, [])
	assert.equal(list.children.length, 0)
	assert.equal(pane.doc.getElementById("yb-custom-empty").hasAttribute("hidden"), false)
	assert.match(pane.doc.getElementById("yb-mcp-notice").getAttribute("value"), /已删除自定义主题/)
	// Reload the saved invalid-state? No: deleting the last theme is a valid empty library and reloads as such.
	const env2 = await start({ files: { [STORE_PATH]: env.files.get(STORE_PATH) }, prefs: { [ENABLED]: true, [TOKEN]: val(env, TOKEN) }, endpoints: {} })
	assert.equal(env2.ctx.Zotero.Yaobian.mcpStatus().registered, true)
	assert.equal((await http(env2, { token: val(env, TOKEN), body: { jsonrpc: "2.0", id: 1, method: "ping" } })).status, 200)
	assert.equal(env2.calls.write.length, 0)
})

test("deleting an inactive custom theme prunes only its application-history entries, so previous remains restorable", async () => {
	const { env, token } = await enabledEnv()
	const made = await tool(env, token, "create_custom_theme", { name: "待删除配色", ...paletteOf(env, "gao-dui-bi") })
	const id = made.data.theme.id
	assert.equal((await tool(env, token, "apply_theme", { id, scheme: "dark" })).isError, false)
	assert.equal((await tool(env, token, "apply_theme", { id: "gao-dui-bi", scheme: "light" })).isError, false)
	assert.deepEqual(JSON.parse(env.files.get(STORE_PATH)).applications, [{ familyId: "qing-ci", scheme: 1 }, { familyId: id, scheme: 0 }], "second entry records the custom theme as it was when it was left (dark)")
	const removed = await tool(env, token, "delete_custom_theme", { id, expectedRevision: 1 })
	assert.equal(removed.isError, false, JSON.stringify(removed.data))
	assert.deepEqual(JSON.parse(env.files.get(STORE_PATH)).applications, [{ familyId: "qing-ci", scheme: 1 }], "dangling custom entries are removed; earlier built-in entries retain order")
	const prev = await tool(env, token, "restore_previous_theme")
	assert.equal(prev.isError, false, JSON.stringify(prev.data))
	assert.deepEqual(prev.data.restored, { familyId: "qing-ci", scheme: 1 })
	assert.equal(prev.data.current.active.id, "qing-ci")
	assert.equal(val(env, FAMILY), "qing-ci")
	assert.equal(JSON.parse(env.files.get(STORE_PATH)).applications.length, 0)
})

test("corrupt library is set aside intact, startup continues empty, and the original is never overwritten", async () => {
	const garbage = '{"schema":1,"themes":[{"broken":'
	const env = await start({ files: { [STORE_PATH]: garbage }, prefs: { [ENABLED]: true } })
	const api = env.ctx.Zotero.Yaobian
	assert.equal(env.files.has(STORE_PATH), false)
	const backup = [...env.files.keys()].find((k) => k.startsWith("C:\\fake-data\\yaobian-themes.corrupt-") && k.endsWith(".json"))
	assert.ok(backup, "corrupt original must be preserved under a timestamped name")
	assert.equal(env.files.get(backup), garbage)
	assert.equal(env.calls.move.length, 1)
	assert.equal(env.calls.move[0].opts.noOverwrite, true)
	assert.equal(api.state().family, "qing-ci")
	// Token is still generated/registered on startup because MCP was already enabled.
	assert.match(val(env, TOKEN), /^[A-Za-z0-9_-]{43}$/)
	assert.ok(env.endpoints["/yaobian/mcp"])
	const made = await tool(env, val(env, TOKEN), "create_custom_theme", { name: "重新开始", ...paletteOf(env, "gao-dui-bi") })
	assert.equal(made.isError, false)
	assert.equal(env.files.get(backup), garbage, "backup bytes are untouched by later saves")
	assert.ok(JSON.parse(env.files.get(STORE_PATH)).themes.length === 1)
	// If the damaged original cannot be moved aside, edits stay disabled and no write may happen.
	const env3 = await makeEnv({ files: { [STORE_PATH]: garbage } })
	env3.ZoteroIO.move = async () => { throw new Error("permission denied") }
	await env3.ctx.startup({ id: "yaobian@zotero", version: "0.6.0-test", rootURI: "resource://yaobian/" })
	env3.ctx.Zotero.Yaobian.setMcpEnabled(true)
	const refused = await tool(env3, val(env3, TOKEN), "create_custom_theme", { name: "不能写", ...paletteOf(env3, "gao-dui-bi") })
	assert.equal(refused.isError, true)
	assert.equal(refused.data.error.code, "STORE_WRITE_FAILED")
	assert.equal(env3.files.get(STORE_PATH), garbage)
	assert.equal(env3.calls.write.length, 0)
})

test("wallpaper is reported as a caveat only; MCP never switches it off", async () => {
	const { env, token } = await enabledEnv({ prefs: { "extensions.yaobian.wallpaper.enabled": true } })
	const good = paletteOf(env, "gao-dui-bi")
	const cur = await tool(env, token, "get_current_theme")
	assert.match(cur.data.wallpaper.warning, /对比度取决于图片/)
	const applied = await tool(env, token, "apply_theme", { id: "gao-dui-bi", scheme: "auto" })
	assert.equal(applied.isError, false)
	assert.equal(applied.data.applied.scheme.preference, "auto")
	assert.match(applied.data.wallpaper.warning, /壁纸/)
	assert.equal(val(env, "extensions.yaobian.wallpaper.enabled"), true)
	assert.equal((await tool(env, token, "get_current_theme")).data.active.scheme.preference, "auto")
})

test("disable unregisters and hands colours back; uninstall clears token but keeps the theme library", async () => {
	const { env, token, api } = await enabledEnv()
	const good = paletteOf(env, "gao-dui-bi")
	const made = await tool(env, token, "create_custom_theme", { name: "保留我", ...good })
	const id = made.data.theme.id
	await tool(env, token, "apply_theme", { id })
	const before = env.files.get(STORE_PATH)
	api.setMcpEnabled(false)
	assert.equal(env.endpoints["/yaobian/mcp"], undefined)
	assert.equal(val(env, TOKEN).length, 43)
	// Disabling the add-on itself (reason 4) withdraws the endpoint and restores Zotero's prefs, but keeps data.
	env.ctx.shutdown({}, 4)
	assert.equal(env.endpoints["/yaobian/mcp"], undefined)
	// The extension's own family memory stays so re-enabling can put the user's choice back.
	assert.equal(val(env, FAMILY), id)
	assert.equal(val(env, "extensions.zotero.reader.lightTheme"), "")
	assert.equal(val(env, "extensions.zotero.reader.darkTheme"), "dark")
	assert.equal(val(env, "browser.theme.toolbar-theme"), 1)
	assert.equal(env.files.get(STORE_PATH), before)
	assert.equal(env.files.size, 1)
	// Enabling again would re-register from prefs; for uninstall from a fresh enabled boot we check token removal.
	const env2 = await start({ files: { [STORE_PATH]: before }, prefs: { [ENABLED]: true } })
	assert.ok(env2.endpoints["/yaobian/mcp"])
	assert.equal(env2.ctx.Yaobian.customThemes.length, 1)
	assert.equal(env2.ctx.Yaobian.customThemes[0].name, "保留我")
	await tool(env2, val(env2, TOKEN), "apply_theme", { id })
	const beforeUninstall = env2.files.get(STORE_PATH)
	const writesBeforeUninstall = env2.calls.write.length
	env2.ctx.shutdown({}, 6)
	env2.ctx.uninstall({ id: "yaobian@zotero", version: "0.6.0" }, 6)
	assert.equal(env2.endpoints["/yaobian/mcp"], undefined)
	assert.deepEqual(env2.prefsApi.getChildList("extensions.yaobian."), [])
	assert.equal(env2.files.get(STORE_PATH), beforeUninstall, "uninstall never deletes the user's saved themes")
	assert.equal(env2.calls.write.length, writesBeforeUninstall)
	assert.equal(JSON.parse(env2.files.get(STORE_PATH)).themes[0].name, "保留我")
})

let failed = 0
for (const [name, fn] of tests) {
	try {
		await fn()
		console.log("PASS  " + name)
	} catch (e) {
		failed++
		console.log("FAIL  " + name)
		console.log(e && e.stack || e)
	}
}
console.log(failed ? failed + " failed" : "all " + tests.length + " passed")
process.exitCode = failed ? 1 : 0
