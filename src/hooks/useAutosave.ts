import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RecoverySnapshot,
  clearLatestAutosave,
  loadLatestAutosave,
  saveAutosaveSnapshot,
} from '@/storage';
import { mediaRegistry } from '@/media';
import { saveDisasterRecoverySnapshot } from '@/security';
import { useEditorStore } from '@/store/useEditorStore';

const AUTOSAVE_DEBOUNCE_MS = 2_500;

export interface UseAutosaveReturn {
  recoverySnapshot: RecoverySnapshot | null;
  restoreRecovery: () => Promise<void>;
  dismissRecovery: () => Promise<void>;
  saveNow: () => Promise<void>;
}

/**
 * Automatically persists project snapshots to Dexie IndexedDB every few seconds
 * after edits and checks for crash-recovery snapshots on startup.
 */
export function useAutosave(): UseAutosaveReturn {
  const project = useEditorStore((s) => s.project);
  const historyRevision = useEditorStore((s) => s.historyRevision);
  const setAutosaveState = useEditorStore((s) => s.setAutosaveState);
  const loadProject = useEditorStore((s) => s.loadProject);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const [recoverySnapshot, setRecoverySnapshot] = useState<RecoverySnapshot | null>(null);
  const initializedRef = useRef(false);

  // Check for an existing autosave snapshot once on mount
  useEffect(() => {
    let active = true;
    void loadLatestAutosave()
      .then((snap) => {
        if (!active) return;
        if (snap) {
          setRecoverySnapshot(snap);
        }
      })
      .catch(() => {
        // Ignore storage read failures in restricted environments
      })
      .finally(() => {
        initializedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounced autosave whenever the project mutates via a Command
  useEffect(() => {
    if (!initializedRef.current || historyRevision === 0) return;

    setAutosaveState('saving');
    const timer = setTimeout(() => {
      void saveAutosaveSnapshot(project)
        .then((savedAt) => {
          setAutosaveState('saved', savedAt);
          void saveDisasterRecoverySnapshot(project);
        })
        .catch(() => {
          setAutosaveState('error');
        });
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [project, historyRevision, setAutosaveState]);

  const saveNow = useCallback(async () => {
    setAutosaveState('saving');
    try {
      const savedAt = await saveAutosaveSnapshot(useEditorStore.getState().project);
      setAutosaveState('saved', savedAt);
    } catch {
      setAutosaveState('error');
    }
  }, [setAutosaveState]);

  const restoreRecovery = useCallback(async () => {
    if (!recoverySnapshot) return;
    loadProject(recoverySnapshot.project);
    setRecoverySnapshot(null);
    await mediaRegistry.hydrateProjectMedia(recoverySnapshot.project);
    bumpMediaRevision();
    setAutosaveState('saved', recoverySnapshot.savedAt);
  }, [recoverySnapshot, loadProject, bumpMediaRevision, setAutosaveState]);

  const dismissRecovery = useCallback(async () => {
    setRecoverySnapshot(null);
    await clearLatestAutosave().catch(() => {});
  }, []);

  return {
    recoverySnapshot,
    restoreRecovery,
    dismissRecovery,
    saveNow,
  };
}
