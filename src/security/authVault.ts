import { create } from 'zustand';
import { EncryptedEnvelope, decryptTextAesGcm, encryptTextAesGcm, sha256Hex } from './cryptoVault';

const AUTH_CONFIG_STORAGE_KEY = 'chorona:local-auth:v1';
const VAULT_SECRETS_STORAGE_KEY = 'chorona:vault-secrets:v1';

export interface LocalAuthRecord {
  enabled: boolean;
  label: string;
  salt: string;
  passcodeHash: string;
  updatedAt: string;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function readStoredAuth(): LocalAuthRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_CONFIG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalAuthRecord;
    return parsed?.enabled ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredAuth(record: LocalAuthRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!record) window.localStorage.removeItem(AUTH_CONFIG_STORAGE_KEY);
    else window.localStorage.setItem(AUTH_CONFIG_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage quota restrictions
  }
}

async function hashPasscode(passcode: string, salt: string): Promise<string> {
  return sha256Hex(`chorona-auth:${salt}:${passcode}`);
}

interface AuthVaultState {
  authRecord: LocalAuthRecord | null;
  isLocked: boolean;
  /** Active passphrase kept only in volatile memory while unlocked; cleared on lock. */
  activePassphrase: string | null;
  configurePasscode: (passcode: string, label?: string) => Promise<void>;
  disablePasscode: (currentPasscode: string) => Promise<void>;
  unlockWithPasscode: (passcode: string) => Promise<boolean>;
  lockVault: () => void;
  saveEncryptedSecret: (secretName: string, secretValue: string) => Promise<void>;
  loadEncryptedSecret: (secretName: string) => Promise<string | null>;
  clearEncryptedSecrets: () => void;
}

const initialRecord = readStoredAuth();

export const useAuthVaultStore = create<AuthVaultState>((set, get) => ({
  authRecord: initialRecord,
  isLocked: Boolean(initialRecord?.enabled),
  activePassphrase: null,

  configurePasscode: async (passcode, label = 'Local Studio Vault') => {
    const clean = passcode.trim();
    if (clean.length < 4) {
      throw new Error('Passcode must be at least 4 characters.');
    }
    const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const salt = Array.from(saltBytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const passcodeHash = await hashPasscode(clean, salt);
    const record: LocalAuthRecord = {
      enabled: true,
      label: label.trim() || 'Local Studio Vault',
      salt,
      passcodeHash,
      updatedAt: new Date().toISOString(),
    };
    writeStoredAuth(record);
    set({ authRecord: record, isLocked: false, activePassphrase: clean });
  },

  disablePasscode: async (currentPasscode) => {
    const rec = get().authRecord;
    if (!rec) return;
    const candidateHash = await hashPasscode(currentPasscode.trim(), rec.salt);
    if (!constantTimeEquals(candidateHash, rec.passcodeHash)) {
      throw new Error('Incorrect current passcode.');
    }
    writeStoredAuth(null);
    set({ authRecord: null, isLocked: false, activePassphrase: null });
  },

  unlockWithPasscode: async (passcode) => {
    const rec = get().authRecord;
    if (!rec) {
      set({ isLocked: false });
      return true;
    }
    const candidateHash = await hashPasscode(passcode.trim(), rec.salt);
    if (!constantTimeEquals(candidateHash, rec.passcodeHash)) {
      return false;
    }
    set({ isLocked: false, activePassphrase: passcode.trim() });
    return true;
  },

  lockVault: () => {
    const rec = get().authRecord;
    if (!rec) return;
    // Zero volatile passphrase on lock
    set({ isLocked: true, activePassphrase: null });
  },

  saveEncryptedSecret: async (secretName, secretValue) => {
    const pass = get().activePassphrase;
    if (!pass) {
      throw new Error('Enable and unlock your Local Passcode Vault before saving encrypted API keys.');
    }
    const envelope = await encryptTextAesGcm(secretValue, pass);
    if (typeof window === 'undefined') return;
    const existingRaw = window.localStorage.getItem(VAULT_SECRETS_STORAGE_KEY);
    const map: Record<string, EncryptedEnvelope> = existingRaw ? JSON.parse(existingRaw) : {};
    map[secretName] = envelope;
    window.localStorage.setItem(VAULT_SECRETS_STORAGE_KEY, JSON.stringify(map));
  },

  loadEncryptedSecret: async (secretName) => {
    const pass = get().activePassphrase;
    if (!pass || typeof window === 'undefined') return null;
    const existingRaw = window.localStorage.getItem(VAULT_SECRETS_STORAGE_KEY);
    if (!existingRaw) return null;
    const map = JSON.parse(existingRaw) as Record<string, EncryptedEnvelope>;
    const env = map[secretName];
    if (!env) return null;
    return decryptTextAesGcm(env, pass);
  },

  clearEncryptedSecrets: () => {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(VAULT_SECRETS_STORAGE_KEY);
    }
  },
}));
