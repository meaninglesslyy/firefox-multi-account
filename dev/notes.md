# 开发中途记录

## 2026-12-30

### 调研

- 检索到 AnMe、SessionDeck、Seshift、BoxBox、SwitchCookies、Mozilla Multi-Account Containers。
- 确认纯油猴脚本无法实现多标签同时登录：Cookie 全局共享，`GM_cookie` 没有容器能力。
- 决定用 Firefox `contextualIdentities` 容器；产品形态为扩展 + 网页悬浮面板。
- 详细对比见 `docs/research.md`。

### 实现

- 项目目录：`F:\AI\firefox-multi-account`。
- 源码在 `extension/`，开发记录与集成测试产物在 `dev/`。
- 完成 manifest、后台、弹窗、内容脚本、图标、打包脚本、测试脚本、README。
- 扩展名：多号容器；内部 ID：`duohao-container@local.dev`；版本 0.1.0。

### 遇到的问题

1. **npm 官方源连接被重置**
   - `npx web-ext` 与 `npm install` 多次 `ECONNRESET`。
   - 解决：改用 `registry.npmmirror.com` 安装 `web-ext@8` 到 `.tools/`。

2. **`web-ext lint` 报 `UNSAFE_VAR_ASSIGNMENT`**
   - 原因：`shadow.innerHTML` 中插值了 CSS 常量。
   - 解决：`<style>` 用 `textContent` 设置，静态壳单独插入；lint 变为 0 warning。

3. **独立管理页上下文错误**
   - `popup.html?tabId=...` 作为标签页打开时，`sender.tab` 是 `moz-extension://` 页面。
   - 解决：`resolveTab()` 优先使用 `message.contextTabId`，再回退 `sender.tab`。

4. **web-ext 启动参数被 shell 拆分**
   - `--firefox C:\Program Files\Mozilla Firefox\firefox.exe` 在 `shell: true` 下被拆成多个参数，报 “This command does not take any arguments”。
   - 解决：直接 `spawn(process.execPath, [web-ext.js, ...args], {shell:false})`。
   - `--args=--headless` 仍被 web-ext 8 拒绝，因此集成测试使用可见的临时 Firefox 窗口；测试结束自动关闭。

5. **`repairProfile` 测试返回状态依赖活动标签页**
   - 集成测试直接调用后台函数，没有真实消息上下文。
   - 解决：测试改为从 `readProfiles()` 读取修复后的 `cookieStoreId`，不依赖响应里的 `state`。

### 验证结果

- `node scripts/test-core.js`：30 项断言通过。
- `web-ext lint`：0 errors / 0 notices / 0 warnings。
- `node scripts/integration-test.js`（Firefox 162.0.2）：13 项 PASS。
  - 两个账号不同 `cookieStoreId`
  - 容器 A/B 分别读到自己的 Cookie
  - 两个标签页使用不同 Cookie 存储
  - 状态列表与当前容器识别
  - 重命名成功
  - 修复后的新容器为空（符合预期）
  - 删除账号后 Cookie 被清除
  - 清理完成

测试结果保存在 `dev/integration/last-result.json`。

### 待办 / 想法

- 右键菜单、快捷键、元数据导入导出。
- 完整 PSL，替换当前近似 eTLD+1。
- 悬浮球位置记忆。
- 图标 / 颜色自定义面板。
- 可选：Manifest V3 迁移。
- 可选：做一个真正的油猴版（快照切换）作为补充，但必须明确标注不能同时在线。
