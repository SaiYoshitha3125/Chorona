import { describe, expect, it } from 'vitest';
import {
  applySelfieEnhanceRgba,
  blendFramesLinear,
  computeAutoEnhanceParams,
  computeBlockOpticalFlow,
  computeStabilizationKeyframes,
  estimateFrameTranslation,
  interpolateFrameOpticalFlow,
  trackPatchAcrossGrayFrames,
} from '@/vision';

function makeTexturedFrame(w: number, h: number, shiftX: number, shiftY: number): Float32Array {
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const sx = x - shiftX;
      const sy = y - shiftY;
      // Rich multi-frequency texture for unambiguous block matching
      gray[y * w + x] =
        128 +
        55 * Math.sin(sx * 0.37) * Math.cos(sy * 0.41) +
        40 * Math.cos((sx + sy) * 0.29);
    }
  }
  return gray;
}

describe('Phase 4 Computer Vision (Stabilization, Tracking, Optical-Flow Slow-Mo, Enhance)', () => {
  it('estimates global camera shift and computes Gaussian-smoothed stabilization keyframes + auto-crop', () => {
    const w = 96;
    const h = 64;
    const f0 = makeTexturedFrame(w, h, 0, 0);
    const f1 = makeTexturedFrame(w, h, 4, -2);

    const est = estimateFrameTranslation(f0, f1, w, h, 8);
    expect(est.dx * w).toBeCloseTo(4, 0);
    expect(est.dy * h).toBeCloseTo(-2, 0);

    const stab = computeStabilizationKeyframes(
      [
        { time: 0, dx: 0, dy: 0 },
        { time: 0.5, dx: 0.04, dy: -0.02 },
        { time: 1.0, dx: -0.05, dy: 0.03 },
        { time: 1.5, dx: 0.03, dy: -0.02 },
        { time: 2.0, dx: -0.02, dy: 0.01 },
      ],
      { smoothingRadius: 2, autoCropLevel: 1.0 },
    );

    expect(stab.keyframesX).toHaveLength(5);
    expect(stab.autoCropScale).toBeGreaterThan(1.0);
    expect(stab.maxCompensation).toBeGreaterThan(0);
  });

  it('tracks a moving subject patch accurately via ZNCC across frames', () => {
    const w = 80;
    const h = 60;
    const makeDotFrame = (cx: number, cy: number) => {
      const gray = new Float32Array(w * h).fill(20);
      for (let y = cy - 4; y <= cy + 4; y++) {
        for (let x = cx - 4; x <= cx + 4; x++) {
          if (x >= 0 && x < w && y >= 0 && y < h) {
            gray[y * w + x] = 220 - Math.abs(x - cx) * 15 - Math.abs(y - cy) * 15;
          }
        }
      }
      return gray;
    };

    const frames = [
      { time: 0, gray: makeDotFrame(24, 30) },
      { time: 0.5, gray: makeDotFrame(30, 30) },
      { time: 1.0, gray: makeDotFrame(36, 32) },
      { time: 1.5, gray: makeDotFrame(42, 34) },
    ];

    const tracked = trackPatchAcrossGrayFrames(frames, w, h, 24 / w, 30 / h);
    expect(tracked).toHaveLength(4);
    expect(tracked[3].x).toBeCloseTo(42 / w - 0.5, 2);
    expect(tracked[3].y).toBeCloseTo(34 / h - 0.5, 2);
    expect(tracked[3].confidence).toBeGreaterThan(0.8);
  });

  it('performs linear frame blending and bidirectional optical-flow slow-motion interpolation', () => {
    const w = 32;
    const h = 16;
    const a = new Uint8ClampedArray(w * h * 4);
    const b = new Uint8ClampedArray(w * h * 4);
    // Bright vertical bar moves from x=8..12 to x=12..16 (+4px)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const inA = x >= 8 && x < 12;
        const inB = x >= 12 && x < 16;
        a[idx] = a[idx + 1] = a[idx + 2] = inA ? 240 : 10;
        a[idx + 3] = 255;
        b[idx] = b[idx + 1] = b[idx + 2] = inB ? 240 : 10;
        b[idx + 3] = 255;
      }
    }

    const blended = blendFramesLinear(a, b, 0.5);
    expect(blended[(8 * w + 10) * 4]).toBe(125);

    const flow = computeBlockOpticalFlow(
      new Float32Array(w * h).map((_, i) => a[i * 4]),
      new Float32Array(w * h).map((_, i) => b[i * 4]),
      w,
      h,
      8,
      4,
    );
    expect(flow.vectors.length).toBe(flow.cols * flow.rows * 2);

    const mid = interpolateFrameOpticalFlow(a, b, w, h, 0.5);
    expect(mid.length).toBe(a.length);
    // Midpoint frame should remain bright at the interpolated center (x=11..12)
    expect(mid[(8 * w + 11) * 4]).toBeGreaterThan(100);
  });

  it('computes Auto Enhance parameters and applies skin-aware Selfie smoothing', () => {
    const w = 16;
    const h = 16;
    const darkFrame = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      darkFrame[i * 4] = 35;
      darkFrame[i * 4 + 1] = 35;
      darkFrame[i * 4 + 2] = 45;
      darkFrame[i * 4 + 3] = 255;
    }

    const enhanced = computeAutoEnhanceParams(darkFrame, w, h);
    expect(enhanced.exposure).toBeGreaterThan(0.2);

    // Skin-tone noisy frame smoothed without corrupting alpha
    const skinFrame = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const jitter = i % 2 === 0 ? 8 : -8;
      skinFrame[i * 4] = 210 + jitter;
      skinFrame[i * 4 + 1] = 155 + jitter;
      skinFrame[i * 4 + 2] = 125 + jitter;
      skinFrame[i * 4 + 3] = 255;
    }
    const smoothed = applySelfieEnhanceRgba(skinFrame, w, h, 0.7, 0.1);
    expect(smoothed[3]).toBe(255);
    expect(smoothed[(8 * w + 8) * 4]).toBeGreaterThan(200);
  });
});
