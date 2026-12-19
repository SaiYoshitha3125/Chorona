import { describe, expect, it } from 'vitest';
import {
  createCaptionClipsFromSegments,
  extractCaptionSegmentsFromProject,
  groupWordsIntoSegments,
  parseSrt,
  parseVtt,
  serializeSrt,
  serializeVtt,
} from '@/captions';
import { createDefaultProject, createTrack } from '@/model';

const SAMPLE_SRT = `1
00:00:00,500 --> 00:00:02,250
Welcome to Chorona editor.

2
00:00:02,500 --> 00:00:05,000
Local first and completely free!
`;

describe('SRT/VTT Subtitles & Animated Caption Clips', () => {
  it('parses and serializes SRT and VTT losslessly with estimated word timings', () => {
    const parsed = parseSrt(SAMPLE_SRT);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].start).toBeCloseTo(0.5, 3);
    expect(parsed[0].end).toBeCloseTo(2.25, 3);
    expect(parsed[0].words).toHaveLength(4);

    const vtt = serializeVtt(parsed);
    expect(vtt.startsWith('WEBVTT')).toBe(true);

    const reparsedFromVtt = parseVtt(vtt);
    expect(reparsedFromVtt).toHaveLength(2);
    expect(reparsedFromVtt[1].text).toBe('Local first and completely free!');

    const srtAgain = serializeSrt(reparsedFromVtt);
    expect(srtAgain).toContain('00:00:00,500 --> 00:00:02,250');
  });

  it('groups Whisper word timestamps into readable cues and round-trips through Project clips', () => {
    const words = [
      { word: 'Hello', start: 0.0, end: 0.3 },
      { word: 'world.', start: 0.3, end: 0.7 },
      { word: 'Edit', start: 1.0, end: 1.3 },
      { word: 'video', start: 1.3, end: 1.6 },
      { word: 'locally', start: 1.6, end: 2.0 },
    ];
    const grouped = groupWordsIntoSegments(words, 4, 3.0);
    expect(grouped).toHaveLength(2);
    expect(grouped[0].text).toBe('Hello world.');

    const project = createDefaultProject('Captions');
    const textTrack = createTrack('text', 2, { id: 'trk_cap', name: 'Captions' });
    textTrack.clips = createCaptionClipsFromSegments(grouped, textTrack.id, 'karaoke', '#22d3ee');
    project.tracks.push(textTrack);

    const extracted = extractCaptionSegmentsFromProject(project);
    expect(extracted).toHaveLength(2);
    expect(extracted[1].text).toBe('Edit video locally');
    expect(extracted[1].words).toHaveLength(3);
  });
});
