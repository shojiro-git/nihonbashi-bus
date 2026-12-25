// 通信できないときは、保存してある内容で開く。通信できるときは常に最新を使う。
// 地図の画像 (地理院タイル) は保存しない。
var PREFIX = 'nihonbashi-bus-';
var CACHE = PREFIX + 'v1';
var OWN = ['./', 'style.css', 'data.js', 'paths.js', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-192.png'];
var LIBS = [
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // 外部のファイルは取れなくても続ける (使ったときに保存される)
    var libs = LIBS.map(function (u) { return c.add(u).catch(function () {}); });
    return Promise.all([c.addAll(OWN.map(function (u) { return new Request(u, { cache: 'reload' }); }))].concat(libs));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  // 同じドメインの別アプリの保存内容には触らない
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf(PREFIX) === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function keep(key, res) {
  if (res.ok || res.type === 'opaque') {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { return c.put(key, copy); }).catch(function () {});
  }
  return res;
}

// 最新を取りに行き、失敗するか4秒かかったら保存済みを使う
function fresh(url, key) {
  var net = fetch(url, { cache: 'no-cache' }).then(function (res) {
    if (res.status >= 500) throw new Error(res.status);
    return keep(key, res);
  });
  return caches.match(key).then(function (hit) {
    if (!hit) return net;
    var slow = new Promise(function (done) { setTimeout(function () { done(hit); }, 4000); });
    return Promise.race([net.catch(function () { return hit; }), slow]);
  });
}

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin === location.origin) {
    var home = new URL('./', location.href);
    if (url.pathname.indexOf(home.pathname) !== 0 || url.pathname.indexOf(home.pathname + 'tests/') === 0) return;
    var top = url.pathname === home.pathname || url.pathname === home.pathname + 'index.html';
    e.respondWith(fresh(url.href, top ? home.href : url.origin + url.pathname));
  } else if (url.hostname === 'unpkg.com' || url.hostname === 'fonts.gstatic.com' || url.hostname === 'fonts.googleapis.com') {
    e.respondWith(caches.match(e.request).then(function (hit) {
      return hit || fetch(e.request).then(function (res) { return keep(e.request, res); });
    }));
  }
});
