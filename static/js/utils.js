export const MEDIA_TYPES = [
  { id: "manga", label: "Манга" },
  { id: "manhwa", label: "Манхва" },
  { id: "manhua", label: "Маньхуа" },
  { id: "other", label: "Другое" },
];

export const STATUSES = [
  { id: "reading", label: "Читаю" },
  { id: "planned", label: "В планах" },
  { id: "paused", label: "Отложено" },
  { id: "completed", label: "Прочитано" },
  { id: "dropped", label: "Брошено" },
];

export function mediaTypeLabel(type) {
  return MEDIA_TYPES.find((t) => t.id === type)?.label || "Манга";
}

export function statusLabel(status) {
  return STATUSES.find((s) => s.id === status)?.label || status;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatNumber(val) {
  if (val === null || val === undefined || val === "") return "";
  const num = Number(val);
  if (Number.isNaN(num)) return String(val);
  return Number.isInteger(num) ? String(num) : String(num);
}

export function formatProgress(volume, chapter) {
  const c = formatNumber(chapter);
  const v = formatNumber(volume);
  if (v && c) return `Т.${v} Гл.${c}`;
  if (c && Number(chapter) > 0) return `Гл.${c}`;
  if (v) return `Том ${v}`;
  return "Не начато";
}

export function formatRelativeDate(iso) {
  if (!iso) return "нет записей";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return "только что";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} мин. назад`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ч. назад`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "вчера";
  if (diffDays < 30) return `${diffDays} дн. назад`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths} мес. назад`;
  return date.toLocaleDateString("ru-RU");
}

export function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDayGroup(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Ранее";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((startOfToday - startOfDate) / 86400000);
  if (diffDays === 0) return "Сегодня";
  if (diffDays === 1) return "Вчера";
  return d.toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: d.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

export function toLocalDatetimeInput(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function localDatetimeToIso(val) {
  if (!val) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function showToast(message, type = "info") {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = `toast ${type === "success" ? "toast-success" : type === "error" ? "toast-error" : ""}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.2s";
    setTimeout(() => el.remove(), 220);
  }, 2800);
}

export async function copyToClipboard(text, successMsg = "Скопировано") {
  try {
    await navigator.clipboard.writeText(text);
    showToast(successMsg, "success");
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg, "success");
      return true;
    } catch {
      showToast("Не удалось скопировать", "error");
      return false;
    } finally {
      ta.remove();
    }
  }
}

export function safeExternalUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(url);
    if (u.protocol === "http:" || u.protocol === "https:") return u.href;
  } catch {
    return "";
  }
  return "";
}
