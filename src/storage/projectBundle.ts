import { Project, parseProjectJson } from '@/model';
import { sanitizeFileName, stripPrototypePollution } from '@/security';
import { ChoronaDatabase, choronaDb } from './db';
import { loadMediaBinary, saveMediaBinary } from './opfs';

export interface ProjectBundleManifest {
  format: 'chorona-bundle';
  version: 1;
  exportedAt: string;
  projectId: string;
  projectName: string;
  mediaFiles: { assetId: string; path: string; mimeType: string }[];
}

/**
 * Packages a Chorona project and all locally stored media binaries into a portable .zip Blob.
 * Uses fflate (MIT) with lazy dynamic import so zero zip code is parsed until needed.
 */
export async function exportProjectBundleZip(
  project: Project,
  db: ChoronaDatabase = choronaDb,
): Promise<{ blob: Blob; filename: string; mediaCount: number }> {
  const { zipSync, strToU8 } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  const mediaFiles: ProjectBundleManifest['mediaFiles'] = [];

  for (const asset of Object.values(project.mediaAssets)) {
    const blob = await loadMediaBinary(asset.sourceRef, db);
    if (!blob) continue;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const path = `media/${asset.id}`;
    files[path] = bytes;
    mediaFiles.push({
      assetId: asset.id,
      path,
      mimeType: asset.mimeType || blob.type || 'application/octet-stream',
    });
  }

  const manifest: ProjectBundleManifest = {
    format: 'chorona-bundle',
    version: 1,
    exportedAt: new Date().toISOString(),
    projectId: project.id,
    projectName: project.name,
    mediaFiles,
  };

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  files['project.json'] = strToU8(JSON.stringify(project, null, 2));

  const zipped = zipSync(files, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);

  const safeName =
    project.name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'chorona_project';
  return {
    blob: new Blob([copy.buffer], { type: 'application/zip' }),
    filename: `${safeName}.chorona.zip`,
    mediaCount: mediaFiles.length,
  };
}

/**
 * Restores a Chorona .zip project bundle back into local OPFS/IndexedDB storage.
 */
export async function importProjectBundleZip(
  input: Blob | Uint8Array,
  db: ChoronaDatabase = choronaDb,
): Promise<{ project: Project; restoredMediaIds: string[] }> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const bytes =
    input instanceof Uint8Array ? input : new Uint8Array(await input.arrayBuffer());
  const extracted = unzipSync(bytes);

  const projectEntry = extracted['project.json'];
  if (!projectEntry) {
    throw new Error('Invalid Chorona bundle: missing project.json');
  }

  const rawParsed = stripPrototypePollution(JSON.parse(strFromU8(projectEntry)));
  const project = parseProjectJson(JSON.stringify(rawParsed));
  const manifestEntry = extracted['manifest.json'];
  const manifest: ProjectBundleManifest | null = manifestEntry
    ? (stripPrototypePollution(JSON.parse(strFromU8(manifestEntry))) as ProjectBundleManifest)
    : null;

  const mimeMap = new Map<string, string>();
  for (const item of manifest?.mediaFiles ?? []) {
    mimeMap.set(item.assetId, item.mimeType);
  }

  const restoredMediaIds: string[] = [];
  for (const [path, fileBytes] of Object.entries(extracted)) {
    if (!path.startsWith('media/')) continue;
    const assetId = sanitizeFileName(path.slice('media/'.length), '');
    if (!assetId) continue;
    const mimeType =
      mimeMap.get(assetId) ??
      project.mediaAssets[assetId]?.mimeType ??
      'application/octet-stream';
    const safeCopy = new Uint8Array(fileBytes.byteLength);
    safeCopy.set(fileBytes);
    const blob = new Blob([safeCopy.buffer], { type: mimeType });
    const sourceRef = await saveMediaBinary(assetId, blob, db);
    if (project.mediaAssets[assetId]) {
      project.mediaAssets[assetId] = {
        ...project.mediaAssets[assetId],
        sourceRef,
      };
    }
    restoredMediaIds.push(assetId);
  }

  return { project, restoredMediaIds };
}
