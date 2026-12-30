// Title-bar light/dark toggle compatibility (Zotero Style's #dark-light-button).
//
// The third-party control painted a mask-shaped icon that rendered as a solid
// rectangle in Zotero 11.  These tests pin down the replacement: one scoped pill
// with a real crescent/sun artwork, action text, theme-aware colours that keep
// readable contrast, and no repaint of Zotero's own icons.
//
//   node tests/titlebar-toggle.test.mjs
import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import vm from "node:vm"

const BOOTSTRAP_SRC = readFileSync(new URL("../src/bootstrap.js", import.meta.url), "utf8")
const families = vm.runInNewContext(readFileSync(new URL("../src/themes.js", import.meta.url), "utf8") + "\nYAOBIAN_THEMES", {}, { filename: "themes.js" })
const PRESSED = "#main-window #dark-light-button"

function channels(hex) {
	const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
	assert.ok(m, "not a six digit hex colour: " + hex)
	return [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255)
}
function luminance(hex) {
	const lin = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
	const [r, g, b] = channels(hex).map(lin)
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a, b) {
	const la = luminance(a)
	const lb = luminance(b)
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

function makeEnv() {
	const store = new Map()
	const prefs = {
		getPrefType: () => 0, prefHasUserValue: () => false,
		getIntPref: (n) => store.get(n), getBoolPref: (n) => store.get(n), getStringPref: (n, d) => (store.has(n) ? store.get(n) : d),
		setIntPref: () => {}, setBoolPref: () => {}, setStringPref: () => {}, clearUserPref: () => {}, getChildList: () => [],
	}
	const ctx = vm.createContext({
		Services: { prefs, obs: { addObserver() {}, removeObserver() {} }, wm: { getEnumerator: () => ({ hasMoreElements: () => false, [Symbol.iterator]: function* () {} }) } },
		Components: { utils: { cloneInto: (o) => o }, classes: {}, interfaces: {} },
		ChromeUtils: { importESModule: () => ({}) },
		Zotero: { version: "11.0", Prefs: { get() {}, set() {}, clear() {} }, logError() {}, debug() {} },
		console,
	})
	vm.runInContext(BOOTSTRAP_SRC, ctx, { filename: "bootstrap.js" })
	return ctx
}
const ctx = makeEnv()

function iconsOf(css, kind) {
	const re = new RegExp("--yb-dl-" + kind + ": url\\(\"data:image/svg\\+xml,([^\"]+)\"\\);", "g")
	return [...css.matchAll(re)].map((m) => decodeURIComponent(m[1]))
}
function inksOf(css) {
	return [...css.matchAll(/--yb-dl-ink: (#[0-9a-f]{6});/gi)].map((m) => m[1].toUpperCase())
}
function artInk(svg) {
	return [...svg.matchAll(/(?:fill|stroke)='(#[0-9a-f]{6})'/gi)].map((m) => m[1].toUpperCase())
}

const tests = []
const test = (name, fn) => tests.push([name, fn])

test("only the title-bar button is styled, and every rule is scoped to it", () => {
	for (const family of families) {
		const css = ctx.toggleButtonCSS(family)
		assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, "balanced braces")
		// Strip comments and data URLs, then inspect every selector that ends in `{`.
		const plain = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/url\("data:[\s\S]*?"\)/g, "url(DATA)")
		const selectors = [...plain.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !/^@media /.test(s))
		assert.ok(selectors.length >= 8)
		for (const selector of selectors) {
			assert.ok(selector.startsWith(PRESSED), family.id + " escaped the toggle scope: " + selector)
			assert.match(selector, /^#main-window #dark-light-button(?:::before|::after|:hover|:active|:focus-visible|\[data-scheme="light"\](?:::before|::after)?)?$/)
		}
		assert.match(plain, /@media \(prefers-reduced-motion: reduce\)/)
		assert.doesNotMatch(plain, /zotero-items-tree|zotero-collections-tree|item-type|collection-tree|yaobian-wallpaper/, "the compatibility block never repaints library icons or rows")
	}
})

test("the button becomes a readable pill with fixed height, padding and gap", () => {
	for (const family of [families.find((f) => f.id === "qing-ci"), families.find((f) => f.id === "gao-dui-bi")]) {
		const css = ctx.toggleButtonCSS(family)
		const base = css.slice(css.indexOf(PRESSED + " {"), css.indexOf("@media", css.indexOf(PRESSED + " {")))
		for (const decl of [
			"display: inline-flex !important;", "align-items: center !important;", "justify-content: center !important;",
			"gap: 5px !important;", "flex: 0 0 auto !important;", "width: auto !important;", "height: 28px !important;",
			"margin: 0 10px 0 5px !important;", "padding: 0 10px !important;", "border: 0 !important;", "border-radius: 999px !important;",
			"appearance: none !important;", "background-color: var(--yb-accent) !important;", "color: var(--yb-dl-ink) !important;",
			"font-size: 12px !important;", "font-weight: 600 !important;", "line-height: 1 !important;", "white-space: nowrap !important;",
			"cursor: pointer !important;", "pointer-events: auto !important;",
		]) assert.ok(base.includes(decl), family.id + " missing " + decl)
		assert.ok(base.includes("transition: box-shadow 160ms ease, transform 120ms ease !important;"))
	}
})

test("the crescent means switch to dark and the sun means switch to light", () => {
	const css = ctx.toggleButtonCSS(families.find((f) => f.id === "qing-ci"))
	assert.equal(iconsOf(css, "moon").length, 2, "one crescent for light mode and one for dark mode")
	assert.equal(iconsOf(css, "sun").length, 2)
	const before = css.slice(css.indexOf(PRESSED + "::before {"), css.indexOf(PRESSED + "[data-scheme=\"light\"]::before"))
	assert.match(before, /background-image: var\(--yb-dl-moon\) !important;/, "default (data-scheme dark) uses the crescent")
	for (const decl of ["display: block !important;", "flex: 0 0 16px !important;", "width: 16px !important;", "height: 16px !important;", "content: \"\" !important;", "background-color: transparent !important;", "background-repeat: no-repeat !important;", "background-size: 16px 16px !important;", "opacity: 1 !important;", "-webkit-mask: none !important;", "mask: none !important;"]) {
		assert.ok(before.includes(decl), "icon rule must turn the broken mask off and paint itself: " + decl)
	}
	assert.match(css, /#main-window #dark-light-button\[data-scheme="light"\]::before \{\n\tbackground-image: var\(--yb-dl-sun\) !important;\n\}/)
	assert.match(css, /#main-window #dark-light-button::after \{\n\t[^}]*content: "深色" !important;/, "data-scheme dark = action label 深色")
	assert.match(css, /#main-window #dark-light-button\[data-scheme="light"\]::after \{\n\tcontent: "浅色" !important;\n\}/, "data-scheme light = action label 浅色")
})

test("icons are self-contained solid vector art in the same ink as the label", () => {
	for (const family of families) {
		const css = ctx.toggleButtonCSS(family)
		const inks = inksOf(css)
		assert.equal(inks.length, 2, family.id + " carries one ink for each scheme")
		for (const kind of ["moon", "sun"]) {
			const arts = iconsOf(css, kind)
			assert.equal(arts.length, 2)
			arts.forEach((svg, i) => {
				assert.ok(svg.startsWith("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>") && svg.endsWith("</svg>"))
				assert.doesNotMatch(svg, /currentColor|href|url\(|<script|<image|<foreignObject/i, "no external asset, script or unsupported currentColor in a data URI")
				const painted = artInk(svg)
				assert.ok(painted.length >= 1)
				for (const c of painted) assert.equal(c, inks[i], family.id + " " + kind + " artwork ink must match the label ink")
			})
		}
		assert.ok(iconsOf(css, "moon")[0].includes("<path fill='" + inks[0] + "'"))
		assert.ok(iconsOf(css, "sun")[0].includes("<circle cx='8' cy='8' r='2.9' fill='" + inks[0] + "'"))
		assert.ok(iconsOf(css, "sun")[0].includes("stroke='" + inks[0] + "'"))
	}
})

test("every built-in theme and scheme reaches at least 4.5:1 between label/icon ink and the accent fill", () => {
	let worst = { ratio: Infinity }
	for (const family of families) {
		const css = ctx.toggleButtonCSS(family)
		const inks = inksOf(css)
		for (const [i, mode] of ["light", "dark"].entries()) {
			const ratio = contrast(inks[i], family[mode].accent)
			assert.ok(ratio >= 4.5, family.id + " " + mode + " " + inks[i] + " on " + family[mode].accent + " = " + ratio.toFixed(2))
			assert.ok(ratio >= 4.5, "use the real WCAG calculation, not only the helper's decision")
			if (ratio < worst.ratio) worst = { ratio, id: family.id, mode, ink: inks[i], accent: family[mode].accent }
		}
	}
	assert.ok(worst.ratio >= 4.5, JSON.stringify(worst))
	console.log("      darkest passing pair: " + worst.ink + " on " + worst.accent + " = " + worst.ratio.toFixed(2) + ":1 (" + worst.id + " " + worst.mode + ")")
})

test("the default teal and the authored high-contrast pair pick deliberate inks", () => {
	const byId = (id) => families.find((f) => f.id === id)
	assert.deepEqual(inksOf(ctx.toggleButtonCSS(byId("qing-ci"))), ["#2C3635", "#2C3635"], "teal gets its own deep green ink in both modes, not white on pastel")
	assert.deepEqual(inksOf(ctx.toggleButtonCSS(byId("gao-dui-bi"))), ["#FFFFFF", "#000000"], "HC light: white on deep blue; HC dark: black on amber")
	assert.ok(contrast("#FFFFFF", "#0033B3") >= 7)
	assert.ok(contrast("#000000", "#FFD60A") >= 7)
	assert.deepEqual(inksOf(ctx.toggleButtonCSS(byId("mint"))), ["#000000", "#263238"], "pastel lavender: pure black in light, the family's own deep slate in dark")
})

test("custom palettes honour a valid onAccent, ignore an unreadable one, and never emit an invalid colour", () => {
	const warm = { accent: "#FFB86B", onAccent: "#1F1914", foreground: "#FFF8E7", background: "#1F1914" }
	const css = ctx.toggleButtonCSS({ name: "暖米护眼", id: "custom-test", light: warm, dark: warm })
	assert.deepEqual(inksOf(css), ["#1F1914", "#1F1914"])
	assert.ok(contrast("#1F1914", "#FFB86B") >= 4.5)
	// Defensive only: engine validation would reject this pairing before saving.
	// Defensive only: engine validation would reject these pairings before saving.
	assert.equal(ctx.buttonInk({ accent: "#FFB86B", onAccent: "#FFE0B0", foreground: "#FFF8E7", background: "#1F1914" }), "#1F1914", "ignore an unreadable onAccent and pick the readable dark paper")
	assert.ok(contrast("#FFE0B0", "#FFB86B") < 4.5)
	assert.equal(ctx.buttonInk({ accent: "#FFB86B", onAccent: "#F5E0C0", foreground: "#FFF8E7", background: "#FFE8C8" }), "#000000", "pure black wins when no theme role is strong enough")
	assert.equal(ctx.buttonInk({ accent: "not-a-colour", foreground: "#FFFFFF", background: "#000000" }), "#FFFFFF", "malformed accent cannot produce undefined in CSS")
})

test("hover, pressed, keyboard focus and reduced-motion feedback are explicit", () => {
	const css = ctx.toggleButtonCSS(families.find((f) => f.id === "qing-ci"))
	const hover = css.slice(css.indexOf(PRESSED + ":hover {"), css.indexOf(PRESSED + ":active {"))
	assert.match(hover, /background-color: var\(--yb-accent\) !important;/ , "hover keeps the validated accent/ink pair")
	assert.match(hover, /color: var\(--yb-dl-ink\) !important;/)
	assert.match(hover, /box-shadow: 0 0 0 2px color-mix\(in srgb, var\(--yb-accent\) 50%, transparent\), 0 2px 4px rgba\(0, 0, 0, 0\.24\) !important;/)
	assert.match(css, /#main-window #dark-light-button:active \{\n\ttransform: translateY\(1px\) !important;\n\tbox-shadow: [^\n]+!important;\n\}/)
	assert.match(css, /#main-window #dark-light-button:focus-visible \{\n\toutline: 2px solid var\(--yb-ink\) !important;\n\toutline-offset: 2px !important;\n\}/, "keyboard ring uses the family ink that contrasts with the title bar")
	assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n#main-window #dark-light-button \{\n\t\ttransition: none !important;\n\t\}\n\}/)
})

test("it is wired into main-window chrome only, with or without wallpaper; prefs CSS stays untouched", () => {
	for (const family of families) {
		const own = ctx.toggleButtonCSS(family)
		const plain = ctx.chromeCSS(family, null)
		const paper = ctx.chromeCSS(family, { opacity: 30 })
		assert.ok(plain.includes(own))
		assert.ok(paper.includes(own), "wallpaper mode keeps the same opaque, readable buttons")
		assert.equal(ctx.prefsCSS(family).includes("dark-light-button"), false)
		assert.equal(plain.split("/* 标题栏深浅切换").length - 1, 1, "block is emitted once")
	}
	assert.equal(ctx.chromeCSS(null, null), "")
	assert.equal(ctx.toggleButtonCSS(null).includes("undefined"), false, "missing input must not leak undefined")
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
