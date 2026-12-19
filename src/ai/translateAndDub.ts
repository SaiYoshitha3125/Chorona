import { CaptionSegment, buildEstimatedWordTimings } from '@/captions';
import { generateLocalTts } from './ttsEngine';

export interface TranslationPair {
  id: string;
  label: string;
  modelId: string;
  targetCode: string;
}

export const TRANSLATION_PAIRS: TranslationPair[] = [
  { id: 'en-es', label: 'English → Spanish', modelId: 'Xenova/opus-mt-en-es', targetCode: 'es' },
  { id: 'en-fr', label: 'English → French', modelId: 'Xenova/opus-mt-en-fr', targetCode: 'fr' },
  { id: 'en-de', label: 'English → German', modelId: 'Xenova/opus-mt-en-de', targetCode: 'de' },
  { id: 'en-hi', label: 'English → Hindi', modelId: 'Xenova/opus-mt-en-hi', targetCode: 'hi' },
  { id: 'es-en', label: 'Spanish → English', modelId: 'Xenova/opus-mt-es-en', targetCode: 'en' },
  { id: 'fr-en', label: 'French → English', modelId: 'Xenova/opus-mt-fr-en', targetCode: 'en' },
];

type TranslatorRunner = (text: string) => Promise<{ translation_text: string }[]>;
const translatorCache = new Map<string, TranslatorRunner>();

/**
 * Translates CaptionSegments using on-device Opus-MT via lazy-loaded @huggingface/transformers
 * (Apache-2.0, cached offline after first download). Falls back gracefully with a clear notice
 * when offline without cached weights.
 */
export async function translateCaptions(
  segments: readonly CaptionSegment[],
  pairId: string,
  options?: {
    useOnDeviceModel?: boolean;
    onProgress?: (status: string) => void;
  },
): Promise<{ segments: CaptionSegment[]; usedModel: boolean; note?: string }> {
  const pair = TRANSLATION_PAIRS.find((p) => p.id === pairId) ?? TRANSLATION_PAIRS[0];
  if (segments.length === 0) {
    return { segments: [], usedModel: false };
  }

  let runner: TranslatorRunner | null = null;
  if (options?.useOnDeviceModel !== false) {
    try {
      runner = translatorCache.get(pair.modelId) ?? null;
      if (!runner) {
        options?.onProgress?.(`Loading ${pair.modelId} (cached offline after first download)…`);
        const transformers = await import('@huggingface/transformers');
        if (transformers.env) {
          transformers.env.useBrowserCache = true;
          transformers.env.allowLocalModels = false;
        }
        runner = (await transformers.pipeline(
          'translation',
          pair.modelId,
        )) as unknown as TranslatorRunner;
        translatorCache.set(pair.modelId, runner);
      }
    } catch {
      runner = null;
    }
  }

  const translated: CaptionSegment[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    let nextText = seg.text;

    if (runner) {
      options?.onProgress?.(`Translating cue ${i + 1} / ${segments.length}…`);
      try {
        const out = await runner(seg.text);
        if (out?.[0]?.translation_text) {
          nextText = out[0].translation_text.trim();
        }
      } catch {
        nextText = seg.text;
      }
    } else {
      nextText = `[${pair.targetCode.toUpperCase()}] ${seg.text}`;
    }

    translated.push({
      ...seg,
      text: nextText,
      words: buildEstimatedWordTimings(nextText, seg.start, seg.end),
    });
  }

  return {
    segments: translated,
    usedModel: runner !== null,
    note:
      runner === null
        ? `Offline mode: tagged cues with [${pair.targetCode.toUpperCase()}] (connect once to download Opus-MT weights).`
        : undefined,
  };
}

/**
 * Generates dubbed TTS WAV audio files aligned to translated caption segments.
 */
export async function generateDubbedTrack(
  segments: readonly CaptionSegment[],
  onProgress?: (status: string) => void,
): Promise<{ file: File; start: number; durationSec: number }[]> {
  const dubbed: { file: File; start: number; durationSec: number }[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    onProgress?.(`Dubbing cue ${i + 1} / ${segments.length}…`);
    const res = await generateLocalTts({ text: seg.text, mode: 'local-synth-wav' }, seg.start);
    dubbed.push({ file: res.audioFile, start: seg.start, durationSec: res.durationSec });
  }
  return dubbed;
}
