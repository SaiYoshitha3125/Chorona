import { describe, expect, it } from 'vitest';
import {
  computeAutoDuckingKeyframes,
  computeLufsNormalizationGain,
  denoisePcmSpectralGate,
  detectBeatsFromPcm,
  encodePcmToWavBlob,
  fftRadix2,
  measureIntegratedLufs,
} from '@/audio';
import { STARTER_AUDIO_LIBRARY, synthesizeStarterAudioPcm } from '@/catalog';

describe('Phase 3 Audio DSP & Spectral-Flux Beat Detection', () => {
  it('computes exact radix-2 FFT / IFFT round-trip', () => {
    const n = 256;
    const orig = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      orig[i] = Math.sin((2 * Math.PI * 5 * i) / n) + 0.4 * Math.cos((2 * Math.PI * 19 * i) / n);
    }
    const re = new Float32Array(orig);
    const im = new Float32Array(n);

    fftRadix2(re, im, false);
    fftRadix2(re, im, true);

    for (let i = 0; i < n; i++) {
      expect(re[i]).toBeCloseTo(orig[i], 4);
      expect(im[i]).toBeCloseTo(0, 4);
    }
  });

  it('encodes valid 16-bit RIFF/WAVE headers', async () => {
    const ch = new Float32Array(1000).fill(0.25);
    const blob = encodePcmToWavBlob([ch, ch], 44_100);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 1000 * 2 * 2);

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const riff = String.fromCharCode(...bytes.slice(0, 4));
    const wave = String.fromCharCode(...bytes.slice(8, 12));
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');
  });

  it('measures EBU R128 integrated LUFS accurately and computes normalization gain', () => {
    const sr = 48_000;
    const len = sr * 2;
    const loud = new Float32Array(len);
    const quiet = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const s = Math.sin((2 * Math.PI * 1000 * i) / sr);
      loud[i] = s * 0.5;
      quiet[i] = s * 0.05;
    }

    const lufsLoud = measureIntegratedLufs([loud], sr);
    const lufsQuiet = measureIntegratedLufs([quiet], sr);

    // 10x amplitude difference should be ~20 dB difference in LUFS
    expect(lufsLoud - lufsQuiet).toBeCloseTo(20, 0);

    const gain = computeLufsNormalizationGain(lufsQuiet, -14);
    expect(gain).toBeGreaterThan(1.5);
    expect(gain).toBeLessThanOrEqual(4.0);
  });

  it('attenuates stationary noise while preserving tone in STFT spectral-gate denoiser', () => {
    const sr = 16_000;
    const len = sr * 2;
    const noisy = new Float32Array(len);
    let seed = 42;
    const nextNoise = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };

    // First second: quiet stationary noise only; second second: strong 600Hz tone + noise
    for (let i = 0; i < len; i++) {
      const n = nextNoise() * 0.06;
      const tone = i >= sr ? Math.sin((2 * Math.PI * 600 * i) / sr) * 0.65 : 0;
      noisy[i] = tone + n;
    }

    const cleaned = denoisePcmSpectralGate(noisy, 0.85);

    const rms = (arr: Float32Array, a: number, b: number) => {
      let s = 0;
      for (let i = a; i < b; i++) s += arr[i] * arr[i];
      return Math.sqrt(s / (b - a));
    };

    const noiseBefore = rms(noisy, 1024, sr - 1024);
    const noiseAfter = rms(cleaned, 1024, sr - 1024);
    const signalAfter = rms(cleaned, sr + 1024, len - 1024);

    // Noise floor drops substantially while strong speech/tone remains loud
    expect(noiseAfter).toBeLessThan(noiseBefore * 0.55);
    expect(signalAfter).toBeGreaterThan(0.35);
  });

  it('generates smooth auto-ducking volume keyframes over speech intervals', () => {
    const kfs = computeAutoDuckingKeyframes(
      [
        { start: 2.0, end: 4.0 },
        { start: 4.1, end: 5.5 }, // merges with first
      ],
      0,
      10,
      { baseGain: 1.0, duckGain: 0.25, attackSec: 0.2, releaseSec: 0.3 },
    );

    expect(kfs.length).toBeGreaterThanOrEqual(5);
    expect(kfs[0].value).toBe(1.0);
    expect(kfs.some((k) => k.time === 2 && k.value === 0.25)).toBe(true);
    expect(kfs[kfs.length - 1].value).toBe(1.0);
  });

  it('detects beats and ~120 BPM from the CC0 Neon Pulse 120 BPM starter track', () => {
    const pulseItem = STARTER_AUDIO_LIBRARY.find((i) => i.id === 'sfx-pulse-120')!;
    const [left] = synthesizeStarterAudioPcm(pulseItem, 44_100);
    const res = detectBeatsFromPcm(left, 44_100);

    expect(res.beats.length).toBeGreaterThanOrEqual(10);
    expect(res.bpm).toBeGreaterThanOrEqual(112);
    expect(res.bpm).toBeLessThanOrEqual(128);
  });
});
