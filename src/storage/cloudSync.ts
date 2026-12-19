/**
 * Optional, disabled-by-default sync to the user's OWN Google Drive or Dropbox account.
 * Zero vendor servers, zero vendor storage, zero telemetry.
 * Calls the official Google Drive v3 or Dropbox v2 APIs directly from the user's browser
 * using a user-supplied OAuth access token.
 */

export type CloudSyncProvider = 'google-drive' | 'dropbox';

export interface CloudSyncConfig {
  provider: CloudSyncProvider;
  accessToken: string;
  folderName?: string;
}

export interface RemoteCloudBundle {
  id: string;
  name: string;
  modifiedTime?: string;
  sizeBytes?: number;
}

export function buildUserCloudOAuthUrl(
  provider: CloudSyncProvider,
  clientId: string,
  redirectUri: string,
): string {
  const cleanId = clientId.trim();
  if (!cleanId) throw new Error('Enter your own OAuth Client ID first.');
  if (provider === 'google-drive') {
    const params = new URLSearchParams({
      client_id: cleanId,
      redirect_uri: redirectUri,
      response_type: 'token',
      scope: 'https://www.googleapis.com/auth/drive.file',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }
  const params = new URLSearchParams({
    client_id: cleanId,
    redirect_uri: redirectUri,
    response_type: 'token',
  });
  return `https://www.dropbox.com/oauth2/authorize?${params.toString()}`;
}

/**
 * Uploads a .chorona.zip project bundle directly to the user's own Drive or Dropbox.
 */
export async function uploadBundleToUserCloud(
  zipBlob: Blob,
  filename: string,
  config: CloudSyncConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; name: string }> {
  const token = config.accessToken.trim();
  if (!token) {
    throw new Error('Provide a valid OAuth access token for your own cloud account.');
  }

  if (config.provider === 'google-drive') {
    const metadata = new Blob(
      [JSON.stringify({ name: filename, mimeType: 'application/zip' })],
      { type: 'application/json' },
    );
    const form = new FormData();
    form.append('metadata', metadata);
    form.append('file', zipBlob, filename);

    const resp = await fetchImpl(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      },
    );
    if (!resp.ok) {
      throw new Error(`Google Drive upload failed (${resp.status}). Check your token permissions.`);
    }
    const data = (await resp.json()) as { id: string; name: string };
    return { id: data.id, name: data.name ?? filename };
  }

  // Dropbox Content Upload API v2
  const folder = (config.folderName || '/Chorona').replace(/\/+$/, '');
  const path = `${folder.startsWith('/') ? folder : `/${folder}`}/${filename}`;
  const resp = await fetchImpl('https://content.dropboxapi.com/2/files/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({
        path,
        mode: 'overwrite',
        autorename: false,
        mute: true,
      }),
    },
    body: zipBlob,
  });
  if (!resp.ok) {
    throw new Error(`Dropbox upload failed (${resp.status}). Check your token permissions.`);
  }
  const data = (await resp.json()) as { id?: string; path_display?: string; name?: string };
  return { id: data.id ?? path, name: data.name ?? filename };
}

/**
 * Lists .chorona.zip backups in the user's own Google Drive or Dropbox account.
 */
export async function listBundlesInUserCloud(
  config: CloudSyncConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteCloudBundle[]> {
  const token = config.accessToken.trim();
  if (!token) throw new Error('Access token is required.');

  if (config.provider === 'google-drive') {
    const q = encodeURIComponent("name contains '.chorona.zip' and trashed = false");
    const resp = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime,size)`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!resp.ok) throw new Error(`Google Drive list failed (${resp.status}).`);
    const data = (await resp.json()) as {
      files?: { id: string; name: string; modifiedTime?: string; size?: string }[];
    };
    return (data.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      modifiedTime: f.modifiedTime,
      sizeBytes: f.size ? Number(f.size) : undefined,
    }));
  }

  const folder = (config.folderName || '/Chorona').replace(/\/+$/, '');
  const resp = await fetchImpl('https://api.dropboxapi.com/2/files/list_folder', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ path: folder.startsWith('/') ? folder : `/${folder}` }),
  });
  if (!resp.ok) throw new Error(`Dropbox list failed (${resp.status}).`);
  const data = (await resp.json()) as {
    entries?: { id?: string; path_lower?: string; name: string; client_modified?: string; size?: number }[];
  };
  return (data.entries ?? [])
    .filter((e) => e.name.endsWith('.zip'))
    .map((e) => ({
      id: e.path_lower ?? e.id ?? e.name,
      name: e.name,
      modifiedTime: e.client_modified,
      sizeBytes: e.size,
    }));
}

/**
 * Downloads a .chorona.zip backup from the user's own Drive or Dropbox account.
 */
export async function downloadBundleFromUserCloud(
  fileIdOrPath: string,
  config: CloudSyncConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<Blob> {
  const token = config.accessToken.trim();
  if (!token) throw new Error('Access token is required.');

  if (config.provider === 'google-drive') {
    const resp = await fetchImpl(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileIdOrPath)}?alt=media`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!resp.ok) throw new Error(`Google Drive download failed (${resp.status}).`);
    return resp.blob();
  }

  const resp = await fetchImpl('https://content.dropboxapi.com/2/files/download', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Dropbox-API-Arg': JSON.stringify({ path: fileIdOrPath }),
    },
  });
  if (!resp.ok) throw new Error(`Dropbox download failed (${resp.status}).`);
  return resp.blob();
}
