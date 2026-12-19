import { MediaAsset } from '@/model';

export interface SmartSearchMatch {
  assetId: string;
  score: number;
  matchedTerms: string[];
  backend: 'clip' | 'local-semantic';
}

/**
 * Exact cosine similarity between two equal-length embedding vectors.
 */
export function cosineSimilarity(a: readonly number[] | Float32Array, b: readonly number[] | Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 1e-8 ? dot / denom : 0;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Derives visual & metadata tags for an asset (kind, orientation, duration class, filename tokens)
 * and projects them into a normalized 64-D feature hash vector for instant offline semantic search.
 */
export function extractAssetSemanticTags(
  asset: MediaAsset,
  visualHintTags: readonly string[] = [],
): string[] {
  const tags = new Set<string>([asset.kind, ...tokenize(asset.name), ...visualHintTags]);
  if (asset.width && asset.height) {
    if (asset.width > asset.height * 1.1) tags.add('landscape');
    else if (asset.height > asset.width * 1.1) tags.add('portrait');
    else tags.add('square');
    if (asset.width >= 3840 || asset.height >= 2160) tags.add('4k');
    else if (asset.width >= 1280) tags.add('hd');
  }
  if (asset.duration > 0 && asset.duration <= 6) tags.add('short');
  if (asset.duration >= 20) tags.add('long');
  if (asset.hasAudio) tags.add('sound');
  if (asset.kind === 'image') tags.add('photo');
  if (asset.kind === 'video') tags.add('clip');
  if (asset.kind === 'audio') tags.add('music');
  return Array.from(tags);
}

export function embedTermsLocal(terms: readonly string[], dims = 64): Float32Array {
  const vec = new Float32Array(dims);
  for (const term of terms) {
    // Character 3-gram + full-word hashing gives fuzzy substring matching
    const pieces = [term];
    for (let i = 0; i <= term.length - 3; i++) {
      pieces.push(term.slice(i, i + 3));
    }
    for (const p of pieces) {
      let h = 2166136261;
      for (let i = 0; i < p.length; i++) {
        h ^= p.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const idx = Math.abs(h) % dims;
      vec[idx] += p === term ? 2.0 : 0.7;
    }
  }
  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  const inv = norm > 1e-8 ? 1 / Math.sqrt(norm) : 0;
  for (let i = 0; i < dims; i++) vec[i] *= inv;
  return vec;
}

/**
 * Ranks media assets against a free-text query.
 * Uses local semantic embeddings instantaneously offline, and optionally upgrades to
 * lazy-loaded @huggingface/transformers CLIP (Xenova/clip-vit-base-patch32) when enabled.
 */
export async function searchMediaSmart(
  query: string,
  assets: readonly MediaAsset[],
  options?: {
    useClipModel?: boolean;
    thumbnailMap?: Record<string, string | undefined>;
    onProgress?: (status: string) => void;
  },
): Promise<SmartSearchMatch[]> {
  const queryTokens = tokenize(query);
  if (queryTokens.length === 0 || assets.length === 0) return [];

  // Optional on-device CLIP zero-shot image classification / similarity when explicitly requested
  if (options?.useClipModel && options.thumbnailMap) {
    try {
      options.onProgress?.('Loading CLIP (Xenova/clip-vit-base-patch32)…');
      const transformers = await import('@huggingface/transformers');
      if (transformers.env) {
        transformers.env.useBrowserCache = true;
        transformers.env.allowLocalModels = false;
      }
      const classifier = (await transformers.pipeline(
        'zero-shot-image-classification',
        'Xenova/clip-vit-base-patch32',
      )) as unknown as (
        img: string,
        labels: string[],
      ) => Promise<{ label: string; score: number }[]>;

      const clipResults: SmartSearchMatch[] = [];
      for (const asset of assets) {
        const thumb = options.thumbnailMap[asset.id];
        if (!thumb) continue;
        options.onProgress?.(`Scoring "${asset.name}" with CLIP…`);
        const scored = await classifier(thumb, [query, 'unrelated random background']);
        const hit = scored.find((s) => s.label === query);
        clipResults.push({
          assetId: asset.id,
          score: Number((hit?.score ?? 0).toFixed(3)),
          matchedTerms: [query],
          backend: 'clip',
        });
      }
      if (clipResults.length > 0) {
        return clipResults.sort((a, b) => b.score - a.score);
      }
    } catch {
      // Fall through cleanly to offline semantic index
    }
  }

  const queryVec = embedTermsLocal(queryTokens);
  const results: SmartSearchMatch[] = assets.map((asset) => {
    const tags = extractAssetSemanticTags(asset);
    const assetVec = embedTermsLocal(tags);
    const score = cosineSimilarity(queryVec, assetVec);
    const matchedTerms = queryTokens.filter((qt) =>
      tags.some((t) => t.includes(qt) || qt.includes(t)),
    );
    return {
      assetId: asset.id,
      score: Number(score.toFixed(3)),
      matchedTerms,
      backend: 'local-semantic',
    };
  });

  return results.filter((r) => r.score > 0.05).sort((a, b) => b.score - a.score);
}
