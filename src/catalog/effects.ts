import { EffectInstance, createId } from '@/model';

export interface EffectCatalogItem {
  id: string;
  name: string;
  category:
    | 'Glitch & RGB'
    | 'Blur & Focus'
    | 'Motion & Camera'
    | 'Retro & VHS'
    | 'Light & Glow'
    | 'Distortion & Lens'
    | 'Symmetry & Mirror'
    | 'Pixel & Halftone'
    | 'Color & Duotone'
    | 'Stylize & Thermal';
  kernel: string;
  defaults: {
    intensity: number;
    paramA: number;
    paramB: number;
    colorA?: string;
    colorB?: string;
  };
}

type RawFxTuple = [
  id: string,
  name: string,
  category: EffectCatalogItem['category'],
  kernel: string,
  intensity: number,
  paramA: number,
  paramB: number,
  colorA?: string,
  colorB?: string,
];

/**
 * 105 genuine GPU-accelerated GLSL effects powered by the 20 WebGL2 kernels in shaders.ts.
 * Every entry maps to a distinct parameter vector rendered identically in preview and export.
 */
const RAW_EFFECTS: RawFxTuple[] = [
  // Glitch & RGB (12)
  ['fx-glitch-classic', 'Classic Glitch', 'Glitch & RGB', 'glitch', 0.65, 0.45, 0.5],
  ['fx-glitch-cyber', 'Cyber Tear', 'Glitch & RGB', 'glitch', 0.85, 0.8, 0.85],
  ['fx-glitch-micro', 'Micro Static', 'Glitch & RGB', 'glitch', 0.35, 0.95, 0.2],
  ['fx-glitch-heavy', 'Signal Dropout', 'Glitch & RGB', 'glitch', 0.95, 0.25, 0.95],
  ['fx-glitch-slice', 'Horizontal Slice', 'Glitch & RGB', 'glitch', 0.72, 0.15, 0.4],
  ['fx-rgb-horizontal', 'RGB Split H', 'Glitch & RGB', 'rgb-split', 0.6, 0.0, 0.5],
  ['fx-rgb-vertical', 'RGB Split V', 'Glitch & RGB', 'rgb-split', 0.6, 0.25, 0.5],
  ['fx-rgb-diagonal', 'Chromatic Diagonal', 'Glitch & RGB', 'rgb-split', 0.7, 0.125, 0.5],
  ['fx-rgb-subtle', 'Prism Fringe', 'Glitch & RGB', 'rgb-split', 0.28, 0.08, 0.5],
  ['fx-rgb-extreme', 'Anaglyph 3D', 'Glitch & RGB', 'rgb-split', 0.95, 0.0, 0.8],
  ['fx-glitch-pulse', 'Neon Jitter', 'Glitch & RGB', 'glitch', 0.55, 0.65, 0.7],
  ['fx-rgb-reverse', 'Inverse Chroma', 'Glitch & RGB', 'rgb-split', 0.65, 0.5, 0.5],

  // Blur & Focus (11)
  ['fx-blur-soft', 'Soft Gaussian', 'Blur & Focus', 'blur-box', 0.35, 0.4, 0.5],
  ['fx-blur-dream', 'Dreamy Haze', 'Blur & Focus', 'blur-box', 0.55, 0.65, 0.5],
  ['fx-blur-heavy', 'Privacy Blur', 'Blur & Focus', 'blur-box', 0.95, 0.9, 0.5],
  ['fx-blur-bokeh', 'Creamy Defocus', 'Blur & Focus', 'blur-box', 0.72, 0.75, 0.5],
  ['fx-blur-radial-soft', 'Radial Focus', 'Blur & Focus', 'blur-radial', 0.45, 0.5, 0.5],
  ['fx-blur-radial-warp', 'Hyperdrive Zoom', 'Blur & Focus', 'blur-radial', 0.9, 0.5, 0.5],
  ['fx-blur-radial-spin', 'Tunnel Focus', 'Blur & Focus', 'blur-radial', 0.68, 0.5, 0.5],
  ['fx-blur-motion-h', 'Whip Pan H', 'Blur & Focus', 'blur-motion', 0.75, 0.0, 0.5],
  ['fx-blur-motion-v', 'Whip Tilt V', 'Blur & Focus', 'blur-motion', 0.75, 0.25, 0.5],
  ['fx-blur-motion-diag', 'Speed Streak', 'Blur & Focus', 'blur-motion', 0.82, 0.125, 0.5],
  ['fx-blur-motion-mild', 'Action Smear', 'Blur & Focus', 'blur-motion', 0.4, 0.05, 0.5],

  // Motion & Camera (12)
  ['fx-zoom-beat', 'Beat Pulse', 'Motion & Camera', 'zoom-pulse', 0.6, 0.5, 0.5],
  ['fx-zoom-slow', 'Breathing Lens', 'Motion & Camera', 'zoom-pulse', 0.35, 0.15, 0.5],
  ['fx-zoom-club', 'Club Pump', 'Motion & Camera', 'zoom-pulse', 0.85, 0.85, 0.5],
  ['fx-zoom-heart', 'Heartbeat Zoom', 'Motion & Camera', 'zoom-pulse', 0.5, 0.65, 0.5],
  ['fx-shake-handheld', 'Handheld Cam', 'Motion & Camera', 'camera-shake', 0.3, 0.25, 0.5],
  ['fx-shake-impact', 'Impact Quake', 'Motion & Camera', 'camera-shake', 0.85, 0.8, 0.5],
  ['fx-shake-rumble', 'Sub-Bass Rumble', 'Motion & Camera', 'camera-shake', 0.6, 0.95, 0.5],
  ['fx-shake-drift', 'Floating Boat', 'Motion & Camera', 'camera-shake', 0.42, 0.1, 0.5],
  ['fx-tilt-up', '3D Tilt Up', 'Motion & Camera', 'tilt-3d', 0.7, 0.85, 0.5],
  ['fx-tilt-down', '3D Tilt Down', 'Motion & Camera', 'tilt-3d', 0.7, 0.15, 0.5],
  ['fx-tilt-subtle', 'Cinema Perspective', 'Motion & Camera', 'tilt-3d', 0.4, 0.72, 0.5],
  ['fx-tilt-dramatic', 'Star Crawl Tilt', 'Motion & Camera', 'tilt-3d', 0.95, 0.92, 0.5],

  // Retro & VHS (11)
  ['fx-vhs-classic', 'VHS 1994', 'Retro & VHS', 'vhs', 0.65, 0.5, 0.5],
  ['fx-vhs-worn', 'Worn Tape', 'Retro & VHS', 'vhs', 0.9, 0.8, 0.8],
  ['fx-vhs-camcorder', 'Hi8 Camcorder', 'Retro & VHS', 'vhs', 0.42, 0.35, 0.4],
  ['fx-vhs-glitch', 'Tracking Error', 'Retro & VHS', 'vhs', 0.82, 0.9, 0.6],
  ['fx-grain-16mm', '16mm Celluloid', 'Retro & VHS', 'film-grain', 0.5, 0.5, 0.5],
  ['fx-grain-35mm', '35mm Fine Grain', 'Retro & VHS', 'film-grain', 0.28, 0.3, 0.5],
  ['fx-grain-super8', 'Super 8 Flicker', 'Retro & VHS', 'film-grain', 0.78, 0.8, 0.5],
  ['fx-grain-heavy', 'Gritty ISO 6400', 'Retro & VHS', 'film-grain', 0.95, 0.9, 0.5],
  ['fx-crt-arcade', 'Arcade CRT', 'Retro & VHS', 'scanlines', 0.7, 0.35, 0.5],
  ['fx-crt-monitor', 'Broadcast Monitor', 'Retro & VHS', 'scanlines', 0.45, 0.75, 0.5],
  ['fx-crt-heavy', 'Interlace Lines', 'Retro & VHS', 'scanlines', 0.92, 0.15, 0.5],

  // Light & Glow (11)
  ['fx-leak-warm', 'Amber Film Burn', 'Light & Glow', 'light-leak', 0.65, 0.1, 0.5, '#f59e0b', '#fb7185'],
  ['fx-leak-sunset', 'Golden Flare', 'Light & Glow', 'light-leak', 0.55, 0.25, 0.5, '#fbbf24', '#f97316'],
  ['fx-leak-cyber', 'Neon Prism Leak', 'Light & Glow', 'light-leak', 0.68, 0.4, 0.5, '#22d3ee', '#a855f7'],
  ['fx-leak-rose', 'Rose Quartz Wash', 'Light & Glow', 'light-leak', 0.58, 0.55, 0.5, '#fb7185', '#f472b6'],
  ['fx-leak-aurora', 'Aurora Veil', 'Light & Glow', 'light-leak', 0.62, 0.7, 0.5, '#34d399', '#38bdf8'],
  ['fx-leak-vintage', 'Kodak Edge Burn', 'Light & Glow', 'light-leak', 0.78, 0.85, 0.5, '#ef4444', '#f59e0b'],
  ['fx-leak-ice', 'Arctic Shimmer', 'Light & Glow', 'light-leak', 0.52, 0.18, 0.5, '#bae6fd', '#60a5fa'],
  ['fx-leak-violet', 'Ultraviolet Haze', 'Light & Glow', 'light-leak', 0.64, 0.62, 0.5, '#c084fc', '#ec4899'],
  ['fx-leak-emerald', 'Emerald Bokeh', 'Light & Glow', 'light-leak', 0.55, 0.33, 0.5, '#10b981', '#a3e635'],
  ['fx-leak-studio', 'Soft Key Rim', 'Light & Glow', 'light-leak', 0.4, 0.05, 0.5, '#fef3c7', '#e0f2fe'],
  ['fx-leak-lava', 'Solar Flare', 'Light & Glow', 'light-leak', 0.85, 0.9, 0.5, '#dc2626', '#facc15'],

  // Distortion & Lens (10)
  ['fx-lens-fisheye', 'Action Fisheye', 'Distortion & Lens', 'fisheye', 0.75, 0.92, 0.0],
  ['fx-lens-wide', 'Wide Barrel', 'Distortion & Lens', 'fisheye', 0.45, 0.78, 0.0],
  ['fx-lens-pinch', 'Pincushion Zoom', 'Distortion & Lens', 'fisheye', 0.7, 0.1, 0.0],
  ['fx-lens-bulge', 'Bubble Bulge', 'Distortion & Lens', 'fisheye', 0.88, 0.98, 0.0],
  ['fx-wave-water', 'Water Ripple', 'Distortion & Lens', 'fisheye', 0.6, 0.5, 0.75],
  ['fx-wave-dream', 'Heat Mirage', 'Distortion & Lens', 'fisheye', 0.42, 0.5, 0.45],
  ['fx-wave-acid', 'Liquid Warp', 'Distortion & Lens', 'fisheye', 0.85, 0.68, 0.95],
  ['fx-wave-underwater', 'Submerged Lens', 'Distortion & Lens', 'fisheye', 0.58, 0.62, 0.6],
  ['fx-lens-anamorphic', 'Subtle Curve', 'Distortion & Lens', 'fisheye', 0.3, 0.66, 0.0],
  ['fx-wave-portal', 'Vortex Ripple', 'Distortion & Lens', 'fisheye', 0.9, 0.15, 0.85],

  // Symmetry & Mirror (10)
  ['fx-mirror-h', 'Horizontal Mirror', 'Symmetry & Mirror', 'mirror', 1.0, 0.25, 0.5],
  ['fx-mirror-quad', 'Quad Symmetry', 'Symmetry & Mirror', 'mirror', 1.0, 0.75, 0.5],
  ['fx-mirror-ghost', 'Ghost Twin', 'Symmetry & Mirror', 'mirror', 0.55, 0.25, 0.5],
  ['fx-mirror-prism', 'Quad Ghost', 'Symmetry & Mirror', 'mirror', 0.5, 0.75, 0.5],
  ['fx-kaleid-4', '4-Fold Prism', 'Symmetry & Mirror', 'kaleidoscope', 0.95, 0.1, 0.2],
  ['fx-kaleid-6', 'Hex Kaleidoscope', 'Symmetry & Mirror', 'kaleidoscope', 0.95, 0.35, 0.5],
  ['fx-kaleid-8', 'Octa Mandala', 'Symmetry & Mirror', 'kaleidoscope', 0.95, 0.6, 0.7],
  ['fx-kaleid-12', 'Crystal Spin', 'Symmetry & Mirror', 'kaleidoscope', 0.95, 0.95, 1.0],
  ['fx-kaleid-static', 'Frozen Fractal', 'Symmetry & Mirror', 'kaleidoscope', 0.9, 0.5, 0.0],
  ['fx-kaleid-blend', 'Dream Prism', 'Symmetry & Mirror', 'kaleidoscope', 0.5, 0.45, 0.4],

  // Pixel & Halftone (10)
  ['fx-pixel-8bit', '8-Bit Arcade', 'Pixel & Halftone', 'pixelate', 0.68, 0.5, 0.5],
  ['fx-pixel-16bit', '16-Bit Retro', 'Pixel & Halftone', 'pixelate', 0.42, 0.5, 0.5],
  ['fx-pixel-mosaic', 'Censor Mosaic', 'Pixel & Halftone', 'pixelate', 0.88, 0.5, 0.5],
  ['fx-pixel-fine', 'Micro Pixel', 'Pixel & Halftone', 'pixelate', 0.24, 0.5, 0.5],
  ['fx-pixel-blocky', 'Chunky Blocks', 'Pixel & Halftone', 'pixelate', 0.95, 0.5, 0.5],
  ['fx-halftone-comic', 'Comic Print', 'Pixel & Halftone', 'halftone', 0.78, 0.35, 0.5, '#fef08a', '#0f172a'],
  ['fx-halftone-news', 'Newsprint Dots', 'Pixel & Halftone', 'halftone', 0.85, 0.7, 0.5, '#f8fafc', '#1e293b'],
  ['fx-halftone-pop', 'Pop Art Cyan', 'Pixel & Halftone', 'halftone', 0.8, 0.5, 0.5, '#22d3ee', '#3b0764'],
  ['fx-halftone-rose', 'Riso Pink', 'Pixel & Halftone', 'halftone', 0.75, 0.55, 0.5, '#fb7185', '#18181b'],
  ['fx-halftone-gold', 'Gold Foil Dots', 'Pixel & Halftone', 'halftone', 0.7, 0.6, 0.5, '#fbbf24', '#090d16'],

  // Color & Duotone (10)
  ['fx-duo-cyber', 'Cyberpunk Duo', 'Color & Duotone', 'duotone', 0.85, 0.5, 0.5, '#1e1b4b', '#22d3ee'],
  ['fx-duo-sunset', 'Miami Sunset', 'Color & Duotone', 'duotone', 0.85, 0.5, 0.5, '#4c0519', '#fbbf24'],
  ['fx-duo-matrix', 'Phosphor Green', 'Color & Duotone', 'duotone', 0.88, 0.5, 0.5, '#022c22', '#4ade80'],
  ['fx-duo-noir', 'Silver Noir', 'Color & Duotone', 'duotone', 0.92, 0.5, 0.5, '#09090b', '#f4f4f5'],
  ['fx-duo-sepia', 'Antique Sepia', 'Color & Duotone', 'duotone', 0.75, 0.5, 0.5, '#27150a', '#fde68a'],
  ['fx-duo-ocean', 'Deep Cobalt', 'Color & Duotone', 'duotone', 0.82, 0.5, 0.5, '#0c193b', '#38bdf8'],
  ['fx-duo-berry', 'Ultraviolet Berry', 'Color & Duotone', 'duotone', 0.82, 0.5, 0.5, '#2e1065', '#f472b6'],
  ['fx-duo-crimson', 'Crimson Tide', 'Color & Duotone', 'duotone', 0.8, 0.5, 0.5, '#1c0505', '#fb7185'],
  ['fx-duo-mint', 'Mint Editorial', 'Color & Duotone', 'duotone', 0.75, 0.5, 0.5, '#064e3b', '#a7f3d0'],
  ['fx-duo-amber', 'Amber Print', 'Color & Duotone', 'duotone', 0.78, 0.5, 0.5, '#1c1917', '#f59e0b'],

  // Stylize & Thermal (8)
  ['fx-poster-cel', 'Cel Shade', 'Stylize & Thermal', 'posterize', 0.65, 0.4, 0.5, '#0f172a', '#ffffff'],
  ['fx-poster-neon', 'Neon Outline', 'Stylize & Thermal', 'posterize', 0.75, 0.95, 0.5, '#22d3ee', '#000000'],
  ['fx-poster-comic', 'Ink Outline', 'Stylize & Thermal', 'posterize', 0.7, 0.85, 0.5, '#f59e0b', '#000000'],
  ['fx-poster-pop', '4-Level Pop', 'Stylize & Thermal', 'posterize', 0.9, 0.25, 0.5, '#f43f5e', '#ffffff'],
  ['fx-thermal-ir', 'Infrared Thermal', 'Stylize & Thermal', 'thermal', 0.95, 0.5, 0.5],
  ['fx-thermal-subtle', 'Heat Vision Blend', 'Stylize & Thermal', 'thermal', 0.55, 0.5, 0.5],
  ['fx-poster-sketch', 'Glowing Edges', 'Stylize & Thermal', 'posterize', 0.82, 1.0, 0.5, '#a855f7', '#000000'],
  ['fx-poster-pastel', 'Soft Poster', 'Stylize & Thermal', 'posterize', 0.45, 0.15, 0.5, '#fef08a', '#ffffff'],
];

export const EFFECTS_CATALOG: EffectCatalogItem[] = RAW_EFFECTS.map(
  ([id, name, category, kernel, intensity, paramA, paramB, colorA, colorB]) => ({
    id,
    name,
    category,
    kernel,
    defaults: {
      intensity,
      paramA,
      paramB,
      ...(colorA ? { colorA } : {}),
      ...(colorB ? { colorB } : {}),
    },
  }),
);

export const EFFECT_CATEGORIES = Array.from(
  new Set(EFFECTS_CATALOG.map((item) => item.category)),
);

export function createEffectInstanceFromCatalog(item: EffectCatalogItem): EffectInstance {
  return {
    id: createId('fx'),
    type: 'glsl-fx',
    enabled: true,
    params: {
      catalogId: item.id,
      name: item.name,
      kernel: item.kernel,
      intensity: item.defaults.intensity,
      paramA: item.defaults.paramA,
      paramB: item.defaults.paramB,
      colorA: item.defaults.colorA ?? '#f59e0b',
      colorB: item.defaults.colorB ?? '#22d3ee',
    },
  };
}
