import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultProject, createPhase0DemoProject } from '@/model';
import {
  ChoronaDatabase,
  clearLatestAutosave,
  deleteMediaBinary,
  listSavedProjects,
  loadLatestAutosave,
  loadMediaBinary,
  loadSavedProject,
  saveAutosaveSnapshot,
  saveMediaBinary,
} from '@/storage';

const dbsToClean: ChoronaDatabase[] = [];

function createTestDb(): ChoronaDatabase {
  const db = new ChoronaDatabase(`chorona_test_${Math.random().toString(36).slice(2)}`);
  dbsToClean.push(db);
  return db;
}

afterEach(async () => {
  while (dbsToClean.length > 0) {
    const db = dbsToClean.pop()!;
    await db.delete();
  }
});

describe('Local-First Storage (Dexie IndexedDB & OPFS Fallback)', () => {
  it('autosaves, recovers, lists, and clears project snapshots losslessly', async () => {
    const db = createTestDb();
    const demo = createPhase0DemoProject();
    demo.name = 'Autosaved Cut';

    const savedAt = await saveAutosaveSnapshot(demo, db);
    expect(typeof savedAt).toBe('string');

    const recovered = await loadLatestAutosave(db);
    expect(recovered).not.toBeNull();
    expect(recovered!.project).toEqual(demo);

    const listed = await listSavedProjects(db);
    expect(listed).toHaveLength(1);
    expect(listed[0].name).toBe('Autosaved Cut');

    const loaded = await loadSavedProject(demo.id, db);
    expect(loaded).toEqual(demo);

    await clearLatestAutosave(db);
    expect(await loadLatestAutosave(db)).toBeNull();
  });

  it('stores, reads back, and deletes binary media via IndexedDB fallback when OPFS is unavailable', async () => {
    const db = createTestDb();
    const payload = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const blob = new Blob([payload], { type: 'image/png' });

    const ref = await saveMediaBinary('med_test_1', blob, db);
    expect(ref).toBe('idb://media/med_test_1');

    const loaded = await loadMediaBinary(ref, db);
    expect(loaded).not.toBeNull();
    expect(loaded!.size).toBe(payload.byteLength);

    await deleteMediaBinary(ref, db);
    expect(await loadMediaBinary(ref, db)).toBeNull();
  });

  it('keeps multiple saved projects sorted by most recently updated', async () => {
    const db = createTestDb();
    const p1 = createDefaultProject('Older Project');
    const p2 = createDefaultProject('Newer Project');

    await saveAutosaveSnapshot(p1, db);
    await new Promise((r) => setTimeout(r, 15));
    await saveAutosaveSnapshot(p2, db);

    const list = await listSavedProjects(db);
    expect(list.map((p) => p.name)).toEqual(['Newer Project', 'Older Project']);
  });
});
