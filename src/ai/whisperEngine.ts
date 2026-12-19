import {
  CaptionSegment,
  CaptionWord,
  groupWordsIntoSegments,
} from '@/captions';

export type WhisperModelId =
  | 'Xenova/whisper-tiny'
  | 'Xenova/whisper-base'
  | 'Xenova/whisper-small';

export interface WhisperProgressEvent {
  status: string;
  progress: number;
  file?: string;
}

export interface WhisperTranscribeOptions {
  modelId: WhisperModelId;
  /** ISO language code (e.g. 'en', 'es', 'fr', 'ja', 'hi') or 'auto'. */
  language: string;
  onProgress?: (ev: WhisperProgressEvent) => void;
}

interface AsrPipelineResult {
  text?: string;
  chunks?: { text: string; timestamp: [number, number | null] }[];
}

type AsrRunner = (
  audio: Float32Array,
  options: Record<string, unknown>,
) => Promise<AsrPipelineResult>;

const pipelineCache = new Map<string, AsrRunner>();

/**
 * Resamples mono/stereo PCM audio to 16 kHz mono Float32Array required by Whisper.
 */
export function resampleTo16kMono(
  channels: readonly Float32Array[],
  sourceSampleRate: number,
): Float32Array {
  const targetRate = 16_000;
  const srcLen = channels[0]?.length ?? 0;
  if (srcLen === 0 || sourceSampleRate <= 0) return new Float32Array(0);

  // Mix down to mono first
  const mono = new Float32Array(srcLen);
  const numCh = channels.length;
  for (let i = 0; i < srcLen; i++) {
    let sum = 0;
    for (let ch = 0; ch < numCh; ch++) {
      sum += channels[ch][i] ?? 0;
    }
    mono[i] = sum / numCh;
  }

  if (Math.round(sourceSampleRate) === targetRate) {
    return mono;
  }

  const ratio = sourceSampleRate / targetRate;
  const outLen = Math.max(1, Math.floor(srcLen / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const frac = pos - i0;
    out[i] = mono[i0] + (mono[i1] - mono[i0]) * frac;
  }
  return out;
}

function hasWebGpuSupport(): boolean {
  return typeof navigator !== 'undefined' && 'gpu' in navigator;
}

/**
 * Runs on-device Whisper ASR via lazy-loaded @huggingface/transformers (Apache-2.0).
 * Uses WebGPU when available, falling back cleanly to WASM, and caches downloaded
 * weights in browser Cache Storage for offline use.
 */
export async function transcribeAudioWithWhisper(
  audioBuffer: AudioBuffer,
  timelineOffsetSec: number,
  options: WhisperTranscribeOptions,
): Promise<CaptionSegment[]> {
  const { modelId, language, onProgress } = options;

  onProgress?.({ status: 'Preparing 16 kHz audio…', progress: 0.05 });
  const channels: Float32Array[] = [];
  for (let ch = 0; ch < audioBuffer.numberOfChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }
  const pcm16k = resampleTo16kMono(channels, audioBuffer.sampleRate);

  let transcriber = pipelineCache.get(modelId);
  if (!transcriber) {
    onProgress?.({ status: `Loading ${modelId} (cached offline after first download)…`, progress: 0.1 });
    const transformers = await import('@huggingface/transformers');
    if (transformers.env) {
      transformers.env.useBrowserCache = true;
      transformers.env.allowLocalModels = false;
    }

    const device = hasWebGpuSupport() ? 'webgpu' : 'wasm';
    try {
      transcriber = (await transformers.pipeline('automatic-speech-recognition', modelId, {
        device,
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          onProgress?.({
            status: info.status ?? 'Downloading model…',
            progress: typeof info.progress === 'number' ? Math.min(0.85, info.progress / 100) : 0.3,
            file: info.file,
          });
        },
      })) as unknown as AsrRunner;
    } catch {
      // Fallback strictly to WASM if WebGPU shader/adapter initialization fails
      transcriber = (await transformers.pipeline('automatic-speech-recognition', modelId, {
        device: 'wasm',
      })) as unknown as AsrRunner;
    }
    pipelineCache.set(modelId, transcriber);
  }

  onProgress?.({ status: 'Transcribing speech on device…', progress: 0.88 });
  const result = await transcriber(pcm16k, {
    chunk_length_s: 30,
    stride_length_s: 5,
    return_timestamps: 'word',
    ...(language !== 'auto' ? { language } : {}),
  });

  onProgress?.({ status: 'Formatting word timestamps…', progress: 0.98 });

  const words: CaptionWord[] = [];
  if (Array.isArray(result.chunks) && result.chunks.length > 0) {
    for (const chunk of result.chunks) {
      const cleaned = chunk.text.trim();
      if (!cleaned) continue;
      const start = timelineOffsetSec + (chunk.timestamp?.[0] ?? 0);
      const end = timelineOffsetSec + (chunk.timestamp?.[1] ?? (chunk.timestamp?.[0] ?? 0) + 0.35);
      words.push({
        word: cleaned,
        start: Number(start.toFixed(3)),
        end: Number(Math.max(start + 0.08, end).toFixed(3)),
      });
    }
  }

  onProgress?.({ status: 'Done', progress: 1 });

  if (words.length === 0 && result.text?.trim()) {
    return [
      {
        id: 'cap_full',
        start: timelineOffsetSec,
        end: timelineOffsetSec + Math.max(1, audioBuffer.duration),
        text: result.text.trim(),
        words: [],
      },
    ];
  }

  return groupWordsIntoSegments(words);
}
