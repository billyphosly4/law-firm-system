import { app, safeStorage } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SECRET_KEYS, type SecretKey } from '@lexflow/shared';

/**
 * Tiny encrypted-at-rest store backed by the OS credential protection:
 *   macOS  → Keychain-backed safeStorage
 *   Windows → DPAPI
 * The ciphertext lives in userData; the key never leaves the OS store.
 *
 * Deliberately does NOT fall back to plaintext when encryption is unavailable.
 */
const STORE_FILE = 'secure-store.json';
const MAX_SECRET_BYTES = 64 * 1024;

type EncryptedStore = Record<string, string>;

function storePath(): string {
  return join(app.getPath('userData'), STORE_FILE);
}

function isSecretKey(value: unknown): value is SecretKey {
  return typeof value === 'string' && (SECRET_KEYS as readonly string[]).includes(value);
}

export function assertSecretKey(value: unknown): SecretKey {
  if (!isSecretKey(value)) throw new Error('Unknown secret key');
  return value;
}

function readStore(): EncryptedStore {
  const file = storePath();
  if (!existsSync(file)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const store: EncryptedStore = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string') store[key] = value;
    }
    return store;
  } catch (error) {
    console.error('[secrets] Could not read the secure store', error);
    return {};
  }
}

function writeStore(store: EncryptedStore): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS credential storage is unavailable');
  }
  const file = storePath();
  mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 });
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(store), { encoding: 'utf8', mode: 0o600 });
  renameSync(temp, file);
}

export function getSecret(key: SecretKey): string | null {
  if (!safeStorage.isEncryptionAvailable()) return null;
  const ciphertext = readStore()[key];
  if (!ciphertext) return null;
  try {
    return safeStorage.decryptString(Buffer.from(ciphertext, 'base64'));
  } catch (error) {
    // The OS key changed or the blob was tampered with: treat as signed out.
    console.warn(`[secrets] Could not decrypt "${key}"`, error);
    return null;
  }
}

export function setSecret(key: SecretKey, value: string): void {
  if (typeof value !== 'string') throw new TypeError('Secret value must be a string');
  if (Buffer.byteLength(value, 'utf8') > MAX_SECRET_BYTES) {
    throw new Error('Secret value exceeds the 64 KB limit');
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('OS credential storage is unavailable');
  }
  const store = readStore();
  store[key] = safeStorage.encryptString(value).toString('base64');
  writeStore(store);
}

export function deleteSecret(key: SecretKey): void {
  const store = readStore();
  if (key in store) {
    delete store[key];
    writeStore(store);
  }
}
