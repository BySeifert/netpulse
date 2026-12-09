import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { detectRouterProfile } from '../server/src/services/routerDetector';
import { type RunningNetPulseServer, startNetPulseServer } from '../server/src/server';
import type { WifiInterfaceTelemetry } from '../shared/types';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let backendServer: RunningNetPulseServer | null = null;
let isQuitting = false;
let latestTelemetrySummary = 'WLAN-Telemetrie wird geladen...';

// Single instance lock: focus existing window when user clicks Desktop icon again
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getAssetPath(filename: string): string {
  // Works both in dev (repo root/build) and packaged ASAR (app.getAppPath()/build)
  return path.join(app.getAppPath(), 'build', filename);
}

function getClientDistPath(): string {
  return path.join(app.getAppPath(), 'client', 'dist');
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

async function openExternalSafe(url: string): Promise<void> {
  if (!isSafeExternalUrl(url)) {
    throw new Error('Nur http:// und https:// URLs werden unterstützt.');
  }
  await shell.openExternal(url);
}

function showAndFocusWindow(): void {
  if (!mainWindow) return;
  if (!mainWindow.isVisible()) mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    { label: 'NetPulse Desktop', enabled: false },
    { label: latestTelemetrySummary, enabled: false },
    { type: 'separator' },
    {
      label: 'NetPulse öffnen',
      click: () => showAndFocusWindow(),
    },
    {
      label: 'Router-Oberfläche im Browser öffnen',
      click: async () => {
        try {
          const profile = await detectRouterProfile(false);
          if (profile.loginUrl) {
            await openExternalSafe(profile.loginUrl);
          }
        } catch {
          // ignore
        }
      },
    },
    {
      label: 'Speedtest starten',
      click: () => {
        showAndFocusWindow();
        mainWindow?.webContents.send('netpulse:tray-action', 'run-speedtest');
      },
    },
    { type: 'separator' },
    {
      label: 'Beenden',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function loadNativeIcon(filename: string): Electron.NativeImage {
  const fullPath = getAssetPath(filename);
  try {
    const buf = fs.readFileSync(fullPath);
    return nativeImage.createFromBuffer(buf);
  } catch {
    return nativeImage.createFromPath(fullPath);
  }
}

function setupTray(): void {
  let icon = loadNativeIcon('tray.png');
  if (icon.isEmpty()) {
    icon = loadNativeIcon('icon.png');
  }
  tray = new Tray(icon);
  tray.setToolTip('NetPulse — WLAN Audit & Telemetry');
  rebuildTrayMenu();

  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showAndFocusWindow();
    }
  });
}

function createMainWindow(appUrl: string): void {
  const icon = loadNativeIcon('icon.png');

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'NetPulse — WLAN Audit & Telemetry',
    icon: icon.isEmpty() ? undefined : icon,
    backgroundColor: '#0B0D10',
    show: true,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#111419',
      symbolColor: '#95A0B2',
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Ensure any external links (target="_blank") open in Windows default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-finish-load', () => {
    console.log('[NetPulse] Desktop UI loaded successfully.');
    mainWindow?.show();
  });

  mainWindow.webContents.on('did-fail-load', (_ev, code, desc, url) => {
    console.error(`[NetPulse] Failed to load UI (${code}): ${desc} (${url})`);
  });

  mainWindow.webContents.on('console-message', (_ev, level, message) => {
    if (level >= 2) {
      console.error(`[NetPulse Renderer L${level}] ${message}`);
    }
  });

  // Hide to System Tray on close unless quitting explicitly
  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  void mainWindow.loadURL(appUrl);
}

function registerIpcHandlers(): void {
  ipcMain.handle('netpulse:open-external', async (_event, url: string) => {
    try {
      await openExternalSafe(url);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.on('netpulse:set-titlebar-theme', (_event, theme: 'dark' | 'light') => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (typeof mainWindow.setTitleBarOverlay === 'function') {
      if (theme === 'light') {
        mainWindow.setTitleBarOverlay({
          color: '#FFFFFF',
          symbolColor: '#4B5563',
          height: 38,
        });
      } else {
        mainWindow.setTitleBarOverlay({
          color: '#111419',
          symbolColor: '#95A0B2',
          height: 38,
        });
      }
    }
  });
}

function updateTrayFromTelemetry(t: WifiInterfaceTelemetry): void {
  if (!tray) return;
  const summary = t.connected
    ? `${t.ssid} · ${t.band} Ch ${t.channel ?? '—'} · ${t.rssiDbm ?? '—'} dBm · ${t.rxRateMbps ?? '—'} Mbit/s`
    : 'WLAN nicht verbunden';
  if (summary !== latestTelemetrySummary) {
    latestTelemetrySummary = summary;
    tray.setToolTip(`NetPulse — ${summary}`);
    rebuildTrayMenu();
  }
}

function setupAutoUpdater(): void {
  // Only check for updates in packaged NSIS installations (not in dev or Portable EXE)
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_DIR) {
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => {
    console.log(`[NetPulse Updater] Update verfügbar: v${info.version}`);
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log(`[NetPulse Updater] Update v${info.version} geladen (Installation beim Beenden).`);
  });

  autoUpdater.on('error', (err) => {
    // Fail silently when offline or GitHub Releases is unreachable
    console.warn('[NetPulse Updater] Update-Prüfung übersprungen:', err?.message ?? String(err));
  });

  // Delay check slightly so initial window startup remains instant
  setTimeout(() => {
    void autoUpdater.checkForUpdatesAndNotify().catch(() => {
      // handled silently via error listener
    });
  }, 5000);
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.netpulse.wifi.desktop');
  registerIpcHandlers();

  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const devUrl = process.env.NETPULSE_DEV_URL;

  backendServer = await startNetPulseServer({
    host: '127.0.0.1',
    port: 0, // Ephemeral free localhost port, zero port conflicts
    dataDir,
    clientDistDir: getClientDistPath(),
    autoImportWifiFix: false,
    openExternalFn: openExternalSafe,
    onTelemetrySample: updateTrayFromTelemetry,
  });

  setupTray();
  createMainWindow(devUrl || backendServer.url);
  setupAutoUpdater();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', () => {
  if (backendServer) {
    void backendServer.close();
    backendServer = null;
  }
});

app.on('window-all-closed', () => {
  // Keep alive in System Tray on Windows; quit only when explicitly requested
  if (isQuitting) {
    app.quit();
  }
});
