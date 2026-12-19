/**
 * Lazy-loaded deterministic Lottie Canvas 2D surface manager powered by lottie-web (MIT).
 * Keeps lottie-web out of the initial critical bundle until a Lottie sticker is rendered.
 */

interface LottieAnimationInstance {
  totalFrames: number;
  frameRate: number;
  goToAndStop: (value: number, isFrame?: boolean) => void;
  destroy: () => void;
}

interface LottieModule {
  loadAnimation: (params: {
    renderer: 'canvas';
    loop: boolean;
    autoplay: boolean;
    animationData: Record<string, unknown>;
    rendererSettings: {
      context: CanvasRenderingContext2D;
      clearCanvas: boolean;
      preserveAspectRatio: string;
    };
  }) => LottieAnimationInstance;
}

interface ActiveLottieEntry {
  canvas: HTMLCanvasElement;
  anim: LottieAnimationInstance | null;
  lastFrame: number;
  width: number;
  height: number;
}

export class LottieSurfaceManager {
  private readonly entries = new Map<string, ActiveLottieEntry>();
  private lottiePromise: Promise<LottieModule | null> | null = null;
  private lottieModule: LottieModule | null = null;

  private ensureModuleLoaded(onReady?: () => void): void {
    if (this.lottieModule || this.lottiePromise) return;
    this.lottiePromise = import('lottie-web/build/player/lottie_light_canvas')
      .then((mod) => {
        const resolved = (mod.default ?? mod) as unknown as LottieModule;
        this.lottieModule = resolved;
        onReady?.();
        return resolved;
      })
      .catch(() => null);
  }

  /**
   * Renders the deterministic Lottie frame for `timeSeconds` onto a cached 2D canvas.
   */
  renderAtTime(
    key: string,
    lottieJson: string,
    width: number,
    height: number,
    timeSeconds: number,
    onAsyncReady?: () => void,
  ): { canvas: HTMLCanvasElement; width: number; height: number; version: string } {
    const safeW = Math.max(32, Math.round(width));
    const safeH = Math.max(32, Math.round(height));

    let entry = this.entries.get(key);
    if (!entry) {
      const canvas = document.createElement('canvas');
      canvas.width = safeW;
      canvas.height = safeH;
      entry = { canvas, anim: null, lastFrame: -1, width: safeW, height: safeH };
      this.entries.set(key, entry);
    }

    if (!this.lottieModule) {
      this.ensureModuleLoaded(onAsyncReady);
      // Draw crisp placeholder pulse while lottie-web chunk finishes dynamic import
      const ctx = entry.canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, safeW, safeH);
        const r = Math.min(safeW, safeH) * (0.28 + Math.sin(timeSeconds * 4) * 0.05);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = Math.max(4, safeW * 0.05);
        ctx.beginPath();
        ctx.arc(safeW * 0.5, safeH * 0.5, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      return {
        canvas: entry.canvas,
        width: safeW,
        height: safeH,
        version: `lottie-loading:${key}:${Math.round(timeSeconds * 30)}`,
      };
    }

    if (!entry.anim) {
      const ctx = entry.canvas.getContext('2d');
      if (ctx) {
        try {
          const animationData = JSON.parse(lottieJson) as Record<string, unknown>;
          entry.anim = this.lottieModule.loadAnimation({
            renderer: 'canvas',
            loop: true,
            autoplay: false,
            animationData,
            rendererSettings: {
              context: ctx,
              clearCanvas: true,
              preserveAspectRatio: 'xMidYMid meet',
            },
          });
        } catch {
          entry.anim = null;
        }
      }
    }

    let frame = 0;
    if (entry.anim) {
      const fps = entry.anim.frameRate || 30;
      const total = Math.max(1, entry.anim.totalFrames || 60);
      frame = Math.floor((Math.max(0, timeSeconds) * fps) % total);
      if (frame !== entry.lastFrame) {
        entry.anim.goToAndStop(frame, true);
        entry.lastFrame = frame;
      }
    }

    return {
      canvas: entry.canvas,
      width: safeW,
      height: safeH,
      version: `lottie:${key}@${frame}`,
    };
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      try {
        entry.anim?.destroy();
      } catch {
        // Ignore teardown errors
      }
    }
    this.entries.clear();
  }
}
