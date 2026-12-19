import { Project, parseProjectJson } from '@/model';
import {
  ChoronaDatabase,
  choronaDb,
  exportProjectBundleZip,
  importProjectBundleZip,
  listLibraryProjects,
  saveProjectToLibrary,
} from '@/storage';
import {
  EncryptedEnvelope,
  decryptTextAesGcm,
  encryptTextAesGcm,
  sha256Hex,
} from './cryptoVault';
import { sanitizeFileName, stripPrototypePollution } from './sanitizer';

const DISASTER_SNAPSHOTS_KEY = 'chorona:disaster-snapshots:v1';
const MAX_ROLLING_SNAPSHOTS = 3;

export interface DisasterSnapshot {
  id: string;
  savedAt: string;
  projectId: string;
  projectName: string;
  checksumSha256: string;
  projectJson: string;
}

export interface EncryptedProjectBackup {
  format: 'chorona-encrypted-backup-v1';
  projectId: string;
  projectName: string;
  checksumSha256: string;
  envelope: EncryptedEnvelope;
}

/**
 * Saves a rolling last-3-known-good disaster recovery snapshot with SHA-256 verification.
 */
export async function saveDisasterRecoverySnapshot(project: Project): Promise<DisasterSnapshot> {
  const projectJson = JSON.stringify(project);
  const checksumSha256 = await sha256Hex(projectJson);
  const snapshot: DisasterSnapshot = {
    id: `dr_${Date.now().toString(36)}`,
    savedAt: new Date().toISOString(),
    projectId: project.id,
    projectName: project.name,
    checksumSha256,
    projectJson,
  };

  if (typeof window !== 'undefined') {
    try {
      const existing = listDisasterRecoverySnapshots().filter(
        (s) => s.checksumSha256 !== checksumSha256,
      );
      const next = [snapshot, ...existing].slice(0, MAX_ROLLING_SNAPSHOTS);
      window.localStorage.setItem(DISASTER_SNAPSHOTS_KEY, JSON.stringify(next));
    } catch {
      // ignore quota limits if project JSON is huge; IndexedDB autosave still covers it
    }
  }
  return snapshot;
}

export function listDisasterRecoverySnapshots(): DisasterSnapshot[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DISASTER_SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function restoreDisasterSnapshot(
  snapshot: DisasterSnapshot,
): Promise<Project> {
  const expected = await sha256Hex(snapshot.projectJson);
  if (expected !== snapshot.checksumSha256) {
    throw new Error('Snapshot checksum mismatch: data may be corrupted.');
  }
  const clean = stripPrototypePollution(JSON.parse(snapshot.projectJson));
  return parseProjectJson(JSON.stringify(clean));
}

/**
 * Creates an AES-256-GCM encrypted backup of the project (plus SHA-256 integrity hash).
 */
export async function exportEncryptedProjectBackup(
  project: Project,
  passphrase: string,
): Promise<{ blob: Blob; filename: string }> {
  const projectJson = JSON.stringify(project);
  const checksumSha256 = await sha256Hex(projectJson);
  const envelope = await encryptTextAesGcm(projectJson, passphrase);
  const payload: EncryptedProjectBackup = {
    format: 'chorona-encrypted-backup-v1',
    projectId: project.id,
    projectName: project.name,
    checksumSha256,
    envelope,
  };
  const safeName = sanitizeFileName(project.name, 'chorona_project');
  return {
    blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    filename: `${safeName}.chorona.enc.json`,
  };
}

/**
 * Decrypts and verifies SHA-256 integrity of an encrypted Chorona backup.
 */
export async function importEncryptedProjectBackup(
  input: string | Blob,
  passphrase: string,
): Promise<Project> {
  const rawText = typeof input === 'string' ? input : await input.text();
  const payload = stripPrototypePollution(JSON.parse(rawText)) as EncryptedProjectBackup;
  if (payload?.format !== 'chorona-encrypted-backup-v1' || !payload.envelope) {
    throw new Error('Invalid encrypted Chorona backup file.');
  }
  const decryptedJson = await decryptTextAesGcm(payload.envelope, passphrase);
  const actualHash = await sha256Hex(decryptedJson);
  if (actualHash !== payload.checksumSha256) {
    throw new Error('Backup integrity verification failed (SHA-256 mismatch).');
  }
  const sanitized = stripPrototypePollution(JSON.parse(decryptedJson));
  return parseProjectJson(JSON.stringify(sanitized));
}

/**
 * Full-workspace portable backup (.zip containing current project + all saved library projects).
 */
export async function createFullDisasterBackupBundle(
  activeProject: Project,
  db: ChoronaDatabase = choronaDb,
): Promise<{ blob: Blob; filename: string; projectCount: number }> {
  await saveProjectToLibrary(activeProject, undefined, db);
  const all = await listLibraryProjects(db);
  const bundle = await exportProjectBundleZip(activeProject, db);
  return {
    blob: bundle.blob,
    filename: `chorona-disaster-backup-${new Date().toISOString().slice(0, 10)}.chorona.zip`,
    projectCount: Math.max(1, all.length),
  };
}

export async function restoreDisasterBackupBundle(
  zipBlob: Blob | Uint8Array,
  db: ChoronaDatabase = choronaDb,
): Promise<Project> {
  const res = await importProjectBundleZip(zipBlob, db);
  await saveProjectToLibrary(res.project, undefined, db);
  return res.project;
}
