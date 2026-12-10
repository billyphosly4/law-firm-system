import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  SECRET_KEYS,
  type LexFlowBridge,
  type SecretKey,
  type UpdateStatus,
} from '@lexflow/shared';

const MAX_SECRET_BYTES = 64 * 1024;

function assertSecretKey(value: unknown): SecretKey {
  if (typeof value !== 'string' || !(SECRET_KEYS as readonly string[]).includes(value)) {
    throw new TypeError('Unsupported secret key');
  }
  return value as SecretKey;
}

function assertSecretValue(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('Secret value must be a string');
  if (new TextEncoder().encode(value).byteLength > MAX_SECRET_BYTES) {
    throw new RangeError('Secret value exceeds the 64 KB limit');
  }
  return value;
}

const bridge: LexFlowBridge = {
  platform: 'desktop',
  app: {
    getInfo: () => ipcRenderer.invoke(IPC.appGetInfo),
  },
  secrets: {
    get: (key) => ipcRenderer.invoke(IPC.secretGet, assertSecretKey(key)),
    set: (key, value) =>
      ipcRenderer.invoke(IPC.secretSet, assertSecretKey(key), assertSecretValue(value)),
    delete: (key) => ipcRenderer.invoke(IPC.secretDelete, assertSecretKey(key)),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke(IPC.updateGetStatus),
    check: () => ipcRenderer.invoke(IPC.updateCheck),
    install: () => ipcRenderer.invoke(IPC.updateInstall),
    onStatus: (callback) => {
      if (typeof callback !== 'function') throw new TypeError('Status callback is required');
      const listener = (_event: Electron.IpcRendererEvent, status: UpdateStatus): void => {
        callback(status);
      };
      ipcRenderer.on(IPC.updateStatus, listener);
      return () => {
        ipcRenderer.removeListener(IPC.updateStatus, listener);
      };
    },
  },
  shell: {
    openExternal: async (url) => {
      if (typeof url !== 'string') throw new TypeError('URL must be a string');
      await ipcRenderer.invoke(IPC.shellOpenExternal, url);
    },
  },
};

function deepFreeze<T extends object>(value: T): T {
  for (const child of Object.values(value)) {
    if (child && typeof child === 'object') deepFreeze(child);
  }
  return Object.freeze(value);
}

if (!process.contextIsolated) {
  throw new Error('Refusing to start without context isolation');
}

// The only object the renderer can see. No raw ipcRenderer, no Node APIs.
contextBridge.exposeInMainWorld('lexflow', deepFreeze(bridge));
