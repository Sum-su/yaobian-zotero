# 窑变 AI‑MCP 自定义配色实现计划

设计依据：`docs/superpowers/specs/2026-12-30-ai-mcp-custom-themes-design.md`（已获用户批准）。

## 阶段 1：纯引擎与可失败测试

1. 写 `tests/custom-themes.test.mjs`：先以期望接口加载 `src/custom-themes.js`，覆盖格式、色值推导、WCAG 每类阻断门槛、提示项、主题库创建/更新/重名/上限/并发修订/回退/删除/应用历史/存档校验。
2. 实现 `src/custom-themes.js`，直至新测试全部通过。
3. 写 `tests/mcp.test.mjs`：覆盖 JSON-RPC/MCP 握手、版本协商、通知、工具清单、工具成功/失败、无效请求；实现 `src/mcp.js`。

## 阶段 2：接入插件

1. 在 bootstrap 中载入两个模块，加入主题库文件、串行写队列、工具实现和 MCP 锁；先写针对纯函数的集成测试（载入 bootstrap 并运行工具实现）。
2. 改家族菜单为可重建列表，设置下拉框动态包含自定义家族；写成功后仅必要时走现有 `applyFamily`。
3. 实现本机 HTTP 端点：POST、JSON、令牌、Origin/Host/大小校验，关闭/卸载撤销。协议处理只调用白名单工具。
4. 改 `src/prefs.xhtml` 与 `initPane/syncPane`：MCP 开关、地址、令牌复制/重置，自定义主题列表与删除确认。用假 DOM 测同步逻辑，再用真 Zotero DOM 核对。

## 阶段 3：验证、文档、交付

1. 运行 `node --check`、原 restore/high-contrast 回归、新核心/协议/集成测试；对失败用例先消除原因再重跑。
2. 版本 0.6.0 候选：manifest、build、updates.json 哈希；README、docs/internals.md、NOTICE/许可说明同步。
3. 在 Zotero 11 真机安装候选，用真实 HTTP 客户端和 Gecko DOM 验证握手、开关、鉴权、保存/应用/微调/回退/删除、内置回归；测试完恢复用户偏好并清理测试主题，退出 Zotero。
4. 强制重哈希 git index，本地提交；报告证据、限制并询问发布授权。未经授权不 push、不发 release、不对外回帖。
