// Appfilene hentes alltid ferske når det er nett, så endringer kommer med en gang.
// Biblioteket og kroppsmodellen har faste versjoner og lagres, så de lastes bare ned én gang.
const APP = "golfsving-app", LIB = "golfsving-lib-1.5.0";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("golfsving-") && k !== APP && k !== LIB) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin === location.origin) e.respondWith(fresh(e.request));
  else if (url.href.includes("/@mediapipe/tasks-vision@") || url.pathname.startsWith("/mediapipe-models/")) e.respondWith(stored(e.request.url));
});

async function fresh(request) {
  const cache = await caches.open(APP);
  try {
    const r = await fetch(request.url, { cache: "no-cache" });
    if (r.ok) await cache.put(request.url, r.clone());
    return r;
  } catch (err) {
    const hit = await cache.match(request.url, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
async function stored(url) {
  const cache = await caches.open(LIB);
  const hit = await cache.match(url);
  if (hit) return hit;
  const r = await fetch(url, { mode: "cors", credentials: "omit" });
  if (r.ok) await cache.put(url, r.clone()).catch(() => {});
  return r;
}
