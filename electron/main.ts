import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
} from 'electron';

type WindowMode = 'dashboard' | 'orb';

const DASHBOARD_SIZE = { width: 1380, height: 860 };
const ORB_SIZE = { width: 264, height: 310 };
const SERVER_PORT = Number.parseInt(process.env.PORT ?? '3945', 10) || 3945;
const SERVER_ORIGIN = `http://127.0.0.1:${SERVER_PORT}`;

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let currentMode: WindowMode = 'dashboard';
let savedDashboardBounds: Electron.Rectangle | null = null;
let spawnedServer: ChildProcess | null = null;

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateCoralOrbPng(size: number): Buffer {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const maxR = size * 0.46;

  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0;
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const px = rowOff + 1 + x * 4;
      if (dist <= maxR) {
        const t = dist / maxR;
        if (t < 0.56) {
          raw[px] = 242;
          raw[px + 1] = Math.round(107 + (1 - t / 0.56) * 58);
          raw[px + 2] = Math.round(58 + (1 - t / 0.56) * 40);
          raw[px + 3] = 255;
        } else if (t < 0.72) {
          raw[px] = 24;
          raw[px + 1] = 19;
          raw[px + 2] = 16;
          raw[px + 3] = 255;
        } else {
          raw[px] = 245;
          raw[px + 1] = 130;
          raw[px + 2] = 66;
          raw[px + 3] = Math.round(255 * Math.min(1, (1 - t) * 4.5));
        }
      } else {
        raw[px + 3] = 0;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function checkHealthOnce(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(`${SERVER_ORIGIN}/health`, { timeout: 1200 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBackendServerRunning(): Promise<void> {
  if (await checkHealthOnce()) return;

  const projectRoot = path.resolve(__dirname, '..');
  const serverJs = path.join(projectRoot, 'dist-server', 'index.js');
  if (!fs.existsSync(serverJs)) return;

  // Spawn embedded Node backend using Electron's own Node mode so no external Node PATH is even required!
  spawnedServer = spawn(process.execPath, [serverJs], {
    cwd: projectRoot,
    stdio: 'ignore',
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
    },
  });

  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (await checkHealthOnce()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

function isTrustedSender(sender: Electron.WebContents): boolean {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && sender === mainWindow.webContents);
}

function bringWindowToFront(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (currentMode !== 'orb') {
    win.setAlwaysOnTop(true);
    setTimeout(() => {
      if (!win.isDestroyed() && currentMode !== 'orb') {
        win.setAlwaysOnTop(false);
      }
    }, 350);
  }
}

function applyWindowMode(mode: WindowMode, notifyRenderer = true): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (currentMode === 'dashboard' && mode === 'orb') {
    savedDashboardBounds = mainWindow.getBounds();
  }

  currentMode = mode;
  const display = screen.getDisplayMatching(mainWindow.getBounds());
  const wa = display.workArea;

  if (mode === 'orb') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    mainWindow.setMinimumSize(ORB_SIZE.width, ORB_SIZE.height);
    mainWindow.setBounds(
      {
        width: ORB_SIZE.width,
        height: ORB_SIZE.height,
        x: Math.round(wa.x + wa.width - ORB_SIZE.width - 18),
        y: Math.round(wa.y + wa.height - ORB_SIZE.height - 18),
      },
      true
    );
    mainWindow.setResizable(false);
    mainWindow.setAlwaysOnTop(true, 'screen-saver');
  } else {
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setResizable(true);
    mainWindow.setMinimumSize(940, 620);
    const w = Math.min(DASHBOARD_SIZE.width, wa.width - 36);
    const h = Math.min(DASHBOARD_SIZE.height, wa.height - 36);
    const bounds = savedDashboardBounds ?? {
      width: w,
      height: h,
      x: Math.round(wa.x + (wa.width - w) / 2),
      y: Math.round(wa.y + (wa.height - h) / 2),
    };
    mainWindow.setBounds(bounds, true);
  }

  mainWindow.show();
  if (notifyRenderer) {
    mainWindow.webContents.send('jarvis:window-mode-changed', mode);
  }
  rebuildTrayMenu();
}

function triggerF8Analysis(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('jarvis:hotkey-f8');
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'CRAUDE (localhost:3945)', enabled: false },
    { type: 'separator' },
    {
      label: 'Mostrar Janela',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) bringWindowToFront(mainWindow);
      },
    },
    {
      label: 'ANALISA AGORA (F8)',
      click: () => triggerF8Analysis(),
    },
    {
      label: currentMode === 'orb' ? 'Abrir Painel 3 Colunas (Alt+J)' : 'Modo Mini Orbe Flutuante (Alt+J)',
      click: () => applyWindowMode(currentMode === 'orb' ? 'dashboard' : 'orb', true),
    },
    { type: 'separator' },
    {
      label: 'CALA A BOCA',
      click: () => mainWindow?.webContents.send('jarvis:tray-action', 'shut_up'),
    },
    {
      label: 'Religar Cérebro',
      click: () => mainWindow?.webContents.send('jarvis:tray-action', 'reconnect'),
    },
    { type: 'separator' },
    {
      label: 'Sair',
      click: () => app.quit(),
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip('CRAUDE • F8 Analisa Agora • Alt+J Mini Orbe');
}

function createWindow(): void {
  const icon = nativeImage.createFromBuffer(generateCoralOrbPng(64));
  const wa = screen.getPrimaryDisplay().workArea;
  const width = Math.min(DASHBOARD_SIZE.width, wa.width - 36);
  const height = Math.min(DASHBOARD_SIZE.height, wa.height - 36);

  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    title: 'CRAUDE — by Mendes',
    width,
    height,
    minWidth: 940,
    minHeight: 620,
    frame: true,
    autoHideMenuBar: true,
    backgroundColor: '#120f0d',
    icon,
    show: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents.getURL();
    const isLocal = url.startsWith('http://127.0.0.1:') || url.startsWith('http://localhost:');
    if (isLocal && (permission === 'media' || permission === 'display-capture' || permission === 'notifications')) {
      callback(true);
      return;
    }
    callback(false);
  });

  const targetUrl = process.env.JARVIS_CLOUD_URL || SERVER_ORIGIN;
  void mainWindow.loadURL(targetUrl).then(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      bringWindowToFront(mainWindow);
    }
  });
}

function createTray(): void {
  if (tray) return;
  const icon = nativeImage.createFromBuffer(generateCoralOrbPng(32));
  tray = new Tray(icon);
  tray.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      bringWindowToFront(mainWindow);
    }
  });
  rebuildTrayMenu();
}

function registerHotkeys(): void {
  globalShortcut.register('F8', () => {
    triggerF8Analysis();
  });

  globalShortcut.register('Alt+J', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    applyWindowMode(currentMode === 'orb' ? 'dashboard' : 'orb', true);
  });
}

function registerIpcHandlers(): void {
  ipcMain.on('jarvis:set-window-mode', (event, mode: WindowMode) => {
    if (!isTrustedSender(event.sender)) return;
    if (mode !== 'dashboard' && mode !== 'orb') return;
    applyWindowMode(mode, false);
  });

  ipcMain.on('jarvis:set-always-on-top', (event, value: boolean) => {
    if (!isTrustedSender(event.sender) || !mainWindow) return;
    mainWindow.setAlwaysOnTop(Boolean(value), 'screen-saver');
  });

  ipcMain.handle('jarvis:list-sources', async (event) => {
    if (!isTrustedSender(event.sender)) return [];
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false,
    });
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      thumbnailDataUrl: s.thumbnail.toDataURL(),
      kind: s.id.startsWith('screen:') ? 'screen' : 'window',
    }));
  });

  // Direct native JPEG screen capture — zero WebRTC, zero freezes, works on any screen or game window!
  ipcMain.handle(
    'jarvis:capture-frame',
    async (event, opts?: { sourceId?: string; highDetail?: boolean }) => {
      if (!isTrustedSender(event.sender)) return null;
      try {
        const high = Boolean(opts?.highDetail);
        const targetSize = high ? { width: 1280, height: 720 } : { width: 960, height: 540 };
        const wantWindow = opts?.sourceId?.startsWith('window:');
        const sources = await desktopCapturer.getSources({
          types: wantWindow ? ['window', 'screen'] : ['screen', 'window'],
          thumbnailSize: targetSize,
          fetchWindowIcons: false,
        });
        const chosen =
          (opts?.sourceId ? sources.find((s) => s.id === opts.sourceId) : undefined) ??
          sources.find((s) => s.id.startsWith('screen:')) ??
          sources[0];
        if (!chosen || chosen.thumbnail.isEmpty()) return null;
        const sz = chosen.thumbnail.getSize();
        const jpegBuf = chosen.thumbnail.toJPEG(high ? 82 : 72);
        return {
          ok: true,
          jpegBase64: jpegBuf.toString('base64'),
          label: chosen.name,
          width: sz.width,
          height: sz.height,
        };
      } catch {
        return null;
      }
    }
  );

  ipcMain.on('jarvis:notify', (event, payload: { title?: string; body?: string }) => {
    if (!isTrustedSender(event.sender)) return;
    if (Notification.isSupported()) {
      new Notification({
        title: String(payload?.title || 'CRAUDE'),
        body: String(payload?.body || ''),
      }).show();
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      bringWindowToFront(mainWindow);
    }
  });

  void app.whenReady().then(async () => {
    await ensureBackendServerRunning();
    registerIpcHandlers();
    createWindow();
    createTray();
    registerHotkeys();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (spawnedServer) {
      try {
        spawnedServer.kill();
      } catch {
        // ignore
      }
      spawnedServer = null;
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
