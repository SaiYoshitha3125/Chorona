/**
 * Security sanitization & prototype-pollution defenses for Chorona.
 * Protects against XSS in user-imported SVGs, captions, filenames, URLs, and JSON projects.
 */

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Strips HTML tags and control characters from plain text fields (titles, names, comments).
 */
export function sanitizePlainText(input: string, maxLength = 500): string {
  return String(input ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .slice(0, maxLength);
}

/**
 * Prevents path traversal (`../`), null bytes, and invalid filesystem characters.
 */
export function sanitizeFileName(filename: string, fallback = 'chorona_file'): string {
  const base = String(filename ?? '')
    .replace(/[/\\]+/g, '_')
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/^[._-]+/, '');
  return (base || fallback).slice(0, 120);
}

/**
 * Validates URLs to block `javascript:`, `vbscript:`, and `data:text/html` XSS vectors.
 */
export function sanitizeSafeUrl(
  rawUrl: string,
  allowDataImage = false,
): string | null {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('./')) return trimmed;

  try {
    const parsed = new URL(trimmed);
    const proto = parsed.protocol.toLowerCase();
    if (proto === 'https:' || proto === 'http:' || proto === 'blob:') {
      return parsed.toString();
    }
    if (allowDataImage && proto === 'data:' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Strips `<script>`, `<iframe>`, `<object>`, `<foreignObject>`, `on*` attributes,
 * and `javascript:` URIs from SVG markup before rendering or rasterizing.
 */
export function sanitizeSvgMarkup(svg: string): string {
  let clean = String(svg ?? '');
  clean = clean.replace(/<\s*(script|iframe|object|embed|foreignObject|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  clean = clean.replace(/<\s*(script|iframe|object|embed|foreignObject|link|meta)[^>]*\/?>/gi, '');
  clean = clean.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  clean = clean.replace(/(?:href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');
  clean = clean.replace(/style\s*=\s*(?:"[^"]*expression\s*\([^"]*"|'[^']*expression\s*\([^']*')/gi, '');
  return clean;
}

/**
 * Recursively strips `__proto__`, `constructor`, and `prototype` keys from untrusted JSON
 * to prevent prototype pollution attacks when importing `.json` or `.chorona.zip` bundles.
 */
export function stripPrototypePollution<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripPrototypePollution(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      out[k] = stripPrototypePollution(v);
    }
    return out as T;
  }
  return value;
}

export function safeJsonParse<T = unknown>(json: string): T {
  const parsed = JSON.parse(json) as T;
  return stripPrototypePollution(parsed);
}

/**
 * Redacts API keys, Bearer tokens, OAuth tokens, and query secrets from logs/diagnostics
 * so user credentials are never exposed in error reports or UI output.
 */
export function redactSecrets(input: string): string {
  return String(input ?? '')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{16,}|ghp_[A-Za-z0-9]{16,}|sl\.[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_KEY]')
    .replace(/([?&](?:token|access_token|api_key|key|secret)=)[^&\s]+/gi, '$1[REDACTED]');
}
