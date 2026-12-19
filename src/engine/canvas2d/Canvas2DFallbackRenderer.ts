import { BlendMode } from '@/model';
import { EvaluatedScene } from '../sceneGraph';
import { LayerSurfaceResolver } from '../webgl/WebGL2Renderer';

const BLEND_TO_COMPOSITE_OP: Record<BlendMode, GlobalCompositeOperation> = {
  normal: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  add: 'lighter',
  darken: 'darken',
  lighten: 'lighten',
  difference: 'difference',
};

/**
 * Deterministic Canvas 2D fallback renderer.
 * Mirrors WebGL2Renderer's coordinate space and compositing order when WebGL2
 * is unavailable (or explicitly requested for headless testing).
 */
export class Canvas2DFallbackRenderer {
  private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

  constructor(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  renderScene(scene: EvaluatedScene, resolveSurface: LayerSurfaceResolver): void {
    const ctx = this.ctx;
    const width = Math.max(1, Math.round(scene.canvas.width));
    const height = Math.max(1, Math.round(scene.canvas.height));

    if (ctx.canvas.width !== width || ctx.canvas.height !== height) {
      ctx.canvas.width = width;
      ctx.canvas.height = height;
    }

    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;

    // 1. Background fill
    const bg = scene.canvas.background;
    if (bg.type === 'gradient' && bg.stops.length >= 2) {
      const rad = ((bg.angleDeg - 90) * Math.PI) / 180;
      const dx = Math.cos(rad) * (width * 0.5);
      const dy = Math.sin(rad) * (height * 0.5);
      const grad = ctx.createLinearGradient(
        width * 0.5 - dx,
        height * 0.5 - dy,
        width * 0.5 + dx,
        height * 0.5 + dy,
      );
      const sorted = [...bg.stops].sort((a, b) => a.offset - b.offset);
      for (const stop of sorted) {
        grad.addColorStop(Math.max(0, Math.min(1, stop.offset)), stop.color);
      }
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle =
        bg.type === 'color'
          ? bg.color
          : bg.type === 'blur'
            ? (bg.tintColor ?? '#090d16')
            : (bg.stops[0]?.color ?? '#090d16');
      ctx.fillRect(0, 0, width, height);
    }

    // 2. Composite layers bottom-to-top
    for (const layer of scene.layers) {
      const surface = resolveSurface(layer);
      if (!surface) continue;

      const t = layer.transform;
      ctx.save();
      ctx.globalAlpha = layer.effectiveOpacity;
      ctx.globalCompositeOperation = BLEND_TO_COMPOSITE_OP[layer.blendMode] ?? 'source-over';

      const cx = width * (0.5 + t.x);
      const cy = height * (0.5 + t.y);
      ctx.translate(cx, cy);
      ctx.rotate((t.rotation * Math.PI) / 180);
      ctx.scale(t.flipH ? -t.scaleX : t.scaleX, t.flipV ? -t.scaleY : t.scaleY);

      const drawX = -surface.width * t.anchorX;
      const drawY = -surface.height * t.anchorY;

      // Optional hard mask clip in Canvas 2D fallback
      if (layer.mask && !layer.mask.invert) {
        const mx = drawX + surface.width * (0.5 + layer.mask.x);
        const my = drawY + surface.height * (0.5 + layer.mask.y);
        const mw = surface.width * layer.mask.width;
        const mh = surface.height * layer.mask.height;
        ctx.beginPath();
        if (layer.mask.shape === 'circle') {
          ctx.ellipse(mx, my, mw * 0.5, mh * 0.5, (layer.mask.rotation * Math.PI) / 180, 0, Math.PI * 2);
        } else {
          ctx.rect(mx - mw * 0.5, my - mh * 0.5, mw, mh);
        }
        ctx.clip();
      }

      const sx = surface.width * t.crop.left;
      const sy = surface.height * t.crop.top;
      const sw = Math.max(1, surface.width * (1 - t.crop.left - t.crop.right));
      const sh = Math.max(1, surface.height * (1 - t.crop.top - t.crop.bottom));

      ctx.drawImage(
        surface.source as CanvasImageSource,
        sx,
        sy,
        sw,
        sh,
        drawX + sx,
        drawY + sy,
        sw,
        sh,
      );
      ctx.restore();
    }

    ctx.restore();
  }
}
