import { SpeedCurvePreset, SpeedPoint } from './project';

export interface SpeedPresetMeta {
  id: Exclude<SpeedCurvePreset, 'custom'>;
  label: string;
  description: string;
  points: SpeedPoint[];
}

/**
 * Built-in NLE speed curve presets (positions in [0..1], speed multipliers in [0.1..100]).
 * Used directly by mapClipTimeToSourceTime() via exact trapezoidal integration.
 */
export const SPEED_CURVE_PRESETS: SpeedPresetMeta[] = [
  {
    id: 'none',
    label: 'Constant',
    description: 'Uniform playback speed across the entire clip.',
    points: [],
  },
  {
    id: 'montage',
    label: 'Montage',
    description: 'Slow intro ramping smoothly into high-energy action, then easing out.',
    points: [
      { position: 0, speed: 0.6 },
      { position: 0.25, speed: 0.7 },
      { position: 0.5, speed: 3.0 },
      { position: 0.75, speed: 2.2 },
      { position: 1, speed: 0.8 },
    ],
  },
  {
    id: 'hero',
    label: 'Hero',
    description: 'Fast ramp into dramatic slow-motion centerpiece, then accelerate out.',
    points: [
      { position: 0, speed: 3.5 },
      { position: 0.3, speed: 0.4 },
      { position: 0.7, speed: 0.4 },
      { position: 1, speed: 3.5 },
    ],
  },
  {
    id: 'bullet',
    label: 'Bullet',
    description: 'Rapid entry dropping abruptly into ultra-slow bullet-time.',
    points: [
      { position: 0, speed: 4.0 },
      { position: 0.2, speed: 4.0 },
      { position: 0.35, speed: 0.25 },
      { position: 0.85, speed: 0.25 },
      { position: 1, speed: 2.0 },
    ],
  },
  {
    id: 'jump-cut',
    label: 'Jump Cut',
    description: 'Alternating fast bursts and normal beats for rhythmic cuts.',
    points: [
      { position: 0, speed: 1.0 },
      { position: 0.22, speed: 4.5 },
      { position: 0.32, speed: 1.0 },
      { position: 0.62, speed: 4.5 },
      { position: 0.72, speed: 1.0 },
      { position: 1, speed: 1.0 },
    ],
  },
  {
    id: 'flash-in',
    label: 'Flash In',
    description: 'Ultra-fast whip entrance settling immediately into normal speed.',
    points: [
      { position: 0, speed: 5.5 },
      { position: 0.25, speed: 1.0 },
      { position: 1, speed: 1.0 },
    ],
  },
  {
    id: 'flash-out',
    label: 'Flash Out',
    description: 'Normal speed accelerating into a rapid whip exit.',
    points: [
      { position: 0, speed: 1.0 },
      { position: 0.75, speed: 1.0 },
      { position: 1, speed: 5.5 },
    ],
  },
];

export function getSpeedPresetPoints(preset: SpeedCurvePreset): SpeedPoint[] {
  const found = SPEED_CURVE_PRESETS.find((p) => p.id === preset);
  return found ? found.points.map((pt) => ({ ...pt })) : [];
}
