import { rgbaToGrayscale } from './stabilization';

export type SlowMotionMode = 'frame-blend' | 'optical-flow';

export interface OpticalFlowField {
  cols: number;
  rows: number;
  blockSize: number;
  /** Interleaved (vx, vy) motion vectors in pixels from prev -> next. */
  vectors: Float32Array;
}

/**
 * Simple linear frame blending between two consecutive RGBA frames at weight alpha in [0..1].
 */
export function blendFramesLinear(
  prevRgba: Uint8ClampedArray,
  nextRgba: Uint8ClampedArray,
  alpha: number,
): Uint8ClampedArray {
  const t = Math.max(0, Math.min(1, alpha));
  const inv = 1 - t;
  const out = new Uint8ClampedArray(prevRgba.length);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round(prevRgba[i] * inv + nextRgba[i] * t);
  }
  return out;
}

/**
 * Estimates coarse dense block optical flow (vx, vy) from prevGray -> nextGray.
 * Used for smooth optical-flow slow-motion interpolation without requiring GPU/ONNX downloads.
 * TODO(Phase 6 / Optional): Plug in an optional on-demand ONNX RIFE model when WebGPU is active.
 */
export function computeBlockOpticalFlow(
  prevGray: Float32Array,
  nextGray: Float32Array,
  width: number,
  height: number,
  blockSize = 8,
  searchRadius = 4,
): OpticalFlowField {
  const cols = Math.max(1, Math.ceil(width / blockSize));
  const rows = Math.max(1, Math.ceil(height / blockSize));
  const vectors = new Float32Array(cols * rows * 2);

  for (let by = 0; by < rows; by++) {
    const y0 = by * blockSize;
    const y1 = Math.min(height, y0 + blockSize);
    for (let bx = 0; bx < cols; bx++) {
      const x0 = bx * blockSize;
      const x1 = Math.min(width, x0 + blockSize);

      let bestSad = Number.POSITIVE_INFINITY;
      let bestVx = 0;
      let bestVy = 0;

      for (let vy = -searchRadius; vy <= searchRadius; vy++) {
        for (let vx = -searchRadius; vx <= searchRadius; vx++) {
          let sad = 0;
          let count = 0;
          for (let y = y0; y < y1; y += 2) {
            const ny = Math.max(0, Math.min(height - 1, y + vy));
            for (let x = x0; x < x1; x += 2) {
              const nx = Math.max(0, Math.min(width - 1, x + vx));
              sad += Math.abs(prevGray[y * width + x] - nextGray[ny * width + nx]);
              count += 1;
            }
          }
          const avgSad = sad / Math.max(1, count);
          if (avgSad < bestSad) {
            bestSad = avgSad;
            bestVx = vx;
            bestVy = vy;
          }
        }
      }

      const idx = (by * cols + bx) * 2;
      vectors[idx] = bestVx;
      vectors[idx + 1] = bestVy;
    }
  }

  return { cols, rows, blockSize, vectors };
}

function sampleRgbaBilinear(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
  ch: number,
): number {
  const cx = Math.max(0, Math.min(width - 1, x));
  const cy = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(width - 1, x0 + 1);
  const y1 = Math.min(height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;

  const p00 = rgba[(y0 * width + x0) * 4 + ch];
  const p10 = rgba[(y0 * width + x1) * 4 + ch];
  const p01 = rgba[(y1 * width + x0) * 4 + ch];
  const p11 = rgba[(y1 * width + x1) * 4 + ch];

  const top = p00 + (p10 - p00) * fx;
  const bot = p01 + (p11 - p01) * fx;
  return top + (bot - top) * fy;
}

/**
 * Bidirectional motion-compensated optical-flow frame interpolation at normalized time alpha in [0..1].
 */
export function interpolateFrameOpticalFlow(
  prevRgba: Uint8ClampedArray,
  nextRgba: Uint8ClampedArray,
  width: number,
  height: number,
  alpha: number,
): Uint8ClampedArray {
  const t = Math.max(0, Math.min(1, alpha));
  if (t <= 0.01) return new Uint8ClampedArray(prevRgba);
  if (t >= 0.99) return new Uint8ClampedArray(nextRgba);

  const prevGray = rgbaToGrayscale(prevRgba, width, height);
  const nextGray = rgbaToGrayscale(nextRgba, width, height);
  const flow = computeBlockOpticalFlow(prevGray, nextGray, width, height, 8, 4);

  const out = new Uint8ClampedArray(prevRgba.length);
  const inv = 1 - t;

  for (let y = 0; y < height; y++) {
    const by = Math.min(flow.rows - 1, Math.floor(y / flow.blockSize));
    for (let x = 0; x < width; x++) {
      const bx = Math.min(flow.cols - 1, Math.floor(x / flow.blockSize));
      const fIdx = (by * flow.cols + bx) * 2;
      const vx = flow.vectors[fIdx];
      const vy = flow.vectors[fIdx + 1];

      const px = x - t * vx;
      const py = y - t * vy;
      const nx = x + inv * vx;
      const ny = y + inv * vy;

      const outIdx = (y * width + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const sPrev = sampleRgbaBilinear(prevRgba, width, height, px, py, ch);
        const sNext = sampleRgbaBilinear(nextRgba, width, height, nx, ny, ch);
        out[outIdx + ch] = Math.round(sPrev * inv + sNext * t);
      }
    }
  }

  return out;
}

export interface AutoEnhanceResult {
  exposure: number;
  contrast: number;
  saturation: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
}

/**
 * Analyzes frame luminance distribution and gray-world RGB balance to compute
 * one-click Auto Enhance exposure and color grading parameters.
 */
export function computeAutoEnhanceParams(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): AutoEnhanceResult {
  const count = width * height;
  if (count === 0) {
    return { exposure: 0, contrast: 1, saturation: 1, highlights: 0, shadows: 0, temperature: 0, tint: 0 };
  }

  const hist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;

  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    const luma = Math.max(0, Math.min(255, Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)));
    hist[luma] += 1;
  }

  const percentile = (q: number) => {
    const target = count * q;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= target) return i / 255;
    }
    return 1;
  };

  const p05 = percentile(0.05);
  const p50 = percentile(0.5);
  const p95 = percentile(0.95);

  const exposure = Number(Math.max(-0.8, Math.min(0.8, (0.48 - p50) * 1.4)).toFixed(2));
  const dynamicSpan = Math.max(0.15, p95 - p05);
  const contrast = Number(Math.max(0.85, Math.min(1.35, 0.78 / dynamicSpan)).toFixed(2));
  const shadows = Number(Math.max(-0.2, Math.min(0.35, (0.14 - p05) * 1.2)).toFixed(2));
  const highlights = Number(Math.max(-0.3, Math.min(0.2, (0.88 - p95) * 0.8)).toFixed(2));

  // Gray-world white balance correction
  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const grayAvg = (meanR + meanG + meanB) / 3 + 1;
  const temperature = Number(
    Math.max(-0.35, Math.min(0.35, ((meanB - meanR) / grayAvg) * 0.45)).toFixed(2),
  );
  const tint = Number(
    Math.max(-0.25, Math.min(0.25, ((meanG - (meanR + meanB) * 0.5) / grayAvg) * 0.4)).toFixed(2),
  );

  return {
    exposure,
    contrast,
    saturation: 1.12,
    highlights,
    shadows,
    temperature,
    tint,
  };
}

/**
 * Skin-region-aware bilateral-like smoothing + gentle brightening for Selfie Enhancement.
 */
export function applySelfieEnhanceRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  smoothStrength = 0.55,
  brightenStrength = 0.12,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  const smooth = Math.max(0, Math.min(1, smoothStrength));
  const brighten = Math.max(0, Math.min(0.5, brightenStrength));
  if (smooth <= 0.01 && brighten <= 0.01) return out;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin = cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
      if (!isSkin) continue;

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let wSum = 0;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nIdx = ((y + dy) * width + (x + dx)) * 4;
          const dr = rgba[nIdx] - r;
          const dg = rgba[nIdx + 1] - g;
          const db = rgba[nIdx + 2] - b;
          // Range weight preserves sharp edges (eyes, brows, lips)
          const colorDistSq = dr * dr + dg * dg + db * db;
          const w = Math.exp(-colorDistSq / 1800);
          accR += rgba[nIdx] * w;
          accG += rgba[nIdx + 1] * w;
          accB += rgba[nIdx + 2] * w;
          wSum += w;
        }
      }

      const smR = accR / wSum;
      const smG = accG / wSum;
      const smB = accB / wSum;
      const boost = 1 + brighten * 0.45;

      out[idx] = Math.min(255, Math.round((r * (1 - smooth) + smR * smooth) * boost));
      out[idx + 1] = Math.min(255, Math.round((g * (1 - smooth) + smG * smooth) * boost));
      out[idx + 2] = Math.min(255, Math.round((b * (1 - smooth) + smB * smooth) * boost));
    }
  }

  return out;
}
