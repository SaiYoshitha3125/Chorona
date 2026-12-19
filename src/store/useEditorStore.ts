import { create } from 'zustand';
import { Project, createPhase0DemoProject, getProjectDuration } from '@/model';
import { Command, CommandHistory, HistoryEntryMeta } from '@/commands';

export type ThemeMode = 'dark' | 'light';
export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface EditorState {
  project: Project;
  history: CommandHistory;
  /** Monotonic revision counter so React components re-render on history changes. */
  historyRevision: number;
  /** Monotonic counter bumped when media finishes loading/hydrating. */
  mediaRevision: number;
  currentTime: number;
  isPlaying: boolean;
  loop: boolean;
  selectedClipId: string | null;
  selectedTrackId: string | null;
  theme: ThemeMode;

  // Timeline viewport & edit modes
  zoomPxPerSec: number;
  snapEnabled: boolean;
  rippleEnabled: boolean;

  // Autosave telemetry
  autosaveStatus: AutosaveStatus;
  lastSavedAt: string | null;

  dispatch: (command: Command) => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  getUndoEntries: () => HistoryEntryMeta[];
  getRedoEntries: () => HistoryEntryMeta[];

  loadProject: (project: Project) => void;
  resetToDemo: () => void;
  setCurrentTime: (time: number) => void;
  stepFrames: (deltaFrames: number) => void;
  togglePlayback: () => void;
  setPlaying: (playing: boolean) => void;
  toggleLoop: () => void;
  selectClip: (clipId: string | null) => void;
  selectTrack: (trackId: string | null) => void;
  toggleTheme: () => void;
  setZoomPxPerSec: (pxPerSec: number) => void;
  toggleSnap: () => void;
  toggleRipple: () => void;
  setAutosaveState: (status: AutosaveStatus, savedAt?: string | null) => void;
  bumpMediaRevision: () => void;
}

export function createInitialEditorState() {
  return {
    project: createPhase0DemoProject(),
    history: new CommandHistory(),
    historyRevision: 0,
    mediaRevision: 0,
    currentTime: 1.5,
    isPlaying: false,
    loop: true,
    selectedClipId: 'clp_title_main' as string | null,
    selectedTrackId: 'trk_titles' as string | null,
    theme: 'light' as ThemeMode,
    zoomPxPerSec: 90,
    snapEnabled: true,
    rippleEnabled: false,
    autosaveStatus: 'idle' as AutosaveStatus,
    lastSavedAt: null as string | null,
  };
}

export const useEditorStore = create<EditorState>((set, get) => ({
  ...createInitialEditorState(),

  dispatch(command) {
    const { project, history, historyRevision } = get();
    const nextProject = history.execute(project, command);
    set({
      project: nextProject,
      historyRevision: historyRevision + 1,
    });
  },

  undo() {
    const { project, history, historyRevision } = get();
    const { project: restored, command } = history.undo(project);
    if (!command) return;
    set({
      project: restored,
      historyRevision: historyRevision + 1,
    });
  },

  redo() {
    const { project, history, historyRevision } = get();
    const { project: reapplied, command } = history.redo(project);
    if (!command) return;
    set({
      project: reapplied,
      historyRevision: historyRevision + 1,
    });
  },

  canUndo() {
    return get().history.canUndo();
  },

  canRedo() {
    return get().history.canRedo();
  },

  getUndoEntries() {
    return get().history.getUndoEntries();
  },

  getRedoEntries() {
    return get().history.getRedoEntries();
  },

  loadProject(project) {
    const history = new CommandHistory();
    set({
      project,
      history,
      historyRevision: 0,
      currentTime: 0,
      isPlaying: false,
      selectedClipId: project.tracks[0]?.clips[0]?.id ?? null,
      selectedTrackId: project.tracks[0]?.id ?? null,
    });
  },

  resetToDemo() {
    set(createInitialEditorState());
  },

  setCurrentTime(time) {
    const duration = Math.max(0, getProjectDuration(get().project));
    const clamped = Math.max(0, Math.min(duration || 10, time));
    set({ currentTime: clamped });
  },

  stepFrames(deltaFrames) {
    const { project, currentTime } = get();
    const frameDuration = 1 / Math.max(1, project.canvas.fps);
    get().setCurrentTime(currentTime + deltaFrames * frameDuration);
  },

  togglePlayback() {
    set((s) => ({ isPlaying: !s.isPlaying }));
  },

  setPlaying(isPlaying) {
    set({ isPlaying });
  },

  toggleLoop() {
    set((s) => ({ loop: !s.loop }));
  },

  selectClip(selectedClipId) {
    set({ selectedClipId });
  },

  selectTrack(selectedTrackId) {
    set({ selectedTrackId });
  },

  toggleTheme() {
    set((s) => ({ theme: s.theme === 'dark' ? 'light' : 'dark' }));
  },

  setZoomPxPerSec(pxPerSec) {
    set({ zoomPxPerSec: Math.max(24, Math.min(320, Math.round(pxPerSec))) });
  },

  toggleSnap() {
    set((s) => ({ snapEnabled: !s.snapEnabled }));
  },

  toggleRipple() {
    set((s) => ({ rippleEnabled: !s.rippleEnabled }));
  },

  setAutosaveState(autosaveStatus, savedAt) {
    set((s) => ({
      autosaveStatus,
      lastSavedAt: savedAt !== undefined ? savedAt : s.lastSavedAt,
    }));
  },

  bumpMediaRevision() {
    set((s) => ({ mediaRevision: s.mediaRevision + 1 }));
  },
}));
