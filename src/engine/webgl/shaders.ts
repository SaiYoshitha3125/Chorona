/**
 * GLSL ES 3.00 shaders for Chorona's deterministic WebGL2 compositor (Phase 2).
 *
 * Supports:
 * - Solid & up-to-8-stop linear gradient backgrounds
 * - Exact 2D inverse affine transform + crop + flip + 8 blend modes
 * - All 7 procedural SDF masks (rectangle, circle, linear, mirror, heart, star, custom bezier polygon)
 * - YCbCr Chroma Key with similarity, smoothness, and spill suppression
 * - Full Color Grading: exposure, brightness, contrast, saturation, highlights, shadows,
 *   temperature, tint, HSL shift, 16-point RGB Tone Curve, sharpen, vignette, grain,
 *   and hardware WebGL2 sampler3D .cube LUT trilinear lookup
 * - 20 parameterized GPU FX kernels powering 100+ effects
 * - 32 GPU-accelerated transitions
 */

export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
precision highp float;

const vec2 POSITIONS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

out vec2 v_uv;

void main() {
  vec2 pos = POSITIONS[gl_VertexID];
  v_uv = vec2(pos.x * 0.5 + 0.5, 0.5 - pos.y * 0.5);
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

export const BACKGROUND_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform int u_bgType; // 0 = solid color, 1 = linear gradient
uniform vec4 u_solidColor;
uniform float u_angleRad;
uniform int u_stopCount;
uniform vec4 u_stopColors[8];
uniform float u_stopOffsets[8];

void main() {
  if (u_bgType == 0 || u_stopCount <= 1) {
    outColor = u_solidColor;
    return;
  }

  vec2 dir = vec2(sin(u_angleRad), -cos(u_angleRad));
  vec2 centered = v_uv - vec2(0.5);
  float proj = dot(centered, dir) + 0.5;
  float t = clamp(proj, 0.0, 1.0);

  vec4 col = u_stopColors[0];
  for (int i = 0; i < 7; i++) {
    if (i >= u_stopCount - 1) break;
    float o0 = u_stopOffsets[i];
    float o1 = u_stopOffsets[i + 1];
    if (t >= o0 && t <= o1) {
      float span = max(0.0001, o1 - o0);
      col = mix(u_stopColors[i], u_stopColors[i + 1], (t - o0) / span);
      break;
    }
    if (t > o1) {
      col = u_stopColors[i + 1];
    }
  }
  outColor = col;
}
`;

export const COMPOSITE_LAYER_FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_dstTex;
uniform sampler2D u_srcTex;
uniform sampler3D u_lutTex;

uniform vec2 u_canvasSize;
uniform vec2 u_layerSize;
uniform float u_time;

// Transform
uniform vec2 u_position;
uniform vec2 u_scale;
uniform float u_rotation;
uniform vec2 u_anchor;
uniform vec4 u_crop; // top, right, bottom, left
uniform float u_opacity;
uniform int u_blendMode;

// Mask (0=none, 1=rect, 2=circle, 3=linear, 4=mirror, 5=heart, 6=star, 7=bezier)
uniform int u_maskShape;
uniform vec4 u_maskRect; // x, y, width, height
uniform float u_maskRot;
uniform float u_maskFeather;
uniform int u_maskInvert;
uniform int u_bezierCount;
uniform vec2 u_bezierPts[32];

// Chroma key
uniform int u_chromaEnabled;
uniform vec3 u_chromaKeyColor;
uniform float u_chromaSimilarity;
uniform float u_chromaSmoothness;
uniform float u_chromaSpill;

// Color grading & adjustments
uniform float u_exposure;    // EV stops [-2, 2]
uniform float u_brightness;  // [-1, 1]
uniform float u_contrast;    // [0, 3]
uniform float u_saturation;  // [0, 3]
uniform float u_highlights;  // [-1, 1]
uniform float u_shadows;     // [-1, 1]
uniform float u_temperature; // [-1, 1]
uniform float u_tint;        // [-1, 1]
uniform float u_vignette;    // [0, 1]
uniform float u_sharpen;     // [0, 1]
uniform float u_grain;       // [0, 1]
uniform vec3 u_hslShift;     // hue[-0.5..0.5], sat[-1..1], lum[-1..1]
uniform int u_useToneCurve;
uniform float u_toneCurve[16];
uniform int u_useLut;
uniform float u_lutIntensity;

// Parameterized GLSL Effect Kernel (0 = none, 1..20 = FX kernels)
uniform int u_fxKernel;
uniform float u_fxIntensity;
uniform float u_fxParamA;
uniform float u_fxParamB;
uniform vec3 u_fxColorA;
uniform vec3 u_fxColorB;

// Transition (0 = none, 1..32 = transition types)
uniform int u_transType;
uniform float u_transProgress; // 0 = hidden, 1 = fully visible

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 rgb2hsl(vec3 c) {
  float maxC = max(max(c.r, c.g), c.b);
  float minC = min(min(c.r, c.g), c.b);
  float l = 0.5 * (maxC + minC);
  float s = 0.0;
  float h = 0.0;
  if (maxC != minC) {
    float d = maxC - minC;
    s = l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
    if (maxC == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (maxC == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h /= 6.0;
  }
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hsl2rgb(vec3 hsl) {
  if (hsl.y == 0.0) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return vec3(
    hue2rgb(p, q, hsl.x + 1.0 / 3.0),
    hue2rgb(p, q, hsl.x),
    hue2rgb(p, q, hsl.x - 1.0 / 3.0)
  );
}

vec3 applyBlend(vec3 dst, vec3 src, int mode) {
  if (mode == 1) return dst * src;
  if (mode == 2) return 1.0 - (1.0 - dst) * (1.0 - src);
  if (mode == 3) {
    vec3 lo = 2.0 * dst * src;
    vec3 hi = 1.0 - 2.0 * (1.0 - dst) * (1.0 - src);
    return mix(lo, hi, step(0.5, dst));
  }
  if (mode == 4) return min(dst + src, vec3(1.0));
  if (mode == 5) return min(dst, src);
  if (mode == 6) return max(dst, src);
  if (mode == 7) return abs(dst - src);
  return src;
}

// 5-pointed star SDF
float sdStar5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994375, -0.587785252292);
  const vec2 k2 = vec2(-k1.x, k1.y);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

// Signed distance to closed polygon (sampled cubic bezier path)
float sdPolygon(vec2 p) {
  if (u_bezierCount < 3) return -1.0;
  float d = dot(p - u_bezierPts[0], p - u_bezierPts[0]);
  float s = 1.0;
  for (int i = 0; i < 32; i++) {
    if (i >= u_bezierCount) break;
    int j = (i + u_bezierCount - 1) % u_bezierCount;
    vec2 e = u_bezierPts[j] - u_bezierPts[i];
    vec2 w = p - u_bezierPts[i];
    vec2 b = w - e * clamp(dot(w, e) / max(1e-6, dot(e, e)), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 cond = bvec3(
      p.y >= u_bezierPts[i].y,
      p.y < u_bezierPts[j].y,
      e.x * w.y > e.y * w.x
    );
    if (all(cond) || all(not(cond))) s *= -1.0;
  }
  return s * sqrt(d);
}

float evaluateMask(vec2 layerUv) {
  if (u_maskShape == 0) return 1.0;

  vec2 p = layerUv - vec2(0.5) - u_maskRect.xy;
  float c = cos(-u_maskRot);
  float s = sin(-u_maskRot);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c);

  vec2 halfSize = max(vec2(0.001), u_maskRect.zw * 0.5);
  float feather = max(0.002, u_maskFeather * 0.5);
  float alpha = 1.0;

  if (u_maskShape == 1) {
    vec2 d = abs(p) - halfSize;
    float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 2) {
    float dist = length(p / halfSize) - 1.0;
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 3) {
    alpha = 1.0 - smoothstep(-feather, feather, p.y);
  } else if (u_maskShape == 4) {
    float dist = abs(p.y) - halfSize.y;
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 5) {
    // Analytic heart shape (y-flipped because top-left UV has +y downward)
    vec2 q = vec2(p.x / halfSize.x, -p.y / halfSize.y) * 1.25;
    q.y += 0.12;
    float a = q.x * q.x + q.y * q.y - 1.0;
    float dist = a * a * a - q.x * q.x * q.y * q.y * q.y;
    alpha = 1.0 - smoothstep(-feather * 1.5, feather * 1.5, dist);
  } else if (u_maskShape == 6) {
    vec2 q = vec2(p.x / halfSize.x, -p.y / halfSize.y);
    float dist = sdStar5(q, 0.92, 0.45);
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 7) {
    float dist = sdPolygon(p);
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  }

  return u_maskInvert == 1 ? (1.0 - alpha) : alpha;
}

vec4 applyChromaKey(vec4 src) {
  if (u_chromaEnabled == 0) return src;
  // BT.709 Cb/Cr chroma plane projection
  vec2 keyCbCr = vec2(
    -0.1146 * u_chromaKeyColor.r - 0.3854 * u_chromaKeyColor.g + 0.5 * u_chromaKeyColor.b,
     0.5 * u_chromaKeyColor.r - 0.4542 * u_chromaKeyColor.g - 0.0458 * u_chromaKeyColor.b
  );
  vec2 pixCbCr = vec2(
    -0.1146 * src.r - 0.3854 * src.g + 0.5 * src.b,
     0.5 * src.r - 0.4542 * src.g - 0.0458 * src.b
  );
  float dist = distance(pixCbCr, keyCbCr);
  float mask = smoothstep(u_chromaSimilarity, u_chromaSimilarity + max(0.002, u_chromaSmoothness), dist);

  // Spill suppression near key boundary
  float luma = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
  float spillFactor = clamp(1.0 - dist / max(0.05, u_chromaSimilarity + u_chromaSmoothness + 0.15), 0.0, 1.0);
  vec3 despill = mix(src.rgb, vec3(luma), spillFactor * u_chromaSpill);
  return vec4(despill, src.a * mask);
}

float evalToneCurve(float x) {
  float idx = clamp(x, 0.0, 1.0) * 15.0;
  int i0 = int(floor(idx));
  int i1 = min(15, i0 + 1);
  return mix(u_toneCurve[i0], u_toneCurve[i1], fract(idx));
}

vec4 sampleWithEffect(vec2 uv) {
  if (u_fxKernel == 0 || u_fxIntensity <= 0.001) {
    return texture(u_srcTex, uv);
  }

  float amt = u_fxIntensity;
  vec2 texel = 1.0 / max(vec2(1.0), u_layerSize);

  // 1: Glitch
  if (u_fxKernel == 1) {
    float band = floor(uv.y * mix(10.0, 42.0, u_fxParamA));
    float jitter = (hash12(vec2(band, floor(u_time * 18.0))) - 0.5) * 0.14 * amt;
    float shift = 0.025 * amt * (0.5 + u_fxParamB);
    vec2 gUv = vec2(clamp(uv.x + jitter, 0.0, 1.0), uv.y);
    float r = texture(u_srcTex, vec2(clamp(gUv.x + shift, 0.0, 1.0), gUv.y)).r;
    vec4 g = texture(u_srcTex, gUv);
    float b = texture(u_srcTex, vec2(clamp(gUv.x - shift, 0.0, 1.0), gUv.y)).b;
    return vec4(r, g.g, b, g.a);
  }

  // 2: RGB Split
  if (u_fxKernel == 2) {
    float ang = u_fxParamA * 6.28318;
    vec2 off = vec2(cos(ang), sin(ang)) * 0.03 * amt;
    float r = texture(u_srcTex, clamp(uv + off, 0.0, 1.0)).r;
    vec4 c = texture(u_srcTex, uv);
    float b = texture(u_srcTex, clamp(uv - off, 0.0, 1.0)).b;
    return vec4(r, c.g, b, c.a);
  }

  // 3: Box / Gaussian Blur
  if (u_fxKernel == 3) {
    float rad = mix(1.0, 14.0, amt) * (0.5 + u_fxParamA);
    vec4 acc = vec4(0.0);
    float total = 0.0;
    for (int x = -2; x <= 2; x++) {
      for (int y = -2; y <= 2; y++) {
        float w = exp(-float(x * x + y * y) * 0.25);
        acc += texture(u_srcTex, clamp(uv + vec2(float(x), float(y)) * texel * rad, 0.0, 1.0)) * w;
        total += w;
      }
    }
    return acc / total;
  }

  // 4: Radial Blur
  if (u_fxKernel == 4) {
    vec2 dir = uv - vec2(0.5);
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 8; i++) {
      float f = float(i) / 7.0;
      acc += texture(u_srcTex, clamp(uv - dir * f * 0.14 * amt, 0.0, 1.0));
    }
    return acc / 8.0;
  }

  // 5: Motion Blur
  if (u_fxKernel == 5) {
    float ang = u_fxParamA * 6.28318;
    vec2 dir = vec2(cos(ang), sin(ang)) * 0.05 * amt;
    vec4 acc = vec4(0.0);
    for (int i = -3; i <= 3; i++) {
      acc += texture(u_srcTex, clamp(uv + dir * (float(i) / 3.0), 0.0, 1.0));
    }
    return acc / 7.0;
  }

  // 6: Zoom Pulse
  if (u_fxKernel == 6) {
    float freq = mix(2.0, 12.0, u_fxParamA);
    float z = 1.0 + sin(u_time * freq) * 0.15 * amt;
    vec2 zUv = (uv - 0.5) / max(0.2, z) + 0.5;
    return texture(u_srcTex, clamp(zUv, 0.0, 1.0));
  }

  // 7: Camera Shake
  if (u_fxKernel == 7) {
    float spd = mix(8.0, 30.0, u_fxParamA);
    vec2 off = vec2(
      sin(u_time * spd) * cos(u_time * spd * 0.73),
      cos(u_time * spd * 1.13) * sin(u_time * spd * 0.57)
    ) * 0.045 * amt;
    return texture(u_srcTex, clamp(uv + off, 0.0, 1.0));
  }

  // 8: 3D Tilt perspective
  if (u_fxKernel == 8) {
    vec2 c = uv - 0.5;
    float tilt = (u_fxParamA - 0.5) * 1.4 * amt;
    float denom = max(0.35, 1.0 + c.y * tilt);
    vec2 tUv = vec2(c.x / denom, c.y / denom) + 0.5;
    if (tUv.x < 0.0 || tUv.x > 1.0 || tUv.y < 0.0 || tUv.y > 1.0) return vec4(0.0);
    return texture(u_srcTex, tUv);
  }

  // 9: VHS retro tape
  if (u_fxKernel == 9) {
    float wave = sin(uv.y * 45.0 + u_time * 12.0) * 0.006 * amt;
    vec2 vUv = vec2(clamp(uv.x + wave, 0.0, 1.0), uv.y);
    float r = texture(u_srcTex, clamp(vUv + vec2(0.008 * amt, 0.0), 0.0, 1.0)).r;
    vec4 g = texture(u_srcTex, vUv);
    float b = texture(u_srcTex, clamp(vUv - vec2(0.008 * amt, 0.0), 0.0, 1.0)).b;
    float scan = 1.0 - 0.18 * amt * step(0.5, fract(uv.y * 160.0));
    float noise = (hash12(uv * 320.0 + u_time * 17.0) - 0.5) * 0.16 * amt;
    return vec4(clamp(vec3(r, g.g, b) * scan + noise, 0.0, 1.0), g.a);
  }

  // 10: Film Grain + Flicker
  if (u_fxKernel == 10) {
    vec4 c = texture(u_srcTex, uv);
    float n = (hash12(uv * u_layerSize + fract(u_time) * 97.0) - 0.5) * 0.35 * amt;
    float flicker = 1.0 + sin(u_time * 24.0) * 0.05 * amt;
    return vec4(clamp(c.rgb * flicker + n, 0.0, 1.0), c.a);
  }

  // 11: Light Leak
  if (u_fxKernel == 11) {
    vec4 c = texture(u_srcTex, uv);
    float drift = sin(u_time * 1.4 + u_fxParamA * 6.28) * 0.25;
    float glowA = exp(-distance(uv, vec2(0.2 + drift, 0.3)) * 3.0);
    float glowB = exp(-distance(uv, vec2(0.8 - drift, 0.7)) * 3.2);
    vec3 leak = (u_fxColorA * glowA + u_fxColorB * glowB) * amt * 0.9;
    return vec4(min(vec3(1.0), c.rgb + leak), c.a);
  }

  // 12: Mirror Symmetry
  if (u_fxKernel == 12) {
    vec2 mUv = uv;
    if (u_fxParamA < 0.5) mUv.x = abs(uv.x - 0.5) + 0.5;
    else mUv = abs(uv - 0.5) + 0.5;
    return texture(u_srcTex, mix(uv, mUv, clamp(amt, 0.0, 1.0)));
  }

  // 13: Pixelate / Mosaic
  if (u_fxKernel == 13) {
    float blocks = mix(140.0, 12.0, clamp(amt, 0.0, 1.0));
    vec2 pUv = (floor(uv * blocks) + 0.5) / blocks;
    return texture(u_srcTex, pUv);
  }

  // 14: Kaleidoscope
  if (u_fxKernel == 14) {
    vec2 p = uv - 0.5;
    float r = length(p);
    float a = atan(p.y, p.x) + u_time * 0.4 * u_fxParamB;
    float segs = max(3.0, floor(mix(4.0, 12.0, u_fxParamA)));
    float slice = 6.28318 / segs;
    a = abs(mod(a, slice) - slice * 0.5);
    vec2 kUv = vec2(cos(a), sin(a)) * r + 0.5;
    return texture(u_srcTex, clamp(mix(uv, kUv, amt), 0.0, 1.0));
  }

  // 15: Halftone Dots
  if (u_fxKernel == 15) {
    vec4 c = texture(u_srcTex, uv);
    float freq = mix(40.0, 120.0, u_fxParamA);
    vec2 cell = fract(uv * freq) - 0.5;
    float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    float dotMask = smoothstep(luma * 0.65, luma * 0.65 - 0.08, length(cell));
    vec3 res = mix(c.rgb, mix(u_fxColorB, u_fxColorA, dotMask), amt);
    return vec4(res, c.a);
  }

  // 16: Duotone
  if (u_fxKernel == 16) {
    vec4 c = texture(u_srcTex, uv);
    float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 duo = mix(u_fxColorA, u_fxColorB, smoothstep(0.05, 0.95, luma));
    return vec4(mix(c.rgb, duo, amt), c.a);
  }

  // 17: Posterize + Edge Glow
  if (u_fxKernel == 17) {
    vec4 c = texture(u_srcTex, uv);
    float levels = mix(12.0, 3.0, amt);
    vec3 post = floor(c.rgb * levels + 0.5) / levels;
    vec3 dx = texture(u_srcTex, clamp(uv + vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb -
              texture(u_srcTex, clamp(uv - vec2(texel.x * 2.0, 0.0), 0.0, 1.0)).rgb;
    vec3 dy = texture(u_srcTex, clamp(uv + vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb -
              texture(u_srcTex, clamp(uv - vec2(0.0, texel.y * 2.0), 0.0, 1.0)).rgb;
    float edge = clamp(length(dx) + length(dy), 0.0, 1.0);
    vec3 outRgb = mix(post, u_fxColorA, edge * u_fxParamA * amt);
    return vec4(mix(c.rgb, outRgb, amt), c.a);
  }

  // 18: Fisheye / Wave Distortion
  if (u_fxKernel == 18) {
    vec2 p = uv - 0.5;
    float r = length(p);
    float k = (u_fxParamA - 0.5) * 2.5 * amt;
    vec2 fUv = 0.5 + p * (1.0 + k * r * r);
    if (u_fxParamB > 0.1) {
      fUv.x += sin(uv.y * 25.0 + u_time * 6.0) * 0.025 * u_fxParamB * amt;
    }
    if (fUv.x < 0.0 || fUv.x > 1.0 || fUv.y < 0.0 || fUv.y > 1.0) return vec4(0.0);
    return texture(u_srcTex, fUv);
  }

  // 19: Thermal / False Color
  if (u_fxKernel == 19) {
    vec4 c = texture(u_srcTex, uv);
    float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 cold = vec3(0.06, 0.05, 0.38);
    vec3 mid = vec3(0.88, 0.12, 0.42);
    vec3 hot = vec3(1.0, 0.94, 0.35);
    vec3 therm = l < 0.5 ? mix(cold, mid, l * 2.0) : mix(mid, hot, (l - 0.5) * 2.0);
    return vec4(mix(c.rgb, therm, amt), c.a);
  }

  // 20: CRT Scanlines
  if (u_fxKernel == 20) {
    vec4 c = texture(u_srcTex, uv);
    float line = 0.75 + 0.25 * sin(uv.y * mix(180.0, 520.0, u_fxParamA));
    return vec4(mix(c.rgb, c.rgb * line, amt), c.a);
  }

  return texture(u_srcTex, uv);
}

void main() {
  vec2 dstUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec4 dst = texture(u_dstTex, dstUv);

  // Transition spatial transforms on canvas-level UV before inverse layer transform
  vec2 workUv = v_uv;
  float transAlpha = 1.0;
  vec3 transFlash = vec3(0.0);
  float p = clamp(u_transProgress, 0.0, 1.0);
  float invP = 1.0 - p;

  if (u_transType > 0 && p < 0.999) {
    if (u_transType == 1 || u_transType == 2) {
      transAlpha = p;
    } else if (u_transType == 3) { // dip-black
      transAlpha = smoothstep(0.35, 1.0, p);
    } else if (u_transType == 4) { // dip-white
      transAlpha = p;
      transFlash = vec3(1.0) * sin(p * 3.14159) * 0.85;
    } else if (u_transType == 5 || u_transType == 9) { // slide/push left
      workUv.x += invP;
    } else if (u_transType == 6 || u_transType == 10) { // slide/push right
      workUv.x -= invP;
    } else if (u_transType == 7) { // slide up
      workUv.y += invP;
    } else if (u_transType == 8) { // slide down
      workUv.y -= invP;
    } else if (u_transType == 11) { // wipe-left
      transAlpha = step(workUv.x, p);
    } else if (u_transType == 12) { // wipe-right
      transAlpha = step(1.0 - workUv.x, p);
    } else if (u_transType == 13) { // wipe-up
      transAlpha = step(workUv.y, p);
    } else if (u_transType == 14) { // wipe-down
      transAlpha = step(1.0 - workUv.y, p);
    } else if (u_transType == 15) { // wipe-diagonal
      transAlpha = smoothstep(-0.04, 0.04, p * 2.0 - (workUv.x + workUv.y));
    } else if (u_transType == 16) { // wipe-clock
      float ang = (atan(workUv.y - 0.5, workUv.x - 0.5) + 3.14159) / 6.28318;
      transAlpha = step(ang, p);
    } else if (u_transType == 17) { // iris-circle
      float d = distance(workUv, vec2(0.5));
      transAlpha = 1.0 - smoothstep(p * 0.78 - 0.02, p * 0.78 + 0.02, d);
    } else if (u_transType == 18) { // iris-diamond
      float d = abs(workUv.x - 0.5) + abs(workUv.y - 0.5);
      transAlpha = 1.0 - smoothstep(p * 1.05 - 0.02, p * 1.05 + 0.02, d);
    } else if (u_transType == 19) { // zoom-in
      float sc = mix(0.2, 1.0, p);
      workUv = (workUv - 0.5) / sc + 0.5;
      transAlpha = p;
    } else if (u_transType == 20) { // zoom-out
      float sc = mix(2.2, 1.0, p);
      workUv = (workUv - 0.5) / sc + 0.5;
      transAlpha = p;
    } else if (u_transType == 21 || u_transType == 22) { // spin CW / CCW
      float dir = u_transType == 21 ? 1.0 : -1.0;
      float ang = invP * 3.14159 * dir;
      vec2 c = workUv - 0.5;
      workUv = vec2(c.x * cos(ang) - c.y * sin(ang), c.x * sin(ang) + c.y * cos(ang)) + 0.5;
      transAlpha = p;
    } else if (u_transType == 23 || u_transType == 24) { // glitch-cut / rgb-flash
      float band = floor(workUv.y * 24.0);
      workUv.x += (hash12(vec2(band, p * 10.0)) - 0.5) * invP * 0.25;
      transAlpha = smoothstep(0.1, 0.9, p);
      if (u_transType == 24) transFlash = vec3(0.4, 0.85, 1.0) * invP * 0.6;
    } else if (u_transType == 25) { // ripple-wave
      workUv.x += sin(workUv.y * 28.0 + p * 12.0) * invP * 0.08;
      transAlpha = p;
    } else if (u_transType == 26 || u_transType == 27) { // cube left/right
      float signDir = u_transType == 26 ? 1.0 : -1.0;
      workUv.x = (workUv.x - 0.5) / max(0.15, p) + 0.5 + invP * 0.45 * signDir;
      transAlpha = smoothstep(0.05, 0.4, p);
    } else if (u_transType == 28) { // blinds-h
      transAlpha = step(fract(workUv.y * 8.0), p);
    } else if (u_transType == 29) { // blinds-v
      transAlpha = step(fract(workUv.x * 10.0), p);
    } else if (u_transType == 30) { // pixel-dissolve
      float n = hash12(floor(workUv * 36.0));
      transAlpha = step(n, p);
    } else if (u_transType == 31) { // blur-dissolve
      transAlpha = p;
    } else if (u_transType == 32) { // burn-flash
      transAlpha = p;
      transFlash = vec3(1.0, 0.55, 0.15) * sin(p * 3.14159);
    } else if (u_transType == 33) { // barn-open-h
      transAlpha = step(abs(workUv.x - 0.5) * 2.0, p);
    } else if (u_transType == 34) { // barn-open-v
      transAlpha = step(abs(workUv.y - 0.5) * 2.0, p);
    } else if (u_transType == 35) { // heart-iris
      vec2 q = (workUv - 0.5) * vec2(2.2, -2.2) / max(0.08, p * 1.45);
      q.y += 0.12;
      float a = q.x * q.x + q.y * q.y - 1.0;
      float d = a * a * a - q.x * q.x * q.y * q.y * q.y;
      transAlpha = 1.0 - smoothstep(-0.04, 0.04, d);
    } else if (u_transType == 36) { // star-iris
      vec2 q = (workUv - 0.5) * vec2(2.0, -2.0) / max(0.08, p * 1.65);
      float d = sdStar5(q, 0.92, 0.45);
      transAlpha = 1.0 - smoothstep(-0.04, 0.04, d);
    } else if (u_transType == 37) { // swirl-in
      vec2 c = workUv - 0.5;
      float r = length(c);
      float ang = invP * 5.0 * (1.0 - smoothstep(0.0, 0.75, r));
      workUv = vec2(c.x * cos(ang) - c.y * sin(ang), c.x * sin(ang) + c.y * cos(ang)) + 0.5;
      transAlpha = p;
    } else if (u_transType == 38) { // page-curl
      float diag = workUv.x * 0.7 + workUv.y * 0.3;
      float curlEdge = p * 1.15;
      transAlpha = smoothstep(-0.03, 0.03, curlEdge - diag);
      transFlash = vec3(0.95, 0.9, 0.84) * exp(-abs(curlEdge - diag) * 24.0) * 0.65;
    } else if (u_transType == 39) { // whip-pan-h
      workUv.x += invP * invP * 1.4;
      transAlpha = smoothstep(0.0, 0.35, p);
    } else if (u_transType == 40) { // whip-pan-v
      workUv.y += invP * invP * 1.4;
      transAlpha = smoothstep(0.0, 0.35, p);
    } else if (u_transType == 41) { // radial-wipe
      float ang = abs(atan(workUv.y - 0.5, workUv.x - 0.5)) / 3.14159;
      transAlpha = step(ang, p);
    } else if (u_transType == 42) { // checkerboard
      vec2 cell = floor(workUv * 12.0);
      float chk = mod(cell.x + cell.y, 2.0) * 0.45 + hash12(cell) * 0.55;
      transAlpha = step(chk, p);
    } else if (u_transType == 43) { // light-sweep
      transAlpha = p;
      float beam = exp(-abs((workUv.x + workUv.y * 0.5) - p * 1.5) * 10.0);
      transFlash = vec3(1.0, 0.85, 0.55) * beam * 0.9;
    } else if (u_transType == 44) { // glitch-slices
      float slice = floor(workUv.x * 16.0);
      workUv.y += (hash12(vec2(slice, floor(p * 12.0))) - 0.5) * invP * 0.35;
      transAlpha = smoothstep(0.05, 0.85, p);
    }
  }

  if (workUv.x < 0.0 || workUv.x > 1.0 || workUv.y < 0.0 || workUv.y > 1.0 || transAlpha <= 0.001) {
    outColor = dst;
    return;
  }

  // Convert fragment pixel to canvas coordinates centered at (0, 0)
  vec2 pixelPos = (workUv - vec2(0.5)) * u_canvasSize;
  vec2 centerPos = u_position * u_canvasSize;
  vec2 rel = pixelPos - centerPos;

  float cosR = cos(-u_rotation);
  float sinR = sin(-u_rotation);
  vec2 unrot = vec2(rel.x * cosR - rel.y * sinR, rel.x * sinR + rel.y * cosR);

  vec2 safeScale = vec2(
    abs(u_scale.x) < 0.0001 ? 0.0001 : u_scale.x,
    abs(u_scale.y) < 0.0001 ? 0.0001 : u_scale.y
  );
  vec2 localPx = unrot / safeScale;
  vec2 layerUv = localPx / max(vec2(1.0), u_layerSize) + u_anchor;

  float minX = u_crop.w;
  float maxX = 1.0 - u_crop.y;
  float minY = u_crop.x;
  float maxY = 1.0 - u_crop.z;

  if (layerUv.x < minX || layerUv.x > maxX || layerUv.y < minY || layerUv.y > maxY) {
    outColor = dst;
    return;
  }

  // Sample source texture with active GLSL effect kernel
  vec4 src = sampleWithEffect(layerUv);

  // Optional sharpen (5-tap unsharp mask)
  if (u_sharpen > 0.001) {
    vec2 tx = 1.0 / max(vec2(1.0), u_layerSize);
    vec3 neighbors =
      texture(u_srcTex, clamp(layerUv + vec2(tx.x, 0.0), 0.0, 1.0)).rgb +
      texture(u_srcTex, clamp(layerUv - vec2(tx.x, 0.0), 0.0, 1.0)).rgb +
      texture(u_srcTex, clamp(layerUv + vec2(0.0, tx.y), 0.0, 1.0)).rgb +
      texture(u_srcTex, clamp(layerUv - vec2(0.0, tx.y), 0.0, 1.0)).rgb;
    src.rgb = clamp(src.rgb + (src.rgb * 4.0 - neighbors) * u_sharpen * 0.45, 0.0, 1.0);
  }

  // Chroma key before grading so keying operates on clean source pixels
  src = applyChromaKey(src);

  // Color grading pipeline
  vec3 rgb = src.rgb * exp2(u_exposure);
  // Temperature (warm/cool) & tint (green/magenta)
  rgb.r += u_temperature * 0.14 + u_tint * 0.06;
  rgb.g -= u_tint * 0.1;
  rgb.b -= u_temperature * 0.14 - u_tint * 0.06;

  // Highlights & shadows
  float luma0 = dot(clamp(rgb, 0.0, 1.0), vec3(0.2126, 0.7152, 0.0722));
  rgb += u_shadows * (1.0 - smoothstep(0.0, 0.55, luma0)) * 0.35;
  rgb += u_highlights * smoothstep(0.45, 1.0, luma0) * 0.35;

  // Brightness, contrast, saturation
  rgb = rgb + vec3(u_brightness);
  rgb = (rgb - 0.5) * u_contrast + 0.5;
  float luma1 = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
  rgb = mix(vec3(luma1), rgb, u_saturation);
  rgb = clamp(rgb, 0.0, 1.0);

  // HSL shift
  if (abs(u_hslShift.x) > 0.001 || abs(u_hslShift.y) > 0.001 || abs(u_hslShift.z) > 0.001) {
    vec3 hsl = rgb2hsl(rgb);
    hsl.x = fract(hsl.x + u_hslShift.x);
    hsl.y = clamp(hsl.y + u_hslShift.y, 0.0, 1.0);
    hsl.z = clamp(hsl.z + u_hslShift.z, 0.0, 1.0);
    rgb = hsl2rgb(hsl);
  }

  // Tone curve
  if (u_useToneCurve == 1) {
    rgb = vec3(evalToneCurve(rgb.r), evalToneCurve(rgb.g), evalToneCurve(rgb.b));
  }

  // 3D .cube LUT lookup
  if (u_useLut == 1 && u_lutIntensity > 0.001) {
    vec3 lutRgb = texture(u_lutTex, clamp(rgb, 0.0, 1.0)).rgb;
    rgb = mix(rgb, lutRgb, clamp(u_lutIntensity, 0.0, 1.0));
  }

  // Vignette & film grain
  if (u_vignette > 0.001) {
    float vigDist = distance(layerUv, vec2(0.5));
    float vig = 1.0 - smoothstep(0.32, 0.85, vigDist) * u_vignette;
    rgb *= vig;
  }
  if (u_grain > 0.001) {
    float gNoise = (hash12(layerUv * u_layerSize + fract(u_time * 30.0) * 53.0) - 0.5) * 0.25 * u_grain;
    rgb += gNoise;
  }

  rgb = clamp(rgb + transFlash, 0.0, 1.0);

  float maskAlpha = evaluateMask(layerUv);
  float srcA = clamp(src.a * u_opacity * maskAlpha * transAlpha, 0.0, 1.0);

  vec3 blendedRgb = applyBlend(dst.rgb, rgb, u_blendMode);
  vec3 outRgb = mix(dst.rgb, blendedRgb, srcA);
  float outA = clamp(srcA + dst.a * (1.0 - srcA), 0.0, 1.0);

  outColor = vec4(outRgb, outA);
}
`;

export const PRESENT_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_tex;

void main() {
  outColor = texture(u_tex, vec2(v_uv.x, 1.0 - v_uv.y));
}
`;

/**
 * Lightweight fast-path composite shader used automatically when a layer has no
 * GPU FX kernel, 3D LUT, tone curve, HSL/sharpen/grain grading, complex mask,
 * or spatial transition. Dramatically reduces ALU & register pressure on mobile GPUs
 * and software rasterizers while producing bit-equivalent output.
 */
export const FAST_COMPOSITE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform sampler2D u_dstTex;
uniform sampler2D u_srcTex;

uniform vec2 u_canvasSize;
uniform vec2 u_layerSize;

uniform vec2 u_position;
uniform vec2 u_scale;
uniform float u_rotation;
uniform vec2 u_anchor;
uniform vec4 u_crop;
uniform float u_opacity;
uniform int u_blendMode;

uniform int u_maskShape; // 0=none, 1=rect, 2=circle, 3=linear, 4=mirror
uniform vec4 u_maskRect;
uniform float u_maskRot;
uniform float u_maskFeather;
uniform int u_maskInvert;

vec3 applyBlendFast(vec3 dst, vec3 src, int mode) {
  if (mode == 1) return dst * src;
  if (mode == 2) return 1.0 - (1.0 - dst) * (1.0 - src);
  if (mode == 3) {
    vec3 lo = 2.0 * dst * src;
    vec3 hi = 1.0 - 2.0 * (1.0 - dst) * (1.0 - src);
    return mix(lo, hi, step(0.5, dst));
  }
  if (mode == 4) return min(dst + src, vec3(1.0));
  if (mode == 5) return min(dst, src);
  if (mode == 6) return max(dst, src);
  if (mode == 7) return abs(dst - src);
  return src;
}

float evaluateMaskFast(vec2 layerUv) {
  if (u_maskShape == 0) return 1.0;
  vec2 p = layerUv - vec2(0.5) - u_maskRect.xy;
  float c = cos(-u_maskRot);
  float s = sin(-u_maskRot);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
  vec2 halfSize = max(vec2(0.001), u_maskRect.zw * 0.5);
  float feather = max(0.002, u_maskFeather * 0.5);
  float alpha = 1.0;
  if (u_maskShape == 1) {
    vec2 d = abs(p) - halfSize;
    float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 2) {
    float dist = length(p / halfSize) - 1.0;
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  } else if (u_maskShape == 3) {
    alpha = 1.0 - smoothstep(-feather, feather, p.y);
  } else if (u_maskShape == 4) {
    float dist = abs(p.y) - halfSize.y;
    alpha = 1.0 - smoothstep(-feather, feather, dist);
  }
  return u_maskInvert == 1 ? (1.0 - alpha) : alpha;
}

void main() {
  vec2 dstUv = vec2(v_uv.x, 1.0 - v_uv.y);
  vec4 dst = texture(u_dstTex, dstUv);

  vec2 pixelPos = (v_uv - vec2(0.5)) * u_canvasSize;
  vec2 rel = pixelPos - u_position * u_canvasSize;

  float cosR = cos(-u_rotation);
  float sinR = sin(-u_rotation);
  vec2 unrot = vec2(rel.x * cosR - rel.y * sinR, rel.x * sinR + rel.y * cosR);

  vec2 safeScale = vec2(
    abs(u_scale.x) < 0.0001 ? 0.0001 : u_scale.x,
    abs(u_scale.y) < 0.0001 ? 0.0001 : u_scale.y
  );
  vec2 layerUv = (unrot / safeScale) / max(vec2(1.0), u_layerSize) + u_anchor;

  if (
    layerUv.x < u_crop.w ||
    layerUv.x > 1.0 - u_crop.y ||
    layerUv.y < u_crop.x ||
    layerUv.y > 1.0 - u_crop.z
  ) {
    outColor = dst;
    return;
  }

  vec4 src = texture(u_srcTex, layerUv);
  float maskAlpha = evaluateMaskFast(layerUv);
  float srcA = clamp(src.a * u_opacity * maskAlpha, 0.0, 1.0);

  vec3 blendedRgb = applyBlendFast(dst.rgb, src.rgb, u_blendMode);
  vec3 outRgb = mix(dst.rgb, blendedRgb, srcA);
  float outA = clamp(srcA + dst.a * (1.0 - srcA), 0.0, 1.0);
  outColor = vec4(outRgb, outA);
}
`;
