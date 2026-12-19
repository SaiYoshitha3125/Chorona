import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Undo2,
  Redo2,
  Sun,
  Moon,
  RotateCcw,
  Download,
  FilePlus2,
  CloudOff,
  Check,
  Loader2,
  FolderOpen,
  Sliders,
  PenTool,
  FolderKanban,
  Users,
  HelpCircle,
  Globe,
  Play,
  Pause,
  Scissors,
  FlaskConical,
  ShieldCheck,
  Lock,
} from 'lucide-react';
import { createDefaultProject, createId } from '@/model';
import {
  AddMarkerCommand,
  AddMediaAssetCommand,
  DuplicateClipCommand,
  RemoveClipCommand,
  RenameProjectCommand,
  RippleDeleteClipCommand,
  SplitClipCommand,
} from '@/commands';
import {
  ChoronaCollabSession,
  CollabComment,
  CollabPeerPresence,
  CollabRole,
} from '@/collab';
import { CollabModal } from '@/components/CollabModal';
import { CreativeLibrary } from '@/components/CreativeLibrary';
import { DesignModeModal } from '@/components/DesignModeModal';
import { ExperimentalLabsModal } from '@/components/ExperimentalLabsModal';
import { ExportModal } from '@/components/ExportModal';
import { InspectorPanel } from '@/components/InspectorPanel';
import { MobileStudioShell } from '@/components/MobileStudioShell';
import { OnboardingTour } from '@/components/OnboardingTour';
import { PreviewCanvas } from '@/components/PreviewCanvas';
import { ProjectLibraryModal } from '@/components/ProjectLibraryModal';
import { SecuritySafetyModal } from '@/components/SecuritySafetyModal';
import { Timeline } from '@/components/Timeline';
import { useExportQueueStore } from '@/export';
import { useAutosave } from '@/hooks/useAutosave';
import { LOCALE_LABELS, SupportedLocale, useI18nStore, useT } from '@/i18n';
import { importMediaFile, mediaRegistry } from '@/media';
import { useAuthVaultStore } from '@/security';
import { useEditorStore } from '@/store/useEditorStore';

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 1023px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const onChange = (ev: MediaQueryListEvent) => setIsMobile(ev.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

export function App() {
  const isMobileViewport = useIsMobileViewport();
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const theme = useEditorStore((s) => s.theme);
  const historyRevision = useEditorStore((s) => s.historyRevision);
  const autosaveStatus = useEditorStore((s) => s.autosaveStatus);
  const lastSavedAt = useEditorStore((s) => s.lastSavedAt);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const dispatch = useEditorStore((s) => s.dispatch);
  const loadProject = useEditorStore((s) => s.loadProject);
  const toggleTheme = useEditorStore((s) => s.toggleTheme);
  const togglePlayback = useEditorStore((s) => s.togglePlayback);
  const resetToDemo = useEditorStore((s) => s.resetToDemo);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const locale = useI18nStore((s) => s.locale);
  const setLocale = useI18nStore((s) => s.setLocale);
  const t = useT();

  const activeQueueCount = useExportQueueStore(
    (s) => s.jobs.filter((j) => j.status === 'queued' || j.status === 'running').length,
  );

  const [exportOpen, setExportOpen] = useState(false);
  const [designOpen, setDesignOpen] = useState(false);
  const [labsOpen, setLabsOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<'media' | 'inspector'>('media');

  const isVaultLocked = useAuthVaultStore((s) => s.isLocked);
  const authRecord = useAuthVaultStore((s) => s.authRecord);
  const unlockWithPasscode = useAuthVaultStore((s) => s.unlockWithPasscode);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);

  // Collaboration state (Yjs + BroadcastChannel + P2P WebRTC)
  const collabRef = useRef<ChoronaCollabSession | null>(null);
  const [collabPeers, setCollabPeers] = useState<CollabPeerPresence[]>([]);
  const [collabComments, setCollabComments] = useState<CollabComment[]>([]);
  const [collabConnState, setCollabConnState] = useState<string>('local-channel');
  const [collabActiveRoom, setCollabActiveRoom] = useState<string | null>(null);
  const [collabRole, setCollabRole] = useState<CollabRole>('editor');
  const applyingRemoteRef = useRef(false);

  const { recoverySnapshot, restoreRecovery, dismissRecovery } = useAutosave();

  const joinCollabRoom = useCallback(
    (roomId: string, displayName: string, role: CollabRole) => {
      collabRef.current?.dispose();
      const session = new ChoronaCollabSession(
        {
          roomId,
          displayName,
          role,
          initialProject: useEditorStore.getState().project,
        },
        {
          onRemoteProject: (remoteProject) => {
            applyingRemoteRef.current = true;
            useEditorStore.getState().loadProject(remoteProject);
            applyingRemoteRef.current = false;
          },
          onPeersChange: (peers) => setCollabPeers(peers),
          onCommentsChange: (comments) => setCollabComments(comments),
          onConnectionStateChange: (state) => setCollabConnState(state),
        },
      );
      collabRef.current = session;
      setCollabActiveRoom(session.roomId);
      setCollabRole(session.role);
      setCollabPeers(session.getPeers());
      setCollabComments(session.getComments());
      setCollabConnState('broadcast-ready');
    },
    [],
  );

  const leaveCollabRoom = useCallback(() => {
    collabRef.current?.dispose();
    collabRef.current = null;
    setCollabActiveRoom(null);
    setCollabPeers([]);
    setCollabComments([]);
    setCollabConnState('disconnected');
  }, []);

  // Auto-join collab room if URL carries ?room=...
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room) {
      const role: CollabRole = params.get('role') === 'viewer' ? 'viewer' : 'editor';
      joinCollabRoom(room, role === 'viewer' ? 'Reviewer' : 'Collaborator', role);
    }
    return () => {
      collabRef.current?.dispose();
    };
  }, [joinCollabRoom]);

  // Push local project changes to active Yjs session (only if editor)
  useEffect(() => {
    if (!collabRef.current || applyingRemoteRef.current) return;
    collabRef.current.pushProjectSnapshot(project);
  }, [project]);

  // Broadcast live presence playhead & selection
  useEffect(() => {
    collabRef.current?.updatePresence(currentTime, selectedClipId);
  }, [currentTime, selectedClipId]);

  // Sync Tailwind dark class & document lang
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  // Global keyboard shortcuts (Undo/Redo, Playback, Split, Duplicate, Delete, Marker)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      const state = useEditorStore.getState();

      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault();
        state.redo();
        return;
      }
      if (mod && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        if (state.selectedClipId) {
          const cmd = new DuplicateClipCommand(state.selectedClipId);
          state.dispatch(cmd);
          state.selectClip(cmd.duplicatedClipId);
        }
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        state.togglePlayback();
        return;
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        state.stepFrames(-1);
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        state.stepFrames(1);
        return;
      }
      if (event.key.toLowerCase() === 's' && !mod) {
        event.preventDefault();
        if (state.selectedClipId) {
          state.dispatch(new SplitClipCommand(state.selectedClipId, state.currentTime));
        }
        return;
      }
      if (event.key.toLowerCase() === 'm' && !mod) {
        event.preventDefault();
        state.dispatch(
          new AddMarkerCommand({
            id: createId('mrk'),
            time: Number(state.currentTime.toFixed(2)),
            label: `M${state.project.markers.length + 1}`,
            color: '#22d3ee',
          }),
        );
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && state.selectedClipId) {
        event.preventDefault();
        if (state.rippleEnabled) {
          state.dispatch(new RippleDeleteClipCommand(state.selectedClipId));
        } else {
          state.dispatch(new RemoveClipCommand(state.selectedClipId));
        }
        state.selectClip(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  void historyRevision;
  const undoAvailable = canUndo();
  const redoAvailable = canRedo();

  const formattedSavedTime = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  const modals = (
    <>
      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
      <ProjectLibraryModal open={projectsOpen} onClose={() => setProjectsOpen(false)} />
      <CollabModal
        open={collabOpen}
        onClose={() => setCollabOpen(false)}
        session={collabRef.current}
        peers={collabPeers}
        comments={collabComments}
        connectionState={collabConnState}
        onJoinRoom={joinCollabRoom}
        onLeaveRoom={leaveCollabRoom}
      />
      <OnboardingTour open={tourOpen} onClose={() => setTourOpen(false)} />
      <ExperimentalLabsModal open={labsOpen} onClose={() => setLabsOpen(false)} />
      <SecuritySafetyModal open={securityOpen} onClose={() => setSecurityOpen(false)} />
      <DesignModeModal
        open={designOpen}
        onClose={() => setDesignOpen(false)}
        onSendToMediaPool={async (file) => {
          const imported = await importMediaFile(file);
          await mediaRegistry.registerBlob(imported.asset, imported.blob, {
            thumbnailDataUrl: imported.thumbnailDataUrl,
          });
          dispatch(new AddMediaAssetCommand(imported.asset));
          bumpMediaRevision();
        }}
      />
    </>
  );

  if (isVaultLocked && authRecord?.enabled) {
    return (
      <div
        data-testid="vault-lock-screen"
        className="flex min-h-screen items-center justify-center bg-[#FBF7F2] p-6 text-[#1E1C1A]"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void unlockWithPasscode(unlockInput).then((ok) => {
              if (ok) {
                setUnlockInput('');
                setUnlockError(null);
              } else {
                setUnlockError('Incorrect passcode.');
              }
            });
          }}
          className="flex w-full max-w-sm flex-col gap-4 rounded-[32px] border border-[#EADFD5] bg-[#FFFDF9] p-6 text-center shadow-[0_18px_50px_rgba(30,28,26,0.12)]"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FCEAE3] text-[#D66853]">
            <Lock className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold">
              Unlock <span className="font-editorial italic text-[#D66853]">Chorona</span>
            </h1>
            <p className="mt-1 text-xs text-[#6E655F]">{authRecord.label}</p>
          </div>
          <input
            type="password"
            data-testid="unlock-passcode-input"
            placeholder="Enter local passcode…"
            value={unlockInput}
            onChange={(e) => setUnlockInput(e.target.value)}
            className="rounded-2xl border border-[#EADFD5] bg-[#FBF7F2] px-4 py-3 text-center text-sm focus:outline-none"
          />
          {unlockError && <p className="text-xs font-semibold text-[#D66853]">{unlockError}</p>}
          <button
            type="submit"
            data-testid="unlock-submit-btn"
            className="rounded-full bg-[#1E1C1A] py-3 text-sm font-bold text-white"
          >
            Unlock Studio
          </button>
        </form>
      </div>
    );
  }

  if (isMobileViewport) {
    return (
      <>
        <MobileStudioShell
          onOpenExport={() => setExportOpen(true)}
          onOpenProjects={() => setProjectsOpen(true)}
          onOpenDesign={() => setDesignOpen(true)}
          onOpenCollab={() => setCollabOpen(true)}
          onOpenLabs={() => setLabsOpen(true)}
          onOpenSecurity={() => setSecurityOpen(true)}
          activeQueueCount={activeQueueCount}
        />
        {modals}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#FBF7F2] pb-14 text-[#1E1C1A] lg:pb-0 dark:bg-[#0A0A0E] dark:text-slate-100">
      {/* WCAG 2.2 AA Skip Navigation Link */}
      <a
        href="#chorona-main-workspace"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-amber-500 focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-slate-950"
      >
        {t.skipToEditor}
      </a>

      {/* Top Application Bar */}
      <header
        role="banner"
        className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95"
      >
        <div className="flex items-center gap-2.5">
          <img
            src="./logo.svg"
            alt="Chorona logo"
            className="h-8 w-8 rounded-lg shadow-sm"
          />
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight">Chorona</span>
              <span
                data-testid="autosave-badge"
                aria-live="polite"
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {autosaveStatus === 'saving' ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin text-amber-500" aria-hidden="true" />
                    Saving…
                  </>
                ) : autosaveStatus === 'saved' && formattedSavedTime ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-500" aria-hidden="true" />
                    Saved {formattedSavedTime}
                  </>
                ) : (
                  <>
                    <CloudOff className="h-3 w-3 text-cyan-500" aria-hidden="true" />
                    Local-First
                  </>
                )}
              </span>
              {collabActiveRoom && collabRole === 'viewer' && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                  {t.viewerReadOnly}
                </span>
              )}
            </div>
            <input
              type="text"
              aria-label="Project name"
              value={project.name}
              onChange={(e) => dispatch(new RenameProjectCommand(e.target.value))}
              className="w-40 truncate rounded bg-transparent text-xs text-slate-500 focus:bg-slate-100 focus:px-1.5 focus:outline-none sm:w-56 dark:text-slate-400 dark:focus:bg-slate-800"
            />
          </div>
        </div>

        <nav aria-label="Editor actions" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="undo-btn"
            disabled={!undoAvailable}
            onClick={undo}
            aria-label={t.undo}
            title={`${t.undo} (Ctrl+Z)`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.undo}</span>
          </button>

          <button
            type="button"
            data-testid="redo-btn"
            disabled={!redoAvailable}
            onClick={redo}
            aria-label={t.redo}
            title={`${t.redo} (Ctrl+Shift+Z)`}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.redo}</span>
          </button>

          <button
            type="button"
            data-testid="open-projects-btn"
            onClick={() => setProjectsOpen(true)}
            title="Project Library & .zip Bundles"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FolderKanban className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            <span className="hidden sm:inline">{t.projects}</span>
          </button>

          <button
            type="button"
            data-testid="open-collab-btn"
            onClick={() => setCollabOpen(true)}
            title="Real-Time Collaboration (Yjs + WebRTC)"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              collabActiveRoom
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">
              {collabActiveRoom ? `${t.collabLive} (${collabPeers.length})` : t.collab}
            </span>
          </button>

          <button
            type="button"
            onClick={() => loadProject(createDefaultProject('Untitled Cut'))}
            title="Start a blank project"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={resetToDemo}
            aria-label="Reset demo project"
            title="Load Demo Project"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 lg:inline-flex dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          {/* Language Switcher (i18n: EN / ES / JA) */}
          <label className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-1.5 py-1 text-xs dark:border-slate-700">
            <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <select
              data-testid="locale-select"
              aria-label="Interface language"
              value={locale}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
              className="bg-transparent text-xs font-medium focus:outline-none dark:bg-slate-950"
            >
              {(Object.keys(LOCALE_LABELS) as SupportedLocale[]).map((code) => (
                <option key={code} value={code}>
                  {code.toUpperCase()}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            data-testid="open-tour-btn"
            onClick={() => setTourOpen(true)}
            aria-label={t.tour}
            title={t.tour}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <HelpCircle className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="rounded-lg border border-slate-200 p-1.5 text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            data-testid="open-design-btn"
            onClick={() => setDesignOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1.5 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/25 dark:text-cyan-300"
          >
            <PenTool className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.design}</span>
          </button>

          <button
            type="button"
            data-testid="open-security-btn"
            onClick={() => setSecurityOpen(true)}
            title="Security, Encryption, Backups & Error Monitor"
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-500/20 dark:text-emerald-300"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">Security</span>
          </button>

          <button
            type="button"
            data-testid="open-labs-btn"
            onClick={() => setLabsOpen(true)}
            title="Experimental Labs: Voice Cloning, 2D Lip-Sync Avatar, BYOK Plugins"
            className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-500/25 dark:text-violet-300"
          >
            <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t.labs}</span>
          </button>

          <button
            type="button"
            data-testid="open-export-btn"
            onClick={() => setExportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-amber-400"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.export}</span>
            {activeQueueCount > 0 && (
              <span className="rounded-full bg-slate-950 px-1.5 py-0.2 font-mono text-[10px] text-amber-400">
                {activeQueueCount}
              </span>
            )}
          </button>
        </nav>
      </header>

      {/* Crash Recovery Banner */}
      {recoverySnapshot && (
        <div
          data-testid="recovery-banner"
          role="region"
          aria-label="Crash recovery"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/30 bg-cyan-500/10 px-4 py-2 text-xs text-cyan-900 dark:text-cyan-200"
        >
          <span>
            Autosaved session found: <strong>{recoverySnapshot.project.name}</strong> (saved{' '}
            {new Date(recoverySnapshot.savedAt).toLocaleTimeString()})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="restore-recovery-btn"
              onClick={() => void restoreRecovery()}
              className="rounded-md bg-cyan-600 px-2.5 py-1 font-semibold text-white hover:bg-cyan-500"
            >
              Restore Session
            </button>
            <button
              type="button"
              onClick={() => void dismissRecovery()}
              className="rounded-md border border-cyan-500/40 px-2.5 py-1 font-medium hover:bg-cyan-500/15"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Editor Grid */}
      <main
        id="chorona-main-workspace"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-3 p-3 focus:outline-none"
      >
        {/* Top Row: Media Pool | Preview | Inspector (responsive tabs on small screens) */}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Preview appears first on mobile, center on desktop */}
          <div className="order-1 lg:order-2 lg:col-span-6">
            <PreviewCanvas />
          </div>

          {/* Mobile switcher between Media Pool & Inspector */}
          <div className="order-2 flex gap-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobilePanel('media')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                mobilePanel === 'media'
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              {t.mediaTab}
            </button>
            <button
              type="button"
              onClick={() => setMobilePanel('inspector')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                mobilePanel === 'inspector'
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-200 bg-white text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
              {t.inspector}
            </button>
          </div>

          <div
            className={`order-3 lg:order-1 lg:col-span-3 ${
              mobilePanel === 'media' ? 'block' : 'hidden lg:block'
            }`}
          >
            <CreativeLibrary />
          </div>

          <div
            className={`order-4 lg:order-3 lg:col-span-3 ${
              mobilePanel === 'inspector' ? 'block' : 'hidden lg:block'
            }`}
          >
            <InspectorPanel />
          </div>
        </div>

        {/* Bottom Row: Full-Width Multi-Track Timeline */}
        <Timeline />
      </main>

      {/* Mobile Contextual Bottom Toolbar (< lg) */}
      <nav
        aria-label="Mobile quick toolbar"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur lg:hidden dark:border-slate-800 dark:bg-slate-950/95"
      >
        <button
          type="button"
          onClick={togglePlayback}
          className="flex flex-col items-center gap-0.5 text-[10px] font-medium"
        >
          {isPlaying ? <Pause className="h-4 w-4 text-amber-500" /> : <Play className="h-4 w-4 text-amber-500" />}
          {isPlaying ? t.pause : t.play}
        </button>
        <button
          type="button"
          disabled={!selectedClipId}
          onClick={() => {
            if (selectedClipId) dispatch(new SplitClipCommand(selectedClipId, currentTime));
          }}
          className="flex flex-col items-center gap-0.5 text-[10px] font-medium disabled:opacity-40"
        >
          <Scissors className="h-4 w-4" />
          {t.split}
        </button>
        <button
          type="button"
          onClick={() => setProjectsOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[10px] font-medium"
        >
          <FolderKanban className="h-4 w-4" />
          {t.projects}
        </button>
        <button
          type="button"
          onClick={() => setDesignOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[10px] font-medium"
        >
          <PenTool className="h-4 w-4 text-cyan-500" />
          {t.design}
        </button>
        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
        >
          <Download className="h-4 w-4" />
          {t.export}
        </button>
      </nav>

      <footer className="border-t border-slate-200 px-4 py-2 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        Chorona • {t.freeBadge} • Open-Source (MIT) • Zero Watermarks &amp; Zero Telemetry
      </footer>

      {modals}
    </div>
  );
}

export default App;
