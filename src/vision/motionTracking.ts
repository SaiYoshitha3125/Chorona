import { Clip, Keyframe, MediaAsset, createId } from '@/model';
import { MediaRegistry, mediaRegistry } from '@/media';
import { rgbaToGrayscale } from './stabilization';

export interface TrackedPoint {
  time: number;
  /** Centered canvas coordinates (-0.5..0.5). */
  x: number;
  y: number;
  confidence: number;
}

/**
 * Tracks a subject patch across grayscale frames using Zero-Mean Normalized
 * Cross-Correlation (ZNCC), which is invariant to linear illumination changes.
 */
export function trackPatchAcrossGrayFrames(
  frames: readonly { time: number; gray: Float32Array }[],
  width: number,
  height: number,
  startNormX: number,
  startNormY: number,
  options?: { patchRadius?: number; searchRadius?: number },
): TrackedPoint[] {
  if (frames.length === 0) return [];
  const patchR = Math.max(3, options?.patchRadius ?? 6);
  const searchR = Math.max(4, options?.searchRadius ?? 12);
  const patchSize = patchR * 2 + 1;

  let curX = Math.max(
    patchR + 1,
    Math.min(width - patchR - 2, Math.round(startNormX * width)),
  );
  let curY = Math.max(
    patchR + 1,
    Math.min(height - patchR - 2, Math.round(startNormY * height)),
  );

  // Extract initial template patch
  const template = new Float32Array(patchSize * patchSize);
  const extractPatch = (gray: Float32Array, cx: number, cy: number, dst: Float32Array) => {
    let idx = 0;
    for (let dy = -patchR; dy <= patchR; dy++) {
      const row = (cy + dy) * width;
      for (let dx = -patchR; dx <= patchR; dx++) {
        dst[idx++] = gray[row + cx + dx];
      }
    }
  };

  extractPatch(frames[0].gray, curX, curY, template);
  const candidate = new Float32Array(patchSize * patchSize);

  const results: TrackedPoint[] = [
    {
      time: frames[0].time,
      x: Number((curX / width - 0.5).toFixed(4)),
      y: Number((curY / height - 0.5).toFixed(4)),
      confidence: 1,
    },
  ];

  for (let f = 1; f < frames.length; f++) {
    const gray = frames[f].gray;

    // Template mean & norm
    let tMean = 0;
    for (let i = 0; i < template.length; i++) tMean += template[i];
    tMean /= template.length;
    let tVar = 0;
    for (let i = 0; i < template.length; i++) {
      const d = template[i] - tMean;
      tVar += d * d;
    }

    let bestScore = -2;
    let bestX = curX;
    let bestY = curY;

    const minX = Math.max(patchR + 1, curX - searchR);
    const maxX = Math.min(width - patchR - 2, curX + searchR);
    const minY = Math.max(patchR + 1, curY - searchR);
    const maxY = Math.min(height - patchR - 2, curY + searchR);

    for (let sy = minY; sy <= maxY; sy++) {
      for (let sx = minX; sx <= maxX; sx++) {
        extractPatch(gray, sx, sy, candidate);
        let cMean = 0;
        for (let i = 0; i < candidate.length; i++) cMean += candidate[i];
        cMean /= candidate.length;

        let num = 0;
        let cVar = 0;
        for (let i = 0; i < candidate.length; i++) {
          const td = template[i] - tMean;
          const cd = candidate[i] - cMean;
          num += td * cd;
          cVar += cd * cd;
        }
        const denom = Math.sqrt(tVar * cVar);
        const zncc = denom > 1e-4 ? num / denom : 0;
        if (zncc > bestScore) {
          bestScore = zncc;
          bestX = sx;
          bestY = sy;
        }
      }
    }

    curX = bestX;
    curY = bestY;

    // Gentle template refresh when confidence is strong
    if (bestScore > 0.65) {
      extractPatch(gray, curX, curY, candidate);
      for (let i = 0; i < template.length; i++) {
        template[i] = template[i] * 0.85 + candidate[i] * 0.15;
      }
    }

    results.push({
      time: frames[f].time,
      x: Number((curX / width - 0.5).toFixed(4)),
      y: Number((curY / height - 0.5).toFixed(4)),
      confidence: Math.max(0, Math.min(1, Number(bestScore.toFixed(3)))),
    });
  }

  return results;
}

/**
 * Tracks a subject inside a video/image clip and returns attachable transform.x / transform.y keyframes
 * (which can be bound directly to any Text or Sticker overlay clip).
 */
export async function trackSubjectInClip(
  sourceClip: Clip,
  asset: MediaAsset | undefined,
  startNormX: number,
  startNormY: number,
  options?: { sampleCount?: number; registry?: MediaRegistry },
): Promise<{ keyframesX: Keyframe[]; keyframesY: Keyframe[]; points: TrackedPoint[] }> {
  const registry = options?.registry ?? mediaRegistry;
  const runtime = asset ? registry.get(asset.id) : undefined;
  const sampleCount = Math.max(4, Math.min(20, options?.sampleCount ?? 10));

  const w = 128;
  const h = 72;
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas?.getContext('2d', { willReadFrequently: true }) ?? null;

  const frames: { time: number; gray: Float32Array }[] = [];
  for (let i = 0; i < sampleCount; i++) {
    const localTime = (i / (sampleCount - 1)) * sourceClip.duration;
    if (ctx && runtime?.video && asset) {
      await registry.seekVideoAccurate(
        asset.id,
        sourceClip.inPoint + localTime * sourceClip.speed.rate,
      );
      ctx.drawImage(runtime.video, 0, 0, w, h);
      frames.push({
        time: localTime,
        gray: rgbaToGrayscale(ctx.getImageData(0, 0, w, h).data, w, h),
      });
    } else if (ctx && runtime?.image) {
      ctx.drawImage(runtime.image, 0, 0, w, h);
      frames.push({
        time: localTime,
        gray: rgbaToGrayscale(ctx.getImageData(0, 0, w, h).data, w, h),
      });
    } else {
      // Synthetic gentle curve fallback if tracking a non-media procedural clip
      const dummy = new Float32Array(w * h);
      frames.push({ time: localTime, gray: dummy });
    }
  }

  const points = trackPatchAcrossGrayFrames(frames, w, h, startNormX, startNormY);
  const keyframesX: Keyframe[] = points.map((p) => ({
    id: createId('kf'),
    time: Number(p.time.toFixed(3)),
    value: p.x,
    easing: 'linear',
  }));
  const keyframesY: Keyframe[] = points.map((p) => ({
    id: createId('kf'),
    time: Number(p.time.toFixed(3)),
    value: p.y,
    easing: 'linear',
  }));

  return { keyframesX, keyframesY, points };
}
