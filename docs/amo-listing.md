# 多号容器 · Firefox Add-ons 上架文案

> 上架前请替换文中的 `[GitHub 仓库地址]`，并按实际截图补充商店图片。

## 商店字段

- **名称**：多号容器
- **摘要（≤250 字符）**：

  用 Firefox 容器隔离同一网站的不同账号：每个账号拥有独立 Cookie，可在多个标签页同时登录、互不挤掉。支持一键新建、快速切换、网页悬浮面板，数据仅保存在本机。

- **分类**：标签页（Tabs）
- **标签**：firefox containers、multi-account、account switcher、cookies、tabs、privacy、多账号、容器
- **许可证**：MIT
- **源码**：[GitHub 仓库地址]

---

## 详细描述（中文，可直接粘贴）

多号容器利用 Firefox 原生容器（Container）为同一网站的每个账号创建独立 Cookie 存储，让工作号、私人号、测试号可以在不同标签页同时在线，不再反复退出登录。

【主要功能】

• 一键新建账号：为当前网站创建账号，并自动打开独立容器标签页
• 真正同时在线：不同账号的 Cookie、localStorage 等站点数据由 Firefox 容器隔离
• 快速切换：从工具栏弹窗或网页右下角悬浮面板打开对应账号
• 当前账号识别：自动标记当前标签页正在使用哪个账号
• 标签页复用：同一容器已有该网站标签页时直接切过去，避免重复开标签
• 账号管理：重命名、删除、修复被误删的容器
• 悬浮面板只在当前网站已有账号时出现，不干扰普通浏览
• 中文界面，自动适配浅色 / 深色主题

【适用场景】

• 同一邮箱、后台系统、论坛的工作号与私人号
• 运营号、测试号、客户号并行
• 需要长期保持多个登录态的开发与调试
• 希望把不同网络身份的数据隔离开的日常浏览

【使用说明】

1. 打开目标网站，点击工具栏的「多」图标
2. 点击「新建账号」，输入名称并选择颜色
3. 扩展会创建对应颜色的容器标签页并打开当前网址
4. 在该标签页正常登录账号
5. 重复以上步骤创建其他账号；之后从弹窗或网页悬浮面板点击账号即可切换

【隐私与权限】

• 不读取、不导出、不上传任何 Cookie
• 不发起网络请求，不含统计、遥测或广告
• 账号名称、颜色、站点、容器 ID 等元数据仅保存在本机
• 需要 cookies 权限，仅因为 Firefox 要求 tabs.create({ cookieStoreId }) 必须拥有该权限；扩展代码不会调用 Cookie 读写 API
• 内容脚本只在网页中追加一个隔离的悬浮面板，不读取页面内容

【注意事项】

• 仅支持 Firefox 桌面版；容器在隐私窗口中不可用
• 容器隔离 Cookie 与站点存储，但不隔离 IP、浏览器指纹或密码管理器自动填充
• 删除账号会删除其容器及全部站点数据，无法恢复
• 新账号需要在其容器内重新登录；本扩展不会搬运已有登录状态
• 如果容器在 Firefox 中被手动删除，可使用「修复」重建一个空容器

【开源】

本项目采用 MIT 许可证，源码：[GitHub 仓库地址]

---

## 英文版摘要（可选）

Duohao Container isolates each account of the same website in its own Firefox Container, so you can stay signed in to work, personal, and test accounts in separate tabs at the same time. One-click account creation, quick switching, and an in-page panel. All data stays local.

## 英文版详细描述（可选）

Duohao Container uses native Firefox Containers to give every account its own cookie store. Keep multiple accounts of the same site signed in side by side — no more logging in and out.

FEATURES

• One-click account creation for the current site
• True isolation: cookies and site storage are separated by Firefox Containers
• Quick switching from the toolbar popup or the in-page floating panel
• Highlights the account used by the current tab
• Reuses an existing tab in the same container
• Rename, delete, and repair missing containers
• The floating panel only appears when the current site already has accounts
• Chinese UI with light and dark themes

PRIVACY

• Does not read, export, or upload cookies
• No network requests, analytics, telemetry, or ads
• Account metadata stays in local browser storage
• The cookies permission is required by Firefox for tabs.create({ cookieStoreId }); the extension never calls cookie read/write APIs
• The content script only appends an isolated floating panel and does not read page content

NOTES

• Firefox desktop only; containers are unavailable in private windows
• Containers isolate cookies and site storage, not IP address, browser fingerprint, or password-manager autofill
• Deleting an account removes its container and all site data permanently
• New accounts must sign in inside their own container; existing sessions are not copied
• A container deleted outside the extension can be recreated as an empty container with “Repair”

LICENSE

MIT. Source: [GitHub 仓库地址]

---

## 审核备注（Reviewer notes）

This extension does not read or modify cookies.

- `contextualIdentities` is used to create, rename, and remove Firefox Containers.
- `cookies` is declared only because Firefox requires this permission for `browser.tabs.create({ cookieStoreId })`. The code never calls `browser.cookies.*`.
- `tabs` is used to find an existing tab in the same container and switch to it.
- `storage` stores only account metadata (name, site key, color, container ID).
- The content script appends a Shadow DOM panel on http/https pages. It does not read page content, send network requests, or inject remote code.
- No remote code, no eval, no analytics, no telemetry.

Manual test:

1. Open any http/https site (e.g. https://example.com).
2. Click the toolbar icon, create account “A”, then create account “B”.
3. Confirm two tabs open with different container colors and different `cookieStoreId` values.
4. Sign in to different accounts in each tab and verify they do not overwrite each other.
5. Rename and delete the test accounts; deleting removes the corresponding containers.

---

## 隐私政策（可放入描述或独立页面）

多号容器不收集、不存储、不传输任何个人数据。扩展不会读取、导出或上传 Cookie，也不会发起任何网络请求。账号名称、站点、颜色、容器 ID 等元数据仅保存在用户本机的 Firefox 存储中。扩展不包含分析、遥测、广告或远程代码。删除账号会删除对应容器及其站点数据；卸载扩展会删除本地账号元数据。Firefox 容器内的 Cookie 与站点数据由 Firefox 和用户自行管理。

---

## 上架前检查清单

- [ ] 将 `[GitHub 仓库地址]` 替换为真实公开仓库（如不开源可删除相关段落）
- [ ] 准备 1～5 张截图：弹窗、两个容器同时登录、网页悬浮面板、深色模式
- [ ] 确认图标为 128×128 PNG（项目已提供 `extension/icons/icon-128.png`）
- [ ] 上传 `dist/multi-account-container-0.1.0.zip`
- [ ] 在 AMO 后台填写摘要、详细描述、分类、标签
- [ ] 确认 manifest 中 `data_collection_permissions.required = ["none"]`
- [ ] 检查版本号与 CHANGELOG 一致（当前 0.1.0）
- [ ] 用临时加载再走一遍“新建两个账号 → 同时登录 → 删除”流程
