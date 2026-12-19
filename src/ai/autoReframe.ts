import {
  ASPECT_RATIO_DIMENSIONS,
  Clip,
  Keyframe,
  MediaAsset,
  createId,
} from '@/model';
import { MediaRegistry, computeFitScale, mediaRegistry } from '@/media';

export type ReframeTargetAspect = '9:16' | '1:1' | '16:9';

export interface SubjectSample {
  /** Clip-local time in seconds. */
  time: number;
  /** Detected subject horizontal center in [0..1] media UV space. */
  cx: number;
  /** Detected subject vertical center in [0..1] media UV space. */
  cy: number;
}

export interface AutoReframeResult {
  targetAspect: ReframeTargetAspect;
  canvasWidth: number;
  canvasHeight: number;
  coverScale: number;
  keyframesX: Keyframe[];
  keyframesY: Keyframe[];
  samplesAnalyzed: number;
  detectorUsed: 'mediapipe-face' | 'saliency-tracker';
}

/**
 * Smooths raw subject tracking centroids using exponential moving average + velocity clamping
 * so the virtual camera pans cinematically without jitter.
 */
export function smoothReframePath(
  samples: readonly SubjectSample[],
  smoothing = 0.3,
  maxVelPerSec = 0.45,
): SubjectSample[] {
  if (samples.length <= 1) {
    return samples.map((s) => ({ ...s }));
  }

  const alpha = Math.max(0.05, Math.min(1, smoothing));
  const out: SubjectSample[] = [{ ...samples[0] }];

  for (let i = 1; i < samples.length; i++) {
    const prev = out[i - 1];
    const curr = samples[i];
    const dt = Math.max(0.05, curr.time - prev.time);
    const maxStep = maxVelPerSec * dt;

    const emaX = prev.cx + alpha * (curr.cx - prev.cx);
    const emaY = prev.cy + alpha * (curr.cy - prev.cy);

    const dx = Math.max(-maxStep, Math.min(maxStep, emaX - prev.cx));
    const dy = Math.max(-maxStep, Math.min(maxStep, emaY - prev.cy));

    out.push({
      time: curr.time,
      cx: Math.max(0.05, Math.min(0.95, prev.cx + dx)),
      cy: Math.max(0.05, Math.min(0.95, prev.cy + dy)),
    });
  }

  return out;
}

/**
 * Fast offline subject centroid detector combining warm skin-tone likelihood
 * and horizontal/vertical luminance edge-energy weighting.
 */
export function detectSubjectCenterFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): { cx: number; cy: number } {
  if (width < 3 || height < 3) return { cx: 0.5, cy: 0.5 };

  let weightedX = 0;
  let weightedY = 0;
  let totalWeight = 0;

  for (let y = 1; y < height - 1; y += 2) {
    for (let x = 1; x < width - 1; x += 2) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];

      // Horizontal + vertical gradient magnitude (edge saliency)
      const rightIdx = idx + 4;
      const downIdx = idx + width * 4;
      const gx =
        Math.abs(rgba[rightIdx] - r) +
        Math.abs(rgba[rightIdx + 1] - g) +
        Math.abs(rgba[rightIdx + 2] - b);
      const gy =
        Math.abs(rgba[downIdx] - r) +
        Math.abs(rgba[downIdx + 1] - g) +
        Math.abs(rgba[downIdx + 2] - b);
      const edgeWeight = (gx + gy) / 765;

      // Simple YCbCr skin-tone prior boosts faces/people
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin = cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 ? 1.8 : 0;

      const weight = edgeWeight + isSkin;
      if (weight > 0.08) {
        weightedX += (x / width) * weight;
        weightedY += (y / height) * weight;
        totalWeight += weight;
      }
    }
  }

  if (totalWeight <= 1e-4) {
    return { cx: 0.5, cy: 0.5 };
  }

  return {
    cx: Math.max(0.1, Math.min(0.9, weightedX / totalWeight)),
    cy: Math.max(0.1, Math.min(0.9, weightedY / totalWeight)),
  };
}

interface MediaPipeFaceDetectorLike {
  detect: (source: TexImageSource) => {
    detections?: {
      boundingBox?: { originX: number; originY: number; width: number; height: number };
    }[];
  };
  close?: () => void;
}

async function tryCreateMediaPipeFaceDetector(): Promise<MediaPipeFaceDetectorLike | null> {
  try {
    const vision = await import('@mediapipe/tasks-vision');
    const fileset = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm',
    );
    const detector = await vision.FaceDetector.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite',
      },
      runningMode: 'IMAGE',
    });
    return detector as unknown as MediaPipeFaceDetectorLike;
  } catch {
    return null;
  }
}

/**
 * Analyzes a video or image clip and generates smoothed pan keyframes + cover scale
 * to reframe the subject for 9:16, 1:1, or 16:9 canvases.
 */
export async function computeAutoReframeForClip(
  clip: Clip,
  asset: MediaAsset | undefined,
  targetAspect: ReframeTargetAspect,
  options?: {
    useMediaPipe?: boolean;
    sampleCount?: number;
    registry?: MediaRegistry;
  },
): Promise<AutoReframeResult> {
  const { width: canvasWidth, height: canvasHeight } = ASPECT_RATIO_DIMENSIONS[targetAspect];
  const mediaW = asset?.width ?? 1280;
  const mediaH = asset?.height ?? 720;

  // Cover scale fills the target canvas without black letterbox bars
  const coverScale = Math.max(
    canvasWidth / Math.max(1, mediaW),
    canvasHeight / Math.max(1, mediaH),
    computeFitScale(mediaW, mediaH, canvasWidth, canvasHeight),
  );

  const scaledW = mediaW * coverScale;
  const scaledH = mediaH * coverScale;
  const maxPanX = Math.max(0, (scaledW - canvasWidth) / (2 * canvasWidth));
  const maxPanY = Math.max(0, (scaledH - canvasHeight) / (2 * canvasHeight));

  const registry = options?.registry ?? mediaRegistry;
  const runtime = asset ? registry.get(asset.id) : undefined;
  const sampleCount = Math.max(2, Math.min(16, options?.sampleCount ?? (asset?.kind === 'video' ? 8 : 2)));

  let detector: MediaPipeFaceDetectorLike | null = null;
  if (options?.useMediaPipe) {
    detector = await tryCreateMediaPipeFaceDetector();
  }

  const rawSamples: SubjectSample[] = [];
  const scratchW = 160;
  const scratchH = Math.max(90, Math.round((mediaH / Math.max(1, mediaW)) * 160));
  const scratch = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (scratch) {
    scratch.width = scratchW;
    scratch.height = scratchH;
  }
  const sctx = scratch?.getContext('2d', { willReadFrequently: true }) ?? null;

  try {
    for (let i = 0; i < sampleCount; i++) {
      const localTime = sampleCount === 1 ? 0 : (i / (sampleCount - 1)) * clip.duration;
      let cx = 0.5;
      let cy = 0.5;

      if (runtime && scratch && sctx) {
        if (runtime.video && asset) {
          await registry.seekVideoAccurate(asset.id, clip.inPoint + localTime * clip.speed.rate);
          sctx.drawImage(runtime.video, 0, 0, scratchW, scratchH);
        } else if (runtime.image) {
          sctx.drawImage(runtime.image, 0, 0, scratchW, scratchH);
        }

        let faceFound = false;
        if (detector) {
          try {
            const det = detector.detect(scratch);
            const box = det.detections?.[0]?.boundingBox;
            if (box) {
              cx = (box.originX + box.width * 0.5) / scratchW;
              cy = (box.originY + box.height * 0.5) / scratchH;
              faceFound = true;
            }
          } catch {
            faceFound = false;
          }
        }

        if (!faceFound) {
          const imgData = sctx.getImageData(0, 0, scratchW, scratchH);
          const centroid = detectSubjectCenterFromRgba(imgData.data, scratchW, scratchH);
          cx = centroid.cx;
          cy = centroid.cy;
        }
      }

      rawSamples.push({ time: Number(localTime.toFixed(3)), cx, cy });
    }
  } finally {
    detector?.close?.();
  }

  const smoothed = smoothReframePath(rawSamples, 0.35, 0.45);

  const keyframesX: Keyframe[] = smoothed.map((pt) => {
    // Shift layer opposite to subject offset from center, clamped to avoid exposing edges
    const desiredX = (0.5 - pt.cx) * (scaledW / canvasWidth);
    const clampedX = Math.max(-maxPanX, Math.min(maxPanX, desiredX));
    return {
      id: createId('kf'),
      time: pt.time,
      value: Number(clampedX.toFixed(4)),
      easing: 'ease-in-out',
    };
  });

  const keyframesY: Keyframe[] = smoothed.map((pt) => {
    const desiredY = (0.5 - pt.cy) * (scaledH / canvasHeight);
    const clampedY = Math.max(-maxPanY, Math.min(maxPanY, desiredY));
    return {
      id: createId('kf'),
      time: pt.time,
      value: Number(clampedY.toFixed(4)),
      easing: 'ease-in-out',
    };
  });

  return {
    targetAspect,
    canvasWidth,
    canvasHeight,
    coverScale: Number(coverScale.toFixed(4)),
    keyframesX,
    keyframesY,
    samplesAnalyzed: smoothed.length,
    detectorUsed: detector ? 'mediapipe-face' : 'saliency-tracker',
  };
}
