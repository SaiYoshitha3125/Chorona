import { TransitionConfig, createId } from '@/model';

export interface TransitionCatalogItem {
  type: string;
  name: string;
  category:
    | 'Fade & Dip'
    | 'Slide & Push'
    | 'Wipe'
    | 'Iris & Shape'
    | 'Zoom & Spin'
    | 'Glitch & Stylized';
  defaultDuration: number;
}

/**
 * 32 GPU-accelerated transitions matching TRANSITION_TYPE_INDEX (1..32) in WebGL2Renderer.ts.
 */
export const TRANSITIONS_CATALOG: TransitionCatalogItem[] = [
  // Fade & Dip (4)
  { type: 'fade', name: 'Fade', category: 'Fade & Dip', defaultDuration: 0.5 },
  { type: 'dissolve', name: 'Cross Dissolve', category: 'Fade & Dip', defaultDuration: 0.6 },
  { type: 'dip-black', name: 'Dip to Black', category: 'Fade & Dip', defaultDuration: 0.7 },
  { type: 'dip-white', name: 'Flash to White', category: 'Fade & Dip', defaultDuration: 0.5 },

  // Slide & Push (6)
  { type: 'slide-left', name: 'Slide Left', category: 'Slide & Push', defaultDuration: 0.5 },
  { type: 'slide-right', name: 'Slide Right', category: 'Slide & Push', defaultDuration: 0.5 },
  { type: 'slide-up', name: 'Slide Up', category: 'Slide & Push', defaultDuration: 0.5 },
  { type: 'slide-down', name: 'Slide Down', category: 'Slide & Push', defaultDuration: 0.5 },
  { type: 'push-left', name: 'Push Left', category: 'Slide & Push', defaultDuration: 0.55 },
  { type: 'push-right', name: 'Push Right', category: 'Slide & Push', defaultDuration: 0.55 },

  // Wipe (6)
  { type: 'wipe-left', name: 'Wipe Left', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'wipe-right', name: 'Wipe Right', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'wipe-up', name: 'Wipe Up', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'wipe-down', name: 'Wipe Down', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'wipe-diagonal', name: 'Diagonal Wipe', category: 'Wipe', defaultDuration: 0.6 },
  { type: 'wipe-clock', name: 'Clock Sweep', category: 'Wipe', defaultDuration: 0.7 },

  // Iris & Shape (4)
  { type: 'iris-circle', name: 'Circle Iris', category: 'Iris & Shape', defaultDuration: 0.6 },
  { type: 'iris-diamond', name: 'Diamond Iris', category: 'Iris & Shape', defaultDuration: 0.6 },
  { type: 'blinds-h', name: 'Horizontal Blinds', category: 'Iris & Shape', defaultDuration: 0.65 },
  { type: 'blinds-v', name: 'Vertical Blinds', category: 'Iris & Shape', defaultDuration: 0.65 },

  // Zoom & Spin (6)
  { type: 'zoom-in', name: 'Zoom In', category: 'Zoom & Spin', defaultDuration: 0.45 },
  { type: 'zoom-out', name: 'Zoom Out', category: 'Zoom & Spin', defaultDuration: 0.45 },
  { type: 'spin-cw', name: 'Spin Clockwise', category: 'Zoom & Spin', defaultDuration: 0.55 },
  { type: 'spin-ccw', name: 'Spin Counter-CW', category: 'Zoom & Spin', defaultDuration: 0.55 },
  { type: 'cube-left', name: '3D Cube Left', category: 'Zoom & Spin', defaultDuration: 0.65 },
  { type: 'cube-right', name: '3D Cube Right', category: 'Zoom & Spin', defaultDuration: 0.65 },

  // Glitch & Stylized (6)
  { type: 'glitch-cut', name: 'Glitch Cut', category: 'Glitch & Stylized', defaultDuration: 0.35 },
  { type: 'rgb-flash', name: 'RGB Flash', category: 'Glitch & Stylized', defaultDuration: 0.4 },
  { type: 'ripple-wave', name: 'Ripple Wave', category: 'Glitch & Stylized', defaultDuration: 0.6 },
  { type: 'pixel-dissolve', name: 'Pixel Dissolve', category: 'Glitch & Stylized', defaultDuration: 0.55 },
  { type: 'blur-dissolve', name: 'Blur Dissolve', category: 'Glitch & Stylized', defaultDuration: 0.55 },
  { type: 'burn-flash', name: 'Film Burn Flash', category: 'Glitch & Stylized', defaultDuration: 0.55 },

  // Expanded Creative Transitions (12 new -> 44 total)
  { type: 'barn-open-h', name: 'Barn Doors Horizontal', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'barn-open-v', name: 'Barn Doors Vertical', category: 'Wipe', defaultDuration: 0.55 },
  { type: 'radial-wipe', name: 'Dual Radial Wipe', category: 'Wipe', defaultDuration: 0.65 },
  { type: 'heart-iris', name: 'Heart Iris', category: 'Iris & Shape', defaultDuration: 0.65 },
  { type: 'star-iris', name: 'Starburst Iris', category: 'Iris & Shape', defaultDuration: 0.65 },
  { type: 'checkerboard', name: 'Checkerboard Dissolve', category: 'Iris & Shape', defaultDuration: 0.6 },
  { type: 'whip-pan-h', name: 'Whip Pan Horizontal', category: 'Slide & Push', defaultDuration: 0.35 },
  { type: 'whip-pan-v', name: 'Whip Pan Vertical', category: 'Slide & Push', defaultDuration: 0.35 },
  { type: 'swirl-in', name: 'Vortex Swirl', category: 'Zoom & Spin', defaultDuration: 0.6 },
  { type: 'page-curl', name: 'Paper Page Curl', category: 'Glitch & Stylized', defaultDuration: 0.65 },
  { type: 'light-sweep', name: 'Golden Light Sweep', category: 'Glitch & Stylized', defaultDuration: 0.6 },
  { type: 'glitch-slices', name: 'Cyber Slice Bars', category: 'Glitch & Stylized', defaultDuration: 0.4 },
];

export const TRANSITION_CATEGORIES = Array.from(
  new Set(TRANSITIONS_CATALOG.map((t) => t.category)),
);

export function createTransitionConfig(
  item: TransitionCatalogItem,
  duration = item.defaultDuration,
): TransitionConfig {
  return {
    id: createId('trn'),
    type: item.type,
    duration,
    easing: 'ease-in-out',
    params: {},
  };
}
