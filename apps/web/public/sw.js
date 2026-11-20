// Offline mode: the app and the data last seen keep working without a connection.
// Pages and API reads try the network first and fall back to what was cached; built
// assets, named after their content, come from the cache first. Saves are never cached:
// Progress waits on the device instead (`progress-outbox.ts`).
// ponytail: only what was opened online is there offline, and old builds' assets pile up;
// precache the build and prune by name if that ever matters.
const APP = "woolywonders-app";
const API = "woolywonders-api";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const networkFirst = async (cacheName, request, key = request) => {
  try {
    const response = await fetch(request);
    if (response.ok) await (await caches.open(cacheName)).put(key, response.clone());
    return response;
  } catch (error) {
    const cached = await caches.match(key);
    if (cached) return cached;
    throw error;
  }
};

const cacheFirst = async (request) => {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await (await caches.open(APP)).put(request, response.clone());
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const api = url.pathname.startsWith("/api/");

  // Signing in or out: the next account must not see this one's data.
  if (request.method === "POST" && url.pathname.startsWith("/api/auth/sign-")) {
    event.waitUntil(caches.delete(API));
    return;
  }
  if (request.method !== "GET") return;
  // A PDF Pattern's PDF and Resource files, up to 20 MB each and read in ranges by the
  // browser's viewer, go straight to the network: never cached, so not readable offline.
  if (api && url.pathname.endsWith("/file")) return;
  // Every page is the same SPA shell.
  if (request.mode === "navigate" && !api) event.respondWith(networkFirst(APP, request, "/"));
  else if (url.pathname.startsWith("/assets/")) event.respondWith(cacheFirst(request));
  else if (api) event.respondWith(networkFirst(API, request));
});
