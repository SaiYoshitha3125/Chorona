import { MediaAsset, MediaKind, createId } from '@/model';
import { ChoronaDatabase, choronaDb, saveMediaBinary } from '@/storage';

export interface ImportedMediaResult {
  asset: MediaAsset;
  blob: Blob;
  thumbnailDataUrl?: string;
  waveformPeaks?: number[];
}

const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v', 'mkv', 'ogv']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'opus']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg']);

/**
 * Infers MediaKind from MIME type with a file-extension fallback.
 */
export function detectMediaKind(file: { name: string; type: string }): MediaKind | null {
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  if (file.type.startsWith('image/')) return 'image';

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  if (IMAGE_EXTS.has(ext)) return 'image';
  return null;
}

/**
 * Computes aspect-preserving fit-contain scale so imported media fits cleanly
 * inside the project canvas regardless of resolution (e.g. 4K -> 720p or 9:16).
 */
export function computeFitScale(
  mediaWidth: number,
  mediaHeight: number,
  canvasWidth: number,
  canvasHeight: number,
): number {
  if (mediaWidth <= 0 || mediaHeight <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return 1;
  }
  return Math.min(canvasWidth / mediaWidth, canvasHeight / mediaHeight);
}

/**
 * Extracts normalized [0..1] waveform peaks from PCM channel data.
 * Pure & deterministic so it can run on main thread, Web Worker, or Vitest.
 */
export function computeWaveformPeaksFromChannel(
  channelData: Float32Array,
  barCount = 120,
): number[] {
  const safeBars = Math.max(1, Math.floor(barCount));
  if (channelData.length === 0) {
    return Array.from({ length: safeBars }, () => 0);
  }

  const samplesPerBar = Math.max(1, Math.floor(channelData.length / safeBars));
  const rawPeaks: number[] = [];
  let maxPeak = 0;

  for (let bar = 0; bar < safeBars; bar++) {
    const start = bar * samplesPerBar;
    const end = bar === safeBars - 1 ? channelData.length : Math.min(channelData.length, start + samplesPerBar);
    let peak = 0;
    // Stride large buckets to stay fast on long audio tracks
    const stride = Math.max(1, Math.floor((end - start) / 256));
    for (let i = start; i < end; i += stride) {
      const abs = Math.abs(channelData[i]);
      if (abs > peak) peak = abs;
    }
    rawPeaks.push(peak);
    if (peak > maxPeak) maxPeak = peak;
  }

  if (maxPeak <= 1e-6) {
    return rawPeaks.map(() => 0);
  }
  return rawPeaks.map((v) => Number((v / maxPeak).toFixed(3)));
}

function captureThumbnailDataUrl(
  source: HTMLImageElement | HTMLVideoElement,
  srcWidth: number,
  srcHeight: number,
  maxEdge = 240,
): string | undefined {
  if (typeof document === 'undefined' || srcWidth <= 0 || srcHeight <= 0) return undefined;
  const scale = Math.min(1, maxEdge / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(source, 0, 0, w, h);
  try {
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return undefined;
  }
}

async function probeImage(blob: Blob): Promise<{
  width: number;
  height: number;
  thumbnailDataUrl?: string;
}> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image file.'));
      el.src = url;
    });
    const width = img.naturalWidth || 1280;
    const height = img.naturalHeight || 720;
    const thumbnailDataUrl = captureThumbnailDataUrl(img, width, height);
    return { width, height, thumbnailDataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideo(blob: Blob): Promise<{
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  thumbnailDataUrl?: string;
}> {
  const url = URL.createObjectURL(blob);
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = url;

    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timed out reading video metadata.')), 10_000);
      video.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        clearTimeout(timeout);
        reject(new Error('Failed to decode video metadata.'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
    const width = video.videoWidth || 1280;
    const height = video.videoHeight || 720;

    // Seek briefly to grab a poster frame thumbnail
    let thumbnailDataUrl: string | undefined;
    try {
      const seekTime = Math.min(0.2, duration * 0.1);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1500);
        video.onseeked = () => {
          clearTimeout(timer);
          resolve();
        };
        video.currentTime = seekTime;
      });
      thumbnailDataUrl = captureThumbnailDataUrl(video, width, height);
    } catch {
      thumbnailDataUrl = undefined;
    }

    // Best-effort browser audio-track detection (falls back to true so Web Audio can attempt decode)
    const mozHasAudio = (video as unknown as { mozHasAudio?: boolean }).mozHasAudio;
    const webkitDecoded = (video as unknown as { webkitAudioDecodedByteCount?: number })
      .webkitAudioDecodedByteCount;
    const audioTracks = (video as unknown as { audioTracks?: { length: number } }).audioTracks;
    let hasAudio = true;
    if (typeof mozHasAudio === 'boolean') hasAudio = mozHasAudio;
    else if (audioTracks && typeof audioTracks.length === 'number') hasAudio = audioTracks.length > 0;
    else if (typeof webkitDecoded === 'number' && webkitDecoded === 0) hasAudio = true;

    return { duration, width, height, hasAudio, thumbnailDataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function tryParsePcmWav(blob: Blob): Promise<{
  duration: number;
  waveformPeaks: number[];
} | null> {
  if (blob.size < 44) return null;
  try {
    const buf = await blob.arrayBuffer();
    if (buf.byteLength < 44) return null;
    const view = new DataView(buf);
    const riff =
      String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    const wave =
      String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
    if (riff !== 'RIFF' || wave !== 'WAVE') return null;

    let audioFormat = 0;
    let numChannels = 0;
    let sampleRate = 0;
    let bitsPerSample = 0;
    let dataOffset = -1;
    let dataSize = 0;

    let offset = 12;
    while (offset + 8 <= buf.byteLength) {
      const chunkId = String.fromCharCode(
        view.getUint8(offset),
        view.getUint8(offset + 1),
        view.getUint8(offset + 2),
        view.getUint8(offset + 3),
      );
      const chunkSize = view.getUint32(offset + 4, true);
      const payload = offset + 8;
      if (chunkId === 'fmt ' && payload + 16 <= buf.byteLength) {
        audioFormat = view.getUint16(payload, true);
        numChannels = view.getUint16(payload + 2, true);
        sampleRate = view.getUint32(payload + 4, true);
        bitsPerSample = view.getUint16(payload + 14, true);
      } else if (chunkId === 'data') {
        dataOffset = payload;
        dataSize = Math.min(chunkSize, buf.byteLength - payload);
      }
      offset = payload + chunkSize + (chunkSize % 2);
    }

    if (
      audioFormat !== 1 ||
      bitsPerSample !== 16 ||
      numChannels <= 0 ||
      sampleRate <= 0 ||
      dataOffset < 0 ||
      dataSize <= 0
    ) {
      return null;
    }

    const bytesPerFrame = numChannels * 2;
    const totalFrames = Math.floor(dataSize / bytesPerFrame);
    const duration = totalFrames > 0 ? totalFrames / sampleRate : 5;
    const sampleStep = Math.max(1, Math.floor(totalFrames / 2400));
    const channel = new Float32Array(Math.max(1, Math.ceil(totalFrames / sampleStep)));
    let outIdx = 0;
    for (let f = 0; f < totalFrames && outIdx < channel.length; f += sampleStep) {
      channel[outIdx++] = view.getInt16(dataOffset + f * bytesPerFrame, true) / 32768;
    }
    return {
      duration,
      waveformPeaks: computeWaveformPeaksFromChannel(channel, 120),
    };
  } catch {
    return null;
  }
}

async function decodeWaveformAndDuration(blob: Blob): Promise<{
  duration: number;
  waveformPeaks: number[];
}> {
  // Fast, deterministic zero-AudioContext parser for standard 16-bit PCM WAV files
  const wavParsed = await tryParsePcmWav(blob);
  if (wavParsed) return wavParsed;

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      const buffer = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      const channel = decoded.getChannelData(0);
      return {
        duration: decoded.duration > 0 ? decoded.duration : 5,
        waveformPeaks: computeWaveformPeaksFromChannel(channel, 120),
      };
    } catch {
      // Fall through to HTMLAudioElement metadata probe
    } finally {
      await ctx.close().catch(() => {});
    }
  }

  // Fallback duration probe via <audio>
  const url = URL.createObjectURL(blob);
  try {
    const audio = document.createElement('audio');
    audio.preload = 'metadata';
    audio.src = url;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 5000);
      audio.onloadedmetadata = () => {
        clearTimeout(timer);
        resolve();
      };
      audio.onerror = () => {
        clearTimeout(timer);
        resolve();
      };
    });
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 5;
    return { duration, waveformPeaks: Array.from({ length: 120 }, () => 0.35) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Imports a user-selected or recorded media File into local OPFS/IndexedDB storage,
 * extracts metadata, thumbnails, and waveform peaks, and returns the MediaAsset record.
 */
export async function importMediaFile(
  file: File,
  db: ChoronaDatabase = choronaDb,
): Promise<ImportedMediaResult> {
  const kind = detectMediaKind(file);
  if (!kind) {
    throw new Error(`Unsupported file format: "${file.name}" (${file.type || 'unknown MIME'}).`);
  }

  const assetId = createId('med');
  const sourceRef = await saveMediaBinary(assetId, file, db);

  let duration = 5;
  let width: number | undefined;
  let height: number | undefined;
  let hasAudio = false;
  let thumbnailDataUrl: string | undefined;
  let waveformPeaks: number[] | undefined;

  if (kind === 'image') {
    const info = await probeImage(file);
    duration = 5; // Default still-image clip duration on timeline
    width = info.width;
    height = info.height;
    thumbnailDataUrl = info.thumbnailDataUrl;
  } else if (kind === 'video') {
    const info = await probeVideo(file);
    duration = info.duration;
    width = info.width;
    height = info.height;
    hasAudio = info.hasAudio;
    thumbnailDataUrl = info.thumbnailDataUrl;
    // Try extracting waveform peaks from the video's audio track (non-fatal if silent or unsupported codec)
    try {
      const audioInfo = await decodeWaveformAndDuration(file);
      waveformPeaks = audioInfo.waveformPeaks;
    } catch {
      waveformPeaks = undefined;
    }
  } else if (kind === 'audio') {
    const info = await decodeWaveformAndDuration(file);
    duration = info.duration;
    hasAudio = true;
    waveformPeaks = info.waveformPeaks;
  }

  const asset: MediaAsset = {
    id: assetId,
    name: file.name,
    kind,
    mimeType: file.type || `${kind}/*`,
    sizeBytes: file.size,
    duration,
    width,
    height,
    hasAudio,
    sourceRef,
    createdAt: new Date().toISOString(),
  };

  if (thumbnailDataUrl || waveformPeaks) {
    await db.mediaCaches.put({
      assetId,
      thumbnailDataUrl,
      waveformPeaks,
      updatedAt: new Date().toISOString(),
    });
  }

  return { asset, blob: file, thumbnailDataUrl, waveformPeaks };
}
