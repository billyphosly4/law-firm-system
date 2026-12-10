import { app, BrowserWindow } from 'electron';
import { registerIpcHandlers } from './ipc';
import { installApplicationMenu } from './menu';
import { installSecurityPolicy } from './security';
import { initAutoUpdater, shutdownAutoUpdater } from './updates';
import { createMainWindow } from './window';

app.setName('LexFlow');
if (process.platform === 'win32') app.setAppUserModelId('com.lexflow.desktop');
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('password-store', 'gnome-libsecret');
}

// Force the Chromium sandbox for every renderer, including any future windows.
app.enableSandbox();

let mainWindow: BrowserWindow | null = null;

function openWindow(): BrowserWindow {
  const win = createMainWindow();
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  mainWindow = win;
  return win;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app
    .whenReady()
    .then(() => {
      installSecurityPolicy();
      installApplicationMenu();
      registerIpcHandlers(() => mainWindow);
      openWindow();
      initAutoUpdater();

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) openWindow();
      });
    })
    .catch((error: unknown) => {
      console.error('[main] Failed to start LexFlow:', error);
      app.quit();
    });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => shutdownAutoUpdater());
}
