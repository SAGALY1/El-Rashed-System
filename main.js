'use strict';
const { app, BrowserWindow, Menu, dialog, shell, clipboard } = require('electron');
const path = require('path'), fs = require('fs');
const { createApp } = require('./server');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
let win = null, srv = null, port = 4170, quitting = false;
const dataDir = path.join(app.getPath('documents'), 'ElRashed-Data');

function readCfg() {
  const f = path.join(dataDir, 'config.json'), d = { port: 4170, lan: true, viewCode: '' };
  try { return Object.assign(d, JSON.parse(fs.readFileSync(f, 'utf8'))); }
  catch (e) { try { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(f, JSON.stringify(d, null, 2)); } catch (_) {} return d; }
}
function urls() { return srv ? srv.lanIPs().map(ip => 'http://' + ip + ':' + port) : []; }
function showShare() {
  const u = urls();
  const msg = u.length
    ? 'الأجهزة التانية (على نفس الشبكة) تفتح المتصفح على العنوان ده — للمشاهدة فقط:\n\n' + u.join('\n')
    : 'مفيش شبكة متصلة دلوقتي. وصّل الجهاز بالراوتر (واي فاي أو كابل) وبعدين افتح القائمة دي تاني.';
  dialog.showMessageBox(win, { type: 'info', title: 'عنوان المشاركة', message: 'مشاركة البرنامج مع أجهزة تانية', detail: msg, buttons: u.length ? ['نسخ العنوان', 'إغلاق'] : ['إغلاق'], defaultId: 0 })
    .then(r => { if (u.length && r.response === 0) clipboard.writeText(u[0]); });
}
function buildMenu() {
  const t = [
    { label: 'البرنامج', submenu: [
      { label: 'عنوان المشاركة للأجهزة التانية', click: showShare },
      { label: 'نسخة احتياطية الآن', click: () => { srv.flush(); srv.backupNow(); dialog.showMessageBox(win, { type: 'info', message: 'تم حفظ نسخة احتياطية', detail: path.join(dataDir, 'backups') }); } },
      { label: 'فتح مجلد البيانات', click: () => shell.openPath(dataDir) },
      { type: 'separator' },
      { label: 'تشغيل البرنامج مع الويندوز', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: m => app.setLoginItemSettings({ openAtLogin: m.checked }) },
      { type: 'separator' },
      { label: 'خروج', click: () => app.quit() } ] },
    { role: 'viewMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}
async function boot() {
  const cfg = readCfg();
  srv = createApp({ dataDir, appHtml: path.join(__dirname, 'app', 'index.html'), clientJs: path.join(__dirname, 'client.js'), lan: cfg.lan !== false, viewCode: String(cfg.viewCode || '') });
  try { port = await srv.listen(Number(cfg.port) || 4170); }
  catch (e) { dialog.showErrorBox('EL Rashed', 'تعذّر تشغيل البرنامج: ' + e.message); app.quit(); return; }
  buildMenu();
  win = new BrowserWindow({ width: 1320, height: 880, minWidth: 380, minHeight: 600, title: 'EL Rashed', icon: path.join(__dirname, 'build', 'icon.png'), webPreferences: { contextIsolation: true, nodeIntegration: false } });
  win.setMenuBarVisibility(true);
  win.loadURL('http://127.0.0.1:' + port + '/');
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url) && !url.startsWith('http://127.0.0.1:' + port)) shell.openExternal(url); return { action: 'deny' }; });
  win.on('close', e => {
    if (quitting || !srv || srv.viewers() === 0) return;
    const r = dialog.showMessageBoxSync(win, { type: 'warning', buttons: ['إغلاق البرنامج', 'إلغاء'], defaultId: 1, cancelId: 1, message: 'فيه أجهزة تانية متصلة دلوقتي.', detail: 'لو قفلت البرنامج هما هيفقدوا الاتصال لحد ما تفتحه تاني.' });
    if (r === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { quitting = true; if (srv) srv.close(); });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(boot);
