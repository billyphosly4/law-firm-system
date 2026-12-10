import { app, session, shell, type WebContents } from 'electron';
import { buildDevCsp } from '@lexflow/shared';
import { devOrigin, isDev, isInternalNavigation } from './env';

/**
 * Opens an external URL only when it is a credential-free HTTPS link.
 * Returns false (and does nothing) otherwise.
 */
export async function openExternalUrl(rawUrl: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) {
    return false;
  }
  await shell.openExternal(url.toString());
  return true;
}

function installCspHeader(): void {
  // Production CSP is baked into index.html by the Vite build. Dev needs a
  // header because the dev server serves an unmodified index.html.
  if (!isDev) return;
  const csp = buildDevCsp(devOrigin);

  session.defaultSession.webRequest.onHeadersReceived(
    { urls: [`${devOrigin}/*`] },
    (details, callback) => {
      const headers = { ...details.responseHeaders };
      for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === 'content-security-policy') delete headers[key];
      }
      headers['Content-Security-Policy'] = [csp];
      callback({ responseHeaders: headers });
    },
  );
}

function hardenContents(contents: WebContents): void {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  contents.setWindowOpenHandler(({ url }) => {
    void openExternalUrl(url);
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (isInternalNavigation(url)) return;
    event.preventDefault();
    void openExternalUrl(url);
  });
}

/**
 * Call once after `app.whenReady()`, before creating the first window.
 */
export function installSecurityPolicy(): void {
  installCspHeader();

  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler(() => false);

  app.on('web-contents-created', (_event, contents) => hardenContents(contents));
}
