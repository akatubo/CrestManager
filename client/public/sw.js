// Shows the offline screen and phone notifications. Pages, records and photos
// are deliberately never saved here, so nothing private is left on the device.
const CACHE = "crest-offline-v1";
const OFFLINE = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([OFFLINE, "/icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith("crest-") && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE)));
  } else if (new URL(request.url).pathname === "/icons/icon-192.png") {
    event.respondWith(fetch(request).catch(() => caches.match("/icons/icon-192.png")));
  }
});

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data.json(); } catch { /* still show something */ }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || "CrestManager", {
      body: "Open CrestManager to see the details.",
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-96.png",
      tag: data.id,
    }),
    self.clients.matchAll({ type: "window" }).then((pages) => pages.forEach((page) => page.postMessage({ type: "notification" }))),
  ]));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: "window" });
    if (!page) return self.clients.openWindow("/notifications");
    page.postMessage({ type: "open-notifications" });
    return page.focus();
  })());
});
