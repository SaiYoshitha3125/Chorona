import { describe, expect, it } from 'vitest';
import {
  applyTemporalMaskSmoothing,
  computeFallbackForegroundMask,
  detectSubjectCenterFromRgba,
  generateLocalTts,
  resampleTo16kMono,
  smoothReframePath,
} from '@/ai';

describe('Phase 3 On-Device AI Engines (Whisper Prep, TTS, Cutout, Auto Reframe)', () => {
  it('resamples 48kHz stereo audio to 16kHz mono for Whisper', () => {
    const left = new Float32Array(4800).fill(0.4);
    const right = new Float32Array(4800).fill(0.8);
    const resampled = resampleTo16kMono([left, right], 48_000);
    expect(resampled.length).toBe(1600);
    expect(resampled[100]).toBeCloseTo(0.6, 3);
  });

  it('generates a local WAV TTS voiceover File and synced caption segment offline', async () => {
    const res = await generateLocalTts(
      { text: 'Chorona runs on your device', mode: 'local-synth-wav' },
      1.5,
    );
    expect(res.audioFile.type).toBe('audio/wav');
    expect(res.audioFile.size).toBeGreaterThan(44);
    expect(res.durationSec).toBeGreaterThan(1.0);
    expect(res.captionSegment.start).toBe(1.5);
    expect(res.captionSegment.words).toHaveLength(5);
  });

  it('computes foreground cutout mask and applies temporal EMA smoothing', () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Solid green background (0, 220, 0) with a bright coral subject square in the center
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const isCenter = x >= 5 && x <= 10 && y >= 5 && y <= 10;
        rgba[idx] = isCenter ? 245 : 0;
        rgba[idx + 1] = isCenter ? 80 : 220;
        rgba[idx + 2] = isCenter ? 60 : 0;
        rgba[idx + 3] = 255;
      }
    }

    const mask = computeFallbackForegroundMask(rgba, w, h, 0.45);
    const cornerAlpha = mask[0];
    const centerAlpha = mask[8 * w + 8];
    expect(cornerAlpha).toBeLessThan(0.2);
    expect(centerAlpha).toBeGreaterThan(0.8);

    const prev = new Float32Array(w * h).fill(0);
    const smoothed = applyTemporalMaskSmoothing(prev, mask, 0.5);
    expect(smoothed[8 * w + 8]).toBeCloseTo(centerAlpha * 0.5, 4);
  });

  it('tracks off-center subjects and smooths camera reframe paths with velocity clamping', () => {
    const w = 40;
    const h = 24;
    const rgba = new Uint8ClampedArray(w * h * 4);
    // Dark background, bright warm skin-tone block on the far right (x in 28..36)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const isSubject = x >= 28 && x <= 36 && y >= 6 && y <= 18;
        rgba[idx] = isSubject ? 225 : 12;
        rgba[idx + 1] = isSubject ? 165 : 15;
        rgba[idx + 2] = isSubject ? 130 : 20;
        rgba[idx + 3] = 255;
      }
    }

    const center = detectSubjectCenterFromRgba(rgba, w, h);
    expect(center.cx).toBeGreaterThan(0.68);

    const rawPath = [
      { time: 0, cx: 0.2, cy: 0.5 },
      { time: 0.5, cx: 0.9, cy: 0.5 }, // huge sudden jump
      { time: 1.0, cx: 0.9, cy: 0.5 },
    ];
    const smoothed = smoothReframePath(rawPath, 0.5, 0.3);
    // Max step over 0.5s at 0.3/s is 0.15 -> 0.2 + 0.15 = 0.35
    expect(smoothed[1].cx).toBeCloseTo(0.35, 3);
    expect(smoothed[2].cx).toBeGreaterThan(smoothed[1].cx);
  });
});
