const CACHE_VERSION = "christmas-tree-v2";
const APP_SHELL = ["index.html", "library.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      cache.addAll(APP_SHELL.map((path) => new URL(path, self.registration.scope))),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))),
    ),
  );
  self.clients.claim();
});

async function networkFirst(request, fallbackPath) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match(new URL(fallbackPath, self.registration.scope)));
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request);
  const network = fetch(request).then(async (response) => {
    if (response.ok) await cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  const response = cached || await network;
  return response || new Response("Offline", { status: 503 });
}

async function cachedAudioRange(request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request.url);
  if (!cached) return fetch(request);
  const bytes = await cached.clone().arrayBuffer();
  const range = request.headers.get("range") || "";
  const match = range.match(/bytes=(\d*)-(\d*)/);
  if (!match) return cached;
  let start = match[1] ? Number(match[1]) : Math.max(0, bytes.byteLength - Number(match[2] || 0));
  let end = match[2] && match[1] ? Math.min(Number(match[2]), bytes.byteLength - 1) : bytes.byteLength - 1;
  if (start >= bytes.byteLength || start > end) return new Response(null, { status: 416 });
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": cached.headers.get("Content-Type") || "audio/mpeg",
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${bytes.byteLength}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "public, max-age=31536000",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (request.headers.has("range")) {
    if (url.pathname.includes("/music/")) event.respondWith(cachedAudioRange(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "index.html"));
    return;
  }
  if (url.pathname.endsWith("/library.js") || url.pathname.endsWith("/library.json")) {
    event.respondWith(networkFirst(request, "library.js"));
    return;
  }
  if (request.destination === "image") {
    event.respondWith(staleWhileRevalidate(request));
  } else if (request.destination === "audio" || url.pathname.includes("/music/")) {
    event.respondWith(cacheFirst(request));
  }
});
