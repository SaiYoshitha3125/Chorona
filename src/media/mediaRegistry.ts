import { MediaAsset, Project } from '@/model';
import { MediaFrameResolver, ResolvedLayerSurface, evaluateSceneAtTime } from '@/engine';
import { ChoronaDatabase, choronaDb, loadMediaBinary } from '@/storage';

export interface MediaRuntimeEntry {
  asset: MediaAsset;
  objectUrl: string;
  image?: HTMLImageElement;
  video?: HTMLVideoElement;
  audioBuffer?: AudioBuffer | null;
  thumbnailDataUrl?: string;
  waveformPeaks?: number[];
  /** Pending audio decode promise so concurrent requests share one decode. */
  audioDecodePromise?: Promise<AudioBuffer | null>;
}

/**
 * Manages live decoded media surfaces (HTMLImageElement, HTMLVideoElement, AudioBuffer),
 * thumbnails, and waveforms in memory, backed by OPFS/IndexedDB persistence.
 *
 * Bridges persistent MediaAsset references to renderFrame(project, time) via createFrameResolver().
 */
export class MediaRegistry {
  private readonly entries = new Map<string, MediaRuntimeEntry>();
  private readonly listeners = new Set<() => void>();
  private loadingAssets = new Set<string>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  get(assetId: string): MediaRuntimeEntry | undefined {
    return this.entries.get(assetId);
  }

  /**
   * Registers a freshly imported or recovered media blob into memory.
   */
  async registerBlob(
    asset: MediaAsset,
    blob: Blob,
    extras?: { thumbnailDataUrl?: string; waveformPeaks?: number[] },
  ): Promise<MediaRuntimeEntry> {
    const existing = this.entries.get(asset.id);
    if (existing) {
      return existing;
    }

    let objectUrl = '';
    try {
      objectUrl = URL.createObjectURL(blob);
    } catch {
      objectUrl = '';
    }
    const entry: MediaRuntimeEntry = {
      asset,
      objectUrl,
      thumbnailDataUrl: extras?.thumbnailDataUrl,
      waveformPeaks: extras?.waveformPeaks,
    };

    if (asset.kind === 'image') {
      const img = new Image();
      img.decoding = 'async';
      img.src = objectUrl;
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
      entry.image = img;
    } else if (asset.kind === 'video') {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.src = objectUrl;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 4000);
        video.onloadeddata = () => {
          clearTimeout(timer);
          resolve();
        };
        video.onerror = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      entry.video = video;
    }

    this.entries.set(asset.id, entry);
    this.notify();
    return entry;
  }

  /**
   * Hydrates all mediaAssets referenced by a recovered/loaded Project from OPFS/IndexedDB.
   */
  async hydrateProjectMedia(
    project: Project,
    db: ChoronaDatabase = choronaDb,
  ): Promise<void> {
    const assets = Object.values(project.mediaAssets);
    await Promise.all(
      assets.map(async (asset) => {
        if (this.entries.has(asset.id) || this.loadingAssets.has(asset.id)) return;
        this.loadingAssets.add(asset.id);
        try {
          const blob = await loadMediaBinary(asset.sourceRef, db);
          if (!blob) return;
          const cache = await db.mediaCaches.get(asset.id);
          await this.registerBlob(asset, blob, {
            thumbnailDataUrl: cache?.thumbnailDataUrl,
            waveformPeaks: cache?.waveformPeaks,
          });
        } finally {
          this.loadingAssets.delete(asset.id);
        }
      }),
    );
  }

  /**
   * Lazily decodes and caches an AudioBuffer for an audio or video asset.
   */
  async getAudioBuffer(
    assetId: string,
    audioContext: BaseAudioContext,
  ): Promise<AudioBuffer | null> {
    const entry = this.entries.get(assetId);
    if (!entry) return null;
    if (entry.audioBuffer !== undefined) return entry.audioBuffer;
    if (entry.audioDecodePromise) return entry.audioDecodePromise;

    entry.audioDecodePromise = (async () => {
      try {
        const resp = await fetch(entry.objectUrl);
        const raw = await resp.arrayBuffer();
        const decoded = await audioContext.decodeAudioData(raw.slice(0));
        entry.audioBuffer = decoded;
        return decoded;
      } catch {
        entry.audioBuffer = null;
        return null;
      } finally {
        entry.audioDecodePromise = undefined;
      }
    })();

    return entry.audioDecodePromise;
  }

  /**
   * Precisely seeks a video element to `targetTime` and resolves once the decoded
   * frame is ready. Used for deterministic frame-by-frame MP4 export and scrub sync.
   */
  async seekVideoAccurate(assetId: string, targetTime: number): Promise<void> {
    const entry = this.entries.get(assetId);
    const video = entry?.video;
    if (!video || video.readyState < 1) return;

    const clamped = Math.max(
      0,
      Math.min(Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.001) : targetTime, targetTime),
    );

    if (Math.abs(video.currentTime - clamped) < 0.005 && video.readyState >= 2) {
      return;
    }

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        video.removeEventListener('seeked', done);
        video.removeEventListener('error', done);
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(done, 1500);
      video.addEventListener('seeked', done, { once: true });
      video.addEventListener('error', done, { once: true });
      try {
        video.currentTime = clamped;
      } catch {
        done();
      }
    });
  }

  /**
   * Awaits accurate seeking for every active video clip at `time` before calling renderFrame().
   */
  async prepareFrameForTime(project: Project, time: number): Promise<void> {
    const scene = evaluateSceneAtTime(project, time);
    const seeks: Promise<void>[] = [];
    for (const layer of scene.layers) {
      if (layer.source.kind === 'media') {
        const entry = this.entries.get(layer.source.assetId);
        if (entry?.video) {
          seeks.push(this.seekVideoAccurate(layer.source.assetId, layer.sourceTime));
        }
      }
    }
    if (seeks.length > 0) {
      await Promise.all(seeks);
    }
  }

  /**
   * Returns a MediaFrameResolver callback for renderFrame(project, time, canvas, { mediaResolver }).
   */
  createFrameResolver(): MediaFrameResolver {
    return (assetId, sourceTime): ResolvedLayerSurface | null => {
      const entry = this.entries.get(assetId);
      if (!entry) return null;

      if (entry.image && entry.image.complete && entry.image.naturalWidth > 0) {
        return {
          source: entry.image,
          width: entry.image.naturalWidth,
          height: entry.image.naturalHeight,
          version: `img:${assetId}`,
        };
      }

      if (entry.video && entry.video.readyState >= 2 && entry.video.videoWidth > 0) {
        // Trigger non-blocking preview seek if element drifts away from sourceTime
        const clamped = Math.max(
          0,
          Math.min(
            Number.isFinite(entry.video.duration) ? Math.max(0, entry.video.duration - 0.001) : sourceTime,
            sourceTime,
          ),
        );
        if (Math.abs(entry.video.currentTime - clamped) > 0.045 && !entry.video.seeking) {
          try {
            entry.video.currentTime = clamped;
          } catch {
            // Ignore transient seek state errors
          }
        }
        return {
          source: entry.video,
          width: entry.video.videoWidth,
          height: entry.video.videoHeight,
          version: `vid:${assetId}@${Math.round(entry.video.currentTime * 120)}`,
        };
      }

      return null;
    };
  }

  remove(assetId: string): void {
    const entry = this.entries.get(assetId);
    if (!entry) return;
    if (entry.video) {
      entry.video.pause();
      entry.video.removeAttribute('src');
      entry.video.load();
    }
    URL.revokeObjectURL(entry.objectUrl);
    this.entries.delete(assetId);
    this.notify();
  }

  dispose(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.remove(id);
    }
  }
}

export const mediaRegistry = new MediaRegistry();
