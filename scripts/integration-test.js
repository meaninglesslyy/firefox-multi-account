"use strict";

/**
 * 真实 Firefox 集成测试：
 * - 把扩展复制到 dev/integration
 * - 追加一个测试后台脚本
 * - 用 web-ext 以 headless 模式加载临时扩展
 * - 测试脚本通过本机 HTTP 服务回报结果
 */

const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "extension");
const WORK = path.join(ROOT, "dev", "integration");
const EXT = path.join(WORK, "extension");
const WEB_EXT = path.join(ROOT, ".tools", "node_modules", "web-ext", "bin", "web-ext.js");
const FIREFOX = "C:\\Program Files\\Mozilla Firefox\\firefox.exe";
const PORT = 8765;

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
fs.cpSync(SRC, EXT, { recursive: true });

const manifestPath = path.join(EXT, "manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.permissions = [...new Set([...manifest.permissions, "http://127.0.0.1/*"])];
manifest.background.scripts.push("test-background.js");
delete manifest.content_scripts;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

const testBackground = String.raw`
"use strict";
(async () => {
  const steps = [];
  const containers = [];
  const tabs = [];
  const site = "http://127.0.0.1:8765/";
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
    steps.push("PASS " + message);
  };

  try {
    const fakeTab = { id: 999999, url: site + "login", cookieStoreId: "firefox-default", incognito: false };

    const a = await createProfile({ name: "集成测试A", color: "blue", icon: "fingerprint", open: false }, fakeTab);
    containers.push(a.profile.cookieStoreId);
    const b = await createProfile({ name: "集成测试B", color: "green", icon: "fingerprint", open: false }, fakeTab);
    containers.push(b.profile.cookieStoreId);
    assert(a.profile.cookieStoreId !== b.profile.cookieStoreId, "两个账号获得不同的 cookieStoreId");

    await browser.cookies.set({ url: site, name: "session", value: "account-A", storeId: a.profile.cookieStoreId });
    await browser.cookies.set({ url: site, name: "session", value: "account-B", storeId: b.profile.cookieStoreId });

    const cookieA = await browser.cookies.get({ url: site, name: "session", storeId: a.profile.cookieStoreId });
    const cookieB = await browser.cookies.get({ url: site, name: "session", storeId: b.profile.cookieStoreId });
    assert(cookieA?.value === "account-A", "容器 A 读到账号 A 的 Cookie");
    assert(cookieB?.value === "account-B", "容器 B 读到账号 B 的 Cookie");

    const tabA = await browser.tabs.create({ url: site + "a", cookieStoreId: a.profile.cookieStoreId, active: false });
    tabs.push(tabA.id);
    const tabB = await browser.tabs.create({ url: site + "b", cookieStoreId: b.profile.cookieStoreId, active: false });
    tabs.push(tabB.id);
    assert(tabA.cookieStoreId === a.profile.cookieStoreId, "标签页 A 使用容器 A");
    assert(tabB.cookieStoreId === b.profile.cookieStoreId, "标签页 B 使用容器 B");
    assert(tabA.cookieStoreId !== tabB.cookieStoreId, "两个标签页的 Cookie 存储彼此独立");

    const state = await buildState({ id: tabA.id, url: site + "a", cookieStoreId: a.profile.cookieStoreId, incognito: false });
    assert(state.profiles.length === 2, "状态中列出同一站点的两个账号");
    assert(state.activeCookieStoreId === a.profile.cookieStoreId, "正确识别当前标签页的容器");

    await renameProfile({ profileId: a.profile.id, name: "集成测试A2" });
    const renamed = (await readProfiles()).find((item) => item.id === a.profile.id);
    assert(renamed?.name === "集成测试A2", "重命名账号成功");

    // 模拟用户在 Firefox 里手动删除容器，然后修复
    await browser.contextualIdentities.remove(a.profile.cookieStoreId);
    containers.splice(containers.indexOf(a.profile.cookieStoreId), 1);
    await repairProfile({ profileId: a.profile.id, contextTabId: tabA.id });
    const newA = (await readProfiles()).find((item) => item.id === a.profile.id);
    containers.push(newA.cookieStoreId);
    const newCookieA = await browser.cookies.get({ url: site, name: "session", storeId: newA.cookieStoreId });
    assert(!newCookieA, "修复后的新容器不再保留旧登录状态（符合预期）");

    await deleteProfile({ profileId: a.profile.id });
    let aGone = false;
    try {
      aGone = !(await browser.cookies.get({ url: site, name: "session", storeId: newA.cookieStoreId }));
    } catch {
      aGone = true;
    }
    assert(aGone, "删除账号后其容器 Cookie 被清除");

    const remaining = (await readProfiles()).filter((item) => item.siteKey === "127.0.0.1");
    assert(remaining.length === 1, "删除后只剩一个账号");

    // 导出后再导入：同一安装应复用原容器，登录 Cookie 保留
    const backup = await exportData();
    assert(backup.ok && backup.data.format === "duohao-container-backup", "导出格式正确");
    assert(backup.data.profiles.length === 1, "导出包含当前账号");
    assert(typeof backup.data.installId === "string" && backup.data.installId.length > 0, "导出包含安装标识");
    assert(!JSON.stringify(backup.data).includes("account-B"), "导出文件不包含 Cookie 值");

    const beforeImport = await readProfiles();
    await writeProfiles(beforeImport.filter((item) => item.id !== b.profile.id));
    const imported = await importData(
      { data: backup.data },
      { id: tabB.id, url: site + "b", cookieStoreId: b.profile.cookieStoreId, incognito: false }
    );
    assert(imported.ok, "导入返回成功");
    assert(imported.summary.imported === 1, "导入恢复一个账号");
    assert(imported.summary.containersReused === 1, "同安装导入复用原容器");
    assert(imported.summary.containersCreated === 0, "同安装导入不创建新容器");

    const restoredB = (await readProfiles()).find((item) => item.id === b.profile.id);
    const restoredCookie = await browser.cookies.get({
      url: site,
      name: "session",
      storeId: restoredB.cookieStoreId,
    });
    assert(restoredCookie?.value === "account-B", "导入复用容器后登录 Cookie 仍在");

    // 再次导入同一备份应跳过，避免重复账号
    const duplicate = await importData(
      { data: backup.data },
      { id: tabB.id, url: site + "b", cookieStoreId: b.profile.cookieStoreId, incognito: false }
    );
    assert(duplicate.summary.imported === 0 && duplicate.summary.skipped === 1, "重复导入会跳过已有账号");

    // 不同安装导入：不能附到现有容器，应创建空容器
    const foreign = JSON.parse(JSON.stringify(backup.data));
    foreign.installId = "another-install-id";
    foreign.profiles[0].id = "foreign-profile-id";
    foreign.profiles[0].name = "外来导入号";
    const foreignResult = await importData(
      { data: foreign },
      { id: tabB.id, url: site + "b", cookieStoreId: b.profile.cookieStoreId, incognito: false }
    );
    assert(foreignResult.summary.containersCreated === 1, "不同安装导入创建新容器");
    const foreignProfile = (await readProfiles()).find((item) => item.id === "foreign-profile-id");
    assert(foreignProfile.cookieStoreId !== b.profile.cookieStoreId, "不同安装不会附到现有容器");
    const foreignCookie = await browser.cookies.get({
      url: site,
      name: "session",
      storeId: foreignProfile.cookieStoreId,
    });
    assert(!foreignCookie, "不同安装导入得到空容器");
    containers.push(foreignProfile.cookieStoreId);
    await deleteProfile({ profileId: foreignProfile.id });

    await deleteProfile({ profileId: b.profile.id });
    const finalProfiles = (await readProfiles()).filter((item) => item.siteKey === "127.0.0.1");
    assert(finalProfiles.length === 0, "清理完成，测试账号已全部删除");

    report({ ok: true, steps });
  } catch (error) {
    report({ ok: false, steps, error: error?.stack || String(error) });
  } finally {
    for (const id of tabs) {
      try { await browser.tabs.remove(id); } catch {}
    }
    for (const storeId of containers) {
      try { await browser.contextualIdentities.remove(storeId); } catch {}
    }
  }

  function report(payload) {
    const encoded = encodeURIComponent(JSON.stringify(payload));
    browser.tabs.create({ url: "http://127.0.0.1:8765/result?data=" + encoded, active: false }).catch(() => {});
  }
})();
`;

fs.writeFileSync(path.join(EXT, "test-background.js"), testBackground);

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/result")) {
    const url = new URL(req.url, "http://127.0.0.1");
    const raw = url.searchParams.get("data") || "{}";
    let result;
    try {
      result = JSON.parse(raw);
    } catch {
      result = { ok: false, error: "无法解析测试结果" };
    }

    console.log("\n===== Firefox 集成测试结果 =====");
    console.log(JSON.stringify(result, null, 2));
    console.log("================================\n");
    fs.mkdirSync(WORK, { recursive: true });
    fs.writeFileSync(path.join(WORK, "last-result.json"), JSON.stringify(result, null, 2));

    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("received");

    finish(result.ok ? 0 : 1);
    return;
  }

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end("<!doctype html><meta charset=utf-8><title>MAC test</title><p>MAC integration test page</p>");
});

let finished = false;
let child;

function finish(code) {
  if (finished) return;
  finished = true;
  try { server.close(); } catch {}
  if (child?.pid) {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      try { process.kill(-child.pid, "SIGTERM"); } catch {}
    }
  }
  setTimeout(() => process.exit(code), 300);
}

server.listen(PORT, "127.0.0.1", () => {
  console.log(`test server on http://127.0.0.1:${PORT}`);
  const args = [
    "run",
    "--source-dir", EXT,
    "--firefox", FIREFOX,
    "--start-url", `http://127.0.0.1:${PORT}/`,
    "--no-reload",
  ];
  console.log("web-ext", args.join(" "));
  child = spawn(process.execPath, [WEB_EXT, ...args], {
    cwd: ROOT,
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env },
  });

  child.stdout.on("data", (data) => process.stdout.write(`[web-ext] ${data}`));
  child.stderr.on("data", (data) => process.stderr.write(`[web-ext] ${data}`));
  child.on("exit", (code) => {
    console.log(`web-ext exited with ${code}`);
    if (!finished) finish(1);
  });
});

setTimeout(() => {
  console.error("集成测试超时（75 秒）");
  finish(1);
}, 75_000).unref();
