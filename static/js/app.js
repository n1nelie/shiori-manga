import { api } from "./api.js";
import { copyToClipboard, localDatetimeToIso, showToast } from "./utils.js";
import {
  renderAuthScreen,
  renderCatalogView,
  renderClearDataModal,
  renderEditHistoryModal,
  renderEditMangaModal,
  renderHistoryView,
  renderLogChapterModal,
  renderMangaDetailView,
  renderPublicShareView,
  renderQuickAddModal,
  renderRecoveryKeyModal,
  renderSettingsView,
  renderShell,
} from "./views.js";

const appEl = document.getElementById("app");
const modalRoot = document.getElementById("modal-root");

const state = {
  appName: "Shiori",
  initialized: true,
  user: null,
  authMode: "login",
  authInviteCode: "",
  authResetToken: "",
  authError: "",

  route: "catalog", // catalog | history | settings | detail | share
  detailId: null,
  shareToken: null,

  // Catalog state
  catalogLoading: false,
  focusSearchPending: false,
  mangaItems: [],
  allMangaCache: [],
  counts: null,
  filters: {
    status: "all",
    media_type: "all",
    q: "",
    sort: "last_read",
  },

  // Detail state
  detailData: null,

  // History state
  historyLoading: false,
  historyItems: [],

  // Settings state
  shareSettings: null,
  invitesData: null,
  recoveryKey: "",
  recoveryVisible: false,

  // Public share state
  publicShareData: null,
  publicShareError: "",
  publicFilterType: "all",
  publicFilterStatus: "all",
  publicSubTab: "catalog",

  // Pending quick-add URL (e.g., arriving via Android Share / iOS Shortcut / Bookmarklet)
  pendingQuickAdd: null,

  // Active modal
  modal: null,
};

let searchDebounce = null;

function parseRouteFromLocation() {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  const shareMatch = path.match(/^\/share\/([^/]+)$/);
  if (shareMatch) {
    state.route = "share";
    state.shareToken = decodeURIComponent(shareMatch[1]);
    return;
  }

  if (path === "/register") {
    state.authMode = "register";
    state.authInviteCode = params.get("invite") || "";
  }

  if (path === "/reset-password") {
    state.authMode = "reset";
    state.authResetToken = params.get("token") || "";
  }

  if (path === "/quick-add") {
    const rawUrl = params.get("url") || "";
    const sharedTitle = params.get("title") || "";
    const sharedText = params.get("text") || "";
    // On Android Share Target, sometimes the URL arrives inside `text` instead of `url`
    let resolvedUrl = rawUrl;
    if (!resolvedUrl && sharedText) {
      const m = sharedText.match(/https?:\/\/\S+/);
      if (m) resolvedUrl = m[0];
    }
    state.pendingQuickAdd = {
      url: resolvedUrl,
      shared_title: sharedTitle,
      shared_text: sharedText,
    };
    state.route = "catalog";
    return;
  }

  const mangaMatch = path.match(/^\/manga\/(\d+)$/);
  if (mangaMatch) {
    state.route = "detail";
    state.detailId = Number(mangaMatch[1]);
    return;
  }

  if (path === "/history") {
    state.route = "history";
    return;
  }
  if (path === "/settings") {
    state.route = "settings";
    return;
  }
  state.route = "catalog";
}

function navigate(path, { replace = false } = {}) {
  if (replace) {
    history.replaceState({}, "", path);
  } else if (window.location.pathname + window.location.search !== path) {
    history.pushState({}, "", path);
  }
  parseRouteFromLocation();
  loadCurrentRoute();
}

async function boot() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  parseRouteFromLocation();

  if (state.route === "share") {
    await loadPublicShare();
    return;
  }

  try {
    const status = await api.authStatus();
    state.appName = status.app_name || "Shiori";
    state.initialized = status.initialized;
    state.user = status.user;
    if (!state.initialized) {
      state.authMode = "setup";
    }
  } catch (err) {
    state.authError = err.message;
  }

  if (!state.user || state.authMode === "reset") {
    render();
    return;
  }

  await loadCurrentRoute();

  if (state.pendingQuickAdd) {
    const payload = state.pendingQuickAdd;
    state.pendingQuickAdd = null;
    history.replaceState({}, "", "/");
    openQuickAddModal(payload);
  }
}

async function loadPublicShare() {
  state.publicShareData = null;
  state.publicShareError = "";
  render();
  try {
    state.publicShareData = await api.getPublicShare(state.shareToken);
  } catch (err) {
    state.publicShareError = err.message || "Не удалось загрузить каталог";
  }
  render();
}

async function loadCurrentRoute() {
  if (!state.user || state.authMode === "reset") {
    render();
    return;
  }

  if (state.route === "catalog") {
    await loadCatalog();
  } else if (state.route === "detail" && state.detailId) {
    await loadDetail(state.detailId);
  } else if (state.route === "history") {
    await loadHistory();
  } else if (state.route === "settings") {
    await loadSettings();
  }
}

async function loadCatalog() {
  state.catalogLoading = true;
  render();
  try {
    const data = await api.listManga(state.filters);
    state.mangaItems = data.items || [];
    state.counts = data.counts || null;
    if (
      state.filters.status === "all" &&
      state.filters.media_type === "all" &&
      !state.filters.q
    ) {
      state.allMangaCache = state.mangaItems;
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    state.catalogLoading = false;
    render();
  }
}

async function ensureAllMangaCache() {
  try {
    const data = await api.listManga({ sort: "last_read" });
    state.allMangaCache = data.items || [];
  } catch {
    // ignore
  }
}

async function loadDetail(id) {
  try {
    state.detailData = await api.getManga(id);
    render();
  } catch (err) {
    showToast(err.message, "error");
    navigate("/");
  }
}

async function loadHistory() {
  state.historyLoading = true;
  render();
  try {
    const data = await api.listHistory(120);
    state.historyItems = data.items || [];
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    state.historyLoading = false;
    render();
  }
}

async function loadSettings() {
  state.recoveryVisible = false;
  render();
  try {
    const reqs = [api.getShareSettings(), api.getRecoveryKey()];
    if (state.user.role === "admin") reqs.push(api.listInvites());
    const [shareData, recoveryData, invitesData] = await Promise.all(reqs);
    state.shareSettings = shareData;
    state.recoveryKey = recoveryData?.recovery_key || "";
    if (invitesData) state.invitesData = invitesData;
  } catch (err) {
    showToast(err.message, "error");
  }
  render();
}

function render() {
  if (state.route === "share") {
    if (state.publicShareData?.owner_name) {
      document.title = `Библиотека пользователя - ${state.publicShareData.owner_name} — ${state.appName}`;
    }
    appEl.innerHTML = renderPublicShareView({
      data: state.publicShareData,
      error: state.publicShareError,
      filterType: state.publicFilterType,
      filterStatus: state.publicFilterStatus,
      subTab: state.publicSubTab,
      appName: state.appName,
    });
    bindPublicShareEvents();
    return;
  }

  document.title = `${state.appName} — Трекер манги и манхвы`;

  if (!state.user || state.authMode === "reset") {
    appEl.innerHTML = renderAuthScreen({
      initialized: state.initialized,
      mode: state.authMode,
      inviteCode: state.authInviteCode,
      resetToken: state.authResetToken,
      error: state.authError,
      appName: state.appName,
    });
    bindAuthEvents();
    return;
  }

  let contentHtml = "";
  let activeTab = state.route;

  if (state.route === "catalog") {
    contentHtml = renderCatalogView({
      items: state.mangaItems,
      counts: state.counts,
      filters: state.filters,
      loading: state.catalogLoading,
    });
  } else if (state.route === "detail" && state.detailData) {
    activeTab = "catalog";
    contentHtml = renderMangaDetailView(state.detailData);
  } else if (state.route === "history") {
    contentHtml = renderHistoryView({
      items: state.historyItems,
      loading: state.historyLoading,
    });
  } else if (state.route === "settings") {
    contentHtml = renderSettingsView({
      user: state.user,
      share: state.shareSettings,
      invitesData: state.invitesData,
      recoveryKey: state.recoveryKey,
      recoveryVisible: state.recoveryVisible,
    });
  }

  const activeEl = document.activeElement;
  const wasSearchFocused = Boolean(activeEl && activeEl.id === "catalog-search");
  const prevSelStart = wasSearchFocused ? activeEl.selectionStart : null;
  const prevSelEnd = wasSearchFocused ? activeEl.selectionEnd : null;
  const shouldFocusSearch = state.route === "catalog" && (state.focusSearchPending || wasSearchFocused);

  const searchActive = state.route === "catalog" && Boolean((state.filters.q || "").trim());

  appEl.innerHTML = renderShell({
    appName: state.appName,
    user: state.user,
    activeTab,
    searchActive,
    contentHtml,
  });

  bindShellEvents();
  if (state.route === "catalog") bindCatalogEvents();
  if (state.route === "detail") bindDetailEvents();
  if (state.route === "history") bindHistoryEvents();
  if (state.route === "settings") bindSettingsEvents();

  if (shouldFocusSearch) {
    const input = document.getElementById("catalog-search");
    if (input) {
      input.focus({ preventScroll: true });
      const pos = prevSelStart !== null ? prevSelStart : input.value.length;
      const end = prevSelEnd !== null ? prevSelEnd : pos;
      try {
        input.setSelectionRange(pos, end);
      } catch {
        // Некоторые мобильные браузеры могут не поддерживать setSelectionRange
      }
    }
    if (!state.catalogLoading) {
      state.focusSearchPending = false;
    }
  }
}

function renderModal() {
  if (!state.modal) {
    modalRoot.innerHTML = "";
    return;
  }

  const alreadyOpen = Boolean(modalRoot.querySelector(".modal-backdrop"));

  if (state.modal.type === "quick-add") {
    modalRoot.innerHTML = renderQuickAddModal({
      state: state.modal,
      allManga: state.allMangaCache,
    });
    bindQuickAddModalEvents();
  } else if (state.modal.type === "log-chapter") {
    modalRoot.innerHTML = renderLogChapterModal({ manga: state.modal.manga });
    bindLogChapterModalEvents();
  } else if (state.modal.type === "edit-history") {
    modalRoot.innerHTML = renderEditHistoryModal({ entry: state.modal.entry });
    bindEditHistoryModalEvents();
  } else if (state.modal.type === "edit-manga") {
    modalRoot.innerHTML = renderEditMangaModal({
      manga: state.modal.manga,
      shikiResults: state.modal.shikiResults || [],
    });
    bindEditMangaModalEvents();
  } else if (state.modal.type === "clear-data") {
    modalRoot.innerHTML = renderClearDataModal();
    bindClearDataModalEvents();
  } else if (state.modal.type === "recovery-key") {
    modalRoot.innerHTML = renderRecoveryKeyModal({
      recoveryKey: state.modal.recoveryKey,
      title: state.modal.title,
    });
    const copyBtn = document.getElementById("copy-recovery-key-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", () => copyToClipboard(copyBtn.dataset.key, "Код восстановления скопирован"));
    }
  }

  if (alreadyOpen) {
    const bd = modalRoot.querySelector(".modal-backdrop");
    if (bd) bd.classList.add("no-anim");
  }

  modalRoot.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", (e) => {
      if (el.classList.contains("modal-backdrop") && e.target !== el) return;
      closeModal();
    });
  });
}

function closeModal() {
  state.modal = null;
  renderModal();
}

/* ---------- Auth Events ---------- */
function bindAuthEvents() {
  appEl.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.authMode = btn.dataset.authMode;
      state.authError = "";
      render();
    });
  });

  const form = document.getElementById("auth-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    state.authError = "";
    const fd = new FormData(form);
    const mode = form.dataset.mode;
    try {
      let res;
      if (mode === "setup") {
        res = await api.setup({
          username: fd.get("username"),
          display_name: fd.get("display_name"),
          password: fd.get("password"),
        });
      } else if (mode === "register") {
        res = await api.register({
          invite_code: fd.get("invite_code"),
          username: fd.get("username"),
          display_name: fd.get("display_name"),
          password: fd.get("password"),
        });
      } else if (mode === "recover") {
        res = await api.recoverWithKey({
          username: fd.get("username"),
          recovery_key: fd.get("recovery_key"),
          new_password: fd.get("password"),
        });
      } else if (mode === "reset") {
        res = await api.resetByToken({
          token: fd.get("token"),
          new_password: fd.get("password"),
        });
      } else {
        res = await api.login({
          username: fd.get("username"),
          password: fd.get("password"),
        });
      }
      state.user = res.user;
      state.initialized = true;
      state.authMode = "login";
      state.authResetToken = "";
      showToast(`Добро пожаловать, ${res.user.display_name}!`, "success");
      if (state.pendingQuickAdd) {
        const pending = state.pendingQuickAdd;
        state.pendingQuickAdd = null;
        await loadCatalog();
        history.replaceState({}, "", "/");
        openQuickAddModal(pending);
      } else {
        navigate("/", { replace: true });
        if (res.recovery_key) {
          state.modal = {
            type: "recovery-key",
            recoveryKey: res.recovery_key,
            title:
              mode === "recover" || mode === "reset"
                ? "Пароль обновлён — сохраните новый код"
                : "Сохраните код восстановления",
          };
          renderModal();
        }
      }
    } catch (err) {
      state.authError = err.message;
      render();
    }
  });
}

/* ---------- Shell & Navigation ---------- */
function bindShellEvents() {
  appEl.querySelectorAll("[data-nav]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      state.focusSearchPending = false;
      const target = el.dataset.nav;
      if (target === "catalog") navigate("/");
      else if (target === "history") navigate("/history");
      else if (target === "settings") navigate("/settings");
    });
  });

  appEl.querySelectorAll("[data-focus-search]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (state.route !== "catalog") {
        state.focusSearchPending = true;
        navigate("/");
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      const input = document.getElementById("catalog-search");
      if (input) {
        input.focus({ preventScroll: true });
        try {
          input.setSelectionRange(input.value.length, input.value.length);
        } catch {
          // Игнорируем ограничение выделения
        }
      }
    });
  });

  appEl.querySelectorAll("[data-open-quick-add]").forEach((btn) => {
    btn.addEventListener("click", () => openQuickAddModal());
  });
}

/* ---------- Catalog Events ---------- */
function bindCatalogEvents() {
  const searchInput = document.getElementById("catalog-search");
  if (searchInput) {
    searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      const val = searchInput.value;
      searchDebounce = setTimeout(() => {
        state.filters.q = val;
        loadCatalog();
      }, 240);
    });
  }

  const sortSelect = document.getElementById("catalog-sort");
  if (sortSelect) {
    sortSelect.addEventListener("change", () => {
      state.filters.sort = sortSelect.value;
      loadCatalog();
    });
  }

  appEl.querySelectorAll("[data-filter-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filters.media_type = btn.dataset.filterType;
      loadCatalog();
    });
  });

  appEl.querySelectorAll("[data-filter-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filters.status = btn.dataset.filterStatus;
      loadCatalog();
    });
  });

  appEl.querySelectorAll("[data-open-manga]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      navigate(`/manga/${el.dataset.openManga}`);
    });
  });

  appEl.querySelectorAll("[data-inc-manga]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.incManga);
      btn.disabled = true;
      try {
        const res = await api.incrementChapter(id);
        showToast(`${res.manga.title}: глава ${res.manga.current_chapter}`, "success");
        await loadCatalog();
      } catch (err) {
        showToast(err.message, "error");
        btn.disabled = false;
      }
    });
  });
}

/* ---------- Detail Events ---------- */
function bindDetailEvents() {
  const manga = state.detailData?.manga;
  if (!manga) return;

  const incBtn = appEl.querySelector("[data-detail-inc]");
  if (incBtn) {
    incBtn.addEventListener("click", async () => {
      incBtn.disabled = true;
      try {
        const res = await api.incrementChapter(manga.id);
        showToast(`Отмечена глава ${res.manga.current_chapter}`, "success");
        await loadDetail(manga.id);
      } catch (err) {
        showToast(err.message, "error");
        incBtn.disabled = false;
      }
    });
  }

  appEl.querySelectorAll("[data-open-log-chapter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.modal = { type: "log-chapter", manga };
      renderModal();
    });
  });

  const editBtn = appEl.querySelector("[data-open-edit-manga]");
  if (editBtn) {
    editBtn.addEventListener("click", () => {
      state.modal = { type: "edit-manga", manga, shikiResults: [] };
      renderModal();
    });
  }

  appEl.querySelectorAll("[data-quick-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api.updateManga(manga.id, { status: btn.dataset.quickStatus });
        await loadDetail(manga.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  appEl.querySelectorAll("[data-quick-rating]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const val = Number(btn.dataset.quickRating);
      const next = manga.rating === val ? 0 : val;
      try {
        await api.updateManga(manga.id, { rating: next });
        await loadDetail(manga.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  const saveNotesBtn = document.getElementById("save-notes-btn");
  if (saveNotesBtn) {
    saveNotesBtn.addEventListener("click", async () => {
      const notes = document.getElementById("detail-notes")?.value || "";
      try {
        await api.updateManga(manga.id, { notes });
        showToast("Заметка сохранена", "success");
        await loadDetail(manga.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  appEl.querySelectorAll("[data-edit-history]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const hid = Number(btn.dataset.editHistory);
      const entry = (state.detailData.history || []).find((h) => h.id === hid);
      if (entry) {
        state.modal = { type: "edit-history", entry };
        renderModal();
      }
    });
  });

  appEl.querySelectorAll("[data-delete-history]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const hid = Number(btn.dataset.deleteHistory);
      if (!confirm("Удалить эту запись из истории?")) return;
      try {
        await api.deleteHistory(hid);
        showToast("Запись удалена", "success");
        await loadDetail(manga.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });
}

/* ---------- History View Events ---------- */
function bindHistoryEvents() {
  appEl.querySelectorAll("[data-open-manga]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      navigate(`/manga/${el.dataset.openManga}`);
    });
  });
}

/* ---------- Settings Events ---------- */
function bindSettingsEvents() {
  appEl.querySelectorAll("[data-share-mode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        state.shareSettings = await api.updateShareSettings(btn.dataset.shareMode);
        showToast("Настройки доступа обновлены", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  const regenBtn = document.getElementById("regen-share-btn");
  if (regenBtn) {
    regenBtn.addEventListener("click", async () => {
      if (!confirm("Старая ссылка перестанет работать. Создать новую?")) return;
      try {
        state.shareSettings = await api.regenerateShareToken();
        showToast("Новая ссылка создана", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  appEl.querySelectorAll("[data-copy-text]").forEach((btn) => {
    btn.addEventListener("click", () => copyToClipboard(btn.dataset.copyText));
  });

  const inviteForm = document.getElementById("create-invite-form");
  if (inviteForm) {
    inviteForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(inviteForm);
      try {
        const res = await api.createInvite({
          note: fd.get("note") || "",
          max_uses: Number(fd.get("max_uses") || 1),
          expires_days: Number(fd.get("expires_days") || 14),
        });
        const inviteUrl = `${window.location.origin}/register?invite=${encodeURIComponent(res.invite.code)}`;
        await copyToClipboard(inviteUrl, "Инвайт создан и ссылка скопирована!");
        await loadSettings();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  appEl.querySelectorAll("[data-revoke-invite]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await api.revokeInvite(Number(btn.dataset.revokeInvite));
        showToast("Инвайт отозван", "success");
        await loadSettings();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  appEl.querySelectorAll("[data-admin-reset-user]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = Number(btn.dataset.adminResetUser);
      const uname = btn.dataset.adminResetName || "";
      if (!confirm(`Создать одноразовую ссылку сброса пароля (24 ч) для @${uname}?`)) return;
      try {
        const res = await api.createUserResetLink(uid);
        const resetUrl = `${window.location.origin}/reset-password?token=${encodeURIComponent(res.token)}`;
        await copyToClipboard(resetUrl, `Ссылка сброса для @${res.username} скопирована!`);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  });

  const openClearBtn = document.getElementById("open-clear-data-btn");
  if (openClearBtn) {
    openClearBtn.addEventListener("click", () => {
      state.modal = { type: "clear-data" };
      renderModal();
    });
  }

  const toggleRecBtn = document.getElementById("toggle-recovery-btn");
  const secretDisplay = document.getElementById("recovery-secret-display");
  const toggleRecovery = () => {
    state.recoveryVisible = !state.recoveryVisible;
    render();
  };
  if (toggleRecBtn) toggleRecBtn.addEventListener("click", toggleRecovery);
  if (secretDisplay) secretDisplay.addEventListener("click", toggleRecovery);

  const copyRecBtn = document.getElementById("copy-settings-recovery-btn");
  if (copyRecBtn) {
    copyRecBtn.addEventListener("click", () => {
      if (state.recoveryKey) copyToClipboard(state.recoveryKey, "Код восстановления скопирован");
    });
  }

  const regenRecBtn = document.getElementById("regen-recovery-btn");
  if (regenRecBtn) {
    regenRecBtn.addEventListener("click", async () => {
      if (!confirm("Выпустить новый код восстановления? Старый код перестанет работать.")) return;
      try {
        const res = await api.regenerateRecoveryKey();
        state.recoveryKey = res.recovery_key;
        state.recoveryVisible = true;
        render();
        showToast("Новый код восстановления создан", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  const exportBtn = document.getElementById("export-backup-btn");
  if (exportBtn) {
    exportBtn.addEventListener("click", async () => {
      try {
        const data = await api.exportBackup();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `shiori-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
        showToast("Бэкап скачан", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  const importInput = document.getElementById("import-backup-input");
  if (importInput) {
    importInput.addEventListener("change", async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        const res = await api.importBackup(json);
        showToast(`Импортировано: ${res.imported_manga} тайтлов, ${res.imported_history} записей`, "success");
      } catch (err) {
        showToast(err.message || "Не удалось прочитать JSON", "error");
      } finally {
        importInput.value = "";
      }
    });
  }

  const profileForm = document.getElementById("profile-form");
  if (profileForm) {
    profileForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(profileForm);
      try {
        const res = await api.updateProfile({ display_name: fd.get("display_name") });
        state.user = res.user;
        showToast("Имя обновлено", "success");
        render();
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  const passForm = document.getElementById("password-form");
  if (passForm) {
    passForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(passForm);
      try {
        await api.changePassword({
          current_password: fd.get("current_password"),
          new_password: fd.get("new_password"),
        });
        passForm.reset();
        showToast("Пароль успешно изменён", "success");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  const logoutBtn = document.getElementById("logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      await api.logout();
      state.user = null;
      state.mangaItems = [];
      state.allMangaCache = [];
      navigate("/", { replace: true });
    });
  }
}

/* ---------- Public Share Events ---------- */
function bindPublicShareEvents() {
  appEl.querySelectorAll("[data-pub-type]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.publicFilterType = btn.dataset.pubType;
      render();
    });
  });
  appEl.querySelectorAll("[data-pub-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.publicFilterStatus = btn.dataset.pubStatus;
      render();
    });
  });
  appEl.querySelectorAll("[data-pub-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.publicSubTab = btn.dataset.pubTab;
      render();
    });
  });
}

function findDuplicateInCatalog({ shikimori_id, title, alt_titles }) {
  const norm = (s) => (s || "").toLowerCase().replace(/[^\wа-яё]+/gi, " ").trim();
  const nTitle = norm(title);
  const nAlt = norm(alt_titles);

  for (const item of state.allMangaCache) {
    if (shikimori_id && item.shikimori_id && String(item.shikimori_id) === String(shikimori_id)) {
      return item;
    }
    const iTitle = norm(item.title);
    const iAlt = norm(item.alt_titles);
    if (nTitle && (nTitle === iTitle || (iAlt && nTitle === iAlt))) {
      return item;
    }
    if (nAlt && (nAlt === iTitle || (iAlt && nAlt === iAlt))) {
      return item;
    }
  }
  return null;
}

/* ---------- Quick Add Modal ---------- */
async function openQuickAddModal(initial = null) {
  await ensureAllMangaCache();
  const initUrl = initial?.url || "";
  state.modal = {
    type: "quick-add",
    tab: "url",
    url: initUrl,
    shared_title: initial?.shared_title || "",
    shared_text: initial?.shared_text || "",
    parsing: false,
    parsed: null,
    selectedMangaId: null,
    duplicateMatch: null,
    replaceCover: true,
    shikimoriQuery: "",
    shikimoriResults: [],
    searchingShiki: false,
    form: {
      title: "",
      alt_titles: "",
      media_type: "manga",
      shikimori_id: null,
      cover_url: "",
      status: "reading",
      volume: "",
      chapter: "",
      source_name: "",
      url: initUrl,
      note: "",
    },
  };
  renderModal();
  if (initUrl) {
    await runQuickAddParse();
  }
}

function syncQuickAddFormFromDOM() {
  const m = state.modal;
  if (!m || m.type !== "quick-add") return;
  const formEl = document.getElementById("qa-submit-form");
  if (!formEl) return;
  const fd = new FormData(formEl);
  for (const key of ["title", "media_type", "status", "cover_url", "volume", "chapter", "source_name", "url", "note"]) {
    if (fd.has(key)) m.form[key] = fd.get(key);
  }
  const urlInp = document.getElementById("qa-url-input");
  if (urlInp) m.url = urlInp.value;
  const shikiInp = document.getElementById("qa-shiki-input");
  if (shikiInp) m.shikimoriQuery = shikiInp.value;
}

async function runQuickAddParse() {
  const m = state.modal;
  if (!m || m.type !== "quick-add") return;
  syncQuickAddFormFromDOM();
  if (!m.url.trim()) {
    showToast("Вставьте ссылку на главу", "error");
    return;
  }
  m.parsing = true;
  renderModal();
  try {
    const res = await api.parseUrl({
      url: m.url.trim(),
      shared_title: m.shared_title || "",
      shared_text: m.shared_text || "",
    });
    m.parsed = res;
    m.form.url = res.url || m.url.trim();
    m.form.source_name = res.source_name || "";
    if (res.volume !== null && res.volume !== undefined) m.form.volume = res.volume;
    if (res.chapter !== null && res.chapter !== undefined) m.form.chapter = res.chapter;

    if (res.matched_manga) {
      m.selectedMangaId = res.matched_manga.id;
    } else {
      m.selectedMangaId = null;
      if (res.guessed_title) {
        m.form.title = res.guessed_title;
        m.shikimoriQuery = res.guessed_title;
      }
      if (res.og_image && !m.form.cover_url) {
        m.form.cover_url = res.og_image;
      }
      m.shikimoriResults = res.shikimori_suggestions || [];
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    m.parsing = false;
    renderModal();
  }
}

async function runQuickAddShikimoriSearch() {
  const m = state.modal;
  if (!m || m.type !== "quick-add") return;
  syncQuickAddFormFromDOM();
  const q = m.shikimoriQuery.trim();
  if (!q) return;
  m.searchingShiki = true;
  renderModal();
  try {
    const res = await api.searchShikimori(q, 8);
    m.shikimoriResults = res.results || [];
    if (!m.shikimoriResults.length) {
      showToast("На Shikimori ничего не найдено — можно заполнить вручную");
    }
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    m.searchingShiki = false;
    renderModal();
  }
}

function bindQuickAddModalEvents() {
  const m = state.modal;
  if (!m) return;

  modalRoot.querySelectorAll("[data-qa-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      m.tab = btn.dataset.qaTab;
      if (m.tab === "search") m.selectedMangaId = null;
      renderModal();
    });
  });

  const pasteBtn = document.getElementById("qa-paste-btn");
  if (pasteBtn) {
    pasteBtn.addEventListener("click", async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (text) {
          m.url = text.trim();
          renderModal();
          await runQuickAddParse();
        }
      } catch {
        showToast("Нажмите на поле и вставьте ссылку вручную", "info");
      }
    });
  }

  const parseBtn = document.getElementById("qa-parse-btn");
  if (parseBtn) {
    parseBtn.addEventListener("click", () => runQuickAddParse());
  }

  const urlInput = document.getElementById("qa-url-input");
  if (urlInput) {
    urlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runQuickAddParse();
      }
    });
  }

  modalRoot.querySelectorAll("[data-qa-select-existing]").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      m.selectedMangaId = Number(btn.dataset.qaSelectExisting);
      renderModal();
    });
  });

  const targetSelect = document.getElementById("qa-target-select");
  if (targetSelect) {
    targetSelect.addEventListener("change", () => {
      syncQuickAddFormFromDOM();
      m.selectedMangaId = targetSelect.value === "new" ? null : Number(targetSelect.value);
      renderModal();
    });
  }

  const shikiBtn = document.getElementById("qa-shiki-btn");
  if (shikiBtn) {
    shikiBtn.addEventListener("click", () => runQuickAddShikimoriSearch());
  }

  const shikiInput = document.getElementById("qa-shiki-input");
  if (shikiInput) {
    shikiInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runQuickAddShikimoriSearch();
      }
    });
  }

  modalRoot.querySelectorAll("[data-qa-pick-shiki]").forEach((btn) => {
    btn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      const item = m.shikimoriResults[Number(btn.dataset.qaPickShiki)];
      if (!item) return;
      m.form.title = item.title;
      m.form.alt_titles = item.alt_titles || "";
      m.form.media_type = item.media_type || "manga";
      m.form.shikimori_id = item.shikimori_id;
      m.form.cover_url = item.cover_url || "";

      const dup = findDuplicateInCatalog(item);
      if (dup) {
        m.duplicateMatch = dup;
        m.selectedMangaId = dup.id;
        m.replaceCover = true;
        renderModal();
        showToast(`Найдено в библиотеке: «${dup.title}» — обновим существующий тайтл`, "info");
      } else {
        m.duplicateMatch = null;
        m.selectedMangaId = null;
        renderModal();
        showToast(`Выбрано: ${item.title} (${item.media_type === "manhwa" ? "Манхва" : item.media_type === "manhua" ? "Маньхуа" : "Манга"})`, "success");
      }
    });
  });

  const forceNewBtn = document.getElementById("qa-force-new-btn");
  if (forceNewBtn) {
    forceNewBtn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      m.selectedMangaId = null;
      renderModal();
    });
  }

  const useExistingBtn = document.getElementById("qa-use-existing-btn");
  if (useExistingBtn && m.duplicateMatch) {
    useExistingBtn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      m.selectedMangaId = m.duplicateMatch.id;
      renderModal();
    });
  }

  const clearTargetBtn = document.getElementById("qa-clear-target-btn");
  if (clearTargetBtn) {
    clearTargetBtn.addEventListener("click", () => {
      syncQuickAddFormFromDOM();
      m.selectedMangaId = null;
      renderModal();
    });
  }

  const replaceCoverCb = document.getElementById("qa-replace-cover");
  if (replaceCoverCb) {
    replaceCoverCb.addEventListener("change", () => {
      m.replaceCover = replaceCoverCb.checked;
    });
  }

  const submitForm = document.getElementById("qa-submit-form");
  if (submitForm) {
    submitForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncQuickAddFormFromDOM();
      const vol = m.form.volume !== "" ? Number(m.form.volume) : null;
      const chap = m.form.chapter !== "" ? Number(m.form.chapter) : 0;

      try {
        if (m.selectedMangaId) {
          const res = await api.logChapter(m.selectedMangaId, {
            volume: vol,
            chapter: chap,
            url: m.form.url || "",
            source_name: m.form.source_name || "",
            note: m.form.note || "",
            cover_url: m.form.cover_url || null,
            replace_cover: Boolean(m.replaceCover && m.form.cover_url),
            shikimori_id: m.form.shikimori_id || null,
            alt_titles: m.form.alt_titles || null,
            media_type: m.replaceCover ? m.form.media_type || null : null,
          });
          closeModal();
          showToast(`Обновлено: ${res.manga.title} (Гл. ${res.manga.current_chapter})`, "success");
          await loadCurrentRoute();
        } else {
          const res = await api.createManga({
            title: m.form.title,
            alt_titles: m.form.alt_titles || "",
            media_type: m.form.media_type || "manga",
            shikimori_id: m.form.shikimori_id || null,
            cover_url: m.form.cover_url || "",
            status: m.form.status || "reading",
            current_volume: vol,
            current_chapter: chap,
            last_url: m.form.url || "",
            last_source: m.form.source_name || "",
            notes: m.form.note || "",
            log_initial_history: true,
          });
          closeModal();
          showToast(`Добавлено: ${res.manga.title}`, "success");
          await loadCurrentRoute();
        }
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }
}

function bindClearDataModalEvents() {
  const form = document.getElementById("clear-data-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const mode = fd.get("mode");
    const password = fd.get("password");
    try {
      const res = await api.clearAccountData({ mode, password });
      closeModal();
      state.mangaItems = [];
      state.allMangaCache = [];
      state.historyItems = [];
      if (res.mode === "all") {
        showToast(`Библиотека очищена (удалено тайтлов: ${res.deleted_manga}, записей: ${res.deleted_history})`, "success");
      } else {
        showToast(`История чтения очищена (удалено записей: ${res.deleted_history})`, "success");
      }
      await loadCurrentRoute();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

/* ---------- Log Chapter Modal ---------- */
function bindLogChapterModalEvents() {
  const parseBtn = document.getElementById("lc-parse-btn");
  const parseInput = document.getElementById("lc-parse-url");
  const form = document.getElementById("log-chapter-form");

  if (parseBtn && parseInput && form) {
    parseBtn.addEventListener("click", async () => {
      const url = parseInput.value.trim();
      if (!url) return;
      parseBtn.disabled = true;
      try {
        const res = await api.parseUrl({ url });
        if (res.volume !== null && res.volume !== undefined) form.elements.volume.value = res.volume;
        if (res.chapter !== null && res.chapter !== undefined) form.elements.chapter.value = res.chapter;
        if (res.source_name) form.elements.source_name.value = res.source_name;
        form.elements.url.value = res.url || url;
        showToast("Ссылка разобрана", "success");
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        parseBtn.disabled = false;
      }
    });
  }

  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const mangaId = Number(form.dataset.mangaId);
      const fd = new FormData(form);
      const volRaw = fd.get("volume");
      try {
        await api.logChapter(mangaId, {
          volume: volRaw !== "" ? Number(volRaw) : null,
          chapter: Number(fd.get("chapter")),
          url: fd.get("url") || "",
          source_name: fd.get("source_name") || "",
          note: fd.get("note") || "",
          read_at: localDatetimeToIso(fd.get("read_at")),
        });
        closeModal();
        showToast("Глава добавлена в историю", "success");
        await loadDetail(mangaId);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }
}

/* ---------- Edit History Modal ---------- */
function bindEditHistoryModalEvents() {
  const form = document.getElementById("edit-history-form");
  if (!form) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const hid = Number(form.dataset.historyId);
    const fd = new FormData(form);
    const volRaw = fd.get("volume");
    try {
      const res = await api.updateHistory(hid, {
        volume: volRaw === "" ? -1 : Number(volRaw),
        chapter: Number(fd.get("chapter")),
        source_name: fd.get("source_name") || "",
        url: fd.get("url") || "",
        note: fd.get("note") || "",
        read_at: localDatetimeToIso(fd.get("read_at")),
      });
      closeModal();
      showToast("Запись обновлена", "success");
      await loadDetail(res.manga.id);
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

/* ---------- Edit Manga Modal ---------- */
function bindEditMangaModalEvents() {
  const m = state.modal;
  const form = document.getElementById("edit-manga-form");
  if (!m || !form) return;

  const coverFile = document.getElementById("edit-cover-file");
  if (coverFile) {
    coverFile.addEventListener("change", async () => {
      const file = coverFile.files?.[0];
      if (!file) return;
      try {
        const res = await api.uploadCover(m.manga.id, file);
        m.manga = res.manga;
        showToast("Обложка загружена", "success");
        renderModal();
        if (state.route === "detail") await loadDetail(m.manga.id);
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  const shikiBtn = document.getElementById("edit-shiki-search-btn");
  if (shikiBtn) {
    shikiBtn.addEventListener("click", async () => {
      const q = document.getElementById("edit-shiki-query")?.value?.trim();
      if (!q) return;
      shikiBtn.disabled = true;
      try {
        const res = await api.searchShikimori(q, 6);
        m.shikiResults = res.results || [];
        renderModal();
      } catch (err) {
        showToast(err.message, "error");
      } finally {
        shikiBtn.disabled = false;
      }
    });
  }

  modalRoot.querySelectorAll("[data-edit-pick-shiki]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = m.shikiResults[Number(btn.dataset.editPickShiki)];
      if (!item) return;
      form.elements.cover_url.value = item.cover_url || "";
      if (!form.elements.alt_titles.value && item.alt_titles) {
        form.elements.alt_titles.value = item.alt_titles;
      }
      form.elements.media_type.value = item.media_type || form.elements.media_type.value;
      showToast("Обложка подставлена — нажмите «Сохранить»", "success");
    });
  });

  const delBtn = modalRoot.querySelector("[data-delete-manga]");
  if (delBtn) {
    delBtn.addEventListener("click", async () => {
      if (!confirm(`Удалить «${m.manga.title}» и всю её историю чтения?`)) return;
      try {
        await api.deleteManga(m.manga.id);
        closeModal();
        showToast("Тайтл удалён", "success");
        navigate("/");
      } catch (err) {
        showToast(err.message, "error");
      }
    });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api.updateManga(m.manga.id, {
        title: fd.get("title"),
        alt_titles: fd.get("alt_titles") || "",
        media_type: fd.get("media_type"),
        status: fd.get("status"),
        cover_url: fd.get("cover_url") || "",
        last_source: fd.get("last_source") || "",
        last_url: fd.get("last_url") || "",
      });
      closeModal();
      showToast("Изменения сохранены", "success");
      await loadDetail(m.manga.id);
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

window.addEventListener("popstate", () => {
  parseRouteFromLocation();
  if (state.route === "share") {
    loadPublicShare();
  } else {
    loadCurrentRoute();
  }
});

boot();
