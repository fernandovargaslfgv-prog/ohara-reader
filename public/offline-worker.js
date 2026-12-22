const CACHE = "ohara-reader-shell-v1";
const STATIC_PREFIX = "/assets/";
self.addEventListener("install", event => { event.waitUntil((async () => { const cache = await caches.open(CACHE); try { const response = await fetch("/", { cache: "reload" }); if (response.ok) await cache.put("/", new Response(await response.text(), { headers: { "content-type": "text/html; charset=utf-8" } })); } catch {} await self.skipWaiting(); })()); });
self.addEventListener("activate", event => { event.waitUntil((async () => { for (const key of await caches.keys()) if (key.startsWith("ohara-reader-shell-") && key !== CACHE) await caches.delete(key); await self.clients.claim(); })()); });
self.addEventListener("fetch", event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth")) return;
  if (request.mode === "navigate") { event.respondWith((async () => { try { const response = await fetch(request); if (response.ok && url.pathname === "/") { const cache = await caches.open(CACHE); await cache.put("/", new Response(await response.clone().text(), { headers: { "content-type": "text/html; charset=utf-8" } })); } return response; } catch { return (await caches.match("/")) || new Response("Offline app shell is unavailable", { status: 503, headers: { "content-type": "text/plain" } }); } })()); return; }
  if (!url.pathname.startsWith(STATIC_PREFIX) && !url.pathname.endsWith(".svg") && !url.pathname.endsWith(".woff2")) return;
  event.respondWith((async () => { const cache = await caches.open(CACHE); const hit = await cache.match(request); const update = fetch(request).then(response => { if (response.ok && response.type === "basic") void cache.put(request, response.clone()); return response; }).catch(() => undefined); return hit || (await update) || new Response("Offline asset unavailable", { status: 503 }); })());
});
