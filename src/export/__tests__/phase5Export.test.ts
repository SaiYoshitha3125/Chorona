import { describe, expect, it } from 'vitest';
import {
  PLATFORM_EXPORT_PRESETS,
  computeExportDimensions,
  exportProjectAudioWav,
  exportProjectToGif,
  useExportQueueStore,
} from '@/export';
import { createPhase0DemoProject } from '@/model';

describe('Phase 5 Multi-Format Export, Platform Presets & Export Queue', () => {
  it('computes 480p through 4K dimensions accurately and exposes all platform presets', () => {
    expect(computeExportDimensions(1920, 1080, '480p')).toEqual({ width: 854, height: 480 });
    expect(computeExportDimensions(1920, 1080, '1440p')).toEqual({ width: 2560, height: 1440 });
    expect(computeExportDimensions(1920, 1080, '4k')).toEqual({ width: 3840, height: 2160 });
    expect(computeExportDimensions(1080, 1920, '1080p')).toEqual({ width: 1080, height: 1920 });

    const ids = PLATFORM_EXPORT_PRESETS.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'youtube-1080',
        'youtube-4k',
        'shorts',
        'stories',
        'tiktok',
        'whatsapp',
        'webm-vp9',
        'gif-loop',
        'audio-wav',
        'png-frame',
      ]),
    );
  });

  it('exports valid offline 16-bit WAV audio and animated GIF89a blobs', async () => {
    const project = createPhase0DemoProject();

    const wav = await exportProjectAudioWav(project, {
      format: 'wav',
      codec: 'h264',
      resolutionPreset: 'project',
      fps: 30,
      videoBitrateMbps: 1,
      includeAudio: true,
    });
    expect(wav.filename.endsWith('.wav')).toBe(true);
    const wavHeader = new Uint8Array(await wav.blob.slice(0, 12).arrayBuffer());
    const riff = String.fromCharCode(...wavHeader.slice(0, 4));
    const wave = String.fromCharCode(...wavHeader.slice(8, 12));
    expect(riff).toBe('RIFF');
    expect(wave).toBe('WAVE');

    const gif = await exportProjectToGif(project, {
      format: 'gif',
      codec: 'h264',
      resolutionPreset: '480p',
      fps: 4,
      videoBitrateMbps: 2,
      includeAudio: false,
    });
    expect(gif.filename.endsWith('.gif')).toBe(true);
    const gifHeader = String.fromCharCode(
      ...new Uint8Array(await gif.blob.slice(0, 6).arrayBuffer()),
    );
    expect(gifHeader).toBe('GIF89a');
  });

  it('runs queued exports asynchronously without blocking UI', async () => {
    const project = createPhase0DemoProject();
    const store = useExportQueueStore.getState();
    const jobId = store.enqueueJob(
      project,
      {
        format: 'wav',
        codec: 'h264',
        resolutionPreset: 'project',
        fps: 30,
        videoBitrateMbps: 1,
        includeAudio: true,
      },
      'Background WAV Test',
    );

    // Wait up to 2s for async queue completion
    for (let i = 0; i < 40; i++) {
      const job = useExportQueueStore.getState().jobs.find((j) => j.id === jobId);
      if (job?.status === 'completed') break;
      await new Promise((r) => setTimeout(r, 25));
    }

    const finished = useExportQueueStore.getState().jobs.find((j) => j.id === jobId);
    expect(finished?.status).toBe('completed');
    expect(finished?.result?.sizeBytes).toBeGreaterThan(44);

    useExportQueueStore.getState().clearCompleted();
    expect(useExportQueueStore.getState().jobs.find((j) => j.id === jobId)).toBeUndefined();
  });
});
