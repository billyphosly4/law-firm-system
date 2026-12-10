import { BrowserWindow } from 'electron';
import { join } from 'node:path';
import { DEV_SERVER_URL, isDev, webIndexPath } from './env';

export function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    show: false,
    backgroundColor: '#06090d',
    title: 'LexFlow',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      // Hardened renderer: no Node, no shared context, OS-level sandbox.
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      devTools: isDev,
      spellcheck: true,
      safeDialogs: true,
      navigateOnDragDrop: false,
      backgroundThrottling: true,
    },
  });

  win.once('ready-to-show', () => win.show());

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[window] Renderer process gone:', details.reason);
  });

  if (isDev) {
    void win.loadURL(DEV_SERVER_URL);
  } else {
    void win.loadFile(webIndexPath);
  }

  return win;
}
