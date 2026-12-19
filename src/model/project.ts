/**
 * Core JSON-serializable Project Model for Chorona.
 *
 * Hierarchy:
 *   Project -> Track[] (video, overlay, audio, text, sticker, effect, adjustment) -> Clip[]
 *   Project.compoundClips -> Record<string, CompoundClipDefinition> (nested sub-timelines)
 *
 * Every field is pure JSON (no DOM nodes, class instances, or non-serializable handles)
 * so projects can be autosaved to IndexedDB/OPFS, synced via Yjs, exported as bundles,
 * and fed deterministically into renderFrame(project, time).
 */

export const PROJECT_SCHEMA_VERSION = 1 as const;

export type AspectRatioPreset = '9:16' | '1:1' | '4:5' | '16:9' | '21:9' | 'custom';

export interface GradientStop {
  /** Normalized stop position in [0, 1]. */
  offset: number;
  /** CSS hex or rgba color string (e.g. "#0f172a"). */
  color: string;
}

export type CanvasBackground =
  | { type: 'color'; color: string }
  | { type: 'gradient'; angleDeg: number; stops: GradientStop[] }
  | { type: 'blur'; blurRadius: number; tintColor?: string };

export interface CanvasSettings {
  width: number;
  height: number;
  fps: number;
  aspectRatio: AspectRatioPreset;
  background: CanvasBackground;
}

export type MediaKind = 'video' | 'audio' | 'image';

export interface MediaAsset {
  id: string;
  name: string;
  kind: MediaKind;
  mimeType: string;
  sizeBytes: number;
  /** Duration in seconds (0 for still images). */
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  hasAudio: boolean;
  /** Logical reference (e.g. "opfs://media/<id>" or "blob:..." or "builtin://..."). */
  sourceRef: string;
  /** Optional lower-resolution proxy reference for smooth 4K editing. */
  proxyRef?: string;
  createdAt: string;
}

export type TrackType =
  | 'video'
  | 'overlay'
  | 'audio'
  | 'text'
  | 'sticker'
  | 'effect'
  | 'adjustment';

export type ClipType =
  | 'video'
  | 'image'
  | 'audio'
  | 'text'
  | 'sticker'
  | 'effect'
  | 'adjustment'
  | 'compound';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'add'
  | 'darken'
  | 'lighten'
  | 'difference';

export type EasingPreset =
  | 'linear'
  | 'ease-in'
  | 'ease-out'
  | 'ease-in-out'
  | 'hold'
  | 'bezier';

export interface Keyframe {
  id: string;
  /** Time in seconds relative to the clip's timelineStart (0 = start of clip). */
  time: number;
  /** Numeric target value at this keyframe. */
  value: number;
  easing: EasingPreset;
  /** Cubic bezier control points [x1, y1, x2, y2] used when easing === 'bezier'. */
  bezier?: [number, number, number, number];
}

export type KeyframeMap = Record<string, Keyframe[]>;

export interface CropRect {
  /** Fraction cropped from each edge in [0, 1). */
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Transform2D {
  /** Horizontal offset from canvas center in normalized canvas width units (-0.5..0.5 is frame). */
  x: number;
  /** Vertical offset from canvas center in normalized canvas height units (-0.5..0.5 is frame). */
  y: number;
  /** Horizontal scale multiplier (1 = natural/base layer size). */
  scaleX: number;
  /** Vertical scale multiplier (1 = natural/base layer size). */
  scaleY: number;
  /** Clockwise rotation in degrees. */
  rotation: number;
  /** Anchor point in normalized layer coordinates (0.5, 0.5 = center). */
  anchorX: number;
  anchorY: number;
  /** Layer opacity in [0, 1]. */
  opacity: number;
  flipH: boolean;
  flipV: boolean;
  crop: CropRect;
}

export type SpeedCurvePreset =
  | 'none'
  | 'montage'
  | 'hero'
  | 'bullet'
  | 'jump-cut'
  | 'flash-in'
  | 'flash-out'
  | 'custom';

export interface SpeedPoint {
  /** Normalized clip timeline position in [0, 1]. */
  position: number;
  /** Instantaneous playback speed multiplier in [0.1, 100]. */
  speed: number;
}

export type SmoothSlowMoMode = 'none' | 'frame-blend' | 'optical-flow';

export interface SpeedConfig {
  /** Constant speed multiplier in [0.1, 100] when preset === 'none' and curve is empty. */
  rate: number;
  reverse: boolean;
  preservePitch: boolean;
  preset: SpeedCurvePreset;
  /** Ordered control points defining a variable speed curve. */
  curve: SpeedPoint[];
  /** Optional Phase 4 smooth slow-motion interpolation mode for <1x playback. */
  smoothSlowMo?: SmoothSlowMoMode;
}

export interface VolumeConfig {
  /** Linear gain multiplier (0 = silent, 1 = 0 dB, 2 = +6 dB). */
  gain: number;
  muted: boolean;
  /** Fade-in duration in seconds. */
  fadeIn: number;
  /** Fade-out duration in seconds. */
  fadeOut: number;
}

export type EffectParamValue = number | string | boolean;

export interface EffectInstance {
  id: string;
  /** Registered shader/effect identifier (e.g. "color-adjust", "vignette", "chroma-key"). */
  type: string;
  enabled: boolean;
  params: Record<string, EffectParamValue>;
}

export type MaskShape =
  | 'linear'
  | 'mirror'
  | 'circle'
  | 'rectangle'
  | 'heart'
  | 'star'
  | 'bezier';

export interface BezierMaskPoint {
  x: number;
  y: number;
  inX: number;
  inY: number;
  outX: number;
  outY: number;
}

export interface MaskConfig {
  shape: MaskShape;
  /** Center position in normalized layer space (-0.5..0.5). */
  x: number;
  y: number;
  /** Width and height in normalized layer space (0..1+). */
  width: number;
  height: number;
  /** Rotation in degrees. */
  rotation: number;
  /** Edge softness in [0, 1]. */
  feather: number;
  invert: boolean;
  bezierPoints?: BezierMaskPoint[];
}

export interface TransitionConfig {
  id: string;
  /** Registered transition identifier (e.g. "fade", "dissolve", "slide-left", "wipe"). */
  type: string;
  /** Duration in seconds. */
  duration: number;
  easing: EasingPreset;
  params: Record<string, EffectParamValue>;
}

export type TextAlignment = 'left' | 'center' | 'right';

export interface TextPayload {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  color: string;
  gradient?: {
    angleDeg: number;
    stops: GradientStop[];
  };
  strokeColor?: string;
  strokeWidth: number;
  shadowColor?: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  glowColor?: string;
  glowBlur: number;
  backgroundColor?: string;
  backgroundPadding: number;
  backgroundRadius: number;
  align: TextAlignment;
  letterSpacing: number;
  lineHeight: number;
  /** 0 = straight text; non-zero = arc radius in pixels. */
  curveRadius: number;
}

export interface StickerPayload {
  kind: 'emoji' | 'svg' | 'lottie' | 'shape';
  /** Emoji glyph, inline SVG string, Lottie assetRef, or built-in shape name. */
  value: string;
  fillColor?: string;
  accentColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  /** Natural pixel dimensions for vector/procedural rendering. */
  width: number;
  height: number;
}

export type ClipSource =
  | { kind: 'media'; assetId: string }
  | { kind: 'compound'; compoundId: string }
  | { kind: 'text'; text: TextPayload }
  | { kind: 'sticker'; sticker: StickerPayload }
  | { kind: 'effect' }
  | { kind: 'adjustment' };

export interface Clip {
  id: string;
  trackId: string;
  type: ClipType;
  name: string;
  source: ClipSource;
  /** Source media in-point in seconds. */
  inPoint: number;
  /** Source media out-point in seconds. */
  outPoint: number;
  /** Position on the parent timeline in seconds. */
  timelineStart: number;
  /** Occupied duration on the parent timeline in seconds. */
  duration: number;
  transform: Transform2D;
  keyframes: KeyframeMap;
  speed: SpeedConfig;
  volume: VolumeConfig;
  effects: EffectInstance[];
  mask: MaskConfig | null;
  blendMode: BlendMode;
  transitionIn: TransitionConfig | null;
  transitionOut: TransitionConfig | null;
}

export interface Track {
  id: string;
  type: TrackType;
  name: string;
  /** Lower order renders first (bottom); higher order renders on top. */
  order: number;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  /** Track-level audio gain multiplier (0..2). */
  volume: number;
  clips: Clip[];
}

export interface CompoundClipDefinition {
  id: string;
  name: string;
  duration: number;
  tracks: Track[];
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface Project {
  id: string;
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  name: string;
  createdAt: string;
  updatedAt: string;
  canvas: CanvasSettings;
  mediaAssets: Record<string, MediaAsset>;
  tracks: Track[];
  compoundClips: Record<string, CompoundClipDefinition>;
  markers: TimelineMarker[];
}
