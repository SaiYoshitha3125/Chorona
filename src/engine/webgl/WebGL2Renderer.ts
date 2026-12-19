import {
  BezierMaskPoint,
  BlendMode,
  EffectInstance,
  MaskShape,
  parseCubeLut,
} from '@/model';
import { parseCssColor } from '../color';
import { EvaluatedLayer, EvaluatedScene } from '../sceneGraph';
import {
  BACKGROUND_FRAGMENT_SHADER,
  COMPOSITE_LAYER_FRAGMENT_SHADER,
  FAST_COMPOSITE_FRAGMENT_SHADER,
  FULLSCREEN_VERTEX_SHADER,
  PRESENT_FRAGMENT_SHADER,
} from './shaders';
import { TexturePool, TextureSource } from './texturePool';

export interface ResolvedLayerSurface {
  source: TextureSource;
  width: number;
  height: number;
  version: string;
}

export type LayerSurfaceResolver = (layer: EvaluatedLayer) => ResolvedLayerSurface | null;

const BLEND_MODE_INDEX: Record<BlendMode, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  add: 4,
  darken: 5,
  lighten: 6,
  difference: 7,
};

const MASK_SHAPE_INDEX: Record<MaskShape, number> = {
  rectangle: 1,
  circle: 2,
  linear: 3,
  mirror: 4,
  heart: 5,
  star: 6,
  bezier: 7,
};

export const TRANSITION_TYPE_INDEX: Record<string, number> = {
  fade: 1,
  dissolve: 2,
  'dip-black': 3,
  'dip-white': 4,
  'slide-left': 5,
  'slide-right': 6,
  'slide-up': 7,
  'slide-down': 8,
  'push-left': 9,
  'push-right': 10,
  'wipe-left': 11,
  'wipe-right': 12,
  'wipe-up': 13,
  'wipe-down': 14,
  'wipe-diagonal': 15,
  'wipe-clock': 16,
  'iris-circle': 17,
  'iris-diamond': 18,
  'zoom-in': 19,
  'zoom-out': 20,
  'spin-cw': 21,
  'spin-ccw': 22,
  'glitch-cut': 23,
  'rgb-flash': 24,
  'ripple-wave': 25,
  'cube-left': 26,
  'cube-right': 27,
  'blinds-h': 28,
  'blinds-v': 29,
  'pixel-dissolve': 30,
  'blur-dissolve': 31,
  'burn-flash': 32,
  'barn-open-h': 33,
  'barn-open-v': 34,
  'heart-iris': 35,
  'star-iris': 36,
  'swirl-in': 37,
  'page-curl': 38,
  'whip-pan-h': 39,
  'whip-pan-v': 40,
  'radial-wipe': 41,
  checkerboard: 42,
  'light-sweep': 43,
  'glitch-slices': 44,
};

export const FX_KERNEL_INDEX: Record<string, number> = {
  glitch: 1,
  'rgb-split': 2,
  'blur-box': 3,
  'blur-radial': 4,
  'blur-motion': 5,
  'zoom-pulse': 6,
  'camera-shake': 7,
  'tilt-3d': 8,
  vhs: 9,
  'film-grain': 10,
  'light-leak': 11,
  mirror: 12,
  pixelate: 13,
  kaleidoscope: 14,
  halftone: 15,
  duotone: 16,
  posterize: 17,
  fisheye: 18,
  thermal: 19,
  scanlines: 20,
};

interface PingPongTarget {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
}

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 failed to create shader object.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'Unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(`GLSL compile error: ${log}`);
  }
  return shader;
}

function linkProgram(
  gl: WebGL2RenderingContext,
  vertexSrc: string,
  fragmentSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSrc);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('WebGL2 failed to create shader program.');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'Unknown link error';
    gl.deleteProgram(program);
    throw new Error(`GLSL link error: ${log}`);
  }
  return program;
}

function numParam(effect: EffectInstance | undefined, key: string, fallback: number): number {
  const val = effect?.params[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

function strParam(effect: EffectInstance | undefined, key: string, fallback: string): string {
  const val = effect?.params[key];
  return typeof val === 'string' ? val : fallback;
}

/**
 * Samples a closed cubic bezier mask contour into up to 32 normalized 2D points
 * for direct GPU polygon SDF evaluation.
 */
function sampleBezierMaskPoints(points: readonly BezierMaskPoint[]): Float32Array {
  const out = new Float32Array(64);
  if (points.length < 3) return out;
  const n = points.length;
  const samplesPerSeg = Math.max(1, Math.floor(32 / n));
  let idx = 0;

  for (let i = 0; i < n && idx < 32; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    for (let s = 0; s < samplesPerSeg && idx < 32; s++) {
      const t = s / samplesPerSeg;
      const inv = 1 - t;
      const x =
        inv * inv * inv * a.x +
        3 * inv * inv * t * a.outX +
        3 * inv * t * t * b.inX +
        t * t * t * b.x;
      const y =
        inv * inv * inv * a.y +
        3 * inv * inv * t * a.outY +
        3 * inv * t * t * b.inY +
        t * t * t * b.y;
      out[idx * 2] = x;
      out[idx * 2 + 1] = y;
      idx += 1;
    }
  }
  return out;
}

/**
 * Builds a 16-sample tone curve array from 3 control points (shadows, midtones, highlights).
 */
function buildToneCurveSamples(shadow: number, mid: number, highlight: number): Float32Array {
  const out = new Float32Array(16);
  for (let i = 0; i < 16; i++) {
    const x = i / 15;
    // Smooth quadratic-blended lift/gamma/gain curve
    const shadowW = (1 - x) * (1 - x);
    const midW = 2 * x * (1 - x);
    const highW = x * x;
    const offset = shadow * shadowW * 0.5 + mid * midW * 0.5 + highlight * highW * 0.5;
    out[i] = Math.max(0, Math.min(1, x + offset));
  }
  return out;
}

/**
 * Deterministic WebGL2 frame compositor with ping-pong FBO blending, hardware 3D LUTs,
 * chroma key, 7 SDF masks, 20 GPU FX kernels, and 32 transitions.
 */
export class WebGL2Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly bgProgram: WebGLProgram;
  private readonly fastCompositeProgram: WebGLProgram;
  private readonly compositeProgram: WebGLProgram;
  private readonly presentProgram: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly texturePool: TexturePool;
  private readonly identityLut3D: WebGLTexture;
  private readonly lutCache = new Map<string, WebGLTexture>();
  private readonly fastUniformCache = new Map<string, WebGLUniformLocation | null>();
  private readonly uniformCache = new Map<string, WebGLUniformLocation | null>();
  private pingPong: [PingPongTarget, PingPongTarget] | null = null;
  private fboWidth = 0;
  private fboHeight = 0;

  constructor(gl: WebGL2RenderingContext, maxCachedTextures = 64) {
    this.gl = gl;
    this.bgProgram = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, BACKGROUND_FRAGMENT_SHADER);
    this.fastCompositeProgram = linkProgram(
      gl,
      FULLSCREEN_VERTEX_SHADER,
      FAST_COMPOSITE_FRAGMENT_SHADER,
    );
    this.compositeProgram = linkProgram(
      gl,
      FULLSCREEN_VERTEX_SHADER,
      COMPOSITE_LAYER_FRAGMENT_SHADER,
    );
    this.presentProgram = linkProgram(gl, FULLSCREEN_VERTEX_SHADER, PRESENT_FRAGMENT_SHADER);

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('WebGL2 failed to create VAO.');
    this.vao = vao;
    this.texturePool = new TexturePool(gl, maxCachedTextures);
    this.identityLut3D = this.createIdentityLut3D();
  }

  private createIdentityLut3D(): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture();
    if (!tex) throw new Error('WebGL2 failed to allocate identity 3D LUT texture.');
    const data = new Uint8Array([
      0, 0, 0, 255, 255, 0, 0, 255,
      0, 255, 0, 255, 255, 255, 0, 255,
      0, 0, 255, 255, 255, 0, 255, 255,
      0, 255, 255, 255, 255, 255, 255, 255,
    ]);
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 2, 2, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.bindTexture(gl.TEXTURE_3D, null);
    return tex;
  }

  private getOrUploadCubeLut(cubeText: string): WebGLTexture | null {
    const cacheKey = `${cubeText.length}:${cubeText.slice(0, 64)}:${cubeText.slice(-32)}`;
    const cached = this.lutCache.get(cacheKey);
    if (cached) return cached;

    try {
      const parsed = parseCubeLut(cubeText);
      const gl = this.gl;
      const tex = gl.createTexture();
      if (!tex) return null;

      // Bound LUT cache to 12 entries
      if (this.lutCache.size >= 12) {
        const oldest = this.lutCache.keys().next().value;
        if (oldest) {
          const oldTex = this.lutCache.get(oldest);
          if (oldTex) gl.deleteTexture(oldTex);
          this.lutCache.delete(oldest);
        }
      }

      gl.bindTexture(gl.TEXTURE_3D, tex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.RGBA8,
        parsed.size,
        parsed.size,
        parsed.size,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        parsed.dataRgba8,
      );
      gl.bindTexture(gl.TEXTURE_3D, null);
      this.lutCache.set(cacheKey, tex);
      return tex;
    } catch {
      return null;
    }
  }

  get cachedTextureCount(): number {
    return this.texturePool.size;
  }

  private ensurePingPong(width: number, height: number): [PingPongTarget, PingPongTarget] {
    if (this.pingPong && this.fboWidth === width && this.fboHeight === height) {
      return this.pingPong;
    }

    this.disposePingPong();
    const gl = this.gl;

    const createTarget = (): PingPongTarget => {
      const texture = gl.createTexture();
      const fbo = gl.createFramebuffer();
      if (!texture || !fbo) {
        throw new Error('WebGL2 failed to allocate ping-pong framebuffer.');
      }

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      return { fbo, texture };
    };

    this.pingPong = [createTarget(), createTarget()];
    this.fboWidth = width;
    this.fboHeight = height;
    return this.pingPong;
  }

  private disposePingPong(): void {
    if (!this.pingPong) return;
    for (const target of this.pingPong) {
      this.gl.deleteFramebuffer(target.fbo);
      this.gl.deleteTexture(target.texture);
    }
    this.pingPong = null;
    this.fboWidth = 0;
    this.fboHeight = 0;
  }

  renderScene(scene: EvaluatedScene, resolveSurface: LayerSurfaceResolver): void {
    const gl = this.gl;
    const width = Math.max(1, Math.round(scene.canvas.width));
    const height = Math.max(1, Math.round(scene.canvas.height));

    if (gl.canvas.width !== width || gl.canvas.height !== height) {
      gl.canvas.width = width;
      gl.canvas.height = height;
    }

    const [targetA, targetB] = this.ensurePingPong(width, height);
    let readTarget = targetA;
    let writeTarget = targetB;

    this.texturePool.beginFrame();
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, width, height);

    // 1. Background pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, readTarget.fbo);
    gl.useProgram(this.bgProgram);

    const bg = scene.canvas.background;
    if (bg.type === 'gradient' && bg.stops.length >= 2) {
      gl.uniform1i(gl.getUniformLocation(this.bgProgram, 'u_bgType'), 1);
      gl.uniform1f(
        gl.getUniformLocation(this.bgProgram, 'u_angleRad'),
        (bg.angleDeg * Math.PI) / 180,
      );
      const stops = [...bg.stops].sort((a, b) => a.offset - b.offset).slice(0, 8);
      gl.uniform1i(gl.getUniformLocation(this.bgProgram, 'u_stopCount'), stops.length);
      const flatColors = new Float32Array(32);
      const flatOffsets = new Float32Array(8);
      stops.forEach((s, i) => {
        const rgba = parseCssColor(s.color);
        flatColors[i * 4] = rgba[0];
        flatColors[i * 4 + 1] = rgba[1];
        flatColors[i * 4 + 2] = rgba[2];
        flatColors[i * 4 + 3] = rgba[3];
        flatOffsets[i] = s.offset;
      });
      gl.uniform4fv(gl.getUniformLocation(this.bgProgram, 'u_stopColors'), flatColors);
      gl.uniform1fv(gl.getUniformLocation(this.bgProgram, 'u_stopOffsets'), flatOffsets);
    } else {
      const solid =
        bg.type === 'color'
          ? parseCssColor(bg.color)
          : bg.type === 'blur'
            ? parseCssColor(bg.tintColor ?? '#090d16')
            : parseCssColor(bg.stops[0]?.color ?? '#090d16');
      gl.uniform1i(gl.getUniformLocation(this.bgProgram, 'u_bgType'), 0);
      gl.uniform4f(
        gl.getUniformLocation(this.bgProgram, 'u_solidColor'),
        solid[0],
        solid[1],
        solid[2],
        solid[3],
      );
      gl.uniform1i(gl.getUniformLocation(this.bgProgram, 'u_stopCount'), 0);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. Composite each active layer (automatically selecting fast-path vs full-FX shader)
    const prog = this.compositeProgram;
    const fastProg = this.fastCompositeProgram;
    const u = (name: string): WebGLUniformLocation | null => {
      if (this.uniformCache.has(name)) return this.uniformCache.get(name) ?? null;
      const loc = gl.getUniformLocation(prog, name);
      this.uniformCache.set(name, loc);
      return loc;
    };
    const uf = (name: string): WebGLUniformLocation | null => {
      if (this.fastUniformCache.has(name)) return this.fastUniformCache.get(name) ?? null;
      const loc = gl.getUniformLocation(fastProg, name);
      this.fastUniformCache.set(name, loc);
      return loc;
    };

    const emptyBezier = new Float32Array(64);
    const linearCurve = buildToneCurveSamples(0, 0, 0);

    for (const layer of scene.layers) {
      const surface = resolveSurface(layer);
      if (!surface) continue;

      const srcTexture = this.texturePool.getOrUpload(
        layer.layerKey,
        surface.source,
        surface.width,
        surface.height,
        surface.version,
      );

      // Combine layer effects with any global adjustment/effect track effects
      const allEffects = [...layer.effects, ...scene.globalEffects];

      const adjust = allEffects.find((e) => e.type === 'color-adjust');
      const filter = allEffects.find((e) => e.type === 'filter');
      const chroma = allEffects.find((e) => e.type === 'chroma-key');
      const lutFx = allEffects.find((e) => e.type === 'cube-lut');
      const gpuFx = allEffects.find((e) => e.type === 'glsl-fx');

      const hasComplexMask =
        layer.mask !== null &&
        (layer.mask.shape === 'heart' ||
          layer.mask.shape === 'star' ||
          layer.mask.shape === 'bezier');
      const hasSpatialTransition =
        layer.activeTransition !== null &&
        layer.activeTransition.type !== 'fade' &&
        layer.activeTransition.type !== 'dissolve';

      const useFastPath =
        !adjust &&
        !filter &&
        !chroma &&
        !lutFx &&
        !gpuFx &&
        !hasComplexMask &&
        !hasSpatialTransition;

      gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readTarget.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, srcTexture);

      const t = layer.transform;

      if (useFastPath) {
        gl.useProgram(fastProg);
        gl.uniform2f(uf('u_canvasSize'), width, height);
        gl.uniform1i(uf('u_dstTex'), 0);
        gl.uniform1i(uf('u_srcTex'), 1);
        gl.uniform2f(uf('u_layerSize'), surface.width, surface.height);
        gl.uniform2f(uf('u_position'), t.x, t.y);
        gl.uniform2f(uf('u_scale'), t.flipH ? -t.scaleX : t.scaleX, t.flipV ? -t.scaleY : t.scaleY);
        gl.uniform1f(uf('u_rotation'), (t.rotation * Math.PI) / 180);
        gl.uniform2f(uf('u_anchor'), t.anchorX, t.anchorY);
        gl.uniform4f(uf('u_crop'), t.crop.top, t.crop.right, t.crop.bottom, t.crop.left);
        gl.uniform1f(uf('u_opacity'), layer.effectiveOpacity);
        gl.uniform1i(uf('u_blendMode'), BLEND_MODE_INDEX[layer.blendMode] ?? 0);

        if (layer.mask) {
          gl.uniform1i(uf('u_maskShape'), MASK_SHAPE_INDEX[layer.mask.shape] ?? 0);
          gl.uniform4f(
            uf('u_maskRect'),
            layer.mask.x,
            layer.mask.y,
            layer.mask.width,
            layer.mask.height,
          );
          gl.uniform1f(uf('u_maskRot'), (layer.mask.rotation * Math.PI) / 180);
          gl.uniform1f(uf('u_maskFeather'), layer.mask.feather);
          gl.uniform1i(uf('u_maskInvert'), layer.mask.invert ? 1 : 0);
        } else {
          gl.uniform1i(uf('u_maskShape'), 0);
          gl.uniform4f(uf('u_maskRect'), 0, 0, 1, 1);
          gl.uniform1f(uf('u_maskRot'), 0);
          gl.uniform1f(uf('u_maskFeather'), 0);
          gl.uniform1i(uf('u_maskInvert'), 0);
        }

        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const tmp = readTarget;
        readTarget = writeTarget;
        writeTarget = tmp;
        continue;
      }

      gl.useProgram(prog);
      gl.uniform2f(u('u_canvasSize'), width, height);
      gl.uniform1f(u('u_time'), scene.time);
      gl.uniform1i(u('u_dstTex'), 0);
      gl.uniform1i(u('u_srcTex'), 1);
      gl.uniform1i(u('u_lutTex'), 2);

      const filterIntensity = filter ? numParam(filter, 'intensity', 1) : 0;

      // Bind 3D LUT texture (either parsed .cube or identity fallback)
      let lutTex: WebGLTexture | null = null;
      if (lutFx && typeof lutFx.params.cubeText === 'string' && lutFx.params.cubeText.length > 0) {
        lutTex = this.getOrUploadCubeLut(lutFx.params.cubeText);
      }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, lutTex ?? this.identityLut3D);
      gl.uniform1i(u('u_useLut'), lutTex ? 1 : 0);
      gl.uniform1f(u('u_lutIntensity'), lutTex ? numParam(lutFx, 'intensity', 1) : 0);

      // Transform & Blend Mode
      gl.uniform2f(u('u_layerSize'), surface.width, surface.height);
      gl.uniform2f(u('u_position'), t.x, t.y);
      gl.uniform2f(u('u_scale'), t.flipH ? -t.scaleX : t.scaleX, t.flipV ? -t.scaleY : t.scaleY);
      gl.uniform1f(u('u_rotation'), (t.rotation * Math.PI) / 180);
      gl.uniform2f(u('u_anchor'), t.anchorX, t.anchorY);
      gl.uniform4f(u('u_crop'), t.crop.top, t.crop.right, t.crop.bottom, t.crop.left);
      gl.uniform1f(u('u_opacity'), layer.effectiveOpacity);
      gl.uniform1i(u('u_blendMode'), BLEND_MODE_INDEX[layer.blendMode] ?? 0);

      // Masks (all 7 shapes)
      if (layer.mask) {
        gl.uniform1i(u('u_maskShape'), MASK_SHAPE_INDEX[layer.mask.shape] ?? 0);
        gl.uniform4f(
          u('u_maskRect'),
          layer.mask.x,
          layer.mask.y,
          layer.mask.width,
          layer.mask.height,
        );
        gl.uniform1f(u('u_maskRot'), (layer.mask.rotation * Math.PI) / 180);
        gl.uniform1f(u('u_maskFeather'), layer.mask.feather);
        gl.uniform1i(u('u_maskInvert'), layer.mask.invert ? 1 : 0);
        if (layer.mask.shape === 'bezier' && layer.mask.bezierPoints && layer.mask.bezierPoints.length >= 3) {
          const pts = sampleBezierMaskPoints(layer.mask.bezierPoints);
          const count = Math.min(32, layer.mask.bezierPoints.length * Math.max(1, Math.floor(32 / layer.mask.bezierPoints.length)));
          gl.uniform1i(u('u_bezierCount'), count);
          gl.uniform2fv(u('u_bezierPts'), pts);
        } else {
          gl.uniform1i(u('u_bezierCount'), 0);
          gl.uniform2fv(u('u_bezierPts'), emptyBezier);
        }
      } else {
        gl.uniform1i(u('u_maskShape'), 0);
        gl.uniform4f(u('u_maskRect'), 0, 0, 1, 1);
        gl.uniform1f(u('u_maskRot'), 0);
        gl.uniform1f(u('u_maskFeather'), 0);
        gl.uniform1i(u('u_maskInvert'), 0);
        gl.uniform1i(u('u_bezierCount'), 0);
        gl.uniform2fv(u('u_bezierPts'), emptyBezier);
      }

      // Chroma Key
      if (chroma) {
        const keyRgb = parseCssColor(strParam(chroma, 'keyColor', '#00ff00'));
        gl.uniform1i(u('u_chromaEnabled'), 1);
        gl.uniform3f(u('u_chromaKeyColor'), keyRgb[0], keyRgb[1], keyRgb[2]);
        gl.uniform1f(u('u_chromaSimilarity'), numParam(chroma, 'similarity', 0.25));
        gl.uniform1f(u('u_chromaSmoothness'), numParam(chroma, 'smoothness', 0.12));
        gl.uniform1f(u('u_chromaSpill'), numParam(chroma, 'spillSuppression', 0.5));
      } else {
        gl.uniform1i(u('u_chromaEnabled'), 0);
        gl.uniform3f(u('u_chromaKeyColor'), 0, 1, 0);
        gl.uniform1f(u('u_chromaSimilarity'), 0);
        gl.uniform1f(u('u_chromaSmoothness'), 0);
        gl.uniform1f(u('u_chromaSpill'), 0);
      }

      // Color Adjustments + Filter Preset blending
      const exposure =
        numParam(adjust, 'exposure', 0) + numParam(filter, 'exposure', 0) * filterIntensity;
      const brightness =
        numParam(adjust, 'brightness', 0) + numParam(filter, 'brightness', 0) * filterIntensity;
      const contrast =
        numParam(adjust, 'contrast', 1) * (1 + (numParam(filter, 'contrast', 1) - 1) * filterIntensity);
      const saturation =
        numParam(adjust, 'saturation', 1) *
        (1 + (numParam(filter, 'saturation', 1) - 1) * filterIntensity);
      const highlights =
        numParam(adjust, 'highlights', 0) + numParam(filter, 'highlights', 0) * filterIntensity;
      const shadows =
        numParam(adjust, 'shadows', 0) + numParam(filter, 'shadows', 0) * filterIntensity;
      const temperature =
        numParam(adjust, 'temperature', 0) + numParam(filter, 'temperature', 0) * filterIntensity;
      const tint = numParam(adjust, 'tint', 0) + numParam(filter, 'tint', 0) * filterIntensity;
      const vignette = Math.min(
        1,
        numParam(adjust, 'vignette', 0) + numParam(filter, 'vignette', 0) * filterIntensity,
      );
      const sharpen = Math.min(
        1,
        numParam(adjust, 'sharpen', 0) + numParam(filter, 'sharpen', 0) * filterIntensity,
      );
      const grain = Math.min(
        1,
        numParam(adjust, 'grain', 0) + numParam(filter, 'grain', 0) * filterIntensity,
      );
      const hslHue =
        numParam(adjust, 'hslHue', 0) + numParam(filter, 'hslHue', 0) * filterIntensity;
      const hslSat =
        numParam(adjust, 'hslSat', 0) + numParam(filter, 'hslSat', 0) * filterIntensity;
      const hslLum =
        numParam(adjust, 'hslLum', 0) + numParam(filter, 'hslLum', 0) * filterIntensity;

      gl.uniform1f(u('u_exposure'), exposure);
      gl.uniform1f(u('u_brightness'), brightness);
      gl.uniform1f(u('u_contrast'), contrast);
      gl.uniform1f(u('u_saturation'), saturation);
      gl.uniform1f(u('u_highlights'), highlights);
      gl.uniform1f(u('u_shadows'), shadows);
      gl.uniform1f(u('u_temperature'), temperature);
      gl.uniform1f(u('u_tint'), tint);
      gl.uniform1f(u('u_vignette'), vignette);
      gl.uniform1f(u('u_sharpen'), sharpen);
      gl.uniform1f(u('u_grain'), grain);
      gl.uniform3f(u('u_hslShift'), hslHue, hslSat, hslLum);

      const curveShadow = numParam(adjust, 'curveShadow', 0);
      const curveMid = numParam(adjust, 'curveMid', 0);
      const curveHighlight = numParam(adjust, 'curveHighlight', 0);
      const hasCurve =
        Math.abs(curveShadow) > 0.001 ||
        Math.abs(curveMid) > 0.001 ||
        Math.abs(curveHighlight) > 0.001;
      gl.uniform1i(u('u_useToneCurve'), hasCurve ? 1 : 0);
      gl.uniform1fv(
        u('u_toneCurve'),
        hasCurve ? buildToneCurveSamples(curveShadow, curveMid, curveHighlight) : linearCurve,
      );

      // GPU Effect Kernel
      if (gpuFx) {
        const kernelName = strParam(gpuFx, 'kernel', '');
        const kernelIdx = FX_KERNEL_INDEX[kernelName] ?? 0;
        const colA = parseCssColor(strParam(gpuFx, 'colorA', '#f59e0b'));
        const colB = parseCssColor(strParam(gpuFx, 'colorB', '#22d3ee'));
        gl.uniform1i(u('u_fxKernel'), kernelIdx);
        gl.uniform1f(u('u_fxIntensity'), numParam(gpuFx, 'intensity', 0.7));
        gl.uniform1f(u('u_fxParamA'), numParam(gpuFx, 'paramA', 0.5));
        gl.uniform1f(u('u_fxParamB'), numParam(gpuFx, 'paramB', 0.5));
        gl.uniform3f(u('u_fxColorA'), colA[0], colA[1], colA[2]);
        gl.uniform3f(u('u_fxColorB'), colB[0], colB[1], colB[2]);
      } else {
        gl.uniform1i(u('u_fxKernel'), 0);
        gl.uniform1f(u('u_fxIntensity'), 0);
        gl.uniform1f(u('u_fxParamA'), 0.5);
        gl.uniform1f(u('u_fxParamB'), 0.5);
        gl.uniform3f(u('u_fxColorA'), 1, 0.6, 0);
        gl.uniform3f(u('u_fxColorB'), 0.1, 0.8, 0.9);
      }

      // Active GPU Transition
      if (layer.activeTransition) {
        const transIdx = TRANSITION_TYPE_INDEX[layer.activeTransition.type] ?? 1;
        gl.uniform1i(u('u_transType'), transIdx);
        gl.uniform1f(u('u_transProgress'), layer.activeTransition.progress);
      } else {
        gl.uniform1i(u('u_transType'), 0);
        gl.uniform1f(u('u_transProgress'), 1);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const tmp = readTarget;
      readTarget = writeTarget;
      writeTarget = tmp;
    }

    // 3. Present pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.presentProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readTarget.texture);
    gl.uniform1i(gl.getUniformLocation(this.presentProgram, 'u_tex'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindVertexArray(null);
  }

  dispose(): void {
    this.disposePingPong();
    this.texturePool.dispose();
    this.gl.deleteTexture(this.identityLut3D);
    for (const tex of this.lutCache.values()) {
      this.gl.deleteTexture(tex);
    }
    this.lutCache.clear();
    this.gl.deleteVertexArray(this.vao);
    this.gl.deleteProgram(this.bgProgram);
    this.gl.deleteProgram(this.fastCompositeProgram);
    this.gl.deleteProgram(this.compositeProgram);
    this.gl.deleteProgram(this.presentProgram);
  }
}
