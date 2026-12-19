import { useMemo, useState } from 'react';
import {
  Music,
  Search,
  Plus,
  Activity,
  Scissors,
  Volume2,
  AudioWaveform,
  Flag,
} from 'lucide-react';
import {
  AUDIO_LIBRARY_CATEGORIES,
  STARTER_AUDIO_LIBRARY,
  StarterAudioItem,
  synthesizeStarterAudioFile,
} from '@/catalog';
import {
  BeatDetectionResult,
  computeAutoDuckingKeyframes,
  detectBeatsInWorker,
  encodePcmToWavBlob,
} from '@/audio';
import {
  AddClipCommand,
  AddMarkerCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  Command,
  SplitClipCommand,
  UpdateClipCommand,
} from '@/commands';
import { importMediaFile, mediaRegistry } from '@/media';
import { Clip, createClip, createId, createTrack } from '@/model';
import { useEditorStore } from '@/store/useEditorStore';

export function AudioSuitePanel() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const dispatch = useEditorStore((s) => s.dispatch);
  const selectClip = useEditorStore((s) => s.selectClip);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const [category, setCategory] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [beatResult, setBeatResult] = useState<{
    clipId: string;
    clipStart: number;
    result: BeatDetectionResult;
  } | null>(null);

  const selectedClip = useMemo<Clip | null>(() => {
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project.tracks, selectedClipId]);

  const audioClips = useMemo(() => {
    const out: Clip[] = [];
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (clip.source.kind === 'media') {
          const asset = project.mediaAssets[clip.source.assetId];
          if (asset?.hasAudio) out.push(clip);
        }
      }
    }
    return out;
  }, [project.tracks, project.mediaAssets]);

  const filteredLibrary = useMemo(() => {
    const q = search.trim().toLowerCase();
    return STARTER_AUDIO_LIBRARY.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [category, search]);

  const handleAddStarterAudio = async (item: StarterAudioItem) => {
    setBusyId(item.id);
    setStatusMsg(null);
    try {
      const file = synthesizeStarterAudioFile(item);
      const imported = await importMediaFile(file);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        waveformPeaks: imported.waveformPeaks,
      });

      const state = useEditorStore.getState();
      let audioTrack = state.project.tracks.find((t) => t.type === 'audio' && !t.locked);
      const cmds: Command[] = [new AddMediaAssetCommand(imported.asset)];
      if (!audioTrack) {
        audioTrack = createTrack('audio', state.project.tracks.length, { name: 'Music & SFX' });
        cmds.push(new AddTrackCommand(audioTrack));
      }

      const clip = createClip({
        trackId: audioTrack.id,
        type: 'audio',
        name: item.name,
        source: { kind: 'media', assetId: imported.asset.id },
        timelineStart: Math.max(0, currentTime),
        inPoint: 0,
        outPoint: imported.asset.duration,
        duration: imported.asset.duration,
      });
      cmds.push(new AddClipCommand(clip));
      dispatch(new BatchCommand(`Add CC0 audio "${item.name}"`, cmds));
      selectClip(clip.id);
      bumpMediaRevision();
      setStatusMsg(`Added "${item.name}" (${imported.asset.duration.toFixed(1)}s)`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to synthesize audio.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDetectBeats = async () => {
    const targetClip =
      (selectedClip?.source.kind === 'media' &&
      project.mediaAssets[selectedClip.source.assetId]?.hasAudio
        ? selectedClip
        : audioClips[0]) ?? null;

    if (!targetClip || targetClip.source.kind !== 'media') {
      setStatusMsg('Add or select an audio clip first to detect beats.');
      return;
    }

    setBusyId('beats');
    setStatusMsg('Detecting beats in Web Worker…');
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API unavailable.');
      const ctx = new AudioCtx();
      try {
        const buffer = await mediaRegistry.getAudioBuffer(targetClip.source.assetId, ctx);
        if (!buffer) throw new Error('Unable to decode audio track.');
        const res = await detectBeatsInWorker(buffer.getChannelData(0), buffer.sampleRate);
        setBeatResult({
          clipId: targetClip.id,
          clipStart: targetClip.timelineStart,
          result: res,
        });
        setStatusMsg(
          `Detected ${res.beats.length} beats${res.bpm > 0 ? ` (~${res.bpm} BPM)` : ''}.`,
        );
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Beat detection failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyBeatMarkers = () => {
    if (!beatResult || beatResult.result.beats.length === 0) return;
    const cmds = beatResult.result.beats.slice(0, 64).map(
      (beatSec, idx) =>
        new AddMarkerCommand({
          id: createId('mrk'),
          time: Number((beatResult.clipStart + beatSec).toFixed(3)),
          label: `B${idx + 1}`,
          color: '#f59e0b',
        }),
    );
    dispatch(new BatchCommand(`Add ${cmds.length} beat markers`, cmds));
    setStatusMsg(`Added ${cmds.length} beat markers to timeline.`);
  };

  const handleCutToBeat = () => {
    if (!beatResult || beatResult.result.beats.length === 0) return;
    // Find selected visual clip (or first video/sticker clip) to cut along beats
    let target: Clip | null =
      selectedClip && selectedClip.type !== 'audio' ? selectedClip : null;
    if (!target) {
      for (const t of project.tracks) {
        const found = t.clips.find((c) => c.type !== 'audio');
        if (found) {
          target = found;
          break;
        }
      }
    }
    if (!target) {
      setStatusMsg('Select a visual clip to cut to the beat.');
      return;
    }

    const cutTimes = beatResult.result.beats
      .map((b) => beatResult.clipStart + b)
      .filter((t) => t > target!.timelineStart + 0.15 && t < target!.timelineStart + target!.duration - 0.15)
      .slice(0, 32);

    if (cutTimes.length === 0) {
      setStatusMsg('No detected beats fall inside the selected clip.');
      return;
    }

    // Split sequentially from earliest beat to latest, tracking each newly created right-half ID
    const cmds: Command[] = [];
    let currentTargetId = target.id;
    for (const cutTime of cutTimes) {
      const nextRightId = createId('clp');
      cmds.push(new SplitClipCommand(currentTargetId, cutTime, nextRightId));
      currentTargetId = nextRightId;
    }

    dispatch(new BatchCommand(`Cut "${target.name}" to ${cutTimes.length} beats`, cmds));
    setStatusMsg(`Cut "${target.name}" into ${cutTimes.length + 1} beat-synced segments.`);
  };

  const handleExtractAudioFromVideo = async () => {
    if (!selectedClip || selectedClip.source.kind !== 'media' || selectedClip.type !== 'video') {
      setStatusMsg('Select a video clip on the timeline to extract its audio.');
      return;
    }

    setBusyId('extract');
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API unavailable.');
      const ctx = new AudioCtx();
      try {
        const buf = await mediaRegistry.getAudioBuffer(selectedClip.source.assetId, ctx);
        if (!buf) throw new Error('This video clip has no decodable audio stream.');
        const channels: Float32Array[] = [];
        for (let ch = 0; ch < Math.min(2, buf.numberOfChannels); ch++) {
          channels.push(buf.getChannelData(ch));
        }
        const wavBlob = encodePcmToWavBlob(channels, buf.sampleRate);
        const wavFile = new File([wavBlob], `${selectedClip.name}-audio.wav`, {
          type: 'audio/wav',
        });
        const imported = await importMediaFile(wavFile);
        await mediaRegistry.registerBlob(imported.asset, imported.blob, {
          waveformPeaks: imported.waveformPeaks,
        });

        let audioTrack = project.tracks.find((t) => t.type === 'audio' && !t.locked);
        const cmds: Command[] = [new AddMediaAssetCommand(imported.asset)];
        if (!audioTrack) {
          audioTrack = createTrack('audio', project.tracks.length, { name: 'Extracted Audio' });
          cmds.push(new AddTrackCommand(audioTrack));
        }
        const extractedClip = createClip({
          trackId: audioTrack.id,
          type: 'audio',
          name: `${selectedClip.name} (Audio)`,
          source: { kind: 'media', assetId: imported.asset.id },
          timelineStart: selectedClip.timelineStart,
          inPoint: selectedClip.inPoint,
          outPoint: Math.min(imported.asset.duration, selectedClip.outPoint),
          duration: selectedClip.duration,
        });
        cmds.push(new AddClipCommand(extractedClip));
        cmds.push(
          new UpdateClipCommand(
            selectedClip.id,
            (c) => ({ ...c, volume: { ...c.volume, muted: true } }),
            { label: 'Mute original video clip' },
          ),
        );
        dispatch(new BatchCommand(`Extract audio from "${selectedClip.name}"`, cmds));
        selectClip(extractedClip.id);
        bumpMediaRevision();
        setStatusMsg('Extracted WAV audio onto Audio track and muted source video.');
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Audio extraction failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAutoDuckSelected = () => {
    if (!selectedClip || selectedClip.type !== 'audio') {
      setStatusMsg('Select a background music audio clip to apply Auto Ducking.');
      return;
    }

    // Collect all other audible clips (e.g. voiceovers / dialogue) as speech intervals
    const speechWindows = audioClips
      .filter((c) => c.id !== selectedClip.id)
      .map((c) => ({ start: c.timelineStart, end: c.timelineStart + c.duration }));

    if (speechWindows.length === 0) {
      setStatusMsg('Add a second voiceover/audio clip first so ducking knows where to dip.');
      return;
    }

    const kfs = computeAutoDuckingKeyframes(
      speechWindows,
      selectedClip.timelineStart,
      selectedClip.duration,
      { baseGain: selectedClip.volume.gain, duckGain: 0.25 },
    );
    if (kfs.length === 0) {
      setStatusMsg('No overlapping voiceover clips found over this music clip.');
      return;
    }

    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (c) => ({
          ...c,
          keyframes: { ...c.keyframes, 'volume.gain': kfs },
        }),
        { label: `Auto-duck "${selectedClip.name}"` },
      ),
    );
    setStatusMsg(`Generated ${kfs.length} smooth ducking volume keyframes.`);
  };

  return (
    <section
      aria-label="Audio Suite & CC0 Library"
      data-testid="audio-suite-panel"
      className="flex flex-1 flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
    >
      {/* Beat Sync & Audio Utility Actions */}
      <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/70">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
          <span className="inline-flex items-center gap-1">
            <Activity className="h-3.5 w-3.5 text-amber-500" />
            Beat Sync &amp; Audio Tools
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="detect-beats-btn"
            disabled={busyId !== null}
            onClick={() => void handleDetectBeats()}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500 px-2 py-1.5 text-[11px] font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <AudioWaveform className="h-3.5 w-3.5" />
            Detect Beats
          </button>

          <button
            type="button"
            data-testid="auto-duck-btn"
            onClick={handleAutoDuckSelected}
            className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Volume2 className="h-3.5 w-3.5 text-emerald-500" />
            Auto Duck
          </button>

          <button
            type="button"
            onClick={() => void handleExtractAudioFromVideo()}
            disabled={busyId !== null}
            className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Music className="h-3.5 w-3.5 text-cyan-500" />
            Extract Audio from Selected Video
          </button>
        </div>

        {beatResult && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="font-mono text-[10px] text-amber-600 dark:text-amber-300">
              {beatResult.result.beats.length} beats • {beatResult.result.bpm} BPM
            </span>
            <button
              type="button"
              data-testid="add-beat-markers-btn"
              onClick={handleApplyBeatMarkers}
              className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
            >
              <Flag className="h-3 w-3" />
              Markers
            </button>
            <button
              type="button"
              data-testid="cut-to-beat-btn"
              onClick={handleCutToBeat}
              className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-700 hover:bg-amber-500/30 dark:text-amber-300"
            >
              <Scissors className="h-3 w-3" />
              Cut to Beat
            </button>
          </div>
        )}
      </div>

      {statusMsg && (
        <div
          data-testid="audio-suite-status"
          className="rounded-lg bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-800 dark:text-cyan-200"
        >
          {statusMsg}
        </div>
      )}

      {/* CC0 Starter Audio Library */}
      <div className="flex items-center justify-between text-xs">
        <h2 className="font-semibold text-slate-700 dark:text-slate-200">
          CC0 Audio &amp; SFX ({STARTER_AUDIO_LIBRARY.length})
        </h2>
        <span className="text-[10px] text-emerald-600 dark:text-emerald-400">Offline CC0</span>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
        <input
          type="search"
          placeholder="Search music & SFX…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
        />
      </div>

      <div className="flex flex-wrap gap-1">
        {['All', ...AUDIO_LIBRARY_CATEGORIES].map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              category === cat
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="flex max-h-[210px] flex-col gap-1.5 overflow-y-auto pr-1">
        {filteredLibrary.map((item) => (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950/70"
          >
            <div className="min-w-0">
              <div className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                {item.name}
              </div>
              <div className="truncate text-[10px] text-slate-500">
                {item.category} • {item.durationSec}s{item.bpm ? ` • ${item.bpm} BPM` : ''}
              </div>
            </div>
            <button
              type="button"
              data-testid={`add-cc0-${item.id}`}
              disabled={busyId !== null}
              onClick={() => void handleAddStarterAudio(item)}
              aria-label={`Add ${item.name} to timeline`}
              className="shrink-0 rounded-lg bg-emerald-500 p-1.5 text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
