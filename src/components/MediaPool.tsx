import { useRef, useState } from 'react';
import {
  Upload,
  Film,
  Music,
  Image as ImageIcon,
  Type,
  Plus,
  Trash2,
  Camera,
  Mic,
  Monitor,
  Square,
  X,
  Search,
} from 'lucide-react';
import { searchMediaSmart } from '@/ai';
import {
  MediaAsset,
  createClip,
  createDefaultTextPayload,
  createTrack,
} from '@/model';
import {
  AddClipCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  RemoveMediaAssetCommand,
} from '@/commands';
import {
  ActiveRecordingSession,
  CaptureMode,
  computeFitScale,
  importMediaFile,
  mediaRegistry,
  startLocalRecording,
} from '@/media';
import { deleteMediaBinary } from '@/storage';
import { useEditorStore } from '@/store/useEditorStore';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MediaPool() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const mediaRevision = useEditorStore((s) => s.mediaRevision);
  const dispatch = useEditorStore((s) => s.dispatch);
  const selectClip = useEditorStore((s) => s.selectClip);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importingCount, setImportingCount] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [recording, setRecording] = useState<ActiveRecordingSession | null>(null);
  const [smartQuery, setSmartQuery] = useState('');
  const [smartMatchIds, setSmartMatchIds] = useState<string[] | null>(null);

  void mediaRevision;
  const allAssets = Object.values(project.mediaAssets);
  const assets = smartMatchIds
    ? smartMatchIds
        .map((id) => project.mediaAssets[id])
        .filter((a): a is MediaAsset => Boolean(a))
    : allAssets;

  const handleSmartSearch = async (query: string) => {
    setSmartQuery(query);
    if (!query.trim()) {
      setSmartMatchIds(null);
      return;
    }
    const matches = await searchMediaSmart(query, allAssets);
    setSmartMatchIds(matches.map((m) => m.assetId));
  };

  const addAssetToTimeline = (asset: MediaAsset, targetTime = currentTime) => {
    const state = useEditorStore.getState();
    const desiredTrackType =
      asset.kind === 'audio' ? 'audio' : asset.kind === 'video' ? 'video' : 'overlay';

    let track = state.project.tracks.find((t) => t.type === desiredTrackType && !t.locked);
    const commands = [];

    if (!track) {
      const newTrack = createTrack(desiredTrackType, state.project.tracks.length);
      commands.push(new AddTrackCommand(newTrack));
      track = newTrack;
    }

    const fitScale =
      asset.width && asset.height
        ? computeFitScale(
            asset.width,
            asset.height,
            state.project.canvas.width,
            state.project.canvas.height,
          )
        : 1;

    const clip = createClip({
      trackId: track.id,
      type: asset.kind,
      name: asset.name,
      source: { kind: 'media', assetId: asset.id },
      timelineStart: Math.max(0, targetTime),
      inPoint: 0,
      outPoint: Math.max(0.2, asset.duration || 5),
      duration: Math.max(0.2, asset.duration || 5),
      transform: {
        scaleX: fitScale,
        scaleY: fitScale,
      },
    });

    commands.push(new AddClipCommand(clip));
    if (commands.length === 1) {
      dispatch(commands[0]);
    } else {
      dispatch(new BatchCommand(`Add "${asset.name}" to timeline`, commands));
    }
    selectClip(clip.id);
  };

  const handleImportFiles = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    setErrorMsg(null);
    setImportingCount((c) => c + list.length);

    try {
      for (const file of list) {
        const imported = await importMediaFile(file);
        await mediaRegistry.registerBlob(imported.asset, imported.blob, {
          thumbnailDataUrl: imported.thumbnailDataUrl,
          waveformPeaks: imported.waveformPeaks,
        });
        dispatch(new AddMediaAssetCommand(imported.asset));
        bumpMediaRevision();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to import media file.');
    } finally {
      setImportingCount((c) => Math.max(0, c - list.length));
    }
  };

  const handleAddTextLayer = () => {
    let textTrack = project.tracks.find((t) => t.type === 'text' && !t.locked);
    const cmds = [];
    if (!textTrack) {
      const created = createTrack('text', project.tracks.length, { name: 'Titles' });
      cmds.push(new AddTrackCommand(created));
      textTrack = created;
    }

    const index = textTrack.clips.length + 1;
    const clip = createClip({
      trackId: textTrack.id,
      type: 'text',
      name: `Text ${index}`,
      source: {
        kind: 'text',
        text: createDefaultTextPayload({
          text: `Title #${index}`,
          fontSize: 56,
          color: '#ffffff',
          backgroundColor: 'rgba(15, 23, 42, 0.72)',
          backgroundPadding: 16,
          backgroundRadius: 14,
        }),
      },
      timelineStart: Math.max(0, currentTime),
      duration: 4,
      transform: { x: 0, y: 0 },
    });

    cmds.push(new AddClipCommand(clip));
    dispatch(cmds.length === 1 ? cmds[0] : new BatchCommand('Add text clip', cmds));
    selectClip(clip.id);
  };

  const handleStartRecording = async (mode: CaptureMode) => {
    setErrorMsg(null);
    try {
      const session = await startLocalRecording(mode);
      setRecording(session);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start recording.');
    }
  };

  const handleStopRecording = async () => {
    if (!recording) return;
    try {
      const file = await recording.stop();
      setRecording(null);
      await handleImportFiles([file]);
    } catch (err) {
      setRecording(null);
      setErrorMsg(err instanceof Error ? err.message : 'Failed to finalize recording.');
    }
  };

  const handleDeleteAsset = (asset: MediaAsset) => {
    dispatch(new RemoveMediaAssetCommand(asset.id, `Remove "${asset.name}"`));
    mediaRegistry.remove(asset.id);
    void deleteMediaBinary(asset.sourceRef);
    bumpMediaRevision();
  };

  return (
    <section
      aria-label="Media Pool"
      className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
          Media Pool ({assets.length})
        </h2>
        <button
          type="button"
          data-testid="add-text-clip-btn"
          onClick={handleAddTextLayer}
          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-700 transition hover:bg-amber-500/25 dark:text-amber-300"
        >
          <Type className="h-3.5 w-3.5" aria-hidden="true" />
          + Text
        </button>
      </div>

      {/* Drag & drop import zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            void handleImportFiles(e.dataTransfer.files);
          }
        }}
        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed p-3 text-center transition ${
          isDragging
            ? 'border-amber-500 bg-amber-500/10'
            : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-950/60 dark:hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          data-testid="media-file-input"
          accept="video/*,audio/*,image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              void handleImportFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <Upload className="h-5 w-5 text-amber-500" aria-hidden="true" />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="text-xs font-semibold text-slate-800 underline decoration-amber-500/50 underline-offset-2 hover:text-amber-600 dark:text-slate-100 dark:hover:text-amber-300"
        >
          {importingCount > 0 ? `Importing ${importingCount} file(s)…` : 'Import Video, Audio or Image'}
        </button>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Drop files here • Stored locally via OPFS
        </p>
      </div>

      {/* Local capture controls */}
      {recording ? (
        <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          <span className="flex items-center gap-2 font-semibold">
            <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
            Recording {recording.mode}…
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleStopRecording()}
              className="inline-flex items-center gap-1 rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
            >
              <Square className="h-3 w-3" aria-hidden="true" />
              Save
            </button>
            <button
              type="button"
              aria-label="Cancel recording"
              onClick={() => {
                recording.cancel();
                setRecording(null);
              }}
              className="rounded p-1 hover:bg-rose-500/20"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => void handleStartRecording('camera')}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Camera className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
            Cam
          </button>
          <button
            type="button"
            onClick={() => void handleStartRecording('audio')}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Mic className="h-3.5 w-3.5 text-cyan-500" aria-hidden="true" />
            Mic
          </button>
          <button
            type="button"
            onClick={() => void handleStartRecording('screen')}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Monitor className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
            Screen
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-700 dark:text-rose-300"
        >
          {errorMsg}
        </div>
      )}

      {/* Smart Semantic Media Search */}
      {allAssets.length > 0 && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="search"
            data-testid="smart-search-input"
            placeholder="Smart search (e.g. portrait, music, photo)…"
            value={smartQuery}
            onChange={(e) => void handleSmartSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
        </div>
      )}

      {/* Asset list */}
      <div className="flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
        {assets.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
            No imported media yet. Import a video, audio file, or photo above—or edit the demo
            clips on the timeline below.
          </p>
        ) : (
          assets.map((asset) => {
            const runtime = mediaRegistry.get(asset.id);
            const Icon =
              asset.kind === 'video' ? Film : asset.kind === 'audio' ? Music : ImageIcon;
            return (
              <div
                key={asset.id}
                data-testid="media-asset-card"
                className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/70"
              >
                {runtime?.thumbnailDataUrl ? (
                  <img
                    src={runtime.thumbnailDataUrl}
                    alt={asset.name}
                    className="h-11 w-16 shrink-0 rounded-lg bg-slate-900 object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded-lg bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {asset.name}
                  </div>
                  <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {asset.kind.toUpperCase()} • {asset.duration.toFixed(1)}s •{' '}
                    {formatBytes(asset.sizeBytes)}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    data-testid={`add-asset-${asset.id}`}
                    aria-label={`Add ${asset.name} to timeline`}
                    title="Add to timeline at playhead"
                    onClick={() => addAssetToTimeline(asset)}
                    className="rounded-lg bg-amber-500 p-1.5 text-slate-950 transition hover:bg-amber-400"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${asset.name}`}
                    onClick={() => handleDeleteAsset(asset)}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
