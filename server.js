'use strict';
// Tiny dependency-free server: stores all data in one JSON file (auto-saved + daily backups),
// serves the app, lets ONLY the local computer (loopback) write, everybody else is read-only.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const KEY = { faults: 'id', machines: 'id', settings: 'key' };
const ymd = d => { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function lanIPs() { const o = [], n = os.networkInterfaces(); for (const k in n) for (const a of n[k] || []) if (a.family === 'IPv4' && !a.internal) o.push(a.address); return o; }
function eq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

function createApp(opt) {
  const dataDir = opt.dataDir, file = path.join(dataDir, 'data.json'), bdir = path.join(dataDir, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  let db = { faults: [], machines: [], settings: [] }, dirty = false, timer = null, lastBackup = 0, server = null;
  const clients = new Set();
  const appHtml = () => fs.readFileSync(opt.appHtml, 'utf8').replace('<head>', '<head><script src="/client.js"></script>');
  const clientJs = () => fs.readFileSync(opt.clientJs);

  const readJson = f => JSON.parse(fs.readFileSync(f, 'utf8'));
  const normalize = o => { for (const c in KEY) if (!Array.isArray(o[c])) o[c] = []; return o; };
  function load() {
    if (fs.existsSync(file)) {
      try { db = normalize(readJson(file)); return; } catch (e) {
        console.error('data.json unreadable:', e.message);
        try { fs.copyFileSync(file, path.join(dataDir, 'data.corrupt-' + Date.now() + '.json')); } catch (_) {}
        const bs = fs.readdirSync(bdir).filter(f => /^data-.*\.json$/.test(f)).sort().reverse();
        for (const b of bs) { try { db = normalize(readJson(path.join(bdir, b))); console.log('restored from backup', b); return; } catch (_) {} }
      }
    }
    db = normalize(db);
  }
  function backupNow() {
    try {
      if (!fs.existsSync(file)) return;
      fs.copyFileSync(file, path.join(bdir, 'data-' + ymd() + '.json'));
      lastBackup = Date.now();
      const all = fs.readdirSync(bdir).filter(f => /^data-.*\.json$/.test(f)).sort();
      all.slice(0, Math.max(0, all.length - 60)).forEach(f => { try { fs.unlinkSync(path.join(bdir, f)); } catch (_) {} });
    } catch (e) { console.error('backup failed', e.message); }
  }
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!dirty) return;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file);
    dirty = false;
    if (Date.now() - lastBackup > 10 * 60 * 1000) backupNow();
  }
  function touch() { dirty = true; if (!timer) timer = setTimeout(() => { timer = null; try { flush(); } catch (e) { console.error('save failed', e.message); } }, 250); }

  load();
  if (!fs.existsSync(file)) { dirty = true; flush(); }
  backupNow();

  const isEditor = req => LOCAL.has(req.socket.remoteAddress);
  const cookie = (req, k) => { const m = (req.headers.cookie || '').split(/;\s*/).find(x => x.startsWith(k + '=')); return m ? decodeURIComponent(m.slice(k.length + 1)) : ''; };
  const allowed = req => isEditor(req) || !opt.viewCode || eq(cookie(req, 'vc'), opt.viewCode);
  const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const broadcast = c => { const m = 'event: change\ndata: ' + JSON.stringify({ c }) + '\n\n'; for (const r of clients) { try { r.write(m); } catch (_) {} } };
  const readBody = (req, limit) => new Promise((ok, no) => {
    let n = 0; const ch = [];
    req.on('data', d => { n += d.length; if (n > limit) { no(new Error('too large')); req.destroy(); return; } ch.push(d); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(ch).toString('utf8') || 'null')); } catch (e) { no(new Error('bad json')); } });
    req.on('error', no);
  });
  const loginPage = (msg) => '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>EL Rashed</title><body style="font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#fafafa"><form method="post" action="/login" style="background:#fff;border:1px solid #ddd;border-radius:14px;padding:24px;width:min(340px,90vw);text-align:center"><h3 style="margin:0 0 12px">EL Rashed</h3><input name="code" type="password" placeholder="Access code / كود الدخول" autofocus style="width:100%;box-sizing:border-box;padding:10px;border:1px solid #ccc;border-radius:8px;font-size:16px"><p style="color:#c00;margin:8px 0;min-height:1em">' + (msg || '') + '</p><button style="padding:10px 20px;border:0;border-radius:8px;background:#d8232a;color:#fff;font-size:15px">Open / دخول</button></form>';

  async function handle(req, res) {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (p === '/login') {
      if (req.method === 'POST') {
        let b = ''; for await (const d of req) { b += d; if (b.length > 2000) break; }
        const code = new URLSearchParams(b).get('code') || '';
        if (opt.viewCode && eq(code, opt.viewCode)) { res.writeHead(302, { 'Set-Cookie': 'vc=' + encodeURIComponent(code) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000', Location: '/' }); return res.end(); }
        await new Promise(r => setTimeout(r, 1000));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(loginPage('Wrong code / الكود غلط'));
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(loginPage(''));
    }
    if (!allowed(req)) {
      if (p.startsWith('/api/')) return send(res, 401, { error: 'Access code required' });
      res.writeHead(302, { Location: '/login' }); return res.end();
    }
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(appHtml()); }
    if (p === '/client.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(clientJs()); }
    if (p === '/api/me') return send(res, 200, { editor: isEditor(req), lastBackup, viewers: clients.size, urls: isEditor(req) ? lanIPs().map(ip => 'http://' + ip + ':' + opt.port) : [] });
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(':ok\n\n'); clients.add(res);
      const hb = setInterval(() => { try { res.write(':hb\n\n'); } catch (_) {} }, 20000);
      req.on('close', () => { clearInterval(hb); clients.delete(res); });
      return;
    }
    if (p === '/api/export') {
      if (!isEditor(req)) return send(res, 403, { error: 'View only' });
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="EL_Rashed-' + ymd() + '.json"' }); return res.end(JSON.stringify(db));
    }
    const parts = p.split('/');
    if (parts[1] === 'api' && parts[2] === 'col' && KEY[parts[3]] && req.method === 'GET') return send(res, 200, db[parts[3]]);
    if (parts[1] === 'api' && parts[2] === 'doc' && KEY[parts[3]] && parts[4] != null) {
      if (!isEditor(req)) return send(res, 403, { error: 'View only - only the main computer can edit' });
      if (req.headers.origin) { try { if (new URL(req.headers.origin).host !== req.headers.host) return send(res, 403, { error: 'Bad origin' }); } catch (_) { return send(res, 403, { error: 'Bad origin' }); } }
      const c = parts[3], kf = KEY[c], id = decodeURIComponent(parts[4]), kv = kf === 'id' && id !== '' && !isNaN(+id) ? +id : id;
      const idx = db[c].findIndex(x => x[kf] === kv);
      if (req.method === 'DELETE') { if (idx >= 0) db[c].splice(idx, 1); touch(); broadcast(c); return send(res, 200, { ok: true }); }
      if (req.method === 'PUT' || req.method === 'PATCH') {
        let o; try { o = await readBody(req, 40 * 1024 * 1024); } catch (e) { return send(res, 400, { error: e.message }); }
        if (!o || typeof o !== 'object' || Array.isArray(o)) return send(res, 400, { error: 'Object expected' });
        const rec = req.method === 'PATCH' ? Object.assign({}, idx >= 0 ? db[c][idx] : {}, o) : Object.assign({}, o);
        rec[kf] = kv;
        if (idx >= 0) db[c][idx] = rec; else db[c].push(rec);
        touch(); broadcast(c); return send(res, 200, { ok: true });
      }
    }
    send(res, 404, { error: 'Not found' });
  }

  function listen(startPort) {
    return new Promise((resolve, reject) => {
      let port = startPort, tries = 0;
      const host = opt.lan === false ? '127.0.0.1' : '0.0.0.0';
      const attempt = () => {
        server = http.createServer((req, res) => { handle(req, res).catch(e => { try { send(res, 500, { error: String(e && e.message || e) }); } catch (_) {} }); });
        server.on('error', e => { if (e.code === 'EADDRINUSE' && tries++ < 10) { port++; attempt(); } else reject(e); });
        server.listen(port, host, () => { opt.port = port; resolve(port); });
      };
      attempt();
    });
  }
  function close() { try { flush(); } catch (_) {} backupNow(); for (const r of clients) { try { r.end(); } catch (_) {} } try { server && server.close(); } catch (_) {} }
  return { listen, close, flush, backupNow, lanIPs, viewers: () => clients.size, dataDir };
}
module.exports = { createApp, lanIPs };
