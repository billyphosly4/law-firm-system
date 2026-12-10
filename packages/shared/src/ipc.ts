/**
 * IPC channel names and the typed contract shared by main, preload and renderer.
 *
 * The preload exposes only the `LexFlowBridge` surface. `ipcRenderer` itself is
 * never exposed to the renderer, and main verifies the sender before every call.
 */
export const IPC = {
  appGetInfo: 'app:get-info',
  secretGet: 'secrets:get',
  secretSet: 'secrets:set',
  secretDelete: 'secrets:delete',
  updateGetStatus: 'updates:get-status',
  updateCheck: 'updates:check',
  updateInstall: 'updates:install',
  updateStatus: 'updates:status',
  shellOpenExternal: 'shell:open-external',
} as const;

export type IpcChannel = (typeof IPC)[keyof typeof IPC];

/** Keys the main process is willing to encrypt with the OS credential store. */
export const SECRET_KEYS = ['supabase.auth'] as const;
export type SecretKey = (typeof SECRET_KEYS)[number];

export interface AppInfo {
  name: string;
  version: string;
  electronVersion: string;
  chromeVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  secureStorageAvailable: boolean;
}

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'available'; version: string }
  | { state: 'not-available'; version?: string }
  | { state: 'downloading'; percent: number; version?: string }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string }
  | { state: 'disabled'; reason: string };

/**
 * The complete, frozen API exposed on `window.lexflow` by the preload script.
 * Nothing else crosses the context bridge.
 */
export interface LexFlowBridge {
  readonly platform: 'desktop';
  app: {
    getInfo(): Promise<AppInfo>;
  };
  secrets: {
    get(key: SecretKey): Promise<string | null>;
    set(key: SecretKey, value: string): Promise<void>;
    delete(key: SecretKey): Promise<void>;
  };
  updates: {
    getStatus(): Promise<UpdateStatus>;
    check(): Promise<UpdateStatus>;
    install(): Promise<void>;
    onStatus(callback: (status: UpdateStatus) => void): () => void;
  };
  shell: {
    openExternal(url: string): Promise<void>;
  };
}

/**
 * Request/response contract used to type `ipcMain.handle` wrappers.
 * Event-only channels (`updates:status`) are not in this map.
 */
export interface IpcContract {
  [IPC.appGetInfo]: { args: []; result: AppInfo };
  [IPC.secretGet]: { args: [key: SecretKey]; result: string | null };
  [IPC.secretSet]: { args: [key: SecretKey, value: string]; result: void };
  [IPC.secretDelete]: { args: [key: SecretKey]; result: void };
  [IPC.updateGetStatus]: { args: []; result: UpdateStatus };
  [IPC.updateCheck]: { args: []; result: UpdateStatus };
  [IPC.updateInstall]: { args: []; result: void };
  [IPC.shellOpenExternal]: { args: [url: string]; result: void };
}
