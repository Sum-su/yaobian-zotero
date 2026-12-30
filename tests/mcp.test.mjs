import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(here, "../src/mcp.js"), "utf8"), ctx);
const M = ctx.YAOBIAN_MCP;
const tests = []; const test = (name, fn) => tests.push([name, fn]);
const call = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
const handler = over => ({ version: "0.6.0", callTool: async () => ({ ok: true, data: { hello: "世界" } }), ...over });
test("initialize negotiates supported Streamable HTTP protocol versions", async () => {
  assert.equal(M.PROTOCOL_VERSIONS.length, 4);
  for (const version of M.PROTOCOL_VERSIONS) {
    const r = await M.handleRpc(call("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "test client", version: "1" } }), handler());
    assert.equal(r.jsonrpc, "2.0"); assert.equal(r.id, 1);
    assert.equal(r.result.protocolVersion, version);
    assert.equal(r.result.serverInfo.name, "yaobian"); assert.equal(r.result.serverInfo.version, "0.6.0");
    assert.equal(r.result.capabilities.tools.listChanged, false);
    assert.match(r.result.instructions, /get_current_theme/);
  }
  const fallback = await M.handleRpc(call("initialize", { protocolVersion: "2099-01-01" }), handler());
  assert.equal(fallback.result.protocolVersion, "2025-06-18");
});
test("initialize rejects missing params and malformed versions", async () => {
  for (const params of [undefined, {}, { protocolVersion: 123 }, []]) {
    const r = await M.handleRpc(call("initialize", params), handler());
    assert.equal(r.error.code, -32602);
  }
});
test("initialized notifications, any notification and ping", async () => {
  let called = 0;
  const h = handler({ callTool: async () => { called++; return { ok: true, data: {} }; } });
  assert.equal(await M.handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, h), null);
  assert.equal(await M.handleRpc({ jsonrpc: "2.0", method: "tools/call", params: { name: "get_current_theme" } }, h), null);
  const pong = await M.handleRpc({ jsonrpc: "2.0", id: 9, method: "ping" }, h);
  assert.equal(pong.id, 9); assert.equal(typeof pong.result, "object"); assert.equal(Object.keys(pong.result).length, 0, "ping result is empty object");
  assert.equal(called, 0, "a notification never executes a tool");
});
test("tools/list advertises ten tools with closed object schemas and hints", async () => {
  const r = await M.handleRpc(call("tools/list", {}), handler());
  assert.equal(r.result.tools.length, 10);
  const names = r.result.tools.map(t => t.name);
  assert.deepEqual(JSON.parse(JSON.stringify(names)), ["get_current_theme", "list_themes", "get_theme", "check_contrast", "create_custom_theme", "update_custom_theme", "delete_custom_theme", "apply_theme", "restore_theme_revision", "restore_previous_theme"]);
  for (const t of r.result.tools) {
    assert.equal(t.inputSchema.type, "object"); assert.equal(t.inputSchema.additionalProperties, false); assert.ok(t.description.length > 20); assert.equal(typeof t.annotations.readOnlyHint, "boolean"); assert.equal(t.annotations.openWorldHint, false);
  }
  const by = n => r.result.tools.find(t => t.name === n);
  for (const n of ["get_current_theme", "list_themes", "get_theme", "check_contrast"]) assert.equal(by(n).annotations.readOnlyHint, true);
  for (const n of ["create_custom_theme", "update_custom_theme", "apply_theme", "restore_theme_revision", "restore_previous_theme"]) assert.equal(by(n).annotations.readOnlyHint, false);
  assert.equal(by("delete_custom_theme").annotations.destructiveHint, true);
  assert.equal(by("get_theme").inputSchema.required.join(","), "id");
  assert.equal(by("check_contrast").inputSchema.required.join(","), "light,dark");
  assert.equal(by("create_custom_theme").inputSchema.required.join(","), "name,light,dark");
  assert.equal(by("delete_custom_theme").inputSchema.required.join(","), "id,expectedRevision");
  const palette = by("create_custom_theme").inputSchema.properties.light;
  assert.equal(palette.additionalProperties, false);
  assert.equal(palette.required.length, 10); assert.equal(Object.keys(palette.properties).length, 16);
  assert.equal(palette.properties.select.pattern, "^#[0-9A-F]{6}([0-9A-F]{2})?$");
  assert.equal(palette.properties.accent.pattern, "^#[0-9A-F]{6}$");
  assert.equal(palette.properties.onAccent.pattern, "^#[0-9A-F]{6}$");
  assert.ok(palette.properties.foreground.description.length > 5);
});
test("tools/call forwards validated arguments and returns JSON text content", async () => {
  const seen = [];
  const h = handler({ callTool: async (name, args) => { seen.push([name, args]); return { ok: true, data: { echoed: args, 世界: "你好" } }; } });
  const args = { id: "gao-dui-bi", scheme: "dark" };
  const r = await M.handleRpc(call("tools/call", { name: "apply_theme", arguments: args }), h);
  assert.equal(seen.length, 1); assert.equal(seen[0][0], "apply_theme"); assert.deepEqual(JSON.parse(JSON.stringify(seen[0][1])), args);
  assert.equal(r.result.isError, undefined); assert.equal(r.result.content.length, 1); assert.equal(r.result.content[0].type, "text");
  const payload = JSON.parse(r.result.content[0].text); assert.equal(payload.世界, "你好"); assert.equal(payload.echoed.id, "gao-dui-bi");
  const noArgs = await M.handleRpc(call("tools/call", { name: "get_current_theme" }), h); assert.equal(noArgs.result.isError, undefined); assert.equal(JSON.stringify(seen[1][1]), "{}");
});
test("tool failures are MCP tool results with isError and a stable error payload", async () => {
  const error = { code: "CONTRAST_FAILED", message: "太淡", details: { blockingFailed: 4 } };
  const r = await M.handleRpc(call("tools/call", { name: "create_custom_theme", arguments: {} }), handler({ callTool: async () => ({ ok: false, error }) }));
  assert.equal(r.result.isError, true); assert.equal(JSON.parse(r.result.content[0].text).error.code, "CONTRAST_FAILED"); assert.equal(JSON.parse(r.result.content[0].text).error.details.blockingFailed, 4);
});
test("unknown tools and malformed tools/call params are invalid params", async () => {
  let called = false; const h = handler({ callTool: async () => { called = true; return { ok: true, data: {} }; } });
  for (const params of [{ name: "run_shell", arguments: {} }, { name: "toString" }, {}, { name: "get_theme", arguments: [] }, { name: "get_theme", arguments: "x" }, { name: "get_theme", arguments: null }]) {
    const r = await M.handleRpc(call("tools/call", params), h); assert.equal(r.error.code, -32602, JSON.stringify(params));
  }
  assert.equal(called, false);
  const unknown = await M.handleRpc(call("resources/list", {}), h); assert.equal(unknown.error.code, -32601);
});
test("malformed JSON-RPC requests fail without throwing", async () => {
  for (const bad of [null, 3, "x", [], {}, { jsonrpc: "1.0", id: 1, method: "ping" }, { jsonrpc: "2.0", id: 1, method: 3 }, { jsonrpc: "2.0", id: {}, method: "ping" }]) {
    const r = await M.handleRpc(bad, handler()); assert.equal(r.jsonrpc, "2.0"); assert.equal(r.error.code, -32600); assert.equal(r.id, null);
  }
  const boolId = await M.handleRpc({ jsonrpc: "2.0", id: true, method: "ping" }, handler()); assert.equal(boolId.error.code, -32600);
});
test("unexpected handler exceptions become a sanitized internal error", async () => {
  let secret = "do-not-leak";
  const r = await M.handleRpc(call("tools/call", { name: "get_current_theme" }), handler({ callTool: async () => { throw new Error(secret); } }));
  assert.equal(r.error.code, -32603); assert.equal(r.error.message, "Internal error"); assert.equal(JSON.stringify(r).includes(secret), false);
  const bad = await M.handleRpc(call("tools/call", { name: "get_current_theme" }), handler({ callTool: async () => ({ ok: false }) }));
  assert.equal(bad.error.code, -32603);
});
let passed = 0; const failed = [];
for (const [name, fn] of tests) { try { await fn(); passed++; console.log("PASS " + name); } catch (err) { failed.push([name, err]); console.log("FAIL " + name + "\n  " + String(err.stack || err).slice(0, 900)); } }
console.log("\n" + passed + "/" + tests.length + " passed");
if (failed.length) process.exitCode = 1;
