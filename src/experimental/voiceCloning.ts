import { encodePcmToWavBlob, fftRadix2 } from '@/audio';
import { CaptionSegment } from '@/captions';
import { createId } from '@/model';

export interface VoiceCloneConsent {
  /** Must be explicitly true after the user confirms voice-owner permission. */
  hasExplicitConsent: boolean;
  speakerName: string;
  consentedAt: string;
  statement: string;
}

export interface ClonedVoiceProfile {
  id: string;
  speakerName: string;
  f0Hz: number;
  formantsHz: [number, number, number];
  brightness: number;
  cadenceWps: number;
  createdAt: string;
  consent: VoiceCloneConsent;
}

export class VoiceCloneConsentError extends Error {
  constructor(message = 'Explicit voice-owner consent is required before cloning or synthesizing a voice.') {
    super(message);
    this.name = 'VoiceCloneConsentError';
  }
}

export function assertVoiceCloneConsent(consent: VoiceCloneConsent | null | undefined): void {
  if (!consent || !consent.hasExplicitConsent || !consent.speakerName.trim()) {
    throw new VoiceCloneConsentError();
  }
}

/**
 * Estimates fundamental pitch (F0 in Hz) from mono PCM via normalized autocorrelation
 * across the human vocal pitch range (75 Hz .. 340 Hz).
 */
export function estimatePitchF0(pcm: Float32Array, sampleRate: number): number {
  const minLag = Math.max(8, Math.floor(sampleRate / 340));
  const maxLag = Math.min(Math.floor(pcm.length / 2), Math.ceil(sampleRate / 75));
  if (maxLag <= minLag) return 155;

  const windowLen = Math.min(pcm.length - maxLag, Math.round(sampleRate * 0.08));
  if (windowLen < 64) return 155;

  const corrs = new Float32Array(maxLag - minLag + 1);
  let bestCorr = -Infinity;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i < windowLen; i += 2) {
      const a = pcm[i];
      const b = pcm[i + lag];
      dot += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    const denom = Math.sqrt(energyA * energyB) + 1e-9;
    const corr = dot / denom;
    corrs[lag - minLag] = corr;
    if (corr > bestCorr) {
      bestCorr = corr;
    }
  }

  // Pick the first strong local maximum (>= 92% of global max) to prevent subharmonic octave-halving
  let bestLag = Math.round(sampleRate / 155);
  const threshold = bestCorr * 0.92;
  for (let idx = 1; idx < corrs.length - 1; idx++) {
    if (corrs[idx] >= threshold && corrs[idx] >= corrs[idx - 1] && corrs[idx] >= corrs[idx + 1]) {
      bestLag = minLag + idx;
      break;
    }
  }

  const hz = sampleRate / Math.max(1, bestLag);
  return Number(Math.max(80, Math.min(320, hz)).toFixed(1));
}

/**
 * Extracts a compact on-device acoustic voice profile (F0 + 3 formant bands + spectral brightness)
 * from a reference PCM recording. Strictly requires explicit user consent.
 *
 * TODO(optional-neural): Support lazy-downloading an open-weights ONNX neural speaker encoder
 * (e.g. SpeechT5 / VITS) for users who opt into higher-fidelity neural voice conversion.
 */
export function extractVoiceProfileFromPcm(
  pcm: Float32Array,
  sampleRate: number,
  consent: VoiceCloneConsent,
): ClonedVoiceProfile {
  assertVoiceCloneConsent(consent);

  const f0Hz = estimatePitchF0(pcm, sampleRate);

  // Compute 1024-pt FFT magnitude spectrum to estimate coarse vocal formants F1, F2, F3
  const fftSize = 1024;
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const start = Math.max(0, Math.floor((pcm.length - fftSize) / 2));
  for (let i = 0; i < fftSize; i++) {
    const sample = start + i < pcm.length ? pcm[start + i] : 0;
    const hann = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    re[i] = sample * hann;
  }
  fftRadix2(re, im, false);

  const binHz = sampleRate / fftSize;
  const peakInBand = (minHz: number, maxHz: number, fallback: number): number => {
    const startBin = Math.max(1, Math.floor(minHz / binHz));
    const endBin = Math.min(fftSize / 2 - 1, Math.ceil(maxHz / binHz));
    let bestBin = -1;
    let bestMag = -1;
    for (let b = startBin; b <= endBin; b++) {
      const mag = Math.hypot(re[b], im[b]);
      if (mag > bestMag) {
        bestMag = mag;
        bestBin = b;
      }
    }
    return bestBin > 0 && bestMag > 1e-4 ? Math.round(bestBin * binHz) : fallback;
  };

  const f1 = peakInBand(260, 850, 520);
  const f2 = peakInBand(900, 2300, 1520);
  const f3 = peakInBand(2350, 3600, 2650);

  let weightedFreq = 0;
  let totalMag = 1e-9;
  for (let b = 1; b < fftSize / 2; b++) {
    const mag = Math.hypot(re[b], im[b]);
    weightedFreq += b * binHz * mag;
    totalMag += mag;
  }
  const centroidHz = weightedFreq / totalMag;
  const brightness = Number(Math.max(0.15, Math.min(1, centroidHz / 3500)).toFixed(3));

  return {
    id: createId('vcl'),
    speakerName: consent.speakerName.trim(),
    f0Hz,
    formantsHz: [f1, f2, f3],
    brightness,
    cadenceWps: 2.6,
    createdAt: new Date().toISOString(),
    consent,
  };
}

const VOWEL_FORMANT_MULTIPLIERS: Record<string, [number, number, number]> = {
  a: [1.25, 0.85, 1.0],
  e: [0.95, 1.25, 1.05],
  i: [0.65, 1.45, 1.15],
  o: [0.9, 0.65, 0.95],
  u: [0.65, 0.6, 0.9],
};

/**
 * Synthesizes an on-device WAV voiceover shaped by the cloned acoustic voice profile
 * (glottal harmonics at speaker's F0 + vowel-modulated formant resonances + natural prosody).
 * Strictly enforces consent verification.
 */
export function synthesizeClonedVoiceWav(
  profile: ClonedVoiceProfile,
  scriptText: string,
  timelineStart = 0,
): {
  audioFile: File;
  pcm: Float32Array;
  sampleRate: number;
  durationSec: number;
  captionSegment: CaptionSegment;
} {
  assertVoiceCloneConsent(profile.consent);

  const words = scriptText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    throw new Error('Enter at least one word to synthesize.');
  }

  const sampleRate = 22_050;
  const wordDurations = words.map((w) => Math.max(0.24, Math.min(0.68, w.length * 0.062 + 0.14)));
  const pauseSec = 0.06;
  const totalSec =
    wordDurations.reduce((acc, d) => acc + d, 0) + Math.max(0, words.length - 1) * pauseSec + 0.2;
  const totalSamples = Math.max(1024, Math.ceil(totalSec * sampleRate));
  const pcm = new Float32Array(totalSamples);

  const captionWords: CaptionSegment['words'] = [];
  let cursorSec = 0.08;
  let phase = 0;

  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const word = words[wIdx];
    const dur = wordDurations[wIdx];
    const startSample = Math.floor(cursorSec * sampleRate);
    const lenSamples = Math.floor(dur * sampleRate);

    captionWords.push({
      word,
      start: Number((timelineStart + cursorSec).toFixed(3)),
      end: Number((timelineStart + cursorSec + dur).toFixed(3)),
    });

    const vowelMatch = word.toLowerCase().match(/[aeiou]/);
    const mult = VOWEL_FORMANT_MULTIPLIERS[vowelMatch?.[0] ?? 'a'] ?? [1, 1, 1];
    const f1 = profile.formantsHz[0] * mult[0];
    const f2 = profile.formantsHz[1] * mult[1];
    const f3 = profile.formantsHz[2] * mult[2];

    const sentenceFrac = wIdx / Math.max(1, words.length - 1);
    const prosodyPitch = profile.f0Hz * (1.06 - sentenceFrac * 0.14);

    // 3 parallel bandpass resonators (simplified biquad-style decaying sine impulse bank)
    let y1a = 0,
      y1b = 0,
      y2a = 0,
      y2b = 0,
      y3a = 0,
      y3b = 0;

    const r1 = 0.96;
    const c1 = 2 * r1 * Math.cos((2 * Math.PI * f1) / sampleRate);
    const r2 = 0.95;
    const c2 = 2 * r2 * Math.cos((2 * Math.PI * f2) / sampleRate);
    const r3 = 0.93;
    const c3 = 2 * r3 * Math.cos((2 * Math.PI * f3) / sampleRate);

    for (let i = 0; i < lenSamples && startSample + i < totalSamples; i++) {
      const u = i / Math.max(1, lenSamples - 1);
      const env = Math.sin(Math.min(1, u * 7) * (Math.PI / 2)) * Math.sin(Math.min(1, (1 - u) * 7) * (Math.PI / 2));

      // Gentle vibrato + pitch contour
      const instF0 = prosodyPitch * (1 + 0.015 * Math.sin(2 * Math.PI * 5.2 * (i / sampleRate)));
      phase += instF0 / sampleRate;
      if (phase >= 1) phase -= 1;

      // Glottal sawtooth-like pulse + slight breath aspiration
      const glottal = (2 * phase - 1) * 0.45 + Math.sin(2 * Math.PI * phase) * 0.35;
      const breath = (Math.sin((i + wIdx * 97) * 12.9898) * 43758.5453) % 1;
      const excitation = (glottal + breath * 0.08 * profile.brightness) * env;

      const out1 = excitation * 0.22 + c1 * y1a - r1 * r1 * y1b;
      y1b = y1a;
      y1a = out1;

      const out2 = excitation * 0.16 + c2 * y2a - r2 * r2 * y2b;
      y2b = y2a;
      y2a = out2;

      const out3 = excitation * 0.1 * profile.brightness + c3 * y3a - r3 * r3 * y3b;
      y3b = y3a;
      y3a = out3;

      pcm[startSample + i] = Math.tanh((out1 + out2 + out3) * 0.42) * 0.78;
    }

    cursorSec += dur + pauseSec;
  }

  const wavBlob = encodePcmToWavBlob([pcm], sampleRate);
  const safeSpeaker = profile.speakerName.replace(/[^a-z0-9-_]+/gi, '_') || 'voice';
  const audioFile = new File([wavBlob], `clone_${safeSpeaker}_${Date.now()}.wav`, {
    type: 'audio/wav',
  });

  return {
    audioFile,
    pcm,
    sampleRate,
    durationSec: Number((totalSamples / sampleRate).toFixed(3)),
    captionSegment: {
      id: createId('cap'),
      start: Number(timelineStart.toFixed(3)),
      end: Number((timelineStart + totalSamples / sampleRate).toFixed(3)),
      text: scriptText.trim(),
      words: captionWords,
    },
  };
}
