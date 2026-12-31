// Bei jeder neuen Version VERSION erhöhen, damit Geräte das Update laden
const VERSION = 'bj-app-v12';
const FILES = ['./', 'index.html', 'trainer.html', 'spiel.html', 'css/spiel.css', 'js/strategie.js', 'js/spiel.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', function(e) {
  e.waitUntil(caches.open(VERSION).then(function(c) { return c.addAll(FILES); }).then(function() { return self.skipWaiting(); }));
});

self.addEventListener('activate', function(e) {
  e.waitUntil(caches.keys().then(function(keys) {
    return Promise.all(keys.filter(function(k) { return k !== VERSION; }).map(function(k) { return caches.delete(k); }));
  }).then(function() { return self.clients.claim(); }));
});

// Erst Netz (damit Updates ankommen), ohne Netz aus dem Speicher
self.addEventListener('fetch', function(e) {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(function(res) {
      const copy = res.clone();
      caches.open(VERSION).then(function(c) { c.put(e.request, copy); });
      return res;
    }).catch(function() {
      return caches.match(e.request, { ignoreSearch: true }).then(function(r) { return r || caches.match('index.html'); });
    })
  );
});
