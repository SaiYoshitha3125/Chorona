export type AvatarViseme = 'closed' | 'aa' | 'ee' | 'oo' | 'fv';

export interface LipSyncFramePose {
  timeSec: number;
  /** Jaw openness in [0, 1]. */
  jawOpen: number;
  /** Horizontal mouth stretch in [0, 1]. */
  mouthWidth: number;
  viseme: AvatarViseme;
  /** Eyelid blink closure in [0, 1]. */
  blink: number;
  /** Subtle head tilt in degrees. */
  headTiltDeg: number;
  /** Subtle vertical head bob in normalized height units. */
  headBobNorm: number;
}

export interface AvatarRigConfig {
  /** Normalized mouth center X in [0, 1] (default 0.5). */
  mouthX: number;
  /** Normalized mouth center Y in [0, 1] (default 0.67). */
  mouthY: number;
  /** Normalized eye row Y in [0, 1] (default 0.44). */
  eyeY: number;
  /** Mouth width scale relative to canvas width (default 0.14). */
  mouthScale: number;
  backgroundColor: string;
}

export const DEFAULT_AVATAR_RIG: AvatarRigConfig = {
  mouthX: 0.5,
  mouthY: 0.67,
  eyeY: 0.44,
  mouthScale: 0.14,
  backgroundColor: '#0f172a',
};

/**
 * Analyzes mono PCM audio into a deterministic frame-by-frame lip-sync pose sequence:
 * - RMS envelope -> jawOpen
 * - Zero-crossing rate (high-frequency energy) -> mouthWidth & viseme classification
 * - Periodic blink & natural head-nod oscillation synchronized with vocal energy
 */
export function extractLipSyncTimeline(
  pcm: Float32Array,
  sampleRate: number,
  fps = 24,
): LipSyncFramePose[] {
  const safeFps = Math.max(8, Math.min(60, Math.round(fps)));
  const totalFrames = Math.max(1, Math.round((pcm.length / Math.max(1, sampleRate)) * safeFps));
  const poses: LipSyncFramePose[] = [];

  let smoothJaw = 0;
  let smoothWidth = 0.5;

  for (let f = 0; f < totalFrames; f++) {
    const start = Math.floor((f * sampleRate) / safeFps);
    const end = Math.min(pcm.length, Math.max(start + 1, Math.floor(((f + 1) * sampleRate) / safeFps)));
    let sumSq = 0;
    let zeroCrossings = 0;
    for (let i = start; i < end; i++) {
      const s = pcm[i];
      sumSq += s * s;
      if (i > start && (s >= 0) !== (pcm[i - 1] >= 0)) {
        zeroCrossings++;
      }
    }
    const count = Math.max(1, end - start);
    const rms = Math.sqrt(sumSq / count);
    const zcr = zeroCrossings / count; // higher for sibilants/ee, lower for oo/aa

    const rawJaw = Math.min(1, rms * 3.4);
    const rawWidth = Math.max(0.25, Math.min(1, 0.35 + zcr * 2.2));
    smoothJaw = smoothJaw * 0.45 + rawJaw * 0.55;
    smoothWidth = smoothWidth * 0.5 + rawWidth * 0.5;

    let viseme: AvatarViseme = 'closed';
    if (smoothJaw < 0.08) {
      viseme = 'closed';
    } else if (zcr > 0.22) {
      viseme = smoothJaw > 0.35 ? 'ee' : 'fv';
    } else if (zcr < 0.08) {
      viseme = 'oo';
    } else {
      viseme = 'aa';
    }

    const timeSec = Number((f / safeFps).toFixed(3));
    // Natural blink every ~3.4 seconds lasting 0.14 seconds
    const blinkPhase = timeSec % 3.4;
    const blink =
      blinkPhase > 3.24 ? Math.sin(((blinkPhase - 3.24) / 0.16) * Math.PI) : 0;

    const headTiltDeg = Number((Math.sin(timeSec * 1.9) * (1.2 + smoothJaw * 2.1)).toFixed(2));
    const headBobNorm = Number((Math.sin(timeSec * 3.6) * smoothJaw * 0.012).toFixed(4));

    poses.push({
      timeSec,
      jawOpen: Number(smoothJaw.toFixed(3)),
      mouthWidth: Number(smoothWidth.toFixed(3)),
      viseme,
      blink: Number(Math.max(0, Math.min(1, blink)).toFixed(3)),
      headTiltDeg,
      headBobNorm,
    });
  }

  return poses;
}

/**
 * Deterministically renders a 2D lip-synced avatar frame onto a Canvas 2D context.
 * Accepts either a user portrait image or falls back to a built-in CC0 illustrated portrait.
 */
export function renderLipSyncAvatarFrame(
  ctx: CanvasRenderingContext2D,
  sourceImage: CanvasImageSource | null,
  width: number,
  height: number,
  pose: LipSyncFramePose,
  config: AvatarRigConfig = DEFAULT_AVATAR_RIG,
): void {
  ctx.save();
  ctx.fillStyle = config.backgroundColor;
  ctx.fillRect(0, 0, width, height);

  // Subtle head motion transform anchored near neck
  ctx.translate(width * 0.5, height * 0.85);
  ctx.rotate((pose.headTiltDeg * Math.PI) / 180);
  ctx.translate(-width * 0.5, -height * 0.85 + pose.headBobNorm * height);

  if (sourceImage) {
    ctx.drawImage(sourceImage, 0, 0, width, height);
  } else {
    // Original CC0 geometric vector portrait (used when no custom image uploaded yet)
    const cx = width * 0.5;
    const cy = height * 0.52;
    const r = Math.min(width, height) * 0.34;

    // Shoulders
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.ellipse(cx, height * 0.96, r * 1.45, r * 0.72, 0, Math.PI, 0);
    ctx.fill();

    // Head silhouette
    const skinGrad = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    skinGrad.addColorStop(0, '#fcd5b5');
    skinGrad.addColorStop(1, '#e8a87c');
    ctx.fillStyle = skinGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 0.88, r * 1.05, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hair arc
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(cx, cy - r * 0.48, r * 0.92, r * 0.65, 0, Math.PI, 0);
    ctx.fill();

    // Eyes
    const eyeY = height * config.eyeY;
    const eyeOffsetX = r * 0.34;
    const eyeOpenH = Math.max(1.5, r * 0.1 * (1 - pose.blink * 0.92));
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.ellipse(cx - eyeOffsetX, eyeY, r * 0.1, eyeOpenH, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + eyeOffsetX, eyeY, r * 0.1, eyeOpenH, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Animated 2D Lip-Sync Mouth Overlay
  const mx = width * config.mouthX;
  const my = height * config.mouthY;
  const baseW = width * config.mouthScale;
  const mw =
    pose.viseme === 'oo'
      ? baseW * 0.48
      : pose.viseme === 'ee'
        ? baseW * 0.95
        : baseW * (0.62 + pose.mouthWidth * 0.32);
  const mh = Math.max(2.5, baseW * 0.08 + pose.jawOpen * baseW * 0.56);

  // Outer lip contour
  ctx.fillStyle = '#9f3a4b';
  ctx.beginPath();
  ctx.ellipse(mx, my, mw * 0.58, mh * 0.62 + 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Inner oral cavity
  ctx.fillStyle = '#2b0b12';
  ctx.beginPath();
  ctx.ellipse(mx, my, mw * 0.48, mh * 0.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Upper teeth highlight when jaw opens
  if (pose.jawOpen > 0.16) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(mx, my - mh * 0.24, mw * 0.34, Math.min(mh * 0.22, 6), 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tongue hint on wide vowels
  if (pose.jawOpen > 0.32 && (pose.viseme === 'aa' || pose.viseme === 'oo')) {
    ctx.fillStyle = '#d95d6e';
    ctx.beginPath();
    ctx.ellipse(mx, my + mh * 0.26, mw * 0.28, mh * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}
