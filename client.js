/* Injected before the app. Replaces the browser-storage backend with the shared server.
   Only the main computer (where the program is installed) can write; every other device is read-only. */
(function () {
  'use strict';
  var AR = false; try { AR = localStorage.getItem('lang') === 'ar'; } catch (e) {}
  var MSG = AR ? 'عرض فقط — التعديل من الجهاز الرئيسي بس.' : 'View only — data can be edited from the main computer only.';
  var ME = { editor: false, lastBackup: 0 }, subs = { faults: [], machines: [], settings: [] }, cache = { faults: [], machines: [], settings: [] }, ready = null, reloader = null;
  // stop the app from silently falling back to browser-local storage
  try { Object.defineProperty(window, '__fb', { get: function () { return undefined; }, set: function () {}, configurable: false }); } catch (e) {}

  function api(m, u, b) {
    return fetch(u, { method: m, cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: b === undefined ? undefined : JSON.stringify(b) })
      .then(function (r) {
        if (r.status === 401) { location.href = '/login'; throw new Error('Access code required'); }
        if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) { throw new Error(j.error || ('HTTP ' + r.status)); });
        return r.json();
      });
  }
  function snap(c) { var a = cache[c] || []; return { docs: a.map(function (d) { var cp = JSON.parse(JSON.stringify(d)); return { data: function () { return cp; } }; }) }; }
  function pull(c) { return api('GET', '/api/col/' + c).then(function (arr) { cache[c] = arr; (subs[c] || []).slice().forEach(function (fn) { try { fn(snap(c)); } catch (e) { console.error(e); } }); }); }

  function pill(id, txt, css) {
    var e = document.getElementById(id);
    if (!e) { e = document.createElement('div'); e.id = id; e.style.cssText = 'position:fixed;z-index:95;left:50%;transform:translateX(-50%);padding:5px 14px;border-radius:999px;font:600 12.5px system-ui,sans-serif;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2);' + css; (document.body || document.documentElement).appendChild(e); }
    e.textContent = txt; e.style.display = txt ? '' : 'none';
  }
  function disc(on) { pill('discPill', on ? (AR ? 'انقطع الاتصال بالبرنامج الرئيسي… بيحاول يتصل تاني' : 'Disconnected from the main computer — reconnecting…') : '', 'top:8px;background:#c62828;color:#fff'); }
  function setup() {
    try { localStorage.setItem('last-backup', String(ME.lastBackup || Date.now())); } catch (e) {}
    if (!ME.editor) {
      document.documentElement.classList.add('ro');
      var st = document.createElement('style');
      st.textContent = '.ro [data-e],.ro [data-d],.ro [data-st],.ro [data-fin],.ro [data-redit],.ro [data-esave],.ro [data-me],.ro [data-md],.ro [data-mend],.ro [data-mrs],.ro [data-settle],.ro [data-settlec],.ro [data-undo],.ro [data-arch],.ro [data-t-imp],.ro [data-pa],.ro [data-pm],.ro [data-pp],.ro [data-pd],.ro #impT,.ro #impF,.ro #mAdd,.ro #newBtn,.ro #n-add,.ro #srcEdit,.ro .tabbar a[href="#add"],.ro #tabbar a[data-t="add"]{display:none!important}';
      document.documentElement.appendChild(st);
      var show = function () { pill('roPill', AR ? '👁 عرض فقط' : '👁 View only', 'bottom:84px;background:#37474f;color:#fff;opacity:.9'); };
      if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
      if (!location.hash || location.hash === '#add') location.hash = '#list';
    }
    try {
      var es = new EventSource('/api/events');
      es.addEventListener('change', function (e) { try { var c = JSON.parse(e.data).c; if (subs[c] && subs[c].length) pull(c).catch(function () {}); } catch (x) {} });
      es.onerror = function () { disc(true); };
      es.onopen = function () { disc(false); Object.keys(subs).forEach(function (c) { if (subs[c].length) pull(c).catch(function () {}); }); };
    } catch (e) {}
    setInterval(function () { Object.keys(subs).forEach(function (c) { if (subs[c].length) pull(c).then(function () { disc(false); }).catch(function () { disc(true); }); }); }, 20000);
  }
  function start() {
    if (ready) return ready;
    ready = api('GET', '/api/me').then(function (me) { ME = me; setup(); }).catch(function (e) {
      ready = null;
      if (!reloader) reloader = setInterval(function () { fetch('/api/me', { cache: 'no-store' }).then(function (r) { if (r.ok) location.reload(); }).catch(function () {}); }, 3000);
      throw e;
    });
    return ready;
  }
  var DBI = {
    collection: function (c) { return { onSnapshot: function (cb) { subs[c].push(cb); pull(c).catch(function () {}); return function () { subs[c] = subs[c].filter(function (f) { return f !== cb; }); }; } }; },
    doc: function (path) {
      var p = String(path).split('/'), c = p[0], id = p[1], kf = c === 'settings' ? 'key' : 'id';
      function w(m, b) { if (!ME.editor) return Promise.reject(new Error(MSG)); return api(m, '/api/doc/' + c + '/' + encodeURIComponent(id), b).then(function () { return pull(c); }); }
      return {
        set: function (o) { return w('PUT', o); }, update: function (o) { return w('PATCH', o); }, 'delete': function () { return w('DELETE'); },
        onSnapshot: function (cb) {
          var fn = function () { var r = (cache[c] || []).find(function (x) { return String(x[kf]) === String(id); }) || null; r = r && JSON.parse(JSON.stringify(r)); cb({ exists: !!r, data: function () { return r || {}; } }); };
          subs[c].push(fn); pull(c).catch(function () {}); return function () { subs[c] = subs[c].filter(function (f) { return f !== fn; }); };
        }
      };
    }
  };
  var ASI = { upload: function (blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), url: r.result }); }; r.onerror = function () { rej(r.error || new Error('Couldn’t read the image')); }; r.readAsDataURL(blob); }); } };
  window.claude = { use: function (k) { if (k === 'assets') return Promise.resolve(ASI); if (k === 'db') return start().then(function () { return DBI; }); return Promise.reject(new Error('Unknown service: ' + k)); } };
})();
