import { ChoronaDatabase, choronaDb } from './db';

const OPFS_MEDIA_DIR = 'chorona-media';

/**
 * Checks whether the browser supports Origin Private File System (OPFS)
 * with writable streams.
 */
export function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

async function getOpfsMediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_MEDIA_DIR, { create: true });
}

/**
 * Persists a binary media file locally.
 * Prefers OPFS (`opfs://media/<assetId>`) for large video files, and transparently
 * falls back to Dexie IndexedDB (`idb://media/<assetId>`) when OPFS is unavailable.
 */
export async function saveMediaBinary(
  assetId: string,
  blob: Blob,
  db: ChoronaDatabase = choronaDb,
): Promise<string> {
  if (isOpfsSupported()) {
    try {
      const dir = await getOpfsMediaDir();
      const fileHandle = await dir.getFileHandle(assetId, { create: true });
      if (typeof fileHandle.createWritable === 'function') {
        const writable = await fileHandle.createWritable();
        await writable.write(blob);
        await writable.close();
        return `opfs://media/${assetId}`;
      }
    } catch {
      // Fall through to IndexedDB storage (e.g., private browsing or Safari quirks)
    }
  }

  const buffer = await blob.arrayBuffer();
  await db.mediaBlobs.put({
    id: assetId,
    mimeType: blob.type || 'application/octet-stream',
    sizeBytes: blob.size,
    data: buffer,
    savedAt: new Date().toISOString(),
  });
  return `idb://media/${assetId}`;
}

/**
 * Loads a previously stored media file back as a Blob from OPFS or IndexedDB.
 */
export async function loadMediaBinary(
  sourceRef: string,
  db: ChoronaDatabase = choronaDb,
): Promise<Blob | null> {
  if (sourceRef.startsWith('opfs://media/')) {
    const assetId = sourceRef.slice('opfs://media/'.length);
    if (!isOpfsSupported()) return null;
    try {
      const dir = await getOpfsMediaDir();
      const fileHandle = await dir.getFileHandle(assetId);
      return await fileHandle.getFile();
    } catch {
      // Check IDB fallback in case storage backend migrated
      const rec = await db.mediaBlobs.get(assetId);
      return rec ? new Blob([rec.data], { type: rec.mimeType }) : null;
    }
  }

  if (sourceRef.startsWith('idb://media/')) {
    const assetId = sourceRef.slice('idb://media/'.length);
    const rec = await db.mediaBlobs.get(assetId);
    return rec ? new Blob([rec.data], { type: rec.mimeType }) : null;
  }

  return null;
}

/**
 * Deletes a stored binary media file from OPFS or IndexedDB.
 */
export async function deleteMediaBinary(
  sourceRef: string,
  db: ChoronaDatabase = choronaDb,
): Promise<void> {
  if (sourceRef.startsWith('opfs://media/')) {
    const assetId = sourceRef.slice('opfs://media/'.length);
    if (isOpfsSupported()) {
      try {
        const dir = await getOpfsMediaDir();
        await dir.removeEntry(assetId);
      } catch {
        // Ignore missing entries
      }
    }
    await db.mediaBlobs.delete(assetId);
    await db.mediaCaches.delete(assetId);
    return;
  }

  if (sourceRef.startsWith('idb://media/')) {
    const assetId = sourceRef.slice('idb://media/'.length);
    await db.mediaBlobs.delete(assetId);
    await db.mediaCaches.delete(assetId);
  }
}
