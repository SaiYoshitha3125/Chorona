import { Project, deserializeProject, serializeProject } from '@/model';
import { ChoronaDatabase, choronaDb } from './db';

const LATEST_AUTOSAVE_KEY = 'latest';

export interface RecoverySnapshot {
  project: Project;
  savedAt: string;
}

/**
 * Saves the project JSON both as the latest crash-recovery snapshot and
 * in the persistent projects table.
 */
export async function saveAutosaveSnapshot(
  project: Project,
  db: ChoronaDatabase = choronaDb,
): Promise<string> {
  const savedAt = new Date().toISOString();
  const projectJson = serializeProject(project);

  await db.transaction('rw', db.autosaves, db.projects, async () => {
    await db.autosaves.put({
      id: LATEST_AUTOSAVE_KEY,
      projectId: project.id,
      savedAt,
      projectJson,
    });
    await db.projects.put({
      id: project.id,
      name: project.name,
      updatedAt: savedAt,
      projectJson,
    });
  });

  return savedAt;
}

/**
 * Reads and validates the latest autosaved crash-recovery snapshot if one exists.
 */
export async function loadLatestAutosave(
  db: ChoronaDatabase = choronaDb,
): Promise<RecoverySnapshot | null> {
  const record = await db.autosaves.get(LATEST_AUTOSAVE_KEY);
  if (!record) return null;

  try {
    const project = deserializeProject(record.projectJson);
    return { project, savedAt: record.savedAt };
  } catch {
    return null;
  }
}

/**
 * Clears the active crash-recovery snapshot.
 */
export async function clearLatestAutosave(
  db: ChoronaDatabase = choronaDb,
): Promise<void> {
  await db.autosaves.delete(LATEST_AUTOSAVE_KEY);
}

/**
 * Lists all saved project headers sorted by most recently updated.
 */
export async function listSavedProjects(
  db: ChoronaDatabase = choronaDb,
): Promise<{ id: string; name: string; updatedAt: string }[]> {
  const rows = await db.projects.orderBy('updatedAt').reverse().toArray();
  return rows.map(({ id, name, updatedAt }) => ({ id, name, updatedAt }));
}

/**
 * Loads a saved project by ID.
 */
export async function loadSavedProject(
  projectId: string,
  db: ChoronaDatabase = choronaDb,
): Promise<Project | null> {
  const row = await db.projects.get(projectId);
  if (!row) return null;
  return deserializeProject(row.projectJson);
}
