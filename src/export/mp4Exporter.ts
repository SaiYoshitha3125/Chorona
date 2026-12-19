import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { Project, getProjectDuration } from '@/model';
import { RenderEngine, renderFrame } from '@/engine';
import { MediaRegistry, mediaRegistry } from '@/media';
import { mixProjectAudioOffline } from '@/audio';
import { isNativeAndroidApp, saveBlobNativeAndroid } from './nativeAndroidBridge';

export type ExportResolutionPreset = '480p' | '720p' | '1080p' | '1440p' | '4k' | 'project';

export interface Mp4ExportOptions {
  resolutionPreset: ExportResolutionPreset;
  fps: number;
  videoBitrateMbps: number;
  includeAudio: boolean;
  preferredCodec?: 'h264' | 'h265' | 'av1';
  signal?: AbortSignal;
  onProgress?: (progress: Mp4ExportProgress) => void;
  registry?: MediaRegistry;
}

export interface Mp4ExportProgress {
  phase: 'preparing' | 'rendering-video' | 'encoding-audio' | 'muxing' | 'done';
  /** Normalized progress in [0, 1]. */
  progress: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export interface Mp4ExportResult {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
  fps: number;
  frameCount: number;
  durationSeconds: number;
  hasAudio: boolean;
  videoCodec: string;
  sizeBytes: number;
}

const H264_CODEC_CANDIDATES = [
  'avc1.640028', // High Profile Level 4.0
  'avc1.4d002a', // Main Profile Level 4.2
  'avc1.42001f', // Baseline Level 3.1
  'avc1.42E01E', // Constrained Baseline Level 3.0
];

function makeEven(n: number): number {
  const rounded = Math.max(16, Math.round(n));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

/**
 * Computes even H.264-compatible output dimensions matching the project's aspect ratio.
 */
export function computeExportDimensions(
  projectWidth: number,
  projectHeight: number,
  preset: ExportResolutionPreset,
): { width: number; height: number } {
  if (preset === 'project') {
    return { width: makeEven(projectWidth), height: makeEven(projectHeight) };
  }

  const targetShortEdge =
    preset === '480p'
      ? 480
      : preset === '720p'
        ? 720
        : preset === '1080p'
          ? 1080
          : preset === '1440p'
            ? 1440
            : 2160;
  const isLandscape = projectWidth >= projectHeight;
  const aspect = projectWidth / Math.max(1, projectHeight);

  if (isLandscape) {
    const height = makeEven(targetShortEdge);
    const width = makeEven(height * aspect);
    return { width, height };
  }
  const width = makeEven(targetShortEdge);
  const height = makeEven(width / aspect);
  return { width, height };
}

export function isWebCodecsExportSupported(): boolean {
  return (
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof VideoEncoder.isConfigSupported === 'function'
  );
}

async function selectSupportedH264Codec(
  width: number,
  height: number,
  fps: number,
  bitrate: number,
): Promise<string | null> {
  for (const codec of H264_CODEC_CANDIDATES) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        framerate: fps,
        bitrate,
        avc: { format: 'avc' },
      });
      if (support.supported) {
        return codec;
      }
    } catch {
      // Try next H.264 profile
    }
  }
  return null;
}

async function isAacEncodingSupported(
  sampleRate: number,
  numberOfChannels: number,
): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return false;
  }
  try {
    const res = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate,
      numberOfChannels,
      bitrate: 192_000,
    });
    return Boolean(res.supported);
  } catch {
    return false;
  }
}

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[^a-zA-Z0-9-_ ]+/g, '')
    .replace(/\s+/g, '-')
    .toLowerCase();
  return `${cleaned || 'chorona-export'}.mp4`;
}

/**
 * Exports a Chorona Project to a standards-compliant MP4 (H.264 + optional AAC)
 * completely on-device using WebCodecs + mp4-muxer and the EXACT same
 * renderFrame(project, time) function as live preview.
 */
export async function exportProjectToMp4(
  project: Project,
  options: Mp4ExportOptions,
): Promise<Mp4ExportResult> {
  const {
    resolutionPreset,
    fps,
    videoBitrateMbps,
    includeAudio,
    signal,
    onProgress,
    registry = mediaRegistry,
  } = options;

  if (!isWebCodecsExportSupported()) {
    // TODO(Phase 2/5): Add optional lazy-loaded ffmpeg.wasm (LGPL) fallback for browsers lacking WebCodecs H.264.
    throw new Error(
      'WebCodecs VideoEncoder is not available in this browser. Use a Chromium-based or Safari 16.4+ browser for native client-side MP4 export.',
    );
  }

  const durationSeconds = getProjectDuration(project);
  if (durationSeconds <= 0) {
    throw new Error('Cannot export an empty timeline. Add at least one clip first.');
  }

  const safeFps = Math.max(1, Math.min(60, Math.round(fps)));
  const totalFrames = Math.max(1, Math.ceil(durationSeconds * safeFps));
  const { width, height } = computeExportDimensions(
    project.canvas.width,
    project.canvas.height,
    resolutionPreset,
  );
  const bitrate = Math.max(500_000, Math.round(videoBitrateMbps * 1_000_000));

  onProgress?.({
    phase: 'preparing',
    progress: 0.02,
    currentFrame: 0,
    totalFrames,
    message: 'Checking H.264/AAC codec support…',
  });

  const videoCodec = await selectSupportedH264Codec(width, height, safeFps, bitrate);
  if (!videoCodec) {
    throw new Error(
      `No supported H.264 WebCodecs profile found for ${width}x${height} @ ${safeFps}fps.`,
    );
  }

  if (signal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  // Mix audio offline before creating muxer so we know whether to declare an AAC audio track
  const audioSampleRate = 48_000;
  let mixedAudio: AudioBuffer | null = null;
  let canEncodeAudio = false;

  if (includeAudio) {
    mixedAudio = await mixProjectAudioOffline(project, registry, audioSampleRate);
    if (mixedAudio) {
      canEncodeAudio = await isAacEncodingSupported(
        mixedAudio.sampleRate,
        mixedAudio.numberOfChannels,
      );
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: safeFps,
    },
    audio:
      mixedAudio && canEncodeAudio
        ? {
            codec: 'aac',
            numberOfChannels: mixedAudio.numberOfChannels,
            sampleRate: mixedAudio.sampleRate,
          }
        : undefined,
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });

  videoEncoder.configure({
    codec: videoCodec,
    width,
    height,
    bitrate,
    framerate: safeFps,
    avc: { format: 'avc' },
  });

  // Render at exact project canvas size via renderFrame(), then scale cleanly if output dims differ
  const renderCanvas = document.createElement('canvas');
  renderCanvas.width = project.canvas.width;
  renderCanvas.height = project.canvas.height;

  const needsScale = width !== project.canvas.width || height !== project.canvas.height;
  const outputCanvas = needsScale ? document.createElement('canvas') : renderCanvas;
  if (needsScale) {
    outputCanvas.width = width;
    outputCanvas.height = height;
  }
  const outputCtx = needsScale ? outputCanvas.getContext('2d') : null;
  if (outputCtx) {
    outputCtx.imageSmoothingEnabled = true;
    outputCtx.imageSmoothingQuality = 'high';
  }

  const exportEngine = new RenderEngine(64);
  const mediaResolver = registry.createFrameResolver();
  const frameDurationUs = Math.round(1_000_000 / safeFps);
  const keyframeInterval = Math.max(1, safeFps * 2);

  try {
    for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      if (encoderError) {
        throw encoderError;
      }

      const timeSeconds = frameIdx / safeFps;

      // Ensure any active video elements are accurately seeked to this frame's source timestamp
      await registry.prepareFrameForTime(project, timeSeconds);

      // Single deterministic rendering function shared with live preview
      renderFrame(project, timeSeconds, renderCanvas, {
        engine: exportEngine,
        mediaResolver,
      });

      if (needsScale && outputCtx) {
        outputCtx.clearRect(0, 0, width, height);
        outputCtx.drawImage(renderCanvas, 0, 0, width, height);
      }

      const timestampUs = Math.round(frameIdx * (1_000_000 / safeFps));
      const frame = new VideoFrame(outputCanvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      // Backpressure guard keeps GPU/encoder queue memory bounded
      while (videoEncoder.encodeQueueSize > 6) {
        if (signal?.aborted) {
          frame.close();
          throw new DOMException('Export cancelled', 'AbortError');
        }
        await yieldToMainThread();
      }

      videoEncoder.encode(frame, { keyFrame: frameIdx % keyframeInterval === 0 });
      frame.close();

      if (frameIdx % 8 === 0 || frameIdx === totalFrames - 1) {
        const videoProgress = (frameIdx + 1) / totalFrames;
        onProgress?.({
          phase: 'rendering-video',
          progress: 0.05 + videoProgress * (mixedAudio && canEncodeAudio ? 0.78 : 0.9),
          currentFrame: frameIdx + 1,
          totalFrames,
          message: `Encoding frame ${frameIdx + 1} / ${totalFrames}`,
        });
        await yieldToMainThread();
      }
    }

    await videoEncoder.flush();
    if (encoderError) throw encoderError;

    // Encode mixed offline audio via WebCodecs AudioEncoder (AAC)
    if (mixedAudio && canEncodeAudio) {
      onProgress?.({
        phase: 'encoding-audio',
        progress: 0.86,
        currentFrame: totalFrames,
        totalFrames,
        message: 'Encoding AAC audio track…',
      });

      let audioError: Error | null = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          muxer.addAudioChunk(chunk, meta);
        },
        error: (err) => {
          audioError = err instanceof Error ? err : new Error(String(err));
        },
      });

      audioEncoder.configure({
        codec: 'mp4a.40.2',
        numberOfChannels: mixedAudio.numberOfChannels,
        sampleRate: mixedAudio.sampleRate,
        bitrate: 192_000,
      });

      const channels = mixedAudio.numberOfChannels;
      const totalSamples = mixedAudio.length;
      const chunkFrames = 1024;

      try {
        for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
          if (signal?.aborted) {
            throw new DOMException('Export cancelled', 'AbortError');
          }
          if (audioError) throw audioError;

          const framesInChunk = Math.min(chunkFrames, totalSamples - offset);
          const planar = new Float32Array(framesInChunk * channels);
          for (let ch = 0; ch < channels; ch++) {
            const channelSlice = mixedAudio
              .getChannelData(ch)
              .subarray(offset, offset + framesInChunk);
            planar.set(channelSlice, ch * framesInChunk);
          }

          const timestampUs = Math.round((offset / mixedAudio.sampleRate) * 1_000_000);
          const audioData = new AudioData({
            format: 'f32-planar',
            sampleRate: mixedAudio.sampleRate,
            numberOfFrames: framesInChunk,
            numberOfChannels: channels,
            timestamp: timestampUs,
            data: planar,
          });
          audioEncoder.encode(audioData);
          audioData.close();
        }
        await audioEncoder.flush();
        if (audioError) throw audioError;
      } finally {
        if (audioEncoder.state !== 'closed') {
          audioEncoder.close();
        }
      }
    }

    onProgress?.({
      phase: 'muxing',
      progress: 0.96,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Finalizing MP4 container…',
    });

    muxer.finalize();

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const filename = sanitizeFilename(project.name);

    onProgress?.({
      phase: 'done',
      progress: 1,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Export complete',
    });

    return {
      blob,
      filename,
      width,
      height,
      fps: safeFps,
      frameCount: totalFrames,
      durationSeconds,
      hasAudio: Boolean(mixedAudio && canEncodeAudio),
      videoCodec,
      sizeBytes: blob.size,
    };
  } finally {
    if (videoEncoder.state !== 'closed') {
      videoEncoder.close();
    }
    exportEngine.dispose();
  }
}

export async function triggerBlobDownload(
  blob: Blob,
  filename: string,
): Promise<string> {
  if (isNativeAndroidApp()) {
    const saved = await saveBlobNativeAndroid(blob, filename);
    return `Saved to ${saved.location}`;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return `Downloaded ${filename}`;
}
