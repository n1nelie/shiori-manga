import {
  MEDIA_TYPES,
  STATUSES,
  escapeHtml,
  formatDateTime,
  formatDayGroup,
  formatNumber,
  formatProgress,
  formatRelativeDate,
  mediaTypeLabel,
  safeExternalUrl,
  statusLabel,
  toLocalDatetimeInput,
} from "./utils.js";

const ICONS = {
  grid: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  settings: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.65" y2="16.65"/></svg>`,
  close: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
  external: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`,
};

export function renderCover(coverUrl, title, extraClass = "card-cover-img") {
  if (coverUrl) {
    return `<img class="${extraClass}" src="${escapeHtml(coverUrl)}" alt="${escapeHtml(title)}" loading="lazy" />`;
  }
  const letter = (title || "?").trim().charAt(0).toUpperCase() || "?";
  return `
    <div class="cover-placeholder">
      <div class="cover-placeholder-letter">${escapeHtml(letter)}</div>
      <div class="cover-placeholder-sub">${escapeHtml(title)}</div>
    </div>
  `;
}

export function renderMediaBadge(mediaType) {
  const safe = ["manga", "manhwa", "manhua", "other"].includes(mediaType) ? mediaType : "manga";
  return `<span class="badge badge-type-${safe}">${escapeHtml(mediaTypeLabel(safe))}</span>`;
}

export function renderAuthScreen({ initialized, mode, inviteCode, resetToken, error, appName }) {
  const isSetup = !initialized;
  const activeMode = isSetup ? "setup" : mode;
  return `
    <div class="auth-wrap">
      <div class="auth-card">
        <div class="auth-brand">
          <img src="/static/icons/icon.svg" alt="${escapeHtml(appName)}" />
          <h1>${escapeHtml(appName)}</h1>
          <p>${
            isSetup
              ? "Первичная настройка — создайте аккаунт владельца"
              : activeMode === "reset"
              ? "Сброс пароля по ссылке администратора"
              : activeMode === "recover"
              ? "Восстановление пароля по личному коду"
              : "Приватный каталог манги и манхвы"
          }</p>
        </div>

        ${
          !isSetup && activeMode !== "reset"
            ? `
          <div class="segmented" style="margin-bottom: 16px;">
            <button type="button" class="seg-btn ${activeMode === "login" ? "active" : ""}" data-auth-mode="login">Вход</button>
            <button type="button" class="seg-btn ${activeMode === "register" ? "active" : ""}" data-auth-mode="register">По инвайту</button>
            <button type="button" class="seg-btn ${activeMode === "recover" ? "active" : ""}" data-auth-mode="recover">Сброс</button>
          </div>
        `
            : ""
        }

        ${error ? `<div class="error-banner" style="margin-bottom: 12px;">${escapeHtml(error)}</div>` : ""}

        <form id="auth-form" class="auth-form" data-mode="${activeMode}">
          ${
            activeMode === "register"
              ? `
            <div class="field">
              <label for="auth-invite">Инвайт-код</label>
              <input id="auth-invite" name="invite_code" class="input" required placeholder="Код приглашения от друга" value="${escapeHtml(inviteCode || "")}" />
            </div>
          `
              : ""
          }
          ${
            activeMode === "reset"
              ? `
            <input type="hidden" name="token" value="${escapeHtml(resetToken || "")}" />
          `
              : `
            <div class="field">
              <label for="auth-username">Логин</label>
              <input id="auth-username" name="username" class="input" required autocomplete="username" placeholder="например, alex" />
            </div>
          `
          }
          ${
            activeMode === "recover"
              ? `
            <div class="field">
              <label for="auth-recovery-key">Код восстановления</label>
              <input id="auth-recovery-key" name="recovery_key" class="input" required placeholder="SHIORI-XXXX-XXXX-XXXX" />
            </div>
          `
              : ""
          }
          ${
            activeMode === "setup" || activeMode === "register"
              ? `
            <div class="field">
              <label for="auth-display">Имя (для профиля и шеринга)</label>
              <input id="auth-display" name="display_name" class="input" placeholder="Как вас подписать" />
            </div>
          `
              : ""
          }
          <div class="field">
            <label for="auth-password">${activeMode === "recover" || activeMode === "reset" ? "Новый пароль" : "Пароль"}</label>
            <input id="auth-password" name="password" type="password" class="input" required minlength="${activeMode === "login" ? 1 : 6}" autocomplete="${activeMode === "login" ? "current-password" : "new-password"}" placeholder="${activeMode === "login" ? "Введите пароль" : "Минимум 6 символов"}" />
          </div>
          <button type="submit" class="btn btn-primary btn-full" style="margin-top: 4px;">
            ${
              activeMode === "setup"
                ? "Создать аккаунт владельца"
                : activeMode === "register"
                ? "Зарегистрироваться"
                : activeMode === "recover" || activeMode === "reset"
                ? "Сохранить новый пароль"
                : "Войти"
            }
          </button>
          ${
            activeMode === "login"
              ? `<button type="button" class="btn btn-ghost btn-sm" data-auth-mode="recover">Забыли пароль?</button>`
              : activeMode === "recover" || activeMode === "reset"
              ? `<button type="button" class="btn btn-ghost btn-sm" data-auth-mode="login">← Вернуться ко входу</button>`
              : ""
          }
        </form>
      </div>
    </div>
  `;
}

export function renderShell({ appName, user, activeTab, searchActive = false, contentHtml }) {
  const initial = ((user?.display_name || user?.username || "?").trim().charAt(0) || "?").toUpperCase();
  return `
    <div class="app-shell">
      <header class="topbar">
        <div class="topbar-inner">
          <a href="/" class="brand" data-nav="catalog">
            <img src="/static/icons/icon.svg" alt="${escapeHtml(appName)}" />
            <span>${escapeHtml(appName)}</span>
          </a>

          <div class="topbar-right">
            ${
              user
                ? `
              <button type="button" class="user-pill" data-nav="settings" title="Аккаунт: ${escapeHtml(user.display_name)} (@${escapeHtml(user.username)})">
                <span class="user-pill-avatar">${escapeHtml(initial)}</span>
                <span class="user-pill-text">
                  <span class="user-pill-name">${escapeHtml(user.display_name)}</span>
                  <span class="user-pill-login">@${escapeHtml(user.username)}</span>
                </span>
              </button>
            `
                : ""
            }

            <nav class="desktop-nav">
              <button type="button" class="desktop-nav-btn ${activeTab === "catalog" ? "active" : ""}" data-nav="catalog">Каталог</button>
              <button type="button" class="desktop-nav-btn ${activeTab === "history" ? "active" : ""}" data-nav="history">История</button>
              <button type="button" class="desktop-nav-btn ${activeTab === "settings" ? "active" : ""}" data-nav="settings">Настройки</button>
              <button type="button" class="btn btn-primary btn-sm" data-open-quick-add="1" style="margin-left: 6px;">
                + Добавить / Ссылка
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main class="container">
        ${contentHtml}
      </main>

      <nav class="bottom-nav" aria-label="Навигация">
        <div class="bottom-nav-inner">
          <button type="button" class="nav-item ${activeTab === "catalog" && !searchActive ? "active" : ""}" data-nav="catalog">
            ${ICONS.grid}
            <span>Каталог</span>
          </button>
          <button type="button" class="nav-item ${activeTab === "history" ? "active" : ""}" data-nav="history">
            ${ICONS.clock}
            <span>История</span>
          </button>
          <button type="button" class="nav-fab" data-open-quick-add="1" aria-label="Добавить мангу или главу">
            ${ICONS.plus}
          </button>
          <button type="button" class="nav-item ${searchActive ? "active" : ""}" data-focus-search="1">
            ${ICONS.search}
            <span>Поиск</span>
          </button>
          <button type="button" class="nav-item ${activeTab === "settings" ? "active" : ""}" data-nav="settings">
            ${ICONS.settings}
            <span>Настройки</span>
          </button>
        </div>
      </nav>
    </div>
  `;
}

export function renderCatalogView({ items, counts, filters, loading }) {
  const statusCounts = counts?.status || {};
  const typeCounts = counts?.media_type || {};

  const typePills = [
    { id: "all", label: "Все типы", count: typeCounts.all || 0 },
    ...MEDIA_TYPES.map((t) => ({ id: t.id, label: t.label, count: typeCounts[t.id] || 0 })),
  ];

  const statusPills = [
    { id: "all", label: "Все", count: statusCounts.all || 0 },
    ...STATUSES.map((s) => ({ id: s.id, label: s.label, count: statusCounts[s.id] || 0 })),
  ];

  const cardsHtml = loading
    ? `<div class="empty-state"><div class="spinner" style="margin: 0 auto;"></div></div>`
    : items.length === 0
    ? `
      <div class="empty-state">
        <img src="/static/icons/icon.svg" alt="" width="48" height="48" style="margin: 0 auto; opacity: 0.85;" />
        <h3>${filters.q || filters.status !== "all" || filters.media_type !== "all" ? "Ничего не найдено" : "Каталог пока пуст"}</h3>
        <p>${
          filters.q || filters.status !== "all" || filters.media_type !== "all"
            ? "Попробуйте изменить фильтры или поисковый запрос."
            : "Добавьте первую мангу или манхву — просто вставьте ссылку на главу или найдите тайтл через Shikimori."
        }</p>
        <button type="button" class="btn btn-primary" data-open-quick-add="1">+ Добавить первую мангу</button>
      </div>
    `
    : `
      <div class="manga-grid">
        ${items.map((m) => renderMangaCard(m, { readonly: false })).join("")}
      </div>
    `;

  return `
    <div class="toolbar">
      <div class="search-sort-row">
        <div class="search-wrap">
          ${ICONS.search}
          <input id="catalog-search" class="input" type="search" placeholder="Поиск по названию, сайту, заметкам..." value="${escapeHtml(filters.q || "")}" />
        </div>
        <select id="catalog-sort" class="select sort-select" aria-label="Сортировка">
          <option value="last_read" ${filters.sort === "last_read" ? "selected" : ""}>Недавно читал</option>
          <option value="rating" ${filters.sort === "rating" ? "selected" : ""}>По оценке</option>
          <option value="title" ${filters.sort === "title" ? "selected" : ""}>По алфавиту</option>
          <option value="created" ${filters.sort === "created" ? "selected" : ""}>Новые</option>
        </select>
      </div>

      <div class="pills-row">
        ${typePills
          .map(
            (p) => `
          <button type="button" class="pill type-pill ${filters.media_type === p.id ? "active" : ""}" data-filter-type="${p.id}">
            <span>${escapeHtml(p.label)}</span>
            <span class="pill-count">${p.count}</span>
          </button>
        `
          )
          .join("")}
      </div>

      <div class="pills-row">
        ${statusPills
          .map(
            (p) => `
          <button type="button" class="pill ${filters.status === p.id ? "active" : ""}" data-filter-status="${p.id}">
            ${p.id !== "all" ? `<span class="status-dot dot-${p.id}"></span>` : ""}
            <span>${escapeHtml(p.label)}</span>
            <span class="pill-count">${p.count}</span>
          </button>
        `
          )
          .join("")}
      </div>
    </div>

    ${cardsHtml}
  `;
}

export function renderMangaCard(m, { readonly = false, showLinks = true } = {}) {
  const extUrl = showLinks ? safeExternalUrl(m.last_url) : "";
  const prog = formatProgress(m.current_volume, m.current_chapter);
  return `
    <article class="manga-card" data-manga-id="${m.id}">
      <div class="card-cover-wrap" ${readonly ? "" : `data-open-manga="${m.id}"`}>
        ${renderCover(m.cover_url, m.title)}
        <div class="card-badges-top">
          ${renderMediaBadge(m.media_type)}
          ${m.rating ? `<span class="badge badge-rating">★ ${m.rating}</span>` : ""}
        </div>
        <div class="card-cover-overlay">
          <h3 class="card-title">${escapeHtml(m.title)}</h3>
          <div class="card-meta-line">
            <span class="card-chapter">${escapeHtml(prog)}</span>
            ${
              m.last_read_at
                ? `<span class="card-time">${escapeHtml(formatRelativeDate(m.last_read_at))}</span>`
                : `<span class="card-time">${escapeHtml(statusLabel(m.status))}</span>`
            }
          </div>
        </div>
      </div>

      <div class="card-footer">
        <span class="card-source-tag" title="${escapeHtml(m.last_source || statusLabel(m.status))}">
          <span class="status-dot dot-${m.status}"></span>${escapeHtml(m.last_source || statusLabel(m.status))}
        </span>
        <div class="card-actions">
          ${
            !readonly
              ? `<button type="button" class="btn btn-secondary btn-xs" data-inc-manga="${m.id}" title="Прочитана следующая глава">+1</button>`
              : ""
          }
          ${
            extUrl
              ? `<a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-xs" title="Открыть последнюю ссылку">${ICONS.external}</a>`
              : ""
          }
        </div>
      </div>
    </article>
  `;
}

export function renderMangaDetailView({ manga, history }) {
  const extUrl = safeExternalUrl(manga.last_url);
  return `
    <div style="margin-bottom: 12px; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
      <button type="button" class="btn btn-secondary btn-sm" data-nav="catalog">← Каталог</button>
      <button type="button" class="btn btn-secondary btn-sm" data-open-edit-manga="${manga.id}">Редактировать</button>
    </div>

    <section class="detail-hero">
      ${
        manga.cover_url
          ? `<div class="detail-backdrop" style="background-image: url('${escapeHtml(manga.cover_url)}');"></div>`
          : ""
      }
      <div class="detail-hero-inner">
        <div class="detail-poster">
          ${renderCover(manga.cover_url, manga.title, "")}
        </div>
        <div class="detail-info">
          <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
            ${renderMediaBadge(manga.media_type)}
            <span class="source-chip"><span class="status-dot dot-${manga.status}"></span>${escapeHtml(statusLabel(manga.status))}</span>
          </div>
          <h1>${escapeHtml(manga.title)}</h1>
          ${manga.alt_titles ? `<div class="detail-alt">${escapeHtml(manga.alt_titles)}</div>` : ""}

          <div class="detail-progress-box">
            <span class="progress-chip">${escapeHtml(formatProgress(manga.current_volume, manga.current_chapter))}</span>
            ${manga.last_source ? `<span class="source-chip">${escapeHtml(manga.last_source)}</span>` : ""}
            ${
              manga.last_read_at
                ? `<span class="card-time">читал ${escapeHtml(formatRelativeDate(manga.last_read_at))}</span>`
                : ""
            }
          </div>

          <div class="detail-actions">
            ${
              extUrl
                ? `<a href="${escapeHtml(extUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">Продолжить ${ICONS.external}</a>`
                : ""
            }
            <button type="button" class="btn btn-secondary btn-sm" data-detail-inc="${manga.id}">+1 глава</button>
            <button type="button" class="btn btn-secondary btn-sm" data-open-log-chapter="${manga.id}">Отметить главу / ссылку</button>
          </div>
        </div>
      </div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Статус и оценка</h3>
      </div>
      <div class="pills-row" style="margin-bottom: 12px;">
        ${STATUSES.map(
          (s) => `
          <button type="button" class="pill ${manga.status === s.id ? "active" : ""}" data-quick-status="${s.id}" data-manga-id="${manga.id}">
            <span class="status-dot dot-${s.id}"></span>${escapeHtml(s.label)}
          </button>
        `
        ).join("")}
      </div>
      <div class="rating-strip">
        ${Array.from({ length: 10 }, (_, idx) => idx + 1)
          .map(
            (n) => `
          <button type="button" class="rate-btn ${manga.rating === n ? "active" : ""}" data-quick-rating="${n}" data-manga-id="${manga.id}">${n}</button>
        `
          )
          .join("")}
      </div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Личная заметка</h3>
        <button type="button" class="btn btn-secondary btn-xs" id="save-notes-btn" data-manga-id="${manga.id}">Сохранить</button>
      </div>
      <textarea id="detail-notes" class="textarea" placeholder="Например: остановился на арке подземелья, хороший перевод на MangaLib...">${escapeHtml(manga.notes || "")}</textarea>
    </section>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">История глав (${history.length})</h3>
        <button type="button" class="btn btn-primary btn-xs" data-open-log-chapter="${manga.id}">+ Запись</button>
      </div>
      ${
        history.length === 0
          ? `<p style="color: var(--text-muted); margin: 4px 0 0;">Пока нет записей о прочитанных главах.</p>`
          : `
        <div class="history-list">
          ${history
            .map((h) => {
              const hUrl = safeExternalUrl(h.url);
              return `
              <div class="history-item">
                <div class="history-body">
                  <div class="history-title">
                    <span>${escapeHtml(formatProgress(h.volume, h.chapter))}</span>
                    ${h.source_name ? `<span class="source-chip">${escapeHtml(h.source_name)}</span>` : ""}
                  </div>
                  <div class="history-sub">
                    <span>${escapeHtml(formatDateTime(h.read_at))}</span>
                    ${h.note ? `<span>• ${escapeHtml(h.note)}</span>` : ""}
                  </div>
                </div>
                <div class="history-actions">
                  ${
                    hUrl
                      ? `<a href="${escapeHtml(hUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" title="Открыть ссылку">${ICONS.external}</a>`
                      : ""
                  }
                  <button type="button" class="btn btn-ghost btn-xs" data-edit-history="${h.id}" title="Редактировать">✎</button>
                  <button type="button" class="btn btn-ghost btn-xs" data-delete-history="${h.id}" title="Удалить">✕</button>
                </div>
              </div>
            `;
            })
            .join("")}
        </div>
      `
      }
    </section>
  `;
}

export function renderHistoryView({ items, loading }) {
  if (loading) {
    return `<div class="empty-state"><div class="spinner" style="margin: 0 auto;"></div></div>`;
  }
  if (!items.length) {
    return `
      <div class="empty-state">
        <h3>История чтения пуста</h3>
        <p>Как только вы отметите первую главу или добавите ссылку, здесь появится хронология по дням.</p>
        <button type="button" class="btn btn-primary" data-open-quick-add="1">+ Отметить главу</button>
      </div>
    `;
  }

  const groups = new Map();
  for (const item of items) {
    const label = formatDayGroup(item.read_at);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }

  let html = `<h2 style="margin: 4px 0 12px; font-size: 20px;">Лента чтения</h2>`;
  for (const [dayLabel, list] of groups.entries()) {
    html += `<div class="history-group-title">${escapeHtml(dayLabel)}</div>`;
    html += `<div class="history-list">`;
    for (const h of list) {
      const hUrl = safeExternalUrl(h.url);
      html += `
        <div class="history-item">
          <div class="history-thumb" data-open-manga="${h.manga_id}">
            ${renderCover(h.cover_url, h.manga_title, "")}
          </div>
          <div class="history-body">
            <div class="history-title">
              <a href="/manga/${h.manga_id}" data-open-manga="${h.manga_id}" style="color: var(--text);">${escapeHtml(h.manga_title)}</a>
              ${renderMediaBadge(h.media_type)}
            </div>
            <div class="history-sub">
              <strong style="color: #ff85a3;">${escapeHtml(formatProgress(h.volume, h.chapter))}</strong>
              ${h.source_name ? `<span class="source-chip">${escapeHtml(h.source_name)}</span>` : ""}
              <span>${escapeHtml(formatDateTime(h.read_at))}</span>
            </div>
          </div>
          <div class="history-actions">
            ${
              hUrl
                ? `<a href="${escapeHtml(hUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-xs" title="Открыть ссылку">${ICONS.external}</a>`
                : ""
            }
          </div>
        </div>
      `;
    }
    html += `</div>`;
  }
  return html;
}

export function renderSettingsView({ user, share, invitesData, recoveryKey, recoveryVisible }) {
  const origin = window.location.origin;
  const shareUrl = share?.share_token ? `${origin}/share/${share.share_token}` : "";
  const shareMode = share?.share_mode || "off";
  const quickAddTemplate = `${origin}/quick-add?url=`;
  const bookmarkletHref = `javascript:(function(){window.open('${origin}/quick-add?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'_blank');})();`;

  return `
    <h2 style="margin: 4px 0 14px; font-size: 20px;">Настройки</h2>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Приватность и шеринг для друзей</h3>
      </div>
      <p style="margin: 0 0 12px; color: var(--text-muted); font-size: 13.5px;">
        По умолчанию ваш каталог полностью скрыт. Включите секретную ссылку, только если хотите показать список другу — доступ можно отозвать в любой момент.
      </p>
      <div class="segmented" style="margin-bottom: 12px;">
        <button type="button" class="seg-btn ${shareMode === "off" ? "active" : ""}" data-share-mode="off">Закрыто</button>
        <button type="button" class="seg-btn ${shareMode === "catalog" ? "active" : ""}" data-share-mode="catalog">Только каталог</button>
        <button type="button" class="seg-btn ${shareMode === "full" ? "active" : ""}" data-share-mode="full">Каталог + история</button>
      </div>
      ${
        shareMode !== "off" && shareUrl
          ? `
        <div class="copy-box" style="margin-bottom: 10px;">
          <code>${escapeHtml(shareUrl)}</code>
          <button type="button" class="btn btn-primary btn-xs" data-copy-text="${escapeHtml(shareUrl)}">Копировать</button>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <a href="${escapeHtml(shareUrl)}" target="_blank" class="btn btn-secondary btn-sm">Открыть превью</a>
          <button type="button" class="btn btn-danger btn-sm" id="regen-share-btn">Пересоздать ссылку (отозвать старую)</button>
        </div>
      `
          : ""
      }
    </section>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Быстрая отправка глав с устройств</h3>
      </div>

      <div style="display: flex; flex-direction: column; gap: 14px;">
        <div>
          <strong style="font-size: 14px;">Android (Chrome / Firefox / Samsung Browser)</strong>
          <p style="margin: 4px 0 0; color: var(--text-muted); font-size: 13px;">
            Откройте этот сайт в браузере → меню ⋮ → <b>«Установить приложение»</b> (или «Добавить на главный экран»). После установки Shiori появится в системном меню <b>«Поделиться»</b> — можно отправлять ссылки прямо из любого браузера.
          </p>
        </div>

        <div>
          <strong style="font-size: 14px;">iPhone (Safari / «Поделиться» через iOS Команды)</strong>
          <ol class="steps-ol">
            <li>Откройте стандартное приложение <b>«Команды» (Shortcuts)</b> → нажмите <b>+</b> → включите <b>«Показать на листе Поделиться»</b> (принимать URL).</li>
            <li>Добавьте действие <b>«URL»</b> и вставьте шаблон ниже + переменную <b>«Входные данные быстрой команды»</b> (включите URL-кодирование или просто склейте):</li>
            <li>Добавьте действие <b>«Открыть URL»</b>. Теперь на любой главе в Safari нажмите «Поделиться» → ваша команда!</li>
          </ol>
          <div class="copy-box" style="margin-top: 8px;">
            <code>${escapeHtml(quickAddTemplate)}</code>
            <button type="button" class="btn btn-secondary btn-xs" data-copy-text="${escapeHtml(quickAddTemplate)}">Копировать</button>
          </div>
        </div>

        <div>
          <strong style="font-size: 14px;">ПК (Firefox / Chrome — букмарклет в 1 клик)</strong>
          <p style="margin: 4px 0 8px; color: var(--text-muted); font-size: 13px;">
            Перетащите эту кнопку на панель закладок браузера. Когда читаете главу на ПК — просто нажмите её:
          </p>
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <a class="bookmarklet-link" href="${escapeHtml(bookmarkletHref)}">🔖 В Shiori</a>
            <button type="button" class="btn btn-secondary btn-xs" data-copy-text="${escapeHtml(bookmarkletHref)}">Копировать код</button>
          </div>
        </div>
      </div>
    </section>

    ${
      user.role === "admin"
        ? `
      <section class="panel">
        <div class="panel-header">
          <h3 class="panel-title">Инвайты для друзей</h3>
        </div>
        <p style="margin: 0 0 12px; color: var(--text-muted); font-size: 13px;">
          Регистрация закрыта для посторонних. Создайте код и отправьте другу готовую ссылку — у него будет свой приватный каталог на этом же сервере.
        </p>
        <form id="create-invite-form" style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px;">
          <div class="grid-3">
            <div class="field">
              <label>Пометка</label>
              <input name="note" class="input" placeholder="Для Димы" />
            </div>
            <div class="field">
              <label>Макс. активаций</label>
              <input name="max_uses" type="number" min="1" max="50" value="1" class="input" />
            </div>
            <div class="field">
              <label>Срок (дней)</label>
              <input name="expires_days" type="number" min="1" max="365" value="14" class="input" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm" style="align-self: flex-start;">+ Создать инвайт</button>
        </form>

        <div class="history-list">
          ${(invitesData?.invites || [])
            .map((inv) => {
              const inviteUrl = `${origin}/register?invite=${encodeURIComponent(inv.code)}`;
              const isInactive = inv.revoked || inv.used_count >= inv.max_uses;
              return `
              <div class="history-item" style="${isInactive ? "opacity: 0.55;" : ""}">
                <div class="history-body">
                  <div class="history-title">
                    <code>${escapeHtml(inv.code)}</code>
                    ${inv.note ? `<span class="source-chip">${escapeHtml(inv.note)}</span>` : ""}
                    ${inv.revoked ? `<span class="source-chip">Отозван</span>` : ""}
                  </div>
                  <div class="history-sub">
                    <span>Использовано: ${inv.used_count}/${inv.max_uses}</span>
                    ${inv.expires_at ? `<span>До ${escapeHtml(formatDateTime(inv.expires_at))}</span>` : ""}
                  </div>
                </div>
                <div class="history-actions">
                  ${
                    !isInactive
                      ? `<button type="button" class="btn btn-secondary btn-xs" data-copy-text="${escapeHtml(inviteUrl)}">Ссылка</button>
                         <button type="button" class="btn btn-danger btn-xs" data-revoke-invite="${inv.id}">Отозвать</button>`
                      : ""
                  }
                </div>
              </div>
            `;
            })
            .join("")}
        </div>

        ${
          invitesData?.users?.length
            ? `
          <div style="margin-top: 16px;">
            <div style="font-size: 13px; font-weight: 700; color: var(--text-muted); margin-bottom: 8px;">
              Пользователи на сервере (${invitesData.users.length})
            </div>
            <div class="history-list">
              ${invitesData.users
                .map(
                  (u) => `
                <div class="history-item">
                  <div class="history-body">
                    <div class="history-title">
                      <span>${escapeHtml(u.display_name)}</span>
                      <span class="source-chip">@${escapeHtml(u.username)}</span>
                      ${u.role === "admin" ? `<span class="badge badge-type-manga">Админ</span>` : ""}
                    </div>
                  </div>
                  <div class="history-actions">
                    <button type="button" class="btn btn-secondary btn-xs" data-admin-reset-user="${u.id}" data-admin-reset-name="${escapeHtml(u.username)}">Сброс пароля</button>
                  </div>
                </div>
              `
                )
                .join("")}
            </div>
          </div>
        `
            : ""
        }
      </section>
    `
        : ""
    }

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Резервное копирование (JSON) и очистка данных</h3>
      </div>
      <div style="display: flex; gap: 10px; flex-wrap: wrap;">
        <button type="button" class="btn btn-secondary btn-sm" id="export-backup-btn">Скачать бэкап JSON</button>
        <label class="btn btn-secondary btn-sm" style="cursor: pointer;">
          Импортировать JSON
          <input type="file" id="import-backup-input" accept="application/json,.json" hidden />
        </label>
      </div>

      <div class="danger-zone-box">
        <div style="flex: 1; min-width: 200px;">
          <strong style="font-size: 14px; color: #fca5a5;">Очистка библиотеки и истории</strong>
          <div style="font-size: 12.5px; color: var(--text-muted); margin-top: 2px;">
            Удаляет прочитанные главы или всю библиотеку целиком. Сам аккаунт и настройки остаются.
          </div>
        </div>
        <button type="button" class="btn btn-danger btn-sm" id="open-clear-data-btn">Очистить данные...</button>
      </div>
    </section>

    <section class="panel">
      <div class="panel-header">
        <h3 class="panel-title">Аккаунт (@${escapeHtml(user.username)})</h3>
        <button type="button" class="btn btn-danger btn-xs" id="logout-btn">Выйти</button>
      </div>

      <form id="profile-form" style="display: flex; gap: 8px; margin-bottom: 14px;">
        <input name="display_name" class="input" value="${escapeHtml(user.display_name)}" required placeholder="Отображаемое имя" />
        <button type="submit" class="btn btn-secondary btn-sm">Сохранить имя</button>
      </form>

      <form id="password-form" style="display: flex; flex-direction: column; gap: 8px; margin-bottom: 14px;">
        <div class="grid-2">
          <input name="current_password" type="password" class="input" required placeholder="Текущий пароль" />
          <input name="new_password" type="password" class="input" required minlength="6" placeholder="Новый пароль (от 6 симв.)" />
        </div>
        <button type="submit" class="btn btn-secondary btn-sm" style="align-self: flex-start;">Сменить пароль</button>
      </form>

      <div style="border-top: 1px solid var(--border); padding-top: 12px;">
        <strong style="font-size: 13.5px;">Код восстановления пароля</strong>
        <p style="margin: 4px 0 8px; font-size: 12.5px; color: var(--text-muted);">
          Сохраните код в заметках — с ним вы сможете сбросить забытый пароль на экране входа с любого устройства. Нажмите на код или кнопку «Показать», чтобы увидеть его.
        </p>
        <div class="recovery-vault">
          <div
            id="recovery-secret-display"
            class="recovery-secret-chip ${recoveryVisible ? "revealed" : "masked"}"
            title="${recoveryVisible ? "Нажмите, чтобы скрыть" : "Нажмите, чтобы показать код"}"
          >${escapeHtml(recoveryKey || "SHIORI-••••-••••-••••")}</div>
          <div style="display:flex; gap:6px; flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-xs" id="toggle-recovery-btn">
              ${recoveryVisible ? "Скрыть" : "Показать"}
            </button>
            <button type="button" class="btn btn-primary btn-xs" id="copy-settings-recovery-btn" ${recoveryKey ? "" : "disabled"}>
              Копировать
            </button>
            <button type="button" class="btn btn-ghost btn-xs" id="regen-recovery-btn" title="Выпустить новый код (старый перестанет работать)">
              Новый код
            </button>
          </div>
        </div>
      </div>
    </section>
  `;
}

export function renderQuickAddModal({ state, allManga }) {
  const {
    tab,
    url,
    parsing,
    parsed,
    selectedMangaId,
    duplicateMatch,
    replaceCover,
    form,
    shikimoriQuery,
    shikimoriResults,
    searchingShiki,
  } = state;

  const targetMode = selectedMangaId ? "existing" : "new";
  const matchedList = parsed?.possible_matches || [];
  const selectedMangaObj = selectedMangaId ? allManga.find((x) => x.id === selectedMangaId) : null;

  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>Отметить главу / Добавить</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>

        <div class="modal-body">
          <div class="segmented">
            <button type="button" class="seg-btn ${tab === "url" ? "active" : ""}" data-qa-tab="url">По ссылке</button>
            <button type="button" class="seg-btn ${tab === "search" ? "active" : ""}" data-qa-tab="search">Поиск Shikimori / Вручную</button>
          </div>

          ${
            tab === "url"
              ? `
            <div class="field">
              <label>Ссылка на главу (MangaLib, Teletype, любой сайт)</label>
              <div class="input-row">
                <input id="qa-url-input" class="input" type="url" placeholder="https://..." value="${escapeHtml(url)}" />
                <button type="button" class="btn btn-secondary btn-sm" id="qa-paste-btn">Вставить</button>
                <button type="button" class="btn btn-primary btn-sm" id="qa-parse-btn" ${parsing ? "disabled" : ""}>
                  ${parsing ? "..." : "Разобрать"}
                </button>
              </div>
            </div>

            ${
              parsed
                ? `
              <div class="info-banner">
                <b>Распознано:</b>
                ${parsed.source_name ? escapeHtml(parsed.source_name) : "сайт"}
                ${parsed.volume !== null && parsed.volume !== undefined ? ` • Том ${formatNumber(parsed.volume)}` : ""}
                ${parsed.chapter !== null && parsed.chapter !== undefined ? ` • Глава ${formatNumber(parsed.chapter)}` : ""}
                ${parsed.guessed_title ? `<br/><span style="opacity:0.85;">Название: ${escapeHtml(parsed.guessed_title)}</span>` : ""}
              </div>
            `
                : ""
            }

            ${
              matchedList.length > 0
                ? `
              <div class="field">
                <label>Найдено в вашем каталоге</label>
                <div class="suggestions-list">
                  ${matchedList
                    .map(
                      (m) => `
                    <button type="button" class="suggestion-card ${selectedMangaId === m.id ? "selected" : ""}" data-qa-select-existing="${m.id}">
                      ${m.cover_url ? `<img src="${escapeHtml(m.cover_url)}" alt="" />` : ""}
                      <div class="suggestion-info">
                        <div class="suggestion-title">${escapeHtml(m.title)}</div>
                        <div class="suggestion-sub">${escapeHtml(mediaTypeLabel(m.media_type))} • сейчас ${escapeHtml(formatProgress(m.current_volume, m.current_chapter))}</div>
                      </div>
                    </button>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `
                : ""
            }

            <div class="field">
              <label>Куда записать главу?</label>
              <select id="qa-target-select" class="select">
                <option value="new" ${targetMode === "new" ? "selected" : ""}>+ Создать новый тайтл в каталоге</option>
                ${allManga
                  .map(
                    (m) =>
                      `<option value="${m.id}" ${selectedMangaId === m.id ? "selected" : ""}>Обновить: ${escapeHtml(m.title)} (${escapeHtml(mediaTypeLabel(m.media_type))}, ${escapeHtml(formatProgress(m.current_volume, m.current_chapter))})</option>`
                  )
                  .join("")}
              </select>
            </div>
          `
              : ""
          }

          ${
            targetMode === "new" || tab === "search"
              ? `
            <div class="field">
              <label>Подобрать обложку и тип через Shikimori</label>
              <div class="input-row">
                <input id="qa-shiki-input" class="input" placeholder="Название на русском или английском..." value="${escapeHtml(shikimoriQuery)}" />
                <button type="button" class="btn btn-secondary btn-sm" id="qa-shiki-btn" ${searchingShiki ? "disabled" : ""}>
                  ${searchingShiki ? "..." : "Найти"}
                </button>
              </div>
            </div>

            ${
              shikimoriResults.length > 0
                ? `
              <div class="suggestions-list">
                ${shikimoriResults
                  .map(
                    (s, idx) => `
                  <button type="button" class="suggestion-card ${form.shikimori_id === s.shikimori_id ? "selected" : ""}" data-qa-pick-shiki="${idx}">
                    ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" />` : ""}
                    <div class="suggestion-info">
                      <div class="suggestion-title">${escapeHtml(s.title)}</div>
                      <div class="suggestion-sub">
                        ${escapeHtml(mediaTypeLabel(s.media_type))}
                        ${s.alt_titles ? ` • ${escapeHtml(s.alt_titles)}` : ""}
                        ${s.score ? ` • ★ ${escapeHtml(s.score)}` : ""}
                      </div>
                    </div>
                  </button>
                `
                  )
                  .join("")}
              </div>
            `
                : ""
            }
          `
              : ""
          }

          ${
            duplicateMatch
              ? `
            <div class="warning-banner">
              <div>
                <b>Тайтл уже есть в библиотеке:</b> «${escapeHtml(duplicateMatch.title)}» (${escapeHtml(formatProgress(duplicateMatch.current_volume, duplicateMatch.current_chapter))}).
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap; margin-top:8px; align-items:center;">
                ${
                  selectedMangaId === duplicateMatch.id
                    ? `
                  <label style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; cursor:pointer;">
                    <input type="checkbox" id="qa-replace-cover" ${replaceCover ? "checked" : ""} />
                    Применить обложку и тип из Shikimori
                  </label>
                  <button type="button" class="btn btn-secondary btn-xs" id="qa-force-new-btn">Всё равно создать новый</button>
                `
                    : `
                  <button type="button" class="btn btn-primary btn-xs" id="qa-use-existing-btn">Обновить существующий вместо дубликата</button>
                `
                }
              </div>
            </div>
          `
              : ""
          }

          <form id="qa-submit-form" style="display: flex; flex-direction: column; gap: 11px;">
            ${
              targetMode === "existing" && selectedMangaObj
                ? `
              <div class="info-banner" style="display:flex; align-items:center; justify-content:space-between; gap:8px;">
                <span>Обновляем: <b>${escapeHtml(selectedMangaObj.title)}</b> (${escapeHtml(formatProgress(selectedMangaObj.current_volume, selectedMangaObj.current_chapter))})</span>
                <button type="button" class="btn btn-ghost btn-xs" id="qa-clear-target-btn">Новый тайтл</button>
              </div>
            `
                : ""
            }
            ${
              targetMode === "new"
                ? `
              <div class="field">
                <label>Название *</label>
                <input name="title" class="input" required value="${escapeHtml(form.title)}" placeholder="Например, Поднятие уровня в одиночку" />
              </div>

              <div class="grid-2">
                <div class="field">
                  <label>Тип</label>
                  <select name="media_type" class="select">
                    ${MEDIA_TYPES.map(
                      (t) => `<option value="${t.id}" ${form.media_type === t.id ? "selected" : ""}>${t.label}</option>`
                    ).join("")}
                  </select>
                </div>
                <div class="field">
                  <label>Статус</label>
                  <select name="status" class="select">
                    ${STATUSES.map(
                      (s) => `<option value="${s.id}" ${form.status === s.id ? "selected" : ""}>${s.label}</option>`
                    ).join("")}
                  </select>
                </div>
              </div>

              <div class="field">
                <label>URL обложки (подставляется из Shikimori или свой)</label>
                <input name="cover_url" class="input" value="${escapeHtml(form.cover_url)}" placeholder="https://..." />
              </div>
            `
                : ""
            }

            <div class="grid-2">
              <div class="field">
                <label>Том (необязательно)</label>
                <input name="volume" type="number" step="any" min="0" class="input" value="${escapeHtml(formatNumber(form.volume))}" placeholder="1" />
              </div>
              <div class="field">
                <label>Глава</label>
                <input name="chapter" type="number" step="any" min="0" class="input" value="${escapeHtml(formatNumber(form.chapter))}" placeholder="42" required />
              </div>
            </div>

            <div class="grid-2">
              <div class="field">
                <label>Источник (сайт)</label>
                <input name="source_name" class="input" value="${escapeHtml(form.source_name)}" placeholder="MangaLib / Teletype" />
              </div>
              <div class="field">
                <label>Ссылка на главу</label>
                <input name="url" type="url" class="input" value="${escapeHtml(form.url)}" placeholder="https://..." />
              </div>
            </div>

            <div class="field">
              <label>Комментарий к главе / заметка</label>
              <input name="note" class="input" value="${escapeHtml(form.note)}" placeholder="Необязательно" />
            </div>

            <button type="submit" class="btn btn-primary btn-full">
              ${targetMode === "existing" ? "Сохранить главу в историю" : "Добавить в каталог"}
            </button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function renderLogChapterModal({ manga }) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>Отметить главу — ${escapeHtml(manga.title)}</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>Вставить ссылку на главу (авторазбор)</label>
            <div class="input-row">
              <input id="lc-parse-url" class="input" type="url" placeholder="https://..." />
              <button type="button" class="btn btn-secondary btn-sm" id="lc-parse-btn">Разобрать</button>
            </div>
          </div>

          <form id="log-chapter-form" data-manga-id="${manga.id}" style="display:flex; flex-direction:column; gap:11px;">
            <div class="grid-2">
              <div class="field">
                <label>Том</label>
                <input name="volume" type="number" step="any" min="0" class="input" value="${escapeHtml(formatNumber(manga.current_volume))}" />
              </div>
              <div class="field">
                <label>Глава *</label>
                <input name="chapter" type="number" step="any" min="0" required class="input" value="${escapeHtml(formatNumber((manga.current_chapter || 0) + 1))}" />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Источник</label>
                <input name="source_name" class="input" value="${escapeHtml(manga.last_source || "")}" placeholder="MangaLib / Teletype" />
              </div>
              <div class="field">
                <label>Ссылка</label>
                <input name="url" type="url" class="input" value="${escapeHtml(manga.last_url || "")}" placeholder="https://..." />
              </div>
            </div>
            <div class="field">
              <label>Дата и время прочтения</label>
              <input name="read_at" type="datetime-local" class="input" value="${escapeHtml(toLocalDatetimeInput())}" />
            </div>
            <div class="field">
              <label>Комментарий</label>
              <input name="note" class="input" placeholder="Например: сменил переводчика на Teletype" />
            </div>
            <button type="submit" class="btn btn-primary btn-full">Сохранить главу</button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function renderEditHistoryModal({ entry }) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>Редактировать запись истории</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <form id="edit-history-form" data-history-id="${entry.id}" style="display:flex; flex-direction:column; gap:11px;">
            <div class="grid-2">
              <div class="field">
                <label>Том (оставьте пустым, чтобы убрать)</label>
                <input name="volume" type="number" step="any" min="0" class="input" value="${escapeHtml(formatNumber(entry.volume))}" />
              </div>
              <div class="field">
                <label>Глава *</label>
                <input name="chapter" type="number" step="any" min="0" required class="input" value="${escapeHtml(formatNumber(entry.chapter))}" />
              </div>
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Источник</label>
                <input name="source_name" class="input" value="${escapeHtml(entry.source_name || "")}" />
              </div>
              <div class="field">
                <label>Ссылка</label>
                <input name="url" type="url" class="input" value="${escapeHtml(entry.url || "")}" />
              </div>
            </div>
            <div class="field">
              <label>Дата и время</label>
              <input name="read_at" type="datetime-local" class="input" value="${escapeHtml(toLocalDatetimeInput(entry.read_at))}" />
            </div>
            <div class="field">
              <label>Комментарий</label>
              <input name="note" class="input" value="${escapeHtml(entry.note || "")}" />
            </div>
            <button type="submit" class="btn btn-primary btn-full">Сохранить изменения</button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function renderEditMangaModal({ manga, shikiResults = [] }) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>Редактировать тайтл</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <div class="field">
            <label>Загрузить свою обложку с телефона / ПК</label>
            <label class="btn btn-secondary btn-sm" style="cursor:pointer; align-self:flex-start;">
              Выбрать изображение (JPG/PNG/WebP)
              <input type="file" id="edit-cover-file" data-manga-id="${manga.id}" accept="image/*" hidden />
            </label>
          </div>

          <div class="field">
            <label>Или найти новую обложку в Shikimori</label>
            <div class="input-row">
              <input id="edit-shiki-query" class="input" value="${escapeHtml(manga.title)}" />
              <button type="button" class="btn btn-secondary btn-sm" id="edit-shiki-search-btn">Найти</button>
            </div>
          </div>

          ${
            shikiResults.length
              ? `
            <div class="suggestions-list">
              ${shikiResults
                .map(
                  (s, idx) => `
                <button type="button" class="suggestion-card" data-edit-pick-shiki="${idx}">
                  ${s.cover_url ? `<img src="${escapeHtml(s.cover_url)}" alt="" />` : ""}
                  <div class="suggestion-info">
                    <div class="suggestion-title">${escapeHtml(s.title)}</div>
                    <div class="suggestion-sub">${escapeHtml(mediaTypeLabel(s.media_type))}${s.alt_titles ? ` • ${escapeHtml(s.alt_titles)}` : ""}</div>
                  </div>
                </button>
              `
                )
                .join("")}
            </div>
          `
              : ""
          }

          <form id="edit-manga-form" data-manga-id="${manga.id}" style="display:flex; flex-direction:column; gap:11px;">
            <div class="field">
              <label>Название *</label>
              <input name="title" class="input" required value="${escapeHtml(manga.title)}" />
            </div>
            <div class="field">
              <label>Альтернативные названия</label>
              <input name="alt_titles" class="input" value="${escapeHtml(manga.alt_titles || "")}" />
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Тип</label>
                <select name="media_type" class="select">
                  ${MEDIA_TYPES.map(
                    (t) => `<option value="${t.id}" ${manga.media_type === t.id ? "selected" : ""}>${t.label}</option>`
                  ).join("")}
                </select>
              </div>
              <div class="field">
                <label>Статус</label>
                <select name="status" class="select">
                  ${STATUSES.map(
                    (s) => `<option value="${s.id}" ${manga.status === s.id ? "selected" : ""}>${s.label}</option>`
                  ).join("")}
                </select>
              </div>
            </div>
            <div class="field">
              <label>URL обложки</label>
              <input name="cover_url" class="input" value="${escapeHtml(manga.cover_url || "")}" />
            </div>
            <div class="grid-2">
              <div class="field">
                <label>Последний источник</label>
                <input name="last_source" class="input" value="${escapeHtml(manga.last_source || "")}" />
              </div>
              <div class="field">
                <label>Последняя ссылка</label>
                <input name="last_url" type="url" class="input" value="${escapeHtml(manga.last_url || "")}" />
              </div>
            </div>
            <div style="display:flex; gap:10px; justify-content:space-between; margin-top:4px;">
              <button type="button" class="btn btn-danger btn-sm" data-delete-manga="${manga.id}">Удалить тайтл</button>
              <button type="submit" class="btn btn-primary">Сохранить</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function renderClearDataModal() {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>Очистка данных библиотеки</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <div class="warning-banner">
            Это действие нельзя отменить. Рекомендуем сначала скачать резервную копию JSON в Настройках.
          </div>
          <form id="clear-data-form" style="display:flex; flex-direction:column; gap:12px;">
            <label class="radio-card">
              <input type="radio" name="mode" value="history_only" checked />
              <div>
                <div style="font-weight:600; font-size:14px;">Очистить только историю прочитанных глав</div>
                <div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">Все манги, манхвы, обложки и заметки останутся, но главы и история дат сбросятся в 0.</div>
              </div>
            </label>
            <label class="radio-card">
              <input type="radio" name="mode" value="all" />
              <div>
                <div style="font-weight:600; font-size:14px; color:#fca5a5;">Полная очистка библиотеки</div>
                <div style="font-size:12.5px; color:var(--text-muted); margin-top:2px;">Удаляет все тайтлы и всю историю чтения. Ваш аккаунт, логин и настройки останутся.</div>
              </div>
            </label>
            <div class="field">
              <label>Подтвердите своим паролем</label>
              <input name="password" type="password" class="input" required placeholder="Введите текущий пароль" />
            </div>
            <button type="submit" class="btn btn-danger btn-full">Подтвердить очистку</button>
          </form>
        </div>
      </div>
    </div>
  `;
}

export function renderRecoveryKeyModal({ recoveryKey, title = "Сохраните код восстановления" }) {
  return `
    <div class="modal-backdrop" data-close-modal="1">
      <div class="modal-sheet" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h2>${escapeHtml(title)}</h2>
          <button type="button" class="btn btn-ghost btn-xs" data-close-modal="1">${ICONS.close}</button>
        </div>
        <div class="modal-body">
          <p style="margin:0; color:var(--text-muted); font-size:13.5px;">
            Код показывается <b>один раз</b>. Сохраните его в заметках или менеджере паролей — с его помощью вы сможете восстановить доступ, если забудете пароль.
          </p>
          <div class="recovery-code-display">${escapeHtml(recoveryKey)}</div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-primary btn-full" id="copy-recovery-key-btn" data-key="${escapeHtml(recoveryKey)}">Скопировать код</button>
            <button type="button" class="btn btn-secondary" data-close-modal="1">Готово</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderPublicShareView({ data, error, filterType, filterStatus, subTab, appName }) {
  if (error) {
    return `
      <div class="auth-wrap">
        <div class="auth-card" style="text-align:center;">
          <img src="/static/icons/icon.svg" alt="" width="52" height="52" style="margin: 0 auto 12px;" />
          <h2 style="margin: 0 0 8px;">Доступ закрыт</h2>
          <p style="color: var(--text-muted); margin: 0;">${escapeHtml(error)}</p>
        </div>
      </div>
    `;
  }
  if (!data) {
    return `<div class="boot-loader"><div class="spinner"></div></div>`;
  }

  const all = data.manga || [];
  const filtered = all.filter((m) => {
    if (filterType !== "all" && m.media_type !== filterType) return false;
    if (filterStatus !== "all" && m.status !== filterStatus) return false;
    return true;
  });

  const mangaCount = all.filter((m) => m.media_type === "manga").length;
  const manhwaCount = all.filter((m) => m.media_type === "manhwa").length;
  const manhuaCount = all.filter((m) => m.media_type === "manhua").length;

  return `
    <div class="app-shell" style="padding-bottom: 32px;">
      <header class="topbar">
        <div class="topbar-inner">
          <div class="brand">
            <img src="/static/icons/icon.svg" alt="${escapeHtml(appName)}" />
            <span>Библиотека пользователя - ${escapeHtml(data.owner_name)}</span>
          </div>
          ${
            data.share_mode === "full"
              ? `
            <div class="segmented" style="max-width: 220px;">
              <button type="button" class="seg-btn ${subTab === "catalog" ? "active" : ""}" data-pub-tab="catalog">Каталог</button>
              <button type="button" class="seg-btn ${subTab === "history" ? "active" : ""}" data-pub-tab="history">История</button>
            </div>
          `
              : ""
          }
        </div>
      </header>

      <main class="container">
        <div class="stats-strip">
          <div class="stat-chip">Всего: <strong>${all.length}</strong></div>
          <div class="stat-chip">Манга: <strong>${mangaCount}</strong></div>
          <div class="stat-chip">Манхва: <strong>${manhwaCount}</strong></div>
          ${manhuaCount ? `<div class="stat-chip">Маньхуа: <strong>${manhuaCount}</strong></div>` : ""}
        </div>

        ${
          subTab === "history" && data.share_mode === "full"
            ? renderHistoryView({ items: data.history || [], loading: false })
            : `
          <div class="toolbar">
            <div class="pills-row">
              <button type="button" class="pill type-pill ${filterType === "all" ? "active" : ""}" data-pub-type="all">Все типы</button>
              ${MEDIA_TYPES.map(
                (t) =>
                  `<button type="button" class="pill type-pill ${filterType === t.id ? "active" : ""}" data-pub-type="${t.id}">${t.label}</button>`
              ).join("")}
            </div>
            <div class="pills-row">
              <button type="button" class="pill ${filterStatus === "all" ? "active" : ""}" data-pub-status="all">Все</button>
              ${STATUSES.map(
                (s) =>
                  `<button type="button" class="pill ${filterStatus === s.id ? "active" : ""}" data-pub-status="${s.id}"><span class="status-dot dot-${s.id}"></span>${s.label}</button>`
              ).join("")}
            </div>
          </div>

          ${
            filtered.length === 0
              ? `<div class="empty-state"><h3>В этом фильтре пока пусто</h3></div>`
              : `<div class="manga-grid">${filtered
                  .map((m) => renderMangaCard(m, { readonly: true, showLinks: data.share_mode === "full" }))
                  .join("")}</div>`
          }
        `
        }
      </main>
    </div>
  `;
}
