export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function request(path, options = {}) {
  const opts = {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {}),
    },
  };

  if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== "string") {
    opts.body = JSON.stringify(opts.body);
  }

  const resp = await fetch(path, opts);
  let data = null;
  const ctype = resp.headers.get("content-type") || "";
  if (ctype.includes("application/json")) {
    data = await resp.json().catch(() => null);
  }

  if (!resp.ok) {
    const msg =
      (data && (typeof data.detail === "string" ? data.detail : data.detail?.[0]?.msg)) ||
      `Ошибка запроса (${resp.status})`;
    throw new ApiError(msg, resp.status);
  }
  return data;
}

export const api = {
  authStatus: () => request("/api/auth/status"),
  setup: (body) => request("/api/auth/setup", { method: "POST", body }),
  login: (body) => request("/api/auth/login", { method: "POST", body }),
  register: (body) => request("/api/auth/register", { method: "POST", body }),
  logout: () => request("/api/auth/logout", { method: "POST" }),
  updateProfile: (body) => request("/api/auth/me", { method: "PATCH", body }),
  changePassword: (body) => request("/api/auth/change-password", { method: "POST", body }),
  recoverWithKey: (body) => request("/api/auth/recover", { method: "POST", body }),
  resetByToken: (body) => request("/api/auth/reset-by-token", { method: "POST", body }),
  getRecoveryKey: () => request("/api/auth/recovery-key"),
  regenerateRecoveryKey: () => request("/api/auth/recovery-key/regenerate", { method: "POST" }),
  clearAccountData: (body) => request("/api/auth/clear-data", { method: "POST", body }),

  listManga: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "" && v !== "all") qs.set(k, v);
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return request(`/api/manga${suffix}`);
  },
  getManga: (id) => request(`/api/manga/${id}`),
  createManga: (body) => request("/api/manga", { method: "POST", body }),
  updateManga: (id, body) => request(`/api/manga/${id}`, { method: "PATCH", body }),
  deleteManga: (id) => request(`/api/manga/${id}`, { method: "DELETE" }),
  uploadCover: (id, file) => {
    const fd = new FormData();
    fd.append("file", file);
    return request(`/api/manga/${id}/cover`, { method: "POST", body: fd });
  },
  logChapter: (id, body) => request(`/api/manga/${id}/chapters`, { method: "POST", body }),
  incrementChapter: (id) => request(`/api/manga/${id}/increment`, { method: "POST" }),

  listHistory: (limit = 100) => request(`/api/history?limit=${limit}`),
  updateHistory: (id, body) => request(`/api/history/${id}`, { method: "PATCH", body }),
  deleteHistory: (id) => request(`/api/history/${id}`, { method: "DELETE" }),

  parseUrl: (body) => request("/api/parse-url", { method: "POST", body }),
  searchShikimori: (q, limit = 8) =>
    request(`/api/shikimori/search?q=${encodeURIComponent(q)}&limit=${limit}`),

  getShareSettings: () => request("/api/share/settings"),
  updateShareSettings: (share_mode) =>
    request("/api/share/settings", { method: "PUT", body: { share_mode } }),
  regenerateShareToken: () => request("/api/share/regenerate", { method: "POST" }),
  getPublicShare: (token) => request(`/api/public/share/${encodeURIComponent(token)}`),

  listInvites: () => request("/api/invites"),
  createInvite: (body) => request("/api/invites", { method: "POST", body }),
  revokeInvite: (id) => request(`/api/invites/${id}`, { method: "DELETE" }),
  createUserResetLink: (userId) => request(`/api/invites/users/${userId}/reset-link`, { method: "POST" }),

  exportBackup: () => request("/api/backup/export"),
  importBackup: (payload) => request("/api/backup/import", { method: "POST", body: payload }),
};
