import { describe, expect, it } from 'vitest';
import {
  computeFitScale,
  computeWaveformPeaksFromChannel,
  detectMediaKind,
} from '@/media';

describe('Media Importer Utilities', () => {
  it('detects video, audio, and image files by MIME type or extension', () => {
    expect(detectMediaKind({ name: 'clip.mp4', type: 'video/mp4' })).toBe('video');
    expect(detectMediaKind({ name: 'song.mp3', type: 'audio/mpeg' })).toBe('audio');
    expect(detectMediaKind({ name: 'photo.png', type: 'image/png' })).toBe('image');
    expect(detectMediaKind({ name: 'archive.mov', type: '' })).toBe('video');
    expect(detectMediaKind({ name: 'voice.wav', type: '' })).toBe('audio');
    expect(detectMediaKind({ name: 'poster.webp', type: '' })).toBe('image');
    expect(detectMediaKind({ name: 'notes.txt', type: 'text/plain' })).toBeNull();
  });

  it('computes aspect-preserving fit-contain scale across resolutions', () => {
    // 4K video in 720p canvas -> 1/3 scale
    expect(computeFitScale(3840, 2160, 1280, 720)).toBeCloseTo(1 / 3, 5);
    // Portrait 1080x1920 inside 1280x720 landscape -> height limited
    expect(computeFitScale(1080, 1920, 1280, 720)).toBeCloseTo(720 / 1920, 5);
    // Square 1080x1080 inside 1080x1920 -> width limited (1.0)
    expect(computeFitScale(1080, 1080, 1080, 1920)).toBeCloseTo(1, 5);
  });

  it('extracts deterministic normalized waveform peaks from PCM audio data', () => {
    const samples = new Float32Array(400);
    // First quarter silent, second quarter 0.25, third quarter 0.5, fourth quarter 1.0
    samples.fill(0, 0, 100);
    samples.fill(0.25, 100, 200);
    samples.fill(-0.5, 200, 300);
    samples.fill(1.0, 300, 400);

    const peaks = computeWaveformPeaksFromChannel(samples, 4);
    expect(peaks).toEqual([0, 0.25, 0.5, 1]);

    // Silent buffer returns zeros without NaN
    const silent = computeWaveformPeaksFromChannel(new Float32Array(64), 4);
    expect(silent).toEqual([0, 0, 0, 0]);
  });
});
