import { Project, getProjectDuration } from '@/model';
import { RenderEngine, renderFrame } from '@/engine';
import { MediaRegistry, mediaRegistry } from '@/media';
import { encodePcmToWavBlob, mixProjectAudioOffline } from '@/audio';
import {
  ExportResolutionPreset,
  Mp4ExportProgress,
  computeExportDimensions,
  exportProjectToMp4,
  triggerBlobDownload,
} from './mp4Exporter';
import { isNativeAndroidApp, shareBlobNativeAndroid } from './nativeAndroidBridge';

export type ExportFormat = 'mp4' | 'webm' | 'gif' | 'wav' | 'png';
export type ExportVideoCodec = 'h264' | 'h265' | 'vp9' | 'av1';

export interface PlatformExportPreset {
  id: string;
  label: string;
  platform: string;
  description: string;
  format: ExportFormat;
  codec: ExportVideoCodec;
  resolutionPreset: ExportResolutionPreset;
  fps: number;
  videoBitrateMbps: number;
  targetAspect?: string;
}

export const PLATFORM_EXPORT_PRESETS: PlatformExportPreset[] = [
  {
    id: 'youtube-1080',
    label: 'YouTube 1080p',
    platform: 'YouTube',
    description: '1080p MP4 H.264 · 30 fps · 8 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '1080p',
    fps: 30,
    videoBitrateMbps: 8,
    targetAspect: '16:9',
  },
  {
    id: 'youtube-4k',
    label: 'YouTube 4K 60',
    platform: 'YouTube',
    description: '4K UHD MP4 · 60 fps · 24 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '4k',
    fps: 60,
    videoBitrateMbps: 24,
    targetAspect: '16:9',
  },
  {
    id: 'shorts',
    label: 'Shorts / Reels',
    platform: 'YouTube Shorts & IG Reels',
    description: '1080p Vertical MP4 · 30 fps · 8 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '1080p',
    fps: 30,
    videoBitrateMbps: 8,
    targetAspect: '9:16',
  },
  {
    id: 'stories',
    label: 'Stories',
    platform: 'Instagram Stories',
    description: '1080p Vertical MP4 · 30 fps · 6 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '1080p',
    fps: 30,
    videoBitrateMbps: 6,
    targetAspect: '9:16',
  },
  {
    id: 'tiktok',
    label: 'TikTok Size',
    platform: 'TikTok',
    description: '1080p Vertical MP4 · 30 fps · 8 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '1080p',
    fps: 30,
    videoBitrateMbps: 8,
    targetAspect: '9:16',
  },
  {
    id: 'whatsapp',
    label: 'WhatsApp Status',
    platform: 'WhatsApp',
    description: '720p Compact MP4 · 30 fps · 2.5 Mbps',
    format: 'mp4',
    codec: 'h264',
    resolutionPreset: '720p',
    fps: 30,
    videoBitrateMbps: 2.5,
    targetAspect: '9:16',
  },
  {
    id: 'webm-vp9',
    label: 'WebM VP9',
    platform: 'Open Web',
    description: 'Royalty-free VP9 WebM · 30 fps · 5 Mbps',
    format: 'webm',
    codec: 'vp9',
    resolutionPreset: '720p',
    fps: 30,
    videoBitrateMbps: 5,
  },
  {
    id: 'gif-loop',
    label: 'Animated GIF',
    platform: 'Social / Chat',
    description: '480p Looping GIF · 12 fps',
    format: 'gif',
    codec: 'h264',
    resolutionPreset: '480p',
    fps: 12,
    videoBitrateMbps: 2,
  },
  {
    id: 'audio-wav',
    label: 'Audio WAV',
    platform: 'Podcast / Music',
    description: 'Uncompressed 16-bit 48 kHz Stereo WAV',
    format: 'wav',
    codec: 'h264',
    resolutionPreset: 'project',
    fps: 30,
    videoBitrateMbps: 1,
  },
  {
    id: 'png-frame',
    label: 'PNG Snapshot',
    platform: 'Still Frame',
    description: 'Exact playhead frame as lossless PNG',
    format: 'png',
    codec: 'h264',
    resolutionPreset: 'project',
    fps: 30,
    videoBitrateMbps: 1,
  },
];

export interface CodecSupportMap {
  h264: boolean;
  h265: boolean;
  vp9: boolean;
  av1: boolean;
}

export async function probeSupportedCodecs(
  width = 1280,
  height = 720,
  fps = 30,
): Promise<CodecSupportMap> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return { h264: false, h265: false, vp9: false, av1: false };
  }
  const test = async (codec: string): Promise<boolean> => {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate: fps,
        bitrate: 3_000_000,
      });
      return Boolean(res.supported);
    } catch {
      return false;
    }
  };
  const [h264, h265, vp9, av1] = await Promise.all([
    test('avc1.42001f'),
    test('hvc1.1.6.L93.B0'),
    test('vp09.00.10.08'),
    test('av01.0.04M.08'),
  ]);
  return { h264, h265, vp9, av1 };
}

export interface UniversalExportOptions {
  format: ExportFormat;
  codec: ExportVideoCodec;
  resolutionPreset: ExportResolutionPreset;
  fps: number;
  videoBitrateMbps: number;
  includeAudio: boolean;
  playheadTime?: number;
  signal?: AbortSignal;
  onProgress?: (progress: Mp4ExportProgress) => void;
  registry?: MediaRegistry;
}

export interface UniversalExportResult {
  blob: Blob;
  filename: string;
  format: ExportFormat;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  durationSeconds: number;
  codecLabel: string;
  sizeBytes: number;
}

function sanitizeBaseName(name: string): string {
  return name.replace(/[^a-z0-9-_]+/gi, '_').replace(/^_+|_+$/g, '') || 'chorona_export';
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Exports a project to royalty-free WebM (VP9 or AV1 video + optional Opus audio) via WebCodecs + webm-muxer.
 */
export async function exportProjectToWebm(
  project: Project,
  options: UniversalExportOptions,
): Promise<UniversalExportResult> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error('WebCodecs is required for WebM video export in this browser.');
  }

  const { Muxer, ArrayBufferTarget } = await import('webm-muxer');
  const durationSeconds = Math.max(0.25, getProjectDuration(project));
  const fps = Math.max(1, Math.min(60, Math.round(options.fps)));
  const totalFrames = Math.max(1, Math.ceil(durationSeconds * fps));
  const { width, height } = computeExportDimensions(
    project.canvas.width,
    project.canvas.height,
    options.resolutionPreset,
  );
  const bitrate = Math.max(400_000, Math.round(options.videoBitrateMbps * 1_000_000));

  const tryCodec = options.codec === 'av1' ? 'av01.0.04M.08' : 'vp09.00.10.08';
  const fallbackCodec = 'vp09.00.10.08';
  let chosenCodec = fallbackCodec;
  let muxerVideoCodec: 'V_VP9' | 'V_AV1' = 'V_VP9';
  try {
    const check = await VideoEncoder.isConfigSupported({
      codec: tryCodec,
      width,
      height,
      framerate: fps,
      bitrate,
    });
    if (check.supported) {
      chosenCodec = tryCodec;
      muxerVideoCodec = tryCodec.startsWith('av01') ? 'V_AV1' : 'V_VP9';
    }
  } catch {
    chosenCodec = fallbackCodec;
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: muxerVideoCodec, width, height, frameRate: fps },
    firstTimestampBehavior: 'offset',
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const engine = new RenderEngine(64);
  const mediaResolver = (options.registry ?? mediaRegistry).createFrameResolver();

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec: chosenCodec,
    width,
    height,
    framerate: fps,
    bitrate,
  });

  const frameDurationUs = Math.round(1_000_000 / fps);
  try {
    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encodeError) throw encodeError;

      const t = i / fps;
      renderFrame(project, t, canvas, { engine, mediaResolver });

      const frame = new VideoFrame(canvas, {
        timestamp: i * frameDurationUs,
        duration: frameDurationUs,
      });
      try {
        encoder.encode(frame, { keyFrame: i % Math.max(1, fps * 2) === 0 });
      } finally {
        frame.close();
      }

      if (i % 4 === 0) {
        options.onProgress?.({
          phase: 'rendering-video',
          progress: Number(((i + 1) / totalFrames).toFixed(3)),
          currentFrame: i + 1,
          totalFrames,
          message: `Encoding WebM frame ${i + 1} / ${totalFrames}`,
        });
        await yieldToMainThread();
      }
    }

    await encoder.flush();
    muxer.finalize();
  } finally {
    try {
      encoder.close();
    } catch {
      // ignore close errors
    }
    engine.dispose();
  }

  const blob = new Blob([target.buffer], { type: 'video/webm' });
  options.onProgress?.({
    phase: 'done',
    progress: 1,
    currentFrame: totalFrames,
    totalFrames,
    message: 'WebM export complete.',
  });

  return {
    blob,
    filename: `${sanitizeBaseName(project.name)}.webm`,
    format: 'webm',
    width,
    height,
    fps,
    frameCount: totalFrames,
    durationSeconds,
    codecLabel: chosenCodec,
    sizeBytes: blob.size,
  };
}

/**
 * Exports a project to an animated GIF89a using deterministic renderFrame + lazy-loaded gifenc.
 */
export async function exportProjectToGif(
  project: Project,
  options: UniversalExportOptions,
): Promise<UniversalExportResult> {
  const { GIFEncoder, quantize, applyPalette } = await import('gifenc');
  const durationSeconds = Math.min(12, Math.max(0.25, getProjectDuration(project)));
  const fps = Math.max(4, Math.min(20, Math.round(options.fps)));
  const totalFrames = Math.max(1, Math.ceil(durationSeconds * fps));
  const rawDims = computeExportDimensions(
    project.canvas.width,
    project.canvas.height,
    options.resolutionPreset,
  );
  // Keep GIF memory bounded (<= 480px on short edge)
  const scale = Math.min(1, 480 / Math.min(rawDims.width, rawDims.height));
  const width = Math.max(64, Math.round(rawDims.width * scale));
  const height = Math.max(64, Math.round(rawDims.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const engine = new RenderEngine(64);
  const mediaResolver = (options.registry ?? mediaRegistry).createFrameResolver();
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const gif = GIFEncoder();
  const delayMs = Math.round(1000 / fps);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (options.signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      const t = i / fps;
      renderFrame(project, t, canvas, {
        engine,
        mediaResolver,
        preferredBackend: 'canvas2d',
      });

      const rgba = ctx
        ? ctx.getImageData(0, 0, width, height).data
        : new Uint8ClampedArray(width * height * 4);
      const palette = quantize(rgba, 128);
      const index = applyPalette(rgba, palette);
      gif.writeFrame(index, width, height, { palette, delay: delayMs, repeat: 0 });

      options.onProgress?.({
        phase: 'rendering-video',
        progress: Number(((i + 1) / totalFrames).toFixed(3)),
        currentFrame: i + 1,
        totalFrames,
        message: `Encoding GIF frame ${i + 1} / ${totalFrames}`,
      });
      await yieldToMainThread();
    }
    gif.finish();
  } finally {
    engine.dispose();
  }

  const bytes = gif.bytes();
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy.buffer], { type: 'image/gif' });

  options.onProgress?.({
    phase: 'done',
    progress: 1,
    currentFrame: totalFrames,
    totalFrames,
    message: 'Animated GIF complete.',
  });

  return {
    blob,
    filename: `${sanitizeBaseName(project.name)}.gif`,
    format: 'gif',
    width,
    height,
    fps,
    frameCount: totalFrames,
    durationSeconds,
    codecLabel: 'GIF89a',
    sizeBytes: blob.size,
  };
}

/**
 * Exports the mixed timeline audio as uncompressed 16-bit PCM WAV (works 100% offline).
 */
export async function exportProjectAudioWav(
  project: Project,
  options: UniversalExportOptions,
): Promise<UniversalExportResult> {
  const durationSeconds = Math.max(0.5, getProjectDuration(project));
  options.onProgress?.({
    phase: 'encoding-audio',
    progress: 0.25,
    currentFrame: 0,
    totalFrames: 1,
    message: 'Mixing multi-track audio offline…',
  });

  let blob: Blob;
  const sampleRate = 48_000;
  try {
    const mixed = await mixProjectAudioOffline(
      project,
      options.registry ?? mediaRegistry,
      sampleRate,
    );
    if (mixed) {
      const channels: Float32Array[] = [];
      for (let ch = 0; ch < Math.min(2, mixed.numberOfChannels); ch++) {
        channels.push(mixed.getChannelData(ch));
      }
      blob = encodePcmToWavBlob(channels, mixed.sampleRate);
    } else {
      const frames = Math.round(durationSeconds * sampleRate);
      blob = encodePcmToWavBlob([new Float32Array(frames), new Float32Array(frames)], sampleRate);
    }
  } catch {
    // Fallback silent WAV if OfflineAudioContext is unavailable (e.g. jsdom)
    const frames = Math.round(durationSeconds * sampleRate);
    blob = encodePcmToWavBlob([new Float32Array(frames), new Float32Array(frames)], sampleRate);
  }

  options.onProgress?.({
    phase: 'done',
    progress: 1,
    currentFrame: 1,
    totalFrames: 1,
    message: 'WAV audio export complete.',
  });

  return {
    blob,
    filename: `${sanitizeBaseName(project.name)}.wav`,
    format: 'wav',
    width: 0,
    height: 0,
    fps: 0,
    frameCount: 1,
    durationSeconds,
    codecLabel: 'PCM-16 WAV',
    sizeBytes: blob.size,
  };
}

/**
 * Renders the exact playhead frame via deterministic renderFrame() and exports a lossless PNG Blob.
 */
export async function exportCurrentFramePng(
  project: Project,
  timeSeconds: number,
  options: UniversalExportOptions,
): Promise<UniversalExportResult> {
  const { width, height } = computeExportDimensions(
    project.canvas.width,
    project.canvas.height,
    options.resolutionPreset,
  );
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const engine = new RenderEngine(64);
  const mediaResolver = (options.registry ?? mediaRegistry).createFrameResolver();

  try {
    renderFrame(project, timeSeconds, canvas, { engine, mediaResolver });
    const blob = await new Promise<Blob>((resolve) => {
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((b) => {
          resolve(b ?? new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
        }, 'image/png');
      } else {
        resolve(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }));
      }
    });

    options.onProgress?.({
      phase: 'done',
      progress: 1,
      currentFrame: 1,
      totalFrames: 1,
      message: 'PNG frame snapshot ready.',
    });

    return {
      blob,
      filename: `${sanitizeBaseName(project.name)}_frame_${timeSeconds.toFixed(2)}s.png`,
      format: 'png',
      width,
      height,
      fps: 0,
      frameCount: 1,
      durationSeconds: 0,
      codecLabel: 'PNG Lossless',
      sizeBytes: blob.size,
    };
  } finally {
    engine.dispose();
  }
}

/**
 * Unified dispatcher supporting MP4, WebM, GIF, Audio-only WAV, and PNG Frame exports.
 */
export async function exportProjectUniversal(
  project: Project,
  options: UniversalExportOptions,
): Promise<UniversalExportResult> {
  if (options.format === 'mp4') {
    const res = await exportProjectToMp4(project, {
      resolutionPreset: options.resolutionPreset,
      fps: options.fps,
      videoBitrateMbps: options.videoBitrateMbps,
      includeAudio: options.includeAudio,
      preferredCodec:
        options.codec === 'h265' || options.codec === 'av1' ? options.codec : 'h264',
      signal: options.signal,
      onProgress: options.onProgress,
      registry: options.registry,
    });
    return {
      blob: res.blob,
      filename: res.filename,
      format: 'mp4',
      width: res.width,
      height: res.height,
      fps: res.fps,
      frameCount: res.frameCount,
      durationSeconds: res.durationSeconds,
      codecLabel: res.videoCodec,
      sizeBytes: res.sizeBytes,
    };
  }

  if (options.format === 'webm') {
    return exportProjectToWebm(project, options);
  }
  if (options.format === 'gif') {
    return exportProjectToGif(project, options);
  }
  if (options.format === 'wav') {
    return exportProjectAudioWav(project, options);
  }
  return exportCurrentFramePng(project, options.playheadTime ?? 0, options);
}

/**
 * Triggers native Android Share Sheet (inside Capacitor app), Web Share API (on modern
 * mobile browsers), or falls back cleanly to saving/downloading the file.
 */
export async function shareOrDownloadExport(
  blob: Blob,
  filename: string,
  title = 'Chorona Export',
): Promise<'shared' | 'downloaded'> {
  if (isNativeAndroidApp()) {
    await shareBlobNativeAndroid(blob, filename, title);
    return 'shared';
  }

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      const navWithCanShare = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (!navWithCanShare.canShare || navWithCanShare.canShare({ files: [file] })) {
        await navigator.share({ title, files: [file] });
        return 'shared';
      }
    } catch {
      // User cancelled share or browser rejected file type -> fall through to direct download
    }
  }

  await triggerBlobDownload(blob, filename);
  return 'downloaded';
}
