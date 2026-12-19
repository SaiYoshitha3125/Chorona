import { createId } from '@/model';

export interface DesignPreset {
  id: 'yt-thumb' | 'ig-post' | 'ig-story' | 'poster';
  name: string;
  width: number;
  height: number;
}

export const DESIGN_PRESETS: DesignPreset[] = [
  { id: 'yt-thumb', name: 'YouTube Thumbnail', width: 1280, height: 720 },
  { id: 'ig-post', name: 'Instagram Post', width: 1080, height: 1080 },
  { id: 'ig-story', name: 'Instagram Story', width: 1080, height: 1920 },
  { id: 'poster', name: 'Poster 3:4', width: 1200, height: 1600 },
];

export type DesignLayerKind = 'rect' | 'circle' | 'star' | 'text' | 'image';

export interface DesignLayer {
  id: string;
  name: string;
  kind: DesignLayerKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
  text?: string;
  fontSize?: number;
  fontStyle?: string;
  imageDataUrl?: string;
}

export interface DesignTemplate {
  id: string;
  name: string;
  presetId: DesignPreset['id'];
  backgroundColor: string;
  layers: Omit<DesignLayer, 'id'>[];
}

export const DESIGN_TEMPLATES: DesignTemplate[] = [
  {
    id: 'des-yt-bold',
    name: 'Bold Creator Thumbnail',
    presetId: 'yt-thumb',
    backgroundColor: '#090d16',
    layers: [
      {
        name: 'Accent Bar',
        kind: 'rect',
        x: 60,
        y: 60,
        width: 560,
        height: 600,
        rotation: -4,
        opacity: 0.92,
        visible: true,
        fill: '#f59e0b',
        cornerRadius: 36,
      },
      {
        name: 'Glow Circle',
        kind: 'circle',
        x: 960,
        y: 360,
        width: 440,
        height: 440,
        rotation: 0,
        opacity: 0.25,
        visible: true,
        fill: '#22d3ee',
      },
      {
        name: 'Main Headline',
        kind: 'text',
        x: 110,
        y: 170,
        width: 680,
        height: 220,
        rotation: 0,
        opacity: 1,
        visible: true,
        fill: '#090d16',
        text: 'BUILD IT\nFOR FREE!',
        fontSize: 108,
        fontStyle: 'bold',
      },
      {
        name: 'Sub Badge',
        kind: 'text',
        x: 115,
        y: 480,
        width: 520,
        height: 80,
        rotation: 0,
        opacity: 1,
        visible: true,
        fill: '#ffffff',
        text: '100% LOCAL-FIRST EDITOR',
        fontSize: 34,
        fontStyle: 'bold',
      },
    ],
  },
  {
    id: 'des-ig-post',
    name: 'Square Launch Post',
    presetId: 'ig-post',
    backgroundColor: '#1e1b4b',
    layers: [
      {
        name: 'Center Card',
        kind: 'rect',
        x: 110,
        y: 110,
        width: 860,
        height: 860,
        rotation: 0,
        opacity: 0.9,
        visible: true,
        fill: '#0f172a',
        stroke: '#22d3ee',
        strokeWidth: 8,
        cornerRadius: 48,
      },
      {
        name: 'Star Badge',
        kind: 'star',
        x: 840,
        y: 220,
        width: 150,
        height: 150,
        rotation: 12,
        opacity: 1,
        visible: true,
        fill: '#fbbf24',
      },
      {
        name: 'Title',
        kind: 'text',
        x: 170,
        y: 380,
        width: 740,
        height: 240,
        rotation: 0,
        opacity: 1,
        visible: true,
        fill: '#f8fafc',
        text: 'NEW RELEASE\nOUT NOW',
        fontSize: 88,
        fontStyle: 'bold',
      },
    ],
  },
  {
    id: 'des-ig-story',
    name: 'Vertical Story Card',
    presetId: 'ig-story',
    backgroundColor: '#0f172a',
    layers: [
      {
        name: 'Top Glow',
        kind: 'circle',
        x: 540,
        y: 440,
        width: 680,
        height: 680,
        rotation: 0,
        opacity: 0.35,
        visible: true,
        fill: '#fb7185',
      },
      {
        name: 'Story Headline',
        kind: 'text',
        x: 100,
        y: 720,
        width: 880,
        height: 360,
        rotation: 0,
        opacity: 1,
        visible: true,
        fill: '#ffffff',
        text: 'TAP TO WATCH\nTHE FULL CUT',
        fontSize: 92,
        fontStyle: 'bold',
      },
    ],
  },
];

export function instantiateDesignTemplate(tpl: DesignTemplate): {
  preset: DesignPreset;
  backgroundColor: string;
  layers: DesignLayer[];
} {
  const preset = DESIGN_PRESETS.find((p) => p.id === tpl.presetId) ?? DESIGN_PRESETS[0];
  return {
    preset,
    backgroundColor: tpl.backgroundColor,
    layers: tpl.layers.map((l) => ({ ...l, id: createId('dly') })),
  };
}
