import { describe, expect, it, vi } from 'vitest';
import { createPhase0DemoProject } from '@/model';
import {
  Canvas2DFallbackRenderer,
  RenderEngine,
  SurfaceCache,
  evaluateSceneAtTime,
  parseCssColor,
  renderFrame,
} from '@/engine';

describe('Deterministic renderFrame & Scene Evaluation', () => {
  it('evaluates identical scenes deterministically for the same (project, time)', () => {
    const project = createPhase0DemoProject();

    const first = renderFrame(project, 2.5, null);
    const second = renderFrame(project, 2.5, null);

    expect(first.backend).toBe('headless');
    expect(first.scene).toEqual(second.scene);
    expect(first.activeLayers).toBe(5); // 2 cards + 1 compound inner orb + 2 text clips
    expect(first.scene.frameIndex).toBe(75); // 2.5s * 30fps
  });

  it('expands nested compound clips with inherited blend mode and animated inner keyframes', () => {
    const project = createPhase0DemoProject();

    const atStart = evaluateSceneAtTime(project, 0.1);
    const atMid = evaluateSceneAtTime(project, 4.0);

    const orbStart = atStart.layers.find((l) => l.clipId === 'clp_cmp_orb');
    const orbMid = atMid.layers.find((l) => l.clipId === 'clp_cmp_orb');

    expect(orbStart).toBeDefined();
    expect(orbMid).toBeDefined();
    // Compound parent has blendMode 'add'
    expect(orbMid!.blendMode).toBe('add');
    // At t=4s (half of 8s), rotation keyframe is 180 deg and scaleX peaks at 1.08
    expect(orbMid!.transform.rotation).toBeCloseTo(180, 4);
    expect(orbMid!.transform.scaleX).toBeCloseTo(1.08, 4);
    expect(orbStart!.layerKey).toBe('clp_compound_instance/clp_cmp_orb');
  });

  it('respects track order, hidden tracks, and fade transition alpha', () => {
    const project = createPhase0DemoProject();

    // At t=0.2s, clp_card_left is inside its 0.6s fade-in transition, clp_card_right hasn't started (0.5s)
    const early = evaluateSceneAtTime(project, 0.2);
    const leftCard = early.layers.find((l) => l.clipId === 'clp_card_left')!;
    expect(leftCard.transitionInProgress).not.toBeNull();
    expect(leftCard.effectiveOpacity).toBeLessThan(0.88);
    expect(early.layers.find((l) => l.clipId === 'clp_card_right')).toBeUndefined();

    // Hide the titles track -> both text layers disappear
    const withHiddenTitles = {
      ...project,
      tracks: project.tracks.map((t) =>
        t.id === 'trk_titles' ? { ...t, hidden: true } : t,
      ),
    };
    const hiddenScene = evaluateSceneAtTime(withHiddenTitles, 2.0);
    expect(hiddenScene.layers.some((l) => l.trackId === 'trk_titles')).toBe(false);
    // Remaining layers preserve ascending track order (bg cards before compound orb)
    const ids = hiddenScene.layers.map((l) => l.clipId);
    expect(ids.indexOf('clp_card_left')).toBeLessThan(ids.indexOf('clp_cmp_orb'));
  });

  it('parses CSS hex and rgb/rgba colors accurately', () => {
    expect(parseCssColor('#fff')).toEqual([1, 1, 1, 1]);
    expect(parseCssColor('#00ff80')).toEqual([0, 1, 128 / 255, 1]);
    expect(parseCssColor('rgba(255, 128, 0, 0.5)')).toEqual([1, 128 / 255, 0, 0.5]);
  });

  it('enforces bounded LRU memory on SurfaceCache', () => {
    const cache = new SurfaceCache(4);
    for (let i = 0; i < 10; i++) {
      cache.getOrCreate(`key_${i}`, () => ({
        canvas: document.createElement('canvas'),
        width: 10,
        height: 10,
        cacheKey: `key_${i}`,
      }));
    }
    expect(cache.size).toBe(4);
  });

  it('drives Canvas2DFallbackRenderer deterministically for every active layer', () => {
    const project = createPhase0DemoProject();
    const scene = evaluateSceneAtTime(project, 2.0);

    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const gradientMock = { addColorStop: vi.fn() };
    const mockCtx = {
      canvas: { width: 0, height: 0 },
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      ellipse: vi.fn(),
      clip: vi.fn(),
      fillRect,
      drawImage,
      createLinearGradient: vi.fn(() => gradientMock),
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      fillStyle: '#000',
    } as unknown as CanvasRenderingContext2D;

    const renderer = new Canvas2DFallbackRenderer(mockCtx);
    const engine = new RenderEngine(16);

    renderer.renderScene(scene, (layer) => engine.resolveLayerSurface(layer));

    expect(fillRect).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalledTimes(scene.layers.length);
    engine.dispose();
  });
});

describe('Phase 2 Scene Graph (Mask/Effect Keyframes, Adjustment Tracks, Text Animations)', () => {
  it('evaluates mask keyframes, effect parameter keyframes, global adjustment tracks, and typewriter animation', () => {
    const project = createPhase0DemoProject();
    const titleTrack = project.tracks.find((t) => t.id === 'trk_titles')!;
    const heroClip = titleTrack.clips.find((c) => c.id === 'clp_title_main')!;

    heroClip.mask = {
      shape: 'heart',
      x: 0,
      y: 0,
      width: 0.5,
      height: 0.5,
      rotation: 0,
      feather: 0.1,
      invert: false,
    };
    heroClip.effects.push(
      {
        id: 'fx_gl',
        type: 'glsl-fx',
        enabled: true,
        params: { kernel: 'glitch', intensity: 0.2 },
      },
      {
        id: 'fx_txt',
        type: 'text-anim',
        enabled: true,
        params: { inPreset: 'typewriter', outPreset: 'none', loopPreset: 'none', inDuration: 1.0 },
      },
    );
    heroClip.keyframes['mask.width'] = [
      { id: 'km1', time: 0, value: 0.2, easing: 'linear' },
      { id: 'km2', time: 2, value: 1.0, easing: 'linear' },
    ];
    heroClip.keyframes['effect.fx_gl.intensity'] = [
      { id: 'ke1', time: 0, value: 0.1, easing: 'linear' },
      { id: 'ke2', time: 2, value: 0.9, easing: 'linear' },
    ];

    // Add a global adjustment track
    project.tracks.push({
      id: 'trk_adj',
      type: 'adjustment',
      name: 'Global Grade',
      order: 10,
      muted: false,
      hidden: false,
      locked: false,
      volume: 1,
      clips: [
        {
          ...heroClip,
          id: 'clp_adj_1',
          trackId: 'trk_adj',
          type: 'adjustment',
          source: { kind: 'adjustment' },
          timelineStart: 0,
          duration: 8,
          effects: [
            { id: 'fx_adj', type: 'color-adjust', enabled: true, params: { contrast: 1.3 } },
          ],
        },
      ],
    });

    const atHalf = evaluateSceneAtTime(project, 0.5);
    const layer = atHalf.layers.find((l) => l.clipId === 'clp_title_main')!;
    expect(layer.mask!.width).toBeCloseTo(0.4, 4);
    expect(layer.effects.find((e) => e.id === 'fx_gl')!.params.intensity).toBeCloseTo(0.3, 4);
    expect(layer.textRevealRatio).toBeGreaterThan(0.4);
    expect(layer.textRevealRatio).toBeLessThan(1.0);
    expect(atHalf.globalEffects).toHaveLength(1);
    expect(atHalf.globalEffects[0].params.contrast).toBe(1.3);
  });
});
