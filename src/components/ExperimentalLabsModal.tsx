import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  FlaskConical,
  KeyRound,
  Mic,
  Play,
  ShieldAlert,
  Sparkles,
  Square,
  Upload,
  UserCircle2,
  X,
} from 'lucide-react';
import {
  AddClipCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  Command,
} from '@/commands';
import { createCaptionClipsFromSegments } from '@/captions';
import {
  AvatarRigConfig,
  ClonedVoiceProfile,
  DEFAULT_AVATAR_RIG,
  GenerativeMediaKind,
  LipSyncFramePose,
  VoiceCloneConsent,
  defaultByokRegistry,
  extractLipSyncTimeline,
  extractVoiceProfileFromPcm,
  renderLipSyncAvatarFrame,
  synthesizeClonedVoiceWav,
} from '@/experimental';
import { computeFitScale, importMediaFile, mediaRegistry } from '@/media';
import { Keyframe, createClip, createId, createTrack } from '@/model';
import { useEditorStore } from '@/store/useEditorStore';

interface ExperimentalLabsModalProps {
  open: boolean;
  onClose: () => void;
}

type LabsTab = 'voice' | 'avatar' | 'byok';

function buildLocalReferencePcm(sampleRate = 22_050, f0 = 168): Float32Array {
  const len = sampleRate * 1.2;
  const pcm = new Float32Array(Math.floor(len));
  for (let i = 0; i < pcm.length; i++) {
    const t = i / sampleRate;
    pcm[i] =
      Math.sin(2 * Math.PI * f0 * t) * 0.45 +
      Math.sin(2 * Math.PI * f0 * 3 * t) * 0.25 +
      Math.sin(2 * Math.PI * f0 * 8 * t) * 0.14;
  }
  return pcm;
}

export function ExperimentalLabsModal({ open, onClose }: ExperimentalLabsModalProps) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const dispatch = useEditorStore((s) => s.dispatch);
  const bumpMediaRevision = useEditorStore((s) => s.bumpMediaRevision);

  const [tab, setTab] = useState<LabsTab>('voice');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 1. Voice Cloning state (consent strictly required)
  const [hasConsent, setHasConsent] = useState(false);
  const [speakerName, setSpeakerName] = useState('');
  const [voiceProfile, setVoiceProfile] = useState<ClonedVoiceProfile | null>(null);
  const [cloneScript, setCloneScript] = useState(
    'Hello from Chorona experimental on-device voice synthesis!',
  );
  const [lastSynthPcm, setLastSynthPcm] = useState<{ pcm: Float32Array; sampleRate: number } | null>(
    null,
  );
  const voiceFileInputRef = useRef<HTMLInputElement | null>(null);

  // 2. 2D Lip-Synced Avatar state
  const [avatarRig, setAvatarRig] = useState<AvatarRigConfig>(DEFAULT_AVATAR_RIG);
  const [avatarImage, setAvatarImage] = useState<HTMLImageElement | null>(null);
  const [avatarPoses, setAvatarPoses] = useState<LipSyncFramePose[]>(() =>
    extractLipSyncTimeline(buildLocalReferencePcm(), 22_050, 24),
  );
  const [avatarPlaying, setAvatarPlaying] = useState(false);
  const [avatarFrameIdx, setAvatarFrameIdx] = useState(0);
  const avatarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // 3. BYOK Generative Plugin state (strictly disabled by default)
  const [byokRev, setByokRev] = useState(0);
  const [selectedPluginId, setSelectedPluginId] = useState<string>('byok-openai-image');
  const [byokKind, setByokKind] = useState<GenerativeMediaKind>('image');
  const [byokPrompt, setByokPrompt] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Draw current avatar frame whenever rig, image, or frame index updates
  useEffect(() => {
    if (!open || tab !== 'avatar') return;
    const canvas = avatarCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pose = avatarPoses[avatarFrameIdx % Math.max(1, avatarPoses.length)] ?? {
      timeSec: 0,
      jawOpen: 0,
      mouthWidth: 0.5,
      viseme: 'closed' as const,
      blink: 0,
      headTiltDeg: 0,
      headBobNorm: 0,
    };
    renderLipSyncAvatarFrame(ctx, avatarImage, canvas.width, canvas.height, pose, avatarRig);
  }, [open, tab, avatarImage, avatarRig, avatarPoses, avatarFrameIdx]);

  // Avatar animation loop when previewing live lip-sync
  useEffect(() => {
    if (!avatarPlaying || !open || tab !== 'avatar') return;
    const timer = setInterval(() => {
      setAvatarFrameIdx((idx) => (idx + 1) % Math.max(1, avatarPoses.length));
    }, 42);
    return () => clearInterval(timer);
  }, [avatarPlaying, open, tab, avatarPoses.length]);

  if (!open) return null;

  const currentConsent = (): VoiceCloneConsent => ({
    hasExplicitConsent: hasConsent,
    speakerName: speakerName.trim(),
    consentedAt: new Date().toISOString(),
    statement: 'I confirm I am the voice owner or have explicit written permission to clone this voice.',
  });

  const handleAnalyzeReferenceAudio = async (file?: File) => {
    setStatusMessage(null);
    try {
      let pcm: Float32Array;
      let sampleRate = 22_050;
      if (file && typeof window !== 'undefined' && window.AudioContext) {
        const ctx = new window.AudioContext();
        try {
          const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
          pcm = decoded.getChannelData(0);
          sampleRate = decoded.sampleRate;
        } finally {
          await ctx.close().catch(() => {});
        }
      } else {
        pcm = buildLocalReferencePcm(22_050, 168);
      }
      const profile = extractVoiceProfileFromPcm(pcm, sampleRate, currentConsent());
      setVoiceProfile(profile);
      setStatusMessage(
        `Extracted local voice profile for "${profile.speakerName}" (F0 ${profile.f0Hz} Hz, Formants ${profile.formantsHz.join('/')} Hz).`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Voice analysis failed.');
    }
  };

  const handleSynthesizeClonedVoice = async () => {
    if (!voiceProfile) {
      setStatusMessage('Analyze a reference voice sample with explicit consent first.');
      return;
    }
    setBusy(true);
    setStatusMessage(null);
    try {
      const synth = synthesizeClonedVoiceWav(voiceProfile, cloneScript, currentTime);
      setLastSynthPcm({ pcm: synth.pcm, sampleRate: synth.sampleRate });
      setAvatarPoses(extractLipSyncTimeline(synth.pcm, synth.sampleRate, 24));

      const imported = await importMediaFile(synth.audioFile);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        waveformPeaks: imported.waveformPeaks,
      });

      const cmds: Command[] = [new AddMediaAssetCommand(imported.asset)];
      let audioTrack = project.tracks.find((t) => t.type === 'audio' && !t.locked);
      if (!audioTrack) {
        audioTrack = createTrack('audio', project.tracks.length, { name: 'Cloned Voice' });
        cmds.push(new AddTrackCommand(audioTrack));
      }
      cmds.push(
        new AddClipCommand(
          createClip({
            trackId: audioTrack.id,
            type: 'audio',
            name: `Clone: ${voiceProfile.speakerName}`,
            source: { kind: 'media', assetId: imported.asset.id },
            timelineStart: currentTime,
            inPoint: 0,
            outPoint: imported.asset.duration,
            duration: imported.asset.duration,
          }),
        ),
      );

      let textTrack = project.tracks.find((t) => t.type === 'text' && !t.locked);
      if (!textTrack) {
        textTrack = createTrack('text', project.tracks.length + 1, { name: 'Voice Captions' });
        cmds.push(new AddTrackCommand(textTrack));
      }
      const capClips = createCaptionClipsFromSegments(
        [synth.captionSegment],
        textTrack.id,
        'word-highlight',
      );
      for (const c of capClips) cmds.push(new AddClipCommand(c));

      dispatch(new BatchCommand(`Synthesize cloned voice (${voiceProfile.speakerName})`, cmds));
      bumpMediaRevision();
      setStatusMessage(
        `Added ${synth.durationSec.toFixed(2)}s cloned voice WAV + captions to timeline (and synced to Avatar tab).`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Cloned synthesis failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoadAvatarImage = (file: File) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setAvatarImage(img);
      URL.revokeObjectURL(url);
      setStatusMessage(`Loaded avatar portrait "${file.name}".`);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setStatusMessage('Could not decode portrait image.');
    };
    img.src = url;
  };

  const handleAddAvatarToTimeline = async () => {
    setBusy(true);
    setStatusMessage(null);
    try {
      const offscreen = document.createElement('canvas');
      offscreen.width = 512;
      offscreen.height = 512;
      const ctx = offscreen.getContext('2d');
      const peakPose =
        avatarPoses.find((p) => p.jawOpen > 0.25) ??
        avatarPoses[0] ?? {
          timeSec: 0,
          jawOpen: 0.35,
          mouthWidth: 0.65,
          viseme: 'aa' as const,
          blink: 0,
          headTiltDeg: 0,
          headBobNorm: 0,
        };
      if (ctx) {
        renderLipSyncAvatarFrame(ctx, avatarImage, 512, 512, peakPose, avatarRig);
      }

      const blob = await new Promise<Blob>((resolve) => {
        if (typeof offscreen.toBlob === 'function') {
          offscreen.toBlob((b) => {
            resolve(b ?? new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
          }, 'image/png');
        } else {
          resolve(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
        }
      });

      const file = new File([blob], `chorona_avatar_${Date.now()}.png`, { type: 'image/png' });
      const imported = await importMediaFile(file);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        thumbnailDataUrl: imported.thumbnailDataUrl,
      });

      const duration = Math.max(2, avatarPoses.length / 24);
      const step = Math.max(1, Math.floor(avatarPoses.length / 18));
      const rotKeyframes: Keyframe[] = [];
      const yKeyframes: Keyframe[] = [];
      for (let i = 0; i < avatarPoses.length; i += step) {
        const p = avatarPoses[i];
        rotKeyframes.push({
          id: createId('kf'),
          time: p.timeSec,
          value: p.headTiltDeg,
          easing: 'ease-in-out',
        });
        yKeyframes.push({
          id: createId('kf'),
          time: p.timeSec,
          value: Number((p.headBobNorm - p.jawOpen * 0.015).toFixed(4)),
          easing: 'ease-in-out',
        });
      }

      const cmds: Command[] = [new AddMediaAssetCommand(imported.asset)];
      let overlayTrack = project.tracks.find((t) => t.type === 'overlay' && !t.locked);
      if (!overlayTrack) {
        overlayTrack = createTrack('overlay', project.tracks.length, { name: '2D Avatar' });
        cmds.push(new AddTrackCommand(overlayTrack));
      }
      const fit =
        computeFitScale(512, 512, project.canvas.width, project.canvas.height) * 0.55;
      cmds.push(
        new AddClipCommand(
          createClip({
            trackId: overlayTrack.id,
            type: 'image',
            name: '2D Lip-Sync Avatar',
            source: { kind: 'media', assetId: imported.asset.id },
            timelineStart: currentTime,
            inPoint: 0,
            outPoint: duration,
            duration,
            transform: { x: 0.25, y: 0.1, scaleX: fit, scaleY: fit },
            keyframes: {
              'transform.rotation': rotKeyframes,
              'transform.y': yKeyframes,
            },
          }),
        ),
      );

      dispatch(new BatchCommand('Add 2D lip-synced avatar to timeline', cmds));
      bumpMediaRevision();
      setStatusMessage(
        `Added 2D Lip-Synced Avatar (${rotKeyframes.length} motion keyframes driven by ${lastSynthPcm ? 'cloned voice' : 'audio envelope'}) to timeline.`,
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Avatar export failed.');
    } finally {
      setBusy(false);
    }
  };

  const plugins = defaultByokRegistry.listPlugins();
  void byokRev;
  const activePluginEntry =
    plugins.find((p) => p.plugin.id === selectedPluginId) ?? plugins[0];

  const handleRunByokPlugin = async () => {
    if (!activePluginEntry) return;
    setBusy(true);
    setStatusMessage(null);
    try {
      const res = await defaultByokRegistry.runGeneration(activePluginEntry.plugin.id, {
        kind: byokKind,
        prompt: byokPrompt,
        aspectRatio: '16:9',
        durationSec: 4,
      });
      const file = new File([res.blob], res.filename, { type: res.mimeType });
      const imported = await importMediaFile(file);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        thumbnailDataUrl: imported.thumbnailDataUrl,
      });
      dispatch(new AddMediaAssetCommand(imported.asset));
      bumpMediaRevision();
      setStatusMessage(`Generated "${res.filename}" via your BYOK plugin and added to Media Pool.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'BYOK generation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="labs-modal-title"
      data-testid="experimental-labs-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col gap-3.5 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-violet-500" aria-hidden="true" />
            <h2 id="labs-modal-title" className="text-base font-bold">
              Experimental Labs (Phase 6)
            </h2>
            <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-300">
              100% Opt-In
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close experimental labs"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* 3 Experimental Tabs */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-950">
          {(
            [
              { id: 'voice', label: 'Voice Cloning', icon: Mic },
              { id: 'avatar', label: '2D Lip-Sync Avatar', icon: UserCircle2 },
              { id: 'byok', label: 'BYOK AI Plugins', icon: KeyRound },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`labs-tab-${id}`}
              onClick={() => {
                setTab(id);
                setStatusMessage(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
                tab === id
                  ? 'bg-violet-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            data-testid="labs-status-msg"
            className="rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs text-violet-800 dark:text-violet-200"
          >
            {statusMessage}
          </div>
        )}

        {/* TAB 1: VOICE CLONING (CONSENT GATED) */}
        {tab === 'voice' && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="flex flex-col gap-1.5">
                <p className="font-semibold">Explicit Consent Required (On-Device Processing)</p>
                <p className="text-[11px]">
                  Only clone your own voice or a speaker who has given explicit permission. All
                  acoustic profiling and synthesis run 100% locally in your browser.
                </p>
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    data-testid="voice-consent-checkbox"
                    checked={hasConsent}
                    onChange={(e) => setHasConsent(e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                  I confirm I have explicit consent from the voice owner.
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium">Speaker Name (Required)</span>
                <input
                  type="text"
                  data-testid="voice-speaker-input"
                  placeholder="e.g. Alex (Own Voice)"
                  value={speakerName}
                  onChange={(e) => setSpeakerName(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <div className="flex flex-col justify-end gap-1.5">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="analyze-local-voice-btn"
                    disabled={!hasConsent || !speakerName.trim()}
                    onClick={() => void handleAnalyzeReferenceAudio()}
                    className="flex-1 rounded-lg bg-violet-600 px-3 py-1.5 font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
                  >
                    Capture Local Profile
                  </button>
                  <button
                    type="button"
                    disabled={!hasConsent || !speakerName.trim()}
                    onClick={() => voiceFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    <Upload className="h-3.5 w-3.5" /> WAV
                  </button>
                  <input
                    ref={voiceFileInputRef}
                    type="file"
                    accept="audio/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAnalyzeReferenceAudio(f);
                      e.currentTarget.value = '';
                    }}
                  />
                </div>
              </div>
            </div>

            {voiceProfile && (
              <div
                data-testid="voice-profile-card"
                className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 font-mono text-[11px] text-emerald-800 dark:text-emerald-200"
              >
                Profile Ready: <strong>{voiceProfile.speakerName}</strong> • F0:{' '}
                {voiceProfile.f0Hz} Hz • Formants: [{voiceProfile.formantsHz.join(', ')}] Hz •
                Brightness: {Math.round(voiceProfile.brightness * 100)}%
              </div>
            )}

            <label className="flex flex-col gap-1">
              <span className="font-medium">Speech Script to Synthesize</span>
              <textarea
                rows={3}
                data-testid="voice-clone-script-input"
                value={cloneScript}
                onChange={(e) => setCloneScript(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white p-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </label>

            <button
              type="button"
              data-testid="synthesize-cloned-voice-btn"
              disabled={busy || !voiceProfile || !cloneScript.trim()}
              onClick={() => void handleSynthesizeClonedVoice()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            >
              <Sparkles className="h-4 w-4" /> Synthesize Cloned Voice → Timeline
            </button>
          </div>
        )}

        {/* TAB 2: 2D LIP-SYNCED AVATAR */}
        {tab === 'avatar' && (
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-[220px_1fr]">
            <div className="flex flex-col items-center gap-2">
              <canvas
                ref={avatarCanvasRef}
                width={220}
                height={220}
                data-testid="avatar-preview-canvas"
                className="h-[220px] w-[220px] rounded-xl border border-slate-300 bg-slate-950 dark:border-slate-700"
              />
              <div className="flex w-full gap-1.5">
                <button
                  type="button"
                  data-testid="avatar-play-toggle-btn"
                  onClick={() => setAvatarPlaying((p) => !p)}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600 py-1.5 font-semibold text-white hover:bg-violet-500"
                >
                  {avatarPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {avatarPlaying ? 'Stop' : 'Animate'}
                </button>
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-medium hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" /> Photo
                </button>
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleLoadAvatarImage(f);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <p className="text-[11px] text-slate-500">
                Upload any single portrait photo (or use the built-in CC0 portrait). Mouth visemes,
                blinks, and head motion synchronize deterministically to your audio envelope.
              </p>
              <label className="flex flex-col gap-0.5">
                <span className="flex justify-between">
                  <span>Mouth Vertical Anchor</span>
                  <span className="font-mono">{Math.round(avatarRig.mouthY * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={0.85}
                  step={0.01}
                  value={avatarRig.mouthY}
                  onChange={(e) =>
                    setAvatarRig((r) => ({ ...r, mouthY: Number(e.target.value) }))
                  }
                  className="accent-violet-500"
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className="flex justify-between">
                  <span>Mouth Scale</span>
                  <span className="font-mono">{Math.round(avatarRig.mouthScale * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.08}
                  max={0.28}
                  step={0.01}
                  value={avatarRig.mouthScale}
                  onChange={(e) =>
                    setAvatarRig((r) => ({ ...r, mouthScale: Number(e.target.value) }))
                  }
                  className="accent-violet-500"
                />
              </label>
              <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-[10px] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                Lip-sync timeline: {avatarPoses.length} poses @ 24 fps • Viseme:{' '}
                {avatarPoses[avatarFrameIdx % Math.max(1, avatarPoses.length)]?.viseme ?? 'closed'}
              </div>
              <button
                type="button"
                data-testid="add-avatar-timeline-btn"
                disabled={busy}
                onClick={() => void handleAddAvatarToTimeline()}
                className="mt-auto rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                Add Lip-Synced Avatar to Timeline
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: DISABLED-BY-DEFAULT BYOK GENERATIVE PLUGINS */}
        {tab === 'byok' && activePluginEntry && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="flex items-start gap-2 rounded-xl border border-slate-300 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-950">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <strong>Disabled by Default (BYOK Only):</strong> Chorona ships zero paid cloud AI
                servers or bundled API keys. Enable a plugin below only if you want to connect your
                own API key or self-hosted GPU endpoint. Keys stay in volatile browser memory only.
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {plugins.map((entry) => (
                <div
                  key={entry.plugin.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                    selectedPluginId === entry.plugin.id
                      ? 'border-violet-500 bg-violet-500/5'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPluginId(entry.plugin.id);
                      setByokKind(entry.plugin.supportedKinds[0]);
                    }}
                    className="flex-1 text-left"
                  >
                    <div className="font-semibold">{entry.plugin.name}</div>
                    <div className="text-[10px] text-slate-500">{entry.plugin.description}</div>
                  </button>
                  <label className="inline-flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      data-testid={`byok-enable-${entry.plugin.id}`}
                      checked={entry.enabled}
                      onChange={(e) => {
                        defaultByokRegistry.setPluginEnabled(entry.plugin.id, e.target.checked);
                        setByokRev((v) => v + 1);
                      }}
                      className="h-4 w-4 accent-violet-600"
                    />
                    {entry.enabled ? 'Enabled' : 'Disabled'}
                  </label>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span className="font-medium">Endpoint URL</span>
                <input
                  type="url"
                  disabled={!activePluginEntry.enabled}
                  value={activePluginEntry.credentials.endpoint}
                  onChange={(e) => {
                    defaultByokRegistry.setCredentials(activePluginEntry.plugin.id, {
                      endpoint: e.target.value,
                    });
                    setByokRev((v) => v + 1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium">
                  Your API Key {activePluginEntry.plugin.requiresApiKey ? '(Required)' : '(Optional)'}
                </span>
                <input
                  type="password"
                  disabled={!activePluginEntry.enabled}
                  placeholder="sk-… (never sent to Chorona)"
                  value={activePluginEntry.credentials.apiKey}
                  onChange={(e) => {
                    defaultByokRegistry.setCredentials(activePluginEntry.plugin.id, {
                      apiKey: e.target.value,
                    });
                    setByokRev((v) => v + 1);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                disabled={!activePluginEntry.enabled}
                placeholder="Describe the image or video clip to generate…"
                value={byokPrompt}
                onChange={(e) => setByokPrompt(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="button"
                data-testid="byok-generate-btn"
                disabled={busy || !activePluginEntry.enabled || !byokPrompt.trim()}
                onClick={() => void handleRunByokPlugin()}
                className="rounded-lg bg-violet-600 px-3.5 py-1.5 font-semibold text-white hover:bg-violet-500 disabled:opacity-40"
              >
                Generate ({byokKind})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
