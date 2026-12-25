(function () {
  var C = BusCore;
  var $ = function (id) { return document.getElementById(id); };
  var stops = C.allStops();
  var STORE = 'nihonbashi-bus';

  // 動作確認用: index.html?at=2027-01-03T12:30 で日本時間の現在時刻を差し替える
  var at = new URLSearchParams(location.search).get('at');
  var shift = at ? Date.parse(at + ':00+09:00') - Date.now() : 0;
  if (isNaN(shift)) shift = 0;
  function now() { return C.tokyo(Date.now() + shift); }

  var state = { stop: 'north:11', hidden: [], favs: [], table: null };
  try { Object.assign(state, JSON.parse(localStorage.getItem(STORE)), { table: null }); } catch (e) { /* 保存なしで続行 */ }
  if (!find(state.stop)) state.stop = 'north:11';

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify({ stop: state.stop, hidden: state.hidden, favs: state.favs }));
    } catch (e) { /* 保存できない環境でも動かす */ }
  }

  function find(key) { return stops.find(function (s) { return s.key === key; }); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
  }
  // 路線の色で塗ったバスのアイコン
  function busIcon(r) {
    return '<svg class="busicon" viewBox="0 0 36 26" aria-hidden="true" style="color:' + r.color + '">' +
      '<path d="M5 2h25a4 4 0 0 1 4 4v15H2V5a3 3 0 0 1 3-3z" fill="currentColor" stroke="#fff" stroke-width="2"/>' +
      '<path d="M5 6h6v6H5zM13 6h6v6h-6zM21 6h5v12h-5zM28 6h2a1 1 0 0 1 1 1v6h-3z" fill="#fff"/>' +
      '<circle cx="10" cy="21" r="3.5" fill="#222" stroke="#fff" stroke-width="1.5"/>' +
      '<circle cx="27" cy="21" r="3.5" fill="#222" stroke="#fff" stroke-width="1.5"/></svg>';
  }
  function shown(r) { return state.hidden.indexOf(r.id) < 0; }

  // ---- 地図 ----
  var map = null;
  var lines = {};
  var tracks = {};
  var busLayer = null;
  var marks = {};
  var me = null;

  function initMap() {
    if (!window.L) { $('map').innerHTML = '<p class="nomap">地図を読み込めませんでした。時刻表はこのまま使えます。</p>'; return; }
    map = L.map('map', { zoomControl: false }).setView([35.6855, 139.7775], 15);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    L.tileLayer('https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png', {
      maxZoom: 18, minZoom: 12,
      attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html">地理院タイル</a> | 経路 <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>'
    }).addTo(map);
    BUS_DATA.routes.forEach(function (r) {
      var g = L.layerGroup();
      // 同じ道を走る区間でも両方見えるように、Eラインは細い線で上に重ねる
      var thin = r.id === 'eline';
      tracks[r.id] = L.polyline([], { color: r.color, weight: thin ? 3 : 6, opacity: thin ? 0.8 : 0.45, interactive: false }).addTo(g);
      stops.filter(function (s) { return s.route === r; }).forEach(function (s) {
        marks[s.key] = L.circleMarker([s.lat, s.lon], { radius: 8, color: r.color, weight: 4, fillColor: '#fff', fillOpacity: 1 })
          .bindTooltip(esc(s.name) + '（' + esc(r.short) + '）')
          .on('click', function () { select(s.key, false); })
          .addTo(g);
      });
      lines[r.id] = g;
    });
    busLayer = L.layerGroup().addTo(map);
  }

  function drawMap() {
    if (!map) return;
    var type = C.dayType(now().date);
    BUS_DATA.routes.forEach(function (r) {
      tracks[r.id].setLatLngs((BUS_PATHS[r.id][type] || BUS_PATHS[r.id].all).line);
      if (shown(r)) lines[r.id].addTo(map); else lines[r.id].remove();
    });
    Object.keys(marks).forEach(function (k) {
      var on = k === state.stop;
      marks[k].setStyle({ radius: on ? 12 : 8, fillColor: on ? find(k).route.color : '#fff' });
      marks[k].setRadius(on ? 12 : 8);
      if (on && shown(find(k).route)) marks[k].bringToFront();
    });
  }

  function drawBuses(n) {
    if (!map) return;
    busLayer.clearLayers();
    BUS_DATA.routes.filter(shown).forEach(function (r) {
      C.estimate(r, n.date, n.min).forEach(function (b) {
        var icon = L.divIcon({
          className: 'bus', iconSize: [44, 32], iconAnchor: [22, 16],
          html: busIcon(r)
        });
        L.marker([b.lat, b.lon], { icon: icon, zIndexOffset: 500, title: r.name + ' 推定位置' })
          .bindPopup('<b>' + esc(r.name) + '</b><br>' + esc(b.from) + ' → ' + esc(b.to) + '<br>' + C.toTime(b.arrive) +
            ' 着予定<br><small>時刻表からの推定で、GPSの位置ではありません</small>')
          .addTo(busLayer);
      });
    });
  }

  // ---- パネル ----
  function wait(min) {
    if (min < 1) return 'まもなく';
    if (min < 60) return 'あと' + Math.floor(min) + '分';
    return 'あと' + Math.floor(min / 60) + '時間' + Math.floor(min % 60) + '分';
  }

  function edoNext(s, n) {
    var type = C.dayType(n.date);
    var list = C.departures(s.route, s.no, type, n.date);
    var next = list.filter(function (d) { return Math.floor(d.min) >= Math.floor(n.min); }).slice(0, 3);
    var head = '<p class="day">' + (type === 'weekday' ? '平日ダイヤ' : '土休日ダイヤ') + '</p>';
    if (next.length) {
      return head + '<ol class="next">' + next.map(function (d) {
        return '<li><b>' + C.toTime(d.min) + '</b><span>' + (d.ends ? 'この便はここまで' : esc(d.next) + ' 方面') +
          '</span><em>' + wait(d.min - Math.floor(n.min)) + '</em></li>';
      }).join('') + '</ol>';
    }
    for (var i = 1; i <= 7; i++) {
      var date = C.addDays(n.date, i);
      var first = C.departures(s.route, s.no, C.dayType(date), date)[0];
      if (first) {
        var p = date.split('-');
        return head + '<p class="state">本日の' + (list.length ? '運行は終了しました' : '停車はありません') + '</p><p>次は ' +
          (i === 1 ? '明日' : Number(p[1]) + '月' + Number(p[2]) + '日') + ' <b>' + C.toTime(first.min) + '</b> 発です。</p>';
      }
    }
    return head;
  }

  function freeNext(r, n) {
    var f = r.frequency;
    var text = {
      running: '運行時間内です', before: f.from + 'から運行します', ended: '本日の運行は終了しました',
      closed: '本日は終日運休です', paused: '一時運休中の予定です'
    }[C.freeStatus(r, n.date, n.min)];
    return '<p class="state">' + text + '</p><p><b>' + f.from + '〜' + f.to + '</b>、' + f.text + '（' + f.loop + '）</p>' +
      '<p class="small">停留所ごとの発車時刻は公表されていません。到着までの時間は公式の現在地でご確認ください。</p>';
  }

  // 前後の停留所。1周で2回通る停留所は前後が1つに決まらないので出さない
  function lineHtml(s, n) {
    var r = s.route;
    var col = C.dayType(n.date) === 'weekday' ? 4 : 5;
    var list = r.stops.filter(function (x) { return !r.service || x[col] !== null || x[0] === s.no; });
    if (list[0][0] === list[list.length - 1][0]) list.pop();
    var same = list.filter(function (x) { return x[0] === s.no; });
    if (same.length !== 1) return '';
    var i = list.indexOf(same[0]);
    var short = function (name) { return esc(name.replace(/（.+）$/, '')); };
    var side = function (x, label) {
      return '<button type="button" data-stop="' + r.id + ':' + x[0] + '"><small>' + label + '</small>' + short(x[1]) + '</button>';
    };
    return '<div class="line">' + side(list[(i + list.length - 1) % list.length], '前') +
      '<b><small>この停留所</small>' + short(s.name) + '</b>' + side(list[(i + 1) % list.length], '次') + '</div>';
  }

  function tableHtml(s, n) {
    var type = state.table;
    var hour = type === C.dayType(n.date) ? Math.floor(n.min / 60) : -1;
    var hours = {};
    C.departures(s.route, s.no, type).forEach(function (d) {
      var h = Math.floor(d.min / 60);
      (hours[h] = hours[h] || []).push(String(d.min % 60).padStart(2, '0'));
    });
    var rows = Object.keys(hours).map(function (h) {
      return '<tr' + (Number(h) === hour ? ' class="now"' : '') + '><th scope="row">' + h + '時</th><td>' + hours[h].map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</td></tr>';
    }).join('');
    var tab = function (t, label) {
      return '<button type="button" data-table="' + t + '" aria-pressed="' + (type === t) + '">' + label + '</button>';
    };
    return '<h3>時刻表</h3><div class="seg">' + tab('weekday', '平日') + tab('holiday', '土休日') + '</div>' +
      (rows ? '<table><tbody>' + rows + '</tbody></table>' : '<p>このダイヤでは停車しません。</p>');
  }

  function nearbyHtml(s) {
    var near = stops.filter(function (o) { return o.key !== s.key; })
      .map(function (o) { return { s: o, d: C.distance(s.lat, s.lon, o.lat, o.lon) }; })
      .filter(function (o) { return o.d <= 250 && o.s.route !== s.route; })
      .sort(function (a, b) { return a.d - b.d; }).slice(0, 4);
    if (!near.length) return '';
    return '<h3>近くの別路線</h3><ul class="list">' + near.map(function (o) { return item(o.s, o.d); }).join('') + '</ul>';
  }

  function item(s, d) {
    return '<li><button type="button" data-stop="' + s.key + '">' + busIcon(s.route) + '<span>' + esc(s.name) + '<small>' + esc(s.route.name) +
      '</small></span>' + (d === undefined ? '' : '<em>' + (d < 5 ? '同じ場所' : '約' + Math.max(10, Math.round(d / 10) * 10) + 'm') + '</em>') + '</button></li>';
  }

  function drawStop(n) {
    var s = find(state.stop);
    var r = s.route;
    var fav = state.favs.indexOf(s.key) >= 0;
    if (!state.table) state.table = C.dayType(n.date);
    $('stop').style.setProperty('--c', r.color);
    $('stop').innerHTML =
      '<div class="sign"><header><p class="route">' + busIcon(r) + esc(r.name) + '</p>' +
      '<button type="button" id="fav" aria-pressed="' + fav + '">' + (fav ? '登録済み' : 'お気に入り') + '</button></header>' +
      '<h2>' + esc(s.name).replace(/（(.+)）$/, '<small>$1</small>') + '</h2>' +
      (r.service ? edoNext(s, n) : freeNext(r, n)) +
      '<a class="live" href="' + r.liveUrl + '" target="_blank" rel="noopener">公式の現在地を開く</a>' +
      '<p class="small">' + esc(r.liveNote) + '</p></div>' +
      lineHtml(s, n) + (r.service ? tableHtml(s, n) : '') + nearbyHtml(s) +
      '<h3>路線情報</h3><p>運賃 ' + esc(r.fare) + '<br>運行 ' + esc(r.operator) +
      (r.phone ? '<br>電話 <a href="tel:' + r.phone.replace(/-/g, '') + '">' + r.phone + '</a>' : '') +
      '<br><a href="' + r.infoUrl + '" target="_blank" rel="noopener">公式のお知らせ</a></p>';
  }

  function drawFavs() {
    var list = state.favs.map(find).filter(Boolean);
    $('favs').innerHTML = list.length ? '<h3>お気に入り</h3><ul class="list">' + list.map(function (s) { return item(s); }).join('') + '</ul>' : '';
  }

  function drawNotices(n) {
    var list = BUS_DATA.notices.filter(function (x) {
      return n.date >= x.from && n.date <= x.to && x.routes.some(function (id) { return shown(C.route(id)); });
    });
    var html = list.map(function (x) {
      return '<li>' + x.routes.map(function (id) { return '<b>' + esc(C.route(id).short) + '</b>'; }).join(' ') + ' ' + esc(x.text) + '</li>';
    });
    if (n.date > BUS_DATA.calendarUntil) html.unshift('<li>祝日と年末年始のデータが古くなっています。公式サイトでダイヤを確認してください。</li>');
    $('count').textContent = html.length;
    $('notices').hidden = !html.length;
    $('noticelist').innerHTML = html.join('');
  }

  function drawChips() {
    $('chips').innerHTML = BUS_DATA.routes.map(function (r) {
      return '<button type="button" style="--c:' + r.color + '" data-route="' + r.id + '" aria-pressed="' + shown(r) + '">' + busIcon(r) + esc(r.short) +
        (r.service ? '' : '<small>無料</small>') + '</button>';
    }).join('');
    // 時刻表もGPSも公開されていない路線は、地図にバスを出せないので公式の地図へ案内する
    var free = BUS_DATA.routes.filter(function (r) { return !r.service && shown(r); });
    $('official').innerHTML = free.length ? '<p>無料バスの現在地は公式の地図で見られます</p>' + free.map(function (r) {
      return '<a style="--c:' + r.color + '" href="' + r.liveUrl + '" target="_blank" rel="noopener" aria-label="' + esc(r.name) + 'の現在地を公式ページで開く">' +
        busIcon(r) + esc(r.short) + '<svg class="out" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2h6v6M10 2L2 10" fill="none" stroke="currentColor" stroke-width="2"/></svg></a>';
    }).join('') : '';
  }

  var lastMinute = '';
  function tick(force) {
    var n = now();
    $('clock').textContent = C.toTime(n.min) + (shift ? '（確認用）' : '');
    drawBuses(n);
    var minute = n.date + C.toTime(n.min);
    if (force || minute !== lastMinute) {
      if (lastMinute.slice(0, 10) !== n.date) drawMap();
      lastMinute = minute;
      drawStop(n);
      drawNotices(n);
    }
  }

  function select(key, pan) {
    var s = find(key);
    if (!s) return;
    state.stop = key;
    state.table = null;
    state.hidden = state.hidden.filter(function (id) { return id !== s.route.id; });
    save();
    drawChips();
    drawMap();
    tick(true);
    $('panel').scrollTop = 0;
    if (pan && map) map.setView([s.lat, s.lon], Math.max(map.getZoom(), 16));
  }

  function search() {
    var q = $('q').value.trim().normalize('NFKC');
    var hits = q ? stops.filter(function (s) { return s.name.normalize('NFKC').indexOf(q) >= 0; }) : [];
    $('hits').innerHTML = !q ? '' : hits.length ? '<ul class="list">' + hits.map(function (s) { return item(s); }).join('') + '</ul>'
      : '<p>「' + esc(q) + '」を含む停留所はありません。</p>';
  }

  function locate() {
    var out = $('hits');
    if (!navigator.geolocation) { out.innerHTML = '<p>この端末では位置情報を使えません。停留所名で検索してください。</p>'; return; }
    out.innerHTML = '<p>現在地を調べています…</p>';
    navigator.geolocation.getCurrentPosition(function (p) {
      var lat = p.coords.latitude;
      var lon = p.coords.longitude;
      var near = stops.map(function (s) { return { s: s, d: C.distance(lat, lon, s.lat, s.lon) }; })
        .sort(function (a, b) { return a.d - b.d; }).slice(0, 5);
      out.innerHTML = '<h3>近い停留所</h3><ul class="list">' + near.map(function (o) { return item(o.s, o.d); }).join('') + '</ul>';
      if (map) {
        if (me) me.remove();
        me = L.circleMarker([lat, lon], { radius: 8, color: '#fff', weight: 3, fillColor: '#111', fillOpacity: 1 }).bindTooltip('あなたの現在地').addTo(map);
        if (near[0].d < 5000) map.setView([lat, lon], 16);
      }
    }, function () {
      out.innerHTML = '<p>位置情報を取得できませんでした。ブラウザの設定で許可するか、停留所名で検索してください。</p>';
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.stop) {
      $('q').value = '';
      $('hits').innerHTML = '';
      select(b.dataset.stop, true);
    } else if (b.dataset.route) {
      var id = b.dataset.route;
      state.hidden = state.hidden.indexOf(id) >= 0 ? state.hidden.filter(function (x) { return x !== id; }) : state.hidden.concat(id);
      save();
      drawChips();
      drawMap();
      tick(true);
      document.querySelector('[data-route="' + id + '"]').focus();
    } else if (b.dataset.table) {
      state.table = b.dataset.table;
      drawStop(now());
      document.querySelector('[data-table="' + state.table + '"]').focus();
    } else if (b.id === 'fav') {
      var k = state.stop;
      state.favs = state.favs.indexOf(k) >= 0 ? state.favs.filter(function (x) { return x !== k; }) : state.favs.concat(k);
      save();
      drawFavs();
      drawStop(now());
      $('fav').focus();
    } else if (b.id === 'locate') {
      locate();
    }
  });
  $('q').addEventListener('input', search);

  $('checked').textContent = BUS_DATA.checkedOn;
  initMap();
  drawChips();
  drawFavs();
  drawMap();
  tick(true);
  setInterval(tick, 5000);

  // 公開ページだけで使う。手元の確認では、古い内容が残らないように登録しない
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
})();
