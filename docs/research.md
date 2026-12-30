# 相似开源项目调研与选型

调研日期：2026-12-30

## 1. 需求拆解

原始需求有两层，第二层是硬约束：

1. 保存同一个网站的不同 Cookie / 登录状态；
2. **在同一个网站打开多个标签页，同时登录不同账号**。

第 1 层可以用“Cookie 快照”实现；第 2 层不能，因为浏览器同一时刻只有一个共享 Cookie 罐。必须让不同标签页使用不同的 Cookie 存储。

## 2. 关键技术事实

### 2.1 Firefox 容器的隔离机制

Firefox 的 contextual identity（容器）为每个身份分配独立的 Cookie 存储，标签页通过 `cookieStoreId` 关联到某个存储。不同 `cookieStoreId` 的标签页可以同时持有同一网站的不同登录态。

MDN 对 `contextualIdentities` 的说明：

> Internally, each identity gets a cookie store that is not shared with other tabs. This cookie store is identified by the `cookieStoreId` in this and other APIs.

创建容器标签页：

```js
browser.tabs.create({
  url: "https://example.com/",
  cookieStoreId: container.cookieStoreId,
});
```

Firefox 要求扩展拥有 `"cookies"` 权限才能使用 `tabs.create` 的 `cookieStoreId` 参数。这也是本项目声明该权限的唯一原因；代码本身不调用 `browser.cookies`。

### 2.2 为什么油猴脚本做不到

Tampermonkey / ScriptCat 的用户脚本运行在页面上下文或脚本沙箱中：

- 没有 `browser.contextualIdentities`，不能创建容器；
- 不能给新标签页指定 `cookieStoreId`；
- `GM_cookie` 无论怎么封装，操作的都是当前标签页所属的 Cookie 存储；
- 修改 Cookie 是全局生效的：把 A 改成 B 后，A 的标签页刷新也会变成 B。

所以油猴脚本最多只能“保存快照 → 切换快照 → 刷新”，无法让两个账号同时在线。即便脚本能在容器标签页之间搬运 Cookie，它也无法凭空创建新的隔离存储。

### 2.3 结论

**真正的多标签同时登录 = Firefox 容器能力 = WebExtension。** 这是浏览器能力边界，不是实现难度问题。

## 3. 相似项目

### 3.1 Firefox Multi-Account Containers（官方）

- 仓库：<https://github.com/mozilla/multi-account-containers>
- 形态：Firefox 扩展
- 隔离方式：容器
- 许可证：MPL-2.0
- 约 3.2k stars

Mozilla 官方维护。可以手动创建彩色容器，在不同容器里登录同一网站的不同账号；支持站点分配、容器同步、VPN 集成等。功能最完整，但偏“通用容器管理”，没有“为当前站点建一个账号档案并一键打开”的轻量工作流。

### 3.2 SessionDeck

- 仓库：<https://github.com/osamucadev/session-deck-firefox>
- 形态：Firefox 扩展（v0.2.0，已上架 AMO）
- 隔离方式：每个 session 自动创建一个容器
- 许可证：MIT

产品形态与本项目最接近：为某个 URL 创建命名 session，自动建容器，之后从弹窗打开；支持重命名、删除、恢复、排序。是本次调研中**最直接的可替代开源项目**。

### 3.3 Seshift

- 仓库：<https://github.com/MHDLabs/seshift>
- 形态：Firefox 扩展（v1.0.0）
- 隔离方式：每个账号档案一个全新容器
- 许可证：GPL-3.0

按站点（registrable domain + Public Suffix List）管理账号档案，支持新建、搜索、改名、改颜色、恢复被删容器；明确不读取、不导出 Cookie。工程完整度高，架构文档齐全。

### 3.4 BoxBox

- 仓库：<https://github.com/oxcl/boxbox>
- 形态：Chrome / Firefox / Helium 扩展
- 隔离方式：Firefox 容器，Chrome 标签组
- 许可证：GPL-3.0

“每个标签页一个盒子”的多账号管理器，还支持每个盒子独立代理。跨浏览器是优势；Firefox 侧本质仍是容器。

### 3.5 AnMe

- 仓库：<https://github.com/Zhu-junwei/AnMe>
- 形态：Firefox / Edge / Chrome 扩展 + Tampermonkey / ScriptCat 用户脚本
- 隔离方式：Cookie、localStorage、sessionStorage 快照
- 许可证：MIT
- 约 37 stars

功能最完整的**油猴系**多账号切换器：悬浮面板、跨站管理、导入导出、WebDAV 备份、多语言。它保存“当前登录状态”为一个快照，切换时整体替换。

局限正是第 2 节所述：快照是全局的，无法让两个标签页同时保持不同账号。它适合“轮流切换”，不适合“同时在线”。

### 3.6 SwitchCookies

- 仓库：<https://github.com/clionertr/SwitchCookies>
- 形态：浏览器扩展
- 隔离方式：Cookie、localStorage、IndexedDB 快照
- 许可证：Apache-2.0
- 约 26 stars

把 Cookie、localStorage、IndexedDB 一起搬迁，覆盖比只处理 Cookie 更全面；右键菜单切换、自动刷新。仍然是快照式切换，非并行隔离。

### 3.7 小号切换器 / Cookies切换（Greasy Fork）

- 形态：Tampermonkey 用户脚本
- 隔离方式：Cookie + localStorage 快照
- 许可证：未逐一核验

这类脚本数量不少，交互大同小异：按域名保存多个账号快照，点击后清空并恢复，再刷新页面。同样无法并行。

## 4. 对比总结

| 项目 | 形态 | 隔离方式 | 同时在线 | 中文 | 读取 Cookie | 许可证 |
| --- | --- | --- | --- | --- | --- | --- |
| Mozilla Multi-Account Containers | 扩展 | 容器 | 是 | 部分 | 否 | MPL-2.0 |
| SessionDeck | 扩展 | 容器 | 是 | 否 | 否 | MIT |
| Seshift | 扩展 | 容器 | 是 | 否 | 否 | GPL-3.0 |
| BoxBox | 扩展 | 容器/标签组 | 是 | 否 | 否 | GPL-3.0 |
| AnMe | 扩展 + 油猴 | 快照 | **否** | 是 | 是 | MIT |
| SwitchCookies | 扩展 | 快照 | **否** | 是 | 是 | Apache-2.0 |
| 小号切换器 | 油猴 | 快照 | **否** | 是 | 是 | 未核验 |

## 5. 选型决定

### 5.1 采用容器方案

只有容器方案满足“同时在线”。因此本项目基于 `contextualIdentities` + `tabs.create({ cookieStoreId })` 实现。

### 5.2 不直接 fork 现有项目

- Mozilla 官方项目功能全但偏重，且是通用容器管理，不是“当前站点账号档案”工作流；
- SessionDeck / Seshift 产品方向接近，但界面为英文，且我们希望做一个**更小、可审计、无 Cookie 读取、中文界面**的实现；
- AnMe / SwitchCookies 是快照方案，不满足硬约束。

本项目为独立实现，没有复制上述项目代码。产品思路（账号档案 → 容器 → 标签页）属于通用模式，参考资料已在 README 与本文件中标注。

### 5.3 保留“油猴式”交互

虽然底层必须是扩展，但增加了网页右下角悬浮「多」按钮和账号面板，降低打开工具栏弹窗的频率，接近用户脚本的使用习惯。

## 6. 如果坚持油猴脚本

建议直接使用：

- [AnMe](https://github.com/Zhu-junwei/AnMe)：功能最全，支持 Cookie / localStorage / sessionStorage、导入导出、WebDAV；
- [SwitchCookies](https://github.com/clionertr/SwitchCookies)：额外处理 IndexedDB；
- Greasy Fork 上的“小号切换器”“Cookies切换”等。

接受它的边界：任意时刻只有一个账号在线；切换会让同站所有标签页一起变化，需要刷新。

## 7. 参考资料

- MDN `contextualIdentities`：<https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/contextualIdentities>
- MDN `tabs.create`（`cookieStoreId` 需要 `cookies` 权限）：<https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/create>
- Firefox 容器使用说明：<https://support.mozilla.org/kb/containers>
- 各项目 GitHub 仓库与许可证信息（通过 GitHub API 核对，2026-12-30）。
