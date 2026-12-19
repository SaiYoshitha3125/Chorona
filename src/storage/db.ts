import Dexie, { type EntityTable } from 'dexie';

export interface StoredProjectRecord {
  id: string;
  name: string;
  folder?: string;
  updatedAt: string;
  projectJson: string;
}

export interface ProjectFolderRecord {
  id: string;
  name: string;
  createdAt: string;
}

export interface AutosaveRecord {
  /** Singleton key "latest" for crash recovery, or per-project key. */
  id: string;
  projectId: string;
  savedAt: string;
  projectJson: string;
}

export interface MediaBlobRecord {
  id: string;
  mimeType: string;
  sizeBytes: number;
  data: ArrayBuffer;
  savedAt: string;
}

export interface MediaCacheRecord {
  assetId: string;
  thumbnailDataUrl?: string;
  waveformPeaks?: number[];
  updatedAt: string;
}

export class ChoronaDatabase extends Dexie {
  projects!: EntityTable<StoredProjectRecord, 'id'>;
  folders!: EntityTable<ProjectFolderRecord, 'id'>;
  autosaves!: EntityTable<AutosaveRecord, 'id'>;
  mediaBlobs!: EntityTable<MediaBlobRecord, 'id'>;
  mediaCaches!: EntityTable<MediaCacheRecord, 'assetId'>;

  constructor(name = 'chorona_local_db') {
    super(name);
    this.version(1).stores({
      projects: 'id, name, updatedAt',
      autosaves: 'id, projectId, savedAt',
      mediaBlobs: 'id, savedAt',
      mediaCaches: 'assetId, updatedAt',
    });
    this.version(2).stores({
      projects: 'id, name, folder, updatedAt',
      folders: 'id, name, createdAt',
      autosaves: 'id, projectId, savedAt',
      mediaBlobs: 'id, savedAt',
      mediaCaches: 'assetId, updatedAt',
    });
  }
}

export const choronaDb = new ChoronaDatabase();
