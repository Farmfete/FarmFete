// FarmFete staff service worker.
// - Caches the app shell and the offline page so the PWA opens on a weak 4G signal.
// - When a staff page can't load (no signal), shows /staff/offline, which reads today's work
//   saved on the phone (localStorage, refreshed every 10 minutes while online, wiped on sign-out).
// - Nothing is ever written offline: money, check-ins and alerts always need the live server.
const CACHE = "ff-shell-v4";
const SHELL = ["/staff/offline", "/icons/icon.svg", "/icons/icon-192.png"];
// The offline page renders on the phone (it reads what was saved there), so its scripts and
// styles must be cached up front: a caretaker who loses signal before ever opening it would
// otherwise get an empty screen.
async function precache() {
  const c = await caches.open(CACHE);
  await c.addAll(SHELL);
  const res = await c.match("/staff/offline");
  if (!res) return;
  const html = await res.text();
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))];
  await Promise.all(assets.map((u) => c.add(u).catch(() => {})));
}
self.addEventListener("install", (e) => {
  e.waitUntil(precache().catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Static build assets: cache-first (they are content-hashed), so the offline page's JS loads offline.
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
    return;
  }
  // only the staff app falls back to the offline page (managers who allow alerts register this
  // worker at the site root; the public site and /admin must never be served the staff offline page)
  if (req.mode !== "navigate" || !url.pathname.startsWith("/staff")) return;
  if (url.pathname === "/staff/offline") {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("/staff/offline", copy)); return res; }).catch(() => caches.match("/staff/offline")));
    return;
  }
  e.respondWith(fetch(req).catch(() => caches.match("/staff/offline").then((r) => r || Response.error())));
});

// Staff alerts (Web Push). The payload is { title, body, url, tag }.
self.addEventListener("push", (e) => {
  let d = { title: "FarmFete", body: "", url: "/staff/alerts", tag: undefined };
  try { d = { ...d, ...e.data.json() }; } catch { /* plain text or empty */ }
  e.waitUntil(self.registration.showNotification(d.title, { body: d.body, tag: d.tag, data: { url: d.url }, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", requireInteraction: true }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/staff/alerts";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) if ("focus" in c && c.url.includes("/staff")) { c.navigate(url); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
