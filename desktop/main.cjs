// x3d.babylonjs desktop: the single-file viewer in an Electron window, with native menus, file associations and drag-to-dock opening.
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = app.isPackaged ? path.join(__dirname, '..', 'dist-single', 'x3d-babylonjs.html') : path.join(__dirname, '..', 'dist-single', 'x3d-babylonjs.html');
const EXTS = ['x3d', 'x3dz', 'x3dj', 'x3db', 'gltf', 'glb', 'obj', 'stl', 'ply', 'fbx', '3mf', 'usdz', 'zip'];
const MAX_BYTES = 512 * 1024 * 1024;

let win = null;
let pending = [];   // files asked for before the page said it is ready
let rendererReady = false;

function isModelPath(p) {
  const e = path.extname(p).slice(1).toLowerCase();
  return EXTS.includes(e) && fs.existsSync(p) && fs.statSync(p).isFile();
}

function sendFile(p) {
  if (!win || !rendererReady) { pending.push(p); return; }
  try {
    const st = fs.statSync(p);
    if (st.size > MAX_BYTES) throw new Error('file is larger than 512 MB');
    win.webContents.send('open-file', { name: path.basename(p), bytes: fs.readFileSync(p) });
    win.setTitle(path.basename(p) + ' · x3d.babylonjs');
  } catch (e) {
    dialog.showErrorBox('Could not open ' + path.basename(p), String(e && e.message || e));
  }
}

async function openDialog() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open a 3D file',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '3D files', extensions: EXTS }, { name: 'All files', extensions: ['*'] }],
  });
  if (!r.canceled) r.filePaths.filter(isModelPath).slice(0, 1).forEach(sendFile);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 720, minHeight: 480, backgroundColor: '#0b0f17', title: 'x3d.babylonjs',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  // Nothing but the bundled page may load in this window; links open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.loadFile(PAGE);
  win.webContents.on('did-start-loading', () => { rendererReady = false; });
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const mac = process.platform === 'darwin';
  const tpl = [
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [{ label: 'Open…', accelerator: 'CmdOrCtrl+O', click: openDialog }, { type: 'separator' }, mac ? { role: 'close' } : { role: 'quit' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
    { role: 'windowMenu' },
    { label: 'Help', submenu: [
      { label: 'x3d.babylonjs on GitHub', click: () => shell.openExternal('https://github.com/hagopjay/x3d.babylonjs') },
      { label: 'About X3D', click: () => shell.openExternal('https://www.web3d.org/x3d/what-x3d') },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

const lock = app.requestSingleInstanceLock();
if (!lock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
    argv.slice(1).filter(isModelPath).slice(0, 1).forEach(sendFile);
  });
  app.on('open-file', (e, p) => { e.preventDefault(); sendFile(p); });   // macOS: double-click or drop on the dock icon
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    process.argv.slice(app.isPackaged ? 1 : 2).filter(isModelPath).slice(0, 1).forEach(sendFile);
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
function readFile(p) {
  const st = fs.statSync(p);
  if (st.size > MAX_BYTES) throw new Error('file is larger than 512 MB');
  return { name: path.basename(p), bytes: fs.readFileSync(p) };
}
// The page calls this once its viewer is up: it gets the file the app was started with (if any) and later files arrive as events.
ipcMain.handle('renderer-ready', () => {
  rendererReady = true;
  const q = pending; pending = [];
  try { if (q.length) { win.setTitle(path.basename(q[0]) + ' · x3d.babylonjs'); return readFile(q[0]); } } catch (e) { dialog.showErrorBox('Could not open ' + path.basename(q[0]), String(e && e.message || e)); }
  return null;
});
ipcMain.handle('desktop-info', () => ({ platform: process.platform, version: app.getVersion() }));
