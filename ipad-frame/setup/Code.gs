/**
 * iPad 電子相簿：從雲端硬碟讀照片給 iPad。
 * 網頁應用程式的網址就是鑰匙，拿到的人都看得到這兩本相簿，請勿公開。
 */
var ROOT = 'iPad 電子相簿';
var MAX_PHOTOS = 80;      // 每天最多播幾張，超過時每天自動換一批
var NEW_DAYS = 3;         // 幾天內上傳的算新照片，優先播
var SIZE = 1920;          // 照片長邊像素
var DEFAULTS = { seconds: 10, clock: true, taken: true, night: true, nightFrom: 23, nightTo: 7 };

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (!p.op) { return page_(); }
  var out;
  try {
    if (typeof Drive === 'undefined') { throw new Error('no-drive-service'); }
    if (p.a !== '1' && p.a !== '2') { throw new Error('bad-album'); }
    if (p.op === 'list') { out = list_(p.a); }
    else if (p.op === 'photo') { out = photo_(p.a, String(p.id || '')); }
    else { throw new Error('bad-op'); }
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function settings_() {
  var s = JSON.parse(PropertiesService.getScriptProperties().getProperty('settings') || '{}');
  for (var k in DEFAULTS) { if (s[k] === undefined) { s[k] = DEFAULTS[k]; } }
  return s;
}

/** 找出相簿資料夾，沒有就建立 */
function folder_(n) {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('folder' + n);
  if (id) {
    try { var f = DriveApp.getFolderById(id); if (!f.isTrashed()) { return f; } } catch (e) {}
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var again = props.getProperty('folder' + n);
    if (again && again !== id) { return DriveApp.getFolderById(again); }
    var root = null, rid = props.getProperty('root');
    if (rid) { try { root = DriveApp.getFolderById(rid); if (root.isTrashed()) { root = null; } } catch (e) { root = null; } }
    if (!root) { root = DriveApp.createFolder(ROOT); props.setProperty('root', root.getId()); }
    var made = root.createFolder('相簿 ' + n);
    props.setProperty('folder' + n, made.getId());
    return made;
  } finally { lock.releaseLock(); }
}

function list_(n) {
  var all = [], token = null, pages = 0;
  do {
    var r = Drive.Files.list({
      q: "'" + folder_(n).getId() + "' in parents and mimeType contains 'image/' and trashed = false",
      orderBy: 'createdTime desc', pageSize: 1000, pageToken: token || undefined,
      fields: 'nextPageToken,files(id,md5Checksum,createdTime,modifiedTime,imageMediaMetadata(time))',
      supportsAllDrives: true, includeItemsFromAllDrives: true
    });
    all = all.concat(r.files || []);
    token = r.nextPageToken;
  } while (token && ++pages < 5);
  return {
    ok: true, settings: settings_(), total: all.length,
    photos: today_(n, all).map(function (f) {
      return { id: f.id, v: String(f.md5Checksum || f.modifiedTime).replace(/[^0-9A-Za-z]/g, '').slice(0, 14), t: taken_(f) };
    })
  };
}

/**
 * 超過 MAX_PHOTOS 張時挑出今天這一批。
 * 近 NEW_DAYS 天上傳的優先（最多占一半），其餘照固定的亂數順序每天往後接，全部播過一輪才重複。
 */
function today_(n, all) {
  if (all.length <= MAX_PHOTOS) { return all; }
  var since = Date.now() - NEW_DAYS * 864e5, half = Math.floor(MAX_PHOTOS / 2), fresh = [], pool = [];
  all.forEach(function (f) {
    if (fresh.length < half && new Date(f.createdTime).getTime() > since) { fresh.push(f); }
    else { pool.push({ k: order_(f.id), f: f }); }
  });
  pool.sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : 0; });

  var props = PropertiesService.getScriptProperties(), old = props.getProperty('batch' + n) || '';
  var s = JSON.parse(old || '{"day":"","from":"","to":""}');
  var day = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  if (s.day !== day) { s.day = day; s.from = s.to; }      // 換日：從昨天的最後一張接下去

  var start = 0;
  while (start < pool.length && pool[start].k <= s.from) { start++; }
  var pick = [];
  for (var i = 0; i < pool.length && pick.length < MAX_PHOTOS - fresh.length; i++) { pick.push(pool[(start + i) % pool.length]); }
  s.to = pick[pick.length - 1].k;
  var now = JSON.stringify(s);
  if (now !== old) { props.setProperty('batch' + n, now); }
  return fresh.concat(pick.map(function (p) { return p.f; }));
}
/** 由檔案編號算出固定的亂數順序 */
function order_(id) {
  var h = 2166136261;
  for (var i = 0; i < id.length; i++) { h = Math.imul(h ^ id.charCodeAt(i), 16777619); }
  h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13;
  return ('0000000' + (h >>> 0).toString(16)).slice(-8) + id;
}

/** 拍攝時間，例如 2024:05:01 15:20:33 轉成 2024-05-01 15:20；照片沒有記錄就留空 */
function taken_(f) {
  var m = /^(\d{4})[:\-](\d\d)[:\-](\d\d)[ T](\d\d):(\d\d)/.exec((f.imageMediaMetadata && f.imageMediaMetadata.time) || '');
  return m && Number(m[1]) > 1980 ? m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] : '';
}

function photo_(n, id) {
  var f = Drive.Files.get(id, { fields: 'id,mimeType,size,parents,thumbnailLink,trashed', supportsAllDrives: true });
  // 只給這本相簿裡的照片，其他檔案一律拒絕
  if (f.trashed || !/^image\//.test(f.mimeType) || (f.parents || []).indexOf(folder_(n).getId()) < 0) {
    throw new Error('not-in-album');
  }
  if (f.thumbnailLink) {
    var r = UrlFetchApp.fetch(f.thumbnailLink.replace(/=s\d+$/, '=s' + SIZE), {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
    });
    if (r.getResponseCode() === 200 && /^image\/(jpeg|png|gif)/.test(r.getBlob().getContentType())) { return pack_(r.getBlob()); }
  }
  if (/^image\/(jpeg|png)$/.test(f.mimeType) && Number(f.size) < 4e6) { return pack_(DriveApp.getFileById(id).getBlob()); }
  throw new Error('wait');   // Google 還在產生縮圖，下次再來拿
}
function pack_(b) { return { ok: true, type: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) }; }

/** 設定頁 */
function save(s) {
  function num(v, lo, hi, d) { v = Math.round(Number(v)); return v >= lo && v <= hi ? v : d; }
  var c = {
    seconds: num(s.seconds, 5, 3600, 10), clock: !!s.clock, taken: s.taken !== false, night: !!s.night,
    nightFrom: num(s.nightFrom, 0, 23, 23), nightTo: num(s.nightTo, 0, 23, 7)
  };
  PropertiesService.getScriptProperties().setProperty('settings', JSON.stringify(c));
  return c;
}

function page_() {
  var s = settings_(), ok = typeof Drive !== 'undefined', url = ScriptApp.getService().getUrl(), body = '';
  function hours(id, v) {
    var o = '';
    for (var i = 0; i < 24; i++) { o += '<option value="' + i + '"' + (i === v ? ' selected' : '') + '>' + i + ':00</option>'; }
    return '<select id="' + id + '">' + o + '</select>';
  }
  if (!ok) {
    body = '<h1>還差一步</h1><p>程式裡還沒加入 Drive 服務。請回到 Apps Script，在左邊「服務」按 ＋，選 Google Drive API，按「新增」，再重新部署新版本。</p>';
  } else {
    body = '<h1>iPad 電子相簿</h1><h2>放照片</h2><p>把照片放進資料夾，iPad 約 5 分鐘內更新。想放幾張都可以，超過 ' + MAX_PHOTOS + ' 張時，每天自動換一批，新上傳的優先。</p>' +
      [1, 2].map(function (n) { return '<a class="b" target="_top" href="' + folder_(String(n)).getUrl() + '">打開相簿 ' + n + ' 的資料夾</a>'; }).join('') +
      '<h2>連線碼</h2><p>兩台 iPad 都貼這一串。請勿公開，拿到的人都看得到這兩本相簿。</p>' +
      '<textarea id="u" readonly rows="4">' + url + '</textarea><button id="copy">複製連線碼</button>' +
      '<h2>播放設定</h2><label>每張幾秒 <input id="sec" type="number" min="5" max="3600" value="' + s.seconds + '"></label>' +
      '<label><input id="clk" type="checkbox"' + (s.clock ? ' checked' : '') + '> 顯示時鐘和日期</label>' +
      '<label><input id="tkn" type="checkbox"' + (s.taken ? ' checked' : '') + '> 顯示照片拍攝時間</label>' +
      '<label><input id="ngt" type="checkbox"' + (s.night ? ' checked' : '') + '> 夜間黑畫面</label>' +
      '<label>從 ' + hours('nf', s.nightFrom) + ' 到 ' + hours('nt', s.nightTo) + '</label><button id="sv">儲存設定</button><p id="m"></p>';
  }
  var css = 'body{font-family:"PingFang TC","Noto Sans TC",sans-serif;max-width:560px;margin:0 auto;padding:24px 20px 60px;color:#26221c;background:#f6f3ec;font-size:17px;line-height:1.6}' +
    'h1{font-size:26px}h2{font-size:19px;margin:32px 0 4px}p{margin:4px 0 12px}.b,button{display:block;width:100%;box-sizing:border-box;padding:14px;margin:0 0 10px;border:0;border-radius:8px;background:#1f5c5a;color:#fff;font:inherit;text-align:center;text-decoration:none}' +
    'textarea{width:100%;box-sizing:border-box;font-size:14px;padding:10px;border:1px solid #b9b1a2;border-radius:8px;margin-bottom:10px}label{display:block;margin:0 0 12px}input[type=number],select{font:inherit;padding:6px 8px}input[type=number]{width:90px}';
  var js = 'function g(i){return document.getElementById(i)}if(g("copy")){g("copy").onclick=function(){g("u").focus();g("u").select();g("u").setSelectionRange(0,9999);' +
    'var k=false;try{k=document.execCommand("copy")}catch(e){}g("copy").textContent=k?"已複製":"請長按上面文字複製"};' +
    'g("sv").onclick=function(){g("m").textContent="儲存中";google.script.run.withSuccessHandler(function(){g("m").textContent="已儲存，iPad 約 5 分鐘內套用。"}).withFailureHandler(function(e){g("m").textContent="沒有存成功："+e.message})' +
    '.save({seconds:g("sec").value,clock:g("clk").checked,taken:g("tkn").checked,night:g("ngt").checked,nightFrom:g("nf").value,nightTo:g("nt").value})}}';
  return HtmlService.createHtmlOutput('<style>' + css + '</style>' + body + '<script>' + js + '</' + 'script>')
    .setTitle('iPad 電子相簿').addMetaTag('viewport', 'width=device-width,initial-scale=1');
}
