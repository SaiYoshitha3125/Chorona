import { describe, expect, it } from 'vitest';
import {
  EFFECTS_CATALOG,
  FILTERS_CATALOG,
  STICKERS_CATALOG,
  TEMPLATES_CATALOG,
  TRANSITIONS_CATALOG,
  instantiateTemplate,
} from '@/catalog';
import { FX_KERNEL_INDEX, TRANSITION_TYPE_INDEX } from '@/engine';
import { validateProject } from '@/model';

describe('Phase 2 Creative Catalogs', () => {
  it('ships 100+ GLSL effects where every single effect maps to a real WebGL2 kernel', () => {
    expect(EFFECTS_CATALOG.length).toBeGreaterThanOrEqual(100);
    const ids = new Set<string>();
    for (const fx of EFFECTS_CATALOG) {
      expect(ids.has(fx.id)).toBe(false);
      ids.add(fx.id);
      expect(FX_KERNEL_INDEX[fx.kernel]).toBeGreaterThan(0);
    }
  });

  it('ships 60+ calibrated cinematic filters with unique IDs', () => {
    expect(FILTERS_CATALOG.length).toBeGreaterThanOrEqual(60);
    const ids = new Set(FILTERS_CATALOG.map((f) => f.id));
    expect(ids.size).toBe(FILTERS_CATALOG.length);
  });

  it('ships 44+ transitions where every transition maps to a real GLSL shader branch', () => {
    expect(TRANSITIONS_CATALOG.length).toBeGreaterThanOrEqual(44);
    for (const trn of TRANSITIONS_CATALOG) {
      expect(TRANSITION_TYPE_INDEX[trn.type]).toBeGreaterThan(0);
      expect(trn.defaultDuration).toBeGreaterThan(0);
    }
  });

  it('ships 50+ Emoji, SVG, Shape, Travel & Story, and Lottie stickers', () => {
    expect(STICKERS_CATALOG.length).toBeGreaterThanOrEqual(50);
    const kinds = new Set(STICKERS_CATALOG.map((s) => s.payload.kind));
    expect(kinds).toEqual(new Set(['emoji', 'svg', 'shape', 'lottie']));
  });

  it('ships 20+ original templates and instantiates valid Remake projects with custom slots', () => {
    expect(TEMPLATES_CATALOG.length).toBeGreaterThanOrEqual(20);

    for (const tpl of TEMPLATES_CATALOG) {
      const proj = instantiateTemplate(tpl);
      expect(validateProject(proj).valid).toBe(true);
    }

    const sample = TEMPLATES_CATALOG[0];
    const remade = instantiateTemplate(sample, {
      textValues: {
        text_headline: 'CUSTOM HEADLINE',
        text_subline: 'Custom Tagline',
      },
      mediaAssets: {
        media_main: {
          id: 'med_user_1',
          name: 'vacation.mp4',
          kind: 'video',
          mimeType: 'video/mp4',
          sizeBytes: 2048,
          duration: 10,
          width: 1080,
          height: 1920,
          hasAudio: true,
          sourceRef: 'idb://media/med_user_1',
          createdAt: '2026-12-09T00:00:00.000Z',
        },
      },
    });

    expect(validateProject(remade).valid).toBe(true);
    expect(remade.mediaAssets.med_user_1).toBeDefined();
    const textClips = remade.tracks.find((t) => t.type === 'text')!.clips;
    expect(
      textClips.some(
        (c) => c.source.kind === 'text' && c.source.text.text === 'CUSTOM HEADLINE',
      ),
    ).toBe(true);
  });
});
