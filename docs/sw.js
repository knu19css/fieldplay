"use strict";

// Only cache the application shell. Files chosen by the user stay in memory.
const prefix = "fieldplay:" + self.registration.scope + ":";
const name = prefix + "1.1.0";
const paths = [
  "./", "./index.html", "./viewer.css", "./histogram.css", "./app.css",
  "./source.js", "./images.js", "./demo.js", "./histogram.js", "./colors.js", "./viewer.js", "./app.js",
  "./mark.svg", "./icon-192.png", "./icon-512.png", "./app.webmanifest"
];
const urls = new Set(paths.map(path => new URL(path,self.registration.scope).href));
self.addEventListener("install", event => {
  event.waitUntil(caches.open(name).then(cache => cache.addAll(paths)));
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  if (event.request.method === "GET" && urls.has(event.request.url)) {
    event.respondWith(caches.open(name).then(async cache => await cache.match(event.request) || fetch(event.request)));
  }
});
