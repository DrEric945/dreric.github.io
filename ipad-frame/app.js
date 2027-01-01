/* iPad 電子相簿。刻意只用舊語法，iOS 12 的 Safari 才跑得動。
   沒有連線碼時播示範圖；有連線碼時播雲端硬碟的照片。 */
(function () {
  'use strict';
  var APP = 4;                       // 改版時與 album.json 的 app、index.html 的 ?v= 一起加 1
  var CHECK_MS = 5 * 60 * 1000, GAP_MS = 3 * 60 * 1000;
  var N = document.documentElement.getAttribute('data-album');
  var KEY = 'ipadframe' + N, MINE = 'frame-mine-' + N;
  var BASE = location.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
  function $(id) { return document.getElementById(id); }

  function load(k) { try { return JSON.parse(localStorage.getItem(KEY + k)) || null; } catch (e) { return null; } }
  function store(k, o) { try { localStorage.setItem(KEY + k, JSON.stringify(o)); } catch (e) {} }

  /* ---- 連線碼：網址 # 後面，或貼進輸入框 ---- */
  function parse(t) {
    var m = /https:\/\/script\.google\.com\/(?:a\/macros\/[\w.\-]+|macros)\/s\/([\w\-]{20,})\/exec/.exec(t || '');
    return m ? m[0] : '';
  }
  var hash = ''; try { hash = parse(decodeURIComponent(location.hash)); } catch (e) {}
  if (hash) { store('link', hash); }
  var link = hash || parse(load('link'));

  var album = null, sig = '', cur = '', front = 0, timer = null, loading = 0, fails = 0;
  var online = true, lastCheck = 0, note = '', layers = [$('a'), $('b')], urls = ['', ''];
  var have = {}, syncing = false, again = false, checking = false, frame = N === '2' ? 7 : 4;
  var night = false, awakeUntil = 0;

  /* ---- 播放紀錄 ---- */
  var log = load('') || {}, now = Date.now(), runStart = now, beat = now;
  if (!log.first) { log = { first: now, loads: 0, stops: 0, best: 0, lastStop: 0 }; }
  log.loads++; store('', log);
  setInterval(function () {
    var t = Date.now();
    if (t - beat > GAP_MS) { log.stops++; log.lastStop = beat; runStart = t; check(); }
    beat = t; log.best = Math.max(log.best, t - runStart); store('', log); panel();
  }, 30000);

  function two(n) { return n < 10 ? '0' + n : '' + n; }
  function dur(ms) { var m = Math.floor(ms / 60000), h = Math.floor(m / 60); return h ? h + ' 小時 ' + (m % 60) + ' 分' : m + ' 分'; }
  function at(t) { var d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); }
  function panel() {
    var ready = album ? list().length : 0, all = album ? album.photos.length : 0;
    $('stats').innerHTML = '<b>相簿 ' + N + (link ? '' : '・示範圖片') + '</b>' +
      '<br>照片 ' + (link && ready < all ? ready + ' / ' + all + ' 張，下載中' : all + ' 張') +
      (link && album && album.total > all ? '（今天這批，雲端共 ' + album.total + ' 張）' : '') +
      '<br>雲端 ' + (online ? '正常' : '連不上，續播已存照片') + (lastCheck ? '・' + at(lastCheck) : '') +
      '<br>已連續播放 ' + dur(Date.now() - runStart) + '（最長 ' + dur(log.best) + '）' +
      '<br>中途停頓 ' + log.stops + ' 次' + (log.lastStop ? '（' + at(log.lastStop) + '）' : '') +
      (note ? '<br>' + note : '');
    $('connect').textContent = link ? '更換連線碼' : '連接我的相簿';
  }

  /* ---- 時鐘與夜間 ---- */
  function clock() {
    var d = new Date(), s = album && album.settings;
    $('time').textContent = two(d.getHours()) + ':' + two(d.getMinutes());
    $('date').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + '日一二三四五六'.charAt(d.getDay());
    $('clock').className = s && s.clock === false ? 'hide' : '';
    var h = d.getHours(), f = s ? s.nightFrom : 0, t = s ? s.nightTo : 0;
    var dark = !!(s && s.night && f !== t && (f < t ? h >= f && h < t : h >= f || h < t)) && Date.now() > awakeUntil;
    if (dark !== night) {
      night = dark; $('night').className = dark ? '' : 'hide';
      if (dark) { loading++; clearTimeout(timer); $('panel').className = 'hide'; } else { next(); }
    }
  }
  setInterval(clock, 1000);

  /* ---- 拍攝時間：緊貼在照片下緣 ---- */
  function showTaken() {
    return !!(link && album && (!album.settings || album.settings.taken !== false) && album.photos.some(function (p) { return p.t; }));
  }
  function caption() {
    var c = $('taken'), el = layers[front], m = $('mat'), p = null;
    if (showTaken() && el.naturalWidth) { p = album.photos.filter(function (q) { return name(q) === cur; })[0]; }
    var d = p && /^(\d{4})-(\d\d)-(\d\d) (\d\d:\d\d)$/.exec(p.t || '');
    if (!d) { c.className = ''; return; }
    var h = Math.min(m.clientHeight, m.clientWidth * el.naturalHeight / el.naturalWidth);
    c.textContent = d[1] + '年' + Number(d[2]) + '月' + Number(d[3]) + '日 ' + d[4];
    c.style.top = Math.round(m.offsetTop + (m.clientHeight + h) / 2 + 9) + 'px';
    c.className = 'on';
  }
  function layout() {
    var p = Math.max(26, Math.round(Math.min(window.innerWidth, window.innerHeight) * frame / 100));
    var s = $('mat').style; s.top = s.left = s.right = p + 'px';
    s.bottom = (showTaken() ? Math.max(p, 44) : p) + 'px';   // 留一行給拍攝時間
    caption();
  }
  window.addEventListener('resize', layout);

  /* ---- 輪播：一次只留兩張在記憶體 ---- */
  function name(p) { return link ? p.id + '-' + p.v : p; }
  function list() { return album.photos.map(name).filter(function (n) { return !link || have[n]; }); }
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(next, ms); }
  function message(t) { $('msg').textContent = t; }
  function next() {
    if (!album || night) { return; }
    var l = list(); if (!l.length) { return; }
    clearTimeout(timer);
    var n = l[(l.indexOf(cur) + 1) % l.length], slot = 1 - front, el = layers[slot], ticket = ++loading;
    if (n === cur && layers[front].getAttribute('src')) { schedule(seconds()); return; }
    var guard = setTimeout(failed, 30000);
    function failed() {
      if (ticket !== loading) { return; }
      clearTimeout(guard); loading++; cur = n; fails++;
      if (link) { delete have[n]; drop(n); setTimeout(sync, 3000); }
      if (fails >= l.length) {
        if (!layers[front].getAttribute('src')) { message('照片暫時載入不了，會自動再試。'); }
        fails = 0; schedule(30000);
      } else { schedule(500); }
    }
    el.onload = function () {
      if (ticket !== loading) { return; }
      clearTimeout(guard); fails = 0; message('');
      el.className = 'layer on'; layers[front].className = 'layer';
      front = slot; cur = n; caption(); schedule(seconds());
    };
    el.onerror = failed;
    source(n, function (u) {
      if (ticket !== loading) { if (u && link) { URL.revokeObjectURL(u); } return; }
      if (!u) { return failed(); }
      if (urls[slot]) { URL.revokeObjectURL(urls[slot]); }
      urls[slot] = link ? u : '';
      if (el.getAttribute('src') === u) { el.removeAttribute('src'); }
      el.src = u;
    });
  }
  function seconds() { return ((album.settings && album.settings.seconds) || album.seconds || 10) * 1000; }

  /* ---- 照片存在 iPad 裡，斷網也能播 ---- */
  function key(n) { return BASE + 'mine/' + n; }
  function source(n, cb) {
    if (!link) { return cb(n); }
    caches.open(MINE).then(function (c) { return c.match(key(n)); }).then(function (r) { return r ? r.blob() : null; })
      .then(function (b) { cb(b ? URL.createObjectURL(b) : ''); }, function () { cb(''); });
  }
  function drop(n) { caches.open(MINE).then(function (c) { return c['delete'](key(n)); })['catch'](function () {}); }
  function stored() {
    return caches.open(MINE).then(function (c) { return c.keys(); }).then(function (ks) {
      have = {}; ks.forEach(function (k) { have[k.url.slice(key('').length)] = 1; });
    });
  }

  function get(url, cb) {
    var x = new XMLHttpRequest(), done = false;
    function end(j) { if (!done) { done = true; cb(j, x); } }
    x.open('GET', url); x.timeout = 60000;
    x.onload = function () { var j = null; try { if (x.status === 200) { j = JSON.parse(x.responseText); } } catch (e) {} end(j); };
    x.onerror = x.ontimeout = x.onabort = function () { end(null); };
    x.send();
  }
  function api(q) { return link + '?a=' + N + '&' + q + '&t=' + Date.now(); }

  function wanted(p) { return album.photos.some(function (q) { return name(q) === name(p); }); }
  function sync() {                  // 一張一張下載，舊 iPad 才不會塞爆
    if (!link || !album) { return; }
    if (syncing) { again = true; return; }
    var q = album.photos.filter(function (p) { return !have[name(p)]; }), mine = link;
    if (!q.length) { panel(); return; }
    syncing = true; again = false; var bad = 0;
    (function step() {
      var p = q.shift();
      if (!p || mine !== link || bad >= 3) {
        syncing = false; panel();
        if (again && bad < 3) { sync(); }
        return;
      }
      if (!wanted(p)) { return step(); }
      get(api('op=photo&id=' + encodeURIComponent(p.id)), function (j) {
        if (!j) { bad++; return setTimeout(step, 2000); }
        if (!j.ok) { return setTimeout(step, 300); }   // 還沒好的，下次檢查再拿
        var s = atob(j.data), a = new Uint8Array(s.length), i;
        for (i = 0; i < s.length; i++) { a[i] = s.charCodeAt(i); }
        var b = new Blob([a], { type: j.type });
        caches.open(MINE).then(function (c) { return c.put(key(name(p)), new Response(b, { headers: { 'Content-Type': j.type } })); })
          .then(function () {
            if (!wanted(p)) { drop(name(p)); return setTimeout(step, 300); }   // 下載途中被移除了
            have[name(p)] = 1; note = ''; panel();
            if (!layers[front].getAttribute('src')) { next(); }
            setTimeout(step, 300);
          }, function () { note = 'iPad 空間滿了，只播已存的照片'; syncing = false; panel(); });
      });
    }());
  }

  /* ---- 雲端檢查 ---- */
  function apply(j) {
    album = j; clock(); layout();
    if (!j.photos.length) {
      loading++; clearTimeout(timer); cur = '';
      layers.forEach(function (l) { l.className = 'layer'; l.removeAttribute('src'); });
      message('這本相簿還沒有照片。\n把照片放進雲端硬碟的「相簿 ' + N + '」，幾分鐘後就會出現。');
    } else if (!layers[front].getAttribute('src')) {
      if (link && !list().length) { message('正在下載照片'); } next();
    }
    panel();
  }
  function version() {
    get('album.json?t=' + Date.now(), function (j, x) {
      if (!j || x.getResponseHeader('X-From-Cache') === '1') { if (!link) { result(j, false); } return; }
      if (j.app > APP && log.triedApp !== j.app) { log.triedApp = j.app; store('', log); location.reload(); return; }
      if (!link) { result(j, true); }
    });
  }
  function result(j, ok) {
    online = ok; lastCheck = Date.now();
    if (j) { var s = JSON.stringify(j); if (s !== sig) { sig = s; apply(j); if (!link) { shell(); } } }
    else if (!album) { message('連不上網路，會自動再試。'); setTimeout(check, 30000); }
    panel();
  }
  function check() {
    version();
    if (!link || checking) { return; }
    checking = true; var mine = link;
    get(api('op=list'), function (j) {
      checking = false; if (mine !== link) { return; }
      if (!j || !j.ok) {
        note = j ? (j.error === 'no-drive-service' ? '還沒加入 Drive 服務' : '雲端回報：' + String(j.error).replace(/[<>&]/g, '')) : '';
        return result(null, false);
      }
      note = ''; store('album', j); result(j, true);
      var keep = {}; j.photos.forEach(function (p) { keep[name(p)] = 1; });
      Object.keys(have).forEach(function (n) { if (!keep[n]) { delete have[n]; drop(n); } });
      sync(); panel();
    });
  }
  setInterval(function () { if (!night || new Date().getMinutes() < 5) { check(); } }, CHECK_MS);
  window.addEventListener('online', check);

  /* ---- 離線保存程式本身 ---- */
  function shell() {
    if (!('serviceWorker' in navigator)) { return; }
    navigator.serviceWorker.ready.then(function (r) {
      var up = BASE.replace(/[^\/]+\/$/, ''), demo = album && !link ? album.photos.map(function (p) { return BASE + p; }) : [];
      r.active.postMessage({ base: BASE, shell: [BASE, BASE + 'album.json', up + 'app.js', up + 'app.css'], photos: demo });
    });
  }
  if ('serviceWorker' in navigator) { navigator.serviceWorker.register('../sw.js', { scope: '../' })['catch'](function () {}); }

  /* ---- 操作 ---- */
  $('stage').addEventListener('click', function () { var c = $('panel'); c.className = c.className ? '' : 'hide'; panel(); });
  $('panel').addEventListener('click', function (e) { e.stopPropagation(); });
  $('close').addEventListener('click', function () { $('panel').className = 'hide'; $('form').className = 'hide'; });
  $('night').addEventListener('click', function (e) { e.stopPropagation(); awakeUntil = Date.now() + 5 * 60 * 1000; clock(); });
  $('connect').addEventListener('click', function () { $('form').className = $('form').className ? '' : 'hide'; });
  $('ok').addEventListener('click', function () {
    var u = parse($('code').value);
    if (!u) { $('err').textContent = '連線碼不對。開頭是 https://script.google.com，結尾是 /exec。'; return; }
    $('err').textContent = '連線中';
    get(u + '?a=' + N + '&op=list&t=' + Date.now(), function (j) {
      if (!j) { $('err').textContent = '連不上。請確認部署時「誰可以存取」選的是「所有人」。'; return; }
      if (!j.ok) { $('err').textContent = j.error === 'no-drive-service' ? '還沒加入 Drive 服務，請看設定說明第 3 步。' : '雲端回報：' + j.error; return; }
      store('link', u); location.replace(BASE);
    });
  });

  layout(); clock();
  if (link) {
    if (!('caches' in window)) { message('這台 iPad 不支援離線相簿。'); return; }
    var old = load('album');
    stored().then(null, function () {}).then(function () {
      if (old) { apply(old); } else { message('正在連接雲端相簿'); }
      panel(); check(); shell();
    });
  } else { $('panel').className = ''; panel(); check(); }
}());
