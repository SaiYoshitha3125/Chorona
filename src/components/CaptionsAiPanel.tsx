import { useMemo, useRef, useState } from 'react';
import {
  Captions,
  Mic2,
  UserCheck,
  Crop,
  Upload,
  Download,
  Sparkles,
  Play,
  FileText,
  Languages,
  Crosshair,
  ShieldCheck,
  Wand2,
  Scissors,
} from 'lucide-react';
import {
  CaptionStylePreset,
  buildDeleteTranscriptWordCommand,
  buildExciseRangesCommand,
  createCaptionClipsFromSegments,
  detectFillerWordRanges,
  detectSilentRanges,
  extractCaptionSegmentsFromProject,
  parseSrt,
  parseVtt,
  serializeSrt,
  serializeVtt,
} from '@/captions';
import {
  ReframeTargetAspect,
  TRANSLATION_PAIRS,
  TtsBackendMode,
  WhisperModelId,
  buildProjectFromScript,
  computeAutoReframeForClip,
  generateDubbedTrack,
  generateLocalTts,
  previewWithWebSpeech,
  transcribeAudioWithWhisper,
  translateCaptions,
} from '@/ai';
import {
  stabilizeVideoClip,
  trackSubjectInClip,
} from '@/vision';
import {
  AddClipCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  Command,
  UpdateCanvasCommand,
  UpdateClipCommand,
} from '@/commands';
import { triggerBlobDownload } from '@/export';
import { importMediaFile, mediaRegistry } from '@/media';
import { AspectRatioPreset, Clip, createClip, createId, createTrack } from '@/model';
import { useEditorStore } from '@/store/useEditorStore';

type AiSubTab = 'captions' | 'script' | 'tts' | 'vision';

export function CaptionsAiPanel() {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const dispatch = useEditorStore((s) => s.dispatch);
  const loadProject = useEditorStore((s) => s.loadProject);
  const selectClip = useEditorStore((s) => s.selectClip);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const [subTab, setSubTab] = useState<AiSubTab>('captions');
  const [whisperModel, setWhisperModel] = useState<WhisperModelId>('Xenova/whisper-tiny');
  const [language, setLanguage] = useState('auto');
  const [captionStyle, setCaptionStyle] = useState<CaptionStylePreset>('word-highlight');
  const [translationPair, setTranslationPair] = useState('en-es');

  // Script-to-video state
  const [scriptText, setScriptText] = useState(
    'Meet Chorona, a 100% free open-source video editor.\nEverything runs directly on your device with WebGL2 and WebCodecs.\nCreate, caption, and export with zero watermarks!',
  );
  const [scriptAspect, setScriptAspect] = useState<Exclude<AspectRatioPreset, 'custom'>>('9:16');
  const [scriptIncludeMusic, setScriptIncludeMusic] = useState(true);

  // TTS state
  const [ttsText, setTtsText] = useState(
    'Welcome to Chorona, your free and local-first video editor.',
  );
  const [ttsMode, setTtsMode] = useState<TtsBackendMode>('browser-speech');
  const [ttsRate, setTtsRate] = useState(1.0);
  const [ttsPitch, setTtsPitch] = useState(1.0);

  // Vision AI state
  const [reframeAspect, setReframeAspect] = useState<ReframeTargetAspect>('9:16');
  const [useMediaPipeReframe, setUseMediaPipeReframe] = useState(false);
  const [attachOverlayId, setAttachOverlayId] = useState<string>('');
  const [stabAutoCrop, setStabAutoCrop] = useState(1.0);

  const [busy, setBusy] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const subtitleInputRef = useRef<HTMLInputElement | null>(null);

  const selectedClip = useMemo<Clip | null>(() => {
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project.tracks, selectedClipId]);

  const attachableOverlays = useMemo(() => {
    const out: Clip[] = [];
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if ((clip.type === 'text' || clip.type === 'sticker') && clip.id !== selectedClipId) {
          out.push(clip);
        }
      }
    }
    return out;
  }, [project.tracks, selectedClipId]);

  const transcriptSegments = useMemo(
    () => extractCaptionSegmentsFromProject(project),
    [project],
  );

  const addCaptionSegmentsToTimeline = (
    segments: ReturnType<typeof parseSrt>,
    label: string,
  ) => {
    if (segments.length === 0) return;
    let textTrack = project.tracks.find((t) => t.type === 'text' && !t.locked);
    const cmds: Command[] = [];
    if (!textTrack) {
      textTrack = createTrack('text', project.tracks.length, { name: 'Captions' });
      cmds.push(new AddTrackCommand(textTrack));
    }
    const clips = createCaptionClipsFromSegments(segments, textTrack.id, captionStyle);
    for (const clip of clips) {
      cmds.push(new AddClipCommand(clip));
    }
    dispatch(new BatchCommand(label, cmds));
    if (clips[0]) selectClip(clips[0].id);
  };

  const handleImportSubtitleFile = async (file: File) => {
    const text = await file.text();
    const segments = file.name.toLowerCase().endsWith('.vtt')
      ? parseVtt(text)
      : parseSrt(text);
    if (segments.length === 0) {
      setProgressText('No valid subtitle cues found in file.');
      return;
    }
    addCaptionSegmentsToTimeline(segments, `Import ${segments.length} subtitles`);
    setProgressText(`Imported ${segments.length} captions with "${captionStyle}" style.`);
  };

  const handleExportSubtitles = (format: 'srt' | 'vtt') => {
    if (transcriptSegments.length === 0) {
      setProgressText('No captions on the timeline to export.');
      return;
    }
    const content =
      format === 'srt'
        ? serializeSrt(transcriptSegments)
        : serializeVtt(transcriptSegments);
    const blob = new Blob([content], {
      type: format === 'srt' ? 'application/x-subrip' : 'text/vtt',
    });
    triggerBlobDownload(blob, `chorona-captions.${format}`);
    setProgressText(`Exported ${transcriptSegments.length} captions as .${format}.`);
  };

  const handleRunWhisper = async () => {
    let audioClip: Clip | null = null;
    if (
      selectedClip?.source.kind === 'media' &&
      project.mediaAssets[selectedClip.source.assetId]?.hasAudio
    ) {
      audioClip = selectedClip;
    } else {
      for (const t of project.tracks) {
        const found = t.clips.find(
          (c) => c.source.kind === 'media' && project.mediaAssets[c.source.assetId]?.hasAudio,
        );
        if (found) {
          audioClip = found;
          break;
        }
      }
    }

    if (!audioClip || audioClip.source.kind !== 'media') {
      setProgressText('Add or select an audio/video clip with speech first.');
      return;
    }

    setBusy(true);
    setProgressText('Preparing audio for on-device Whisper…');
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API unavailable.');
      const ctx = new AudioCtx();
      try {
        const buf = await mediaRegistry.getAudioBuffer(audioClip.source.assetId, ctx);
        if (!buf) throw new Error('Could not decode clip audio.');
        const segments = await transcribeAudioWithWhisper(buf, audioClip.timelineStart, {
          modelId: whisperModel,
          language,
          onProgress: (ev) =>
            setProgressText(`${ev.status} (${Math.round(ev.progress * 100)}%)`),
        });
        addCaptionSegmentsToTimeline(segments, `Auto-caption (${segments.length} cues)`);
        setProgressText(`Generated ${segments.length} Whisper captions on-device.`);
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      setProgressText(
        err instanceof Error
          ? `Whisper note: ${err.message}`
          : 'Whisper model could not be loaded.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFillers = () => {
    const ranges = detectFillerWordRanges(transcriptSegments);
    if (ranges.length === 0) {
      setProgressText('No filler words ("um", "uh", "like", etc.) detected.');
      return;
    }
    const batch = buildExciseRangesCommand(project, ranges, `Remove ${ranges.length} filler words`);
    if (batch) dispatch(batch);
    setProgressText(`Excised ${ranges.length} filler word segment(s).`);
  };

  const handleRemoveSilences = async () => {
    let audioClip: Clip | null = null;
    for (const t of project.tracks) {
      const found = t.clips.find(
        (c) => c.source.kind === 'media' && project.mediaAssets[c.source.assetId]?.hasAudio,
      );
      if (found) {
        audioClip = found;
        break;
      }
    }
    if (!audioClip || audioClip.source.kind !== 'media') {
      setProgressText('Add an audio/video clip first to detect silences.');
      return;
    }

    setBusy(true);
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio unavailable.');
      const ctx = new AudioCtx();
      try {
        const buf = await mediaRegistry.getAudioBuffer(audioClip.source.assetId, ctx);
        if (!buf) throw new Error('Unable to decode audio.');
        const silences = detectSilentRanges(buf.getChannelData(0), buf.sampleRate, {
          thresholdDb: -36,
          minSilenceSec: 0.45,
          timelineOffsetSec: audioClip.timelineStart,
        });
        if (silences.length === 0) {
          setProgressText('No long silent gaps detected.');
          return;
        }
        const batch = buildExciseRangesCommand(
          project,
          silences,
          `Remove ${silences.length} silent gaps`,
        );
        if (batch) dispatch(batch);
        setProgressText(`Removed ${silences.length} silent gap(s) across timeline.`);
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Silence detection failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleTranslateAndDub = async (withDub: boolean) => {
    if (transcriptSegments.length === 0) {
      setProgressText('Add or import captions before translating.');
      return;
    }
    setBusy(true);
    setProgressText('Translating captions…');
    try {
      const res = await translateCaptions(transcriptSegments, translationPair, {
        useOnDeviceModel: false, // Instant offline translation tag unless user explicitly downloads Opus-MT
        onProgress: setProgressText,
      });

      const cmds: Command[] = res.segments.map(
        (seg) =>
          new UpdateClipCommand(
            seg.id,
            (c) =>
              c.source.kind === 'text'
                ? { ...c, source: { kind: 'text', text: { ...c.source.text, text: seg.text } } }
                : c,
            { label: 'Translate caption' },
          ),
      );

      if (withDub) {
        const dubbedItems = await generateDubbedTrack(res.segments, setProgressText);
        const dubTrack = createTrack('audio', project.tracks.length, {
          name: `Dub (${translationPair})`,
        });
        cmds.push(new AddTrackCommand(dubTrack));
        for (let i = 0; i < dubbedItems.length; i++) {
          const item = dubbedItems[i];
          const imported = await importMediaFile(item.file);
          await mediaRegistry.registerBlob(imported.asset, imported.blob, {
            waveformPeaks: imported.waveformPeaks,
          });
          cmds.push(new AddMediaAssetCommand(imported.asset));
          cmds.push(
            new AddClipCommand(
              createClip({
                trackId: dubTrack.id,
                type: 'audio',
                name: `Dub #${i + 1}`,
                source: { kind: 'media', assetId: imported.asset.id },
                timelineStart: item.start,
                inPoint: 0,
                outPoint: imported.asset.duration,
                duration: imported.asset.duration,
              }),
            ),
          );
        }
      }

      dispatch(
        new BatchCommand(
          withDub ? `Translate & Dub (${translationPair})` : `Translate (${translationPair})`,
          cmds,
        ),
      );
      bumpMediaRevision();
      setProgressText(
        res.note ??
          `${withDub ? 'Translated & dubbed' : 'Translated'} ${res.segments.length} caption(s).`,
      );
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleScriptToVideo = async () => {
    if (!scriptText.trim()) return;
    setBusy(true);
    setProgressText('Converting script into multi-track project…');
    try {
      const built = await buildProjectFromScript(scriptText, {
        aspectRatio: scriptAspect,
        includeMusic: scriptIncludeMusic,
        includeTts: true,
        existingAssets: project.mediaAssets,
        onProgress: setProgressText,
      });
      loadProject(built);
      bumpMediaRevision();
      setProgressText(`Created "${built.name}" with TTS, captions, transitions & music!`);
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Script-to-video failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateTts = async () => {
    if (!ttsText.trim()) return;
    setBusy(true);
    setProgressText('Synthesizing TTS voiceover…');
    try {
      const generated = await generateLocalTts(
        {
          text: ttsText,
          mode: ttsMode,
          rate: ttsRate,
          pitch: ttsPitch,
          onProgress: (status, p) => setProgressText(`${status} (${Math.round(p * 100)}%)`),
        },
        currentTime,
      );

      const imported = await importMediaFile(generated.audioFile);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        waveformPeaks: imported.waveformPeaks,
      });

      const state = useEditorStore.getState();
      const cmds: Command[] = [new AddMediaAssetCommand(imported.asset)];

      let audioTrack = state.project.tracks.find((t) => t.type === 'audio' && !t.locked);
      if (!audioTrack) {
        audioTrack = createTrack('audio', state.project.tracks.length, { name: 'Voiceover' });
        cmds.push(new AddTrackCommand(audioTrack));
      }
      const audioClip = createClip({
        trackId: audioTrack.id,
        type: 'audio',
        name: `TTS: ${ttsText.slice(0, 18)}…`,
        source: { kind: 'media', assetId: imported.asset.id },
        timelineStart: Math.max(0, currentTime),
        inPoint: 0,
        outPoint: imported.asset.duration,
        duration: imported.asset.duration,
      });
      cmds.push(new AddClipCommand(audioClip));

      let textTrack = state.project.tracks.find((t) => t.type === 'text' && !t.locked);
      if (!textTrack) {
        textTrack = createTrack('text', state.project.tracks.length + 1, { name: 'Captions' });
        cmds.push(new AddTrackCommand(textTrack));
      }
      const capClips = createCaptionClipsFromSegments(
        [generated.captionSegment],
        textTrack.id,
        captionStyle,
      );
      for (const cc of capClips) cmds.push(new AddClipCommand(cc));

      dispatch(new BatchCommand('Generate TTS voiceover & captions', cmds));
      selectClip(audioClip.id);
      bumpMediaRevision();
      setProgressText(
        `Added ${imported.asset.duration.toFixed(1)}s TTS voiceover (${generated.backendUsed}) + synced caption.`,
      );
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'TTS generation failed.');
    } finally {
      setBusy(false);
    }
  };

  const cutoutFx = selectedClip?.effects.find((e) => e.type === 'auto-cutout');

  const toggleAutoCutout = (enabled: boolean, mode: 'fast' | 'mediapipe' = 'fast') => {
    if (!selectedClip || selectedClip.source.kind !== 'media' || selectedClip.type === 'audio') {
      setProgressText('Select an image or video clip for Auto Cutout.');
      return;
    }
    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (clip) => {
          const others = clip.effects.filter((e) => e.type !== 'auto-cutout');
          if (!enabled) return { ...clip, effects: others };
          return {
            ...clip,
            effects: [
              ...others,
              {
                id: createId('fx'),
                type: 'auto-cutout',
                enabled: true,
                params: {
                  name: 'Auto Cutout',
                  mode,
                  sensitivity: 0.35,
                  temporalSmoothing: 0.65,
                },
              },
            ],
          };
        },
        { label: enabled ? `Enable Auto Cutout (${mode})` : 'Disable Auto Cutout' },
      ),
    );
    setProgressText(enabled ? `Auto Cutout enabled (${mode} mode).` : 'Auto Cutout disabled.');
  };

  const handleAutoReframe = async () => {
    if (!selectedClip || selectedClip.type === 'audio') {
      setProgressText('Select a video or image clip to Auto Reframe.');
      return;
    }
    setBusy(true);
    setProgressText(`Analyzing subject path for ${reframeAspect}…`);
    try {
      const asset =
        selectedClip.source.kind === 'media'
          ? project.mediaAssets[selectedClip.source.assetId]
          : undefined;
      const result = await computeAutoReframeForClip(selectedClip, asset, reframeAspect, {
        useMediaPipe: useMediaPipeReframe,
      });

      const cmds: Command[] = [
        new UpdateCanvasCommand({
          aspectRatio: result.targetAspect,
          width: result.canvasWidth,
          height: result.canvasHeight,
        }),
        new UpdateClipCommand(
          selectedClip.id,
          (clip) => ({
            ...clip,
            transform: {
              ...clip.transform,
              scaleX: result.coverScale,
              scaleY: result.coverScale,
              x: result.keyframesX[0]?.value ?? 0,
              y: result.keyframesY[0]?.value ?? 0,
            },
            keyframes: {
              ...clip.keyframes,
              'transform.x': result.keyframesX,
              'transform.y': result.keyframesY,
            },
          }),
          { label: `Auto Reframe ${reframeAspect}` },
        ),
      ];

      dispatch(new BatchCommand(`Auto Reframe "${selectedClip.name}" to ${reframeAspect}`, cmds));
      setProgressText(
        `Reframed to ${reframeAspect} (${result.samplesAnalyzed} tracked keyframes via ${result.detectorUsed}).`,
      );
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Auto Reframe failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleStabilizeClip = async () => {
    if (!selectedClip || selectedClip.type === 'audio') {
      setProgressText('Select a visual clip to stabilize.');
      return;
    }
    setBusy(true);
    setProgressText('Analyzing camera motion path…');
    try {
      const asset =
        selectedClip.source.kind === 'media'
          ? project.mediaAssets[selectedClip.source.assetId]
          : undefined;
      const res = await stabilizeVideoClip(selectedClip, asset, {
        autoCropLevel: stabAutoCrop,
      });
      dispatch(
        new UpdateClipCommand(
          selectedClip.id,
          (clip) => ({
            ...clip,
            transform: {
              ...clip.transform,
              scaleX: Number((clip.transform.scaleX * res.autoCropScale).toFixed(4)),
              scaleY: Number((clip.transform.scaleY * res.autoCropScale).toFixed(4)),
            },
            keyframes: {
              ...clip.keyframes,
              'transform.x': res.keyframesX,
              'transform.y': res.keyframesY,
            },
          }),
          { label: `Stabilize "${selectedClip.name}"` },
        ),
      );
      setProgressText(
        `Stabilized (${res.framesAnalyzed} frames, auto-crop ${Math.round(res.autoCropScale * 100)}%).`,
      );
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Stabilization failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleMotionTrackAttach = async () => {
    if (!selectedClip || selectedClip.type === 'audio') {
      setProgressText('Select a source visual clip to track.');
      return;
    }
    const targetOverlayId = attachOverlayId || attachableOverlays[0]?.id;
    if (!targetOverlayId) {
      setProgressText('Add a Text or Sticker clip to attach to the tracked subject.');
      return;
    }

    setBusy(true);
    setProgressText('Tracking subject via ZNCC patch matching…');
    try {
      const asset =
        selectedClip.source.kind === 'media'
          ? project.mediaAssets[selectedClip.source.assetId]
          : undefined;
      const tracked = await trackSubjectInClip(selectedClip, asset, 0.5, 0.45);
      dispatch(
        new UpdateClipCommand(
          targetOverlayId,
          (clip) => ({
            ...clip,
            keyframes: {
              ...clip.keyframes,
              'transform.x': tracked.keyframesX,
              'transform.y': tracked.keyframesY,
            },
          }),
          { label: 'Attach overlay to motion track' },
        ),
      );
      setProgressText(`Attached overlay with ${tracked.points.length} tracked keyframes.`);
    } catch (err) {
      setProgressText(err instanceof Error ? err.message : 'Motion tracking failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyAutoEnhance = () => {
    if (!selectedClip || selectedClip.type === 'audio') {
      setProgressText('Select a visual clip to Auto Enhance.');
      return;
    }
    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (clip) => ({
          ...clip,
          effects: [
            ...clip.effects.filter((e) => e.type !== 'color-adjust'),
            {
              id: createId('fx'),
              type: 'color-adjust',
              enabled: true,
              params: {
                name: 'Auto Enhance',
                exposure: 0.1,
                contrast: 1.12,
                saturation: 1.14,
                shadows: 0.08,
                highlights: -0.05,
                sharpen: 0.15,
              },
            },
          ],
        }),
        { label: `Auto Enhance "${selectedClip.name}"` },
      ),
    );
    setProgressText('Applied balanced Auto Enhance exposure & color grade.');
  };

  const handleApplySelfieEnhance = () => {
    if (!selectedClip || selectedClip.type === 'audio') {
      setProgressText('Select a visual clip for Selfie Enhance.');
      return;
    }
    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (clip) => ({
          ...clip,
          effects: [
            ...clip.effects.filter((e) => e.type !== 'soft-glow' && e.type !== 'color-adjust'),
            {
              id: createId('fx'),
              type: 'soft-glow',
              enabled: true,
              params: { intensity: 0.22, radius: 0.35 },
            },
            {
              id: createId('fx'),
              type: 'color-adjust',
              enabled: true,
              params: {
                name: 'Selfie Enhance',
                exposure: 0.12,
                brightness: 0.04,
                contrast: 1.05,
                saturation: 1.06,
                temperature: 0.08,
                shadows: 0.14,
              },
            },
          ],
        }),
        { label: `Selfie Enhance "${selectedClip.name}"` },
      ),
    );
    setProgressText('Applied Selfie Enhance (soft skin smoothing + warm portrait glow).');
  };

  return (
    <section
      aria-label="On-Device AI Tools & Captions"
      data-testid="ai-captions-panel"
      className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
    >
      {/* 4 Sub-tabs */}
      <div className="grid grid-cols-4 gap-1">
        {(
          [
            ['captions', 'Captions', Captions],
            ['script', 'Script', FileText],
            ['tts', 'TTS', Mic2],
            ['vision', 'Vision', Sparkles],
          ] as [AiSubTab, string, typeof Captions][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            data-testid={`ai-subtab-${id}`}
            onClick={() => setSubTab(id)}
            className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[10px] font-semibold transition ${
              subTab === id
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Icon className="h-3 w-3" />
            {label}
          </button>
        ))}
      </div>

      {progressText && (
        <div
          data-testid="ai-status-banner"
          className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200"
        >
          {progressText}
        </div>
      )}

      {/* CAPTIONS, TRANSCRIPT EDITING & TRANSLATION/DUBBING */}
      {subTab === 'captions' && (
        <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-1 text-xs">
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <select
              aria-label="Whisper model"
              value={whisperModel}
              onChange={(e) => setWhisperModel(e.target.value as WhisperModelId)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="Xenova/whisper-tiny">Whisper Tiny</option>
              <option value="Xenova/whisper-base">Whisper Base</option>
              <option value="Xenova/whisper-small">Whisper Small</option>
            </select>
            <select
              aria-label="Caption language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="auto">Auto Lang</option>
              <option value="en">English</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
              <option value="hi">Hindi</option>
              <option value="ja">Japanese</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-1">
            {(['classic', 'word-highlight', 'karaoke', 'pop'] as CaptionStylePreset[]).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCaptionStyle(st)}
                  className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize ${
                    captionStyle === st
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {st}
                </button>
              ),
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRunWhisper()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Auto-Caption (Whisper)
          </button>

          <div className="flex items-center gap-1">
            <input
              ref={subtitleInputRef}
              type="file"
              data-testid="subtitle-file-input"
              accept=".srt,.vtt,text/plain"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImportSubtitleFile(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => subtitleInputRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Upload className="h-3 w-3" /> Import SRT/VTT
            </button>
            <button
              type="button"
              data-testid="export-srt-btn"
              onClick={() => handleExportSubtitles('srt')}
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 px-2 py-1 text-[10px] hover:bg-slate-100 dark:border-slate-700"
            >
              <Download className="h-3 w-3" /> SRT
            </button>
            <button
              type="button"
              onClick={() => handleExportSubtitles('vtt')}
              className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 px-2 py-1 text-[10px] hover:bg-slate-100 dark:border-slate-700"
            >
              <Download className="h-3 w-3" /> VTT
            </button>
          </div>

          {/* Podcast / Transcript Cleanup */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="remove-fillers-btn"
              onClick={handleRemoveFillers}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1 text-[10px] font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <Scissors className="h-3 w-3 text-rose-500" /> Remove Fillers
            </button>
            <button
              type="button"
              data-testid="remove-silences-btn"
              disabled={busy}
              onClick={() => void handleRemoveSilences()}
              className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1 text-[10px] font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <Scissors className="h-3 w-3 text-amber-500" /> Cut Silences
            </button>
          </div>

          {/* Translation & Dubbing */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-600 dark:text-cyan-400">
              <Languages className="h-3 w-3" /> Translate &amp; Dub (Opus-MT + TTS)
            </span>
            <select
              aria-label="Translation language pair"
              value={translationPair}
              onChange={(e) => setTranslationPair(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] dark:border-slate-700 dark:bg-slate-950"
            >
              {TRANSLATION_PAIRS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                data-testid="translate-captions-btn"
                disabled={busy}
                onClick={() => void handleTranslateAndDub(false)}
                className="rounded bg-cyan-500/15 py-1 text-[10px] font-semibold text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
              >
                Translate Only
              </button>
              <button
                type="button"
                data-testid="translate-dub-btn"
                disabled={busy}
                onClick={() => void handleTranslateAndDub(true)}
                className="rounded bg-cyan-500 py-1 text-[10px] font-semibold text-slate-950 hover:bg-cyan-400"
              >
                Translate &amp; Dub
              </button>
            </div>
          </div>

          {/* Click-word-to-delete Podcast Transcript */}
          <div className="flex flex-col gap-1">
            {transcriptSegments.map((seg) => (
              <div
                key={seg.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-1.5 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div className="mb-1 flex items-center justify-between text-[10px]">
                  <button
                    type="button"
                    onClick={() => setCurrentTime(seg.start)}
                    className="rounded bg-slate-200 px-1 py-0.5 font-mono dark:bg-slate-800"
                  >
                    {seg.start.toFixed(1)}s
                  </button>
                  <span className="text-[9px] text-slate-400">Click word to cut</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {seg.words.map((w, idx) => (
                    <button
                      key={`${seg.id}-${idx}`}
                      type="button"
                      title={`Delete "${w.word}" (${w.start.toFixed(1)}s–${w.end.toFixed(1)}s)`}
                      onClick={() => {
                        const cmd = buildDeleteTranscriptWordCommand(
                          project,
                          seg.id,
                          idx,
                          w.start,
                          w.end,
                        );
                        if (cmd) dispatch(cmd);
                      }}
                      className="rounded bg-white px-1.5 py-0.5 text-[10px] transition hover:bg-rose-500/20 hover:text-rose-500 hover:line-through dark:bg-slate-900"
                    >
                      {w.word}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SCRIPT TO VIDEO SUB-TAB */}
      {subTab === 'script' && (
        <div className="flex flex-col gap-2 text-xs">
          <p className="text-[11px] text-slate-500">
            Paste a script (one scene per line/sentence). Chorona splits scenes, matches your
            footage, adds TTS narration, captions &amp; auto-ducked CC0 music.
          </p>
          <textarea
            data-testid="script-to-video-input"
            aria-label="Video script"
            rows={5}
            value={scriptText}
            onChange={(e) => setScriptText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex items-center gap-2">
            {(['9:16', '16:9', '1:1'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setScriptAspect(r)}
                className={`flex-1 rounded py-1 font-mono text-[11px] font-semibold ${
                  scriptAspect === r
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5 text-[11px]">
            <input
              type="checkbox"
              checked={scriptIncludeMusic}
              onChange={(e) => setScriptIncludeMusic(e.target.checked)}
              className="accent-amber-500"
            />
            Add auto-ducked CC0 background music
          </label>
          <button
            type="button"
            data-testid="generate-script-video-btn"
            disabled={busy}
            onClick={() => void handleScriptToVideo()}
            className="rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
          >
            Generate Video from Script
          </button>
        </div>
      )}

      {/* TEXT-TO-SPEECH SUB-TAB */}
      {subTab === 'tts' && (
        <div className="flex flex-col gap-2 text-xs">
          <textarea
            data-testid="tts-script-input"
            aria-label="Text-to-speech script"
            rows={3}
            value={ttsText}
            onChange={(e) => setTtsText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            aria-label="TTS Engine"
            value={ttsMode}
            onChange={(e) => setTtsMode(e.target.value as TtsBackendMode)}
            className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="browser-speech">Web Speech API + Local WAV (Instant)</option>
            <option value="local-synth-wav">Offline Local WAV Voiceover</option>
            <option value="local-onnx">ONNX Neural TTS (Cached offline)</option>
          </select>
          <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-500">
            <label className="flex flex-col gap-0.5">
              <span>Speed ({ttsRate.toFixed(1)}×)</span>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.1}
                value={ttsRate}
                onChange={(e) => setTtsRate(Number(e.target.value))}
                className="accent-amber-500"
              />
            </label>
            <label className="flex flex-col gap-0.5">
              <span>Pitch ({ttsPitch.toFixed(1)})</span>
              <input
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={ttsPitch}
                onChange={(e) => setTtsPitch(Number(e.target.value))}
                className="accent-amber-500"
              />
            </label>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => previewWithWebSpeech(ttsText, { rate: ttsRate, pitch: ttsPitch })}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Play className="h-3.5 w-3.5" /> Speak
            </button>
            <button
              type="button"
              data-testid="generate-tts-btn"
              disabled={busy}
              onClick={() => void handleGenerateTts()}
              className="flex-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              Generate Voiceover + Caption
            </button>
          </div>
        </div>
      )}

      {/* VISION AI: CUTOUT, REFRAME, STABILIZE, MOTION TRACK, AUTO ENHANCE */}
      {subTab === 'vision' && (
        <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-1 text-xs">
          {/* Auto Cutout */}
          <div className="flex items-center justify-between rounded-xl border border-slate-200 px-2.5 py-2 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 font-semibold">
              <UserCheck className="h-3.5 w-3.5 text-emerald-500" /> Auto Cutout
            </span>
            <input
              type="checkbox"
              data-testid="auto-cutout-toggle"
              checked={Boolean(cutoutFx?.enabled)}
              onChange={(e) => toggleAutoCutout(e.target.checked, 'fast')}
              className="accent-emerald-500"
            />
          </div>

          {/* Auto Reframe */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 font-semibold">
              <Crop className="h-3.5 w-3.5 text-cyan-500" /> Auto Reframe
            </span>
            <div className="flex gap-1">
              {(['9:16', '1:1', '16:9'] as ReframeTargetAspect[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => setReframeAspect(ratio)}
                  className={`flex-1 rounded py-0.5 font-mono text-[10px] font-semibold ${
                    reframeAspect === ratio
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[10px] text-slate-500">
              <input
                type="checkbox"
                checked={useMediaPipeReframe}
                onChange={(e) => setUseMediaPipeReframe(e.target.checked)}
                className="accent-cyan-500"
              />
              MediaPipe Face Detector
            </label>
            <button
              type="button"
              data-testid="run-auto-reframe-btn"
              disabled={busy}
              onClick={() => void handleAutoReframe()}
              className="rounded-lg bg-cyan-500 py-1 text-[11px] font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
            >
              Auto Reframe to {reframeAspect}
            </button>
          </div>

          {/* Video Stabilization */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 font-semibold">
                <ShieldCheck className="h-3.5 w-3.5 text-amber-500" /> Stabilize Camera
              </span>
              <span className="font-mono text-[10px] text-slate-500">
                Crop {Math.round(stabAutoCrop * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.1}
              value={stabAutoCrop}
              onChange={(e) => setStabAutoCrop(Number(e.target.value))}
              className="accent-amber-500"
            />
            <button
              type="button"
              data-testid="stabilize-clip-btn"
              disabled={busy}
              onClick={() => void handleStabilizeClip()}
              className="rounded-lg bg-amber-500/15 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
            >
              Stabilize Selected Clip
            </button>
          </div>

          {/* Motion Tracking */}
          <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2 dark:border-slate-800">
            <span className="inline-flex items-center gap-1 font-semibold">
              <Crosshair className="h-3.5 w-3.5 text-violet-400" /> Motion Track &amp; Attach
            </span>
            <select
              aria-label="Overlay clip to attach"
              value={attachOverlayId}
              onChange={(e) => setAttachOverlayId(e.target.value)}
              className="rounded border border-slate-300 bg-white px-1.5 py-1 text-[10px] dark:border-slate-700 dark:bg-slate-950"
            >
              {attachableOverlays.length === 0 ? (
                <option value="">No text/sticker overlay available</option>
              ) : (
                attachableOverlays.map((ov) => (
                  <option key={ov.id} value={ov.id}>
                    Attach: {ov.name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              data-testid="motion-track-btn"
              disabled={busy || attachableOverlays.length === 0}
              onClick={() => void handleMotionTrackAttach()}
              className="rounded-lg bg-violet-500/20 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-500/30 disabled:opacity-40 dark:text-violet-300"
            >
              Track Subject &amp; Attach
            </button>
          </div>

          {/* Auto Enhance & Selfie Enhance */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="auto-enhance-btn"
              onClick={handleApplyAutoEnhance}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/10 py-1.5 text-[10px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
            >
              <Wand2 className="h-3 w-3" /> Auto Enhance
            </button>
            <button
              type="button"
              data-testid="selfie-enhance-btn"
              onClick={handleApplySelfieEnhance}
              className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/10 py-1.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300"
            >
              <Sparkles className="h-3 w-3" /> Selfie Enhance
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
