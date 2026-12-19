import { Project, createId, parseProjectJson } from '@/model';
import { ChoronaDatabase, ProjectFolderRecord, StoredProjectRecord, choronaDb } from './db';

export async function listLibraryFolders(
  db: ChoronaDatabase = choronaDb,
): Promise<ProjectFolderRecord[]> {
  return db.folders.orderBy('name').toArray();
}

export async function createLibraryFolder(
  name: string,
  db: ChoronaDatabase = choronaDb,
): Promise<ProjectFolderRecord> {
  const clean = name.trim();
  if (!clean) throw new Error('Folder name cannot be empty.');
  const folder: ProjectFolderRecord = {
    id: createId('fld'),
    name: clean,
    createdAt: new Date().toISOString(),
  };
  await db.folders.put(folder);
  return folder;
}

export async function deleteLibraryFolder(
  folderId: string,
  db: ChoronaDatabase = choronaDb,
): Promise<void> {
  const existing = await db.folders.get(folderId);
  if (!existing) return;
  const projectsInFolder = await db.projects.where('folder').equals(existing.name).toArray();
  await Promise.all(
    projectsInFolder.map((p) => db.projects.update(p.id, { folder: undefined })),
  );
  await db.folders.delete(folderId);
}

export async function listLibraryProjects(
  db: ChoronaDatabase = choronaDb,
): Promise<StoredProjectRecord[]> {
  return db.projects.orderBy('updatedAt').reverse().toArray();
}

export async function saveProjectToLibrary(
  project: Project,
  folder?: string,
  db: ChoronaDatabase = choronaDb,
): Promise<StoredProjectRecord> {
  const existing = await db.projects.get(project.id);
  const now = new Date().toISOString();
  const updatedProject: Project = { ...project, updatedAt: now };
  const record: StoredProjectRecord = {
    id: updatedProject.id,
    name: updatedProject.name,
    folder: folder !== undefined ? folder || undefined : existing?.folder,
    updatedAt: now,
    projectJson: JSON.stringify(updatedProject),
  };
  await db.projects.put(record);
  return record;
}

export async function loadLibraryProject(
  projectId: string,
  db: ChoronaDatabase = choronaDb,
): Promise<Project | null> {
  const rec = await db.projects.get(projectId);
  if (!rec) return null;
  return parseProjectJson(rec.projectJson);
}

export async function duplicateLibraryProject(
  projectId: string,
  db: ChoronaDatabase = choronaDb,
): Promise<StoredProjectRecord | null> {
  const rec = await db.projects.get(projectId);
  if (!rec) return null;
  const parsed = parseProjectJson(rec.projectJson);
  const now = new Date().toISOString();
  const clone: Project = {
    ...structuredClone(parsed),
    id: createId('prj'),
    name: `${parsed.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  return saveProjectToLibrary(clone, rec.folder, db);
}

export async function renameLibraryProject(
  projectId: string,
  newName: string,
  db: ChoronaDatabase = choronaDb,
): Promise<StoredProjectRecord | null> {
  const clean = newName.trim();
  if (!clean) return null;
  const rec = await db.projects.get(projectId);
  if (!rec) return null;
  const parsed = parseProjectJson(rec.projectJson);
  const updated: Project = { ...parsed, name: clean, updatedAt: new Date().toISOString() };
  return saveProjectToLibrary(updated, rec.folder, db);
}

export async function moveLibraryProjectToFolder(
  projectId: string,
  folder: string | undefined,
  db: ChoronaDatabase = choronaDb,
): Promise<void> {
  await db.projects.update(projectId, { folder: folder || undefined });
}

export async function deleteLibraryProject(
  projectId: string,
  db: ChoronaDatabase = choronaDb,
): Promise<void> {
  await db.projects.delete(projectId);
}
