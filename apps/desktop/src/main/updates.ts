import { app, BrowserWindow } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import { IPC, type UpdateStatus } from '@lexflow/shared';

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
let currentStatus: UpdateStatus = { state: 'idle' };
let timer: NodeJS.Timeout | null = null;

function publish(next: UpdateStatus): void {
  currentStatus = next;
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IPC.updateStatus, next);
  }
}

export function getUpdateStatus(): UpdateStatus {
  return currentStatus;
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!app.isPackaged) {
    const disabled: UpdateStatus = {
      state: 'disabled',
      reason: 'Auto-update is only enabled in packaged builds.',
    };
    publish(disabled);
    return disabled;
  }

  publish({ state: 'checking' });
  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    publish({
      state: 'error',
      message: error instanceof Error ? error.message : 'Update check failed.',
    });
  }
  return currentStatus;
}

export function installUpdate(): void {
  if (currentStatus.state !== 'downloaded') {
    throw new Error('No update has been downloaded yet.');
  }
  // Close the app, apply the update, then relaunch.
  autoUpdater.quitAndInstall(false, true);
}

export function initAutoUpdater(): void {
  if (!app.isPackaged) {
    publish({
      state: 'disabled',
      reason: 'Auto-update is only enabled in packaged builds.',
    });
    return;
  }

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => publish({ state: 'checking' }));
  autoUpdater.on('update-available', (info: UpdateInfo) =>
    publish({ state: 'available', version: info.version }),
  );
  autoUpdater.on('update-not-available', (info: UpdateInfo) =>
    publish({ state: 'not-available', version: info.version }),
  );
  autoUpdater.on('download-progress', (progress) =>
    publish({
      state: 'downloading',
      percent: Math.round(progress.percent),
      version: currentStatus.state === 'available' ? currentStatus.version : undefined,
    }),
  );
  autoUpdater.on('update-downloaded', (info: UpdateInfo) =>
    publish({ state: 'downloaded', version: info.version }),
  );
  autoUpdater.on('error', (error: Error) =>
    publish({ state: 'error', message: error.message }),
  );

  void checkForUpdates();
  timer = setInterval(() => {
    void checkForUpdates();
  }, CHECK_INTERVAL_MS);
  timer.unref();
}

export function shutdownAutoUpdater(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
