/**
 * Standard Adobe/DaVinci Resolve .cube 3D LUT parser and trilinear sampler.
 * Outputs a packed RGBA8 Uint8Array ready for direct WebGL2 gl.texImage3D(gl.TEXTURE_3D, ...)
 * hardware trilinear color grading.
 */

export interface ParsedCubeLut {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Packed RGBA8 data of length size * size * size * 4 (R varies fastest per .cube spec). */
  dataRgba8: Uint8Array;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Parses a standard .cube 3D LUT text file.
 * Throws a descriptive Error if size is missing, out of range, or triplet count mismatches.
 */
export function parseCubeLut(cubeText: string, fallbackTitle = 'Custom LUT'): ParsedCubeLut {
  const lines = cubeText.split(/\r?\n/);
  let title = fallbackTitle;
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (line.startsWith('TITLE')) {
      const match = line.match(/^TITLE\s+"?([^"]+)"?$/);
      if (match) title = match[1].trim();
      continue;
    }

    if (line.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = Number.parseInt(parts[1] ?? '0', 10);
      continue;
    }

    if (line.startsWith('LUT_1D_SIZE')) {
      throw new Error('1D .cube LUTs are not supported yet; please import a 3D .cube LUT (LUT_3D_SIZE).');
    }

    if (line.startsWith('DOMAIN_MIN')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    if (line.startsWith('DOMAIN_MAX')) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length >= 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    // Numeric RGB triplet row
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (!Number.isInteger(size) || size < 2 || size > 65) {
    throw new Error(`Invalid LUT_3D_SIZE (${size}). Expected integer between 2 and 65.`);
  }

  const expectedEntries = size * size * size;
  const actualEntries = values.length / 3;
  if (actualEntries !== expectedEntries) {
    throw new Error(
      `Invalid .cube LUT: expected ${expectedEntries} RGB entries for size ${size}, found ${actualEntries}.`,
    );
  }

  const dataRgba8 = new Uint8Array(expectedEntries * 4);
  for (let i = 0; i < expectedEntries; i++) {
    const srcIdx = i * 3;
    const dstIdx = i * 4;
    dataRgba8[dstIdx] = Math.round(clamp01(values[srcIdx]) * 255);
    dataRgba8[dstIdx + 1] = Math.round(clamp01(values[srcIdx + 1]) * 255);
    dataRgba8[dstIdx + 2] = Math.round(clamp01(values[srcIdx + 2]) * 255);
    dataRgba8[dstIdx + 3] = 255;
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    dataRgba8,
  };
}

/**
 * Software trilinear interpolation of a ParsedCubeLut for deterministic unit tests
 * and CPU color-grading paths.
 */
export function sampleCubeLutTrilinear(
  lut: ParsedCubeLut,
  r: number,
  g: number,
  b: number,
): [number, number, number] {
  const n = lut.size;
  const nr = clamp01((r - lut.domainMin[0]) / Math.max(1e-6, lut.domainMax[0] - lut.domainMin[0]));
  const ng = clamp01((g - lut.domainMin[1]) / Math.max(1e-6, lut.domainMax[1] - lut.domainMin[1]));
  const nb = clamp01((b - lut.domainMin[2]) / Math.max(1e-6, lut.domainMax[2] - lut.domainMin[2]));

  const rx = nr * (n - 1);
  const gy = ng * (n - 1);
  const bz = nb * (n - 1);

  const r0 = Math.floor(rx);
  const g0 = Math.floor(gy);
  const b0 = Math.floor(bz);
  const r1 = Math.min(n - 1, r0 + 1);
  const g1 = Math.min(n - 1, g0 + 1);
  const b1 = Math.min(n - 1, b0 + 1);

  const fr = rx - r0;
  const fg = gy - g0;
  const fb = bz - b0;

  const read = (ri: number, gi: number, bi: number, ch: number): number => {
    const idx = ((bi * n + gi) * n + ri) * 4 + ch;
    return lut.dataRgba8[idx] / 255;
  };

  const out: [number, number, number] = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const c000 = read(r0, g0, b0, ch);
    const c100 = read(r1, g0, b0, ch);
    const c010 = read(r0, g1, b0, ch);
    const c110 = read(r1, g1, b0, ch);
    const c001 = read(r0, g0, b1, ch);
    const c101 = read(r1, g0, b1, ch);
    const c011 = read(r0, g1, b1, ch);
    const c111 = read(r1, g1, b1, ch);

    const c00 = c000 + (c100 - c000) * fr;
    const c10 = c010 + (c110 - c010) * fr;
    const c01 = c001 + (c101 - c001) * fr;
    const c11 = c011 + (c111 - c011) * fr;

    const c0 = c00 + (c10 - c00) * fg;
    const c1 = c01 + (c11 - c01) * fg;

    out[ch] = c0 + (c1 - c0) * fb;
  }
  return out;
}
