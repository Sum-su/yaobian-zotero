/* Defaults for the 窑变 plugin. Zotero's own browser.theme.toolbar-theme is
 * deliberately NOT declared here -- it belongs to Zotero and already has a
 * default; we only ever write to it. */
pref("extensions.yaobian.family", "qing-ci");
pref("extensions.yaobian.wallpaper.enabled", false);
pref("extensions.yaobian.wallpaper.path", "");
pref("extensions.yaobian.wallpaper.opacity", 30);
// AI 配色（本机 MCP）：默认关闭；第一次在设置里开启时才生成随机令牌。
pref("extensions.yaobian.mcp.enabled", false);
pref("extensions.yaobian.mcp.token", "");
