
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
