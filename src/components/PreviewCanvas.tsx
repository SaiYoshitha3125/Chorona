import { useEffect, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Repeat,
  Layers,
  Cpu,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { getProjectDuration } from '@/model';
import { RenderBackend, RenderEngine, renderFrame } from '@/engine';
import { mediaRegistry } from '@/media';
import { AudioPlaybackEngine } from '@/audio';
import { useEditorStore } from '@/store/useEditorStore';
import { formatTimecode } from '@/utils/timecode';

interface RenderMetrics {
  backend: RenderBackend;
  activeLayers: number;
  renderTimeMs: number;
  frameIndex: number;
}

interface PreviewCanvasProps {
  compact?: boolean;
  hasSelectionOutline?: boolean;
}

export function PreviewCanvas({ compact = false, hasSelectionOutline = false }: PreviewCanvasProps = {}) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const mediaRevision = useEditorStore((s) => s.mediaRevision);
  const isPlaying = useEditorStore((s) => s.isPlaying);
  const loop = useEditorStore((s) => s.loop);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const stepFrames = useEditorStore((s) => s.stepFrames);
  const togglePlayback = useEditorStore((s) => s.togglePlayback);
  const setPlaying = useEditorStore((s) => s.setPlaying);
  const toggleLoop = useEditorStore((s) => s.toggleLoop);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RenderEngine | null>(null);
  const audioEngineRef = useRef<AudioPlaybackEngine | null>(null);
  const mediaResolverRef = useRef(mediaRegistry.createFrameResolver());

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [metrics, setMetrics] = useState<RenderMetrics>({
    backend: 'headless',
    activeLayers: 0,
    renderTimeMs: 0,
    frameIndex: 0,
  });

  const duration = Math.max(0.1, getProjectDuration(project));

  // Create and dispose dedicated RenderEngine & AudioPlaybackEngine for this viewport.
  useEffect(() => {
    const engine = new RenderEngine(64);
    const audioEngine = new AudioPlaybackEngine();
    engineRef.current = engine;
    audioEngineRef.current = audioEngine;
    return () => {
      audioEngine.dispose();
      engine.dispose();
      engineRef.current = null;
      audioEngineRef.current = null;
    };
  }, []);

  // Track fullscreen changes cleanly
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Render deterministically whenever (project, currentTime, mediaRevision) changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    if (!canvas || !engine) return;

    const result = renderFrame(project, currentTime, canvas, {
      engine,
      mediaResolver: mediaResolverRef.current,
      onAsyncSurfaceReady: bumpMediaRevision,
    });
    setMetrics({
      backend: result.backend,
      activeLayers: result.activeLayers,
      renderTimeMs: result.renderTimeMs,
      frameIndex: result.scene.frameIndex,
    });
  }, [project, currentTime, mediaRevision]);

  // Real-time playback loop synchronized with Web Audio API
  useEffect(() => {
    const audio = audioEngineRef.current;
    if (!isPlaying) {
      audio?.stop();
      return;
    }

    const startState = useEditorStore.getState();
    void audio?.start(startState.project, startState.currentTime, mediaRegistry);

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      const state = useEditorStore.getState();
      const totalDuration = Math.max(0.1, getProjectDuration(state.project));
      let nextTime = state.currentTime + dt;

      if (nextTime >= totalDuration) {
        if (state.loop) {
          nextTime = nextTime % totalDuration;
          void audio?.start(state.project, nextTime, mediaRegistry);
        } else {
          state.setCurrentTime(totalDuration);
          state.setPlaying(false);
          audio?.stop();
          return;
        }
      }

      state.setCurrentTime(nextTime);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      audio?.stop();
    };
  }, [isPlaying, setPlaying]);

  const handleToggleFullscreen = () => {
    const el = stageRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      void el.requestFullscreen?.().catch(() => {});
    } else {
      void document.exitFullscreen?.().catch(() => {});
    }
  };

  if (compact) {
    return (
      <div
        ref={stageRef}
        aria-label="Video Preview"
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#060608] px-3 py-1"
      >
        <canvas
          ref={canvasRef}
          data-testid="preview-canvas"
          width={project.canvas.width}
          height={project.canvas.height}
          onClick={togglePlayback}
          className={`max-h-full max-w-full cursor-pointer object-contain transition ${
            hasSelectionOutline
              ? 'ring-2 ring-[#18D5E4]'
              : 'ring-1 ring-white/10'
          }`}
          style={{
            aspectRatio: `${project.canvas.width} / ${project.canvas.height}`,
          }}
        />
      </div>
    );
  }

  return (
    <section
      ref={stageRef}
      aria-label="Video Preview"
      className="flex h-full flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2">
          <span
            data-testid="render-backend-badge"
            className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300"
          >
            <Cpu className="h-3 w-3" aria-hidden="true" />
            {metrics.backend === 'webgl2'
              ? 'WebGL2'
              : metrics.backend === 'canvas2d'
                ? 'Canvas 2D'
                : 'Headless'}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 dark:bg-slate-800">
            <Layers className="h-3 w-3" aria-hidden="true" />
            {metrics.activeLayers} layer{metrics.activeLayers === 1 ? '' : 's'}
          </span>
        </div>

        <div className="flex items-center gap-2.5 font-mono">
          <span>
            {project.canvas.width}x{project.canvas.height} @ {project.canvas.fps}fps
          </span>
          <span className="hidden sm:inline">#{metrics.frameIndex}</span>
          <span>{metrics.renderTimeMs.toFixed(1)}ms</span>
        </div>
      </div>

      {/* Aspect-preserving preview viewport */}
      <div className="relative flex min-h-[220px] flex-1 items-center justify-center overflow-hidden rounded-xl bg-slate-950 p-2 ring-1 ring-slate-800">
        <canvas
          ref={canvasRef}
          data-testid="preview-canvas"
          aria-label="Chorona deterministic renderFrame preview"
          className="max-h-[380px] max-w-full rounded-lg shadow-2xl"
          style={{
            aspectRatio: `${project.canvas.width} / ${project.canvas.height}`,
          }}
        />
      </div>

      {/* Scrubber & transport controls */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <span
            data-testid="timecode-display"
            className="w-20 font-mono text-xs font-semibold text-amber-600 dark:text-amber-400"
          >
            {formatTimecode(currentTime, project.canvas.fps)}
          </span>
          <input
            type="range"
            aria-label="Timeline scrubber"
            data-testid="timeline-scrubber"
            min={0}
            max={duration}
            step={1 / Math.max(1, project.canvas.fps)}
            value={Math.min(currentTime, duration)}
            onChange={(e) => setCurrentTime(Number(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer appearance-none rounded-lg bg-slate-200 accent-amber-500 dark:bg-slate-800"
          />
          <span className="w-20 text-right font-mono text-xs text-slate-500 dark:text-slate-400">
            {formatTimecode(duration, project.canvas.fps)}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepFrames(-1)}
              aria-label="Previous frame"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <SkipBack className="h-3.5 w-3.5" aria-hidden="true" />
              -1f
            </button>

            <button
              type="button"
              onClick={togglePlayback}
              data-testid="play-toggle"
              aria-label={isPlaying ? 'Pause playback' : 'Start playback'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1 text-xs font-semibold text-slate-950 transition hover:bg-amber-400"
            >
              {isPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Play
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => stepFrames(1)}
              aria-label="Next frame"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              +1f
              <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleLoop}
              aria-pressed={loop}
              aria-label="Toggle loop playback"
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                loop
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              Loop
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen preview' : 'Fullscreen preview'}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
