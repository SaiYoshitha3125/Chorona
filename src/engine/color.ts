/**
 * Parses CSS hex colors (#rgb, #rrggbb, #rrggbbaa) or rgb()/rgba() into normalized [0..1] RGBA.
 */
export function parseCssColor(color: string): [number, number, number, number] {
  const trimmed = color.trim();

  if (trimmed.startsWith('#')) {
    const hex = trimmed.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16) / 255;
      const g = parseInt(hex[1] + hex[1], 16) / 255;
      const b = parseInt(hex[2] + hex[2], 16) / 255;
      return [r, g, b, 1];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return [r, g, b, a];
    }
  }

  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (rgbaMatch) {
    return [
      Math.max(0, Math.min(255, Number(rgbaMatch[1]))) / 255,
      Math.max(0, Math.min(255, Number(rgbaMatch[2]))) / 255,
      Math.max(0, Math.min(255, Number(rgbaMatch[3]))) / 255,
      rgbaMatch[4] !== undefined ? Math.max(0, Math.min(1, Number(rgbaMatch[4]))) : 1,
    ];
  }

  return [0, 0, 0, 1];
}
