/* 共享常量与小工具：background / popup / content script 共用 */
(() => {
  const COLORS = {
    blue: "#37adff",
    turquoise: "#00c79a",
    green: "#51cd00",
    yellow: "#ffcb00",
    orange: "#ff9f00",
    red: "#ff613d",
    pink: "#ff4bda",
    purple: "#af51f5",
    toolbar: "#7c7c7d",
  };

  const ICONS = [
    "fingerprint",
    "briefcase",
    "dollar",
    "cart",
    "circle",
    "gift",
    "vacation",
    "food",
    "fruit",
    "pet",
    "tree",
    "chill",
    "fence",
  ];

  const DEFAULT_SETTINGS = Object.freeze({
    panelEnabled: true,
  });

  // 常见的多段公共后缀。用于把 mail.google.com 与 accounts.google.com
  // 归到同一个“网站”，避免同一站点出现多套账号列表。
  const MULTI_PART_SUFFIXES = new Set([
    "com.cn", "net.cn", "org.cn", "gov.cn", "edu.cn", "ac.cn",
    "com.hk", "org.hk", "net.hk", "edu.hk", "gov.hk",
    "com.tw", "org.tw", "net.tw", "edu.tw", "gov.tw",
    "com.sg", "org.sg", "net.sg", "edu.sg", "gov.sg",
    "com.uk", "org.uk", "net.uk", "ac.uk", "gov.uk", "co.uk",
    "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp",
    "com.au", "net.au", "org.au", "edu.au", "gov.au",
    "co.nz", "net.nz", "org.nz", "govt.nz",
    "com.br", "net.br", "org.br", "gov.br",
    "com.mx", "com.tr", "com.ru", "com.ua", "com.pl",
  ]);

  const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

  /**
   * 将 URL 归一化成站点键（近似 eTLD+1）。
   * 仅接受 http/https；无法识别时返回 null。
   */
  function siteKeyFromUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return null;

    let url;
    try {
      url = new URL(rawUrl);
    } catch {
      return null;
    }

    if (url.protocol !== "http:" && url.protocol !== "https:") return null;

    let host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (!host) return null;

    // localhost / IPv4 / IPv6 原样返回
    if (host === "localhost" || IPV4_RE.test(host) || host.includes(":")) {
      return host;
    }

    // www 只是子域，不应分裂账号列表
    host = host.replace(/^www\./, "");
    const parts = host.split(".").filter(Boolean);
    if (parts.length <= 2) return host;

    const lastTwo = parts.slice(-2).join(".");
    if (MULTI_PART_SUFFIXES.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  }

  function safeHttpUrl(rawUrl) {
    if (typeof rawUrl !== "string" || !rawUrl) return null;
    try {
      const url = new URL(rawUrl);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch {
      return null;
    }
  }

  function sanitizeName(value) {
    return String(value ?? "")
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 24);
  }

  function colorValue(name) {
    return COLORS[name] || COLORS.purple;
  }

  function makeId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  globalThis.MAC = Object.freeze({
    COLORS,
    ICONS,
    DEFAULT_SETTINGS,
    siteKeyFromUrl,
    safeHttpUrl,
    sanitizeName,
    colorValue,
    makeId,
  });
})();
