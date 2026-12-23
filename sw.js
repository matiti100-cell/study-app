/* Serves the app and the downloaded content from the phone, so everything works offline.
   f61f51a5cf93 and ["./", "app.js", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "phone-config.js", "phone.css", "phone.js", "quiz.js", "style.css", "summary.js", "sync.js", "terms.js"] are filled in by app/tools/build_phone.py. */
"use strict";
const SHELL = "shell-f61f51a5cf93", FILES = ["./", "app.js", "icon-180.png", "icon-192.png", "icon-512.png", "manifest.webmanifest", "phone-config.js", "phone.css", "phone.js", "quiz.js", "style.css", "summary.js", "sync.js", "terms.js"];

self.addEventListener("install", e => e.waitUntil(
  caches.open(SHELL).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/gh/")) return;
  if (/^\/(api|data)\//.test(url.pathname)) { // private content: only ever from this phone's own store
    e.respondWith(caches.match(url.pathname + url.search).then(r => r || new Response("not on this device", { status: 404 })));
    return;
  }
  if (!url.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(SHELL).then(async c =>
    (await c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
