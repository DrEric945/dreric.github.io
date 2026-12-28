/* iPad 電子相簿。刻意只用舊語法，iOS 12 的 Safari 才跑得動。 */
(function () {
  'use strict';
  var APP = 1;                       // 改版時與 album.json 的 app 一起加 1
  var CHECK_MS = 5 * 60 * 1000;
  var GAP_MS = 3 * 60 * 1000;
  var N = document.documentElement.getAttribute('data-album');
  var KEY = 'ipadframe' + N;
  function $(id) { return document.getElementById(id); }

  var album = null, sig = '', pos = -1, front = 0, timer = null, loading = 0, fails = 0;
  var online = true, lastCheck = 0, layers = [$('a'), $('b')];

  function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
  function write(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }

  /* ---- 測試紀錄 ---- */
  var log = read(), now = Date.now(), runStart = now;
  if (!log.first) { log = { first: now, loads: 0, stops: 0, best: 0, lastStop: 0 }; }
  log.loads++;
  write(log);
  var beat = now;
  function heartbeat() {
    var t = Date.now();
    if (t - beat > GAP_MS) {         // 計時器停過，代表螢幕關了或畫面被切走
      log.stops++; log.lastStop = beat; runStart = t;
    }
    beat = t;
    log.best = Math.max(log.best, t - runStart);
    write(log);
    panel();
  }
  setInterval(heartbeat, 30000);

  function two(n) { return n < 10 ? '0' + n : '' + n; }
  function dur(ms) {
    var m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    return h ? h + ' 小時 ' + (m % 60) + ' 分' : m + ' 分';
  }
  function at(t) { var d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); }
  function panel() {
    $('stats').innerHTML = '<b>相簿 ' + N + '・測試紀錄</b><br>已連續播放 ' + dur(Date.now() - runStart) +
      '<br>最長連續 ' + dur(log.best) + '<br>開啟次數 ' + log.loads +
      '<br>中途停頓 ' + log.stops + ' 次' + (log.lastStop ? '（' + at(log.lastStop) + '）' : '') +
      '<br>雲端 ' + (online ? '正常' : '連不上，續播已存照片') + (lastCheck ? '・' + at(lastCheck) : '');
  }

  /* ---- 時鐘 ---- */
  function clock() {
    var d = new Date();
    $('time').textContent = two(d.getHours()) + ':' + two(d.getMinutes());
    $('date').textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日 星期' + '日一二三四五六'.charAt(d.getDay());
  }
  clock(); setInterval(clock, 1000);

  /* ---- 深色邊框 ---- */
  function layout() {
    var pct = album && album.frame != null ? album.frame : 4;
    var p = Math.max(24, Math.round(Math.min(window.innerWidth, window.innerHeight) * pct / 100));
    var s = $('mat').style;
    s.top = s.left = s.right = s.bottom = p + 'px';
  }
  window.addEventListener('resize', layout);

  /* ---- 輪播：一次只留兩張在記憶體 ---- */
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(next, ms); }
  function next() {
    if (!album || !album.photos.length) { return; }
    var i = (pos + 1) % album.photos.length, el = layers[1 - front], ticket = ++loading;
    var guard = setTimeout(function () { failed(); }, 30000);
    function failed() {
      if (ticket !== loading) { return; }
      clearTimeout(guard); loading++; pos = i; fails++;
      if (fails >= album.photos.length) {
        if (!layers[front].getAttribute('src')) { message('照片暫時載入不了，會自動再試。'); }
        fails = 0; schedule(30000);
      } else { schedule(500); }
    }
    el.onload = function () {
      if (ticket !== loading) { return; }
      clearTimeout(guard); fails = 0; message('');
      el.className = 'layer on'; layers[front].className = 'layer';
      front = 1 - front; pos = i;
      schedule((album.seconds || 10) * 1000);
    };
    el.onerror = failed;
    var url = album.photos[i];
    if (el.getAttribute('src') === url) { el.removeAttribute('src'); }
    el.src = url;
  }
  function message(t) { $('msg').textContent = t; }

  /* ---- 雲端檢查 ---- */
  function check() {
    var x = new XMLHttpRequest();
    x.open('GET', 'album.json?t=' + Date.now()); x.timeout = 20000;
    x.onload = function () {
      var j;
      try { if (x.status !== 200) { throw 0; } j = JSON.parse(x.responseText); if (!j.photos) { throw 0; } }
      catch (e) { return bad(); }
      online = x.getResponseHeader('X-From-Cache') !== '1';
      lastCheck = Date.now(); panel();
      if (online && j.app > APP && log.triedApp !== j.app) {
        log.triedApp = j.app; write(log); location.reload(); return;
      }
      var s = JSON.stringify(j);
      if (s === sig) { return; }
      sig = s; album = j; pos = -1; fails = 0; layout();
      if (!j.photos.length) { loading++; clearTimeout(timer); message('這本相簿還沒有照片。'); return; }
      tellWorker(); next();
    };
    x.onerror = x.ontimeout = bad;
    x.send();
  }
  function bad() {
    online = false; lastCheck = Date.now(); panel();
    if (!album) { message('連不上網路，每 30 秒會自動再試。'); setTimeout(check, 30000); }
  }
  setInterval(check, CHECK_MS);
  window.addEventListener('online', check);

  /* ---- 離線保存 ---- */
  function tellWorker() {
    if (!('serviceWorker' in navigator)) { return; }
    navigator.serviceWorker.ready.then(function (r) {
      var base = location.href.replace(/[^\/]*$/, '');
      r.active.postMessage({ base: base, shell: [base, base + 'album.json', base.replace(/[^\/]+\/$/, '') + 'app.js', base.replace(/[^\/]+\/$/, '') + 'app.css'],
        photos: album.photos.map(function (p) { return base + p; }) });
    });
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('../sw.js', { scope: '../' })['catch'](function () {});
  }

  $('stage').addEventListener('click', function () {
    var c = $('panel'); c.className = c.className ? '' : 'hide';
  });
  $('reset').addEventListener('click', function (e) {
    e.stopPropagation();
    runStart = beat = Date.now();
    log = { first: runStart, loads: 1, stops: 0, best: 0, lastStop: 0 }; write(log); panel();
  });
  layout(); panel(); check();
}());
