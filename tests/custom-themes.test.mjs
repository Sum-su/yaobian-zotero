import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(here, "../src/custom-themes.js"), "utf8"), ctx);
const C = ctx.YAOBIAN_CUSTOM;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const now = 1798600000000;
const baseLight = { background: "#fff8ec", foreground: "#211a12", side: "#fff3df", tab: "#ffefd5", surface: "#fffaf1", ink2: "#44372a", ink3: "#5c4d3d", line: "#9b8870", accent: "#08558f", select: "#0057a8", onAccent: "#ffffff", onSelect: "#ffffff" };
const baseDark = { background: "#17120d", foreground: "#fff5e6", side: "#201911", tab: "#1b150f", surface: "#211a13", ink2: "#e8d8c2", ink3: "#c9b59b", line: "#a08b72", accent: "#ffd166", select: "#0070c0", onAccent: "#17120d", onSelect: "#ffffff" };
const pal = (over = {}) => ({ ...baseLight, ...over });
const clone = x => JSON.parse(JSON.stringify(x));
const ctxNew = { id: "custom-a1b2c3d4e5f6", now, reservedNames: ["青瓷", "高对比度"] };
function create(state = C.emptyStore(), name = "暖米色 · 护眼", light = pal(), dark = baseDark) {
  return C.createTheme(state, { name, light, dark }, ctxNew);
}
const must = r => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r; };
const fails = (r, code) => { assert.equal(r.ok, false); assert.equal(r.error.code, code, JSON.stringify(r.error)); return r.error; };
const pair = (report, subject, against, type, mode = "light") => report[mode].pairs.find(p => p.type === type && p.subject === subject && p.against === against);

test("exports strict color utilities and the documented limits", () => {
  assert.equal(C.LIMITS.themes, 30);
  assert.equal(C.LIMITS.nameLength, 48);
  assert.equal(C.LIMITS.history, 20);
  assert.equal(C.LIMITS.applications, 20);
  assert.equal(C.REQUIRED_ROLES.length, 10);
  assert.equal(C.OPTIONAL_ROLES.length, 6);
  assert.equal(C.normalizeColor("#aabbCC"), "#AABBCC");
  assert.equal(C.normalizeColor("#aabbcc66"), null);
  assert.equal(C.normalizeColor("red"), null);
  assert.equal(C.normalizeColor("#fff"), null);
  assert.equal(C.contrastRatio("#000000", "#FFFFFF"), 21);
  assert.ok(Math.abs(C.contrastRatio("#777777", "#FFFFFF") - 4.478) < 0.01);
});

test("palette validation requires all ten roles and only permits alpha on select", () => {
  assert.equal(C.validatePalette(baseLight).ok, true);
  assert.equal(C.validatePalette({ ...baseLight, select: "#0057A8" }).ok, true);
  const missing = { ...baseLight }; delete missing.ink3;
  let r = C.validatePalette(missing); assert.equal(r.ok, false); assert.ok(r.errors.some(e => e.path === "ink3" && e.code === "MISSING_ROLE"));
  r = C.validatePalette({ ...baseLight, accent: "#08558fff" }); assert.equal(r.ok, false); assert.ok(r.errors.some(e => e.path === "accent" && e.code === "INVALID_COLOR"));
  r = C.validatePalette({ ...baseLight, onAccent: "#fff" }); assert.equal(r.ok, false);
  r = C.validatePalette({ ...baseLight, eyeSaver: "#FFFFFF" }); assert.equal(r.ok, false); assert.ok(r.errors.some(e => e.code === "UNKNOWN_ROLE" && e.path === "eyeSaver"));
});

test("effective roles apply defaults and sRGB blends", () => {
  const defaults = pal({ accent: "#000000", foreground: "#000000" }); delete defaults.onAccent; delete defaults.onSelect;
  const e = C.effectiveRole(defaults);
  assert.equal(e.onAccent, "#FFFFFF");
  assert.equal(e.onSelect, "#000000");
  assert.equal(e.azure, C.blendHex("#000000", 70, "#FFF8EC"));
  assert.equal(e.stripe, C.blendHex("#000000", 4, "#FFF8EC"));
  assert.equal(e.quaternary, C.blendHex("#000000", 16, "#FFF8EC"));
  assert.equal(e.quinary, C.blendHex("#000000", 9, "#FFF8EC"));
  const w = C.effectiveRole(pal());
  assert.equal(w.stripe, C.blendHex("#211A12", 4, "#FFF8EC"));
  assert.equal(w.quaternary, C.blendHex("#211A12", 16, "#FFF8EC"));
  assert.equal(w.quinary, C.blendHex("#211A12", 9, "#FFF8EC"));
  assert.equal(C.blendHex("#FF0000", 50, "#0000FF"), "#800080");
  assert.equal(C.compositeHex("#0057A866", "#FFFFFF"), "#99BCDC");
  assert.equal(C.compositeHex("#0057A8", "#FFFFFF"), "#0057A8");
  assert.equal(C.effectiveRole(pal({ stripe: "#123456", quaternary: "#234567", quinary: "#345678", azure: "#456789" })).stripe, "#123456");
});

test("contrast reports every blocking text surface with ratio and grade", () => {
  const r = C.checkContrast({ light: baseLight, dark: baseDark });
  assert.equal(r.valid, true);
  assert.equal(r.report.light.ok, true, JSON.stringify(r.report.light.failed));
  assert.equal(r.report.dark.ok, true, JSON.stringify(r.report.dark.failed));
  assert.equal(r.report.ok, true);
  assert.equal(pair(r.report, "foreground", "background", "text").ratio, 16.29);
  for (const role of ["foreground", "ink2", "ink3", "accent"]) {
    for (const bg of ["background", "side", "tab", "surface", "stripe"]) {
      const p = pair(r.report, role, bg, "text");
      assert.ok(p, role + "/" + bg); assert.equal(p.blocking, true); assert.equal(p.minimum, 4.5); assert.equal(p.pass, true); assert.ok(["AA", "AAA"].includes(p.grade));
    }
  }
  const selected = pair(r.report, "onSelect", "background", "selectedText");
  assert.equal(selected.foreground, baseLight.onSelect.toUpperCase());
  assert.equal(selected.background, C.compositeHex(baseLight.select, baseLight.background));
  assert.equal(selected.pass, true);
  assert.equal(pair(r.report, "select", "background", "selectionBoundary").minimum, 3);
  assert.equal(r.report.light.summary.blockingPassed, r.report.light.summary.blockingTotal);
});

test("each hard gate can fail: ink, accent, onAccent, selected text and boundary", () => {
  let r = C.checkContrast({ light: baseLight, dark: { ...baseDark, ink2: "#6b5a48" } });
  assert.equal(r.report.ok, false); assert.equal(pair(r.report, "ink2", "background", "text", "dark").pass, false);
  r = C.checkContrast({ light: baseLight, dark: { ...baseDark, accent: "#7a5508" } });
  assert.equal(r.report.ok, false); assert.equal(pair(r.report, "accent", "background", "text", "dark").pass, false);
  r = C.checkContrast({ light: baseLight, dark: { ...baseDark, onAccent: "#ffffff" } });
  assert.equal(pair(r.report, "onAccent", "accent", "accentText", "dark").pass, false); assert.equal(r.report.dark.ok, false);
  r = C.checkContrast({ light: baseLight, dark: { ...baseDark, onSelect: "#111111" } });
  assert.equal(pair(r.report, "onSelect", "background", "selectedText", "dark").pass, false); assert.equal(r.report.dark.ok, false);
  r = C.checkContrast({ light: baseLight, dark: { ...baseDark, select: "#665604" } });
  assert.equal(pair(r.report, "select", "background", "selectionBoundary", "dark").pass, false); assert.equal(r.report.dark.ok, false);
});

test("alpha select is composited separately on each surface", () => {
  const r = C.checkContrast({ light: pal({ select: "#80808040", side: "#000000" }), dark: baseDark });
  const a = pair(r.report, "select", "background", "selectionBoundary");
  const b = pair(r.report, "select", "side", "selectionBoundary");
  assert.notEqual(a.background, b.background);
  assert.equal(b.foreground, C.compositeHex("#80808040", "#000000")); assert.equal(b.background, "#000000");
});

test("advisory roles are reported without blocking", () => {
  const r = C.checkContrast({ light: pal({ line: "#fefefe", azure: "#ffffff" }), dark: baseDark });
  assert.equal(r.report.light.ok, true);
  const p = pair(r.report, "line", "background", "advisory");
  assert.equal(p.blocking, false); assert.equal(p.pass, false);
  assert.ok(r.report.light.advisory.failed >= 2);
  assert.ok(r.report.light.failed.some(x => x.subject === "line"));
});

test("checkContrast returns structured errors for malformed candidates", () => {
  for (const bad of [null, undefined, 3, "x", [], {}]) { const r = C.checkContrast(bad); assert.equal(r.valid, false); assert.ok(r.errors.length > 0); }
  const missing = clone(baseLight); delete missing.line;
  const r = C.checkContrast({ light: missing, dark: baseDark });
  assert.equal(r.valid, false); assert.equal(r.normalized, undefined); assert.ok(r.errors.some(e => e.path === "light.line"));
});

test("name validation trims, counts code points and rejects controls/duplicates", () => {
  assert.equal(C.normalizeName("  暖米色 · 护眼  ").name, "暖米色 · 护眼");
  assert.equal(C.normalizeName("😀".repeat(48)).ok, true);
  fails(C.normalizeName("😀".repeat(49)), "INVALID_ARGUMENTS");
  fails(C.normalizeName("   "), "INVALID_ARGUMENTS");
  fails(C.normalizeName("a\nline"), "INVALID_ARGUMENTS");
  fails(C.normalizeName("a\u0000b"), "INVALID_ARGUMENTS");
  fails(C.normalizeName(42), "INVALID_ARGUMENTS");
  let r = C.createTheme(C.emptyStore(), { name: " 青瓷 ", light: baseLight, dark: baseDark }, ctxNew);
  fails(r, "NAME_TAKEN");
  r = must(create());
  assert.equal(r.theme.id, ctxNew.id); assert.equal(r.theme.revision, 1); assert.equal(r.theme.name, "暖米色 · 护眼");
  assert.equal(r.theme.createdAt, now); assert.equal(r.theme.updatedAt, now);
  fails(C.createTheme(r.state, { name: "暖米色 · 护眼", light: baseLight, dark: baseDark }, { ...ctxNew, id: "custom-000000000001" }), "NAME_TAKEN");
  fails(C.createTheme(C.emptyStore(), { name: "QĪNG", light: baseLight, dark: baseDark }, { ...ctxNew, reservedNames: ["qīng"] }), "NAME_TAKEN");
});

test("create stores only supplied roles and rejects bad structure or failed contrast", () => {
  const light = clone(baseLight); delete light.onSelect; delete light.onAccent; delete light.azure; delete light.stripe; light.select = "#888888";
  const r = must(create(C.emptyStore(), "Only explicit", light));
  assert.deepEqual(Object.keys(r.theme.light).filter(k => ["onSelect", "onAccent", "azure", "stripe"].includes(k)), []);
  assert.equal(r.theme.light.select, "#888888");
  fails(C.createTheme(C.emptyStore(), { name: "bad", light: { ...baseLight, accent: "blue" }, dark: baseDark }, ctxNew), "INVALID_COLOR");
  fails(C.createTheme(C.emptyStore(), { name: "bad", light: baseLight }, ctxNew), "INVALID_THEME");
  fails(C.createTheme(C.emptyStore(), { name: "bad", light: baseLight, dark: { ...baseDark, ink3: "#333333" } }, ctxNew), "CONTRAST_FAILED");
  fails(C.createTheme(C.emptyStore(), { name: "bad", light: baseLight, dark: baseDark, extra: 1 }, ctxNew), "INVALID_ARGUMENTS");
});

test("library limit is thirty and updates require the current revision", () => {
  let state = C.emptyStore();
  for (let i = 0; i < 30; i++) state = must(C.createTheme(state, { name: "Theme " + i, light: baseLight, dark: baseDark }, { ...ctxNew, id: "custom-" + String(i).padStart(12, "0") })).state;
  fails(create(state, "One too many"), "LIMIT_REACHED");
  const id = "custom-000000000000";
  let r = fails(C.updateTheme(state, { id, expectedRevision: 2, name: "Nope" }, { now: now + 1 }), "REVISION_CONFLICT");
  assert.equal(r.details.currentRevision, 1);
  fails(C.updateTheme(state, { id: "custom-ffffffffffff", expectedRevision: 1, name: "x" }, { now: now + 1 }), "THEME_NOT_FOUND");
  fails(C.updateTheme(state, { id: "qing-ci", expectedRevision: 1, name: "x" }, { now: now + 1 }), "BUILTIN_READONLY");
  fails(C.updateTheme(state, { id, expectedRevision: 1 }, { now: now + 1 }), "INVALID_ARGUMENTS");
});

test("updates advance revision and keep the previous snapshot in history", () => {
  let state = must(create()).state; const id = ctxNew.id;
  let r = must(C.updateTheme(state, { id, expectedRevision: 1, light: pal({ background: "#FFF5DF", side: "#FFF0D5", surface: "#FFF8E8", tab: "#FFEBC9" }) }, { now: now + 10 }));
  assert.equal(r.theme.revision, 2); assert.equal(r.theme.name, "暖米色 · 护眼");
  assert.equal(r.theme.light.background, "#FFF5DF"); assert.equal(r.theme.dark.background, baseDark.background.toUpperCase());
  assert.equal(r.theme.history.length, 1); assert.equal(r.theme.history[0].revision, 1); assert.equal(r.theme.history[0].light.background, "#FFF8EC");
  state = r.state;
  r = must(C.updateTheme(state, { id, expectedRevision: 2, name: "改名后的暖米色" }, { now: now + 20 }));
  assert.equal(r.theme.revision, 3); assert.equal(r.theme.createdAt, now); assert.equal(r.theme.updatedAt, now + 20);
  assert.equal(r.theme.history.map(x => x.revision).join(","), "1,2");
  const before = clone(state); fails(C.updateTheme(state, { id, expectedRevision: 2, dark: { ...baseDark, ink2: "#444444" } }, { now: now + 30 }), "CONTRAST_FAILED");
  assert.equal(JSON.stringify(state), JSON.stringify(before), "failed update must not mutate input");
  state = r.state;
  for (let rev = 3; rev < 26; rev++) { r = must(C.updateTheme(state, { id, expectedRevision: rev, name: "米色 " + rev }, { now: now + rev })); state = r.state; }
  assert.equal(r.theme.revision, 26); assert.equal(r.theme.history.length, 20); assert.equal(r.theme.history[0].revision, 6); assert.equal(r.theme.history.at(-1).revision, 25);
});

test("restoring a historic revision creates a new monotonic revision and retains rollback material", () => {
  let state = must(create()).state; const id = ctxNew.id;
  state = must(C.updateTheme(state, { id, expectedRevision: 1, light: pal({ accent: "#075985" }) }, { now: now + 1 })).state;
  state = must(C.updateTheme(state, { id, expectedRevision: 2, name: "第三版" }, { now: now + 2 })).state;
  let r = must(C.restoreRevision(state, { id, toRevision: 1, expectedRevision: 3 }, { now: now + 3, reservedNames: ["青瓷"] }));
  assert.equal(r.theme.revision, 4); assert.equal(r.theme.name, "暖米色 · 护眼"); assert.equal(r.theme.light.accent, "#08558F"); assert.equal(r.theme.updatedAt, now + 3);
  assert.equal(r.theme.history.map(x => x.revision).join(","), "1,2,3");
  r = must(C.restoreRevision(r.state, { id, toRevision: 3, expectedRevision: 4 }, { now: now + 4 }));
  assert.equal(r.theme.revision, 5); assert.equal(r.theme.name, "第三版");
  fails(C.restoreRevision(r.state, { id, toRevision: 99, expectedRevision: 5 }, { now: now + 5 }), "REVISION_NOT_FOUND");
  fails(C.restoreRevision(r.state, { id, toRevision: "1", expectedRevision: 5 }, { now: now + 5 }), "INVALID_ARGUMENTS");
  fails(C.restoreRevision(r.state, { id, toRevision: 1, expectedRevision: 4 }, { now: now + 5 }), "REVISION_CONFLICT");
});

test("restore respects names claimed by newer themes", () => {
  let r = must(create()); let state = r.state; const first = ctxNew.id;
  state = must(C.updateTheme(state, { id: first, expectedRevision: 1, name: "旧名字" }, { now: now + 1 })).state;
  state = must(C.createTheme(state, { name: "暖米色 · 护眼", light: baseLight, dark: baseDark }, { ...ctxNew, id: "custom-111111111111" })).state;
  fails(C.restoreRevision(state, { id: first, toRevision: 1, expectedRevision: 2 }, { now: now + 2, reservedNames: ["青瓷"] }), "NAME_TAKEN");
});

test("delete refuses active and stale revisions and never mutates input", () => {
  let state = must(create()).state; const id = ctxNew.id; const before = clone(state);
  fails(C.deleteTheme(state, { id, expectedRevision: 1 }, { activeId: id }), "ACTIVE_THEME");
  fails(C.deleteTheme(state, { id, expectedRevision: 2 }, { activeId: "qing-ci" }), "REVISION_CONFLICT");
  fails(C.deleteTheme(state, { id: "qing-ci", expectedRevision: 1 }, { activeId: "qing-ci" }), "BUILTIN_READONLY");
  const r = must(C.deleteTheme(state, { id, expectedRevision: 1 }, { activeId: "qing-ci" }));
  assert.equal(r.state.themes.length, 0); assert.equal(r.theme.id, id); assert.equal(JSON.stringify(state), JSON.stringify(before));
  assert.equal(C.findTheme(r.state, id), null);
});

test("deleting an inactive theme removes its entries from application history only", () => {
  let state = must(create()).state; const id = ctxNew.id;
  for (const entry of [{ familyId: id, scheme: 2 }, { familyId: "qing-ci", scheme: 1 }, { familyId: id, scheme: 0 }, { familyId: "gao-dui-bi", scheme: 2 }, { familyId: "", scheme: 1 }]) state = C.pushApplication(state, entry);
  const before = clone(state);
  fails(C.deleteTheme(state, { id, expectedRevision: 1 }, { activeId: id }), "ACTIVE_THEME");
  assert.equal(JSON.stringify(state), JSON.stringify(before));
  const r = must(C.deleteTheme(state, { id, expectedRevision: 1 }, { activeId: "qing-ci" }));
  assert.equal(JSON.stringify(r.state.applications), JSON.stringify([{ familyId: "qing-ci", scheme: 1 }, { familyId: "gao-dui-bi", scheme: 2 }, { familyId: "", scheme: 1 }]));
  assert.equal(JSON.stringify(state), JSON.stringify(before));
  // The stack is now usable again: restoring walks built-ins/original, never the deleted id.
  const restored = [];
  for (let s = r.state; s.applications.length;) { const p = must(C.popApplication(s)); restored.push(p.previous); s = p.state; }
  assert.deepEqual(restored.map(x => x.familyId), ["", "gao-dui-bi", "qing-ci"]);
});

test("application history is a bounded stack of family ids and schemes", () => {
  let state = C.emptyStore();
  for (let i = 0; i < 25; i++) state = C.pushApplication(state, { familyId: i % 2 ? "gao-dui-bi" : "", scheme: i % 3 });
  assert.equal(state.applications.length, 20); assert.equal(state.applications[0].scheme, 2);
  let r = must(C.popApplication(state)); assert.equal(JSON.stringify(r.previous), JSON.stringify({ familyId: "", scheme: 24 % 3 })); assert.equal(r.state.applications.length, 19);
  fails(C.popApplication(C.emptyStore()), "NO_PREVIOUS_THEME");
  assert.throws(() => C.pushApplication(C.emptyStore(), { familyId: 7, scheme: 0 }));
});

test("store round-trips and parser rejects corrupt archives without salvaging them", () => {
  let state = must(create()).state; const id = ctxNew.id;
  state = must(C.updateTheme(state, { id, expectedRevision: 1, name: "米色二版" }, { now: now + 1 })).state;
  state = C.pushApplication(state, { familyId: "", scheme: 2 });
  const text = C.serializeStore(state);
  const parsed = must(C.parseStore(text));
  assert.deepEqual(parsed.state, state);
  assert.equal(JSON.parse(text).schema, 1);
  fails(C.parseStore(""), "INVALID_STORE");
  fails(C.parseStore("{"), "INVALID_STORE");
  fails(C.parseStore("null"), "INVALID_STORE");
  fails(C.parseStore("[]"), "INVALID_STORE");
  fails(C.parseStore(JSON.stringify({ schema: 2, themes: [], applications: [] })), "UNSUPPORTED_STORE");
  fails(C.parseStore(JSON.stringify({ schema: 1, themes: "x", applications: [] })), "INVALID_STORE");
  fails(C.parseStore(JSON.stringify({ schema: 1, themes: [], applications: [{ familyId: "x", scheme: 9 }] })), "INVALID_STORE");
  const broken = clone(state); broken.themes[0].light.accent = "oops"; fails(C.parseStore(JSON.stringify(broken)), "INVALID_STORE");
  const brokenHistory = clone(state); brokenHistory.themes[0].history[0].revision = 99; fails(C.parseStore(JSON.stringify(brokenHistory)), "INVALID_STORE");
  const tooMany = clone(state); tooMany.themes[0].history = Array.from({ length: 21 }, (_, i) => ({ ...state.themes[0].history[0], revision: i + 1 })); fails(C.parseStore(JSON.stringify(tooMany)), "INVALID_STORE");
});

test("a stored custom record projects into the existing family shape", () => {
  const r = must(create());
  const f = C.toFamily(r.theme);
  assert.deepEqual(Object.keys(f).sort(), ["dark", "id", "light", "name", "nameEn"]);
  assert.equal(f.name, "暖米色 · 护眼"); assert.equal(f.nameEn, ""); assert.equal(f.id, ctxNew.id);
  assert.deepEqual(f.light, r.theme.light); f.light.background = "#000000"; assert.equal(r.theme.light.background, "#FFF8EC");
  const summary = C.summarizeTheme(r.theme);
  assert.equal(summary.revision, 1); assert.equal(summary.source, "custom"); assert.equal(summary.history, undefined);
});

let passed = 0; const failed = [];
for (const [name, fn] of tests) { try { await fn(); passed++; console.log("PASS " + name); } catch (err) { failed.push([name, err]); console.log("FAIL " + name + "\n  " + (err.stack || err)); } }
console.log("\n" + passed + "/" + tests.length + " passed");
if (failed.length) process.exitCode = 1;
