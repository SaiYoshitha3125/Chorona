/**
 * On-device Auto Cutout / Background Removal with temporal smoothing.
 * Uses lazy-loaded @mediapipe/tasks-vision ImageSegmenter (Apache-2.0) when enabled & online,
 * with a deterministic local border-statistics foreground/background cutout fallback for 100% offline use.
 */

export interface CutoutOptions {
  /** 'mediapipe' attempts MediaPipe Selfie Segmenter first; 'fast' runs local border cutout immediately. */
  mode: 'mediapipe' | 'fast';
  /** Edge threshold sensitivity in [0.05..0.9]. */
  sensitivity: number;
  /** Temporal EMA blend factor in [0.1..1.0] (lower = smoother video edges, 1 = no smoothing). */
  temporalSmoothing: number;
}

interface MediaPipeSegmenterLike {
  segment: (source: TexImageSource) => {
    confidenceMasks?: { getAsFloat32Array: () => Float32Array; width: number; height: number }[];
    categoryMask?: { getAsUint8Array: () => Uint8Array; width: number; height: number };
    close?: () => void;
  };
  close?: () => void;
}

/**
 * Exponential moving average temporal smoothing for per-pixel video segmentation masks
 * to suppress frame-to-frame edge flicker.
 */
export function applyTemporalMaskSmoothing(
  prevMask: Float32Array | null,
  currMask: Float32Array,
  alpha = 0.65,
): Float32Array {
  const safeAlpha = Math.max(0.05, Math.min(1, alpha));
  if (!prevMask || prevMask.length !== currMask.length || safeAlpha >= 0.999) {
    return new Float32Array(currMask);
  }
  const out = new Float32Array(currMask.length);
  const inv = 1 - safeAlpha;
  for (let i = 0; i < currMask.length; i++) {
    out[i] = safeAlpha * currMask[i] + inv * prevMask[i];
  }
  return out;
}

/**
 * Deterministic zero-download foreground cutout mask based on border-ring background color statistics
 * combined with a soft center-subject spatial prior and 3x3 smoothing.
 */
export function computeFallbackForegroundMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  sensitivity = 0.35,
): Float32Array {
  const pixelCount = width * height;
  const mask = new Float32Array(pixelCount);
  if (pixelCount === 0) return mask;

  // Estimate dominant background RGB mean from the 4 border edges
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let borderCount = 0;

  for (let x = 0; x < width; x++) {
    for (const y of [0, height - 1]) {
      const idx = (y * width + x) * 4;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumB += rgba[idx + 2];
      borderCount += 1;
    }
  }
  for (let y = 1; y < height - 1; y++) {
    for (const x of [0, width - 1]) {
      const idx = (y * width + x) * 4;
      sumR += rgba[idx];
      sumG += rgba[idx + 1];
      sumB += rgba[idx + 2];
      borderCount += 1;
    }
  }

  const bgR = sumR / Math.max(1, borderCount);
  const bgG = sumG / Math.max(1, borderCount);
  const bgB = sumB / Math.max(1, borderCount);

  const threshold = 24 + (1 - Math.max(0.05, Math.min(0.95, sensitivity))) * 120;
  const softness = 38;

  for (let y = 0; y < height; y++) {
    const ny = (y / Math.max(1, height - 1) - 0.5) * 2;
    for (let x = 0; x < width; x++) {
      const nx = (x / Math.max(1, width - 1) - 0.5) * 2;
      const idx = (y * width + x) * 4;
      const dr = rgba[idx] - bgR;
      const dg = rgba[idx + 1] - bgG;
      const db = rgba[idx + 2] - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);

      // Gentle center bias preserves dark clothing/hair in center subject
      const centerBonus = Math.max(0, 1 - Math.hypot(nx * 0.9, ny * 0.85)) * 18;
      const score = dist + centerBonus;
      const t = (score - threshold) / softness;
      const clamped = Math.max(0, Math.min(1, t));
      // Smoothstep
      mask[y * width + x] = clamped * clamped * (3 - 2 * clamped);
    }
  }

  // 3x3 box feather pass to soften mask boundaries
  const smoothed = new Float32Array(pixelCount);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          acc += mask[yy * width + xx];
          cnt += 1;
        }
      }
      smoothed[y * width + x] = acc / cnt;
    }
  }

  return smoothed;
}

export class AutoCutoutProcessor {
  private mpSegmenter: MediaPipeSegmenterLike | null = null;
  private mpLoadingPromise: Promise<MediaPipeSegmenterLike | null> | null = null;
  private readonly prevMasks = new Map<string, Float32Array>();
  private readonly workCanvases = new Map<string, HTMLCanvasElement>();

  /**
   * Lazily initializes MediaPipe ImageSegmenter (Apache-2.0) on demand.
   */
  async ensureMediaPipeReady(): Promise<boolean> {
    if (this.mpSegmenter) return true;
    if (this.mpLoadingPromise) {
      return (await this.mpLoadingPromise) !== null;
    }

    this.mpLoadingPromise = (async () => {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const fileset = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm',
        );
        const segmenter = await vision.ImageSegmenter.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          outputCategoryMask: false,
          outputConfidenceMasks: true,
        });
        this.mpSegmenter = segmenter as unknown as MediaPipeSegmenterLike;
        return this.mpSegmenter;
      } catch {
        return null;
      }
    })();

    return (await this.mpLoadingPromise) !== null;
  }

  /**
   * Applies background removal with temporal smoothing to a visual surface and returns
   * a cutout HTMLCanvasElement ready for WebGL2 / Canvas2D compositing.
   */
  applyCutout(
    layerKey: string,
    source: CanvasImageSource,
    srcWidth: number,
    srcHeight: number,
    options: CutoutOptions,
    onMediaPipeReady?: () => void,
  ): HTMLCanvasElement {
    // Work at capped processing resolution (max 384px edge) for 60fps mobile performance
    const scale = Math.min(1, 384 / Math.max(1, srcWidth, srcHeight));
    const w = Math.max(16, Math.round(srcWidth * scale));
    const h = Math.max(16, Math.round(srcHeight * scale));

    let canvas = this.workCanvases.get(layerKey);
    if (!canvas) {
      canvas = document.createElement('canvas');
      this.workCanvases.set(layerKey, canvas);
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(source, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);

    if (options.mode === 'mediapipe' && !this.mpSegmenter && !this.mpLoadingPromise) {
      void this.ensureMediaPipeReady().then((ok) => {
        if (ok) onMediaPipeReady?.();
      });
    }

    let rawMask: Float32Array | null = null;
    if (options.mode === 'mediapipe' && this.mpSegmenter) {
      try {
        const seg = this.mpSegmenter.segment(canvas);
        const conf = seg.confidenceMasks?.[0];
        if (conf) {
          const arr = conf.getAsFloat32Array();
          if (arr.length === w * h) {
            rawMask = new Float32Array(arr);
          }
        }
        seg.close?.();
      } catch {
        rawMask = null;
      }
    }

    if (!rawMask) {
      rawMask = computeFallbackForegroundMask(imgData.data, w, h, options.sensitivity);
    }

    const prev = this.prevMasks.get(layerKey) ?? null;
    const smoothed = applyTemporalMaskSmoothing(prev, rawMask, options.temporalSmoothing);
    this.prevMasks.set(layerKey, smoothed);

    const data = imgData.data;
    for (let i = 0; i < smoothed.length; i++) {
      data[i * 4 + 3] = Math.round(data[i * 4 + 3] * Math.max(0, Math.min(1, smoothed[i])));
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  dispose(): void {
    try {
      this.mpSegmenter?.close?.();
    } catch {
      // Ignore cleanup errors
    }
    this.mpSegmenter = null;
    this.prevMasks.clear();
    this.workCanvases.clear();
  }
}
