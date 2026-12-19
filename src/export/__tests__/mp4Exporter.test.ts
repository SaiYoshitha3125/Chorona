import { describe, expect, it } from 'vitest';
import { createDefaultProject } from '@/model';
import { computeExportDimensions, exportProjectToMp4 } from '@/export';

describe('MP4 Exporter Utilities', () => {
  it('computes even H.264-compatible dimensions across landscape and portrait aspect ratios', () => {
    expect(computeExportDimensions(1920, 1080, '720p')).toEqual({ width: 1280, height: 720 });
    expect(computeExportDimensions(1920, 1080, '480p')).toEqual({ width: 854, height: 480 });
    expect(computeExportDimensions(1080, 1920, '720p')).toEqual({ width: 720, height: 1280 });
    expect(computeExportDimensions(1081, 1081, 'project')).toEqual({ width: 1082, height: 1082 });
  });

  it('rejects cleanly when WebCodecs VideoEncoder is unavailable in headless jsdom', async () => {
    const project = createDefaultProject('Empty');
    await expect(
      exportProjectToMp4(project, {
        resolutionPreset: '480p',
        fps: 30,
        videoBitrateMbps: 4,
        includeAudio: false,
      }),
    ).rejects.toThrow(/WebCodecs VideoEncoder is not available/);
  });
});
