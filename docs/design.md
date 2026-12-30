# 设计说明

## 1. 总体架构

```text
┌──────────────────────┐        runtime.sendMessage        ┌────────────────────┐
│ Toolbar popup        │ ───────────────────────────────▶ │ background page    │
│ popup/popup.js       │ ◀─────────────────────────────── │ background.js      │
└──────────────────────┘             state / result          └─────────┬──────────┘
                                                                       │
┌──────────────────────┐        runtime.sendMessage                  │
│ Content script       │ ───────────────────────────────▶            │
│ content/panel.js     │ ◀───────────────────────────────            │
└──────────────────────┘              refresh                         │
                                                                       │
                                          contextualIdentities.create  │
                                          tabs.create({cookieStoreId}) ─┘
                                                                       │
                                                              ┌────────▼────────┐
                                                              │ Firefox 容器     │
                                                              │ 独立 Cookie 存储 │
                                                              └─────────────────┘
```

- **background**：唯一持有容器与标签页操作权限的逻辑层；
- **popup**：工具栏弹窗，完整管理界面；
- **content script**：只负责渲染悬浮面板和转发用户操作，不直接操作容器；
- **storage.local**：仅保存账号元数据，不保存 Cookie。

## 2. 数据模型

存储键：

- `mac.profiles.v1`
- `mac.settings.v1`

账号档案：

```json
{
  "id": "0b0e7c9e-6d7f-4f5a-9f6b-2f6d0c1a9e11",
  "name": "工作号",
  "siteKey": "example.com",
  "color": "blue",
  "icon": "fingerprint",
  "cookieStoreId": "firefox-container-12",
  "startUrl": "https://example.com/dashboard",
  "createdAt": 1767139200000,
  "lastOpenedAt": 1767139300000
}
```

- `siteKey`：站点归并键，用于列出同一站点的账号；
- `cookieStoreId`：Firefox 容器的存储标识，是隔离的核心；
- `startUrl`：创建时的页面，作为从其他页面打开时的回退地址；
- `lastOpenedAt`：预留字段，当前 UI 按 `createdAt` 排序。

设置：

```json
{ "panelEnabled": true }
```

## 3. 站点归并（siteKey）

`shared.js` 中的 `siteKeyFromUrl()`：

1. 仅接受 `http:` / `https:`；
2. hostname 转小写、去掉末尾点；
3. 去掉开头的 `www.`；
4. `localhost`、IPv4、IPv6 原样返回；
5. 其余域名取近似 eTLD+1：
   - 普通域名取最后两段（`mail.google.com` → `google.com`）；
   - 命中内置多段后缀表时取最后三段（`a.example.com.cn` → `example.com.cn`）。

内置后缀只覆盖常见项（`com.cn`、`co.uk`、`co.jp`、`com.au` 等），不是完整 PSL。这样做的原因是避免引入构建依赖；对绝大多数站点足够。后续可换成完整 Public Suffix List。

站点键只影响“哪些账号显示在一起”，不影响容器隔离本身。

## 4. 消息协议

所有消息返回 `{ ok, ... }`；失败返回 `{ ok:false, error, code? }`。

| type | 发送方 | 主要参数 | 作用 |
| --- | --- | --- | --- |
| `state` | popup / content | — | 返回当前站点、账号列表、当前容器、设置 |
| `createProfile` | popup / content | `name,color,icon,open` | 建容器、存档案、可选打开新标签页 |
| `openProfile` | popup / content | `profileId` | 激活同容器同站点标签页，或新建 |
| `renameProfile` | popup | `profileId,name` | 改档案名并同步容器名 |
| `deleteProfile` | popup | `profileId` | 删除容器并删除档案 |
| `repairProfile` | popup / content | `profileId` | 容器丢失时新建空容器 |
| `updateSettings` | popup | `panelEnabled` | 开关网页悬浮面板 |
| `openManager` | content | `forceTab` | 打开独立管理页 |

`contextTabId`：独立管理页（`popup.html?tabId=...`）会带上原始网页标签页 ID。后台解析上下文时**优先使用它**，因为扩展页面自身的 `sender.tab` 是 `moz-extension://` 页面，不能代表用户正在浏览的网站。

## 5. 关键流程

### 5.1 新建账号

```text
popup/content
  → createProfile(name, color)
  → ensureContainerApi()
  → contextualIdentities.create({ name, color, icon })
  → profile.cookieStoreId = identity.cookieStoreId
  → storage.local 保存档案
  → openProfileById()（open 未关闭时）
  → tabs.create({ url, cookieStoreId })
  → broadcastRefresh()
```

容器名格式：`多号·{账号名}@{siteKey}`，截断到 60 字符。

### 5.2 打开账号

1. 校验档案存在；
2. 校验 `cookieStoreId` 仍存在于容器列表；
3. 在当前站点上下文中，遍历所有标签页：
   - 同 `cookieStoreId` 且同 `siteKey` → `tabs.update` 激活，`windows.update` 聚焦；
   - 否则 `tabs.create({ url, cookieStoreId })`。
4. 更新 `lastOpenedAt`。

复用已有标签页可以避免每次点击都开出重复页面；如果用户想开同一账号的第二个标签页，直接在容器内手动开新标签即可。

### 5.3 删除账号

```text
deleteProfile
  → contextualIdentities.remove(cookieStoreId)
  → 从 storage 删除档案
```

删除容器会清除该容器内所有站点数据。UI 的“删除”需要点两次（3 秒内确认），降低误删风险。

### 5.4 修复容器

用户在 Firefox 设置里删除容器后，档案仍保留，但 `cookieStoreId` 已失效：

```text
repairProfile
  → contextualIdentities.create(...)
  → profile.cookieStoreId = 新容器 ID
  → 保存
```

新容器是空的，旧登录态无法恢复（Firefox 已删除）。UI 明确提示“需要重新登录”。

### 5.5 悬浮面板刷新

任何写操作完成后，后台向所有 http/https 标签页发送 `{ type: "refresh" }`。内容脚本重新请求 `state`：

- 有账号且 `panelEnabled` → 挂载 / 更新；
- 无账号或关闭开关 → 卸载。

## 6. UI 设计

### 6.1 工具栏弹窗

- 370px 宽，浅色 / 深色自适应；
- 账号行：颜色点、名称、当前/容器丢失标记、改名/删除；
- 删除二次确认；
- 新建表单内联展开，带 8 色选择；
- 底部开关悬浮面板、独立窗口入口；
- 错误通过 toast 或表单内联提示，不使用 `alert`（避免弹窗关闭）。

### 6.2 网页悬浮面板

- 固定右下角，48px 圆形「多」按钮 + 数量角标；
- 点击展开 304px 卡片；
- 使用 Shadow DOM + `all: initial` 隔离网站样式；
- 点击面板外部或 Esc 关闭；
- 支持内联新建、打开、修复、跳管理页；
- 只在当前站点已有账号时出现，避免干扰普通浏览。

## 7. 权限最小化

| 权限 | 是否必需 | 说明 |
| --- | --- | --- |
| `contextualIdentities` | 是 | 容器 CRUD |
| `cookies` | 是 | `tabs.create` 使用 `cookieStoreId` 的硬性要求；代码不调用 `browser.cookies` |
| `storage` | 是 | 元数据 |
| `tabs` | 是 | 读取标签页 URL / 容器、切换标签页 |
| content script `http/https` | 否（可去掉） | 悬浮面板；去掉后仅保留工具栏弹窗 |

没有 `<all_urls>` 主机权限，没有 `webRequest`，没有外部网络请求。

## 8. 安全与隐私

- 不读取页面 DOM（内容脚本只向 `documentElement` 追加一个 Shadow DOM 节点）；
- 不读取、复制、导出 Cookie；
- 不调用 `fetch` / `XMLHttpRequest`；
- 账号名做了控制字符清理与长度限制；
- 所有用户数据用 `textContent` 写入 DOM，不拼接 HTML；
- 内容脚本的 Shadow DOM 静态壳使用固定字符串，不插入用户数据；
- 页面无法直接向扩展发送消息（未声明 `externally_connectable`）；
- 数据仅保存在本机 Firefox profile 中，卸载扩展会删除 `storage.local`，但容器可能保留（取决于 Firefox 行为）。

## 9. 错误与边界

| 场景 | 行为 |
| --- | --- |
| 当前页不是 http/https | 禁用新建，提示“仅支持普通网页” |
| 隐私窗口 | 禁用容器操作，提示切换普通窗口 |
| 容器 API 不可用 | 提示检查 `privacy.userContext.enabled` |
| 容器被外部删除 | 列表显示“容器丢失”，提供修复 |
| 档案指向不存在的容器时打开 | 返回 `CONTAINER_MISSING`，不创建新容器 |
| 删除容器失败 | 保留档案，返回错误，不做半删除 |
| 原标签页已关闭（独立管理页） | 回退到当前活动标签页 |
| 扩展重载后旧内容脚本 | 消息失败时自行卸载悬浮面板 |

## 10. 测试策略

1. **纯函数测试**（Node）：站点归并、URL 校验、名称清理、颜色回退，30 项断言；
2. **官方 lint**：`web-ext lint`，0 errors / 0 warnings；
3. **真实 Firefox 集成测试**：
   - 临时 profile + 临时加载扩展；
   - 代码直接调用后台函数；
   - 真实创建容器、写入 Cookie、创建双容器标签页；
   - 断言 Cookie 隔离、状态、改名、修复、删除；
   - 通过本机 HTTP 服务回传结果；
   - 测试结束清理所有测试容器与标签页。

## 11. 后续可做

- 右键菜单：“用账号 X 打开当前页面”；
- 键盘快捷键；
- 导入 / 导出账号元数据（不含 Cookie）；
- 完整 Public Suffix List；
- 每个站点记住悬浮球位置；
- 容器颜色 / 图标选择器；
- 多语言（目前仅中文）；
- 迁移到 Manifest V3（Firefox 支持 event page）。
