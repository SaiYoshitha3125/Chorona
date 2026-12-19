/**
 * Client-side AES-256-GCM encryption + PBKDF2-SHA256 key derivation using Web Crypto API.
 * Used for encrypting sensitive BYOK keys, OAuth tokens, and portable encrypted backups.
 * Zero server-side keys; all cryptography happens on-device.
 */

export interface EncryptedEnvelope {
  format: 'chorona-aes256gcm-v1';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  iterations: number;
  createdAt: string;
}

const DEFAULT_PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const chunk = bytes.subarray(i, Math.min(bytes.length, i + step));
    bin += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getSubtle(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto API (SubtleCrypto) is required for AES-256-GCM encryption.');
  }
  return globalThis.crypto.subtle;
}

export async function deriveAesGcmKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters.');
  }
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    enc.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltCopy,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptTextAesGcm(
  plaintext: string,
  passphrase: string,
  iterations = DEFAULT_PBKDF2_ITERATIONS,
): Promise<EncryptedEnvelope> {
  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesGcmKey(passphrase, salt, iterations);

  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    format: 'chorona-aes256gcm-v1',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
    iterations,
    createdAt: new Date().toISOString(),
  };
}

export async function decryptTextAesGcm(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<string> {
  if (envelope?.format !== 'chorona-aes256gcm-v1') {
    throw new Error('Unsupported encrypted payload format.');
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(envelope.saltB64);
  const ivRaw = base64ToBytes(envelope.ivB64);
  const iv = new Uint8Array(ivRaw.byteLength);
  iv.set(ivRaw);
  const cipherRaw = base64ToBytes(envelope.ciphertextB64);
  const cipher = new Uint8Array(cipherRaw.byteLength);
  cipher.set(cipherRaw);

  const key = await deriveAesGcmKey(passphrase, salt, envelope.iterations || DEFAULT_PBKDF2_ITERATIONS);
  try {
    const plainBuf = await subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('Incorrect passphrase or corrupted encrypted data.');
  }
}

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const subtle = getSubtle();
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = await subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
