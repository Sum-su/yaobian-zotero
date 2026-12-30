// Tests for the authored high-contrast family (issue #3).
//
// The palette is not judged by eye here: every foreground/background pair is
// measured with the WCAG 2.x relative-luminance formula, and the generated CSS
// is read back to prove bootstrap.js actually emits the stronger roles only
// for the family that asks for them.
//
//   node tests/high-contrast.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"

const THEMES_SRC = readFileSync(new URL("../src/themes.js", import.meta.url), "utf8")
const BOOTSTRAP_SRC = readFileSync(new URL("../src/bootstrap.js", import.meta.url), "utf8")
const families = vm.runInNewContext(THEMES_SRC + "\nYAOBIAN_THEMES", {}, { filename: "themes.js" })

const REQUIRED_ROLES = ["background", "foreground", "side", "tab", "surface", "ink2", "ink3", "line", "accent", "select"]
const OPTIONAL_ROLES = ["onAccent", "azure", "quaternary", "quinary", "onSelect", "stripe"]
const HC_ID = "gao-dui-bi"

// ---- WCAG 2.x contrast -----------------------------------------------------
function channels(hex) {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(hex)
	if (!m) throw new Error("not a hex colour: " + hex)
	const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255)
	const a = m[4] === undefined ? 1 : parseInt(m[4], 16) / 255
	return { r, g, b, a }
}
function luminance(hex) {
	const { r, g, b } = channels(hex)
	const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
	return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
// Flatten a possibly translucent colour over an opaque backdrop (sRGB bytes,
// which is what the compositor blends for two ordinary CSS colours).
function over(top, backdrop) {
	const t = channels(top)
	const b = channels(backdrop)
	assert.equal(b.a, 1, "backdrop must be opaque: " + backdrop)
	const mixc = (x, y) => Math.round((x * t.a + y * (1 - t.a)) * 255)
	const hex = (n) => n.toString(16).padStart(2, "0")
	return "#" + hex(mixc(t.r, b.r)) + hex(mixc(t.g, b.g)) + hex(mixc(t.b, b.b))
}
function contrast(a, b) {
	const la = luminance(a)
	const lb = luminance(b)
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
const round2 = (n) => Math.round(n * 100) / 100

// ---- a small fake Zotero, enough to load bootstrap.js and apply a family ----
function makeEnv(version = "11.0") {
	const store = new Map()
	const PREF_INT = 64
	const PREF_STRING = 32
	const prefs = {
		getPrefType: (n) => (store.has(n) ? (typeof store.get(n) === "number" ? PREF_INT : PREF_STRING) : 0),
		prefHasUserValue: (n) => store.has(n),
		getIntPref: (n) => store.get(n),
		getBoolPref: (n) => store.get(n),
		getStringPref: (n, d) => (store.has(n) ? store.get(n) : d),
		setIntPref: (n, v) => void store.set(n, Number(v)),
		setBoolPref: (n, v) => void store.set(n, Boolean(v)),
		setStringPref: (n, v) => void store.set(n, String(v)),
		clearUserPref: (n) => void store.delete(n),
		getChildList: (b) => [...store.keys()].filter((k) => k.startsWith(b)),
	}
	const state = { themes: [], log: [] }
	const Zotero = {
		version,
		Prefs: {
			get(p, global) {
				const n = global ? p : "extensions.zotero." + p
				return store.has(n) ? store.get(n) : undefined
			},
			set(p, v, global) {
				store.set(global ? p : "extensions.zotero." + p, v)
			},
			clear(p, global) {
				store.delete(global ? p : "extensions.zotero." + p)
			},
		},
		Libraries: { userLibraryID: 1 },
		SyncedSettings: {
			get: (lib, key) => (key === "readerCustomThemes" ? state.themes : null),
			set: (lib, key, value) => {
				if (key === "readerCustomThemes") state.themes = value
				return Promise.resolve()
			},
		},
		Reader: { _readers: [] },
		logError(e) {
			state.log.push(String((e && e.message) || e))
		},
		debug() {},
		getMainWindows: () => [],
	}
	const Services = {
		prefs,
		obs: { addObserver() {}, removeObserver() {} },
		wm: {
			getEnumerator: () => ({
				hasMoreElements: () => false,
				getNext: () => null,
				[Symbol.iterator]: function* () {},
			}),
		},
	}
	const ctx = vm.createContext({
		Services,
		Components: { utils: { cloneInto: (o) => o }, classes: {}, interfaces: {} },
		ChromeUtils: { importESModule: () => ({}) },
		Zotero,
		console,
	})
	vm.runInContext(BOOTSTRAP_SRC, ctx, { filename: "bootstrap.js" })
	return { ctx, store, state }
}

function paletteOf(env, family, mode, wp = null) {
	const list = env.ctx.palette(family[mode], wp)
	const out = {}
	for (const decl of list) {
		const at = decl.indexOf(": ")
		assert.notEqual(at, -1, "malformed declaration: " + decl)
		out[decl.slice(0, at)] = decl.slice(at + 2)
	}
	return out
}

const tests = []
const test = (name, fn) => tests.push([name, fn])

test("37 families: 36 projected ones untouched shape, then the authored high-contrast one", () => {
	assert.equal(families.length, 37)
	assert.equal(new Set(families.map((f) => f.id)).size, 37, "ids must be unique")
	assert.ok(families.slice(0, 36).some((f) => f.id === "qing-ci"), "the projected 36 include the default family")
	const hc = families[36]
	assert.equal(hc.id, HC_ID)
	assert.equal(hc.name, "高对比度")
	assert.equal(hc.nameEn, "", "Chinese-named families carry no bilingual suffix")
	for (const f of families) {
		assert.ok(f.name && f.id)
		for (const mode of ["light", "dark"]) {
			for (const role of REQUIRED_ROLES) {
				// Projected selections carry an alpha suffix; everything else is opaque.
				const shape = role === "select" ? /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/ : /^#[0-9A-Fa-f]{6}$/
				assert.match(f[mode][role], shape, f.id + " " + mode + " " + role)
			}
		}
	}
	for (const f of families.slice(0, 36)) {
		for (const role of OPTIONAL_ROLES) {
			assert.equal(role in f.light || role in f.dark, false, f.id + " must keep the stock role contract (" + role + ")")
		}
	}
})

test("high contrast is pure paper and pure ink in both schemes", () => {
	const hc = families.find((f) => f.id === HC_ID)
	for (const role of ["background", "side", "tab", "surface"]) {
		assert.equal(hc.light[role].toUpperCase(), "#FFFFFF", "light " + role)
		assert.equal(hc.dark[role].toUpperCase(), "#000000", "dark " + role)
	}
	assert.equal(hc.light.foreground.toUpperCase(), "#000000")
	assert.equal(hc.dark.foreground.toUpperCase(), "#FFFFFF")
})

test("text roles clear AAA in both schemes (body is the full 21:1)", () => {
	const hc = families.find((f) => f.id === HC_ID)
	for (const mode of ["light", "dark"]) {
		const r = hc[mode]
		assert.equal(round2(contrast(r.foreground, r.background)), 21, mode + " foreground")
		for (const ink of ["ink2", "ink3"]) {
			const cr = contrast(r[ink], r.background)
			assert.ok(cr >= 7, mode + " " + ink + " is " + round2(cr) + ":1, needs >= 7:1")
		}
		// Every surface a label can land on is the same paper in this family.
		for (const role of ["side", "tab", "surface"]) {
			assert.equal(contrast(r.ink2, r[role]), contrast(r.ink2, r.background))
			assert.ok(contrast(r.ink3, r[role]) >= 7)
		}
		// Borders and rules must be visible as non-text UI (>= 3:1), and here
		// they are deliberately much stronger than that floor.
		const line = contrast(r.line, r.background)
		assert.ok(line >= 7, mode + " line is " + round2(line) + ":1")
	}
})

test("accent text clears AAA; solid selection stays comfortably readable for labels and stock white icons", () => {
	const hc = families.find((f) => f.id === HC_ID)
	for (const mode of ["light", "dark"]) {
		const r = hc[mode]
		const accentOnPaper = contrast(r.accent, r.background)
		assert.ok(accentOnPaper >= 7, mode + " accent on paper " + round2(accentOnPaper))
		const textOnAccent = contrast(r.onAccent, r.accent)
		assert.ok(textOnAccent >= 7, mode + " onAccent on accent " + round2(textOnAccent))
		const onOverlay = over(r.select, r.background)
		assert.equal(onOverlay.toUpperCase(), r.select.toUpperCase(), mode + " selection is a solid fill, never an alpha tint")
		const selectedText = contrast(r.onSelect, onOverlay)
		// Light selection clears AAA. In dark, a blue that stays above 7:1 under
		// white would sit just under the 3:1 boundary against black (the 8-bit
		// luminance steps jump across both targets). Keep a clear AA margin for
		// the label and white icons, and a firm boundary margin instead.
		const selectedFloor = mode === "dark" ? 6.65 : 7
		assert.ok(selectedText >= selectedFloor, mode + " selected label " + round2(selectedText) + ":1")
		// Zotero switches selected rows to its stock WHITE icon layers; do not
		// put those on a light fill. This is why dark selection is not amber.
		assert.ok(contrast("#FFFFFF", r.select) >= selectedFloor, mode + " white selected icons " + round2(contrast("#FFFFFF", r.select)) + ":1")
		// The row highlight is a large non-text area; aim for the 3:1 floor.
		assert.ok(round2(contrast(onOverlay, r.background)) >= 3, mode + " highlight against paper " + round2(contrast(onOverlay, r.background)))
	}
	assert.equal(hc.light.select.toUpperCase(), hc.light.accent.toUpperCase())
	assert.notEqual(hc.dark.select.toUpperCase(), hc.dark.accent.toUpperCase(), "amber accent is for ink/buttons; selected rows use deep blue under white icons")
	// Absolute values, so a later nudge cannot quietly trade clarity away.
	assert.equal(round2(contrast("#FFD60A", "#000000")), 14.88)
	assert.equal(round2(contrast("#000000", "#FFD60A")), 14.88)
	assert.equal(round2(contrast("#0033B3", "#FFFFFF")), 9.88)
	assert.equal(round2(contrast("#FFFFFF", "#0033B3")), 9.88)
	assert.equal(hc.dark.select.toUpperCase(), "#005EA6")
	assert.equal(round2(contrast("#FFFFFF", hc.dark.select)), 6.66)
	assert.equal(round2(contrast(hc.dark.select, "#000000")), 3.15)
})

test("secondary fills are real colours, not weak blends, and stay visible", () => {
	const hc = families.find((f) => f.id === HC_ID)
	for (const mode of ["light", "dark"]) {
		const r = hc[mode]
		assert.match(r.quaternary, /^#[0-9A-Fa-f]{6}$/)
		assert.match(r.quinary, /^#[0-9A-Fa-f]{6}$/)
		assert.equal(r.azure.toUpperCase(), r.accent.toUpperCase())
		// quaternary doubles as muted ink / control fill: readable with text on it.
		assert.ok(contrast(r.quaternary, r.background) >= 4.5, mode + " quaternary on paper " + round2(contrast(r.quaternary, r.background)))
		assert.ok(contrast(r.foreground, r.quaternary) >= 4.5, mode + " foreground on quaternary " + round2(contrast(r.foreground, r.quaternary)))
		// quinary is only used for faint fills/dividers, where 3:1 suffices.
		assert.ok(contrast(r.quinary, r.background) >= 3, mode + " quinary on paper " + round2(contrast(r.quinary, r.background)))
		// Selected rows always carry white text: on the deep blue fill in both
		// schemes. That is onAccent in light; in dark onAccent is black for the
		// amber buttons, so selection uses its own white onSelect override.
		assert.equal(r.onSelect.toUpperCase(), "#FFFFFF")
		assert.equal(r.onSelect.toUpperCase(), mode === "light" ? r.onAccent.toUpperCase() : r.foreground.toUpperCase())
		assert.ok(contrast(r.onSelect, r.select) >= (mode === "dark" ? 6.65 : 7))
		// Both zebra stripes are the same paper: no grey #292929 rows.
		assert.equal(r.stripe.toUpperCase(), r.background.toUpperCase())
	}
})

test("palette emits explicit high-contrast roles for both schemes", () => {
	const env = makeEnv()
	const hc = families.find((f) => f.id === HC_ID)
	for (const mode of ["light", "dark"]) {
		const r = hc[mode]
		const p = paletteOf(env, hc, mode)
		assert.equal(Object.keys(p).length, 21, mode + " declaration count")
		assert.equal(p["--yb-bg"], r.background)
		assert.equal(p["--yb-ink"], r.foreground)
		assert.equal(p["--yb-ink-2"], r.ink2)
		assert.equal(p["--yb-ink-3"], r.ink3)
		assert.equal(p["--yb-select"], r.select)
		assert.equal("--yb-icon" in p, false, "native icons keep Zotero's own paint")
		assert.equal(p["--yb-on-select"], r.onSelect, "selected-row text is explicitly set for the solid fill")
		assert.equal(p["--yb-stripe"], r.stripe, "alternate rows are plain paper, not a colour-mix")
		assert.equal(p["--yb-select"], r.select, "selection is not translucent")
		assert.equal(p["--yb-accent"], r.accent)
		assert.equal(p["--yb-azure"], r.accent, "azure override, not accent mixed with background")
		assert.equal(p["--yb-quaternary"], r.quaternary, "quaternary override, not a 16% blend")
		assert.equal(p["--yb-quinary"], r.quinary, "quinary override, not a 9% blend")
		assert.equal(p["--yb-on-accent"], r.onAccent)
		assert.equal(p["--color-accent-text"], r.onAccent, "labels on accent fills")
		assert.equal(p["--accent-white"], r.onAccent, "default-button and accent-fill foregrounds")
		assert.equal(p["--color-focus-outer-border"], r.accent, "focus ring visible on pure black/white")
	}
})

test("the 36 projected families keep the old derivation and no colour overrides", () => {
	const env = makeEnv()
	for (const f of families.slice(0, 36)) {
		for (const mode of ["light", "dark"]) {
			const r = f[mode]
			const p = paletteOf(env, f, mode)
			assert.equal(Object.keys(p).length, 17, f.id + " " + mode + " declaration count")
			assert.equal("--yb-icon" in p, false)
			assert.equal(p["--yb-on-select"], r.foreground)
			assert.equal(p["--yb-stripe"], "color-mix(in srgb, " + r.foreground + " 4%, " + r.background + ")", "ordinary families keep a faint theme-tinted zebra stripe")
			assert.equal("--yb-on-accent" in p, false)
			assert.equal("--color-accent-text" in p, false, f.id + " must not touch accent text")
			assert.equal("--accent-white" in p, false, f.id + " must not touch accent-white")
			assert.equal("--color-focus-outer-border" in p, false)
			assert.equal(p["--yb-azure"], "color-mix(in srgb, " + r.accent + " 70%, " + r.background + ")")
			assert.equal(p["--yb-quaternary"], "color-mix(in srgb, " + r.foreground + " 16%, " + r.background + ")")
			assert.equal(p["--yb-quinary"], "color-mix(in srgb, " + r.foreground + " 9%, " + r.background + ")")
			assert.equal(p["--yb-select"], r.select)
		}
	}
})

test("chrome and preferences CSS carry the overrides into the real selectors", () => {
	const env = makeEnv()
	const hc = families.find((f) => f.id === HC_ID)
	const chrome = env.ctx.chromeCSS(hc, null)
	const prefs = env.ctx.prefsCSS(hc)
	for (const css of [chrome, prefs]) {
		assert.match(css, /窑变 · 高对比度 -- generated by bootstrap\.js/)
		assert.match(css, /@media \(prefers-color-scheme: dark\)/)
		// light block (before the media query)
		const light = css.split("@media")[0]
		assert.match(light, /--yb-bg: #FFFFFF !important;/)
		assert.match(light, /--yb-ink: #000000 !important;/)
		assert.match(light, /--color-accent-text: #FFFFFF !important;/)
		assert.match(light, /--accent-white: #FFFFFF !important;/)
		assert.match(light, /--yb-select: #0033B3 !important;/)
		assert.match(light, /--yb-on-select: #FFFFFF !important;/)
		assert.match(light, /--yb-azure: #0033B3 !important;/)
		assert.match(light, /--yb-quaternary: #757575 !important;/)
		assert.match(light, /--yb-quinary: #8A8A8A !important;/)
		// dark block
		const dark = css.split("@media")[1]
		assert.match(dark, /--yb-bg: #000000 !important;/)
		assert.match(dark, /--yb-ink: #FFFFFF !important;/)
		assert.match(dark, /--color-accent-text: #000000 !important;/)
		assert.match(dark, /--accent-white: #000000 !important;/)
		assert.match(dark, /--color-focus-outer-border: #FFD60A !important;/)
		assert.match(dark, /--yb-select: #005EA6 !important;/)
		assert.match(dark, /--yb-on-select: #FFFFFF !important;/)
		assert.match(dark, /--yb-azure: #FFD60A !important;/)
		assert.match(dark, /--yb-quaternary: #757575 !important;/)
		assert.match(dark, /--yb-quinary: #666666 !important;/)
	}
	assert.match(chrome, /#main-window \{/)
	assert.match(prefs, /#zotero-prefs \{/)
	assert.match(chrome.split("@media")[0], /#main-window \{\n\tcolor: var\(--yb-ink\) !important;/)
	assert.match(prefs.split("@media")[0], /#zotero-prefs \{\n\tcolor: var\(--yb-ink\) !important;/)
	assert.match(chrome, /--material-stripe: var\(--yb-stripe\) !important;/)
	assert.match(chrome, /#zotero-items-tree \.selected,\n#main-window #zotero-collections-tree \.selected \{\n\tbackground-color: var\(--yb-select\) !important;\n\tcolor: var\(--yb-on-select\) !important;/)
})

test("native icons are left to Zotero: no masks or background repaint in any theme", () => {
	// Regression guard for the 0.5.0 preview that replaced Zotero's icon layers
	// with CSS masks: in the real Zotero 11 window those rendered as flat squares.
	// The stock styles already switch between light, dark and white SVG layers
	// for rest/hover/selection, so the plugin must not touch those properties.
	const hc = families.find((f) => f.id === HC_ID)
	for (const version of ["11.0", "10.0.8", "7.0", ""]) {
		const env = makeEnv(version)
		for (const family of [hc, families[0]]) {
			for (const css of [env.ctx.chromeCSS(family, null), env.ctx.chromeCSS(family, { opacity: 30 })]) {
				// The only artwork the plugin paints for itself is the title-bar toggle
				// compatibility capsule (see titlebar-toggle.test.mjs). Its rules are
				// scoped to #main-window #dark-light-button; remove that exact block and
				// keep the native-icon guard strict for every other rule. In particular
				// the toggle turns the third party mask OFF and never masks stock art.
				const own = env.ctx.toggleButtonCSS(family)
				assert.ok(css.includes(own), "chrome CSS carries the scoped toggle block")
				const rest = css.replace(own, "")
				assert.doesNotMatch(rest, /item-type\/16|collection-tree\/16|data-item-type|\.icon-item-type|\.icon-css/, "must not target Zotero native icon elements")
				assert.doesNotMatch(rest, /(^|[;{\s])(-webkit-)?mask(-[a-z]+)?\s*:/, "must not mask native artwork")
				assert.doesNotMatch(rest, /background-color\s*:\s*var\(--yb-icon\)/, "must not paint over native icon layers")
				// Wallpaper mode explicitly resets some native controls with `background-image: none`; only that reset is allowed here.
				assert.doesNotMatch(rest, /background-image\s*:(?!\s*none\s*!important;)/, "outside the toggle, the plugin paints no background images of its own")
				assert.doesNotMatch(rest, /--yb-icon/, "no dead icon paint variable")
				assert.match(rest, /background-color: var\(--yb-select\) !important;\n\tcolor: var\(--yb-on-select\) !important;/, "only row fill and text colour are set")
			}
			assert.doesNotMatch(env.ctx.prefsCSS(family), /\.icon-item-type|item-type\/16|(^|[;{\s])(-webkit-)?mask\s*:/)
		}
	}
})

test("without a wallpaper the high contrast fill stays opaque", () => {
	const env = makeEnv()
	const hc = families.find((f) => f.id === HC_ID)
	const p = paletteOf(env, hc, "dark")
	for (const key of ["--yb-bg", "--yb-side", "--yb-toolbar", "--yb-tab", "--yb-surface"]) {
		assert.equal(/color-mix|transparent/.test(p[key]), false, key + " must be a plain colour: " + p[key])
	}
})

test("applying it gives the reader pure black/white and leaves other reader themes alone", async () => {
	const env = makeEnv()
	env.ctx.Yaobian = { id: "yaobian@zotero", version: "test", rootURI: "", themes: families }
	const mine = { id: "custom-green", label: "绿", background: "#e8f0e6", foreground: "#22301f" }
	env.state.themes.push(mine)
	await env.ctx.applyFamily(HC_ID)
	const light = env.state.themes.find((t) => t.id === "custom-yaobian-light")
	const dark = env.state.themes.find((t) => t.id === "custom-yaobian-dark")
	assert.equal(light.label, "高对比度·浅")
	assert.equal(light.background.toUpperCase(), "#FFFFFF")
	assert.equal(light.foreground.toUpperCase(), "#000000")
	assert.equal(dark.label, "高对比度·深")
	assert.equal(dark.background.toUpperCase(), "#000000")
	assert.equal(dark.foreground.toUpperCase(), "#FFFFFF")
	assert.equal(env.state.themes.length, 3)
	assert.ok(env.state.themes.includes(mine))
	assert.equal(env.store.get("extensions.yaobian.family"), HC_ID)
})

let failed = 0
for (const [name, fn] of tests) {
	try {
		await fn()
		console.log("PASS  " + name)
	} catch (e) {
		failed++
		console.log("FAIL  " + name + "\n      " + String((e && e.stack) || e).split("\n").slice(0, 4).join("\n      "))
	}
}
console.log(failed ? failed + " failed" : "all " + tests.length + " passed")
process.exitCode = failed ? 1 : 0
