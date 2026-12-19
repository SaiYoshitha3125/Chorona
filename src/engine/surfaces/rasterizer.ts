import { StickerPayload, TextPayload } from '@/model';

export interface CaptionHighlightOptions {
  style: 'classic' | 'word-highlight' | 'karaoke' | 'pop';
  highlightColor: string;
  activeWordIndex: number;
}

export interface RasterizedSurface {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  cacheKey: string;
}

const svgImageCache = new Map<string, HTMLImageElement>();

function createSurfaceCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function measureLineWidth(
  ctx: CanvasRenderingContext2D,
  line: string,
  letterSpacing: number,
): number {
  if (!line) return 0;
  const baseWidth = ctx.measureText(line).width;
  if (letterSpacing === 0 || line.length <= 1) return baseWidth;
  return baseWidth + letterSpacing * (line.length - 1);
}

function drawSpacedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  centerX: number,
  y: number,
  align: TextPayload['align'],
  boxWidth: number,
  padX: number,
  letterSpacing: number,
  mode: 'fill' | 'stroke',
): void {
  const totalWidth = measureLineWidth(ctx, line, letterSpacing);
  let startX = centerX - totalWidth / 2;
  if (align === 'left') startX = padX;
  if (align === 'right') startX = boxWidth - padX - totalWidth;

  if (letterSpacing === 0) {
    ctx.textAlign = 'left';
    if (mode === 'stroke') ctx.strokeText(line, startX, y);
    else ctx.fillText(line, startX, y);
    return;
  }

  ctx.textAlign = 'left';
  let cursorX = startX;
  for (const ch of line) {
    if (mode === 'stroke') ctx.strokeText(ch, cursorX, y);
    else ctx.fillText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

/**
 * Draws a single text line curved along a circular arc of radius `curveRadius`.
 * Positive radius curves upward (rainbow arch); negative radius curves downward (smile).
 */
function drawCurvedLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  centerX: number,
  centerY: number,
  curveRadius: number,
  letterSpacing: number,
  mode: 'fill' | 'stroke',
): void {
  const chars = Array.from(line);
  if (chars.length === 0) return;

  const absR = Math.max(40, Math.abs(curveRadius));
  const sign = curveRadius >= 0 ? 1 : -1;
  const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacing);
  const totalWidth = widths.reduce((a, b) => a + b, 0) - letterSpacing;
  const totalAngle = totalWidth / absR;

  let currentAngle = -totalAngle * 0.5;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (let i = 0; i < chars.length; i++) {
    const chW = widths[i];
    const midAngle = currentAngle + (chW * 0.5) / absR;

    ctx.save();
    ctx.translate(centerX, centerY + sign * absR);
    ctx.rotate(sign * midAngle);
    ctx.translate(0, -sign * absR);
    if (mode === 'stroke') ctx.strokeText(chars[i], 0, 0);
    else ctx.fillText(chars[i], 0, 0);
    ctx.restore();

    currentAngle += chW / absR;
  }
}

/**
 * Deterministically rasterizes a TextPayload onto a Canvas 2D surface.
 * Supports multi-line layout, fill gradients, stroke, drop shadow, glow,
 * rounded background box, letter spacing, bold/italic, typewriter reveal, and curved-arc text.
 */
export function renderTextSurface(
  payload: TextPayload,
  revealRatio = 1,
  captionStyle?: CaptionHighlightOptions,
): RasterizedSurface {
  const fullText = payload.text || ' ';
  const visibleChars =
    revealRatio >= 0.999
      ? fullText
      : fullText.slice(0, Math.max(1, Math.round(fullText.length * Math.max(0, revealRatio))));
  const effectivePayload =
    visibleChars === fullText ? payload : { ...payload, text: visibleChars };

  const measureCanvas = createSurfaceCanvas(16, 16);
  const mctx = measureCanvas.getContext('2d');
  const cacheKey = `text:${JSON.stringify(effectivePayload)}:${captionStyle ? `${captionStyle.style}:${captionStyle.activeWordIndex}:${captionStyle.highlightColor}` : 'std'}`;
  if (!mctx) {
    return { canvas: measureCanvas, width: 16, height: 16, cacheKey };
  }

  const fontStyle = `${effectivePayload.italic ? 'italic ' : ''}${effectivePayload.fontWeight} ${effectivePayload.fontSize}px ${effectivePayload.fontFamily}`;
  mctx.font = fontStyle;

  const lines = (effectivePayload.text || ' ').split('\n');
  const linePx = effectivePayload.fontSize * effectivePayload.lineHeight;
  const maxLineWidth = Math.max(
    1,
    ...lines.map((line) => measureLineWidth(mctx, line, effectivePayload.letterSpacing)),
  );

  const effectPad = Math.ceil(
    Math.max(
      effectivePayload.strokeWidth * 2,
      effectivePayload.shadowBlur +
        Math.max(
          Math.abs(effectivePayload.shadowOffsetX),
          Math.abs(effectivePayload.shadowOffsetY),
        ),
      effectivePayload.glowBlur * 1.5,
    ),
  );
  const bgPad = effectivePayload.backgroundColor ? effectivePayload.backgroundPadding : 0;
  const curveExtraY =
    Math.abs(effectivePayload.curveRadius) > 0
      ? Math.ceil(
          Math.min(
            240,
            (maxLineWidth * maxLineWidth) / (8 * Math.max(60, Math.abs(effectivePayload.curveRadius))) +
              effectivePayload.fontSize * 0.6,
          ),
        )
      : 0;

  const totalPadX = bgPad + effectPad + 20;
  const totalPadY = bgPad + effectPad + 14 + curveExtraY;

  const width = Math.ceil(maxLineWidth + totalPadX * 2);
  const height = Math.ceil(lines.length * linePx + totalPadY * 2);

  const canvas = createSurfaceCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { canvas, width, height, cacheKey };
  }

  ctx.clearRect(0, 0, width, height);

  if (effectivePayload.backgroundColor) {
    ctx.save();
    ctx.fillStyle = effectivePayload.backgroundColor;
    drawRoundedRectPath(
      ctx,
      effectPad,
      effectPad,
      width - effectPad * 2,
      height - effectPad * 2,
      effectivePayload.backgroundRadius,
    );
    ctx.fill();
    ctx.restore();
  }

  ctx.font = fontStyle;
  ctx.textBaseline = 'middle';

  let fillStyle: string | CanvasGradient = effectivePayload.color;
  if (effectivePayload.gradient && effectivePayload.gradient.stops.length >= 2) {
    const rad = ((effectivePayload.gradient.angleDeg - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * (width * 0.5);
    const dy = Math.sin(rad) * (height * 0.5);
    const grad = ctx.createLinearGradient(
      width * 0.5 - dx,
      height * 0.5 - dy,
      width * 0.5 + dx,
      height * 0.5 + dy,
    );
    for (const stop of effectivePayload.gradient.stops) {
      grad.addColorStop(Math.max(0, Math.min(1, stop.offset)), stop.color);
    }
    fillStyle = grad;
  }

  const startY = totalPadY + linePx * 0.5;
  const isCurved = Math.abs(effectivePayload.curveRadius) >= 40;

  const drawPass = (line: string, y: number, mode: 'fill' | 'stroke') => {
    if (isCurved) {
      drawCurvedLine(
        ctx,
        line,
        width * 0.5,
        y,
        effectivePayload.curveRadius,
        effectivePayload.letterSpacing,
        mode,
      );
    } else {
      drawSpacedLine(
        ctx,
        line,
        width * 0.5,
        y,
        effectivePayload.align,
        width,
        totalPadX,
        effectivePayload.letterSpacing,
        mode,
      );
    }
  };

  let globalWordIdx = 0;
  lines.forEach((line, index) => {
    const y = startY + index * linePx;

    // Animated word-level caption styles (word-highlight, karaoke, pop)
    if (captionStyle && captionStyle.style !== 'classic' && !isCurved) {
      const words = line.split(/\s+/).filter(Boolean);
      const spaceW = ctx.measureText(' ').width + effectivePayload.letterSpacing;
      const wordWidths = words.map((w) => measureLineWidth(ctx, w, effectivePayload.letterSpacing));
      const totalW =
        wordWidths.reduce((a, b) => a + b, 0) + Math.max(0, words.length - 1) * spaceW;

      let cursorX = width * 0.5 - totalW * 0.5;
      if (effectivePayload.align === 'left') cursorX = totalPadX;
      if (effectivePayload.align === 'right') cursorX = width - totalPadX - totalW;

      for (let wi = 0; wi < words.length; wi++) {
        const word = words[wi];
        const wWidth = wordWidths[wi];
        const isActive = globalWordIdx === captionStyle.activeWordIndex;
        const isSpoken = globalWordIdx <= captionStyle.activeWordIndex;

        ctx.save();
        if (captionStyle.style === 'word-highlight' && isActive) {
          ctx.fillStyle = captionStyle.highlightColor;
          drawRoundedRectPath(
            ctx,
            cursorX - 6,
            y - effectivePayload.fontSize * 0.62,
            wWidth + 12,
            effectivePayload.fontSize * 1.24,
            10,
          );
          ctx.fill();
        }

        const scale = captionStyle.style === 'pop' && isActive ? 1.2 : 1.0;
        ctx.translate(cursorX + wWidth * 0.5, y);
        ctx.scale(scale, scale);

        if (effectivePayload.strokeColor && effectivePayload.strokeWidth > 0) {
          ctx.strokeStyle = effectivePayload.strokeColor;
          ctx.lineWidth = effectivePayload.strokeWidth;
          ctx.lineJoin = 'round';
          ctx.textAlign = 'center';
          ctx.strokeText(word, 0, 0);
        }

        if (captionStyle.style === 'word-highlight') {
          ctx.fillStyle = isActive ? '#090d16' : effectivePayload.color;
        } else if (captionStyle.style === 'karaoke') {
          ctx.fillStyle = isSpoken ? captionStyle.highlightColor : 'rgba(255,255,255,0.52)';
        } else {
          ctx.fillStyle = isActive ? captionStyle.highlightColor : effectivePayload.color;
        }
        ctx.textAlign = 'center';
        ctx.fillText(word, 0, 0);
        ctx.restore();

        cursorX += wWidth + spaceW;
        globalWordIdx += 1;
      }
      return;
    }

    if (effectivePayload.glowColor && effectivePayload.glowBlur > 0) {
      ctx.save();
      ctx.shadowColor = effectivePayload.glowColor;
      ctx.shadowBlur = effectivePayload.glowBlur;
      ctx.fillStyle = effectivePayload.glowColor;
      drawPass(line, y, 'fill');
      ctx.restore();
    }

    ctx.save();
    if (effectivePayload.shadowColor) {
      ctx.shadowColor = effectivePayload.shadowColor;
      ctx.shadowBlur = effectivePayload.shadowBlur;
      ctx.shadowOffsetX = effectivePayload.shadowOffsetX;
      ctx.shadowOffsetY = effectivePayload.shadowOffsetY;
    }

    if (effectivePayload.strokeColor && effectivePayload.strokeWidth > 0) {
      ctx.strokeStyle = effectivePayload.strokeColor;
      ctx.lineWidth = effectivePayload.strokeWidth;
      ctx.lineJoin = 'round';
      drawPass(line, y, 'stroke');
    }

    ctx.fillStyle = fillStyle;
    drawPass(line, y, 'fill');
    ctx.restore();
  });

  return { canvas, width, height, cacheKey };
}

/**
 * Deterministically rasterizes a StickerPayload (emoji, inline SVG, or procedural vector shape).
 * Lottie payloads are routed to LottieSurfaceManager inside RenderEngine.
 */
export function renderStickerSurface(
  payload: StickerPayload,
  onAsyncImageLoaded?: () => void,
): RasterizedSurface {
  const width = Math.max(16, Math.ceil(payload.width));
  const height = Math.max(16, Math.ceil(payload.height));
  const canvas = createSurfaceCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const cacheKey = `sticker:${JSON.stringify(payload)}`;

  if (!ctx) {
    return { canvas, width, height, cacheKey };
  }

  ctx.clearRect(0, 0, width, height);

  if (payload.kind === 'emoji') {
    const fontSize = Math.floor(Math.min(width, height) * 0.78);
    ctx.font = `${fontSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(payload.value, width * 0.5, height * 0.54);
    return { canvas, width, height, cacheKey };
  }

  if (payload.kind === 'svg') {
    const existingImg = svgImageCache.get(payload.value);
    if (existingImg && existingImg.complete && existingImg.naturalWidth > 0) {
      ctx.drawImage(existingImg, 0, 0, width, height);
      return { canvas, width, height, cacheKey: `${cacheKey}:loaded` };
    }

    if (!existingImg && typeof Image !== 'undefined') {
      const img = new Image();
      img.onload = () => {
        onAsyncImageLoaded?.();
      };
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(payload.value)}`;
      svgImageCache.set(payload.value, img);
    }

    // Crisp placeholder pill until SVG data URI finishes async decode
    ctx.fillStyle = 'rgba(245, 158, 11, 0.3)';
    drawRoundedRectPath(ctx, 6, 6, width - 12, height - 12, 16);
    ctx.fill();
    return { canvas, width, height, cacheKey: `${cacheKey}:pending` };
  }

  // Procedural vector shapes
  const fill = payload.fillColor ?? '#f59e0b';
  const accent = payload.accentColor ?? '#22d3ee';
  const stroke = payload.strokeColor ?? 'rgba(255,255,255,0.4)';
  const strokeWidth = payload.strokeWidth ?? 4;

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, fill);
  grad.addColorStop(1, accent);

  if (payload.value === 'ring') {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const r = Math.min(width, height) * 0.38;

    ctx.save();
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r, -Math.PI * 0.75, Math.PI * 0.85);
    ctx.stroke();

    ctx.lineWidth = Math.max(2, strokeWidth * 0.35);
    ctx.strokeStyle = stroke;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = stroke;
    ctx.beginPath();
    ctx.arc(
      cx + Math.cos(-Math.PI * 0.3) * r,
      cy + Math.sin(-Math.PI * 0.3) * r,
      strokeWidth * 0.75,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
    return { canvas, width, height, cacheKey };
  }

  const inset = strokeWidth + 6;
  const radius = payload.cornerRadius ?? 24;
  ctx.save();
  ctx.fillStyle = grad;
  drawRoundedRectPath(ctx, inset, inset, width - inset * 2, height - inset * 2, radius);
  ctx.fill();

  const sheen = ctx.createLinearGradient(0, inset, 0, height * 0.55);
  sheen.addColorStop(0, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = sheen;
  ctx.fill();

  if (strokeWidth > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
  ctx.restore();

  return { canvas, width, height, cacheKey };
}
