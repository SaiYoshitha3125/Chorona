import { describe, expect, it } from 'vitest';
import { createPhase0DemoProject } from '@/model';
import {
  ChoronaDatabase,
  buildUserCloudOAuthUrl,
  createLibraryFolder,
  deleteLibraryFolder,
  deleteLibraryProject,
  duplicateLibraryProject,
  exportProjectBundleZip,
  importProjectBundleZip,
  listBundlesInUserCloud,
  listLibraryFolders,
  listLibraryProjects,
  loadMediaBinary,
  renameLibraryProject,
  saveMediaBinary,
  saveProjectToLibrary,
  uploadBundleToUserCloud,
} from '@/storage';

describe('Phase 5 Project Library, .zip Bundles & User-Owned Cloud Sync', () => {
  it('supports folders, save, duplicate, rename, and delete in Dexie IndexedDB', async () => {
    const db = new ChoronaDatabase(`chorona_lib_test_${Date.now()}`);
    try {
      const folder = await createLibraryFolder('Client Reels', db);
      expect((await listLibraryFolders(db)).map((f) => f.name)).toContain('Client Reels');

      const proj = createPhase0DemoProject();
      await saveProjectToLibrary(proj, folder.name, db);

      const dup = await duplicateLibraryProject(proj.id, db);
      expect(dup).not.toBeNull();
      expect(dup!.name).toContain('(Copy)');
      expect(dup!.folder).toBe('Client Reels');

      const renamed = await renameLibraryProject(dup!.id, 'Final Director Cut', db);
      expect(renamed?.name).toBe('Final Director Cut');

      await deleteLibraryFolder(folder.id, db);
      const afterFolderDelete = await listLibraryProjects(db);
      expect(afterFolderDelete).toHaveLength(2);
      expect(afterFolderDelete.every((p) => p.folder === undefined)).toBe(true);

      await deleteLibraryProject(dup!.id, db);
      expect(await listLibraryProjects(db)).toHaveLength(1);
    } finally {
      await db.delete();
    }
  });

  it('exports and imports a complete .chorona.zip bundle including binary media', async () => {
    const dbSrc = new ChoronaDatabase(`chorona_zip_src_${Date.now()}`);
    const dbDst = new ChoronaDatabase(`chorona_zip_dst_${Date.now()}`);
    try {
      const proj = createPhase0DemoProject();
      const rawBytes = new Uint8Array([10, 20, 30, 40, 50, 60, 70, 80]);
      const sourceRef = await saveMediaBinary(
        'med_test_bin',
        new Blob([rawBytes], { type: 'image/png' }),
        dbSrc,
      );
      proj.mediaAssets['med_test_bin'] = {
        id: 'med_test_bin',
        name: 'sample.png',
        kind: 'image',
        mimeType: 'image/png',
        sizeBytes: rawBytes.byteLength,
        duration: 5,
        width: 100,
        height: 100,
        hasAudio: false,
        sourceRef,
        createdAt: new Date().toISOString(),
      };

      const exported = await exportProjectBundleZip(proj, dbSrc);
      expect(exported.mediaCount).toBe(1);
      expect(exported.filename.endsWith('.chorona.zip')).toBe(true);
      expect(exported.blob.size).toBeGreaterThan(50);

      const imported = await importProjectBundleZip(exported.blob, dbDst);
      expect(imported.project.id).toBe(proj.id);
      expect(imported.restoredMediaIds).toEqual(['med_test_bin']);

      const restoredBlob = await loadMediaBinary(
        imported.project.mediaAssets['med_test_bin'].sourceRef,
        dbDst,
      );
      expect(restoredBlob).not.toBeNull();
      const restoredBytes = new Uint8Array(await restoredBlob!.arrayBuffer());
      expect(Array.from(restoredBytes)).toEqual(Array.from(rawBytes));
    } finally {
      await dbSrc.delete();
      await dbDst.delete();
    }
  });

  it('targets only official Google Drive / Dropbox endpoints for user-owned cloud sync', async () => {
    const gUrl = buildUserCloudOAuthUrl('google-drive', 'my-client-id', 'https://example.app');
    expect(gUrl).toContain('accounts.google.com/o/oauth2/v2/auth');
    const dUrl = buildUserCloudOAuthUrl('dropbox', 'my-dbx-id', 'https://example.app');
    expect(dUrl).toContain('dropbox.com/oauth2/authorize');

    const seenUrls: string[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      seenUrls.push(String(input));
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      expect(auth).toBe('Bearer user-token-123');
      if (String(input).includes('googleapis.com/upload')) {
        return new Response(JSON.stringify({ id: 'gd_1', name: 'proj.chorona.zip' }), {
          status: 200,
        });
      }
      if (String(input).includes('googleapis.com/drive/v3/files')) {
        return new Response(
          JSON.stringify({ files: [{ id: 'gd_1', name: 'proj.chorona.zip', size: '1024' }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ id: 'dbx_1', name: 'proj.chorona.zip' }), {
        status: 200,
      });
    };

    const dummyZip = new Blob([new Uint8Array([80, 75, 3, 4])], { type: 'application/zip' });
    const gUpload = await uploadBundleToUserCloud(
      dummyZip,
      'proj.chorona.zip',
      { provider: 'google-drive', accessToken: 'user-token-123' },
      mockFetch,
    );
    expect(gUpload.id).toBe('gd_1');

    const gList = await listBundlesInUserCloud(
      { provider: 'google-drive', accessToken: 'user-token-123' },
      mockFetch,
    );
    expect(gList).toHaveLength(1);

    const dUpload = await uploadBundleToUserCloud(
      dummyZip,
      'proj.chorona.zip',
      { provider: 'dropbox', accessToken: 'user-token-123' },
      mockFetch,
    );
    expect(dUpload.id).toBe('dbx_1');
    expect(seenUrls.every((u) => u.includes('googleapis.com') || u.includes('dropboxapi.com'))).toBe(
      true,
    );
  });
});
