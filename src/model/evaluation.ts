import { Clip, EasingPreset, Keyframe, Project, SpeedPoint } from './project';

/**
 * Evaluates a 1D cubic Bezier curve B(u) with endpoints P0 = 0 and P3 = 1.
 */
function sampleBezier(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

/**
 * Derivative dB/du of the 1D cubic Bezier curve.
 */
function sampleBezierDerivative(u: number, p1: number, p2: number): number {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

/**
 * Evaluates a CSS/NLE-standard cubic bezier timing function (x1, y1, x2, y2)
 * for normalized time t in [0, 1].
 *
 * Uses Newton-Raphson iteration with a guaranteed bisection fallback so it is
 * strictly deterministic and always converges even on steep curves.
 */
export function evaluateCubicBezier(
  t: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  // Fast path for linear curves
  if (x1 === y1 && x2 === y2) {
    return t;
  }

  let u = t;
  for (let i = 0; i < 8; i++) {
    const x = sampleBezier(u, x1, x2) - t;
    if (Math.abs(x) < 1e-6) {
      return sampleBezier(u, y1, y2);
    }
    const dx = sampleBezierDerivative(u, x1, x2);
    if (Math.abs(dx) < 1e-6) break;
    u -= x / dx;
  }

  // Fallback bisection in [0, 1]
  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 20; i++) {
    const x = sampleBezier(u, x1, x2);
    if (Math.abs(x - t) < 1e-6) break;
    if (x < t) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }

  return sampleBezier(u, y1, y2);
}

/**
 * Applies an easing preset (or custom cubic bezier) to normalized progress t in [0, 1].
 */
export function applyEasing(
  t: number,
  easing: EasingPreset,
  bezier?: [number, number, number, number],
): number {
  const clamped = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return clamped;
    case 'hold':
      return clamped >= 1 ? 1 : 0;
    case 'ease-in':
      return evaluateCubicBezier(clamped, 0.42, 0, 1, 1);
    case 'ease-out':
      return evaluateCubicBezier(clamped, 0, 0, 0.58, 1);
    case 'ease-in-out':
      return evaluateCubicBezier(clamped, 0.42, 0, 0.58, 1);
    case 'bezier': {
      const [x1, y1, x2, y2] = bezier ?? [0.25, 0.1, 0.25, 1];
      return evaluateCubicBezier(clamped, x1, y1, x2, y2);
    }
  }
}

/**
 * Deterministically evaluates a keyframe track at clip-local time (seconds).
 * Returns fallbackValue when no keyframes exist.
 */
export function evaluateKeyframes(
  keyframes: readonly Keyframe[] | undefined,
  localTime: number,
  fallbackValue: number,
): number {
  if (!keyframes || keyframes.length === 0) {
    return fallbackValue;
  }

  // Defensive sort without mutating caller array
  const sorted =
    keyframes.length === 1
      ? keyframes
      : [...keyframes].sort((a, b) => a.time - b.time);

  const first = sorted[0];
  if (localTime <= first.time) {
    return first.value;
  }

  const last = sorted[sorted.length - 1];
  if (localTime >= last.time) {
    return last.value;
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = b.time - a.time;
      if (span <= 0) return b.value;
      const rawT = (localTime - a.time) / span;
      const easedT = applyEasing(rawT, a.easing, a.bezier);
      return a.value + (b.value - a.value) * easedT;
    }
  }

  return last.value;
}

/**
 * Integrates a piecewise-linear speed curve from normalized position 0 to `targetPos` in [0, 1].
 * Returns the integral of speed(p) dp over [0, targetPos].
 */
export function integrateSpeedCurve(points: readonly SpeedPoint[], targetPos: number): number {
  const clampedTarget = Math.max(0, Math.min(1, targetPos));
  if (points.length === 0 || clampedTarget <= 0) {
    return 0;
  }

  const sorted = [...points].sort((a, b) => a.position - b.position);
  const normalized: SpeedPoint[] = [];

  if (sorted[0].position > 0) {
    normalized.push({ position: 0, speed: sorted[0].speed });
  }
  normalized.push(...sorted);
  if (normalized[normalized.length - 1].position < 1) {
    normalized.push({
      position: 1,
      speed: normalized[normalized.length - 1].speed,
    });
  }

  let area = 0;
  for (let i = 0; i < normalized.length - 1; i++) {
    const p0 = normalized[i];
    const p1 = normalized[i + 1];
    if (clampedTarget <= p0.position) break;

    const segEnd = Math.min(clampedTarget, p1.position);
    const segSpan = p1.position - p0.position;
    if (segSpan <= 0) continue;

    const frac = (segEnd - p0.position) / segSpan;
    const speedAtEnd = p0.speed + (p1.speed - p0.speed) * frac;
    const dx = segEnd - p0.position;
    // Exact trapezoid area under linear speed segment
    area += 0.5 * (p0.speed + speedAtEnd) * dx;
  }

  return area;
}

/**
 * Maps clip-local timeline time (0..clip.duration) to source media time (inPoint..outPoint).
 * Handles constant speed, piecewise speed curves, and reverse playback deterministically.
 */
export function mapClipTimeToSourceTime(clip: Clip, localTime: number): number {
  const clampedLocal = Math.max(0, Math.min(clip.duration, localTime));
  const sourceSpan = Math.max(0, clip.outPoint - clip.inPoint);
  if (clip.duration <= 0 || sourceSpan <= 0) {
    return clip.inPoint;
  }

  let sourceOffset: number;
  if (clip.speed.curve.length >= 2) {
    const normT = clampedLocal / clip.duration;
    const totalArea = integrateSpeedCurve(clip.speed.curve, 1);
    const partialArea = integrateSpeedCurve(clip.speed.curve, normT);
    const ratio = totalArea > 0 ? partialArea / totalArea : normT;
    sourceOffset = ratio * sourceSpan;
  } else {
    const rate = Math.max(0.1, Math.min(100, clip.speed.rate));
    sourceOffset = Math.min(sourceSpan, clampedLocal * rate);
  }

  if (clip.speed.reverse) {
    return Math.max(clip.inPoint, clip.outPoint - sourceOffset);
  }
  return Math.min(clip.outPoint, clip.inPoint + sourceOffset);
}

/**
 * Computes the total duration of a project in seconds based on the latest clip end.
 */
export function getProjectDuration(project: Project): number {
  let maxEnd = 0;
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const end = clip.timelineStart + clip.duration;
      if (end > maxEnd) {
        maxEnd = end;
      }
    }
  }
  return maxEnd;
}

/**
 * Detects whether a compound clip references itself directly or transitively.
 */
export function hasCompoundCycle(project: Project, startCompoundId: string): boolean {
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function dfs(compoundId: string): boolean {
    if (visiting.has(compoundId)) return true;
    if (visited.has(compoundId)) return false;

    const def = project.compoundClips[compoundId];
    if (!def) return false;

    visiting.add(compoundId);
    for (const track of def.tracks) {
      for (const clip of track.clips) {
        if (clip.source.kind === 'compound') {
          if (dfs(clip.source.compoundId)) {
            return true;
          }
        }
      }
    }
    visiting.delete(compoundId);
    visited.add(compoundId);
    return false;
  }

  return dfs(startCompoundId);
}
