# 多号容器（Duohao Container）

给 Firefox 用的多账号容器扩展：**同一个网站的不同账号，各自拥有独立 Cookie，可在不同标签页同时在线。**

例如：

- Gmail 工作号、私人号各自登录，互不挤掉；
- 同一个后台系统登录运营号、测试号；
- 同一个论坛同时挂主号和马甲。

每个账号会被绑定到一个 Firefox 容器（contextual identity）。容器之间的 Cookie、localStorage 等站点存储由 Firefox 原生隔离，扩展不读取、不复制、不保存任何 Cookie 值。

---

## 先说结论：为什么不是油猴脚本

纯 Tampermonkey / ScriptCat 脚本**无法真正实现“多个标签页同时登录不同账号”**：

1. 油猴脚本运行在页面里，同一浏览器的 Cookie 是共享的。脚本把 Cookie 改成账号 B，账号 A 的标签页也会一起变成 B。
2. 油猴的 `GM_cookie` 只能操作当前 Cookie 存储，拿不到 `cookieStoreId`，也不能创建 Firefox 容器或指定某个标签页使用哪个容器。
3. 因此油猴方案只能做“快照切换”：保存 A 的 Cookie → 换成 B 的 Cookie → 刷新页面。任意时刻只有一个账号在线，做到“同时”是不可能的。

要做到真正的并行隔离，必须使用 WebExtension + Firefox 容器 API。本项目因此是一个 **Firefox 扩展**，但提供了类似油猴的网页内悬浮面板，使用体验接近脚本。

> 如果你只需要“一键切换账号”、不要求同时在线，推荐直接用开源油猴脚本 [AnMe](https://github.com/Zhu-junwei/AnMe)。

---

## 功能

- 为当前网站创建多个账号，每个账号自动获得一个独立容器；
- 不同账号在不同标签页同时登录，Cookie 互不共享；
- 工具栏弹窗管理账号：创建、改名、删除、修复；
- 网页右下角悬浮「多」按钮，快速打开账号列表；
- 自动识别当前标签页属于哪个账号，并显示「当前」标记；
- 打开账号时优先复用该容器里已存在的同站点标签页，避免标签页爆炸；
- 容器被用户在 Firefox 中误删后，可一键重建（会得到空容器，需要重新登录）；
- 独立的设置页：悬浮面板开关、数据备份、版本与隐私说明；
- 账号元数据导入 / 导出（本扩展专用 JSON 格式），可在同一安装内复用容器并保留登录；
- 全部账号元数据只保存在本机 `storage.local`；
- 中文界面，自动适配浅色 / 深色主题。

## 界面说明

工具栏弹窗包含：

- 当前站点与账号数量；
- 账号列表（颜色圆点、当前标记、容器丢失提示）；
- 新建账号表单（名称 + 容器颜色）；
- 齿轮按钮进入设置页：悬浮面板开关、导出 / 导入账号备份、关于。

网页内是一个可折叠的悬浮球，点开后是账号列表与「新建 / 管理」入口。

---

## 安装

### 方式一：临时加载（开发 / 自用试用）

1. 打开 Firefox，地址栏输入 `about:debugging#/runtime/this-firefox`；
2. 点击「临时载入附加组件…」；
3. 选择本项目的 `extension/manifest.json`；
4. 工具栏出现紫色「多」图标即安装成功。

注意：临时附加组件在 **Firefox 重启后会消失**，需要重新加载。适合开发调试。

### 方式二：打包后签名安装（长期使用）

```bash
python scripts/build.py
```

会在 `dist/` 生成：

- `multi-account-container-0.2.0.zip`（提交签名用）
- `multi-account-container-0.2.0.xpi`
- `multi-account-container.xpi`（稳定文件名）

正式安装需要签名：

1. 在 [Mozilla Add-ons Developer Hub](https://addons.mozilla.org/developers/) 注册开发者账号；
2. 提交 `dist/multi-account-container-0.2.0.zip`，选择 **self-distribution / unlisted**；
3. 签名完成后下载 `.xpi`，在 Firefox 中打开安装。

Firefox 正式版默认只安装已签名扩展。Developer Edition / Nightly 可通过 `xpinstall.signatures.required=false` 加载未签名包，但不建议日常这样使用。

---

## 使用

1. 打开要登录的网站（必须是 `http://` 或 `https://` 页面）；
2. 点击工具栏的「多」图标；
3. 点击「＋ 新建账号」，输入名称（例如“工作号”），选一个颜色；
4. 点击「创建并打开」，扩展会新建一个该颜色的容器标签页并打开当前网址；
5. 在这个标签页里正常登录账号 A；
6. 再点「多」→ 新建账号，创建账号 B，在另一个容器标签页登录账号 B；
7. 之后从弹窗或网页右下角悬浮面板点击账号，即可跳到对应容器标签页；没有已打开标签页时会新建。

小技巧：

- 标签页顶部的彩色线条就是容器颜色，可以和账号颜色对应；
- 不要给同一个网站设置「始终在某个容器中打开」，否则新链接可能总被送进同一个账号；
- 删除账号会同时删除它的容器，**该账号的全部站点数据（含 Cookie）会被永久清除**，无法恢复；
- 如果看到「容器丢失」，说明容器在 Firefox 设置里被删了。点「修复」会创建新的空容器，需要重新登录。

---

## 权限与隐私

| 权限 | 用途 |
| --- | --- |
| `contextualIdentities` | 创建、改名、删除 Firefox 容器 |
| `cookies` | Firefox 要求 `tabs.create({ cookieStoreId })` 必须拥有此权限；**代码不会调用 `browser.cookies` 读写任何 Cookie** |
| `storage` | 只保存账号名称、颜色、站点、容器 ID 等元数据 |
| `tabs` | 查找同一容器的已有标签页、切换窗口 |
| `http://*/*`、`https://*/*`（content script） | 在网页内显示悬浮面板，不读取页面内容 |

其他隐私设计：

- 不会发起任何网络请求；
- 不上传账号、URL、Cookie；
- 不包含统计、遥测、广告；
- manifest 中声明 `data_collection_permissions.required = ["none"]`；
- 悬浮面板使用 Shadow DOM 隔离样式，避免和网站 CSS 互相污染。

---

## 已知限制

- **仅 Firefox 桌面版**；Firefox 容器在隐私窗口中不可用，请使用普通窗口。
- 容器隔离的是 Cookie / 站点存储，**不隔离 IP、浏览器指纹、密码管理器自动填充**。
- 不复制已有登录状态：新账号需要在其容器里重新登录一次；本扩展不读取或导出 Cookie。
- 站点归并采用“近似 eTLD+1”规则（内置常见多段后缀，如 `com.cn`、`co.uk`），不是完整 Public Suffix List。极少数域名可能归并错误。
- 删除账号不可恢复；导入 / 导出只包含账号元数据，不包含 Cookie，也没有云同步。
- 某些网站的跨域登录、OAuth 弹窗或第三方支付流程可能对容器敏感；如遇异常，先在对应容器标签页内完成登录再跳转。
- 本项目与 Mozilla 官方 Multi-Account Containers 无隶属关系，也不共享代码。

---

## 项目结构

```text
firefox-multi-account/
├─ extension/                 # 可直接加载的扩展源码
│  ├─ manifest.json
│  ├─ shared.js               # 站点归一化、颜色等共享工具
│  ├─ background.js           # 容器与账号后台逻辑
│  ├─ popup/                  # 工具栏弹窗
│  ├─ content/panel.js        # 网页内悬浮面板
│  └─ icons/
├─ scripts/
│  ├─ build.py                # 打包 zip / xpi
│  ├─ generate_icons.py       # 生成图标
│  ├─ test-core.js            # 核心纯函数测试
│  ├─ test-popup-ui.js        # 设置页与备份 UI 的 DOM 测试
│  └─ integration-test.js     # 真实 Firefox 集成测试
├─ docs/
│  ├─ research.md             # 相似开源项目调研与选型
│  └─ design.md               # 架构、数据模型、消息协议
├─ dev/                       # 开发中途文件、测试产物
│  ├─ notes.md
│  ├─ ui-preview.html         # 弹窗静态预览
│  └─ integration/            # 集成测试临时副本与结果
├─ .tools/                    # 本地 web-ext 依赖（测试用，可删除）
├─ dist/                      # 构建产物
├─ README.md
└─ LICENSE
```

---

## 开发与测试

### 环境

- Firefox 115+
- Node.js 18+
- Python 3.10+（Pillow，用于图标；打包只用标准库）

### 命令

```bash
# 生成图标
python scripts/generate_icons.py

# 纯函数测试（30 项断言）
node scripts/test-core.js

# 弹窗设置页 / 备份 UI 测试
npm install --no-save --prefix .tools jsdom
node scripts/test-popup-ui.js

# Mozilla 官方 lint
npm install --no-save --prefix .tools web-ext@8 jsdom
./.tools/node_modules/.bin/web-ext lint --source-dir extension

# 真实 Firefox 集成测试（会启动一个临时 Firefox，自动清理测试容器）
node scripts/integration-test.js

# 打包
python scripts/build.py
```

### 已通过的验证

- `web-ext lint`：0 errors / 0 notices / 0 warnings；
- `test-core.js`：30 项断言通过；
- `test-popup-ui.js`：设置按钮、悬浮面板开关、导出下载、导入预览与确认全部通过；
- `integration-test.js`：在 Firefox 162 中真实创建容器、写入 Cookie、打开双容器标签页，26 项断言全部通过（详见 `dev/integration/last-result.json`）。

集成测试覆盖：

- 两个账号获得不同 `cookieStoreId`；
- 容器 A / B 各自读到自己的 Cookie；
- 两个标签页使用不同 Cookie 存储；
- 状态列表与当前容器识别正确；
- 改名、容器丢失修复、删除账号后 Cookie 清除；
- 导出备份不包含 Cookie 值；
- 同一安装导入复用容器并保留登录 Cookie；
- 重复导入跳过已有账号；不同安装导入创建空容器；
- 测试结束自动清理容器与标签页。

---

## 相似开源项目

| 项目 | 形态 | 实现方式 | 能否真正同时在线 | 许可证 |
| --- | --- | --- | --- | --- |
| [Firefox Multi-Account Containers](https://github.com/mozilla/multi-account-containers) | 官方扩展 | 容器 | 是 | MPL-2.0 |
| [SessionDeck](https://github.com/osamucadev/session-deck-firefox) | 扩展 | 容器 | 是 | MIT |
| [Seshift](https://github.com/MHDLabs/seshift) | 扩展 | 容器 | 是 | GPL-3.0 |
| [BoxBox](https://github.com/oxcl/boxbox) | 扩展 | 容器 / 标签组 | 是（Firefox） | GPL-3.0 |
| [AnMe](https://github.com/Zhu-junwei/AnMe) | 扩展 + 油猴 | Cookie / LS / SS 快照 | 否（快照切换） | MIT |
| [SwitchCookies](https://github.com/clionertr/SwitchCookies) | 扩展 | Cookie / localStorage / IndexedDB 快照 | 否 | Apache-2.0 |
| 小号切换器（Greasy Fork） | 油猴 | Cookie + localStorage 快照 | 否 | 未核验 |

完整对比、技术事实与选型理由见 [`docs/research.md`](docs/research.md)。

本项目没有复制上述项目的代码，界面与后台逻辑为独立实现；仅在产品思路和技术路线上参考了它们。

---

## License

MIT，见 [LICENSE](LICENSE)。
