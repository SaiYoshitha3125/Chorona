import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  ListPlus,
  Loader2,
  RotateCcw,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import {
  CodecSupportMap,
  ExportFormat,
  ExportResolutionPreset,
  ExportVideoCodec,
  Mp4ExportProgress,
  PLATFORM_EXPORT_PRESETS,
  PlatformExportPreset,
  UniversalExportResult,
  computeExportDimensions,
  exportProjectUniversal,
  isWebCodecsExportSupported,
  probeSupportedCodecs,
  shareOrDownloadExport,
  triggerBlobDownload,
  useExportQueueStore,
} from '@/export';
import { getProjectDuration } from '@/model';
import { useEditorStore } from '@/store/useEditorStore';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
}

export function ExportModal({ open, onClose }: ExportModalProps) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const jobs = useExportQueueStore((s) => s.jobs);
  const enqueueJob = useExportQueueStore((s) => s.enqueueJob);
  const cancelJob = useExportQueueStore((s) => s.cancelJob);
  const resumeJob = useExportQueueStore((s) => s.resumeJob);
  const removeJob = useExportQueueStore((s) => s.removeJob);
  const clearCompleted = useExportQueueStore((s) => s.clearCompleted);

  const [format, setFormat] = useState<ExportFormat>('mp4');
  const [codec, setCodec] = useState<ExportVideoCodec>('h264');
  const [resolutionPreset, setResolutionPreset] = useState<ExportResolutionPreset>('720p');
  const [fps, setFps] = useState<number>(project.canvas.fps || 30);
  const [bitrateMbps, setBitrateMbps] = useState<number>(6);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);
  const [codecSupport, setCodecSupport] = useState<CodecSupportMap>({
    h264: true,
    h265: false,
    vp9: true,
    av1: false,
  });

  const [isExporting, setIsExporting] = useState(false);
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferNotice, setTransferNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<Mp4ExportProgress | null>(null);
  const [result, setResult] = useState<UniversalExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    void probeSupportedCodecs(1280, 720, 30).then((map) => {
      if (mounted) setCodecSupport(map);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      mounted = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, isExporting, onClose]);

  if (!open) return null;

  const webCodecsSupported = isWebCodecsExportSupported();
  const needsWebCodecs = format === 'mp4' || format === 'webm';
  const duration = getProjectDuration(project);
  const dims = computeExportDimensions(
    project.canvas.width,
    project.canvas.height,
    resolutionPreset,
  );

  const applyPlatformPreset = (preset: PlatformExportPreset) => {
    setFormat(preset.format);
    setCodec(preset.codec);
    setResolutionPreset(preset.resolutionPreset);
    setFps(preset.fps);
    setBitrateMbps(preset.videoBitrateMbps);
    setError(null);
  };

  const handleStartExport = async () => {
    setError(null);
    setResult(null);
    setIsExporting(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const exported = await exportProjectUniversal(project, {
        format,
        codec,
        resolutionPreset,
        fps,
        videoBitrateMbps: bitrateMbps,
        includeAudio,
        playheadTime: currentTime,
        signal: controller.signal,
        onProgress: setProgress,
      });
      setResult(exported);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Export cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'Export failed.');
      }
    } finally {
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const handleAddToQueue = () => {
    enqueueJob(
      project,
      {
        format,
        codec,
        resolutionPreset,
        fps,
        videoBitrateMbps: bitrateMbps,
        includeAudio,
        playheadTime: currentTime,
      },
      `${project.name} · ${format.toUpperCase()} (${resolutionPreset})`,
    );
  };

  const handleDownloadResult = async (blob: Blob, filename: string) => {
    setIsTransferring(true);
    setTransferNotice('Saving to device…');
    setError(null);
    try {
      const msg = await triggerBlobDownload(blob, filename);
      setTransferNotice(msg);
    } catch (err) {
      setTransferNotice(null);
      setError(err instanceof Error ? err.message : 'Failed to save file to device.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleShareResult = async (blob: Blob, filename: string) => {
    setIsTransferring(true);
    setTransferNotice('Preparing share sheet…');
    setError(null);
    try {
      const outcome = await shareOrDownloadExport(blob, filename);
      setTransferNotice(
        outcome === 'shared' ? `Opened share sheet for ${filename}` : `Saved ${filename}`,
      );
    } catch (err) {
      setTransferNotice(null);
      setError(err instanceof Error ? err.message : 'Failed to open share sheet.');
    } finally {
      setIsTransferring(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col gap-3.5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Film className="h-5 w-5 text-amber-500" aria-hidden="true" />
            <h2 id="export-modal-title" className="text-base font-bold">
              Export &amp; Share (100% On-Device · No Watermark)
            </h2>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label="Close export modal"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Platform Presets */}
        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Platform Presets
          </p>
          <div className="flex flex-wrap gap-1.5">
            {PLATFORM_EXPORT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={`export-preset-${preset.id}`}
                disabled={isExporting}
                onClick={() => applyPlatformPreset(preset)}
                title={preset.description}
                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                  format === preset.format &&
                  resolutionPreset === preset.resolutionPreset &&
                  fps === preset.fps
                    ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        {needsWebCodecs && !webCodecsSupported && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              WebCodecs <code>VideoEncoder</code> is unavailable in this browser. You can still
              export <strong>GIF</strong>, <strong>WAV Audio</strong>, or{' '}
              <strong>PNG Frame</strong> locally, or switch to Chrome/Edge/Safari 16.4+ for MP4 &amp;
              WebM.
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">Format</span>
            <select
              data-testid="export-format-select"
              disabled={isExporting}
              value={format}
              onChange={(e) => setFormat(e.target.value as ExportFormat)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="mp4">MP4 Video</option>
              <option value="webm">WebM Video</option>
              <option value="gif">Animated GIF</option>
              <option value="wav">Audio Only (WAV)</option>
              <option value="png">PNG Still Frame</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">Resolution</span>
            <select
              aria-label="Resolution"
              disabled={isExporting || format === 'wav'}
              value={resolutionPreset}
              onChange={(e) => setResolutionPreset(e.target.value as ExportResolutionPreset)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="480p">480p (Fast)</option>
              <option value="720p">720p HD</option>
              <option value="1080p">1080p Full HD</option>
              <option value="1440p">1440p QHD</option>
              <option value="4k">2160p 4K UHD</option>
              <option value="project">Project Native</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">Frame Rate</span>
            <select
              aria-label="Frame Rate"
              disabled={isExporting || format === 'wav' || format === 'png'}
              value={fps}
              onChange={(e) => setFps(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value={12}>12 fps (GIF)</option>
              <option value={24}>24 fps</option>
              <option value={25}>25 fps (PAL)</option>
              <option value={30}>30 fps</option>
              <option value={50}>50 fps</option>
              <option value={60}>60 fps</option>
            </select>
          </label>

          {(format === 'mp4' || format === 'webm') && (
            <label className="flex flex-col gap-1">
              <span className="font-medium text-slate-600 dark:text-slate-300">Video Codec</span>
              <select
                data-testid="export-codec-select"
                disabled={isExporting}
                value={codec}
                onChange={(e) => setCodec(e.target.value as ExportVideoCodec)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="h264">H.264 {codecSupport.h264 ? '✓' : '(fallback)'}</option>
                <option value="h265">H.265 / HEVC {codecSupport.h265 ? '✓' : '(auto-fallback)'}</option>
                <option value="vp9">VP9 {codecSupport.vp9 ? '✓' : '(auto-fallback)'}</option>
                <option value="av1">AV1 {codecSupport.av1 ? '✓' : '(auto-fallback)'}</option>
              </select>
            </label>
          )}

          {(format === 'mp4' || format === 'webm') && (
            <label className="col-span-2 flex flex-col gap-1">
              <span className="flex justify-between font-medium text-slate-600 dark:text-slate-300">
                <span>Video Bitrate</span>
                <span className="font-mono">{bitrateMbps} Mbps</span>
              </span>
              <input
                type="range"
                disabled={isExporting}
                min={1}
                max={32}
                step={0.5}
                value={bitrateMbps}
                onChange={(e) => setBitrateMbps(Number(e.target.value))}
                className="accent-amber-500"
              />
            </label>
          )}

          {format === 'mp4' && (
            <label className="col-span-2 flex items-center gap-2 font-medium text-slate-700 sm:col-span-3 dark:text-slate-200">
              <input
                type="checkbox"
                disabled={isExporting}
                checked={includeAudio}
                onChange={(e) => setIncludeAudio(e.target.checked)}
                className="h-4 w-4 rounded accent-amber-500"
              />
              Mix &amp; encode audio track (OfflineAudioContext → AAC)
            </label>
          )}
        </div>

        <div className="rounded-xl bg-slate-100 px-3 py-2 font-mono text-[11px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
          Output: {format === 'wav' ? '48 kHz Stereo PCM' : `${dims.width}×${dims.height}`} •{' '}
          {format === 'png'
            ? `Frame @ ${currentTime.toFixed(2)}s`
            : `${fps}fps • ${duration.toFixed(2)}s`}{' '}
          • {format.toUpperCase()} • No Watermark
        </div>

        {progress && (
          <div className="flex flex-col gap-1.5" data-testid="export-progress" aria-live="polite">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {progress.message}
              </span>
              <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
                {Math.round(progress.progress * 100)}%
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full bg-amber-500 transition-all duration-150"
                style={{ width: `${Math.round(progress.progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        {result && (
          <div
            data-testid="export-complete-banner"
            className="flex flex-col gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-semibold">{result.filename}</div>
                  <div className="font-mono text-[10px]">
                    {(result.sizeBytes / 1024).toFixed(1)} KB • {result.frameCount} frame(s) •{' '}
                    {result.codecLabel}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isTransferring}
                  onClick={() => void handleShareResult(result.blob, result.filename)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1.5 font-semibold hover:bg-emerald-500/15 disabled:opacity-50"
                >
                  <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Share
                </button>
                <button
                  type="button"
                  disabled={isTransferring}
                  onClick={() => void handleDownloadResult(result.blob, result.filename)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Download
                </button>
              </div>
            </div>
            {transferNotice && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-800 dark:text-emerald-200"
              >
                {transferNotice}
              </div>
            )}
          </div>
        )}

        {/* Background Export Queue */}
        {jobs.length > 0 && (
          <div
            data-testid="export-queue-list"
            className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/70"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-600 dark:text-slate-300">
                Export Queue ({jobs.length})
              </span>
              <button
                type="button"
                onClick={clearCompleted}
                className="text-[11px] text-slate-500 hover:text-amber-500"
              >
                Clear finished
              </button>
            </div>
            {jobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-col gap-1 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">{job.label}</span>
                  <div className="flex items-center gap-1">
                    {(job.status === 'running' || job.status === 'queued') && (
                      <button
                        type="button"
                        onClick={() => cancelJob(job.id)}
                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10"
                      >
                        Cancel
                      </button>
                    )}
                    {(job.status === 'cancelled' || job.status === 'failed') && (
                      <button
                        type="button"
                        onClick={() => resumeJob(job.id)}
                        className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold text-cyan-500 hover:bg-cyan-500/10"
                      >
                        <RotateCcw className="h-3 w-3" /> Resume
                      </button>
                    )}
                    {job.status === 'completed' && job.result && (
                      <>
                        <button
                          type="button"
                          disabled={isTransferring}
                          onClick={() =>
                            void handleShareResult(job.result!.blob, job.result!.filename)
                          }
                          className="inline-flex items-center gap-0.5 rounded border border-emerald-500/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-300"
                        >
                          <Share2 className="h-3 w-3" /> Share
                        </button>
                        <button
                          type="button"
                          disabled={isTransferring}
                          onClick={() =>
                            void handleDownloadResult(job.result!.blob, job.result!.filename)
                          }
                          className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                        >
                          <Download className="h-3 w-3" /> Save
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label="Remove job"
                      onClick={() => removeJob(job.id)}
                      className="rounded p-0.5 text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-500">
                  <span>{job.message}</span>
                  <span className="font-mono">{Math.round(job.progress * 100)}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      job.status === 'completed'
                        ? 'bg-emerald-500'
                        : job.status === 'failed' || job.status === 'cancelled'
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                    }`}
                    style={{ width: `${Math.round(job.progress * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {isExporting ? (
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-rose-500/40 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
            >
              Cancel Export
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                data-testid="enqueue-export-btn"
                disabled={(needsWebCodecs && !webCodecsSupported) || duration <= 0}
                onClick={handleAddToQueue}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-300"
              >
                <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Add to Queue
              </button>
              <button
                type="button"
                data-testid="start-export-btn"
                disabled={(needsWebCodecs && !webCodecsSupported) || duration <= 0}
                onClick={() => void handleStartExport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40"
              >
                {isExporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Render &amp; Export {format.toUpperCase()}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
