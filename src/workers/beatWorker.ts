import { BeatDetectionOptions, detectBeatsFromPcm } from '@/audio/beatDetector';

interface BeatWorkerMessage {
  samples: Float32Array;
  sampleRate: number;
  options?: BeatDetectionOptions;
}

self.onmessage = (event: MessageEvent<BeatWorkerMessage>) => {
  const { samples, sampleRate, options } = event.data;
  const result = detectBeatsFromPcm(samples, sampleRate, options);
  self.postMessage(result);
};
