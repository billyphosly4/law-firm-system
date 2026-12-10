import { app, safeStorage } from 'electron';
import { join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AppInfo } from '@lexflow/shared';

export const isDev = !app.isPackaged;

export const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL ?? 'http://localhost:5173';
export const devOrigin = new URL(DEV_SERVER_URL).origin;

/** The renderer bundle copied here by electron-builder `extraResources`. */
export const webRoot = join(process.resourcesPath, 'web');
export const webIndexPath = join(webRoot, 'index.html');

export function getAppInfo(): AppInfo {
  return {
    name: app.getName(),
    version: app.getVersion(),
    electronVersion: process.versions.electron ?? 'unknown',
    chromeVersion: process.versions.chrome ?? 'unknown',
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    secureStorageAvailable: safeStorage.isEncryptionAvailable(),
  };
}

/**
 * Only the dev server origin (development) or files under the packaged renderer
 * directory (production) may be navigated to inside the app window.
 */
export function isInternalNavigation(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (isDev) return url.origin === devOrigin;
    if (url.protocol !== 'file:') return false;
    return url.href.startsWith(pathToFileURL(webRoot + sep).href);
  } catch {
    return false;
  }
}
