import { Keyframe, createId } from '@/model';

/**
 * In-place iterative radix-2 Cooley-Tukey FFT.
 * `re` and `im` must have the same power-of-two length N.
 */
export function fftRadix2(re: Float32Array, im: Float32Array, inverse = false): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const ang = (sign * 2 * Math.PI) / len;
    const wLenRe = Math.cos(ang);
    const wLenIm = Math.sin(ang);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextWRe = wRe * wLenRe - wIm * wLenIm;
        wIm = wRe * wLenIm + wIm * wLenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

/**
 * Encodes 1- or 2-channel Float32 PCM arrays into a 16-bit RIFF/WAVE Blob.
 */
export function encodePcmToWavBlob(
  channels: readonly Float32Array[],
  sampleRate: number,
): Blob {
  const numChannels = Math.max(1, Math.min(2, channels.length));
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, Math.round(sampleRate), true);
  view.setUint32(28, Math.round(sampleRate) * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Computes ITU-R BS.1770-4 / EBU R128 K-weighting filter coefficients for any sample rate.
 */
function getKWeightingCoeffs(sampleRate: number): [BiquadCoeffs, BiquadCoeffs] {
  // Stage 1: +4 dB high-shelf pre-filter at ~1681.97 Hz
  const f0Shelf = 1681.9744509555319;
  const G = 3.99984385397;
  const Q = 0.7071752369554193;
  const K1 = Math.tan((Math.PI * f0Shelf) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.499666774155);
  const a0_1 = 1 + K1 / Q + K1 * K1;
  const shelf: BiquadCoeffs = {
    b0: (Vh + (Vb * K1) / Q + K1 * K1) / a0_1,
    b1: (2 * (K1 * K1 - Vh)) / a0_1,
    b2: (Vh - (Vb * K1) / Q + K1 * K1) / a0_1,
    a1: (2 * (K1 * K1 - 1)) / a0_1,
    a2: (1 - K1 / Q + K1 * K1) / a0_1,
  };

  // Stage 2: RLB high-pass filter at ~38.14 Hz
  const f0Hp = 38.13547087613982;
  const QHp = 0.5003270373253953;
  const K2 = Math.tan((Math.PI * f0Hp) / sampleRate);
  const a0_2 = 1 + K2 / QHp + K2 * K2;
  const highpass: BiquadCoeffs = {
    b0: 1 / a0_2,
    b1: -2 / a0_2,
    b2: 1 / a0_2,
    a1: (2 * (K2 * K2 - 1)) / a0_2,
    a2: (1 - K2 / QHp + K2 * K2) / a0_2,
  };

  return [shelf, highpass];
}

/**
 * Measures integrated loudness in LUFS per ITU-R BS.1770-4 / EBU R128
 * using K-weighting + 400ms gated blocks (-70 LUFS absolute & -10 LU relative gates).
 */
export function measureIntegratedLufs(
  channels: readonly Float32Array[],
  sampleRate: number,
): number {
  if (channels.length === 0 || channels[0].length === 0) return -Infinity;

  const [shelf, highpass] = getKWeightingCoeffs(sampleRate);
  const weighted = channels.map((ch) => applyBiquad(applyBiquad(ch, shelf), highpass));
  const length = weighted[0].length;
  const blockSize = Math.max(1, Math.round(sampleRate * 0.4)); // 400ms
  const hopSize = Math.max(1, Math.round(sampleRate * 0.1)); // 100ms (75% overlap)

  const blockMeans: number[] = [];
  if (length <= blockSize) {
    let sum = 0;
    for (const ch of weighted) {
      let chSum = 0;
      for (let i = 0; i < length; i++) chSum += ch[i] * ch[i];
      sum += chSum / length;
    }
    blockMeans.push(sum);
  } else {
    for (let start = 0; start + blockSize <= length; start += hopSize) {
      let blockEnergy = 0;
      for (const ch of weighted) {
        let chSum = 0;
        for (let i = start; i < start + blockSize; i++) {
          chSum += ch[i] * ch[i];
        }
        blockEnergy += chSum / blockSize;
      }
      blockMeans.push(blockEnergy);
    }
  }

  // Absolute gate at -70 LUFS
  const absGateLinear = Math.pow(10, (-70 + 0.691) / 10);
  const aboveAbs = blockMeans.filter((e) => e > absGateLinear);
  if (aboveAbs.length === 0) return -Infinity;

  const meanAbs = aboveAbs.reduce((a, b) => a + b, 0) / aboveAbs.length;
  const ungatedLufs = -0.691 + 10 * Math.log10(meanAbs);

  // Relative gate at -10 LU below ungated loudness
  const relGateLinear = Math.pow(10, (ungatedLufs - 10 + 0.691) / 10);
  const aboveRel = aboveAbs.filter((e) => e > relGateLinear);
  const finalSet = aboveRel.length > 0 ? aboveRel : aboveAbs;
  const meanFinal = finalSet.reduce((a, b) => a + b, 0) / finalSet.length;

  return -0.691 + 10 * Math.log10(Math.max(1e-12, meanFinal));
}

/**
 * Computes linear gain multiplier to normalize a clip from `currentLufs` to `targetLufs`
 * (clamped safely to [0.1, 4.0] so silence isn't amplified to infinity).
 */
export function computeLufsNormalizationGain(
  currentLufs: number,
  targetLufs = -14,
): number {
  if (!Number.isFinite(currentLufs) || currentLufs < -68) return 1;
  const deltaDb = targetLufs - currentLufs;
  const linear = Math.pow(10, deltaDb / 20);
  return Math.max(0.1, Math.min(4.0, Number(linear.toFixed(3))));
}

/**
 * Hann-windowed STFT Wiener spectral-gate noise reducer.
 * Estimates stationary noise spectrum from the quietest 15% of frames and smoothly
 * attenuates noise-dominated frequency bins with overlap-add reconstruction.
 */
export function denoisePcmSpectralGate(
  samples: Float32Array,
  strength = 0.7,
): Float32Array {
  const safeStrength = Math.max(0, Math.min(1, strength));
  if (safeStrength <= 0.001 || samples.length < 512) {
    return new Float32Array(samples);
  }

  const fftSize = 512;
  const hop = fftSize >> 1; // 50% overlap
  const bins = (fftSize >> 1) + 1;

  // Precompute Hann window
  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const frameCount = Math.max(1, Math.floor((samples.length - fftSize) / hop) + 1);
  const frameEnergies: { idx: number; energy: number }[] = [];

  for (let f = 0; f < frameCount; f++) {
    const start = f * hop;
    let e = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = samples[start + i] ?? 0;
      e += s * s;
    }
    frameEnergies.push({ idx: f, energy: e });
  }

  // Estimate stationary noise power spectrum from quietest 15% frames
  frameEnergies.sort((a, b) => a.energy - b.energy);
  const noiseFrameCount = Math.max(1, Math.min(20, Math.ceil(frameCount * 0.15)));
  const noisePower = new Float32Array(bins);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let n = 0; n < noiseFrameCount; n++) {
    const start = frameEnergies[n].idx * hop;
    im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      re[i] = (samples[start + i] ?? 0) * win[i];
    }
    fftRadix2(re, im, false);
    for (let k = 0; k < bins; k++) {
      noisePower[k] += (re[k] * re[k] + im[k] * im[k]) / noiseFrameCount;
    }
  }

  // Overlap-add spectral Wiener gating
  const out = new Float32Array(samples.length);
  const norm = new Float32Array(samples.length);
  const alpha = 1.2 + safeStrength * 2.8;
  const minGain = 1 - safeStrength * 0.92;

  for (let f = 0; f < frameCount; f++) {
    const start = f * hop;
    im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      re[i] = (samples[start + i] ?? 0) * win[i];
    }
    fftRadix2(re, im, false);

    for (let k = 0; k < bins; k++) {
      const magSq = re[k] * re[k] + im[k] * im[k];
      const gain = Math.max(minGain, 1 - (alpha * noisePower[k]) / (magSq + 1e-10));
      re[k] *= gain;
      im[k] *= gain;
      if (k > 0 && k < bins - 1) {
        re[fftSize - k] *= gain;
        im[fftSize - k] *= gain;
      }
    }

    fftRadix2(re, im, true);
    for (let i = 0; i < fftSize && start + i < samples.length; i++) {
      const w = win[i];
      out[start + i] += re[i] * w;
      norm[start + i] += w * w;
    }
  }

  for (let i = 0; i < out.length; i++) {
    out[i] = norm[i] > 1e-5 ? out[i] / norm[i] : samples[i];
  }
  return out;
}

export interface SpeechInterval {
  start: number;
  end: number;
}

/**
 * Computes smooth volume.gain keyframes on a background music clip so it ducks
 * cleanly underneath overlapping dialogue/voiceover intervals.
 */
export function computeAutoDuckingKeyframes(
  speechWindows: readonly SpeechInterval[],
  musicStart: number,
  musicDuration: number,
  options?: {
    baseGain?: number;
    duckGain?: number;
    attackSec?: number;
    releaseSec?: number;
  },
): Keyframe[] {
  const baseGain = options?.baseGain ?? 1.0;
  const duckGain = options?.duckGain ?? 0.25;
  const attack = options?.attackSec ?? 0.15;
  const release = options?.releaseSec ?? 0.35;

  // Clip & merge overlapping speech intervals relative to musicClipStart
  const localIntervals: SpeechInterval[] = [];
  for (const w of speechWindows) {
    const s = Math.max(0, w.start - musicStart);
    const e = Math.min(musicDuration, w.end - musicStart);
    if (e - s > 0.05) {
      localIntervals.push({ start: s, end: e });
    }
  }
  if (localIntervals.length === 0) return [];

  localIntervals.sort((a, b) => a.start - b.start);
  const merged: SpeechInterval[] = [localIntervals[0]];
  for (let i = 1; i < localIntervals.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = localIntervals[i];
    if (curr.start <= prev.end + attack + release) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }

  const kfs: Keyframe[] = [];
  const pushKf = (time: number, value: number) => {
    const t = Number(Math.max(0, Math.min(musicDuration, time)).toFixed(3));
    const last = kfs[kfs.length - 1];
    if (last && Math.abs(last.time - t) < 0.02) {
      last.value = value;
      return;
    }
    kfs.push({ id: createId('kf'), time: t, value, easing: 'linear' });
  };

  pushKf(0, merged[0].start <= attack ? duckGain : baseGain);
  for (const iv of merged) {
    if (iv.start > attack) {
      pushKf(iv.start - attack, baseGain);
    }
    pushKf(iv.start, duckGain);
    pushKf(iv.end, duckGain);
    if (iv.end + release < musicDuration) {
      pushKf(iv.end + release, baseGain);
    }
  }
  pushKf(musicDuration, merged[merged.length - 1].end >= musicDuration - 0.05 ? duckGain : baseGain);
  return kfs;
}

export type VoicePresetId =
  | 'natural'
  | 'deep'
  | 'chipmunk'
  | 'robot'
  | 'radio'
  | 'megaphone'
  | 'studio-warm';

export interface VoicePresetMeta {
  id: VoicePresetId;
  label: string;
  pitchSemitones: number;
  ringModHz: number;
  lowCutHz: number;
  highCutHz: number;
  midBoostDb: number;
  drive: number;
}

export const VOICE_PRESETS: VoicePresetMeta[] = [
  { id: 'natural', label: 'Natural', pitchSemitones: 0, ringModHz: 0, lowCutHz: 20, highCutHz: 20000, midBoostDb: 0, drive: 0 },
  { id: 'deep', label: 'Deep Bass', pitchSemitones: -4.5, ringModHz: 0, lowCutHz: 40, highCutHz: 14000, midBoostDb: 3, drive: 0.1 },
  { id: 'chipmunk', label: 'High Pitch', pitchSemitones: 6.0, ringModHz: 0, lowCutHz: 140, highCutHz: 18000, midBoostDb: 2, drive: 0 },
  { id: 'robot', label: 'Robot Synth', pitchSemitones: -1.5, ringModHz: 68, lowCutHz: 100, highCutHz: 10000, midBoostDb: 4, drive: 0.25 },
  { id: 'radio', label: 'AM Radio', pitchSemitones: 0, ringModHz: 0, lowCutHz: 450, highCutHz: 3200, midBoostDb: 6, drive: 0.45 },
  { id: 'megaphone', label: 'Megaphone', pitchSemitones: 1.0, ringModHz: 0, lowCutHz: 600, highCutHz: 3800, midBoostDb: 9, drive: 0.75 },
  { id: 'studio-warm', label: 'Podcast Warm', pitchSemitones: -0.5, ringModHz: 0, lowCutHz: 75, highCutHz: 16000, midBoostDb: 2.5, drive: 0.05 },
];

export function getVoicePreset(id: string): VoicePresetMeta {
  return VOICE_PRESETS.find((p) => p.id === id) ?? VOICE_PRESETS[0];
}
