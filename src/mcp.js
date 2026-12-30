/**
 * Yaobian's stateless MCP JSON-RPC surface. Pure protocol code: no Zotero APIs.
 */
var YAOBIAN_MCP = (function () {
  "use strict";
  var PROTOCOL_VERSIONS = Object.freeze(["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"]);
  var DEFAULT_VERSION = "2025-06-18";
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isRecord(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function errorResponse(id, code, message, data) { var e = { code: code, message: message }; if (data !== undefined) e.data = data; return { jsonrpc: "2.0", id: id === undefined ? null : id, error: e }; }

  var color6 = { type: "string", pattern: "^#[0-9A-F]{6}$", description: "Opaque uppercase sRGB hex color." };
  var selectColor = { type: "string", pattern: "^#[0-9A-F]{6}([0-9A-F]{2})?$", description: "Uppercase #RRGGBB or #RRGGBBAA. Alpha is composited over each possible row surface during contrast checks." };
  function paletteSchema(mode) {
    var d = mode === "light" ? "Light palette" : "Dark palette";
    return {
      type: "object",
      description: d + ": ten required roles, six optional overrides. All colors are strict uppercase sRGB hex. The same style system tints Zotero's chrome and the reader page.",
      additionalProperties: false,
      required: ["background", "foreground", "side", "tab", "surface", "ink2", "ink3", "line", "accent", "select"],
      properties: {
        background: Object.assign({}, color6, { description: d + " main library and reader page background (also window canvas)." }),
        foreground: Object.assign({}, color6, { description: d + " primary text, intentionally high contrast on every surface role." }),
        side: Object.assign({}, color6, { description: d + " side panes such as the collection tree." }),
        tab: Object.assign({}, color6, { description: d + " tab bars and inactive-tab areas." }),
        surface: Object.assign({}, color6, { description: d + " cards, widgets, menus and panels layered above the background." }),
        ink2: Object.assign({}, color6, { description: d + " secondary text and toolbar icons; must remain readable on all five text backgrounds." }),
        ink3: Object.assign({}, color6, { description: d + " tertiary/muted text; still required to reach 4.5:1 on all five text backgrounds." }),
        line: Object.assign({}, color6, { description: d + " borders and dividers (reported as advisory, not blocking)." }),
        accent: Object.assign({}, color6, { description: d + " links, default buttons, selection focus. Required to work both as text on every surface and as a background behind onAccent." }),
        select: Object.assign({}, selectColor, { description: d + " Selected row background. Required. May be translucent; prefer opaque for predictable readability." }),
        onAccent: Object.assign({}, color6, { description: d + " Optional text/icon color placed on accent-colored buttons and controls. Defaults to #FFFFFF like Zotero's default white-on-accent." }),
        onSelect: Object.assign({}, color6, { description: d + " Optional text color on selected rows. Defaults to foreground." }),
        azure: Object.assign({}, color6, { description: d + " Optional secondary accent derived by default as 70% accent blended into background." }),
        stripe: Object.assign({}, color6, { description: d + " Optional alternating row fill. Defaults to 4% foreground blended into background. Counted as a text surface." }),
        quaternary: Object.assign({}, color6, { description: d + " Optional strong subtle fill (hover/pressed). Defaults to 16% foreground blended into background; advisory contrast." }),
        quinary: Object.assign({}, color6, { description: d + " Optional softest fill/separator tint. Defaults to 9% foreground blended into background; advisory contrast." })
      }
    };
  }
  var idSchema = { type: "string", minLength: 1, maxLength: 80, description: "Theme id returned by list_themes or get_current_theme." };
  var revSchema = { type: "integer", minimum: 1, description: "Revision the caller last observed; stale writes fail with REVISION_CONFLICT and change nothing." };
  function tool(name, title, description, properties, required, hints) {
    var annotations = Object.assign({ title: title, openWorldHint: false }, hints);
    if (has(annotations, "readOnlyHint") === false) annotations.readOnlyHint = false;
    if (has(annotations, "destructiveHint") === false) annotations.destructiveHint = false;
    if (has(annotations, "idempotentHint") === false) annotations.idempotentHint = false;
    return { name: name, title: title, description: description, inputSchema: { type: "object", properties: properties || {}, required: required || [], additionalProperties: false }, annotations: annotations };
  }
  var TOOLS = Object.freeze([
    tool("get_current_theme", "Read current theme", "Read the active Yaobian family, how light/dark is resolved, the raw and effective palette actually being used, its WCAG contrast report, and whether wallpaper is enabled. Start here before designing an adjustment. Returns active:null when no Yaobian family is in control. Read-only.", {}, [], { readOnlyHint: true }),
    tool("list_themes", "List available themes", "List built-in families (read-only starting points) and saved named custom themes with revision numbers for optimistic updates. Optional kind filters all, builtin, or custom. Read-only.", { kind: { type: "string", enum: ["all", "builtin", "custom"], default: "all", description: "Which themes to list; defaults to all." } }, [], { readOnlyHint: true }),
    tool("get_theme", "Read one theme", "Read any built-in or custom theme by id: raw authored roles, computed effective roles (including defaults and blends), revision metadata for custom themes, and its contrast report. Built-ins are read-only reference palettes. Read-only.", { id: idSchema }, ["id"], { readOnlyHint: true }),
    tool("check_contrast", "Check contrast before saving", "Dry-run WCAG 2.x contrast checks for a light and a dark palette without saving or applying anything. Hard gates: foreground/ink2/ink3/accent reach 4.5:1 against background, side, tab, surface and stripe; onAccent reaches 4.5:1 on accent; onSelect reaches 4.5:1 on select composited over each surface; composited select differs from each surface by at least 3:1. line/azure/quaternary/quinary are advisory. Returns pairs with ratios, grades (AAA/AA/AA-large/below), pill counts and failed pairs. Invalid colors return valid:false with paths. Read-only.", { light: paletteSchema("light"), dark: paletteSchema("dark") }, ["light", "dark"], { readOnlyHint: true }),
    tool("create_custom_theme", "Create a named custom theme", "Validate all formats, uniqueness and hard contrast gates, then save a NEW custom light+dark theme WITHOUT applying it. It gets custom-<12 hex> id and revision 1. Use apply_theme when the user agrees to switch. Returns the saved metadata and report. Fails with CONTRAST_FAILED, INVALID_THEME, INVALID_COLOR, NAME_TAKEN or LIMIT_REACHED without mutation.", { name: { type: "string", minLength: 1, maxLength: 48, description: "User-facing name, trimmed; 1-48 Unicode code points, no control characters; unique ignoring case and compatible normalization." }, light: paletteSchema("light"), dark: paletteSchema("dark") }, ["name", "light", "dark"], { idempotentHint: false }),
    tool("update_custom_theme", "Tune a saved custom theme", "Change name, light palette and/or dark palette of a custom theme. Supply expectedRevision from your last read; stale revision fails with REVISION_CONFLICT. Each supplied palette replaces that mode completely. Old snapshot enters history. Fails contrast/format gates without writing. If this theme is currently active, the whole UI refreshes atomically after the file write; otherwise only menus update. Built-ins are read-only (BUILTIN_READONLY).", { id: idSchema, expectedRevision: revSchema, name: { type: "string", minLength: 1, maxLength: 48, description: "Optional replacement name." }, light: paletteSchema("light"), dark: paletteSchema("dark") }, ["id", "expectedRevision"], { idempotentHint: false }),
    tool("delete_custom_theme", "Delete an unused custom theme", "Permanently delete a custom theme only if it is not active and expectedRevision is current. Built-ins cannot be deleted. Refuses active themes with ACTIVE_THEME; apply another theme first. This never affects the built-in library or wallpapers.", { id: idSchema, expectedRevision: revSchema }, ["id", "expectedRevision"], { destructiveHint: true }),
    tool("apply_theme", "Apply a theme to Zotero", "Apply any built-in or saved custom theme now. Optional scheme auto/light/dark controls which mode is shown; omit it to keep the current light/dark preference. Records the previous family+scheme (including Zotero original colors) for restore_previous_theme. Does not change wallpaper settings. Fails THEME_NOT_FOUND or INVALID_ARGUMENTS without switching.", { id: idSchema, scheme: { type: "string", enum: ["auto", "light", "dark"], description: "Optional appearance preference; omit to preserve current preference." } }, ["id"]),
    tool("restore_theme_revision", "Revert a custom theme's look", "Restore the name and colors of an older history revision of a custom theme. This creates a NEW monotonically increasing revision (for example rev 3 restores rev 1 content as rev 4) so the current look is retained in history and rollback is reversible. Requires current expectedRevision and toRevision from get_theme history. If active, refreshes after saving. Built-ins are read-only.", { id: idSchema, toRevision: { type: "integer", minimum: 1, description: "An older revision listed in the custom theme's history." }, expectedRevision: revSchema }, ["id", "toRevision", "expectedRevision"]),
    tool("restore_previous_theme", "Undo the last theme application", "Pop the latest application-history entry and reapply the previous family and light/dark scheme. Can restore Zotero original colors if that was recorded before the last application. Does not revert edits; use restore_theme_revision for content rollback. Fails NO_PREVIOUS_THEME when empty. Read the result to know which theme is now active.", {}, [], { readOnlyHint: false })
  ]);
  var INSTRUCTIONS = "窑变 (Yaobian) designs Zotero color themes from user intent. Use get_current_theme first; inspect built-ins with list_themes/get_theme if a starting point helps. Translate colors into all ten required roles for BOTH light and dark palettes using strict uppercase hex such as #FFF8EC. Keep text and controls readable: check_contrast is free and must report ok:true before create_custom_theme/update_custom_theme; iterate on failed pairs instead of guessing. Save with create_custom_theme (or tune with update_custom_theme and expectedRevision), then apply_theme when appropriate. restore_theme_revision reverts colors; restore_previous_theme undoes the last application. State the resulting contrast and any wallpaper caveat to the user.";

  function paramsError(id, message) { return errorResponse(id, -32602, message || "Invalid params"); }
  async function handleRpc(message, handlers) {
    if (!isRecord(message)) return errorResponse(null, -32600, "Invalid Request");
    var hasId = has(message, "id"), id = hasId ? message.id : undefined;
    if (!hasId) {
      if (message.jsonrpc !== "2.0" || typeof message.method !== "string") return errorResponse(null, -32600, "Invalid Request");
      return null;
    }
    if (typeof id !== "string" && !(typeof id === "number" && Number.isFinite(id))) return errorResponse(null, -32600, "Invalid Request");
    if (message.jsonrpc !== "2.0" || typeof message.method !== "string") return errorResponse(null, -32600, "Invalid Request");
    var method = message.method, params = message.params;
    if (method === "initialize") {
      if (!isRecord(params) || typeof params.protocolVersion !== "string") return paramsError(id, "initialize requires params.protocolVersion");
      var requested = params.protocolVersion;
      var version = PROTOCOL_VERSIONS.indexOf(requested) >= 0 ? requested : DEFAULT_VERSION;
      var h = handlers || {};
      return { jsonrpc: "2.0", id: id, result: { protocolVersion: version, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "yaobian", title: "窑变", version: typeof h.version === "string" && h.version ? h.version : "0.0.0" }, instructions: INSTRUCTIONS } };
    }
    if (method === "ping") return { jsonrpc: "2.0", id: id, result: {} };
    if (method === "tools/list") return { jsonrpc: "2.0", id: id, result: { tools: TOOLS } };
    if (method === "tools/call") {
      if (!isRecord(params) || typeof params.name !== "string" || !TOOLS.some(function (t) { return t.name === params.name; })) return paramsError(id, "Unknown or missing tool name");
      var args = has(params, "arguments") ? params.arguments : {};
      if (!isRecord(args)) return paramsError(id, "tools/call arguments must be an object");
      if (!handlers || typeof handlers.callTool !== "function") return errorResponse(id, -32603, "Internal error");
      try {
        var outcome = await handlers.callTool(params.name, args);
        if (!isRecord(outcome) || typeof outcome.ok !== "boolean" || (!outcome.ok && !isRecord(outcome.error))) return errorResponse(id, -32603, "Internal error");
        if (outcome.ok) return { jsonrpc: "2.0", id: id, result: { content: [{ type: "text", text: JSON.stringify(outcome.data === undefined ? null : outcome.data, null, 2) }] } };
        var error = isRecord(outcome.error) ? outcome.error : { code: "TOOL_ERROR", message: "Tool failed" };
        return { jsonrpc: "2.0", id: id, result: { content: [{ type: "text", text: JSON.stringify({ error: error }, null, 2) }], isError: true } };
      } catch (e) {
        return errorResponse(id, -32603, "Internal error");
      }
    }
    return errorResponse(id, -32601, "Method not found");
  }
  return Object.freeze({ PROTOCOL_VERSIONS: PROTOCOL_VERSIONS, DEFAULT_VERSION: DEFAULT_VERSION, TOOLS: TOOLS, handleRpc: handleRpc });
})();
