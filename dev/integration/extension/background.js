/* 多号容器：后台逻辑
 * 每个账号 = 一个 Firefox contextual identity（容器）
 * 容器拥有独立 cookieStoreId，因此同一网站的不同账号互不共享 Cookie。
 */
"use strict";

const {
  COLORS,
  ICONS,
  DEFAULT_SETTINGS,
  siteKeyFromUrl,
  safeHttpUrl,
  sanitizeName,
  colorValue,
  makeId,
} = globalThis.MAC;

const PROFILES_KEY = "mac.profiles.v1";
const SETTINGS_KEY = "mac.settings.v1";
const CONTAINER_PREFIX = "多号·";

/* ---------------- 存储 ---------------- */

async function readProfiles() {
  const data = await browser.storage.local.get(PROFILES_KEY);
  const list = data[PROFILES_KEY];
  if (!Array.isArray(list)) return [];
  return list.filter((item) => {
    return (
      item &&
      typeof item.id === "string" &&
      typeof item.name === "string" &&
      typeof item.siteKey === "string" &&
      typeof item.cookieStoreId === "string"
    );
  });
}

async function writeProfiles(profiles) {
  await browser.storage.local.set({ [PROFILES_KEY]: profiles });
}

async function readSettings() {
  const data = await browser.storage.local.get(SETTINGS_KEY);
  const stored = data[SETTINGS_KEY];
  return {
    ...DEFAULT_SETTINGS,
    ...(stored && typeof stored === "object" ? stored : {}),
  };
}

async function writeSettings(settings) {
  await browser.storage.local.set({ [SETTINGS_KEY]: settings });
}

/* ---------------- 容器 ---------------- */

async function listContainers() {
  if (!browser.contextualIdentities) return [];
  try {
    return await browser.contextualIdentities.query({});
  } catch (error) {
    console.warn("[多号容器] 无法读取 Firefox 容器：", error);
    return [];
  }
}

async function ensureContainerApi() {
  if (!browser.contextualIdentities) {
    throw new Error("当前 Firefox 不支持容器 API。");
  }
  try {
    await browser.contextualIdentities.query({});
  } catch {
    throw new Error("Firefox 容器功能不可用，请在 about:config 中启用 privacy.userContext.enabled。");
  }
}

function containerLabel(name, siteKey) {
  return `${CONTAINER_PREFIX}${name}@${siteKey}`.slice(0, 60);
}

function normalizeColor(value) {
  return Object.prototype.hasOwnProperty.call(COLORS, value) ? value : "purple";
}

function normalizeIcon(value) {
  return ICONS.includes(value) ? value : "fingerprint";
}

/* ---------------- 标签页上下文 ---------------- */

async function resolveTab(message, sender) {
  // 独立管理页自身也是一个 tab（moz-extension://），必须优先使用调用方指定的
  // 原始网页 tab，否则会把扩展页面误当成当前站点。
  if (Number.isInteger(message?.contextTabId)) {
    try {
      return await browser.tabs.get(message.contextTabId);
    } catch {
      // 原标签页可能已经被关闭，继续尝试其他来源。
    }
  }

  if (sender?.tab?.id) return sender.tab;

  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function buildState(tab) {
  const url = safeHttpUrl(tab?.url) || "";
  const siteKey = siteKeyFromUrl(url);
  const [allProfiles, containers, settings] = await Promise.all([
    readProfiles(),
    listContainers(),
    readSettings(),
  ]);

  const validStores = new Set(containers.map((item) => item.cookieStoreId));
  const profiles = allProfiles
    .filter((profile) => profile.siteKey === siteKey)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((profile) => ({
      ...profile,
      colorValue: colorValue(profile.color),
      missing: !validStores.has(profile.cookieStoreId),
    }));

  return {
    ok: true,
    siteKey,
    url,
    incognito: Boolean(tab?.incognito),
    containersAvailable: Boolean(browser.contextualIdentities),
    activeCookieStoreId: tab?.cookieStoreId || null,
    profiles,
    settings,
  };
}

/* ---------------- 账号操作 ---------------- */

async function createProfile(message, tab) {
  await ensureContainerApi();

  const siteKey = siteKeyFromUrl(tab?.url);
  if (!siteKey) throw new Error("当前页面不是普通网页，无法创建账号容器。");
  if (tab?.incognito) throw new Error("隐私窗口不能使用容器，请切换到普通窗口。");

  const name = sanitizeName(message?.name);
  if (!name) throw new Error("请输入账号名称。");

  const color = normalizeColor(message?.color);
  const icon = normalizeIcon(message?.icon);

  let identity;
  try {
    identity = await browser.contextualIdentities.create({
      name: containerLabel(name, siteKey),
      color,
      icon,
    });
  } catch (error) {
    throw new Error(`创建容器失败：${error?.message || error}`);
  }

  const profile = {
    id: makeId(),
    name,
    siteKey,
    color,
    icon,
    cookieStoreId: identity.cookieStoreId,
    startUrl: safeHttpUrl(tab.url) || `https://${siteKey}/`,
    createdAt: Date.now(),
    lastOpenedAt: 0,
  };

  const profiles = await readProfiles();
  profiles.push(profile);
  await writeProfiles(profiles);

  if (message?.open !== false) {
    await openProfileById(profile.id, tab, { skipSave: true });
  }

  await broadcastRefresh();
  return {
    ok: true,
    profile: { ...profile, colorValue: colorValue(color), missing: false },
    state: await buildState(tab),
  };
}

async function openProfileById(profileId, tab, options = {}) {
  const profiles = await readProfiles();
  const profile = profiles.find((item) => item.id === profileId);
  if (!profile) throw new Error("账号不存在，可能已被删除。");

  const containers = await listContainers();
  const alive = containers.some((item) => item.cookieStoreId === profile.cookieStoreId);
  if (!alive) {
    const error = new Error("该账号的容器已被删除，请先修复容器。");
    error.code = "CONTAINER_MISSING";
    throw error;
  }

  const contextUrl = safeHttpUrl(tab?.url);
  const targetUrl =
    contextUrl && siteKeyFromUrl(contextUrl) === profile.siteKey
      ? contextUrl
      : safeHttpUrl(profile.startUrl) || `https://${profile.siteKey}/`;

  // 同一容器里已经有该站点的标签页：直接切过去，避免开出一堆重复标签。
  const allTabs = await browser.tabs.query({});
  const existing = allTabs.find((candidate) => {
    return (
      candidate.cookieStoreId === profile.cookieStoreId &&
      safeHttpUrl(candidate.url) &&
      siteKeyFromUrl(candidate.url) === profile.siteKey
    );
  });

  if (existing) {
    await browser.tabs.update(existing.id, { active: true });
    try {
      await browser.windows.update(existing.windowId, { focused: true });
    } catch {
      // 窗口可能已关闭；标签页切换本身已经完成。
    }
    if (!options.skipSave) {
      profile.lastOpenedAt = Date.now();
      await writeProfiles(profiles);
    }
    return { tabId: existing.id, reused: true };
  }

  const created = await browser.tabs.create({
    url: targetUrl,
    cookieStoreId: profile.cookieStoreId,
    active: true,
  });

  if (!options.skipSave) {
    profile.lastOpenedAt = Date.now();
    await writeProfiles(profiles);
  }
  return { tabId: created.id, reused: false };
}

async function renameProfile(message) {
  const name = sanitizeName(message?.name);
  if (!name) throw new Error("账号名称不能为空。");

  const profiles = await readProfiles();
  const profile = profiles.find((item) => item.id === message?.profileId);
  if (!profile) throw new Error("账号不存在。");

  profile.name = name;
  await writeProfiles(profiles);

  const containers = await listContainers();
  if (containers.some((item) => item.cookieStoreId === profile.cookieStoreId)) {
    try {
      await browser.contextualIdentities.update(profile.cookieStoreId, {
        name: containerLabel(name, profile.siteKey),
      });
    } catch (error) {
      console.warn("[多号容器] 同步容器名称失败：", error);
    }
  }

  await broadcastRefresh();
  return { ok: true };
}

async function deleteProfile(message) {
  const profiles = await readProfiles();
  const index = profiles.findIndex((item) => item.id === message?.profileId);
  if (index < 0) throw new Error("账号不存在。");

  const [profile] = profiles.splice(index, 1);
  const containers = await listContainers();
  const alive = containers.some((item) => item.cookieStoreId === profile.cookieStoreId);

  if (alive) {
    try {
      await browser.contextualIdentities.remove(profile.cookieStoreId);
    } catch (error) {
      throw new Error(`删除容器失败：${error?.message || error}`);
    }
  }

  await writeProfiles(profiles);
  await broadcastRefresh();
  return { ok: true };
}

async function repairProfile(message) {
  await ensureContainerApi();

  const profiles = await readProfiles();
  const profile = profiles.find((item) => item.id === message?.profileId);
  if (!profile) throw new Error("账号不存在。");

  const identity = await browser.contextualIdentities.create({
    name: containerLabel(profile.name, profile.siteKey),
    color: normalizeColor(profile.color),
    icon: normalizeIcon(profile.icon),
  });

  profile.cookieStoreId = identity.cookieStoreId;
  profile.repairedAt = Date.now();
  await writeProfiles(profiles);
  await broadcastRefresh();

  return {
    ok: true,
    message: "已创建新的空容器，需要重新登录。",
    state: await buildState(await resolveTab(message, null)),
  };
}

async function updateSettings(message) {
  const current = await readSettings();
  const next = {
    ...current,
    ...(typeof message?.panelEnabled === "boolean"
      ? { panelEnabled: message.panelEnabled }
      : {}),
  };
  await writeSettings(next);
  await broadcastRefresh();
  return { ok: true, settings: next };
}

/* ---------------- 页面悬浮面板 ---------------- */

async function broadcastRefresh() {
  const tabs = await browser.tabs.query({});
  const targets = tabs.filter((tab) => {
    return tab.id && /^https?:/i.test(tab.url || "");
  });
  await Promise.allSettled(
    targets.map((tab) => browser.tabs.sendMessage(tab.id, { type: "refresh" }))
  );
}

async function openManager(message, sender) {
  if (!message?.forceTab) {
    try {
      if (browser.browserAction?.openPopup) {
        await browser.browserAction.openPopup();
        return { ok: true, mode: "popup" };
      }
    } catch {
      // 某些窗口（例如隐私窗口）不允许直接打开 popup，回退到标签页。
    }
  }

  const tab = await resolveTab(message, sender);
  const suffix = tab?.id ? `?tabId=${encodeURIComponent(tab.id)}` : "";
  await browser.tabs.create({
    url: browser.runtime.getURL(`popup/popup.html${suffix}`),
    active: true,
  });
  return { ok: true, mode: "tab" };
}

/* ---------------- 消息路由 ---------------- */

async function handleMessage(message, sender) {
  const tab = await resolveTab(message, sender);

  switch (message?.type) {
    case "state":
      return buildState(tab);

    case "createProfile":
      return createProfile(message, tab);

    case "openProfile": {
      const result = await openProfileById(message?.profileId, tab);
      await broadcastRefresh();
      return { ok: true, ...result, state: await buildState(tab) };
    }

    case "renameProfile":
      await renameProfile(message);
      return { ok: true, state: await buildState(tab) };

    case "deleteProfile":
      await deleteProfile(message);
      return { ok: true, state: await buildState(tab) };

    case "repairProfile": {
      const result = await repairProfile({ ...message, contextTabId: tab?.id });
      return result;
    }

    case "updateSettings":
      return updateSettings(message);

    case "openManager":
      return openManager(message, sender);

    default:
      throw new Error(`未知消息类型：${message?.type}`);
  }
}

browser.runtime.onMessage.addListener((message, sender) => {
  return handleMessage(message, sender).catch((error) => {
    console.error("[多号容器]", error);
    return {
      ok: false,
      error: error?.message || String(error),
      code: error?.code || null,
    };
  });
});

// 首次安装时写入默认设置，方便 popup / 面板读取。
browser.runtime.onInstalled.addListener(async () => {
  const settings = await readSettings();
  await writeSettings(settings);
});
