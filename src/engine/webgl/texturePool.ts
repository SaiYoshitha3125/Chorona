/**
 * Bounded LRU GPU texture cache for WebGL2.
 * Ensures GPU memory remains bounded across long timelines and 4K projects.
 */

export type TextureSource =
  | HTMLCanvasElement
  | OffscreenCanvas
  | HTMLImageElement
  | HTMLVideoElement
  | ImageBitmap;

interface CachedTexture {
  key: string;
  texture: WebGLTexture;
  width: number;
  height: number;
  version: string;
  lastUsedFrame: number;
}

export class TexturePool {
  private readonly gl: WebGL2RenderingContext;
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CachedTexture>();
  private frameCounter = 0;

  constructor(gl: WebGL2RenderingContext, maxEntries = 64) {
    this.gl = gl;
    this.maxEntries = Math.max(4, maxEntries);
  }

  /** Advances the internal LRU clock once per rendered frame. */
  beginFrame(): void {
    this.frameCounter += 1;
  }

  /**
   * Returns a GPU texture for `key`, uploading `source` only if not cached
   * or if `version` changed (e.g., new video timestamp or edited text).
   */
  getOrUpload(
    key: string,
    source: TextureSource,
    width: number,
    height: number,
    version: string,
  ): WebGLTexture {
    const existing = this.entries.get(key);
    if (existing) {
      existing.lastUsedFrame = this.frameCounter;
      if (existing.version === version && existing.width === width && existing.height === height) {
        return existing.texture;
      }
      this.uploadIntoTexture(existing.texture, source);
      existing.version = version;
      existing.width = width;
      existing.height = height;
      return existing.texture;
    }

    if (this.entries.size >= this.maxEntries) {
      this.evictLeastRecentlyUsed();
    }

    const texture = this.gl.createTexture();
    if (!texture) {
      throw new Error('WebGL2 failed to allocate texture.');
    }

    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.uploadIntoTexture(texture, source);

    this.entries.set(key, {
      key,
      texture,
      width,
      height,
      version,
      lastUsedFrame: this.frameCounter,
    });

    return texture;
  }

  get size(): number {
    return this.entries.size;
  }

  private uploadIntoTexture(texture: WebGLTexture, source: TextureSource): void {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source as TexImageSource);
  }

  private evictLeastRecentlyUsed(): void {
    let oldestKey: string | null = null;
    let oldestFrame = Number.POSITIVE_INFINITY;

    for (const entry of this.entries.values()) {
      if (entry.lastUsedFrame < oldestFrame) {
        oldestFrame = entry.lastUsedFrame;
        oldestKey = entry.key;
      }
    }

    if (oldestKey) {
      const removed = this.entries.get(oldestKey);
      if (removed) {
        this.gl.deleteTexture(removed.texture);
      }
      this.entries.delete(oldestKey);
    }
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      this.gl.deleteTexture(entry.texture);
    }
    this.entries.clear();
  }
}
