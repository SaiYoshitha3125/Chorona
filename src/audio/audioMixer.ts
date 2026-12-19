import { EffectInstance, Keyframe, Project, Track, evaluateKeyframes, getProjectDuration } from '@/model';
import { MediaRegistry, mediaRegistry } from '@/media';
import { denoisePcmSpectralGate, getVoicePreset } from './dsp';
import {
  VOICE_WORKLET_PROCESSOR_NAME,
  ensureVoiceWorkletRegistered,
} from './voiceWorklet';

export interface EqSettings {
  low: number;
  lowMid: number;
  mid: number;
  highMid: number;
  high: number;
}

export interface ScheduledAudioClip {
  clipId: string;
  assetId: string;
  timelineStart: number;
  duration: number;
  inPoint: number;
  playbackRate: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  volumeKeyframes?: Keyframe[];
  trackGain: number;
  eq?: EqSettings;
  denoiseStrength: number;
  voicePreset?: string;
  voicePitchSemitones?: number;
}

const MAX_COMPOUND_DEPTH = 8;

function extractAudioEffects(effects: readonly EffectInstance[]): {
  eq?: EqSettings;
  denoiseStrength: number;
  voicePreset?: string;
  voicePitchSemitones?: number;
} {
  const eqFx = effects.find((e) => e.enabled && e.type === 'audio-eq');
  const denoiseFx = effects.find((e) => e.enabled && e.type === 'audio-denoise');
  const voiceFx = effects.find((e) => e.enabled && e.type === 'voice-fx');

  const num = (fx: EffectInstance | undefined, key: string, fb: number) =>
    typeof fx?.params[key] === 'number' ? (fx.params[key] as number) : fb;

  return {
    eq: eqFx
      ? {
          low: num(eqFx, 'low', 0),
          lowMid: num(eqFx, 'lowMid', 0),
          mid: num(eqFx, 'mid', 0),
          highMid: num(eqFx, 'highMid', 0),
          high: num(eqFx, 'high', 0),
        }
      : undefined,
    denoiseStrength: denoiseFx ? num(denoiseFx, 'strength', 0.6) : 0,
    voicePreset:
      voiceFx && typeof voiceFx.params.preset === 'string'
        ? voiceFx.params.preset
        : undefined,
    voicePitchSemitones:
      voiceFx && typeof voiceFx.params.pitchSemitones === 'number'
        ? voiceFx.params.pitchSemitones
        : undefined,
  };
}

function collectFromTracks(
  project: Project,
  tracks: readonly Track[],
  offsetSeconds: number,
  parentGain: number,
  visited: Set<string>,
  depth: number,
  out: ScheduledAudioClip[],
): void {
  if (depth > MAX_COMPOUND_DEPTH || parentGain <= 0.0001) return;

  for (const track of tracks) {
    if (track.muted || track.volume <= 0.0001) continue;
    const trackGain = parentGain * track.volume;

    for (const clip of track.clips) {
      if (clip.volume.muted || clip.volume.gain <= 0.0001 || clip.duration <= 0) continue;
      const clipGain = trackGain * clip.volume.gain;

      if (clip.source.kind === 'compound') {
        const cmp = project.compoundClips[clip.source.compoundId];
        if (!cmp || visited.has(cmp.id)) continue;
        const nextVisited = new Set(visited);
        nextVisited.add(cmp.id);
        collectFromTracks(
          project,
          cmp.tracks,
          offsetSeconds + clip.timelineStart - clip.inPoint,
          clipGain,
          nextVisited,
          depth + 1,
          out,
        );
        continue;
      }

      if (clip.source.kind !== 'media') continue;
      const asset = project.mediaAssets[clip.source.assetId];
      if (!asset || !asset.hasAudio) continue;

      const audioFx = extractAudioEffects(clip.effects);

      out.push({
        clipId: clip.id,
        assetId: asset.id,
        timelineStart: offsetSeconds + clip.timelineStart,
        duration: clip.duration,
        inPoint: clip.inPoint,
        playbackRate: Math.max(0.1, Math.min(16, clip.speed.rate)),
        gain: clipGain,
        fadeIn: Math.max(0, Math.min(clip.duration * 0.5, clip.volume.fadeIn)),
        fadeOut: Math.max(0, Math.min(clip.duration * 0.5, clip.volume.fadeOut)),
        volumeKeyframes: clip.keyframes['volume.gain'],
        trackGain,
        ...audioFx,
      });
    }
  }
}

/**
 * Pure, deterministic planner collecting all audible media clips across tracks
 * and nested compound clips. Shared identically by live playback and offline export.
 */
export function collectScheduledAudioClips(project: Project): ScheduledAudioClip[] {
  const result: ScheduledAudioClip[] = [];
  collectFromTracks(project, project.tracks, 0, 1, new Set(), 0, result);
  return result.sort((a, b) => a.timelineStart - b.timelineStart);
}

function buildDenoisedBuffer(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  strength: number,
): AudioBuffer {
  const out = ctx.createBuffer(source.numberOfChannels, source.length, source.sampleRate);
  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const cleaned = denoisePcmSpectralGate(source.getChannelData(ch), strength);
    out.copyToChannel(cleaned as unknown as Float32Array<ArrayBuffer>, ch);
  }
  return out;
}

function wireAudioFxChain(
  ctx: BaseAudioContext,
  inputNode: AudioNode,
  item: ScheduledAudioClip,
  workletAvailable: boolean,
): AudioNode {
  let cursor: AudioNode = inputNode;

  // 5-Band Parametric Equalizer
  if (item.eq) {
    const bands: [BiquadFilterType, number, number][] = [
      ['lowshelf', 100, item.eq.low],
      ['peaking', 320, item.eq.lowMid],
      ['peaking', 1000, item.eq.mid],
      ['peaking', 3200, item.eq.highMid],
      ['highshelf', 8000, item.eq.high],
    ];
    for (const [type, freq, gainDb] of bands) {
      if (Math.abs(gainDb) < 0.05) continue;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = 1.0;
      filter.gain.value = Math.max(-18, Math.min(18, gainDb));
      cursor.connect(filter);
      cursor = filter;
    }
  }

  // Voice Changer & Voice FX (AudioWorklet pitch/ringmod/drive + formant/bandpass EQ)
  if (item.voicePreset || (item.voicePitchSemitones && Math.abs(item.voicePitchSemitones) > 0.05)) {
    const preset = getVoicePreset(item.voicePreset ?? 'natural');
    const pitchSemitones = item.voicePitchSemitones ?? preset.pitchSemitones;

    if (
      workletAvailable &&
      typeof AudioWorkletNode !== 'undefined' &&
      (Math.abs(pitchSemitones) > 0.05 || preset.ringModHz > 0 || preset.drive > 0)
    ) {
      try {
        const worklet = new AudioWorkletNode(ctx, VOICE_WORKLET_PROCESSOR_NAME);
        worklet.parameters.get('pitchSemitones')?.setValueAtTime(pitchSemitones, 0);
        worklet.parameters.get('ringModHz')?.setValueAtTime(preset.ringModHz, 0);
        worklet.parameters.get('drive')?.setValueAtTime(preset.drive, 0);
        cursor.connect(worklet);
        cursor = worklet;
      } catch {
        // Fallback cleanly to filter-only shaping
      }
    }

    if (preset.lowCutHz > 30) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = preset.lowCutHz;
      cursor.connect(hp);
      cursor = hp;
    }
    if (preset.highCutHz < 19000) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = preset.highCutHz;
      cursor.connect(lp);
      cursor = lp;
    }
    if (Math.abs(preset.midBoostDb) > 0.1) {
      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1800;
      mid.Q.value = 1.2;
      mid.gain.value = preset.midBoostDb;
      cursor.connect(mid);
      cursor = mid;
    }
  }

  return cursor;
}

function scheduleAudioNode(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  item: ScheduledAudioClip,
  contextBaseTime: number,
  playheadStart: number,
  workletAvailable: boolean,
): AudioBufferSourceNode | null {
  const clipEnd = item.timelineStart + item.duration;
  if (clipEnd <= playheadStart) return null;

  const alreadyElapsed = Math.max(0, playheadStart - item.timelineStart);
  const startDelay = Math.max(0, item.timelineStart - playheadStart);
  const remainingTimeline = item.duration - alreadyElapsed;
  if (remainingTimeline <= 0.005) return null;

  const sourceOffset = item.inPoint + alreadyElapsed * item.playbackRate;
  if (sourceOffset >= buffer.duration) return null;

  const maxPlayableSource = Math.max(0, buffer.duration - sourceOffset);
  const sourceDuration = Math.min(maxPlayableSource, remainingTimeline * item.playbackRate);
  if (sourceDuration <= 0.005) return null;

  const effectiveBuffer =
    item.denoiseStrength > 0.02
      ? buildDenoisedBuffer(ctx, buffer, item.denoiseStrength)
      : buffer;

  const sourceNode = ctx.createBufferSource();
  sourceNode.buffer = effectiveBuffer;
  sourceNode.playbackRate.value = item.playbackRate;

  const gainNode = ctx.createGain();
  const nodeStart = contextBaseTime + startDelay;
  const nodeEnd = nodeStart + sourceDuration / item.playbackRate;

  // Deterministic gain + volume keyframes + fadeIn / fadeOut envelopes
  const peakGain = Math.max(0, Math.min(4, item.gain));
  if (item.volumeKeyframes && item.volumeKeyframes.length > 0) {
    const startVal = Math.max(
      0,
      Math.min(4, evaluateKeyframes(item.volumeKeyframes, alreadyElapsed, peakGain) * item.trackGain),
    );
    gainNode.gain.setValueAtTime(startVal, nodeStart);
    const steps = Math.max(4, Math.min(40, Math.ceil((nodeEnd - nodeStart) * 10)));
    for (let s = 1; s <= steps; s++) {
      const frac = s / steps;
      const localT = alreadyElapsed + frac * remainingTimeline;
      const g = Math.max(
        0,
        Math.min(4, evaluateKeyframes(item.volumeKeyframes, localT, peakGain) * item.trackGain),
      );
      gainNode.gain.linearRampToValueAtTime(g, nodeStart + frac * (nodeEnd - nodeStart));
    }
  } else if (item.fadeIn > 0 && alreadyElapsed < item.fadeIn) {
    const startFrac = alreadyElapsed / item.fadeIn;
    const fadeEndTime = Math.min(nodeEnd, nodeStart + (item.fadeIn - alreadyElapsed));
    gainNode.gain.setValueAtTime(peakGain * startFrac, nodeStart);
    gainNode.gain.linearRampToValueAtTime(peakGain, fadeEndTime);
  } else {
    gainNode.gain.setValueAtTime(peakGain, nodeStart);
  }

  if (item.fadeOut > 0) {
    const fadeOutStart = Math.max(nodeStart, nodeEnd - item.fadeOut);
    gainNode.gain.setValueAtTime(peakGain, fadeOutStart);
    gainNode.gain.linearRampToValueAtTime(0.0001, nodeEnd);
  }

  const processedTail = wireAudioFxChain(ctx, sourceNode, item, workletAvailable);
  processedTail.connect(gainNode);
  gainNode.connect(ctx.destination);
  sourceNode.start(nodeStart, sourceOffset, sourceDuration);
  return sourceNode;
}

/**
 * Real-time Web Audio playback engine synchronized with the preview transport.
 */
export class AudioPlaybackEngine {
  private ctx: AudioContext | null = null;
  private activeNodes: AudioBufferSourceNode[] = [];
  private sessionToken = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  async start(
    project: Project,
    fromTime: number,
    registry: MediaRegistry = mediaRegistry,
  ): Promise<void> {
    this.stop();
    const token = ++this.sessionToken;
    const items = collectScheduledAudioClips(project);
    if (items.length === 0) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const needsWorklet = items.some(
      (i) => i.voicePreset !== undefined || (i.voicePitchSemitones ?? 0) !== 0,
    );
    const workletReady = needsWorklet ? await ensureVoiceWorkletRegistered(ctx) : false;

    const uniqueAssetIds = Array.from(new Set(items.map((i) => i.assetId)));
    const buffers = new Map<string, AudioBuffer>();
    await Promise.all(
      uniqueAssetIds.map(async (assetId) => {
        const buf = await registry.getAudioBuffer(assetId, ctx);
        if (buf) buffers.set(assetId, buf);
      }),
    );

    if (token !== this.sessionToken) return;

    const baseTime = ctx.currentTime + 0.02;
    for (const item of items) {
      const buf = buffers.get(item.assetId);
      if (!buf) continue;
      const node = scheduleAudioNode(ctx, buf, item, baseTime, fromTime, workletReady);
      if (node) {
        this.activeNodes.push(node);
      }
    }
  }

  stop(): void {
    this.sessionToken += 1;
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeNodes = [];
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

/**
 * Renders the project's full mixed stereo audio track deterministically using OfflineAudioContext,
 * applying identical EQ, noise reduction, voice changer AudioWorklet, gain keyframes, and fades.
 */
export async function mixProjectAudioOffline(
  project: Project,
  registry: MediaRegistry = mediaRegistry,
  sampleRate = 48_000,
): Promise<AudioBuffer | null> {
  const items = collectScheduledAudioClips(project);
  if (items.length === 0) return null;

  const duration = getProjectDuration(project);
  if (duration <= 0) return null;

  if (typeof OfflineAudioContext === 'undefined') {
    return null;
  }

  const totalFrames = Math.max(1, Math.ceil(duration * sampleRate));
  const offlineCtx = new OfflineAudioContext(2, totalFrames, sampleRate);

  const needsWorklet = items.some(
    (i) => i.voicePreset !== undefined || (i.voicePitchSemitones ?? 0) !== 0,
  );
  const workletReady = needsWorklet ? await ensureVoiceWorkletRegistered(offlineCtx) : false;

  const uniqueAssetIds = Array.from(new Set(items.map((i) => i.assetId)));
  const buffers = new Map<string, AudioBuffer>();
  await Promise.all(
    uniqueAssetIds.map(async (assetId) => {
      const buf = await registry.getAudioBuffer(assetId, offlineCtx);
      if (buf) buffers.set(assetId, buf);
    }),
  );

  let scheduledCount = 0;
  for (const item of items) {
    const buf = buffers.get(item.assetId);
    if (!buf) continue;
    const node = scheduleAudioNode(offlineCtx, buf, item, 0, 0, workletReady);
    if (node) scheduledCount += 1;
  }

  if (scheduledCount === 0) return null;
  return offlineCtx.startRendering();
}
