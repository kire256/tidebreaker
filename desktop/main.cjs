// Tidebreaker desktop shell: one window, three display modes.
//  windowed    normal resizable window (size and position remembered)
//  fullscreen  the OS fullscreen state on the current monitor (F11 / Alt+Enter)
//  borderless  a frameless window covering the whole monitor; alt-tab friendly
// Switching to or from borderless rebuilds the window (a frame can't be added or removed live); the game reloads to the menu.
const { app, BrowserWindow, ipcMain, screen, Menu, shell } = require('electron');
const fs = require('fs'), path = require('path');

// Linux / SteamOS: the AppImage and the itch.io folder can't rely on Chromium's SUID sandbox helper, and the game
// only ever loads its own bundled page (external links open in the system browser), so run without it.
// Handhelds in SteamOS Game Mode (gamescope) get a larger UI so the HUD reads well on an 7-9" screen.
const handheld = process.platform === 'linux' && !!(process.env.SteamDeck === '1' || process.env.SteamOS === '1' || process.env.GAMESCOPE_WAYLAND_DISPLAY || /gamescope/i.test(process.env.XDG_CURRENT_DESKTOP || ''));
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}

const cfgFile = path.join(app.getPath('userData'), 'display.json');
let cfg = { mode: 'fullscreen', bounds: null };
try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')) }; } catch { /* first run */ }
const save = () => { try { fs.writeFileSync(cfgFile, JSON.stringify(cfg)); } catch { /* read-only profile */ } };
const MODES = ['windowed', 'fullscreen', 'borderless'];

// edition (full game or demo) and Steam, written by prepare.cjs at package time
let edition = { edition: 'full', store: 'steam', storeUrl: '', steamAppId: 0, steamFullAppId: 0 };
try { edition = { ...edition, ...JSON.parse(fs.readFileSync(path.join(__dirname, 'app', 'edition.json'), 'utf8')) }; } catch { /* dev run */ }
// Steam is optional: without the Steam client (or an app id) the game runs exactly the same
let steam = null;
const steamId = Number(process.env.SteamAppId) || edition.steamAppId;
if (steamId) {
  try {
    const sw = require('steamworks.js');
    steam = sw.init(steamId);
    sw.electronEnableSteamOverlay();
    console.log('Steam ready for', steam.localplayer.getName());
  } catch (e) { steam = null; console.log('Running without Steam:', e?.message ?? e); }
}
ipcMain.on('edition:get', (e) => { e.returnValue = { ...edition, steam: !!steam, handheld }; });
ipcMain.handle('steam:achievement', (_e, id) => {
  if (!steam || typeof id !== 'string') return false;
  try { return steam.achievement.isActivated(id) || steam.achievement.activate(id); } catch { return false; }
});
ipcMain.handle('steam:store', () => {
  if (edition.storeUrl && /^https:\/\//.test(edition.storeUrl) && (edition.store !== 'steam' || !edition.steamFullAppId)) { shell.openExternal(edition.storeUrl); return; }
  const id = edition.steamFullAppId;
  if (!id) return;
  if (steam) { try { steam.overlay.activateToStore(id, 0); return; } catch { /* overlay unavailable */ } }
  shell.openExternal(`https://store.steampowered.com/app/${id}/`);
});

let win = null, built = null; // built: whether the current window is frameless

function displayFor(b) { return b ? screen.getDisplayMatching(b) : screen.getPrimaryDisplay(); }

function create() {
  const frameless = cfg.mode === 'borderless';
  const d = displayFor(cfg.bounds);
  const wb = cfg.bounds ?? { width: Math.round(d.workArea.width * 0.75), height: Math.round(d.workArea.height * 0.75) };
  win = new BrowserWindow({
    ...(frameless ? d.bounds : wb),
    frame: !frameless,
    backgroundColor: '#0b1a26',
    title: 'Tidebreaker',
    show: false,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  built = frameless;
  win.setMenuBarVisibility(false);
  if (handheld) win.webContents.on('did-finish-load', () => win.webContents.setZoomFactor(1.25));
  win.once('ready-to-show', () => { applyMode(); win.show(); });
  const remember = () => { if (cfg.mode === 'windowed' && !win.isFullScreen() && !win.isMaximized()) { cfg.bounds = win.getBounds(); save(); } };
  win.on('resized', remember); win.on('moved', remember);
  // OS-driven fullscreen changes (e.g. the window manager) keep the menu in sync
  win.on('leave-full-screen', () => { if (cfg.mode === 'fullscreen') { cfg.mode = 'windowed'; save(); notify(); } });
  // web links (e.g. the creator's book) open in the Steam overlay or the default browser, never inside the game window
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) {
      let done = false;
      if (steam) { try { steam.overlay.activateToWebPage(url); done = true; } catch { /* overlay unavailable */ } }
      if (!done) shell.openExternal(url);
    }
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

function applyMode() {
  if (!win) return;
  if (cfg.mode === 'fullscreen') { win.setFullScreen(true); return; }
  if (win.isFullScreen()) win.setFullScreen(false);
  if (cfg.mode === 'borderless') win.setBounds(displayFor(win.getBounds()).bounds);
  else if (cfg.bounds) win.setBounds(cfg.bounds);
}
function notify() { win?.webContents.send('display:changed', cfg.mode); }

ipcMain.handle('display:get', () => cfg.mode);
ipcMain.handle('display:set', (_e, mode) => {
  if (!MODES.includes(mode) || mode === cfg.mode) return;
  if (cfg.mode === 'windowed' && win && !win.isFullScreen()) cfg.bounds = win.getBounds();
  cfg.mode = mode; save();
  if ((mode === 'borderless') !== built) {
    // frame changes need a new window
    const old = win; win = null; create(); old.destroy();
  } else { applyMode(); notify(); }
});

Menu.setApplicationMenu(null);
app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
