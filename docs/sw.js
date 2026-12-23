"use strict";

// A versioned document must also request versioned assets. A previous worker
// may still control the tab and serve the old scripts from its offline cache.
const version = "1.1.1";
const scope = self.registration.scope;
const prefix = "fieldplay:" + scope + ":";
const name = prefix + version;
const url = path => new URL(path, scope).href;
const versioned = path => url(path + "?v=" + version);
const documentURL = versioned("./");
const assets = new Set([
  documentURL,
  ...["viewer.css","histogram.css","app.css","source.js","images.js","demo.js",
      "histogram.js","colors.js","viewer.js","app.js"].map(versioned),
  ...["mark.svg","icon-192.png","icon-512.png","app.webmanifest"].map(url)
]);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(name);
    await cache.addAll([...assets].map(href => new Request(href,{cache:"reload"})));
    // Activate only after the complete shell is available. Leave open files alone.
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    await self.clients.claim();
    for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== name) await caches.delete(key);
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const path = new URL(request.url);
  const isStart = (path.origin + path.pathname === scope || path.origin + path.pathname === url("index.html"))
    && (!path.search || path.search === "?v=" + version);
  const key = isStart ? documentURL : request.url;
  if (!assets.has(key)) return;
  event.respondWith(caches.open(name).then(async cache => await cache.match(key) || fetch(request)));
});
