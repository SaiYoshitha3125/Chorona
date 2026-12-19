import { describe, expect, it } from 'vitest';
import {
  buildProjectFromScript,
  cosineSimilarity,
  parseScriptToScenes,
  searchMediaSmart,
  translateCaptions,
} from '@/ai';
import {
  buildExciseRangesCommand,
  detectFillerWordRanges,
  detectSilentRanges,
} from '@/captions';
import { CommandHistory } from '@/commands';
import { MediaAsset, createClip, createDefaultProject, validateProject } from '@/model';

describe('Phase 4 AI Workflows (Script-to-Video, Translation, Smart Search, Transcript Editing)', () => {
  it('parses a script into scenes and builds a valid multi-track Chorona Project', async () => {
    const script =
      'Sunrise over the mountain ridge.\nFresh coffee in the quiet cabin.\nTime to begin the adventure!';
    const scenes = parseScriptToScenes(script);
    expect(scenes).toHaveLength(3);
    expect(scenes[0].keywords).toContain('sunrise');

    const proj = await buildProjectFromScript(script, {
      aspectRatio: '9:16',
      includeMusic: true,
      includeTts: true,
    });
    expect(validateProject(proj).valid).toBe(true);
    expect(proj.canvas.aspectRatio).toBe('9:16');
    expect(proj.tracks.find((t) => t.name === 'Script Visuals')!.clips).toHaveLength(3);
    expect(proj.tracks.find((t) => t.name === 'Script Captions')!.clips).toHaveLength(3);
    expect(proj.tracks.find((t) => t.name === 'Narration TTS')!.clips).toHaveLength(3);
    expect(proj.tracks.find((t) => t.name === 'Background Music')!.clips).toHaveLength(1);
  });

  it('translates captions cleanly and ranks assets accurately with Smart Search', async () => {
    const translated = await translateCaptions(
      [
        {
          id: 'c1',
          start: 0,
          end: 2,
          text: 'Hello world',
          words: [
            { word: 'Hello', start: 0, end: 1 },
            { word: 'world', start: 1, end: 2 },
          ],
        },
      ],
      'en-es',
      { useOnDeviceModel: false },
    );
    expect(translated.segments).toHaveLength(1);
    expect(translated.segments[0].text).toContain('[ES]');

    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5);

    const assets: MediaAsset[] = [
      {
        id: 'a1',
        name: 'beach-sunset-photo.png',
        kind: 'image',
        mimeType: 'image/png',
        sizeBytes: 500,
        duration: 5,
        width: 1920,
        height: 1080,
        hasAudio: false,
        sourceRef: 'idb://media/a1',
        createdAt: '2026-12-09T00:00:00.000Z',
      },
      {
        id: 'a2',
        name: 'podcast-interview.wav',
        kind: 'audio',
        mimeType: 'audio/wav',
        sizeBytes: 500,
        duration: 40,
        hasAudio: true,
        sourceRef: 'idb://media/a2',
        createdAt: '2026-12-09T00:00:00.000Z',
      },
    ];

    const matches = await searchMediaSmart('sunset beach photo', assets);
    expect(matches[0].assetId).toBe('a1');
    expect(matches[0].score).toBeGreaterThan(0.4);
  });

  it('detects filler words & silent PCM gaps and excises them atomically with undo', () => {
    const fillers = detectFillerWordRanges([
      {
        id: 'c1',
        start: 0,
        end: 3,
        text: 'So um hello like world',
        words: [
          { word: 'So', start: 0, end: 0.4 },
          { word: 'um', start: 0.4, end: 0.8 },
          { word: 'hello', start: 0.8, end: 1.4 },
          { word: 'like', start: 1.4, end: 1.8 },
          { word: 'world', start: 1.8, end: 2.5 },
        ],
      },
    ]);
    expect(fillers).toHaveLength(2);
    expect(fillers[0].reason).toContain('um');

    // 3s buffer at 8kHz: loud 0..1s, silent 1..2s, loud 2..3s
    const sr = 8000;
    const pcm = new Float32Array(sr * 3);
    for (let i = 0; i < sr; i++) pcm[i] = Math.sin(i * 0.2) * 0.6;
    for (let i = sr * 2; i < sr * 3; i++) pcm[i] = Math.sin(i * 0.2) * 0.6;

    const silences = detectSilentRanges(pcm, sr, { thresholdDb: -35, minSilenceSec: 0.5 });
    expect(silences).toHaveLength(1);
    expect(silences[0].start).toBeCloseTo(1.0, 1);
    expect(silences[0].end).toBeCloseTo(2.0, 1);

    // Excise silence from a 3s audio clip -> total remaining duration shrinks to ~2s and undoes cleanly
    let project = createDefaultProject('Podcast');
    const audioTrack = project.tracks.find((t) => t.type === 'audio')!;
    audioTrack.clips.push(
      createClip({
        id: 'clp_pod',
        trackId: audioTrack.id,
        type: 'audio',
        name: 'Host Mic',
        source: { kind: 'media', assetId: 'med_pod' },
        timelineStart: 0,
        inPoint: 0,
        outPoint: 3,
        duration: 3,
      }),
    );

    const history = new CommandHistory();
    const cmd = buildExciseRangesCommand(project, silences, 'Cut silence')!;
    project = history.execute(project, cmd);
    const totalAfter = project.tracks
      .find((t) => t.type === 'audio')!
      .clips.reduce((acc, c) => acc + c.duration, 0);
    expect(totalAfter).toBeCloseTo(2.0, 1);

    project = history.undo(project).project;
    expect(project.tracks.find((t) => t.type === 'audio')!.clips).toHaveLength(1);
    expect(project.tracks.find((t) => t.type === 'audio')!.clips[0].duration).toBe(3);
  });
});
