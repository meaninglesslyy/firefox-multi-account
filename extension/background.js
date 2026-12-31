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
const INSTALL_KEY = "mac.install.v1";
const CONTAINER_PREFIX = "多号·";
const BACKUP_FORMAT = "duohao-container-backup";
const BACKUP_VERSION = 1;
const MAX_IMPORT_PROFILES = 200;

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

async function getInstallId() {
  const data = await browser.storage.local.get(INSTALL_KEY);
  const existing = data[INSTALL_KEY];
  if (typeof existing === "string" && existing.length > 0) return existing;
  const id = makeId();
  await browser.storage.local.set({ [INSTALL_KEY]: id });
  return id;
}

/* ---------------- 导入 / 导出 ---------------- */

function isValidSiteKey(value) {
  if (typeof value !== "string" || !value || value.length > 253) return false;
  return siteKeyFromUrl(`https://${value}/`) === value;
}

function backupStartUrl(rawUrl, siteKey) {
  const safe = safeHttpUrl(rawUrl);
  if (!safe || siteKeyFromUrl(safe) !== siteKey) return `https://${siteKey}/`;
  try {
    const url = new URL(safe);
    // 备份不需要保留查询参数和 hash，避免把可能含令牌的 URL 带进文件。
    url.search = "";
    url.hash = "";
    return url.href;
  } catch {
    return `https://${siteKey}/`;
  }
}

function normalizeImportedProfile(raw) {
  if (!raw || typeof raw !== "object") return null;

  const name = sanitizeName(raw.name);
  if (!name) return null;

  const siteKey = typeof raw.siteKey === "string" ? raw.siteKey.trim().toLowerCase() : "";
  if (!isValidSiteKey(siteKey)) return null;

  const color = normalizeColor(raw.color);
  const icon = normalizeIcon(raw.icon);
  const createdAt =
    Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : Date.now();
  const lastOpenedAt =
    Number.isFinite(raw.lastOpenedAt) && raw.lastOpenedAt > 0 ? raw.lastOpenedAt : 0;
  const id =
    typeof raw.id === "string" && raw.id.length > 0 && raw.id.length <= 120
      ? raw.id
      : makeId();
  const cookieStoreId =
    typeof raw.cookieStoreId === "string" && raw.cookieStoreId.length <= 120
      ? raw.cookieStoreId
      : "";

  return {
    id,
    name,
    siteKey,
    color,
    icon,
    cookieStoreId,
    startUrl: backupStartUrl(raw.startUrl, siteKey),
    createdAt,
    lastOpenedAt,
  };
}

async function exportData() {
  const [profiles, settings, installId] = await Promise.all([
    readProfiles(),
    readSettings(),
    getInstallId(),
  ]);

  return {
    ok: true,
    data: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      appVersion: browser.runtime.getManifest().version,
      exportedAt: new Date().toISOString(),
      installId,
      settings: {
        panelEnabled: Boolean(settings.panelEnabled),
      },
      profiles: profiles.map((profile) => ({
        id: profile.id,
        name: profile.name,
        siteKey: profile.siteKey,
        color: normalizeColor(profile.color),
        icon: normalizeIcon(profile.icon),
        cookieStoreId: profile.cookieStoreId,
        startUrl: backupStartUrl(profile.startUrl, profile.siteKey),
        createdAt: profile.createdAt || 0,
        lastOpenedAt: profile.lastOpenedAt || 0,
      })),
    },
  };
}

async function importData(message, tab) {
  const payload = message?.data;

  if (!payload || payload.format !== BACKUP_FORMAT) {
    throw new Error("这不是多号容器的备份文件。");
  }
  if (payload.version !== BACKUP_VERSION) {
    throw new Error("备份文件版本不受支持，请升级扩展后再试。");
  }
  if (!Array.isArray(payload.profiles)) {
    throw new Error("备份文件缺少账号列表。");
  }
  if (payload.profiles.length > MAX_IMPORT_PROFILES) {
    throw new Error(`单次最多导入 ${MAX_IMPORT_PROFILES} 个账号。`);
  }

  if (payload.profiles.length > 0) {
    await ensureContainerApi();
  }

  const currentInstallId = await getInstallId();
  const sameInstall =
    typeof payload.installId === "string" && payload.installId === currentInstallId;

  const profiles = await readProfiles();
  const containers = await listContainers();
  const aliveStores = new Set(containers.map((item) => item.cookieStoreId));
  const usedStores = new Set(profiles.map((item) => item.cookieStoreId));
  const existingIds = new Set(profiles.map((item) => item.id));

  let imported = 0;
  let skipped = 0;
  let containersCreated = 0;
  let containersReused = 0;

  for (const raw of payload.profiles) {
    const item = normalizeImportedProfile(raw);
    if (!item) {
      skipped += 1;
      continue;
    }
    if (existingIds.has(item.id)) {
      skipped += 1;
      continue;
    }

    let cookieStoreId = "";

    // 同一个浏览器安装内：复用原容器，登录状态得以保留。
    if (
      sameInstall &&
      item.cookieStoreId &&
      aliveStores.has(item.cookieStoreId) &&
      !usedStores.has(item.cookieStoreId)
    ) {
      cookieStoreId = item.cookieStoreId;
      containersReused += 1;
    }

    // 新安装、容器被删或容器已被别的账号占用：创建空容器，需要重新登录。
    if (!cookieStoreId) {
      try {
        const identity = await browser.contextualIdentities.create({
          name: containerLabel(item.name, item.siteKey),
          color: item.color,
          icon: item.icon,
        });
        cookieStoreId = identity.cookieStoreId;
        containersCreated += 1;
      } catch (error) {
        console.warn("[多号容器] 导入时创建容器失败：", error);
        skipped += 1;
        continue;
      }
    }

    profiles.push({
      id: item.id,
      name: item.name,
      siteKey: item.siteKey,
      color: item.color,
      icon: item.icon,
      cookieStoreId,
      startUrl: item.startUrl,
      createdAt: item.createdAt,
      lastOpenedAt: item.lastOpenedAt,
      importedAt: Date.now(),
    });

    existingIds.add(item.id);
    usedStores.add(cookieStoreId);
    imported += 1;
  }

  if (payload.settings && typeof payload.settings.panelEnabled === "boolean") {
    const settings = await readSettings();
    settings.panelEnabled = payload.settings.panelEnabled;
    await writeSettings(settings);
  }

  await writeProfiles(profiles);
  await broadcastRefresh();

  return {
    ok: true,
    summary: {
      imported,
      skipped,
      containersCreated,
      containersReused,
      needsLogin: containersCreated,
      total: payload.profiles.length,
    },
    state: await buildState(tab),
  };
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

    case "exportData":
      return exportData();

    case "importData":
      return importData(message, tab);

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
