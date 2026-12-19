import { Capacitor, registerPlugin } from '@capacitor/core';

interface ChoronaExportNativePlugin {
  beginFile(options: { filename: string }): Promise<{ token: string }>;
  appendChunk(options: { token: string; base64Chunk: string }): Promise<{ ok: boolean }>;
  finishSave(options: {
    token: string;
    filename: string;
    mimeType: string;
  }): Promise<{ saved: boolean; location: string; uri: string }>;
  finishShare(options: {
    token: string;
    filename: string;
    mimeType: string;
    title: string;
  }): Promise<{ shared: boolean }>;
}

const ChoronaExportNative = registerPlugin<ChoronaExportNativePlugin>('ChoronaExport');

export function isNativeAndroidApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function inferMimeType(blob: Blob, filename: string): string {
  if (blob.type) return blob.type;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.srt') || lower.endsWith('.vtt')) return 'text/plain';
  return 'application/octet-stream';
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(bytes.length, i + step));
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

/**
 * Streams a Blob in 512 KB chunks to the native Android cache directory so even
 * large 1080p/4K MP4 videos never exceed the Capacitor bridge payload limit.
 */
async function stageBlobOnAndroid(blob: Blob, filename: string): Promise<string> {
  const { token } = await ChoronaExportNative.beginFile({ filename });
  const chunkSize = 512 * 1024; // 512 KB binary (~682 KB base64)
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const slice = blob.slice(offset, Math.min(blob.size, offset + chunkSize));
    const bytes = new Uint8Array(await slice.arrayBuffer());
    const base64Chunk = uint8ToBase64(bytes);
    await ChoronaExportNative.appendChunk({ token, base64Chunk });
  }
  return token;
}

/**
 * Saves a Blob directly into Android MediaStore (Gallery / Music / Downloads)
 * with zero legacy storage permissions required on Android 10+.
 */
export async function saveBlobNativeAndroid(
  blob: Blob,
  filename: string,
): Promise<{ location: string; uri: string }> {
  const mimeType = inferMimeType(blob, filename);
  const token = await stageBlobOnAndroid(blob, filename);
  const res = await ChoronaExportNative.finishSave({ token, filename, mimeType });
  return { location: res.location, uri: res.uri };
}

/**
 * Opens the native Android Share Sheet (WhatsApp, Instagram, YouTube, Quick Share, etc.)
 * with the exported media file attached via FileProvider.
 */
export async function shareBlobNativeAndroid(
  blob: Blob,
  filename: string,
  title = 'Chorona Export',
): Promise<void> {
  const mimeType = inferMimeType(blob, filename);
  const token = await stageBlobOnAndroid(blob, filename);
  await ChoronaExportNative.finishShare({ token, filename, mimeType, title });
}
