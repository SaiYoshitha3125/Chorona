import { useRef } from 'react';
import {
  Scissors,
  Copy,
  Trash2,
  Magnet,
  Flag,
  ZoomIn,
  ZoomOut,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Plus,
  ArrowLeftRight,
} from 'lucide-react';
import { Clip, Track, TrackType, createId, createTrack, getProjectDuration } from '@/model';
import {
  AddMarkerCommand,
  AddTrackCommand,
  DuplicateClipCommand,
  MoveClipCommand,
  RemoveClipCommand,
  RemoveTrackCommand,
  RippleDeleteClipCommand,
  SplitClipCommand,
  TrimClipCommand,
  UpdateTrackCommand,
} from '@/commands';
import { mediaRegistry } from '@/media';
import { useEditorStore } from '@/store/useEditorStore';
import { collectSnapTargets, snapTimeToTargets } from '@/utils/timelineSnap';

const TRACK_HEADER_WIDTH = 164;

const CLIP_COLORS: Record<Clip['type'], string> = {
  video: 'bg-sky-600/85 border-sky-400/70 text-white',
  image: 'bg-indigo-600/85 border-indigo-400/70 text-white',
  audio: 'bg-emerald-600/85 border-emerald-400/70 text-white',
  text: 'bg-amber-500/90 border-amber-300/80 text-slate-950',
  sticker: 'bg-fuchsia-600/85 border-fuchsia-400/70 text-white',
  compound: 'bg-cyan-600/85 border-cyan-300/80 text-white',
  effect: 'bg-violet-600/85 border-violet-400/70 text-white',
  adjustment: 'bg-rose-600/85 border-rose-400/70 text-white',
};

function WaveformBars({ peaks }: { peaks: number[] }) {
  const step = Math.max(1, Math.floor(peaks.length / 48));
  const bars: number[] = [];
  for (let i = 0; i < peaks.length; i += step) {
    bars.push(peaks[i]);
  }
  return (
    <svg
      viewBox={`0 0 ${bars.length * 3} 24`}
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-x-1 bottom-1 h-5 w-[calc(100%-8px)] opacity-55"
      aria-hidden="true"
    >
      {bars.map((amp, i) => {
        const h = Math.max(2, Math.round(amp * 22));
        return (
          <rect
            key={i}
            x={i * 3}
            y={24 - h}
            width={2}
            height={h}
            rx={1}
            fill="currentColor"
          />
        );
      })}
    </svg>
  );
}

export function Timeline() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const zoomPxPerSec = useEditorStore((s) => s.zoomPxPerSec);
  const snapEnabled = useEditorStore((s) => s.snapEnabled);
  const rippleEnabled = useEditorStore((s) => s.rippleEnabled);
  const mediaRevision = useEditorStore((s) => s.mediaRevision);
  const dispatch = useEditorStore((s) => s.dispatch);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const selectClip = useEditorStore((s) => s.selectClip);
  const setZoomPxPerSec = useEditorStore((s) => s.setZoomPxPerSec);
  const toggleSnap = useEditorStore((s) => s.toggleSnap);
  const toggleRipple = useEditorStore((s) => s.toggleRipple);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const pinchStateRef = useRef<{ dist: number; startZoom: number } | null>(null);
  void mediaRevision;

  const projectDuration = Math.max(10, getProjectDuration(project) + 4);
  const timelineWidthPx = Math.max(720, Math.ceil(projectDuration * zoomPxPerSec));

  // Find selected clip
  let selectedClip: Clip | null = null;
  let selectedTrackLocked = false;
  for (const track of project.tracks) {
    const found = track.clips.find((c) => c.id === selectedClipId);
    if (found) {
      selectedClip = found;
      selectedTrackLocked = track.locked;
      break;
    }
  }

  const handleSplitSelected = () => {
    if (!selectedClip || selectedTrackLocked) return;
    dispatch(new SplitClipCommand(selectedClip.id, currentTime));
  };

  const handleDuplicateSelected = () => {
    if (!selectedClip || selectedTrackLocked) return;
    const cmd = new DuplicateClipCommand(selectedClip.id);
    dispatch(cmd);
    selectClip(cmd.duplicatedClipId);
  };

  const handleDeleteSelected = () => {
    if (!selectedClip || selectedTrackLocked) return;
    if (rippleEnabled) {
      dispatch(new RippleDeleteClipCommand(selectedClip.id, `Ripple delete "${selectedClip.name}"`));
    } else {
      dispatch(new RemoveClipCommand(selectedClip.id, `Delete "${selectedClip.name}"`));
    }
    selectClip(null);
  };

  const handleAddMarker = () => {
    dispatch(
      new AddMarkerCommand({
        id: createId('mrk'),
        time: Number(currentTime.toFixed(2)),
        label: `M${project.markers.length + 1}`,
        color: '#22d3ee',
      }),
    );
  };

  const handleAddTrack = (type: TrackType) => {
    const track = createTrack(type, project.tracks.length);
    dispatch(new AddTrackCommand(track));
  };

  const scrubFromClientX = (clientX: number, rect: DOMRect) => {
    const x = Math.max(0, clientX - rect.left);
    let time = x / zoomPxPerSec;
    if (snapEnabled) {
      const targets = collectSnapTargets(project, -1);
      const snap = snapTimeToTargets(time, targets, 8 / zoomPxPerSec);
      time = snap.snapped;
    }
    setCurrentTime(time);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    scrubFromClientX(e.clientX, rect);

    const onMove = (ev: PointerEvent) => {
      scrubFromClientX(ev.clientX, rect);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startClipDrag = (
    e: React.PointerEvent,
    clip: Clip,
    track: Track,
    mode: 'move' | 'trim-left' | 'trim-right',
  ) => {
    e.stopPropagation();
    selectClip(clip.id);
    if (track.locked) return;

    const startX = e.clientX;
    const initialStart = clip.timelineStart;
    const initialDuration = clip.duration;
    let lastTrimAppliedDelta = 0;
    const mergeKey = `${mode}:${clip.id}:${Date.now()}`;
    const snapTargets = collectSnapTargets(project, currentTime, clip.id);
    const snapThreshold = 10 / zoomPxPerSec;

    const onMove = (ev: PointerEvent) => {
      const dxPx = ev.clientX - startX;
      const dxSec = dxPx / zoomPxPerSec;

      if (mode === 'move') {
        let candidateStart = Math.max(0, initialStart + dxSec);
        if (snapEnabled) {
          const snapStart = snapTimeToTargets(candidateStart, snapTargets, snapThreshold);
          if (snapStart.didSnap) {
            candidateStart = snapStart.snapped;
          } else {
            const snapEnd = snapTimeToTargets(
              candidateStart + initialDuration,
              snapTargets,
              snapThreshold,
            );
            if (snapEnd.didSnap) {
              candidateStart = Math.max(0, snapEnd.snapped - initialDuration);
            }
          }
        }
        dispatch(
          new MoveClipCommand(clip.id, track.id, Number(candidateStart.toFixed(3)), {
            mergeKey,
          }),
        );
      } else {
        const edge = mode === 'trim-left' ? 'left' : 'right';
        let targetEdgeTime =
          edge === 'left' ? initialStart + dxSec : initialStart + initialDuration + dxSec;
        if (snapEnabled) {
          const snapped = snapTimeToTargets(targetEdgeTime, snapTargets, snapThreshold);
          targetEdgeTime = snapped.snapped;
        }
        const totalDesiredDelta =
          edge === 'left'
            ? targetEdgeTime - initialStart
            : targetEdgeTime - (initialStart + initialDuration);
        const incrementalDelta = totalDesiredDelta - lastTrimAppliedDelta;
        if (Math.abs(incrementalDelta) < 0.005) return;
        lastTrimAppliedDelta = totalDesiredDelta;

        dispatch(
          new TrimClipCommand(clip.id, {
            edge,
            deltaSeconds: incrementalDelta,
            ripple: rippleEnabled,
            mergeKey,
          }),
        );
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Compute ruler tick marks every 1s (or 2s when zoomed out)
  const tickStepSec = zoomPxPerSec < 45 ? 2 : 1;
  const ticks: number[] = [];
  for (let t = 0; t <= projectDuration; t += tickStepSec) {
    ticks.push(t);
  }

  return (
    <section
      aria-label="Multi-Track Timeline"
      data-testid="timeline-panel"
      className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/90"
    >
      {/* Timeline Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="split-clip-btn"
            disabled={!selectedClip || selectedTrackLocked}
            onClick={handleSplitSelected}
            title="Split selected clip at playhead (S)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Scissors className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            Split
          </button>

          <button
            type="button"
            data-testid="duplicate-clip-btn"
            disabled={!selectedClip || selectedTrackLocked}
            onClick={handleDuplicateSelected}
            title="Duplicate clip (Ctrl+D)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Duplicate
          </button>

          <button
            type="button"
            data-testid="delete-clip-btn"
            disabled={!selectedClip || selectedTrackLocked}
            onClick={handleDeleteSelected}
            title="Delete selected clip (Delete)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-rose-600 transition hover:bg-rose-500/10 disabled:opacity-40 dark:border-slate-700 dark:text-rose-400"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            {rippleEnabled ? 'Ripple Del' : 'Delete'}
          </button>

          <button
            type="button"
            onClick={handleAddMarker}
            title="Add marker at playhead (M)"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Flag className="h-3.5 w-3.5 text-cyan-500" aria-hidden="true" />
            Marker
          </button>

          <span className="mx-1 hidden h-4 w-px bg-slate-200 sm:inline-block dark:bg-slate-700" />

          <button
            type="button"
            onClick={toggleSnap}
            aria-pressed={snapEnabled}
            data-testid="snap-toggle"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              snapEnabled
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
            Snap
          </button>

          <button
            type="button"
            onClick={toggleRipple}
            aria-pressed={rippleEnabled}
            data-testid="ripple-toggle"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              rippleEnabled
                ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Ripple
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Add Track quick buttons */}
          <div className="flex flex-wrap items-center gap-1 text-[11px]">
            {(['video', 'overlay', 'audio', 'text', 'sticker', 'effect', 'adjustment'] as TrackType[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => handleAddTrack(type)}
                className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-2 py-1 font-medium capitalize text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                {type}
              </button>
            ))}
          </div>

          {/* Zoom slider */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Zoom out timeline"
              onClick={() => setZoomPxPerSec(zoomPxPerSec - 20)}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <input
              type="range"
              aria-label="Timeline zoom"
              min={24}
              max={280}
              value={zoomPxPerSec}
              onChange={(e) => setZoomPxPerSec(Number(e.target.value))}
              className="w-20 accent-amber-500"
            />
            <button
              type="button"
              aria-label="Zoom in timeline"
              onClick={() => setZoomPxPerSec(zoomPxPerSec + 20)}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Tracks + Ruler */}
      <div
        ref={scrollContainerRef}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            setZoomPxPerSec(zoomPxPerSec + (e.deltaY < 0 ? 18 : -18));
          }
        }}
        onTouchStart={(e) => {
          if (e.touches.length === 2) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            pinchStateRef.current = { dist: Math.hypot(dx, dy), startZoom: zoomPxPerSec };
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchStateRef.current) {
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const ratio = Math.hypot(dx, dy) / Math.max(10, pinchStateRef.current.dist);
            setZoomPxPerSec(Math.round(pinchStateRef.current.startZoom * ratio));
          }
        }}
        onTouchEnd={() => {
          pinchStateRef.current = null;
        }}
        className="relative max-h-[290px] overflow-auto select-none"
      >
        <div
          className="relative"
          style={{ width: TRACK_HEADER_WIDTH + timelineWidthPx }}
        >
          {/* Ruler Row */}
          <div className="sticky top-0 z-20 flex h-7 border-b border-slate-200 bg-slate-100/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
            <div
              className="sticky left-0 z-30 flex shrink-0 items-center border-r border-slate-200 bg-slate-100 px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-950"
              style={{ width: TRACK_HEADER_WIDTH }}
            >
              Tracks ({project.tracks.length})
            </div>

            <div
              onPointerDown={handleRulerPointerDown}
              className="relative flex-1 cursor-ew-resize"
            >
              {ticks.map((sec) => (
                <div
                  key={sec}
                  className="absolute top-0 bottom-0 border-l border-slate-300 dark:border-slate-700"
                  style={{ left: sec * zoomPxPerSec }}
                >
                  <span className="ml-1 font-mono text-[10px] text-slate-500">
                    {sec}s
                  </span>
                </div>
              ))}

              {/* Timeline Markers */}
              {project.markers.map((marker) => (
                <div
                  key={marker.id}
                  title={`${marker.label} @ ${marker.time.toFixed(2)}s`}
                  className="pointer-events-none absolute top-0 bottom-0 flex flex-col items-center"
                  style={{ left: marker.time * zoomPxPerSec }}
                >
                  <div
                    className="h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-[2px]"
                    style={{ backgroundColor: marker.color }}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Track Lanes (render highest compositing order on top like standard NLEs) */}
          {[...project.tracks]
            .sort((a, b) => b.order - a.order)
            .map((track) => (
              <div
                key={track.id}
                className="flex h-14 border-b border-slate-200/80 dark:border-slate-800/80"
              >
                {/* Sticky Track Header */}
                <div
                  className="sticky left-0 z-10 flex shrink-0 flex-col justify-center gap-1 border-r border-slate-200 bg-white px-2.5 dark:border-slate-800 dark:bg-slate-900"
                  style={{ width: TRACK_HEADER_WIDTH }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                      {track.name}
                    </span>
                    <span className="rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold uppercase text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {track.type}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={track.hidden ? `Show ${track.name}` : `Hide ${track.name}`}
                      onClick={() =>
                        dispatch(
                          new UpdateTrackCommand(track.id, { hidden: !track.hidden }, {
                            label: `${track.hidden ? 'Show' : 'Hide'} "${track.name}"`,
                          }),
                        )
                      }
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {track.hidden ? (
                        <EyeOff className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={track.muted ? `Unmute ${track.name}` : `Mute ${track.name}`}
                      onClick={() =>
                        dispatch(
                          new UpdateTrackCommand(track.id, { muted: !track.muted }, {
                            label: `${track.muted ? 'Unmute' : 'Mute'} "${track.name}"`,
                          }),
                        )
                      }
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {track.muted ? (
                        <VolumeX className="h-3.5 w-3.5 text-rose-500" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={track.locked ? `Unlock ${track.name}` : `Lock ${track.name}`}
                      onClick={() =>
                        dispatch(
                          new UpdateTrackCommand(track.id, { locked: !track.locked }, {
                            label: `${track.locked ? 'Unlock' : 'Lock'} "${track.name}"`,
                          }),
                        )
                      }
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {track.locked ? (
                        <Lock className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    {project.tracks.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove ${track.name}`}
                        onClick={() =>
                          dispatch(new RemoveTrackCommand(track.id, `Remove "${track.name}"`))
                        }
                        className="ml-auto rounded p-0.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Clips Lane */}
                <div
                  className={`relative flex-1 ${
                    track.hidden ? 'opacity-40' : ''
                  } bg-slate-50/70 dark:bg-slate-950/50`}
                >
                  {track.clips.map((clip) => {
                    const isSelected = clip.id === selectedClipId;
                    const leftPx = clip.timelineStart * zoomPxPerSec;
                    const widthPx = Math.max(20, clip.duration * zoomPxPerSec);
                    const runtime =
                      clip.source.kind === 'media'
                        ? mediaRegistry.get(clip.source.assetId)
                        : undefined;

                    return (
                      <div
                        key={clip.id}
                        data-testid={`timeline-clip-${clip.id}`}
                        onPointerDown={(e) => startClipDrag(e, clip, track, 'move')}
                        style={{ left: leftPx, width: widthPx }}
                        className={`group absolute top-1.5 bottom-1.5 flex items-center overflow-hidden rounded-lg border px-2 text-xs shadow-sm transition-shadow ${
                          CLIP_COLORS[clip.type]
                        } ${
                          isSelected
                            ? 'ring-2 ring-amber-400 ring-offset-1 ring-offset-slate-950'
                            : 'hover:brightness-110'
                        } ${track.locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}
                      >
                        {/* Left Trim Handle */}
                        <div
                          data-testid={`trim-left-${clip.id}`}
                          onPointerDown={(e) => startClipDrag(e, clip, track, 'trim-left')}
                          title="Drag to trim clip start"
                          className="absolute top-0 bottom-0 left-0 z-10 w-2 cursor-ew-resize bg-black/25 opacity-0 transition group-hover:opacity-100"
                        />

                        {/* Optional Thumbnail Preview */}
                        {runtime?.thumbnailDataUrl && widthPx > 72 && (
                          <img
                            src={runtime.thumbnailDataUrl}
                            alt=""
                            aria-hidden="true"
                            className="pointer-events-none mr-1.5 h-8 w-10 shrink-0 rounded object-cover opacity-90"
                          />
                        )}

                        <div className="pointer-events-none z-[1] min-w-0 flex-1">
                          <div className="truncate text-[11px] font-semibold leading-tight">
                            {clip.source.kind === 'text' ? clip.source.text.text : clip.name}
                          </div>
                          <div className="font-mono text-[9px] opacity-80">
                            {clip.duration.toFixed(1)}s
                          </div>
                        </div>

                        {/* Waveform visualization */}
                        {runtime?.waveformPeaks && runtime.waveformPeaks.length > 0 && (
                          <WaveformBars peaks={runtime.waveformPeaks} />
                        )}

                        {/* Keyframe diamond indicators along clip bottom edge */}
                        {Object.values(clip.keyframes).flat().map((kf) => (
                          <span
                            key={kf.id}
                            aria-hidden="true"
                            className="pointer-events-none absolute bottom-0.5 z-[2] h-2 w-2 -translate-x-1/2 rotate-45 bg-amber-300 ring-1 ring-slate-950"
                            style={{ left: Math.max(4, Math.min(widthPx - 4, kf.time * zoomPxPerSec)) }}
                          />
                        ))}

                        {/* Transition In / Out corner badges */}
                        {clip.transitionIn && (
                          <span
                            aria-hidden="true"
                            title={`In: ${clip.transitionIn.type}`}
                            className="pointer-events-none absolute top-0 left-0 h-0 w-0 border-t-[10px] border-r-[10px] border-t-cyan-300 border-r-transparent"
                          />
                        )}
                        {clip.transitionOut && (
                          <span
                            aria-hidden="true"
                            title={`Out: ${clip.transitionOut.type}`}
                            className="pointer-events-none absolute top-0 right-0 h-0 w-0 border-t-[10px] border-l-[10px] border-t-cyan-300 border-l-transparent"
                          />
                        )}

                        {/* Right Trim Handle */}
                        <div
                          data-testid={`trim-right-${clip.id}`}
                          onPointerDown={(e) => startClipDrag(e, clip, track, 'trim-right')}
                          title="Drag to trim clip end"
                          className="absolute top-0 right-0 bottom-0 z-10 w-2 cursor-ew-resize bg-black/25 opacity-0 transition group-hover:opacity-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

          {/* Global Playhead Indicator */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 z-30 w-0.5 bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
            style={{ left: TRACK_HEADER_WIDTH + currentTime * zoomPxPerSec }}
          >
            <div className="h-3 w-3 -translate-x-[5px] rounded-b-full bg-amber-400" />
          </div>
        </div>
      </div>
    </section>
  );
}
