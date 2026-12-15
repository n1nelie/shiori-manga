const CACHE_NAME = "shiori-shell-v2";
const SHELL_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/static/css/styles.css",
  "/static/js/api.js",
  "/static/js/utils.js",
  "/static/js/views.js",
  "/static/js/app.js",
  "/static/icons/icon.svg",
  "/static/icons/icon-192.png",
  "/static/icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Never cache API calls
  if (url.pathname.startsWith("/api/")) return;

  // Covers: cache-first with network fallback
  if (url.pathname.startsWith("/covers/")) {
    event.respondWith(
      caches.open("shiori-covers-v1").then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const resp = await fetch(request);
        if (resp.ok) cache.put(request, resp.clone());
        return resp;
      })
    );
    return;
  }

  // Static shell & SPA routes: network-first, fallback to cache
  event.respondWith(
    fetch(request)
      .then((resp) => {
        if (resp.ok && (url.pathname.startsWith("/static/") || url.pathname === "/")) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return resp;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === "navigate") {
          return caches.match("/");
        }
        return new Response("Offline", { status: 503 });
      })
  );
});
