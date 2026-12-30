/**
 * Yaobian custom palettes: validation, contrast and the local library state machine.
 * Pure data only -- no Zotero, file, network or DOM APIs belong in this file.
 */
var YAOBIAN_CUSTOM = (function () {
  "use strict";

  var SCHEMA_VERSION = 1;
  var LIMITS = Object.freeze({ themes: 30, nameLength: 48, history: 20, applications: 20, requestBytes: 131072 });
  var REQUIRED_ROLES = Object.freeze(["background", "foreground", "side", "tab", "surface", "ink2", "ink3", "line", "accent", "select"]);
  var OPTIONAL_ROLES = Object.freeze(["onAccent", "onSelect", "azure", "stripe", "quaternary", "quinary"]);
  var ROLES = Object.freeze(REQUIRED_ROLES.concat(OPTIONAL_ROLES));
  var BASES = Object.freeze(["background", "side", "tab", "surface", "stripe"]);
  var ID_RE = /^custom-[0-9a-f]{12}$/;
  var CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/;

  function has(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function ok(extra) { return Object.assign({ ok: true }, extra || {}); }
  function failure(code, message, details) {
    var error = { code: code, message: message };
    if (details !== undefined) error.details = details;
    return { ok: false, error: error };
  }
  function nowOf(ctx) { return ctx && Number.isSafeInteger(ctx.now) ? ctx.now : Date.now(); }
  function validRevision(value) { return Number.isSafeInteger(value) && value >= 1; }

  function normalizeColor(value, allowAlpha) {
    if (typeof value !== "string") return null;
    var re = allowAlpha ? /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/ : /^#[0-9a-fA-F]{6}$/;
    return re.test(value) ? value.toUpperCase() : null;
  }

  function validatePalette(input) {
    var errors = [];
    function add(path, code, message) { errors.push({ path: path, code: code, message: message }); }
    if (!isRecord(input)) return { ok: false, errors: [{ path: "$", code: "INVALID_PALETTE", message: "调色板必须是包含角色的对象" }] };
    Object.keys(input).forEach(function (key) {
      if (ROLES.indexOf(key) === -1) add(key, "UNKNOWN_ROLE", "未知角色：" + key);
    });
    REQUIRED_ROLES.forEach(function (role) {
      if (!has(input, role)) { add(role, "MISSING_ROLE", "缺少必填角色：" + role); return; }
      if (!normalizeColor(input[role], role === "select")) add(role, "INVALID_COLOR", role + " 必须是规范的大写十六进制颜色" + (role === "select" ? "（可带两位 alpha）" : ""));
    });
    OPTIONAL_ROLES.forEach(function (role) {
      if (!has(input, role)) return;
      if (!normalizeColor(input[role], false)) add(role, "INVALID_COLOR", role + " 必须是六位大写十六进制颜色");
    });
    if (errors.length) return { ok: false, errors: errors };
    var palette = {};
    ROLES.forEach(function (role) { if (has(input, role)) palette[role] = normalizeColor(input[role], role === "select"); });
    return { ok: true, palette: palette };
  }

  function validateCandidate(input) {
    if (!isRecord(input)) return { ok: false, errors: [{ path: "$", code: "INVALID_THEME", message: "必须同时提供 light 与 dark 两个调色板" }] };
    var errors = [];
    Object.keys(input).forEach(function (key) {
      if (key !== "light" && key !== "dark") errors.push({ path: key, code: "UNKNOWN_FIELD", message: "未知字段：" + key });
    });
    var normalized = {};
    ["light", "dark"].forEach(function (mode) {
      if (!has(input, mode)) { errors.push({ path: mode, code: "MISSING_MODE", message: "缺少 " + mode + " 调色板" }); return; }
      var result = validatePalette(input[mode]);
      if (!result.ok) result.errors.forEach(function (e) { errors.push({ path: mode + "." + e.path, code: e.code, message: e.message }); });
      else normalized[mode] = result.palette;
    });
    if (errors.length) return { ok: false, errors: errors };
    return ok({ normalized: normalized });
  }

  function paletteError(errors) {
    var onlyColor = errors.every(function (e) { return e.code === "INVALID_COLOR"; });
    return failure(onlyColor ? "INVALID_COLOR" : "INVALID_THEME", onlyColor ? "颜色格式不正确" : "调色板结构或角色不完整", { errors: errors });
  }

  function parseHex(hex) {
    var h = hex.charAt(0) === "#" ? hex.slice(1) : hex;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  function hex2(n) { var s = Math.round(Math.max(0, Math.min(255, n))).toString(16).toUpperCase(); return s.length < 2 ? "0" + s : s; }
  function rgbHex(a) { return "#" + hex2(a[0]) + hex2(a[1]) + hex2(a[2]); }
  function blendHex(color, percent, into) {
    var a = parseHex(normalizeColor(color, false)), b = parseHex(normalizeColor(into, false));
    var w = percent / 100;
    return rgbHex([b[0] + (a[0] - b[0]) * w, b[1] + (a[1] - b[1]) * w, b[2] + (a[2] - b[2]) * w]);
  }
  function compositeHex(over, under) {
    var a = parseHex(over), b = parseHex(under);
    if (a[3] >= 1) return rgbHex(a);
    return rgbHex([b[0] + (a[0] - b[0]) * a[3], b[1] + (a[1] - b[1]) * a[3], b[2] + (a[2] - b[2]) * a[3]]);
  }
  function luminance(hex) {
    var c = parseHex(hex);
    var v = c.slice(0, 3).map(function (n) { var s = n / 255; return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); });
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  }
  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  function effectiveRole(input) {
    var checked = validatePalette(input);
    if (!checked.ok) throw new Error("Invalid palette");
    var role = checked.palette;
    return {
      background: role.background, foreground: role.foreground, side: role.side, tab: role.tab, surface: role.surface,
      ink2: role.ink2, ink3: role.ink3, line: role.line, accent: role.accent, select: role.select,
      onAccent: role.onAccent || "#FFFFFF",
      onSelect: role.onSelect || role.foreground,
      azure: role.azure || blendHex(role.accent, 70, role.background),
      stripe: role.stripe || blendHex(role.foreground, 4, role.background),
      quaternary: role.quaternary || blendHex(role.foreground, 16, role.background),
      quinary: role.quinary || blendHex(role.foreground, 9, role.background)
    };
  }
  function grade(ratio) {
    if (ratio + 1e-9 >= 7) return "AAA";
    if (ratio + 1e-9 >= 4.5) return "AA";
    if (ratio + 1e-9 >= 3) return "AA-large";
    return "below";
  }
  function makePair(type, subject, against, foreground, background, minimum, blocking) {
    var raw = contrastRatio(foreground, background);
    return { type: type, subject: subject, against: against, foreground: foreground, background: background, ratio: Math.round(raw * 100) / 100, grade: grade(raw), minimum: minimum, blocking: blocking, pass: raw + 1e-9 >= minimum };
  }
  function modeReport(palette) {
    var e = effectiveRole(palette), pairs = [];
    ["foreground", "ink2", "ink3", "accent"].forEach(function (role) {
      BASES.forEach(function (base) { pairs.push(makePair("text", role, base, e[role], e[base], 4.5, true)); });
    });
    pairs.push(makePair("accentText", "onAccent", "accent", e.onAccent, e.accent, 4.5, true));
    BASES.forEach(function (base) {
      var selected = compositeHex(e.select, e[base]);
      pairs.push(makePair("selectedText", "onSelect", base, e.onSelect, selected, 4.5, true));
      pairs.push(makePair("selectionBoundary", "select", base, selected, e[base], 3, true));
    });
    ["line", "azure", "quaternary", "quinary"].forEach(function (role) {
      BASES.forEach(function (base) { pairs.push(makePair("advisory", role, base, e[role], e[base], 3, false)); });
    });
    function tally(blocking) {
      var set = pairs.filter(function (p) { return p.blocking === blocking; });
      return { total: set.length, passed: set.filter(function (p) { return p.pass; }).length, failed: set.filter(function (p) { return !p.pass; }).length };
    }
    var blocking = tally(true), advisory = tally(false);
    var failed = pairs.filter(function (p) { return !p.pass; });
    return { ok: blocking.failed === 0, effective: e, pairs: pairs, blocking: blocking, advisory: advisory, failed: failed, summary: { total: pairs.length, passed: pairs.length - failed.length, failed: failed.length, blockingTotal: blocking.total, blockingPassed: blocking.passed, blockingFailed: blocking.failed, advisoryFailed: advisory.failed, ok: blocking.failed === 0 } };
  }
  function contrastReport(input) {
    var checked = validateCandidate({ light: input && input.light, dark: input && input.dark });
    if (!checked.ok) return { valid: false, ok: false, errors: checked.errors };
    var light = modeReport(checked.normalized.light), dark = modeReport(checked.normalized.dark);
    return { valid: true, ok: light.ok && dark.ok, light: light, dark: dark, summary: { blockingTotal: light.blocking.total + dark.blocking.total, blockingPassed: light.blocking.passed + dark.blocking.passed, blockingFailed: light.blocking.failed + dark.blocking.failed, advisoryFailed: light.advisory.failed + dark.advisory.failed, ok: light.ok && dark.ok } };
  }
  function checkContrast(input) {
    var checked = validateCandidate(input);
    if (!checked.ok) return { valid: false, errors: checked.errors };
    return { valid: true, normalized: checked.normalized, report: contrastReport(checked.normalized) };
  }

  function normalizeName(value) {
    if (typeof value !== "string") return failure("INVALID_ARGUMENTS", "主题名称必须是文本");
    var name = value.trim();
    var length = Array.from(name).length;
    if (length < 1 || length > LIMITS.nameLength) return failure("INVALID_ARGUMENTS", "主题名称需为 1–" + LIMITS.nameLength + " 个字符");
    if (CONTROL_RE.test(name)) return failure("INVALID_ARGUMENTS", "主题名称不能包含控制字符");
    return ok({ name: name });
  }
  function nameKey(name) { return name.normalize("NFKC").toLowerCase(); }
  function reservedHas(reserved, name, exceptId, themes) {
    var key = nameKey(name);
    if ((reserved || []).some(function (n) { return nameKey(String(n)) === key; })) return true;
    return (themes || []).some(function (t) { return t.id !== exceptId && nameKey(t.name) === key; });
  }
  function findTheme(state, id) {
    if (!state || !Array.isArray(state.themes)) return null;
    return state.themes.find(function (t) { return t.id === id; }) || null;
  }
  function cloneState(state) { return { schema: SCHEMA_VERSION, themes: copy(state.themes || []), applications: copy(state.applications || []) }; }
  function snapshotTheme(theme) { return { revision: theme.revision, name: theme.name, light: copy(theme.light), dark: copy(theme.dark), updatedAt: theme.updatedAt }; }
  function summarizeTheme(theme) { return { id: theme.id, name: theme.name, source: "custom", revision: theme.revision, createdAt: theme.createdAt, updatedAt: theme.updatedAt }; }
  function toFamily(theme) { return { id: theme.id, name: theme.name, nameEn: "", light: copy(theme.light), dark: copy(theme.dark) }; }

  function emptyStore() { return { schema: SCHEMA_VERSION, themes: [], applications: [] }; }

  function createTheme(state, args, ctx) {
    if (!isRecord(state) || !Array.isArray(state.themes)) return failure("INVALID_ARGUMENTS", "主题库状态无效");
    if (!isRecord(args)) return failure("INVALID_ARGUMENTS", "参数必须是对象");
    var allowed = ["name", "light", "dark"];
    var extra = Object.keys(args).filter(function (k) { return allowed.indexOf(k) === -1; });
    if (extra.length) return failure("INVALID_ARGUMENTS", "未知参数：" + extra.join(", "));
    if (state.themes.length >= LIMITS.themes) return failure("LIMIT_REACHED", "最多保存 " + LIMITS.themes + " 套自定义主题");
    var n = normalizeName(args.name); if (!n.ok) return n;
    if (reservedHas(ctx && ctx.reservedNames, n.name, null, state.themes)) return failure("NAME_TAKEN", "已有同名主题：" + n.name);
    var checked = validateCandidate({ light: args.light, dark: args.dark }); if (!checked.ok) return paletteError(checked.errors);
    var report = contrastReport(checked.normalized);
    if (!report.ok) return failure("CONTRAST_FAILED", "配色未通过必需的对比度门槛；未保存", { report: report });
    var now = nowOf(ctx), id = ctx && ctx.id;
    if (typeof id !== "string" || !ID_RE.test(id)) throw new Error("createTheme requires a generated custom id");
    if (findTheme(state, id)) throw new Error("generated custom id collides with a stored theme");
    var theme = { id: id, name: n.name, createdAt: now, updatedAt: now, revision: 1, light: checked.normalized.light, dark: checked.normalized.dark, history: [] };
    var next = cloneState(state); next.themes.push(theme);
    return ok({ state: next, theme: copy(theme), report: report });
  }

  function updateTheme(state, args, ctx) {
    if (!isRecord(args)) return failure("INVALID_ARGUMENTS", "参数必须是对象");
    var allowed = ["id", "expectedRevision", "name", "light", "dark"];
    var extra = Object.keys(args).filter(function (k) { return allowed.indexOf(k) === -1; });
    if (extra.length) return failure("INVALID_ARGUMENTS", "未知参数：" + extra.join(", "));
    if (typeof args.id !== "string") return failure("INVALID_ARGUMENTS", "id 必须是文本");
    var old = findTheme(state, args.id);
    if (!old) return failure(args.id.indexOf("custom-") === 0 ? "THEME_NOT_FOUND" : "BUILTIN_READONLY", args.id.indexOf("custom-") === 0 ? "找不到主题：" + args.id : "内置主题只读，请复制为新的自定义主题");
    if (!validRevision(args.expectedRevision)) return failure("INVALID_ARGUMENTS", "expectedRevision 必须是正整数");
    if (args.expectedRevision !== old.revision) return failure("REVISION_CONFLICT", "主题已被其他操作修改", { currentRevision: old.revision });
    var hasName = has(args, "name"), hasLight = has(args, "light"), hasDark = has(args, "dark");
    if (!hasName && !hasLight && !hasDark) return failure("INVALID_ARGUMENTS", "至少提供 name、light、dark 中的一项");
    var name = old.name;
    if (hasName) { var n = normalizeName(args.name); if (!n.ok) return n; name = n.name; if (reservedHas(ctx && ctx.reservedNames, name, old.id, state.themes)) return failure("NAME_TAKEN", "已有同名主题：" + name); }
    var light = copy(old.light), dark = copy(old.dark), errors = [];
    if (hasLight) { var lv = validatePalette(args.light); if (!lv.ok) errors = errors.concat(lv.errors.map(function (e) { return Object.assign({}, e, { path: "light." + e.path }); })); else light = lv.palette; }
    if (hasDark) { var dv = validatePalette(args.dark); if (!dv.ok) errors = errors.concat(dv.errors.map(function (e) { return Object.assign({}, e, { path: "dark." + e.path }); })); else dark = dv.palette; }
    if (errors.length) return paletteError(errors);
    var report = contrastReport({ light: light, dark: dark });
    if (!report.ok) return failure("CONTRAST_FAILED", "配色未通过必需的对比度门槛；未保存、未刷新界面", { report: report });
    var now = nowOf(ctx);
    var theme = { id: old.id, name: name, createdAt: old.createdAt, updatedAt: now, revision: old.revision + 1, light: light, dark: dark, history: (old.history || []).concat([snapshotTheme(old)]).slice(-LIMITS.history) };
    var next = cloneState(state), index = next.themes.findIndex(function (t) { return t.id === old.id; }); next.themes[index] = theme;
    return ok({ state: next, theme: copy(theme), report: report });
  }

  function restoreRevision(state, args, ctx) {
    if (!isRecord(args)) return failure("INVALID_ARGUMENTS", "参数必须是对象");
    var allowed = ["id", "toRevision", "expectedRevision"];
    var extra = Object.keys(args).filter(function (k) { return allowed.indexOf(k) === -1; });
    if (extra.length) return failure("INVALID_ARGUMENTS", "未知参数：" + extra.join(", "));
    if (typeof args.id !== "string") return failure("INVALID_ARGUMENTS", "id 必须是文本");
    var old = findTheme(state, args.id);
    if (!old) return failure(args.id.indexOf("custom-") === 0 ? "THEME_NOT_FOUND" : "BUILTIN_READONLY", args.id.indexOf("custom-") === 0 ? "找不到主题：" + args.id : "内置主题只读，没有修订可回退");
    if (!validRevision(args.expectedRevision)) return failure("INVALID_ARGUMENTS", "expectedRevision 必须是正整数");
    if (args.expectedRevision !== old.revision) return failure("REVISION_CONFLICT", "主题已被其他操作修改", { currentRevision: old.revision });
    if (!validRevision(args.toRevision)) return failure("INVALID_ARGUMENTS", "toRevision 必须是正整数");
    var target = (old.history || []).find(function (h) { return h.revision === args.toRevision; });
    if (!target) return failure("REVISION_NOT_FOUND", "历史中没有修订 " + args.toRevision, { availableRevisions: (old.history || []).map(function (h) { return h.revision; }) });
    if (reservedHas(ctx && ctx.reservedNames, target.name, old.id, state.themes)) return failure("NAME_TAKEN", "该修订的旧名称已被其他主题使用：" + target.name);
    var now = nowOf(ctx);
    var theme = { id: old.id, name: target.name, createdAt: old.createdAt, updatedAt: now, revision: old.revision + 1, light: copy(target.light), dark: copy(target.dark), history: (old.history || []).concat([snapshotTheme(old)]).slice(-LIMITS.history) };
    var next = cloneState(state), index = next.themes.findIndex(function (t) { return t.id === old.id; }); next.themes[index] = theme;
    return ok({ state: next, theme: copy(theme), restoredFrom: target.revision, report: contrastReport(theme) });
  }

  function deleteTheme(state, args, ctx) {
    if (!isRecord(args)) return failure("INVALID_ARGUMENTS", "参数必须是对象");
    var allowed = ["id", "expectedRevision"];
    var extra = Object.keys(args).filter(function (k) { return allowed.indexOf(k) === -1; });
    if (extra.length) return failure("INVALID_ARGUMENTS", "未知参数：" + extra.join(", "));
    if (typeof args.id !== "string") return failure("INVALID_ARGUMENTS", "id 必须是文本");
    var old = findTheme(state, args.id);
    if (!old) return failure(args.id.indexOf("custom-") === 0 ? "THEME_NOT_FOUND" : "BUILTIN_READONLY", args.id.indexOf("custom-") === 0 ? "找不到主题：" + args.id : "内置主题只读");
    if (!validRevision(args.expectedRevision)) return failure("INVALID_ARGUMENTS", "expectedRevision 必须是正整数");
    if (args.expectedRevision !== old.revision) return failure("REVISION_CONFLICT", "主题已被其他操作修改", { currentRevision: old.revision });
    if (ctx && ctx.activeId === old.id) return failure("ACTIVE_THEME", "主题正在使用中；请先切换到其他配色再删除");
    var next = cloneState(state); next.themes = next.themes.filter(function (t) { return t.id !== old.id; });
    // A deleted theme can no longer be restored, so drop only its entries from the
    // application stack; keeping them would strand restore_previous_theme on a
    // permanently unavailable top entry (built-in and other entries stay in order).
    next.applications = next.applications.filter(function (a) { return a.familyId !== old.id; });
    return ok({ state: next, theme: copy(old) });
  }

  function pushApplication(state, previous) {
    if (!isRecord(previous) || typeof previous.familyId !== "string" || previous.familyId.length > 128 || [0, 1, 2].indexOf(previous.scheme) === -1) throw new Error("Invalid application history entry");
    var next = cloneState(state);
    next.applications.push({ familyId: previous.familyId, scheme: previous.scheme });
    if (next.applications.length > LIMITS.applications) next.applications = next.applications.slice(-LIMITS.applications);
    return next;
  }
  function popApplication(state) {
    var apps = state && Array.isArray(state.applications) ? state.applications : [];
    if (!apps.length) return failure("NO_PREVIOUS_THEME", "没有可恢复的上一次主题");
    var next = cloneState(state), previous = next.applications.pop();
    return ok({ state: next, previous: previous });
  }

  function storeFailure(message) { return failure("INVALID_STORE", "自定义主题库存档无效：" + message); }

  function parseStore(text) {
    if (typeof text !== "string") return storeFailure("不是文本");
    var raw;
    try { raw = JSON.parse(text); } catch (e) { return failure("INVALID_STORE", "自定义主题库不是有效 JSON"); }
    if (!isRecord(raw)) return storeFailure("根节点必须是对象");
    if (raw.schema !== SCHEMA_VERSION) return failure("UNSUPPORTED_STORE", "不支持的自定义主题库版本");
    if (!Array.isArray(raw.themes) || raw.themes.length > LIMITS.themes) return storeFailure("themes 数量无效");
    if (!Array.isArray(raw.applications) || raw.applications.length > LIMITS.applications) return storeFailure("applications 数量无效");
    var state = emptyStore(), ids = {}, names = {};
    function parseSnapshot(snap, where, currentRevision) {
      if (!isRecord(snap)) return { error: storeFailure(where + " 必须是对象") };
      if (!validRevision(snap.revision) || snap.revision >= currentRevision) return { error: storeFailure(where + ".revision 无效") };
      if (!Number.isSafeInteger(snap.updatedAt) || snap.updatedAt < 0) return { error: storeFailure(where + ".updatedAt 无效") };
      var n = normalizeName(snap.name); if (!n.ok) return { error: storeFailure(where + ".name 无效") };
      var lp = validatePalette(snap.light), dp = validatePalette(snap.dark);
      if (!lp.ok || !dp.ok) return { error: storeFailure(where + " 的颜色无效") };
      return { value: { revision: snap.revision, name: n.name, light: lp.palette, dark: dp.palette, updatedAt: snap.updatedAt } };
    }
    for (var i = 0; i < raw.themes.length; i++) {
      var t = raw.themes[i], where = "themes[" + i + "]";
      if (!isRecord(t) || typeof t.id !== "string" || !ID_RE.test(t.id)) return storeFailure(where + ".id 无效");
      if (has(ids, t.id)) return storeFailure("主题 id 重复");
      ids[t.id] = true;
      var nn = normalizeName(t.name); if (!nn.ok) return storeFailure(where + ".name 无效");
      var key = nameKey(nn.name); if (has(names, key)) return storeFailure("主题名称重复"); names[key] = true;
      if (!validRevision(t.revision)) return storeFailure(where + ".revision 无效");
      if (!Number.isSafeInteger(t.createdAt) || t.createdAt < 0 || !Number.isSafeInteger(t.updatedAt) || t.updatedAt < 0) return storeFailure(where + " 时间无效");
      var lp = validatePalette(t.light), dp = validatePalette(t.dark);
      if (!lp.ok || !dp.ok) return storeFailure(where + " 的颜色无效");
      if (!Array.isArray(t.history) || t.history.length > LIMITS.history) return storeFailure(where + ".history 无效");
      var history = [], seen = {};
      for (var j = 0; j < t.history.length; j++) {
        var ps = parseSnapshot(t.history[j], where + ".history[" + j + "]", t.revision);
        if (ps.error) return ps.error;
        if (has(seen, ps.value.revision)) return storeFailure(where + " 历史修订号重复"); seen[ps.value.revision] = true;
        history.push(ps.value);
      }
      state.themes.push({ id: t.id, name: nn.name, createdAt: t.createdAt, updatedAt: t.updatedAt, revision: t.revision, light: lp.palette, dark: dp.palette, history: history });
    }
    for (var k = 0; k < raw.applications.length; k++) {
      var a = raw.applications[k];
      if (!isRecord(a) || typeof a.familyId !== "string" || a.familyId.length > 128 || [0, 1, 2].indexOf(a.scheme) === -1) return storeFailure("applications[" + k + "] 无效");
      state.applications.push({ familyId: a.familyId, scheme: a.scheme });
    }
    return ok({ state: state });
  }
  function serializeStore(state) { return JSON.stringify(cloneState(state), null, 2) + "\n"; }

  return Object.freeze({
    SCHEMA_VERSION: SCHEMA_VERSION, LIMITS: LIMITS, ROLES: ROLES, REQUIRED_ROLES: REQUIRED_ROLES, OPTIONAL_ROLES: OPTIONAL_ROLES,
    normalizeColor: normalizeColor, validatePalette: validatePalette, effectiveRole: effectiveRole, blendHex: blendHex, compositeHex: compositeHex,
    contrastRatio: contrastRatio, modeReport: modeReport, contrastReport: contrastReport, checkContrast: checkContrast,
    normalizeName: normalizeName, emptyStore: emptyStore, createTheme: createTheme, updateTheme: updateTheme, restoreRevision: restoreRevision,
    deleteTheme: deleteTheme, findTheme: findTheme, snapshotTheme: snapshotTheme, summarizeTheme: summarizeTheme, toFamily: toFamily,
    pushApplication: pushApplication, popApplication: popApplication, parseStore: parseStore, serializeStore: serializeStore
  });
})();
