import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { IPC, type IpcContract } from '@lexflow/shared';
import { getAppInfo } from './env';
import { assertSecretKey, deleteSecret, getSecret, setSecret } from './secrets';
import { openExternalUrl } from './security';
import { checkForUpdates, getUpdateStatus, installUpdate } from './updates';

type Handler<C extends keyof IpcContract> = (
  event: IpcMainInvokeEvent,
  ...args: IpcContract[C]['args']
) => IpcContract[C]['result'] | Promise<IpcContract[C]['result']>;

/**
 * Every IPC request must come from the single app window's main frame.
 * This blocks subframes, devtools-spawned windows and any other webContents.
 */
function assertTrustedSender(
  event: IpcMainInvokeEvent,
  getWindow: () => BrowserWindow | null,
): void {
  const win = getWindow();
  if (!win || win.isDestroyed() || event.sender !== win.webContents) {
    throw new Error('Blocked IPC from an untrusted sender');
  }
  if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) {
    throw new Error('Blocked IPC from a subframe');
  }
}

export function registerIpcHandlers(getWindow: () => BrowserWindow | null): void {
  const handle = <C extends keyof IpcContract>(channel: C, handler: Handler<C>): void => {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
      assertTrustedSender(event, getWindow);
      return handler(event, ...(args as IpcContract[C]['args']));
    });
  };

  handle(IPC.appGetInfo, () => getAppInfo());

  // Secrets are validated twice: in preload and again here.
  handle(IPC.secretGet, (_event, key) => getSecret(assertSecretKey(key)));
  handle(IPC.secretSet, (_event, key, value) => {
    setSecret(assertSecretKey(key), value);
  });
  handle(IPC.secretDelete, (_event, key) => {
    deleteSecret(assertSecretKey(key));
  });

  handle(IPC.updateGetStatus, () => getUpdateStatus());
  handle(IPC.updateCheck, () => checkForUpdates());
  handle(IPC.updateInstall, () => {
    installUpdate();
  });

  handle(IPC.shellOpenExternal, async (_event, url) => {
    const opened = await openExternalUrl(url);
    if (!opened) throw new Error('Only credential-free HTTPS links may be opened');
  });
}
