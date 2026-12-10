import type { LexFlowBridge } from '@lexflow/shared';
import { getDesktopBridge } from './bridge';

/**
 * Supabase auth persistence.
 *
 * Desktop: one encrypted bucket in the OS credential store (Keychain / DPAPI)
 * via the preload secrets API. Multiple Supabase keys (session + PKCE verifier)
 * are serialized into that single bucket.
 *
 * Browser: localStorage, which is the normal web session model. The desktop app
 * never uses this path.
 */
const SECURE_SECRET_KEY = 'supabase.auth';
const FALLBACK_PREFIX = 'lexflow.auth.';

export interface AuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

function parseBucket(raw: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const bucket: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') bucket[key] = value;
    }
    return bucket;
  } catch {
    return {};
  }
}

class SecureStoreAdapter implements AuthStorage {
  private cache: Record<string, string> | null = null;
  private loadPromise: Promise<void> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly bridge: LexFlowBridge) {}

  async getItem(key: string): Promise<string | null> {
    await this.ensureLoaded();
    return this.cache?.[key] ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.ensureLoaded();
    this.cache = { ...(this.cache ?? {}), [key]: value };
    await this.persist();
  }

  async removeItem(key: string): Promise<void> {
    await this.ensureLoaded();
    const next = { ...(this.cache ?? {}) };
    delete next[key];
    this.cache = next;
    await this.persist();
  }

  private ensureLoaded(): Promise<void> {
    if (this.cache) return Promise.resolve();
    this.loadPromise ??= this.load();
    return this.loadPromise;
  }

  private async load(): Promise<void> {
    try {
      const raw = await this.bridge.secrets.get(SECURE_SECRET_KEY);
      this.cache = raw ? parseBucket(raw) : {};
    } catch (error) {
      console.error('[auth-storage] Could not read the secure session', error);
      this.cache = {};
    }
  }

  private persist(): Promise<void> {
    const payload = JSON.stringify(this.cache ?? {});
    this.writeChain = this.writeChain
      .then(() => this.bridge.secrets.set(SECURE_SECRET_KEY, payload))
      .catch((error: unknown) => {
        console.error('[auth-storage] Could not save the secure session', error);
      });
    return this.writeChain;
  }
}

const browserStorage: AuthStorage = {
  async getItem(key) {
    try {
      return window.localStorage.getItem(FALLBACK_PREFIX + key);
    } catch {
      return null;
    }
  },
  async setItem(key, value) {
    try {
      window.localStorage.setItem(FALLBACK_PREFIX + key, value);
    } catch (error) {
      console.warn('[auth-storage] localStorage is unavailable', error);
    }
  },
  async removeItem(key) {
    try {
      window.localStorage.removeItem(FALLBACK_PREFIX + key);
    } catch {
      // ignore
    }
  },
};

export function createAuthStorage(): AuthStorage {
  const bridge = getDesktopBridge();
  return bridge ? new SecureStoreAdapter(bridge) : browserStorage;
}
