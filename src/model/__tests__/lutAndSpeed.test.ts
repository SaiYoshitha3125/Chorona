import { describe, expect, it } from 'vitest';
import {
  SPEED_CURVE_PRESETS,
  createClip,
  createDefaultTextPayload,
  getSpeedPresetPoints,
  mapClipTimeToSourceTime,
  parseCubeLut,
  sampleCubeLutTrilinear,
} from '@/model';

const IDENTITY_2X2X2_CUBE = `
TITLE "Identity 2x2x2"
LUT_3D_SIZE 2
DOMAIN_MIN 0.0 0.0 0.0
DOMAIN_MAX 1.0 1.0 1.0
0.0 0.0 0.0
1.0 0.0 0.0
0.0 1.0 0.0
1.0 1.0 0.0
0.0 0.0 1.0
1.0 0.0 1.0
0.0 1.0 1.0
1.0 1.0 1.0
`;

// Swaps Red and Blue channels
const SWAP_RB_2X2X2_CUBE = `
TITLE "Swap R-B"
LUT_3D_SIZE 2
0.0 0.0 0.0
0.0 0.0 1.0
0.0 1.0 0.0
0.0 1.0 1.0
1.0 0.0 0.0
1.0 0.0 1.0
1.0 1.0 0.0
1.0 1.0 1.0
`;

describe('.cube 3D LUT Parser & Speed Presets', () => {
  it('parses valid 3D .cube LUTs and samples trilinearly with accuracy', () => {
    const idLut = parseCubeLut(IDENTITY_2X2X2_CUBE);
    expect(idLut.title).toBe('Identity 2x2x2');
    expect(idLut.size).toBe(2);
    expect(idLut.dataRgba8.length).toBe(2 * 2 * 2 * 4);

    const [r, g, b] = sampleCubeLutTrilinear(idLut, 0.25, 0.5, 0.75);
    expect(r).toBeCloseTo(0.25, 2);
    expect(g).toBeCloseTo(0.5, 2);
    expect(b).toBeCloseTo(0.75, 2);

    const swapLut = parseCubeLut(SWAP_RB_2X2X2_CUBE);
    const [sr, sg, sb] = sampleCubeLutTrilinear(swapLut, 0.9, 0.2, 0.1);
    expect(sr).toBeCloseTo(0.1, 2);
    expect(sg).toBeCloseTo(0.2, 2);
    expect(sb).toBeCloseTo(0.9, 2);
  });

  it('rejects malformed or 1D .cube files cleanly', () => {
    expect(() => parseCubeLut('LUT_1D_SIZE 16\n0 0 0')).toThrow(/1D \.cube/);
    expect(() => parseCubeLut('LUT_3D_SIZE 2\n0 0 0\n1 1 1')).toThrow(/expected 8 RGB entries/);
  });

  it('maps time monotonically from inPoint to outPoint across all 7 speed curve presets', () => {
    expect(SPEED_CURVE_PRESETS.map((p) => p.id)).toEqual([
      'none',
      'montage',
      'hero',
      'bullet',
      'jump-cut',
      'flash-in',
      'flash-out',
    ]);

    for (const preset of SPEED_CURVE_PRESETS) {
      const clip = createClip({
        trackId: 'trk_1',
        type: 'text',
        name: preset.label,
        source: { kind: 'text', text: createDefaultTextPayload() },
        inPoint: 1,
        outPoint: 9,
        duration: 4,
        speed: {
          rate: 2,
          reverse: false,
          preservePitch: true,
          preset: preset.id,
          curve: getSpeedPresetPoints(preset.id),
        },
      });

      let prev = -1;
      for (let step = 0; step <= 8; step++) {
        const t = (step / 8) * clip.duration;
        const src = mapClipTimeToSourceTime(clip, t);
        expect(src).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = src;
      }
      expect(mapClipTimeToSourceTime(clip, 0)).toBeCloseTo(1, 5);
      expect(mapClipTimeToSourceTime(clip, 4)).toBeCloseTo(9, 5);
    }
  });
});
