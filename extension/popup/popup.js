"use strict";

(() => {
  const { COLORS, colorValue } = globalThis.MAC;

  const params = new URLSearchParams(location.search);
  const parsedTabId = Number.parseInt(params.get("tabId") || "", 10);
  const contextTabId = Number.isInteger(parsedTabId) && parsedTabId > 0 ? parsedTabId : null;
  const isStandalone = contextTabId !== null;

  if (isStandalone) document.body.classList.add("standalone");

  const els = {
    siteName: document.getElementById("siteName"),
    siteSub: document.getElementById("siteSub"),
    count: document.getElementById("count"),
    list: document.getElementById("profileList"),
    empty: document.getElementById("empty"),
    notice: document.getElementById("notice"),
    createToggle: document.getElementById("createToggle"),
    createForm: document.getElementById("createForm"),
    nameInput: document.getElementById("nameInput"),
    colorPicker: document.getElementById("colorPicker"),
    createError: document.getElementById("createError"),
    createSubmit: document.getElementById("createSubmit"),
    createCancel: document.getElementById("createCancel"),
    panelToggle: document.getElementById("panelToggle"),
    settingsButton: document.getElementById("settingsButton"),
    detachButton: document.getElementById("detachButton"),
    toast: document.getElementById("toast"),
  };

  let state = null;
  let editingId = null;
  let confirmId = null;
  let confirmTimer = null;
  let selectedColor = "purple";
  let toastTimer = null;
  let busy = false;

  const COLOR_ORDER = ["purple", "blue", "turquoise", "green", "yellow", "orange", "red", "pink"];

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function send(type, payload = {}) {
    const message = { type, ...payload };
    if (contextTabId !== null) message.contextTabId = contextTabId;
    return browser.runtime.sendMessage(message);
  }

  function showNotice(text, tone = "info") {
    els.notice.hidden = !text;
    els.notice.textContent = text || "";
    els.notice.className = `notice ${tone}`;
  }

  function toast(text) {
    els.toast.textContent = text;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.hidden = true;
    }, 2400);
  }

  function setCreateError(text) {
    els.createError.hidden = !text;
    els.createError.textContent = text || "";
  }

  function blockedReason() {
    if (!state) return "正在读取页面信息…";
    if (state.incognito) return "隐私窗口不能使用容器，请切换到普通窗口。";
    if (!state.containersAvailable) return "Firefox 容器功能不可用，扩展无法隔离账号。";
    if (!state.siteKey) return "当前页面不是普通网页，仅支持 http / https 页面。";
    return "";
  }

  async function loadState() {
    const response = await send("state");
    if (!response?.ok) throw new Error(response?.error || "读取状态失败。");
    state = response;
    render();
  }

  function render() {
    if (!state) return;

    els.siteName.textContent = state.siteKey || "当前页面不支持";
    els.siteSub.textContent = state.siteKey
      ? `${state.profiles.length} 个账号 · 独立 Cookie 容器`
      : "仅支持 http / https 页面";
    els.count.textContent = String(state.profiles.length);

    const reason = blockedReason();
    showNotice(reason, reason && state.incognito ? "warning" : "info");

    els.list.replaceChildren();
    for (const profile of state.profiles) {
      els.list.appendChild(renderProfile(profile));
    }

    els.empty.hidden = state.profiles.length > 0;
    els.createToggle.disabled = Boolean(reason) || busy;
    if (reason && !els.createForm.hidden) {
      els.createForm.hidden = true;
    }

    els.panelToggle.checked = Boolean(state.settings?.panelEnabled);
    els.panelToggle.disabled = busy;

    if (isStandalone) els.detachButton.hidden = true;
  }

  function renderProfile(profile) {
    const active = profile.cookieStoreId === state.activeCookieStoreId;
    const missing = Boolean(profile.missing);
    const editing = editingId === profile.id;

    const li = el("li", "profile");
    if (active) li.classList.add("is-active");
    if (missing) li.classList.add("is-missing");

    const dot = el("span", "dot");
    dot.style.background = colorValue(profile.color);

    if (editing) {
      const main = el("div", "profile-main");
      main.appendChild(dot);

      const meta = el("div", "profile-meta");
      const box = el("div", "rename-box");
      const input = el("input", "rename-input");
      input.type = "text";
      input.maxLength = 24;
      input.value = profile.name;
      input.dataset.rename = profile.id;
      input.setAttribute("aria-label", "新的账号名称");
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          saveRename(profile);
        } else if (event.key === "Escape") {
          editingId = null;
          render();
        }
      });
      box.appendChild(input);
      meta.appendChild(box);
      main.appendChild(meta);

      const actions = el("div", "profile-actions");
      actions.appendChild(actionButton("保存", "repair", () => saveRename(profile)));
      actions.appendChild(actionButton("取消", "", () => {
        editingId = null;
        render();
      }));

      li.append(main, actions);
      queueMicrotask(() => {
        const target = li.querySelector(`[data-rename="${CSS.escape(profile.id)}"]`);
        if (target) {
          target.focus();
          target.select();
        }
      });
      return li;
    }

    const main = el("button", "profile-main");
    main.type = "button";
    main.disabled = busy;
    main.addEventListener("click", () => {
      if (missing) repairProfile(profile);
      else openProfile(profile);
    });

    main.appendChild(dot);

    const meta = el("div", "profile-meta");
    const nameLine = el("div", "profile-name-line");
    nameLine.appendChild(el("span", "profile-name", profile.name));

    if (active) nameLine.appendChild(el("span", "badge", "当前"));
    if (missing) nameLine.appendChild(el("span", "badge warning", "容器丢失"));
    meta.appendChild(nameLine);

    const subText = missing
      ? "容器已被删除，点击修复并重新登录"
      : active
        ? "当前标签页正在使用此容器"
        : "独立 Cookie 容器，可与其他账号同时在线";
    meta.appendChild(el("span", "profile-sub", subText));
    main.appendChild(meta);
    li.appendChild(main);

    const actions = el("div", "profile-actions");
    if (missing) {
      actions.appendChild(actionButton("修复", "repair", () => repairProfile(profile)));
    } else {
      actions.appendChild(actionButton("改名", "", () => {
        editingId = profile.id;
        confirmId = null;
        render();
      }));
      const isConfirm = confirmId === profile.id;
      actions.appendChild(actionButton(isConfirm ? "确认删除" : "删除", isConfirm ? "confirm" : "danger", () => {
        if (confirmId !== profile.id) {
          confirmId = profile.id;
          render();
          clearTimeout(confirmTimer);
          confirmTimer = setTimeout(() => {
            if (confirmId === profile.id) {
              confirmId = null;
              render();
            }
          }, 3000);
        } else {
          deleteProfile(profile);
        }
      }));
    }
    li.appendChild(actions);

    return li;
  }

  function actionButton(label, variant, handler) {
    const button = el("button", "action-button", label);
    button.type = "button";
    if (variant) button.classList.add(variant);
    button.disabled = busy;
    button.addEventListener("click", handler);
    return button;
  }

  async function openProfile(profile) {
    if (busy) return;
    const reason = blockedReason();
    if (reason) {
      toast(reason);
      return;
    }

    busy = true;
    render();
    try {
      const response = await send("openProfile", { profileId: profile.id });
      if (!response?.ok) throw new Error(response?.error || "打开失败。");
      if (!isStandalone) {
        window.close();
        return;
      }
      if (response.state) state = response.state;
      busy = false;
      render();
      toast("已切换到该账号的容器");
    } catch (error) {
      busy = false;
      render();
      toast(error.message || String(error));
    }
  }

  async function repairProfile(profile) {
    if (busy) return;
    busy = true;
    render();
    try {
      const response = await send("repairProfile", { profileId: profile.id });
      if (!response?.ok) throw new Error(response?.error || "修复失败。");
      if (response.state) state = response.state;
      else await loadState();
      busy = false;
      render();
      toast(response.message || "已修复容器");
    } catch (error) {
      busy = false;
      render();
      toast(error.message || String(error));
    }
  }

  async function saveRename(profile) {
    const input = document.querySelector(`[data-rename="${CSS.escape(profile.id)}"]`);
    const name = (input?.value || "").trim();
    if (!name) {
      toast("账号名称不能为空");
      return;
    }

    busy = true;
    render();
    try {
      const response = await send("renameProfile", { profileId: profile.id, name });
      if (!response?.ok) throw new Error(response?.error || "重命名失败。");
      if (response.state) state = response.state;
      editingId = null;
      busy = false;
      render();
      toast("已重命名");
    } catch (error) {
      busy = false;
      render();
      toast(error.message || String(error));
    }
  }

  async function deleteProfile(profile) {
    if (busy) return;
    busy = true;
    render();
    try {
      const response = await send("deleteProfile", { profileId: profile.id });
      if (!response?.ok) throw new Error(response?.error || "删除失败。");
      if (response.state) state = response.state;
      confirmId = null;
      busy = false;
      render();
      toast("账号及容器数据已删除");
    } catch (error) {
      busy = false;
      render();
      toast(error.message || String(error));
    }
  }

  async function createProfile(event) {
    event.preventDefault();
    if (busy) return;

    const reason = blockedReason();
    if (reason) {
      setCreateError(reason);
      return;
    }

    const name = els.nameInput.value.trim();
    if (!name) {
      setCreateError("请输入账号名称");
      els.nameInput.focus();
      return;
    }

    setCreateError("");
    busy = true;
    els.createSubmit.disabled = true;
    els.createSubmit.textContent = "创建中…";
    render();

    try {
      const response = await send("createProfile", {
        name,
        color: selectedColor,
        icon: "fingerprint",
        open: true,
      });
      if (!response?.ok) throw new Error(response?.error || "创建失败。");

      if (!isStandalone) {
        window.close();
        return;
      }

      if (response.state) state = response.state;
      busy = false;
      els.createSubmit.disabled = false;
      els.createSubmit.textContent = "创建并打开";
      els.nameInput.value = "";
      els.createForm.hidden = true;
      els.createToggle.hidden = false;
      render();
      toast("已创建账号容器并打开标签页");
    } catch (error) {
      busy = false;
      els.createSubmit.disabled = false;
      els.createSubmit.textContent = "创建并打开";
      render();
      setCreateError(error.message || String(error));
    }
  }

  function buildColorPicker() {
    for (const color of COLOR_ORDER) {
      const swatch = el("button", "swatch");
      swatch.type = "button";
      swatch.style.setProperty("--swatch", COLORS[color]);
      swatch.setAttribute("role", "radio");
      swatch.setAttribute("aria-label", color);
      swatch.setAttribute("aria-checked", color === selectedColor ? "true" : "false");
      swatch.addEventListener("click", () => {
        selectedColor = color;
        for (const item of els.colorPicker.querySelectorAll(".swatch")) {
          item.setAttribute("aria-checked", item === swatch ? "true" : "false");
        }
      });
      els.colorPicker.appendChild(swatch);
    }
  }

  els.createToggle.addEventListener("click", () => {
    const reason = blockedReason();
    if (reason) {
      toast(reason);
      return;
    }
    els.createForm.hidden = false;
    els.createToggle.hidden = true;
    setCreateError("");
    els.nameInput.focus();
  });

  els.createCancel.addEventListener("click", () => {
    els.createForm.hidden = true;
    els.createToggle.hidden = false;
    setCreateError("");
  });

  els.createForm.addEventListener("submit", createProfile);

  els.panelToggle.addEventListener("change", async () => {
    const enabled = els.panelToggle.checked;
    try {
      const response = await send("updateSettings", { panelEnabled: enabled });
      if (!response?.ok) throw new Error(response?.error || "设置失败。");
      if (state) state.settings = response.settings;
      toast(enabled ? "已开启网页悬浮面板" : "已关闭网页悬浮面板");
    } catch (error) {
      els.panelToggle.checked = !enabled;
      toast(error.message || String(error));
    }
  });

  els.settingsButton.addEventListener("click", () => {
    els.panelToggle.focus();
    els.panelToggle.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });

  els.detachButton.addEventListener("click", async () => {
    try {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      const suffix = tab?.id ? `?tabId=${encodeURIComponent(tab.id)}` : "";
      await browser.tabs.create({
        url: browser.runtime.getURL(`popup/popup.html${suffix}`),
        active: true,
      });
      window.close();
    } catch (error) {
      toast(error.message || String(error));
    }
  });

  buildColorPicker();
  loadState().catch((error) => {
    els.siteName.textContent = "读取失败";
    showNotice(error.message || String(error), "error");
  });
})();
