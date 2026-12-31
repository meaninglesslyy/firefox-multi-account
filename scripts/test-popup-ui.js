"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM, VirtualConsole } = require(path.join(__dirname, "..", ".tools", "node_modules", "jsdom"));

const ROOT = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "extension", "popup", "popup.html"), "utf8");
const shared = fs.readFileSync(path.join(ROOT, "extension", "shared.js"), "utf8");
const popup = fs.readFileSync(path.join(ROOT, "extension", "popup", "popup.js"), "utf8");

const calls = [];
let anchorClicks = 0;
const baseState = {
  ok: true,
  siteKey: "example.com",
  profiles: [],
  settings: { panelEnabled: true },
  incognito: false,
  containersAvailable: true,
  activeCookieStoreId: "firefox-default",
};

const importedProfile = {
  id: "imported-1",
  name: "导入号",
  siteKey: "example.com",
  color: "blue",
  icon: "fingerprint",
  cookieStoreId: "firefox-container-99",
  startUrl: "https://example.com/",
  createdAt: 1,
  lastOpenedAt: 0,
  colorValue: "#37adff",
  missing: false,
};

const virtualConsole = new VirtualConsole();
const errors = [];
virtualConsole.on("jsdomError", (error) => errors.push(error));
virtualConsole.on("error", (message) => errors.push(new Error(String(message))));

const dom = new JSDOM(html, {
  url: "moz-extension://test/popup/popup.html",
  runScripts: "outside-only",
  pretendToBeVisual: true,
  virtualConsole,
});

const { window } = dom;
const { document } = window;

window.browser = {
  runtime: {
    sendMessage: async (message) => {
      calls.push(message);
      if (message.type === "state") return baseState;
      if (message.type === "updateSettings") {
        return { ok: true, settings: { panelEnabled: Boolean(message.panelEnabled) } };
      }
      if (message.type === "exportData") {
        return {
          ok: true,
          data: {
            format: "duohao-container-backup",
            version: 1,
            appVersion: "0.2.0",
            exportedAt: new Date().toISOString(),
            installId: "install-1",
            settings: { panelEnabled: true },
            profiles: [],
          },
        };
      }
      if (message.type === "importData") {
        return {
          ok: true,
          summary: {
            imported: 1,
            skipped: 0,
            containersCreated: 1,
            containersReused: 0,
            needsLogin: 1,
            total: 1,
          },
          state: { ...baseState, profiles: [importedProfile], activeCookieStoreId: "firefox-default" },
        };
      }
      return { ok: true };
    },
    getManifest: () => ({ version: "0.2.0" }),
    getURL: (value) => `moz-extension://test/${value}`,
  },
  tabs: {
    query: async () => [{ id: 1 }],
    create: async () => ({ id: 2 }),
  },
};

window.URL.createObjectURL = () => "blob:test";
window.URL.revokeObjectURL = () => {};
window.HTMLAnchorElement.prototype.click = function click() {
  anchorClicks += 1;
};

window.eval(shared);
window.eval(popup);

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

(async () => {
  await tick();
  assert.equal(document.getElementById("siteName").textContent, "example.com");
  assert.equal(document.getElementById("versionLabel").textContent, "0.2.0");

  const settingsButton = document.getElementById("settingsButton");
  const settingsView = document.getElementById("settingsView");
  const settingsBack = document.getElementById("settingsBack");
  assert.equal(settingsView.hidden, true);

  settingsButton.click();
  assert.equal(settingsView.hidden, false, "点击设置应显示设置页");
  assert.equal(document.body.classList.contains("settings-open"), true);

  const panelToggle = document.getElementById("panelToggle");
  assert.equal(panelToggle.checked, true);
  panelToggle.checked = false;
  panelToggle.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();
  assert.ok(
    calls.some((item) => item.type === "updateSettings" && item.panelEnabled === false),
    "切换悬浮面板应发送 updateSettings"
  );

  document.getElementById("exportButton").click();
  await tick();
  assert.ok(calls.some((item) => item.type === "exportData"), "导出按钮应请求 exportData");
  assert.equal(anchorClicks, 1, "导出应触发一次下载");
  const status = document.getElementById("backupStatus");
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /已导出 0 个账号/);

  const backup = {
    format: "duohao-container-backup",
    version: 1,
    exportedAt: new Date().toISOString(),
    installId: "install-1",
    settings: { panelEnabled: true },
    profiles: [{ ...importedProfile }],
  };
  const fakeFile = {
    name: "backup.json",
    size: JSON.stringify(backup).length,
    text: async () => JSON.stringify(backup),
  };
  const fileInput = document.getElementById("importFile");
  Object.defineProperty(fileInput, "files", { value: [fakeFile], configurable: true });
  fileInput.dispatchEvent(new window.Event("change", { bubbles: true }));
  await tick();

  assert.equal(document.getElementById("importPreview").hidden, false, "导入前应显示预览");
  assert.match(document.getElementById("importPreviewText").textContent, /备份包含 1 个账号/);

  document.getElementById("importConfirm").click();
  await tick();
  assert.ok(calls.some((item) => item.type === "importData"), "确认后应发送 importData");
  assert.equal(document.getElementById("importPreview").hidden, true, "导入完成应关闭预览");
  assert.match(document.getElementById("backupStatus").textContent, /已导入 1 个账号/);

  settingsBack.click();
  assert.equal(settingsView.hidden, true, "返回后应隐藏设置页");
  assert.equal(document.body.classList.contains("settings-open"), false);

  assert.deepEqual(errors, [], `UI 不应产生错误：${errors.map(String).join("; ")}`);
  console.log(`✓ Popup UI assertions passed (${calls.length} messages, ${anchorClicks} download)`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
