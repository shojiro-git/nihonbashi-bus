// 時刻表の計算。画面には触れない純粋な関数だけを置きます (tests/ から検証)。
var BusCore = (function (data, paths) {
  function toMin(hhmm) {
    var p = hhmm.split(':');
    return Number(p[0]) * 60 + Number(p[1]);
  }

  function toTime(min) {
    var m = Math.floor(min);
    return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  }

  // 端末のタイムゾーンに関係なく、日本時間の日付と 0 時からの分を返す
  function tokyo(ms) {
    var d = new Date(ms + 9 * 3600e3);
    return {
      date: d.toISOString().slice(0, 10),
      min: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60
    };
  }

  function addDays(date, n) {
    return new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  }

  function dayType(date) {
    var dow = new Date(date + 'T00:00:00Z').getUTCDay();
    return dow === 0 || dow === 6 || data.holidays.indexOf(date) >= 0 ? 'holiday' : 'weekday';
  }

  function route(id) {
    return data.routes.find(function (r) { return r.id === id; });
  }

  function isSkipped(r, no, tripStart, date) {
    return data.skips.some(function (s) {
      return s.route === r.id && s.dates.indexOf(date) >= 0 && s.stops.indexOf(no) >= 0 &&
        (!s.tripFrom || (tripStart >= toMin(s.tripFrom) && tripStart <= toMin(s.tripTo)));
    });
  }

  // 1便ごとの通過時刻。date を渡すと迂回などの当日の変更も反映する
  function trips(r, type, date) {
    var sv = r.service[type];
    var col = type === 'weekday' ? 4 : 5;
    var out = [];
    for (var k = 0; k < sv.trips; k++) {
      var start = toMin(sv.start) + k * sv.every;
      var from = 0;
      var to = r.stops.length - 1;
      if (k === 0 && sv.firstFrom) from = r.stops.findIndex(function (s) { return s[0] === sv.firstFrom; });
      if (k === sv.trips - 1 && sv.lastTo) to = r.stops.findIndex(function (s) { return s[0] === sv.lastTo; });
      var calls = [];
      for (var i = from; i <= to; i++) {
        var s = r.stops[i];
        if (s[col] === null || (date && isSkipped(r, s[0], start, date))) continue;
        calls.push({ stop: i, min: start + s[col] });
      }
      out.push(calls);
    }
    return out;
  }

  // 停留所 (番号) を通る便。循環の中で2回通る停留所は両方を含む。終着は除く
  function departures(r, no, type, date) {
    var out = [];
    trips(r, type, date).forEach(function (calls) {
      calls.forEach(function (c, i) {
        if (r.stops[c.stop][0] !== no || c.stop === r.stops.length - 1) return;
        var last = i === calls.length - 1;
        out.push({ min: c.min, stop: c.stop, next: last ? null : r.stops[calls[i + 1].stop][1], ends: last });
      });
    });
    return out.sort(function (a, b) { return a.min - b.min; });
  }

  // 経路の起点から m メートル進んだ地点
  function along(path, m) {
    if (!path.sum) {
      path.sum = [0];
      for (var i = 1; i < path.line.length; i++) {
        var a = path.line[i - 1];
        var b = path.line[i];
        path.sum.push(path.sum[i - 1] + distance(a[0], a[1], b[0], b[1]));
      }
    }
    var k = 1;
    while (k < path.sum.length - 1 && path.sum[k] < m) k++;
    var p = path.line[k - 1];
    var q = path.line[k];
    var t = Math.max(0, Math.min(1, (m - path.sum[k - 1]) / (path.sum[k] - path.sum[k - 1])));
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  }

  // 時刻表どおりに走っている場合の推定位置。停留所の間は経路に沿って等速とみなす
  function estimate(r, date, min) {
    if (!r.service) return [];
    var out = [];
    var path = paths[r.id][dayType(date)];
    trips(r, dayType(date), date).forEach(function (calls) {
      for (var i = 0; i < calls.length - 1; i++) {
        var a = calls[i];
        var b = calls[i + 1];
        if (min < a.min || min >= b.min) continue;
        // 迂回で停留所を飛ばす区間は、通る道が分からないので表示しない
        if (path.at.slice(a.stop + 1, b.stop).some(function (m) { return m !== null; })) return;
        var t = (min - a.min) / (b.min - a.min);
        var pos = along(path, path.at[a.stop] + (path.at[b.stop] - path.at[a.stop]) * t);
        var p = r.stops[a.stop];
        var q = r.stops[b.stop];
        out.push({ lat: pos[0], lon: pos[1], from: p[1], to: q[1], arrive: b.min });
        return;
      }
    });
    return out;
  }

  // 時刻表が公表されていない無料バスの運行状況
  function freeStatus(r, date, min) {
    var stop = data.suspensions.find(function (s) {
      return s.date === date && s.routes.indexOf(r.id) >= 0 &&
        (!s.from || (min >= toMin(s.from) && min < toMin(s.to)));
    });
    if (stop) return stop.from ? 'paused' : 'closed';
    if (min < toMin(r.frequency.from)) return 'before';
    return min < toMin(r.frequency.to) ? 'running' : 'ended';
  }

  function distance(lat1, lon1, lat2, lon2) {
    var rad = Math.PI / 180;
    var x = (lon2 - lon1) * rad * Math.cos((lat1 + lat2) / 2 * rad);
    var y = (lat2 - lat1) * rad;
    return Math.sqrt(x * x + y * y) * 6371000;
  }

  // 全路線の停留所を1件ずつ (循環で重複するものはまとめる)
  function allStops() {
    var seen = {};
    var out = [];
    data.routes.forEach(function (r) {
      r.stops.forEach(function (s) {
        var key = r.id + ':' + s[0];
        if (seen[key]) return;
        seen[key] = true;
        out.push({ key: key, route: r, no: s[0], name: s[1], lat: s[2], lon: s[3] });
      });
    });
    return out;
  }

  return {
    toMin: toMin, toTime: toTime, tokyo: tokyo, addDays: addDays, dayType: dayType, route: route, trips: trips,
    departures: departures, along: along, estimate: estimate, freeStatus: freeStatus, distance: distance, allStops: allStops
  };
})(BUS_DATA, BUS_PATHS);
