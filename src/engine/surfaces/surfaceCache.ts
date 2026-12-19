import { RasterizedSurface } from './rasterizer';

/**
 * Bounded LRU cache for rasterized Canvas 2D surfaces (text & procedural stickers).
 * Prevents per-frame text re-rasterization while keeping memory strictly bounded.
 */
export class SurfaceCache {
  private readonly maxEntries: number;
  private readonly cache = new Map<string, RasterizedSurface>();

  constructor(maxEntries = 64) {
    this.maxEntries = Math.max(4, maxEntries);
  }

  getOrCreate(key: string, factory: () => RasterizedSurface): RasterizedSurface {
    const hit = this.cache.get(key);
    if (hit) {
      // Refresh LRU ordering
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }

    const created = factory();
    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, created);
    return created;
  }

  get size(): number {
    return this.cache.size;
  }

  clear(): void {
    this.cache.clear();
  }
}
