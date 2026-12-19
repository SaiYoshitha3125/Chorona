import { describe, expect, it } from 'vitest';
import {
  Keyframe,
  createClip,
  createDefaultProject,
  createDefaultTextPayload,
  createPhase0DemoProject,
  deserializeProject,
  evaluateCubicBezier,
  evaluateKeyframes,
  getProjectDuration,
  hasCompoundCycle,
  mapClipTimeToSourceTime,
  serializeProject,
  validateProject,
} from '@/model';

describe('Project Model & Validation', () => {
  it('creates valid default and Phase 0 demo projects and round-trips through JSON', () => {
    const defaultProject = createDefaultProject('Test Cut');
    expect(validateProject(defaultProject).valid).toBe(true);

    const demo = createPhase0DemoProject();
    expect(validateProject(demo).valid).toBe(true);

    const serialized = serializeProject(demo);
    const restored = deserializeProject(serialized);
    expect(restored).toEqual(demo);
    expect(getProjectDuration(restored)).toBeCloseTo(8, 5);
  });

  it('rejects malformed project JSON with descriptive validation issues', () => {
    const demo = createPhase0DemoProject();
    const broken = {
      ...demo,
      schemaVersion: 999,
      canvas: { ...demo.canvas, width: 4, fps: 0 },
    };

    const result = validateProject(broken);
    expect(result.valid).toBe(false);
    expect(result.issues.map((i) => i.path)).toEqual(
      expect.arrayContaining(['$.schemaVersion', '$.canvas.width', '$.canvas.fps']),
    );
    expect(() => deserializeProject(JSON.stringify(broken))).toThrow(/Invalid Chorona project/);
  });

  it('detects direct and transitive circular compound clip references', () => {
    const project = createDefaultProject('Cycle Test');
    project.compoundClips = {
      cmp_a: {
        id: 'cmp_a',
        name: 'A',
        duration: 5,
        tracks: [
          {
            id: 'trk_a',
            type: 'overlay',
            name: 'T',
            order: 0,
            muted: false,
            hidden: false,
            locked: false,
            volume: 1,
            clips: [
              createClip({
                id: 'clp_a_to_b',
                trackId: 'trk_a',
                type: 'compound',
                name: 'Ref B',
                source: { kind: 'compound', compoundId: 'cmp_b' },
              }),
            ],
          },
        ],
      },
      cmp_b: {
        id: 'cmp_b',
        name: 'B',
        duration: 5,
        tracks: [
          {
            id: 'trk_b',
            type: 'overlay',
            name: 'T',
            order: 0,
            muted: false,
            hidden: false,
            locked: false,
            volume: 1,
            clips: [
              createClip({
                id: 'clp_b_to_a',
                trackId: 'trk_b',
                type: 'compound',
                name: 'Ref A',
                source: { kind: 'compound', compoundId: 'cmp_a' },
              }),
            ],
          },
        ],
      },
    };

    expect(hasCompoundCycle(project, 'cmp_a')).toBe(true);
    const validation = validateProject(project);
    expect(validation.valid).toBe(false);
    expect(validation.issues.some((i) => i.message.includes('circular reference'))).toBe(true);
  });
});

describe('Keyframes & Speed Curve Evaluation', () => {
  it('evaluates linear, hold, ease-in-out, and custom cubic bezier keyframes deterministically', () => {
    const linearKfs: Keyframe[] = [
      { id: 'k2', time: 4, value: 100, easing: 'linear' },
      { id: 'k1', time: 0, value: 0, easing: 'linear' }, // intentionally unsorted
    ];

    expect(evaluateKeyframes(linearKfs, -1, 50)).toBe(0);
    expect(evaluateKeyframes(linearKfs, 2, 50)).toBeCloseTo(50, 5);
    expect(evaluateKeyframes(linearKfs, 6, 50)).toBe(100);
    expect(evaluateKeyframes(undefined, 2, 42)).toBe(42);

    const holdKfs: Keyframe[] = [
      { id: 'h1', time: 0, value: 10, easing: 'hold' },
      { id: 'h2', time: 2, value: 90, easing: 'linear' },
    ];
    expect(evaluateKeyframes(holdKfs, 1.5, 0)).toBe(10);
    expect(evaluateKeyframes(holdKfs, 2.0, 0)).toBe(90);

    // Cubic bezier endpoints and midpoint symmetry for ease-in-out
    expect(evaluateCubicBezier(0, 0.42, 0, 0.58, 1)).toBe(0);
    expect(evaluateCubicBezier(0.5, 0.42, 0, 0.58, 1)).toBeCloseTo(0.5, 4);
    expect(evaluateCubicBezier(1, 0.42, 0, 0.58, 1)).toBe(1);
  });

  it('maps clip time to source media time for constant rate, reverse, and variable speed curves', () => {
    const baseClip = createClip({
      trackId: 'trk_1',
      type: 'text',
      name: 'Speed Clip',
      source: { kind: 'text', text: createDefaultTextPayload() },
      inPoint: 2,
      outPoint: 12,
      duration: 5,
      speed: { rate: 2, reverse: false, preservePitch: true, preset: 'none', curve: [] },
    });

    // 2x speed: 2.5s timeline -> 5s into source -> 2 + 5 = 7s
    expect(mapClipTimeToSourceTime(baseClip, 2.5)).toBeCloseTo(7, 5);

    // Reverse at 2x speed: 1s timeline -> 12 - 2 = 10s
    const reversed = { ...baseClip, speed: { ...baseClip.speed, reverse: true } };
    expect(mapClipTimeToSourceTime(reversed, 1)).toBeCloseTo(10, 5);

    // Speed curve: slow first half (1x), fast second half (3x)
    const curved = {
      ...baseClip,
      inPoint: 0,
      outPoint: 8,
      duration: 4,
      speed: {
        rate: 1,
        reverse: false,
        preservePitch: true,
        preset: 'custom' as const,
        curve: [
          { position: 0, speed: 1 },
          { position: 0.5, speed: 1 },
          { position: 1, speed: 3 },
        ],
      },
    };
    // Total area = 0.5 * 1 + 0.5 * (1 + 3) / 2 = 0.5 + 1.0 = 1.5
    // At t = 2s (pos = 0.5): partial area = 0.5 -> ratio = 1/3 -> 8/3 s
    expect(mapClipTimeToSourceTime(curved, 2)).toBeCloseTo(8 / 3, 5);
    expect(mapClipTimeToSourceTime(curved, 4)).toBeCloseTo(8, 5);
  });
});
