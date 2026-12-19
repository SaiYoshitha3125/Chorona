import { fftRadix2 } from './dsp';

export interface BeatDetectionResult {
  /** Detected beat/onset timestamps in seconds (relative to start of audio buffer). */
  beats: number[];
  /** Estimated tempo in beats per minute (0 if too few beats). */
  bpm: number;
}

export interface BeatDetectionOptions {
  /** Sensitivity multiplier over local adaptive mean (lower = more beats, default 1.45). */
  sensitivity?: number;
  /** Minimum seconds between consecutive beats (default 0.25s = max 240 BPM). */
  minIntervalSec?: number;
}

/**
 * Spectral-flux onset detection using Hann-windowed STFT + adaptive moving threshold.
 * Pure & deterministic — runs in src/workers/beatWorker.ts off the main thread.
 */
export function detectBeatsFromPcm(
  samples: Float32Array,
  sampleRate: number,
  options: BeatDetectionOptions = {},
): BeatDetectionResult {
  const sensitivity = options.sensitivity ?? 1.45;
  const minIntervalSec = options.minIntervalSec ?? 0.25;
  const fftSize = 1024;
  const hop = 512;

  if (samples.length < fftSize || sampleRate <= 0) {
    return { beats: [], bpm: 0 };
  }

  const bins = (fftSize >> 1) + 1;
  const win = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
  }

  const frameCount = Math.floor((samples.length - fftSize) / hop) + 1;
  const flux = new Float32Array(frameCount);
  const prevMag = new Float32Array(bins);
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);

  for (let f = 0; f < frameCount; f++) {
    const start = f * hop;
    im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      re[i] = samples[start + i] * win[i];
    }
    fftRadix2(re, im, false);

    let sumFlux = 0;
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      const diff = mag - prevMag[k];
      if (diff > 0) sumFlux += diff;
      prevMag[k] = mag;
    }
    flux[f] = f === 0 ? 0 : sumFlux;
  }

  // Adaptive local threshold (moving average + sensitivity multiplier)
  const halfWin = 8;
  const beats: number[] = [];
  const minFramesGap = Math.max(1, Math.round((minIntervalSec * sampleRate) / hop));
  let lastPeakFrame = -minFramesGap;

  // Global energy floor so silent passages never produce false beats
  let maxFlux = 0;
  for (let f = 0; f < frameCount; f++) {
    if (flux[f] > maxFlux) maxFlux = flux[f];
  }
  const globalFloor = maxFlux * 0.14;
  if (maxFlux <= 1e-5) {
    return { beats: [], bpm: 0 };
  }

  for (let f = 1; f < frameCount - 1; f++) {
    const val = flux[f];
    if (val < globalFloor || val < flux[f - 1] || val < flux[f + 1]) {
      continue;
    }
    if (f - lastPeakFrame < minFramesGap) {
      continue;
    }

    const lo = Math.max(0, f - halfWin);
    const hi = Math.min(frameCount - 1, f + halfWin);
    let mean = 0;
    for (let j = lo; j <= hi; j++) mean += flux[j];
    mean /= hi - lo + 1;

    if (val > mean * sensitivity) {
      lastPeakFrame = f;
      const timeSec = Number(((f * hop) / sampleRate).toFixed(3));
      beats.push(timeSec);
    }
  }

  // Estimate BPM from median inter-onset interval
  let bpm = 0;
  if (beats.length >= 2) {
    const intervals: number[] = [];
    for (let i = 1; i < beats.length; i++) {
      const dt = beats[i] - beats[i - 1];
      if (dt >= 0.25 && dt <= 2.0) {
        intervals.push(dt);
      }
    }
    if (intervals.length > 0) {
      intervals.sort((a, b) => a - b);
      const median = intervals[Math.floor(intervals.length / 2)];
      bpm = Math.round(60 / median);
    }
  }

  return { beats, bpm };
}

/**
 * Runs spectral-flux beat detection in a dedicated Web Worker off the main thread,
 * falling back to synchronous execution when Web Workers are unavailable.
 */
export async function detectBeatsInWorker(
  samples: Float32Array,
  sampleRate: number,
  options: BeatDetectionOptions = {},
): Promise<BeatDetectionResult> {
  if (typeof Worker === 'undefined') {
    return detectBeatsFromPcm(samples, sampleRate, options);
  }

  return new Promise<BeatDetectionResult>((resolve) => {
    try {
      const worker = new Worker(new URL('../workers/beatWorker.ts', import.meta.url), {
        type: 'module',
      });
      const copy = new Float32Array(samples);
      worker.onmessage = (ev: MessageEvent<BeatDetectionResult>) => {
        worker.terminate();
        resolve(ev.data);
      };
      worker.onerror = () => {
        worker.terminate();
        resolve(detectBeatsFromPcm(samples, sampleRate, options));
      };
      worker.postMessage({ samples: copy, sampleRate, options }, [copy.buffer]);
    } catch {
      resolve(detectBeatsFromPcm(samples, sampleRate, options));
    }
  });
}
