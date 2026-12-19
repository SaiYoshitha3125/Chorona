import { Clip, Keyframe, MediaAsset, createId } from '@/model';
import { MediaRegistry, mediaRegistry } from '@/media';

export interface FrameDelta {
  time: number;
  dx: number;
  dy: number;
}

export interface StabilizationResult {
  keyframesX: Keyframe[];
  keyframesY: Keyframe[];
  autoCropScale: number;
  framesAnalyzed: number;
  maxCompensation: number;
}

/**
 * Converts RGBA8 pixel data into normalized [0..255] BT.709 grayscale luminance.
 */
export function rgbaToGrayscale(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Float32Array {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
  }
  return gray;
}

/**
 * Estimates global inter-frame camera translation (dx, dy) in normalized frame units
 * using multi-patch block matching with component-wise median outlier rejection.
 * (Pure TypeScript, zero external WASM required; runs deterministically offline.)
 */
export function estimateFrameTranslation(
  prevGray: Float32Array,
  nextGray: Float32Array,
  width: number,
  height: number,
  maxShiftPx = 8,
): { dx: number; dy: number } {
  const patchRadius = 5;
  const margin = maxShiftPx + patchRadius + 2;
  if (width <= margin * 2 || height <= margin * 2) {
    return { dx: 0, dy: 0 };
  }

  const dxs: number[] = [];
  const dys: number[] = [];
  const gridCols = 4;
  const gridRows = 3;

  for (let gy = 0; gy < gridRows; gy++) {
    const cy = Math.round(
      margin + ((height - margin * 2) * (gy + 0.5)) / gridRows,
    );
    for (let gx = 0; gx < gridCols; gx++) {
      const cx = Math.round(
        margin + ((width - margin * 2) * (gx + 0.5)) / gridCols,
      );

      // Skip flat low-texture patches (low variance -> unreliable match)
      let mean = 0;
      let count = 0;
      for (let py = -patchRadius; py <= patchRadius; py += 2) {
        for (let px = -patchRadius; px <= patchRadius; px += 2) {
          mean += prevGray[(cy + py) * width + (cx + px)];
          count += 1;
        }
      }
      mean /= Math.max(1, count);
      let variance = 0;
      for (let py = -patchRadius; py <= patchRadius; py += 2) {
        for (let px = -patchRadius; px <= patchRadius; px += 2) {
          const d = prevGray[(cy + py) * width + (cx + px)] - mean;
          variance += d * d;
        }
      }
      if (variance / Math.max(1, count) < 12) continue;

      let bestSad = Number.POSITIVE_INFINITY;
      let bestDx = 0;
      let bestDy = 0;

      for (let sy = -maxShiftPx; sy <= maxShiftPx; sy++) {
        for (let sx = -maxShiftPx; sx <= maxShiftPx; sx++) {
          let sad = 0;
          for (let py = -patchRadius; py <= patchRadius; py += 2) {
            const rowPrev = (cy + py) * width;
            const rowNext = (cy + py + sy) * width;
            for (let px = -patchRadius; px <= patchRadius; px += 2) {
              sad += Math.abs(
                prevGray[rowPrev + cx + px] - nextGray[rowNext + cx + px + sx],
              );
            }
          }
          if (sad < bestSad) {
            bestSad = sad;
            bestDx = sx;
            bestDy = sy;
          }
        }
      }

      dxs.push(bestDx);
      dys.push(bestDy);
    }
  }

  if (dxs.length === 0) return { dx: 0, dy: 0 };

  dxs.sort((a, b) => a - b);
  dys.sort((a, b) => a - b);
  const mid = Math.floor(dxs.length / 2);
  return {
    dx: dxs[mid] / width,
    dy: dys[mid] / height,
  };
}

/**
 * Integrates raw inter-frame motion deltas into a cumulative camera trajectory,
 * smooths with a Gaussian kernel, computes stabilizing compensation offsets,
 * and derives the required auto-crop zoom multiplier so black edges never appear.
 */
export function computeStabilizationKeyframes(
  deltas: readonly FrameDelta[],
  options?: { smoothingRadius?: number; autoCropLevel?: number },
): StabilizationResult {
  const radius = Math.max(1, Math.round(options?.smoothingRadius ?? 3));
  const autoCropLevel = Math.max(0, Math.min(1.5, options?.autoCropLevel ?? 1.0));

  if (deltas.length === 0) {
    return {
      keyframesX: [],
      keyframesY: [],
      autoCropScale: 1,
      framesAnalyzed: 0,
      maxCompensation: 0,
    };
  }

  // Cumulative camera trajectory
  const pathX: number[] = [];
  const pathY: number[] = [];
  let accX = 0;
  let accY = 0;
  for (const d of deltas) {
    accX += d.dx;
    accY += d.dy;
    pathX.push(accX);
    pathY.push(accY);
  }

  // Gaussian-weighted moving average of trajectory
  const sigma = Math.max(0.8, radius * 0.55);
  const compX: number[] = [];
  const compY: number[] = [];
  let maxComp = 0;

  for (let i = 0; i < deltas.length; i++) {
    let wSum = 0;
    let sx = 0;
    let sy = 0;
    for (let k = -radius; k <= radius; k++) {
      const idx = Math.max(0, Math.min(deltas.length - 1, i + k));
      const w = Math.exp(-(k * k) / (2 * sigma * sigma));
      sx += pathX[idx] * w;
      sy += pathY[idx] * w;
      wSum += w;
    }
    const smoothX = sx / wSum;
    const smoothY = sy / wSum;

    // Stabilizing shift moves frame opposite to high-frequency camera shake
    const cx = Math.max(-0.18, Math.min(0.18, smoothX - pathX[i]));
    const cy = Math.max(-0.18, Math.min(0.18, smoothY - pathY[i]));
    compX.push(cx);
    compY.push(cy);
    maxComp = Math.max(maxComp, Math.abs(cx), Math.abs(cy));
  }

  const autoCropScale = Number((1 + 2.1 * maxComp * autoCropLevel).toFixed(4));

  const keyframesX: Keyframe[] = deltas.map((d, i) => ({
    id: createId('kf'),
    time: Number(d.time.toFixed(3)),
    value: Number(compX[i].toFixed(4)),
    easing: 'linear',
  }));
  const keyframesY: Keyframe[] = deltas.map((d, i) => ({
    id: createId('kf'),
    time: Number(d.time.toFixed(3)),
    value: Number(compY[i].toFixed(4)),
    easing: 'linear',
  }));

  return {
    keyframesX,
    keyframesY,
    autoCropScale,
    framesAnalyzed: deltas.length,
    maxCompensation: Number(maxComp.toFixed(4)),
  };
}

/**
 * Analyzes a video clip across sampled frames and produces stabilization keyframes + auto-crop zoom.
 */
export async function stabilizeVideoClip(
  clip: Clip,
  asset: MediaAsset | undefined,
  options?: {
    sampleCount?: number;
    smoothingRadius?: number;
    autoCropLevel?: number;
    registry?: MediaRegistry;
  },
): Promise<StabilizationResult> {
  const registry = options?.registry ?? mediaRegistry;
  const runtime = asset ? registry.get(asset.id) : undefined;
  const sampleCount = Math.max(4, Math.min(24, options?.sampleCount ?? 12));

  const w = 128;
  const h = 72;
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;

  const deltas: FrameDelta[] = [];
  let prevGray: Float32Array | null = null;

  for (let i = 0; i < sampleCount; i++) {
    const localTime = (i / (sampleCount - 1)) * clip.duration;
    let dx = 0;
    let dy = 0;

    if (runtime?.video && asset && ctx) {
      await registry.seekVideoAccurate(asset.id, clip.inPoint + localTime * clip.speed.rate);
      ctx.drawImage(runtime.video, 0, 0, w, h);
      const currGray = rgbaToGrayscale(ctx.getImageData(0, 0, w, h).data, w, h);
      if (prevGray) {
        const est = estimateFrameTranslation(prevGray, currGray, w, h, 8);
        dx = est.dx;
        dy = est.dy;
      }
      prevGray = currGray;
    }

    deltas.push({ time: localTime, dx, dy });
  }

  return computeStabilizationKeyframes(deltas, {
    smoothingRadius: options?.smoothingRadius ?? 3,
    autoCropLevel: options?.autoCropLevel ?? 1.0,
  });
}
