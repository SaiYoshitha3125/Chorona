import { useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  Copy,
  Crop,
  Crosshair,
  Diamond,
  FileAudio,
  Film,
  FlaskConical,
  FolderKanban,
  Gauge,
  Image as ImageIcon,
  Languages,
  Layers,
  LayoutTemplate,
  Lock,
  Maximize2,
  Mic,
  Music,
  Palette,
  Pause,
  PenTool,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scan,
  Scissors,
  Search,
  ShieldCheck,
  Sliders,
  Smile,
  Snowflake,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import {
  ASPECT_RATIO_DIMENSIONS,
  AspectRatioPreset,
  Clip,
  createClip,
  createId,
  createTrack,
  getProjectDuration,
} from '@/model';
import {
  AddClipCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  Command,
  DuplicateClipCommand,
  RemoveClipCommand,
  SplitClipCommand,
  TrimClipCommand,
  UpdateCanvasCommand,
  UpdateClipCommand,
  UpdateTrackCommand,
  UpsertKeyframeCommand,
} from '@/commands';
import { CreativeLibrary, LibraryTab } from '@/components/CreativeLibrary';
import { InspectorPanel } from '@/components/InspectorPanel';
import { PreviewCanvas } from '@/components/PreviewCanvas';
import { computeFitScale, importMediaFile, mediaRegistry } from '@/media';
import { useAuthVaultStore } from '@/security';
import { useEditorStore } from '@/store/useEditorStore';
import { formatTimecode } from '@/utils/timecode';

interface MobileStudioShellProps {
  onOpenExport: () => void;
  onOpenProjects: () => void;
  onOpenDesign: () => void;
  onOpenCollab: () => void;
  onOpenLabs: () => void;
  onOpenSecurity: () => void;
  activeQueueCount: number;
}

type SheetConfig =
  | { kind: 'library'; tab: LibraryTab; title: string }
  | {
      kind: 'inspector';
      tab: 'clip' | 'project';
      subTab: 'basic' | 'keyframes' | 'speed' | 'color' | 'keymask';
      title: string;
    }
  | { kind: 'aspect'; title: string }
  | null;

const ASPECT_OPTIONS: Exclude<AspectRatioPreset, 'custom'>[] = ['9:16', '16:9', '1:1', '4:5', '21:9'];

export function MobileStudioShell({
  onOpenExport,
  onOpenProjects,
  onOpenDesign,
  onOpenCollab,
  onOpenLabs,
  onOpenSecurity,
  activeQueueCount,
}: MobileStudioShellProps) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const zoomPxPerSec = useEditorStore((s) => s.zoomPxPerSec);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const dispatch = useEditorStore((s) => s.dispatch);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const selectClip = useEditorStore((s) => s.selectClip);
  const togglePlayback = useEditorStore((s) => s.togglePlayback);
  const setZoomPxPerSec = useEditorStore((s) => s.setZoomPxPerSec);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const authRecord = useAuthVaultStore((s) => s.authRecord);

  const [dockMode, setDockMode] = useState<'root' | 'clip'>('root');
  const [sheet, setSheet] = useState<SheetConfig>(null);
  const [toast, setToast] = useState<string | null>(null);

  const quickImportRef = useRef<HTMLInputElement | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2200);
  };

  const duration = Math.max(4, getProjectDuration(project));
  const timelineWidthPx = Math.max(420, Math.ceil((duration + 4) * zoomPxPerSec));

  const mainVisualTrack =
    project.tracks.find((t) => t.type === 'video') ??
    project.tracks.find((t) => t.type === 'overlay' || t.type === 'sticker') ??
    project.tracks[0];
  const audioTracks = project.tracks.filter((t) => t.type === 'audio');
  const textTracks = project.tracks.filter((t) => t.type === 'text');
  const allAudioClips = audioTracks.flatMap((t) => t.clips);
  const allTextClips = textTracks.flatMap((t) => t.clips);

  let selectedClip: Clip | null = null;
  for (const t of project.tracks) {
    const found = t.clips.find((c) => c.id === selectedClipId);
    if (found) {
      selectedClip = found;
      break;
    }
  }

  const isClipDockActive = dockMode === 'clip';

  const qualityLabel =
    project.canvas.height >= 2160 || project.canvas.width >= 3840
      ? '4K'
      : project.canvas.height >= 1080 || project.canvas.width >= 1920
        ? '1080p'
        : '720p';

  const handleQuickImportMedia = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const cmds: Command[] = [];
    let cursor = getProjectDuration(project);
    let targetVideoTrack = project.tracks.find((t) => t.type === 'video' && !t.locked);
    if (!targetVideoTrack) {
      targetVideoTrack = createTrack('video', 0, { name: 'Main Video' });
      cmds.push(new AddTrackCommand(targetVideoTrack));
    }

    let lastClipId: string | null = null;
    for (const file of Array.from(files)) {
      try {
        const imported = await importMediaFile(file);
        await mediaRegistry.registerBlob(imported.asset, imported.blob, {
          thumbnailDataUrl: imported.thumbnailDataUrl,
          waveformPeaks: imported.waveformPeaks,
        });
        cmds.push(new AddMediaAssetCommand(imported.asset));

        const isAudio = imported.asset.kind === 'audio';
        let track = isAudio
          ? project.tracks.find((t) => t.type === 'audio' && !t.locked)
          : targetVideoTrack;
        if (!track) {
          track = createTrack('audio', project.tracks.length, { name: 'Audio' });
          cmds.push(new AddTrackCommand(track));
        }

        const fit =
          !isAudio && imported.asset.width && imported.asset.height
            ? computeFitScale(
                imported.asset.width,
                imported.asset.height,
                project.canvas.width,
                project.canvas.height,
              )
            : 1;
        const clip = createClip({
          trackId: track.id,
          type: isAudio ? 'audio' : imported.asset.kind === 'video' ? 'video' : 'image',
          name: imported.asset.name,
          source: { kind: 'media', assetId: imported.asset.id },
          timelineStart: isAudio ? currentTime : cursor,
          inPoint: 0,
          outPoint: imported.asset.duration,
          duration: imported.asset.duration,
          transform: { scaleX: fit, scaleY: fit },
        });
        cmds.push(new AddClipCommand(clip));
        lastClipId = clip.id;
        if (!isAudio) cursor += imported.asset.duration;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Import failed');
      }
    }

    if (cmds.length > 0) {
      dispatch(new BatchCommand('Import media to timeline', cmds));
      bumpMediaRevision();
      if (lastClipId) {
        selectClip(lastClipId);
        setDockMode('clip');
      }
      showToast('Added to your story');
    }
  };

  const handleQuickAddText = () => {
    const cmds: Command[] = [];
    let textTrack = project.tracks.find((t) => t.type === 'text' && !t.locked);
    if (!textTrack) {
      textTrack = createTrack('text', project.tracks.length, { name: 'Text' });
      cmds.push(new AddTrackCommand(textTrack));
    }
    const textClip = createClip({
      trackId: textTrack.id,
      type: 'text',
      name: `Title #${allTextClips.length + 1}`,
      source: {
        kind: 'text',
        text: {
          text: 'Your Story',
          fontFamily: 'Georgia, serif',
          fontSize: 64,
          fontWeight: 700,
          italic: true,
          color: '#FFFDF9',
          align: 'center',
          letterSpacing: 0,
          lineHeight: 1.2,
          strokeWidth: 3,
          strokeColor: '#1E1C1A',
          shadowBlur: 10,
          shadowColor: 'rgba(30,28,26,0.45)',
          shadowOffsetX: 0,
          shadowOffsetY: 3,
          glowBlur: 0,
          glowColor: '#D66853',
          backgroundPadding: 14,
          backgroundRadius: 12,
          curveRadius: 0,
        },
      },
      timelineStart: currentTime,
      inPoint: 0,
      outPoint: 3,
      duration: 3,
    });
    cmds.push(new AddClipCommand(textClip));
    dispatch(new BatchCommand('Add text clip', cmds));
    selectClip(textClip.id);
    setDockMode('clip');
    setSheet({ kind: 'inspector', tab: 'clip', subTab: 'basic', title: 'Edit Story Text' });
  };

  const handleQuickKeyframe = () => {
    if (!selectedClip) {
      showToast('Tap a clip first to add a keyframe');
      return;
    }
    const relTime = Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.timelineStart));
    dispatch(
      new UpsertKeyframeCommand(selectedClip.id, 'transform.scaleX', {
        id: createId('kf'),
        time: Number(relTime.toFixed(3)),
        value: selectedClip.transform.scaleX,
        easing: 'ease-in-out',
      }),
    );
    showToast(`Keyframe @ ${formatTimecode(currentTime, project.canvas.fps)}`);
  };

  const handleMuteMainTrack = () => {
    if (!mainVisualTrack) return;
    dispatch(new UpdateTrackCommand(mainVisualTrack.id, { muted: !mainVisualTrack.muted }));
    showToast(mainVisualTrack.muted ? 'Clip audio unmuted' : 'Clip audio muted');
  };

  const handleFreezeFrame = () => {
    if (!selectedClip) return;
    const frozen = createClip({
      trackId: selectedClip.trackId,
      type: selectedClip.type,
      name: `${selectedClip.name} (Freeze)`,
      source: structuredClone(selectedClip.source),
      timelineStart: Number(currentTime.toFixed(2)),
      inPoint: selectedClip.inPoint,
      outPoint: selectedClip.inPoint + 0.04,
      duration: 2.0,
      transform: structuredClone(selectedClip.transform),
      speed: { ...selectedClip.speed, rate: 0.1 },
    });
    dispatch(new AddClipCommand(frozen));
    selectClip(frozen.id);
    showToast('Inserted 2.0s freeze frame');
  };

  const handleToggleReverse = () => {
    if (!selectedClip) return;
    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (c) => ({ ...c, speed: { ...c.speed, reverse: !c.speed.reverse } }),
        { label: 'Toggle reverse' },
      ),
    );
    showToast(selectedClip.speed.reverse ? 'Playback forward' : 'Clip reversed');
  };

  const handleSelectClip = (clipId: string) => {
    selectClip(clipId);
    setDockMode('clip');
  };

  const handleTrimDrag = (clip: Clip, edge: 'left' | 'right') => (e: React.PointerEvent) => {
    e.stopPropagation();
    const startX = e.clientX;
    let lastApplied = 0;
    const mergeKey = `mobile-trim-${clip.id}-${edge}-${Date.now()}`;

    const onMove = (ev: PointerEvent) => {
      const totalDelta = (ev.clientX - startX) / zoomPxPerSec;
      const incrementalDelta = totalDelta - lastApplied;
      if (Math.abs(incrementalDelta) < 0.01) return;
      lastApplied = totalDelta;
      dispatch(
        new TrimClipCommand(clip.id, {
          edge,
          deltaSeconds: incrementalDelta,
          mergeKey,
        }),
      );
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleRulerScrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const update = (clientX: number) => {
      const x = Math.max(0, clientX - rect.left);
      setCurrentTime(Math.min(duration, x / zoomPxPerSec));
    };
    update(e.clientX);
    const onMove = (ev: PointerEvent) => update(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const ticks: number[] = [];
  const tickStep = zoomPxPerSec >= 80 ? 1 : 2;
  for (let s = 0; s <= Math.ceil(duration + 2); s += tickStep) ticks.push(s);

  return (
    <div
      data-testid="mobile-studio-shell"
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#FBF7F2] text-[#1E1C1A] select-none"
    >
      {/* 1. Warm Paper-Cream Studio Header */}
      <header
        role="banner"
        className="flex h-14 shrink-0 items-center justify-between border-b border-[#EFE5DC] bg-[#FBF7F2] px-3.5 pt-[env(safe-area-inset-top)]"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="open-projects-btn"
            aria-label="Projects"
            onClick={onOpenProjects}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] text-[#1E1C1A] shadow-sm ring-1 ring-[#EADFD5] active:scale-95"
          >
            <FolderKanban className="h-4 w-4 text-[#D66853]" />
          </button>
          <button
            type="button"
            aria-label="Search media and tools"
            onClick={() => setSheet({ kind: 'library', tab: 'media', title: 'Media & Smart Search' })}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] text-[#6E655F] shadow-sm ring-1 ring-[#EADFD5] active:scale-95"
          >
            <Search className="h-4 w-4" />
          </button>
          <div className="ml-0.5 flex items-center gap-1.5">
            <img src="./logo.svg" alt="Chorona" className="h-6 w-6 rounded-lg shadow-sm" />
            <span className="max-w-[92px] truncate text-xs font-bold tracking-tight text-[#1E1C1A]">
              {project.name}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="open-security-btn"
            aria-label="Security, Vault & Disaster Recovery"
            onClick={onOpenSecurity}
            className={`flex h-9 w-9 items-center justify-center rounded-full shadow-sm ring-1 active:scale-95 ${
              authRecord?.enabled
                ? 'bg-[#EBF3ED] text-[#4B7556] ring-[#6A9975]/40'
                : 'bg-[#FFFDF9] text-[#6E655F] ring-[#EADFD5]'
            }`}
          >
            {authRecord?.enabled ? (
              <Lock className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSheet({ kind: 'aspect', title: 'Canvas & Ratio' })}
            className="rounded-full bg-[#FCEAE3] px-2.5 py-1.5 text-[11px] font-bold text-[#B54E3B] active:scale-95"
          >
            {qualityLabel}
          </button>

          <button
            type="button"
            data-testid="open-export-btn"
            onClick={onOpenExport}
            className="inline-flex items-center gap-1 rounded-full bg-[#1E1C1A] px-3.5 py-1.5 text-xs font-bold text-white shadow-sm active:scale-95"
          >
            Export
            {activeQueueCount > 0 ? (
              <span className="rounded-full bg-[#D66853] px-1.5 font-mono text-[10px] text-white">
                {activeQueueCount}
              </span>
            ) : (
              <ArrowRight className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </header>

      {/* 2. Tactile Paper-Framed Video Preview Stage */}
      <main id="chorona-main-workspace" className="relative min-h-0 flex-1 bg-[#FBF7F2] px-3 py-2">
        <div className="relative h-full w-full overflow-hidden rounded-[24px] border border-[#EADFD5] bg-[#161412] shadow-[0_8px_28px_rgba(30,28,26,0.08)]">
          <PreviewCanvas compact hasSelectionOutline={Boolean(selectedClip)} />
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#1E1C1A]/90 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-md backdrop-blur"
            >
              {toast}
            </div>
          )}
        </div>
      </main>

      {/* 3. Ergonomic Transport Strip */}
      <div className="flex h-12 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          aria-label="Fullscreen preview"
          onClick={() => {
            const el = document.documentElement;
            if (!document.fullscreenElement) void el.requestFullscreen?.().catch(() => {});
            else void document.exitFullscreen?.().catch(() => {});
          }}
          className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] text-[#6E655F] shadow-sm ring-1 ring-[#EADFD5] active:scale-95"
        >
          <Maximize2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          data-testid="play-toggle"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={togglePlayback}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1E1C1A] text-white shadow-md active:scale-95"
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-white" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5 fill-white" />
          )}
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Add keyframe"
            onClick={handleQuickKeyframe}
            className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] shadow-sm ring-1 ring-[#EADFD5] active:scale-95 ${
              selectedClip ? 'text-[#D66853]' : 'text-[#A89E96]'
            }`}
          >
            <Diamond className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="undo-btn"
            aria-label="Undo"
            disabled={!canUndo()}
            onClick={undo}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] text-[#1E1C1A] shadow-sm ring-1 ring-[#EADFD5] disabled:opacity-35 active:scale-95"
          >
            <Undo2 className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-testid="redo-btn"
            aria-label="Redo"
            disabled={!canRedo()}
            onClick={redo}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#FFFDF9] text-[#1E1C1A] shadow-sm ring-1 ring-[#EADFD5] disabled:opacity-35 active:scale-95"
          >
            <Redo2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 4. Warm Sand Filmstrip Multi-Track Timeline */}
      <section
        aria-label="Timeline"
        data-testid="timeline-panel"
        className="relative flex h-[226px] shrink-0 flex-col rounded-t-[24px] border-t border-[#EADFD5] bg-[#F4ECE4]"
      >
        {/* Timecode & Scrub Ruler */}
        <div className="flex h-7 shrink-0 items-center border-b border-[#E5D8CE] px-3.5 text-[10px] font-mono">
          <span className="shrink-0 pr-3 font-bold text-[#1E1C1A]">
            {formatTimecode(currentTime, project.canvas.fps).slice(0, 5)}
            <span className="font-normal text-[#8D8279]">
              {' '}
              / {formatTimecode(duration, project.canvas.fps).slice(0, 5)}
            </span>
          </span>
          <div
            onPointerDown={handleRulerScrub}
            className="relative h-full flex-1 cursor-ew-resize overflow-hidden"
          >
            {ticks.map((sec) => (
              <span
                key={sec}
                className="absolute top-1.5 text-[10px] text-[#8D8279]"
                style={{ left: sec * zoomPxPerSec }}
              >
                00:{String(sec).padStart(2, '0')}
              </span>
            ))}
          </div>
        </div>

        {/* Scrollable Tracks */}
        <div
          ref={timelineScrollRef}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY,
              );
              pinchRef.current = { dist, zoom: zoomPxPerSec };
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && pinchRef.current) {
              const dist = Math.hypot(
                e.touches[0].clientX - e.touches[1].clientX,
                e.touches[0].clientY - e.touches[1].clientY,
              );
              setZoomPxPerSec(
                Math.round(pinchRef.current.zoom * (dist / Math.max(10, pinchRef.current.dist))),
              );
            }
          }}
          onTouchEnd={() => {
            pinchRef.current = null;
          }}
          className="no-scrollbar relative flex-1 overflow-x-auto overflow-y-auto px-2.5 py-2"
        >
          <div className="relative flex flex-col gap-2" style={{ width: 132 + timelineWidthPx }}>
            {/* Terracotta Playhead Needle */}
            <div
              className="pointer-events-none absolute top-0 bottom-0 z-30 w-[2px] bg-[#D66853] shadow-[0_0_8px_rgba(214,104,83,0.45)]"
              style={{ left: 124 + currentTime * zoomPxPerSec }}
            />

            {/* Row 1: Main Story Filmstrip Track */}
            <div className="flex h-14 items-center gap-1.5">
              <div className="sticky left-0 z-20 flex w-[118px] shrink-0 items-center gap-1 bg-[#F4ECE4]/95 pr-1">
                <button
                  type="button"
                  onClick={handleMuteMainTrack}
                  className="flex h-12 w-9 flex-col items-center justify-center gap-0.5 rounded-xl bg-[#FFFDF9] text-[9px] font-semibold text-[#6E655F] shadow-sm ring-1 ring-[#EADFD5] active:scale-95"
                >
                  {mainVisualTrack?.muted ? (
                    <VolumeX className="h-3.5 w-3.5 text-[#D66853]" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#1E1C1A]" />
                  )}
                  <span className="leading-none">Mute</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSheet({ kind: 'library', tab: 'ai', title: 'AI Story Tools' })}
                  className="flex h-12 w-9 flex-col items-center justify-center gap-0.5 rounded-xl bg-[#F1ECF7] text-[9px] font-semibold text-[#8F74AD] shadow-sm ring-1 ring-[#E2D6EE] active:scale-95"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span className="leading-none">AI</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenDesign}
                  className="flex h-12 w-9 flex-col items-center justify-center gap-0.5 rounded-xl bg-[#FCEAE3] text-[9px] font-semibold text-[#D66853] shadow-sm ring-1 ring-[#F4D0C2] active:scale-95"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span className="leading-none">Cover</span>
                </button>
              </div>

              <div className="relative flex h-13 flex-1 items-center">
                {(mainVisualTrack?.clips ?? []).map((clip) => {
                  const left = clip.timelineStart * zoomPxPerSec;
                  const width = Math.max(54, clip.duration * zoomPxPerSec);
                  const selected = clip.id === selectedClipId;
                  const thumb =
                    clip.source.kind === 'media'
                      ? mediaRegistry.get(clip.source.assetId)?.thumbnailDataUrl
                      : undefined;

                  return (
                    <div
                      key={clip.id}
                      onClick={() => handleSelectClip(clip.id)}
                      className={`absolute top-0.5 bottom-0.5 flex items-center overflow-hidden rounded-xl transition ${
                        selected
                          ? 'z-10 border-2 border-[#1E1C1A] shadow-md'
                          : 'border border-[#D9CEC4]'
                      }`}
                      style={{
                        left,
                        width,
                        backgroundImage: thumb
                          ? `url(${thumb})`
                          : 'linear-gradient(135deg, #FCEAE3, #E7C057)',
                        backgroundSize: 'auto 100%',
                        backgroundRepeat: 'repeat-x',
                      }}
                    >
                      {selected && (
                        <div
                          onPointerDown={handleTrimDrag(clip, 'left')}
                          className="absolute top-0 bottom-0 left-0 z-20 flex w-3.5 cursor-ew-resize items-center justify-center bg-[#1E1C1A]"
                        >
                          <div className="h-4 w-0.5 rounded bg-white" />
                        </div>
                      )}
                      <span className="ml-4 truncate rounded-full bg-[#1E1C1A]/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-white">
                        {clip.duration.toFixed(1)}s · {clip.name}
                      </span>
                      {selected && (
                        <div
                          onPointerDown={handleTrimDrag(clip, 'right')}
                          className="absolute top-0 right-0 bottom-0 z-20 flex w-3.5 cursor-ew-resize items-center justify-center bg-[#1E1C1A]"
                        >
                          <div className="h-4 w-0.5 rounded bg-white" />
                        </div>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  data-testid="mobile-quick-add-btn"
                  aria-label="Import video or image"
                  onClick={() => quickImportRef.current?.click()}
                  style={{ left: Math.max(8, duration * zoomPxPerSec + 10) }}
                  className="absolute z-20 flex h-9 w-9 items-center justify-center rounded-full bg-[#1E1C1A] text-white shadow-md active:scale-95"
                >
                  <Plus className="h-4 w-4 stroke-[2.5]" />
                </button>
                <input
                  ref={quickImportRef}
                  type="file"
                  accept="video/*,image/*,audio/*"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleQuickImportMedia(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
            </div>

            {/* Row 2: Audio Track */}
            <div className="flex h-9 items-center gap-1.5">
              <div className="sticky left-0 z-20 flex w-[118px] shrink-0 justify-end bg-[#F4ECE4]/95 pr-2">
                <button
                  type="button"
                  onClick={() => setSheet({ kind: 'library', tab: 'audio', title: 'Audio & Music' })}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EBF3ED] text-[#4B7556] ring-1 ring-[#6A9975]/30"
                  aria-label="Audio track"
                >
                  <Music className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative flex h-8 flex-1 items-center">
                {allAudioClips.length === 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setSheet({ kind: 'library', tab: 'audio', title: 'Audio & Music' })
                    }
                    className="flex h-8 w-64 items-center gap-1.5 rounded-xl border border-dashed border-[#C7BBAE] bg-[#FFFDF9]/80 px-3 text-[11px] font-semibold text-[#6E655F] active:bg-[#FFFDF9]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#6A9975]" /> Add audio
                  </button>
                ) : (
                  allAudioClips.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => handleSelectClip(clip.id)}
                      style={{
                        left: clip.timelineStart * zoomPxPerSec,
                        width: Math.max(54, clip.duration * zoomPxPerSec),
                      }}
                      className={`absolute top-0.5 bottom-0.5 truncate rounded-xl bg-[#6A9975] px-2.5 text-left text-[10px] font-semibold text-white shadow-sm ${
                        clip.id === selectedClipId ? 'ring-2 ring-[#1E1C1A]' : ''
                      }`}
                    >
                      ♪ {clip.name}
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Row 3: Text Track */}
            <div className="flex h-9 items-center gap-1.5">
              <div className="sticky left-0 z-20 flex w-[118px] shrink-0 justify-end bg-[#F4ECE4]/95 pr-2">
                <button
                  type="button"
                  onClick={handleQuickAddText}
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FCEAE3] text-[#D66853] ring-1 ring-[#D66853]/25"
                  aria-label="Text track"
                >
                  <Type className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="relative flex h-8 flex-1 items-center">
                {allTextClips.length === 0 ? (
                  <button
                    type="button"
                    onClick={handleQuickAddText}
                    className="flex h-8 w-64 items-center gap-1.5 rounded-xl border border-dashed border-[#C7BBAE] bg-[#FFFDF9]/80 px-3 text-[11px] font-semibold text-[#6E655F] active:bg-[#FFFDF9]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[#D66853]" /> Add text
                  </button>
                ) : (
                  allTextClips.map((clip) => (
                    <button
                      key={clip.id}
                      type="button"
                      onClick={() => handleSelectClip(clip.id)}
                      style={{
                        left: clip.timelineStart * zoomPxPerSec,
                        width: Math.max(54, clip.duration * zoomPxPerSec),
                      }}
                      className={`absolute top-0.5 bottom-0.5 truncate rounded-xl bg-[#FCEAE3] px-2.5 text-left text-[10px] font-bold text-[#B54E3B] ring-1 ring-[#F4D0C2] ${
                        clip.id === selectedClipId ? 'ring-2 ring-[#1E1C1A]' : ''
                      }`}
                    >
                      T {clip.name}
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Organized Tactile Bottom Tool Dock */}
      <nav
        aria-label="Mobile editing toolbar"
        data-testid="mobile-bottom-dock"
        className="flex h-[70px] shrink-0 items-center border-t border-[#EADFD5] bg-[#FFFDF9] px-2 pb-[env(safe-area-inset-bottom)]"
      >
        {isClipDockActive ? (
          <>
            <button
              type="button"
              aria-label="Back to main tools"
              onClick={() => {
                selectClip(null);
                setDockMode('root');
              }}
              className="mr-1.5 flex h-11 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FCEAE3] text-[#D66853] active:scale-95"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto px-1">
              {[
                {
                  id: 'split',
                  label: 'Split',
                  icon: Scissors,
                  action: () => {
                    if (selectedClip) {
                      dispatch(new SplitClipCommand(selectedClip.id, currentTime));
                      showToast('Split clip at playhead');
                    }
                  },
                },
                {
                  id: 'speed',
                  label: 'Speed',
                  icon: Gauge,
                  action: () =>
                    setSheet({ kind: 'inspector', tab: 'clip', subTab: 'speed', title: 'Speed & Slow-Mo' }),
                },
                {
                  id: 'transform',
                  label: 'Transform',
                  icon: Crop,
                  action: () =>
                    setSheet({ kind: 'inspector', tab: 'clip', subTab: 'basic', title: 'Transform & Crop' }),
                },
                {
                  id: 'reframe',
                  label: 'Auto reframe',
                  icon: Scan,
                  action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Auto Reframe & Vision' }),
                },
                {
                  id: 'stabilize',
                  label: 'Stabilize',
                  icon: ShieldCheck,
                  action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Stabilize Camera' }),
                },
                {
                  id: 'track',
                  label: 'Track',
                  icon: Crosshair,
                  action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Motion Tracking' }),
                },
                {
                  id: 'extract',
                  label: 'Extract audio',
                  icon: FileAudio,
                  action: () => setSheet({ kind: 'library', tab: 'audio', title: 'Audio Suite' }),
                },
                { id: 'freeze', label: 'Freeze', icon: Snowflake, action: handleFreezeFrame },
                { id: 'reverse', label: 'Reverse', icon: RotateCcw, action: handleToggleReverse },
                {
                  id: 'mask',
                  label: 'Mask',
                  icon: Layers,
                  action: () =>
                    setSheet({ kind: 'inspector', tab: 'clip', subTab: 'keymask', title: 'Masks & Chroma Key' }),
                },
                {
                  id: 'adjust',
                  label: 'Adjust',
                  icon: Sliders,
                  action: () =>
                    setSheet({ kind: 'inspector', tab: 'clip', subTab: 'color', title: 'Color & LUTs' }),
                },
                {
                  id: 'voice',
                  label: 'Voice',
                  icon: Mic,
                  action: () => setSheet({ kind: 'library', tab: 'audio', title: 'Voice & Denoise' }),
                },
                {
                  id: 'translate',
                  label: 'Translate',
                  icon: Languages,
                  action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Translate & Dub' }),
                },
                {
                  id: 'duplicate',
                  label: 'Duplicate',
                  icon: Copy,
                  action: () => {
                    if (selectedClip) {
                      const cmd = new DuplicateClipCommand(selectedClip.id);
                      dispatch(cmd);
                      selectClip(cmd.duplicatedClipId);
                      showToast('Duplicated clip');
                    }
                  },
                },
                {
                  id: 'delete',
                  label: 'Delete',
                  icon: Trash2,
                  action: () => {
                    if (selectedClip) {
                      dispatch(new RemoveClipCommand(selectedClip.id));
                      selectClip(null);
                      setDockMode('root');
                      showToast('Removed clip');
                    }
                  },
                },
              ].map(({ id, label, icon: Icon, action }) => (
                <button
                  key={id}
                  type="button"
                  onClick={action}
                  className="flex min-w-[60px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold text-[#1E1C1A] active:bg-[#FCEAE3]"
                >
                  <Icon className="h-[18px] w-[18px] text-[#6E655F]" />
                  <span className="truncate leading-none">{label}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto px-1">
            {[
              {
                id: 'edit',
                label: 'Edit',
                icon: Scissors,
                action: () => {
                  const firstClip = mainVisualTrack?.clips[0];
                  if (firstClip) selectClip(firstClip.id);
                  setDockMode('clip');
                },
              },
              {
                id: 'audio',
                label: 'Audio',
                icon: Music,
                action: () => setSheet({ kind: 'library', tab: 'audio', title: 'Audio & Beat Sync' }),
              },
              { id: 'text', label: 'Text', icon: Type, action: handleQuickAddText },
              {
                id: 'effects',
                label: 'Effects',
                icon: Sparkles,
                action: () => setSheet({ kind: 'library', tab: 'effects', title: '105 GLSL Effects' }),
              },
              {
                id: 'filters',
                label: 'Filters',
                icon: Palette,
                action: () => setSheet({ kind: 'library', tab: 'filters', title: '44 Cinematic Filters' }),
              },
              {
                id: 'adjust',
                label: 'Adjust',
                icon: Sliders,
                action: () =>
                  setSheet({ kind: 'inspector', tab: 'clip', subTab: 'color', title: 'Color & Adjustments' }),
              },
              {
                id: 'captions',
                label: 'Captions',
                icon: Subtitles,
                action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Auto Captions & AI' }),
              },
              {
                id: 'stickers',
                label: 'Stickers',
                icon: Smile,
                action: () => setSheet({ kind: 'library', tab: 'stickers', title: 'Stickers & Lottie' }),
              },
              {
                id: 'templates',
                label: 'Templates',
                icon: LayoutTemplate,
                action: () => setSheet({ kind: 'library', tab: 'templates', title: '24 Templates' }),
              },
              {
                id: 'aspect',
                label: 'Ratio',
                icon: Film,
                action: () => setSheet({ kind: 'aspect', title: 'Aspect Ratio' }),
              },
              { id: 'design', label: 'Design', icon: PenTool, action: onOpenDesign },
              { id: 'safety', label: 'Security', icon: ShieldCheck, action: onOpenSecurity },
              { id: 'avatar', label: 'Labs', icon: FlaskConical, action: onOpenLabs },
              { id: 'collab', label: 'Collab', icon: Users, action: onOpenCollab },
              {
                id: 'ai-script',
                label: 'Script AI',
                icon: Wand2,
                action: () => setSheet({ kind: 'library', tab: 'ai', title: 'Script to Video & AI' }),
              },
            ].map(({ id, label, icon: Icon, action }) => (
              <button
                key={id}
                type="button"
                data-testid={`mobile-tool-${id}`}
                onClick={action}
                className="flex min-w-[58px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold text-[#1E1C1A] active:bg-[#FCEAE3]"
              >
                <Icon className="h-[18px] w-[18px] text-[#6E655F]" />
                <span className="truncate leading-none">{label}</span>
              </button>
            ))}
          </div>
        )}
      </nav>

      {/* 6. Tactile Warm-Cream Bottom Sheet Drawer */}
      {sheet && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex max-h-[65dvh] flex-col rounded-t-[28px] border-t border-[#EADFD5] bg-[#FFFDF9] text-[#1E1C1A] shadow-[0_-12px_40px_rgba(30,28,26,0.16)]">
          <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-[#D9CEC4]" />
          <div className="flex items-center justify-between border-b border-[#EFE5DC] px-4 py-2.5">
            <span className="text-sm font-bold text-[#1E1C1A]">{sheet.title}</span>
            <button
              type="button"
              aria-label="Done"
              onClick={() => setSheet(null)}
              className="inline-flex items-center gap-1 rounded-full bg-[#1E1C1A] px-3.5 py-1.5 text-xs font-bold text-white"
            >
              <Check className="h-3.5 w-3.5" /> Done
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {sheet.kind === 'library' && (
              <CreativeLibrary key={sheet.tab} initialTab={sheet.tab} />
            )}
            {sheet.kind === 'inspector' && (
              <InspectorPanel
                key={`${sheet.tab}-${sheet.subTab}`}
                initialTab={sheet.tab}
                initialSubTab={sheet.subTab}
              />
            )}
            {sheet.kind === 'aspect' && (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-[#6E655F]">
                  Choose canvas aspect ratio (updates preview &amp; export immediately):
                </p>
                <div className="grid grid-cols-5 gap-2">
                  {ASPECT_OPTIONS.map((ratio) => {
                    const active = project.canvas.aspectRatio === ratio;
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => {
                          const dims = ASPECT_RATIO_DIMENSIONS[ratio];
                          dispatch(
                            new UpdateCanvasCommand({
                              aspectRatio: ratio,
                              width: dims.width,
                              height: dims.height,
                            }),
                          );
                          showToast(`Canvas set to ${ratio}`);
                        }}
                        className={`rounded-2xl border py-3 font-mono text-xs font-bold transition ${
                          active
                            ? 'border-[#D66853] bg-[#FCEAE3] text-[#B54E3B]'
                            : 'border-[#EADFD5] bg-[#FBF7F2] text-[#6E655F]'
                        }`}
                      >
                        {ratio}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
