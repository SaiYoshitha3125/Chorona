import {
  AspectRatioPreset,
  CanvasSettings,
  Clip,
  ClipSource,
  ClipType,
  CompoundClipDefinition,
  PROJECT_SCHEMA_VERSION,
  Project,
  SpeedConfig,
  TextPayload,
  Track,
  TrackType,
  Transform2D,
  VolumeConfig,
} from './project';

let idCounter = 0;

/**
 * Generates a unique, JSON-safe ID.
 * Uses crypto.randomUUID when available, with a deterministic-safe fallback.
 */
export function createId(prefix = 'id'): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID().slice(0, 12)}`;
  }
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export const ASPECT_RATIO_DIMENSIONS: Record<
  Exclude<AspectRatioPreset, 'custom'>,
  { width: number; height: number }
> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '21:9': { width: 2560, height: 1080 },
};

export function createDefaultTransform(overrides?: Partial<Transform2D>): Transform2D {
  return {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    anchorX: 0.5,
    anchorY: 0.5,
    opacity: 1,
    flipH: false,
    flipV: false,
    crop: { top: 0, right: 0, bottom: 0, left: 0 },
    ...overrides,
  };
}

export function createDefaultSpeed(overrides?: Partial<SpeedConfig>): SpeedConfig {
  return {
    rate: 1,
    reverse: false,
    preservePitch: true,
    preset: 'none',
    curve: [],
    ...overrides,
  };
}

export function createDefaultVolume(overrides?: Partial<VolumeConfig>): VolumeConfig {
  return {
    gain: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    ...overrides,
  };
}

export function createDefaultTextPayload(overrides?: Partial<TextPayload>): TextPayload {
  return {
    text: 'Chorona',
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    fontSize: 64,
    fontWeight: 700,
    italic: false,
    color: '#ffffff',
    strokeWidth: 0,
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    glowBlur: 0,
    backgroundPadding: 16,
    backgroundRadius: 12,
    align: 'center',
    letterSpacing: 0,
    lineHeight: 1.2,
    curveRadius: 0,
    ...overrides,
  };
}

export function createDefaultCanvas(
  aspectRatio: AspectRatioPreset = '16:9',
  overrides?: Partial<CanvasSettings>,
): CanvasSettings {
  const dims =
    aspectRatio === 'custom'
      ? { width: 1280, height: 720 }
      : ASPECT_RATIO_DIMENSIONS[aspectRatio];

  return {
    width: dims.width,
    height: dims.height,
    fps: 30,
    aspectRatio,
    background: {
      type: 'color',
      color: '#090d16',
    },
    ...overrides,
  };
}

export function createTrack(
  type: TrackType,
  order: number,
  overrides?: Partial<Track>,
): Track {
  const defaultNames: Record<TrackType, string> = {
    video: 'Video',
    overlay: 'Overlay',
    audio: 'Audio',
    text: 'Text',
    sticker: 'Stickers',
    effect: 'Effects',
    adjustment: 'Adjustment',
  };

  return {
    id: createId('trk'),
    type,
    name: `${defaultNames[type]} ${order + 1}`,
    order,
    muted: false,
    hidden: false,
    locked: false,
    volume: 1,
    clips: [],
    ...overrides,
  };
}

export interface CreateClipOptions {
  id?: string;
  trackId: string;
  type: ClipType;
  name: string;
  source: ClipSource;
  timelineStart?: number;
  inPoint?: number;
  outPoint?: number;
  duration?: number;
  transform?: Partial<Transform2D>;
  speed?: Partial<SpeedConfig>;
  volume?: Partial<VolumeConfig>;
  keyframes?: Clip['keyframes'];
  effects?: Clip['effects'];
  mask?: Clip['mask'];
  blendMode?: Clip['blendMode'];
  transitionIn?: Clip['transitionIn'];
  transitionOut?: Clip['transitionOut'];
}

export function createClip(options: CreateClipOptions): Clip {
  const duration = options.duration ?? 5;
  const inPoint = options.inPoint ?? 0;
  const outPoint = options.outPoint ?? inPoint + duration;

  return {
    id: options.id ?? createId('clp'),
    trackId: options.trackId,
    type: options.type,
    name: options.name,
    source: options.source,
    inPoint,
    outPoint,
    timelineStart: options.timelineStart ?? 0,
    duration,
    transform: createDefaultTransform(options.transform),
    keyframes: options.keyframes ?? {},
    speed: createDefaultSpeed(options.speed),
    volume: createDefaultVolume(options.volume),
    effects: options.effects ?? [],
    mask: options.mask ?? null,
    blendMode: options.blendMode ?? 'normal',
    transitionIn: options.transitionIn ?? null,
    transitionOut: options.transitionOut ?? null,
  };
}

export function createDefaultProject(
  name = 'Untitled Project',
  overrides?: Partial<Project>,
): Project {
  const now = new Date().toISOString();
  return {
    id: createId('prj'),
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name,
    createdAt: now,
    updatedAt: now,
    canvas: createDefaultCanvas('16:9'),
    mediaAssets: {},
    tracks: [
      createTrack('video', 0, { id: 'trk_video_1', name: 'Main Video' }),
      createTrack('audio', 1, { id: 'trk_audio_1', name: 'Main Audio' }),
    ],
    compoundClips: {},
    markers: [],
    ...overrides,
  };
}

/**
 * Builds a deterministic, asset-free showcase project for Phase 0 verification.
 * Exercises:
 * - Gradient canvas background
 * - Multi-track compositing (sticker/shape base, nested compound clip, overlay blend, Canvas 2D text)
 * - Keyframed position, scale, rotation, and opacity with cubic-bezier easing
 * - Shape mask with feathering + transitionIn fade
 */
export function createPhase0DemoProject(): Project {
  const now = '2026-12-09T00:00:00.000Z';

  const compoundId = 'cmp_kinetic_badge';
  const compoundDef: CompoundClipDefinition = {
    id: compoundId,
    name: 'Kinetic Ring Badge',
    duration: 8,
    tracks: [
      {
        id: 'trk_cmp_inner_1',
        type: 'sticker',
        name: 'Inner Emblem',
        order: 0,
        muted: false,
        hidden: false,
        locked: false,
        volume: 1,
        clips: [
          createClip({
            id: 'clp_cmp_orb',
            trackId: 'trk_cmp_inner_1',
            type: 'sticker',
            name: 'Solar Disc',
            source: {
              kind: 'sticker',
              sticker: {
                kind: 'shape',
                value: 'ring',
                fillColor: '#f59e0b',
                accentColor: '#fb7185',
                strokeColor: '#22d3ee',
                strokeWidth: 14,
                width: 380,
                height: 380,
              },
            },
            timelineStart: 0,
            duration: 8,
            transform: {
              x: 0,
              y: 0,
              scaleX: 0.9,
              scaleY: 0.9,
              rotation: 0,
              opacity: 0.95,
            },
            keyframes: {
              'transform.rotation': [
                { id: 'kf_rot_0', time: 0, value: 0, easing: 'linear' },
                { id: 'kf_rot_1', time: 8, value: 360, easing: 'linear' },
              ],
              'transform.scaleX': [
                { id: 'kf_sx_0', time: 0, value: 0.85, easing: 'ease-in-out' },
                { id: 'kf_sx_1', time: 4, value: 1.08, easing: 'ease-in-out' },
                { id: 'kf_sx_2', time: 8, value: 0.85, easing: 'ease-in-out' },
              ],
              'transform.scaleY': [
                { id: 'kf_sy_0', time: 0, value: 0.85, easing: 'ease-in-out' },
                { id: 'kf_sy_1', time: 4, value: 1.08, easing: 'ease-in-out' },
                { id: 'kf_sy_2', time: 8, value: 0.85, easing: 'ease-in-out' },
              ],
            },
          }),
        ],
      },
    ],
  };

  const baseTrack = createTrack('sticker', 0, {
    id: 'trk_bg_cards',
    name: 'Visual Backdrop',
  });
  const compoundTrack = createTrack('overlay', 1, {
    id: 'trk_compound',
    name: 'Compound Overlay',
  });
  const textTrack = createTrack('text', 2, {
    id: 'trk_titles',
    name: 'Titles',
  });

  baseTrack.clips = [
    createClip({
      id: 'clp_card_left',
      trackId: baseTrack.id,
      type: 'sticker',
      name: 'Amber Glass Card',
      source: {
        kind: 'sticker',
        sticker: {
          kind: 'shape',
          value: 'rounded-card',
          fillColor: '#f59e0b',
          accentColor: '#fb7185',
          strokeColor: '#fde68a',
          strokeWidth: 4,
          cornerRadius: 36,
          width: 480,
          height: 300,
        },
      },
      timelineStart: 0,
      duration: 8,
      transform: { x: -0.22, y: 0.04, rotation: -6, opacity: 0.88 },
      keyframes: {
        'transform.x': [
          {
            id: 'kf_card_x0',
            time: 0,
            value: -0.28,
            easing: 'bezier',
            bezier: [0.22, 1, 0.36, 1],
          },
          { id: 'kf_card_x1', time: 4, value: -0.18, easing: 'ease-in-out' },
          { id: 'kf_card_x2', time: 8, value: -0.28, easing: 'ease-in-out' },
        ],
      },
      mask: {
        shape: 'rectangle',
        x: 0,
        y: 0,
        width: 0.96,
        height: 0.96,
        rotation: 0,
        feather: 0.08,
        invert: false,
      },
      transitionIn: {
        id: 'trn_card_in',
        type: 'fade',
        duration: 0.6,
        easing: 'ease-out',
        params: {},
      },
    }),
    createClip({
      id: 'clp_card_right',
      trackId: baseTrack.id,
      type: 'sticker',
      name: 'Cyan Prism Card',
      source: {
        kind: 'sticker',
        sticker: {
          kind: 'shape',
          value: 'rounded-card',
          fillColor: '#06b6d4',
          accentColor: '#3b82f6',
          strokeColor: '#a5f3fc',
          strokeWidth: 4,
          cornerRadius: 36,
          width: 460,
          height: 280,
        },
      },
      timelineStart: 0.5,
      duration: 7.5,
      blendMode: 'screen',
      transform: { x: 0.22, y: -0.05, rotation: 7, opacity: 0.85 },
      keyframes: {
        'transform.y': [
          { id: 'kf_cr_y0', time: 0, value: -0.1, easing: 'ease-in-out' },
          { id: 'kf_cr_y1', time: 3.75, value: 0.08, easing: 'ease-in-out' },
          { id: 'kf_cr_y2', time: 7.5, value: -0.1, easing: 'ease-in-out' },
        ],
      },
      transitionIn: {
        id: 'trn_card_r_in',
        type: 'fade',
        duration: 0.8,
        easing: 'ease-out',
        params: {},
      },
    }),
  ];

  compoundTrack.clips = [
    createClip({
      id: 'clp_compound_instance',
      trackId: compoundTrack.id,
      type: 'compound',
      name: 'Kinetic Ring Badge',
      source: { kind: 'compound', compoundId },
      timelineStart: 0,
      duration: 8,
      blendMode: 'add',
      transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, opacity: 0.9 },
    }),
  ];

  textTrack.clips = [
    createClip({
      id: 'clp_title_main',
      trackId: textTrack.id,
      type: 'text',
      name: 'Hero Title',
      source: {
        kind: 'text',
        text: createDefaultTextPayload({
          text: 'CHORONA ENGINE',
          fontSize: 82,
          fontWeight: 800,
          color: '#f8fafc',
          gradient: {
            angleDeg: 90,
            stops: [
              { offset: 0, color: '#fde68a' },
              { offset: 0.5, color: '#ffffff' },
              { offset: 1, color: '#67e8f9' },
            ],
          },
          strokeColor: '#0f172a',
          strokeWidth: 4,
          shadowColor: 'rgba(15, 23, 42, 0.75)',
          shadowBlur: 18,
          shadowOffsetY: 8,
          letterSpacing: 4,
        }),
      },
      timelineStart: 0,
      duration: 8,
      transform: { x: 0, y: -0.06, opacity: 1 },
      keyframes: {
        'transform.y': [
          {
            id: 'kf_ty_0',
            time: 0,
            value: 0.04,
            easing: 'bezier',
            bezier: [0.16, 1, 0.3, 1],
          },
          { id: 'kf_ty_1', time: 1.2, value: -0.06, easing: 'ease-out' },
        ],
        'transform.opacity': [
          { id: 'kf_to_0', time: 0, value: 0, easing: 'ease-out' },
          { id: 'kf_to_1', time: 0.75, value: 1, easing: 'linear' },
          { id: 'kf_to_2', time: 7.25, value: 1, easing: 'ease-in' },
          { id: 'kf_to_3', time: 8, value: 0, easing: 'ease-in' },
        ],
      },
    }),
    createClip({
      id: 'clp_subtitle',
      trackId: textTrack.id,
      type: 'text',
      name: 'Subtitle Badge',
      source: {
        kind: 'text',
        text: createDefaultTextPayload({
          text: 'Deterministic WebGL2 + Canvas 2D Pipeline • 100% Free & Local',
          fontSize: 30,
          fontWeight: 600,
          color: '#e2e8f0',
          backgroundColor: 'rgba(15, 23, 42, 0.78)',
          backgroundPadding: 18,
          backgroundRadius: 16,
          letterSpacing: 0.5,
        }),
      },
      timelineStart: 0.4,
      duration: 7.2,
      transform: { x: 0, y: 0.22, opacity: 1 },
      transitionIn: {
        id: 'trn_sub_in',
        type: 'fade',
        duration: 0.5,
        easing: 'ease-out',
        params: {},
      },
      transitionOut: {
        id: 'trn_sub_out',
        type: 'fade',
        duration: 0.5,
        easing: 'ease-in',
        params: {},
      },
    }),
  ];

  return {
    id: 'prj_phase0_demo',
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: 'Phase 0 — Engine Verification',
    createdAt: now,
    updatedAt: now,
    canvas: {
      width: 1280,
      height: 720,
      fps: 30,
      aspectRatio: '16:9',
      background: {
        type: 'gradient',
        angleDeg: 135,
        stops: [
          { offset: 0, color: '#090d16' },
          { offset: 0.55, color: '#111b2e' },
          { offset: 1, color: '#1e1b4b' },
        ],
      },
    },
    mediaAssets: {},
    tracks: [baseTrack, compoundTrack, textTrack],
    compoundClips: {
      [compoundId]: compoundDef,
    },
    markers: [
      { id: 'mrk_intro', time: 0.5, label: 'Cards Reveal', color: '#f59e0b' },
      { id: 'mrk_peak', time: 4.0, label: 'Midpoint Peak', color: '#22d3ee' },
    ],
  };
}
