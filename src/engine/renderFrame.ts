import { Project } from '@/model';
import { AutoCutoutProcessor } from '@/ai/segmentationEngine';
import { EvaluatedLayer, EvaluatedScene, evaluateSceneAtTime } from './sceneGraph';
import { Canvas2DFallbackRenderer } from './canvas2d/Canvas2DFallbackRenderer';
import { LottieSurfaceManager } from './surfaces/lottiePlayer';
import {
  CaptionHighlightOptions,
  renderStickerSurface,
  renderTextSurface,
} from './surfaces/rasterizer';
import { SurfaceCache } from './surfaces/surfaceCache';
import {
  LayerSurfaceResolver,
  ResolvedLayerSurface,
  WebGL2Renderer,
} from './webgl/WebGL2Renderer';

export type RenderBackend = 'webgl2' | 'canvas2d' | 'headless';

export type RenderTargetCanvas = HTMLCanvasElement | OffscreenCanvas;

export type MediaFrameResolver = (
  assetId: string,
  sourceTime: number,
  layer: EvaluatedLayer,
) => ResolvedLayerSurface | null;

export interface RenderFrameOptions {
  preferredBackend?: 'webgl2' | 'canvas2d';
  mediaResolver?: MediaFrameResolver;
  engine?: RenderEngine;
  /** Optional callback triggered when an async SVG or Lottie surface becomes ready. */
  onAsyncSurfaceReady?: () => void;
}

export interface RenderFrameResult {
  scene: EvaluatedScene;
  backend: RenderBackend;
  activeLayers: number;
  renderTimeMs: number;
}

/**
 * Stateful host for WebGL2 / Canvas2D renderers, Lottie animations, and bounded surface caches.
 */
export class RenderEngine {
  private readonly surfaceCache: SurfaceCache;
  private readonly lottieManager: LottieSurfaceManager;
  private readonly cutoutProcessor: AutoCutoutProcessor;
  private webglRenderers = new WeakMap<RenderTargetCanvas, WebGL2Renderer>();
  private canvas2dRenderers = new WeakMap<RenderTargetCanvas, Canvas2DFallbackRenderer>();
  private activeWebGLList = new Set<WebGL2Renderer>();

  constructor(maxCachedSurfaces = 64) {
    this.surfaceCache = new SurfaceCache(maxCachedSurfaces);
    this.lottieManager = new LottieSurfaceManager();
    this.cutoutProcessor = new AutoCutoutProcessor();
  }

  get cachedSurfaceCount(): number {
    return this.surfaceCache.size;
  }

  resolveLayerSurface(
    layer: EvaluatedLayer,
    mediaResolver?: MediaFrameResolver,
    onAsyncSurfaceReady?: () => void,
  ): ResolvedLayerSurface | null {
    switch (layer.source.kind) {
      case 'text': {
        const textPayload = layer.source.text;
        const charCount =
          layer.textRevealRatio >= 0.999
            ? textPayload.text.length
            : Math.max(1, Math.round(textPayload.text.length * layer.textRevealRatio));

        // Resolve active word index for animated caption styles (word-highlight, karaoke, pop)
        let captionOpts: CaptionHighlightOptions | undefined;
        const capFx = layer.effects.find((e) => e.type === 'caption-style');
        if (capFx && typeof capFx.params.style === 'string' && capFx.params.style !== 'classic') {
          let activeWordIndex = 0;
          if (typeof capFx.params.wordsJson === 'string') {
            try {
              const words = JSON.parse(capFx.params.wordsJson) as {
                start: number;
                end: number;
              }[];
              for (let i = 0; i < words.length; i++) {
                if (layer.localTime >= words[i].start) {
                  activeWordIndex = i;
                }
              }
            } catch {
              activeWordIndex = 0;
            }
          }
          captionOpts = {
            style: capFx.params.style as CaptionHighlightOptions['style'],
            highlightColor:
              typeof capFx.params.highlightColor === 'string'
                ? capFx.params.highlightColor
                : '#f59e0b',
            activeWordIndex,
          };
        }

        const key = `text:${charCount}:${captionOpts ? `${captionOpts.style}:${captionOpts.activeWordIndex}:${captionOpts.highlightColor}` : 'std'}:${JSON.stringify(textPayload)}`;
        const surface = this.surfaceCache.getOrCreate(key, () =>
          renderTextSurface(textPayload, layer.textRevealRatio, captionOpts),
        );
        return {
          source: surface.canvas,
          width: surface.width,
          height: surface.height,
          version: surface.cacheKey,
        };
      }
      case 'sticker': {
        const sticker = layer.source.sticker;
        if (sticker.kind === 'lottie') {
          const rendered = this.lottieManager.renderAtTime(
            layer.layerKey,
            sticker.value,
            sticker.width,
            sticker.height,
            layer.localTime,
            onAsyncSurfaceReady,
          );
          return {
            source: rendered.canvas,
            width: rendered.width,
            height: rendered.height,
            version: rendered.version,
          };
        }

        if (sticker.kind === 'svg') {
          // SVG image decode may complete asynchronously; bypass stale pending cache entries
          const surface = renderStickerSurface(sticker, onAsyncSurfaceReady);
          return {
            source: surface.canvas,
            width: surface.width,
            height: surface.height,
            version: surface.cacheKey,
          };
        }

        const key = `sticker:${JSON.stringify(sticker)}`;
        const surface = this.surfaceCache.getOrCreate(key, () =>
          renderStickerSurface(sticker, onAsyncSurfaceReady),
        );
        return {
          source: surface.canvas,
          width: surface.width,
          height: surface.height,
          version: surface.cacheKey,
        };
      }
      case 'media': {
        const resolved = mediaResolver
          ? mediaResolver(layer.source.assetId, layer.sourceTime, layer)
          : null;
        if (!resolved) return null;

        // Apply on-device Auto Cutout segmentation if enabled on this clip
        const cutoutFx = layer.effects.find((e) => e.enabled && e.type === 'auto-cutout');
        if (cutoutFx) {
          const mode = cutoutFx.params.mode === 'mediapipe' ? 'mediapipe' : 'fast';
          const sensitivity =
            typeof cutoutFx.params.sensitivity === 'number' ? cutoutFx.params.sensitivity : 0.35;
          const temporalSmoothing =
            typeof cutoutFx.params.temporalSmoothing === 'number'
              ? cutoutFx.params.temporalSmoothing
              : 0.65;
          const cutoutCanvas = this.cutoutProcessor.applyCutout(
            layer.layerKey,
            resolved.source as CanvasImageSource,
            resolved.width,
            resolved.height,
            { mode, sensitivity, temporalSmoothing },
            onAsyncSurfaceReady,
          );
          return {
            source: cutoutCanvas,
            width: resolved.width,
            height: resolved.height,
            version: `${resolved.version}:cutout:${mode}:${sensitivity.toFixed(2)}`,
          };
        }
        return resolved;
      }
      default:
        return null;
    }
  }

  render(
    project: Project,
    time: number,
    target: RenderTargetCanvas | null,
    options: Omit<RenderFrameOptions, 'engine'> = {},
  ): RenderFrameResult {
    const startMs =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scene = evaluateSceneAtTime(project, time);

    if (!target) {
      const elapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
      return {
        scene,
        backend: 'headless',
        activeLayers: scene.layers.length,
        renderTimeMs: elapsed,
      };
    }

    const resolver: LayerSurfaceResolver = (layer) =>
      this.resolveLayerSurface(layer, options.mediaResolver, options.onAsyncSurfaceReady);

    let backend: RenderBackend = 'headless';
    const wantWebGL = options.preferredBackend !== 'canvas2d';

    if (wantWebGL) {
      let glRenderer = this.webglRenderers.get(target);
      if (!glRenderer) {
        try {
          const gl = target.getContext('webgl2', {
            alpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: true,
          }) as WebGL2RenderingContext | null;
          if (gl) {
            glRenderer = new WebGL2Renderer(gl);
            this.webglRenderers.set(target, glRenderer);
            this.activeWebGLList.add(glRenderer);
          }
        } catch {
          glRenderer = undefined;
        }
      }

      if (glRenderer) {
        glRenderer.renderScene(scene, resolver);
        backend = 'webgl2';
      }
    }

    if (backend === 'headless') {
      let c2dRenderer = this.canvas2dRenderers.get(target);
      if (!c2dRenderer) {
        const ctx = target.getContext('2d') as
          | CanvasRenderingContext2D
          | OffscreenCanvasRenderingContext2D
          | null;
        if (ctx) {
          c2dRenderer = new Canvas2DFallbackRenderer(ctx);
          this.canvas2dRenderers.set(target, c2dRenderer);
        }
      }

      if (c2dRenderer) {
        c2dRenderer.renderScene(scene, resolver);
        backend = 'canvas2d';
      }
    }

    const elapsed =
      (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;

    return {
      scene,
      backend,
      activeLayers: scene.layers.length,
      renderTimeMs: elapsed,
    };
  }

  dispose(): void {
    for (const renderer of this.activeWebGLList) {
      renderer.dispose();
    }
    this.activeWebGLList.clear();
    this.lottieManager.dispose();
    this.cutoutProcessor.dispose();
    this.surfaceCache.clear();
  }
}

const defaultEngine = new RenderEngine();

export function renderFrame(
  project: Project,
  time: number,
  target: RenderTargetCanvas | null = null,
  options: RenderFrameOptions = {},
): RenderFrameResult {
  const engine = options.engine ?? defaultEngine;
  return engine.render(project, time, target, options);
}
