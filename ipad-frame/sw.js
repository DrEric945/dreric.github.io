/* 網路優先讀程式與清單，照片優先讀已存的，斷網也能播。 */
var SHELL = 'frame-shell-v1', PHOTOS = 'frame-photos-v1';
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var r = e.request, u = r.url.split('?')[0];
  if (r.method !== 'GET' || u.indexOf(self.registration.scope) !== 0) { return; }
  if (/\/photos\//.test(u)) {
    e.respondWith(caches.open(PHOTOS).then(function (c) {
      return c.match(u).then(function (hit) {
        return hit || fetch(u).then(function (res) { if (res.status === 200) { c.put(u, res.clone()); } return res; });
      });
    }));
    return;
  }
  e.respondWith(fetch(r).then(function (res) {
    if (res.status !== 200) { return res; }
    var copy = res.clone();
    e.waitUntil(caches.open(SHELL).then(function (c) { return c.put(u, copy); }));
    return res;
  })['catch'](function () {
    return caches.open(SHELL).then(function (c) { return c.match(u); }).then(function (hit) {
      if (!hit) { return Response.error(); }
      return hit.blob().then(function (b) {
        return new Response(b, { status: 200, headers: { 'Content-Type': hit.headers.get('Content-Type') || '', 'X-From-Cache': '1' } });
      });
    });
  }));
});
/* 預存這本相簿的照片，並清掉已移除的 */
self.addEventListener('message', function (e) {
  var d = e.data;
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(d.shell); })['catch'](function () {}));
  e.waitUntil(caches.open(PHOTOS).then(function (c) {
    return c.keys().then(function (ks) {
      return Promise.all(ks.map(function (k) {
        if (k.url.indexOf(d.base) === 0 && d.photos.indexOf(k.url) < 0) { return c['delete'](k); }
      }));
    }).then(function () {
      return d.photos.reduce(function (p, u) {
        return p.then(function () { return c.match(u); }).then(function (hit) {
          if (!hit) { return c.add(u)['catch'](function () {}); }
        });
      }, Promise.resolve());
    });
  }));
});
