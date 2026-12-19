import { encodePcmToWavBlob } from '@/audio/dsp';
import { CaptionSegment, buildEstimatedWordTimings } from '@/captions';
import { createId } from '@/model';

export type TtsBackendMode = 'browser-speech' | 'local-onnx' | 'local-synth-wav';

export interface TtsGenerateOptions {
  text: string;
  mode: TtsBackendMode;
  rate?: number;
  pitch?: number;
  voiceName?: string;
  onProgress?: (status: string, progress: number) => void;
}

export interface TtsGenerateResult {
  audioFile: File;
  durationSec: number;
  captionSegment: CaptionSegment;
  backendUsed: TtsBackendMode;
}

/**
 * Lists available native browser Web Speech API voices (zero download, offline).
 */
export function listBrowserSpeechVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  return window.speechSynthesis.getVoices();
}

/**
 * Plays an immediate preview via the browser's Web Speech API.
 */
export function previewWithWebSpeech(
  text: string,
  options?: { rate?: number; pitch?: number; voiceName?: string },
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = options?.rate ?? 1.0;
  utterance.pitch = options?.pitch ?? 1.0;
  if (options?.voiceName) {
    const match = window.speechSynthesis.getVoices().find((v) => v.name === options.voiceName);
    if (match) utterance.voice = match;
  }
  window.speechSynthesis.speak(utterance);
  return true;
}

/**
 * Zero-download deterministic local formant speech-cadence WAV generator.
 * Produces an audible, syllable-paced formant voice track on-device so offline
 * environments can always insert a real WAV voiceover clip + synced captions onto the timeline.
 */
export function synthesizeLocalSpeechCadenceWav(
  text: string,
  options?: { rate?: number; pitch?: number; sampleRate?: number },
): { file: File; durationSec: number } {
  const sampleRate = options?.sampleRate ?? 22_050;
  const rate = Math.max(0.5, Math.min(2.0, options?.rate ?? 1.0));
  const pitchMul = Math.max(0.6, Math.min(1.8, options?.pitch ?? 1.0));
  const words = text.trim().split(/\s+/).filter(Boolean);
  const wordCount = Math.max(1, words.length);
  const secPerWord = 0.38 / rate;
  const durationSec = Math.max(0.6, Number((wordCount * secPerWord + 0.25).toFixed(2)));
  const totalSamples = Math.round(durationSec * sampleRate);
  const pcm = new Float32Array(totalSamples);

  const vowelFormants: Record<string, [number, number]> = {
    a: [730, 1090],
    e: [530, 1840],
    i: [270, 2290],
    o: [570, 840],
    u: [300, 870],
  };

  let cursor = Math.round(0.08 * sampleRate);
  for (const word of words) {
    const wordSamples = Math.round(secPerWord * 0.84 * sampleRate);
    const vowelMatch = word.toLowerCase().match(/[aeiou]/);
    const [f1, f2] = vowelFormants[vowelMatch?.[0] ?? 'a'];
    const baseF0 = (138 + ((word.charCodeAt(0) % 7) - 3) * 6) * pitchMul;

    for (let i = 0; i < wordSamples && cursor + i < totalSamples; i++) {
      const t = i / sampleRate;
      const norm = i / Math.max(1, wordSamples);
      const env = Math.sin(Math.PI * norm) * 0.42;
      const f0 = baseF0 * (1 - 0.08 * norm);
      const glottal =
        Math.sin(2 * Math.PI * f0 * t) * 0.5 +
        Math.sin(2 * Math.PI * f1 * t) * 0.3 +
        Math.sin(2 * Math.PI * f2 * t) * 0.16;
      pcm[cursor + i] = Math.max(-0.95, Math.min(0.95, glottal * env));
    }
    cursor += Math.round(secPerWord * sampleRate);
  }

  const blob = encodePcmToWavBlob([pcm], sampleRate);
  const file = new File([blob], `tts-voiceover-${Date.now().toString(36)}.wav`, {
    type: 'audio/wav',
  });
  return { file, durationSec };
}

/**
 * Generates an on-device TTS voiceover File + synchronized CaptionSegment.
 * - 'local-onnx': uses lazy-loaded @huggingface/transformers ONNX TTS (Xenova/mms-tts-eng)
 *   cached offline after first download, falling back gracefully if offline/unsupported.
 * - 'browser-speech': speaks preview via Web Speech API and produces an editable local WAV clip.
 * - 'local-synth-wav': instant zero-download local WAV synthesis.
 */
export async function generateLocalTts(
  options: TtsGenerateOptions,
  timelineStart = 0,
): Promise<TtsGenerateResult> {
  const cleaned = options.text.trim();
  if (!cleaned) {
    throw new Error('Enter text to synthesize speech.');
  }

  if (options.mode === 'local-onnx') {
    try {
      options.onProgress?.('Loading ONNX TTS model (cached offline after first run)…', 0.15);
      const transformers = await import('@huggingface/transformers');
      if (transformers.env) {
        transformers.env.useBrowserCache = true;
        transformers.env.allowLocalModels = false;
      }

      const synthesizer = (await transformers.pipeline(
        'text-to-speech',
        'Xenova/mms-tts-eng',
        {
          progress_callback: (info: { status?: string; progress?: number }) => {
            options.onProgress?.(
              info.status ?? 'Downloading ONNX TTS…',
              typeof info.progress === 'number' ? Math.min(0.85, info.progress / 100) : 0.4,
            );
          },
        },
      )) as unknown as (
        txt: string,
      ) => Promise<{ audio: Float32Array; sampling_rate: number }>;

      options.onProgress?.('Synthesizing speech on device…', 0.88);
      const output = await synthesizer(cleaned);
      const sr = output.sampling_rate || 16_000;
      const durationSec = Math.max(0.3, output.audio.length / sr);
      const blob = encodePcmToWavBlob([output.audio], sr);
      const audioFile = new File([blob], `tts-onnx-${Date.now().toString(36)}.wav`, {
        type: 'audio/wav',
      });
      options.onProgress?.('Done', 1);

      return {
        audioFile,
        durationSec,
        backendUsed: 'local-onnx',
        captionSegment: {
          id: createId('cap'),
          start: timelineStart,
          end: timelineStart + durationSec,
          text: cleaned,
          words: buildEstimatedWordTimings(cleaned, timelineStart, timelineStart + durationSec),
        },
      };
    } catch {
      // Fall back transparently to local synthesis if offline / model blocked
      options.onProgress?.('ONNX model unavailable offline — using local voiceover fallback…', 0.7);
    }
  }

  if (options.mode === 'browser-speech') {
    previewWithWebSpeech(cleaned, {
      rate: options.rate,
      pitch: options.pitch,
      voiceName: options.voiceName,
    });
  }

  options.onProgress?.('Generating local WAV track…', 0.9);
  const { file, durationSec } = synthesizeLocalSpeechCadenceWav(cleaned, {
    rate: options.rate,
    pitch: options.pitch,
  });
  options.onProgress?.('Done', 1);

  return {
    audioFile: file,
    durationSec,
    backendUsed: options.mode === 'browser-speech' ? 'browser-speech' : 'local-synth-wav',
    captionSegment: {
      id: createId('cap'),
      start: timelineStart,
      end: timelineStart + durationSec,
      text: cleaned,
      words: buildEstimatedWordTimings(cleaned, timelineStart, timelineStart + durationSec),
    },
  };
}
