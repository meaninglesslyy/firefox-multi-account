/* 网页内悬浮面板：提供类似油猴脚本的快捷入口。
 * 真正的 Cookie 隔离仍由后台创建/打开的 Firefox 容器完成。
 */
"use strict";

(() => {
  const MAC = globalThis.MAC;
  if (!MAC) return;

  const { COLORS, colorValue } = MAC;
  const COLOR_ORDER = ["purple", "blue", "turquoise", "green", "yellow", "orange", "red", "pink"];

  let host = null;
  let shadow = null;
  let ui = null;
  let state = null;
  let panelOpen = false;
  let toastTimer = null;
  let docPointerHandler = null;
  let keyboardHandler = null;
  let busy = false;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function unmount() {
    if (docPointerHandler) {
      document.removeEventListener("pointerdown", docPointerHandler, true);
      docPointerHandler = null;
    }
    if (keyboardHandler) {
      document.removeEventListener("keydown", keyboardHandler, true);
      keyboardHandler = null;
    }
    if (host) host.remove();
    host = null;
    shadow = null;
    ui = null;
    panelOpen = false;
    busy = false;
  }

  const SHADOW_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .wrap {
      --bg: #ffffff;
      --text: #211b32;
      --muted: #746b85;
      --line: rgba(33, 27, 50, 0.12);
      --accent: #7c5cff;
      --accent-2: #5b3ee8;
      --soft: rgba(124, 92, 255, 0.1);
      --danger: #d92d20;
      --shadow: 0 14px 38px rgba(31, 18, 70, 0.22);
      font-family: system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif;
      font-size: 12px;
      line-height: 1.45;
      color: var(--text);
    }
    @media (prefers-color-scheme: dark) {
      .wrap {
        --bg: #262134;
        --text: #f4f0fb;
        --muted: #aaa1bd;
        --line: rgba(255, 255, 255, 0.12);
        --accent: #a78bfa;
        --accent-2: #8b6cf5;
        --soft: rgba(167, 139, 250, 0.14);
        --danger: #ff8b80;
        --shadow: 0 18px 44px rgba(0, 0, 0, 0.5);
      }
    }
    .pill {
      position: relative;
      width: 48px;
      height: 48px;
      border: 0;
      border-radius: 16px;
      padding: 0;
      cursor: pointer;
      background: linear-gradient(145deg, var(--accent), var(--accent-2));
      color: #fff;
      box-shadow: 0 8px 22px rgba(91, 62, 232, 0.4), 0 0 0 1px rgba(255, 255, 255, 0.18) inset;
      font: 700 18px/1 "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
      display: grid;
      place-items: center;
      transition: transform 0.15s, box-shadow 0.15s;
    }
    .pill:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(91, 62, 232, 0.5); }
    .pill:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    .pill-badge {
      position: absolute;
      top: -5px;
      right: -5px;
      min-width: 19px;
      height: 19px;
      padding: 0 5px;
      border-radius: 999px;
      background: #fff;
      color: #5b3ee8;
      border: 2px solid var(--bg);
      font: 700 10px/15px system-ui, sans-serif;
      text-align: center;
    }
    .card {
      position: absolute;
      right: 0;
      bottom: 60px;
      width: 304px;
      max-width: calc(100vw - 36px);
      background: var(--bg);
      border: 1px solid var(--line);
      border-radius: 18px;
      box-shadow: var(--shadow);
      overflow: hidden;
      animation: pop 0.16s ease-out;
    }
    @keyframes pop {
      from { opacity: 0; transform: translateY(8px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @media (prefers-reduced-motion: reduce) {
      .card { animation: none; }
      .pill { transition: none; }
    }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      padding: 14px 14px 10px;
      background: linear-gradient(180deg, var(--soft), transparent);
    }
    .head-text { flex: 1; min-width: 0; }
    .eyebrow {
      margin: 0 0 1px;
      color: var(--accent);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
    }
    .site {
      margin: 0;
      font-size: 14px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .close {
      flex: none;
      width: 26px;
      height: 26px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--muted);
      font: 18px/1 system-ui, sans-serif;
      cursor: pointer;
    }
    .close:hover { background: var(--soft); color: var(--text); }
    .list {
      max-height: 292px;
      overflow: auto;
      padding: 2px 10px 6px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .row {
      width: 100%;
      border: 1px solid transparent;
      border-radius: 11px;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: left;
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 8px 9px;
      cursor: pointer;
    }
    .row:hover { background: var(--soft); }
    .row:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .row.is-active { background: var(--soft); border-color: color-mix(in srgb, var(--accent) 45%, transparent); }
    .row-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      flex: none;
    }
    .row-text { flex: 1; min-width: 0; }
    .row-name {
      display: block;
      font-weight: 600;
      font-size: 12.5px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-sub {
      display: block;
      color: var(--muted);
      font-size: 10.5px;
      margin-top: 1px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .row-badge {
      flex: none;
      font-size: 9.5px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
    }
    .row-badge.warn { background: transparent; color: var(--danger); border: 1px solid currentColor; }
    .create {
      display: flex;
      gap: 6px;
      padding: 4px 12px 9px;
    }
    .create input {
      flex: 1;
      min-width: 0;
      padding: 7px 9px;
      border: 1px solid var(--line);
      border-radius: 9px;
      background: transparent;
      color: var(--text);
      font: inherit;
      font-size: 11.5px;
    }
    .create input:focus { outline: 2px solid var(--accent); outline-offset: 0; border-color: transparent; }
    .create button {
      flex: none;
      padding: 7px 11px;
      border: 0;
      border-radius: 9px;
      background: var(--accent);
      color: #fff;
      font: inherit;
      font-size: 11.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .create button:disabled { opacity: 0.55; cursor: default; }
    .foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 12px 11px;
      border-top: 1px solid var(--line);
    }
    .foot button {
      border: 0;
      background: transparent;
      color: var(--accent);
      font: inherit;
      font-size: 11.5px;
      font-weight: 600;
      padding: 3px 2px;
      cursor: pointer;
    }
    .foot button:hover { text-decoration: underline; }
    .foot .manage { color: var(--muted); font-weight: 500; }
    .toast {
      position: absolute;
      left: 12px;
      right: 12px;
      bottom: 54px;
      padding: 7px 10px;
      border-radius: 9px;
      background: var(--text);
      color: var(--bg);
      font-size: 11px;
      text-align: center;
      box-shadow: var(--shadow);
      pointer-events: none;
    }
  `;

  function mount() {
    if (host) return;

    host = document.createElement("div");
    host.id = "mac-floating-root";
    host.style.cssText =
      "all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;";
    shadow = host.attachShadow({ mode: "open" });

    // 优先使用 constructable stylesheet：不受网站 style-src CSP 限制。
    // 老版本 Firefox 回退到 <style>。
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(SHADOW_CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement("style");
      style.textContent = SHADOW_CSS;
      shadow.appendChild(style);
    }

    const shell = document.createElement("div");
    shell.className = "wrap";
    shell.innerHTML = `
      <button class="pill" type="button" aria-label="打开多号容器面板" title="多号容器">
        <span>多</span>
        <span class="pill-badge">0</span>
      </button>
      <section class="card" hidden aria-label="多号容器账号列表">
        <header class="head">
          <div class="head-text">
            <p class="eyebrow">多号容器</p>
            <h2 class="site"></h2>
          </div>
          <button class="close" type="button" aria-label="关闭">×</button>
        </header>
        <div class="list"></div>
        <form class="create" hidden>
          <input type="text" maxlength="24" placeholder="新账号名称，如：工作号" autocomplete="off">
          <button type="submit">创建</button>
        </form>
        <footer class="foot">
          <button class="add" type="button">＋ 新建账号</button>
          <button class="manage" type="button">管理</button>
        </footer>
        <div class="toast" hidden></div>
      </section>
    `;
    shadow.appendChild(shell);

    ui = {
      pill: shadow.querySelector(".pill"),
      badge: shadow.querySelector(".pill-badge"),
      card: shadow.querySelector(".card"),
      site: shadow.querySelector(".site"),
      list: shadow.querySelector(".list"),
      close: shadow.querySelector(".close"),
      form: shadow.querySelector(".create"),
      input: shadow.querySelector(".create input"),
      submit: shadow.querySelector(".create button"),
      add: shadow.querySelector(".add"),
      manage: shadow.querySelector(".manage"),
      toast: shadow.querySelector(".toast"),
    };

    ui.pill.addEventListener("click", () => {
      panelOpen = !panelOpen;
      ui.card.hidden = !panelOpen;
      if (panelOpen) renderList();
    });

    ui.close.addEventListener("click", closePanel);
    ui.add.addEventListener("click", () => {
      ui.form.hidden = !ui.form.hidden;
      if (!ui.form.hidden) ui.input.focus();
    });
    ui.form.addEventListener("submit", createProfile);
    ui.manage.addEventListener("click", openManager);

    docPointerHandler = (event) => {
      if (!panelOpen) return;
      if (event.composedPath().includes(host)) return;
      closePanel();
    };
    document.addEventListener("pointerdown", docPointerHandler, true);

    keyboardHandler = (event) => {
      if (event.key === "Escape" && panelOpen) closePanel();
    };
    document.addEventListener("keydown", keyboardHandler, true);

    document.documentElement.appendChild(host);
  }

  function closePanel() {
    panelOpen = false;
    if (ui) {
      ui.card.hidden = true;
      ui.form.hidden = true;
    }
  }

  function notify(text) {
    if (!ui) return;
    ui.toast.textContent = text;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (ui) ui.toast.hidden = true;
    }, 2200);
  }

  function renderList() {
    if (!ui || !state) return;

    ui.site.textContent = state.siteKey || "";
    ui.site.title = state.siteKey || "";
    ui.badge.textContent = String(state.profiles.length);
    ui.list.replaceChildren();

    for (const profile of state.profiles) {
      const active = profile.cookieStoreId === state.activeCookieStoreId;
      const missing = Boolean(profile.missing);

      const row = el("button", "row");
      row.type = "button";
      if (active) row.classList.add("is-active");

      const dot = el("span", "row-dot");
      dot.style.background = colorValue(profile.color);

      const text = el("span", "row-text");
      text.appendChild(el("span", "row-name", profile.name));
      text.appendChild(
        el(
          "span",
          "row-sub",
          missing
            ? "容器丢失，点击修复"
            : active
              ? "当前标签页正在使用"
              : "独立 Cookie 容器"
        )
      );

      row.append(dot, text);

      if (active) row.appendChild(el("span", "row-badge", "当前"));
      if (missing) row.appendChild(el("span", "row-badge warn", "!"));

      row.addEventListener("click", () => {
        if (missing) repairProfile(profile);
        else openProfile(profile);
      });

      ui.list.appendChild(row);
    }
  }

  async function openProfile(profile) {
    if (busy) return;
    busy = true;
    try {
      const response = await browser.runtime.sendMessage({
        type: "openProfile",
        profileId: profile.id,
      });
      if (!response?.ok) throw new Error(response?.error || "打开失败。");
      closePanel();
    } catch (error) {
      notify(error.message || String(error));
    } finally {
      busy = false;
    }
  }

  async function repairProfile(profile) {
    if (busy) return;
    busy = true;
    try {
      const response = await browser.runtime.sendMessage({
        type: "repairProfile",
        profileId: profile.id,
      });
      if (!response?.ok) throw new Error(response?.error || "修复失败。");
      notify(response.message || "已重建容器，请重新登录");
      await refresh();
    } catch (error) {
      notify(error.message || String(error));
    } finally {
      busy = false;
    }
  }

  async function createProfile(event) {
    event.preventDefault();
    if (busy) return;

    const name = ui.input.value.trim();
    if (!name) {
      notify("请输入账号名称");
      ui.input.focus();
      return;
    }

    busy = true;
    ui.submit.disabled = true;
    ui.submit.textContent = "创建中…";

    try {
      const color = COLOR_ORDER[(state?.profiles.length || 0) % COLOR_ORDER.length];
      const response = await browser.runtime.sendMessage({
        type: "createProfile",
        name,
        color,
        icon: "fingerprint",
        open: true,
      });
      if (!response?.ok) throw new Error(response?.error || "创建失败。");

      ui.input.value = "";
      ui.form.hidden = true;
      closePanel();
      await refresh();
    } catch (error) {
      notify(error.message || String(error));
    } finally {
      busy = false;
      if (ui) {
        ui.submit.disabled = false;
        ui.submit.textContent = "创建";
      }
    }
  }

  async function openManager() {
    try {
      await browser.runtime.sendMessage({ type: "openManager", forceTab: true });
      closePanel();
    } catch (error) {
      notify(error.message || String(error));
    }
  }

  async function refresh() {
    let response;
    try {
      response = await browser.runtime.sendMessage({ type: "state" });
    } catch {
      // 扩展被重新加载/卸载后，旧的内容脚本无法再通信。
      unmount();
      return;
    }

    if (!response?.ok) return;
    state = response;

    const shouldShow = Boolean(
      state.siteKey && state.profiles.length > 0 && state.settings?.panelEnabled
    );

    if (!shouldShow) {
      unmount();
      return;
    }

    mount();
    if (ui) {
      ui.badge.textContent = String(state.profiles.length);
      if (panelOpen) renderList();
    }
  }

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "refresh") refresh();
  });

  window.addEventListener("pageshow", () => refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });

  refresh();
})();
