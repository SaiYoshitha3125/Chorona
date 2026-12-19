import { describe, expect, it } from 'vitest';
import { createClip, createDefaultProject } from '@/model';
import { collectScheduledAudioClips } from '@/audio';

describe('Audio Mixer Scheduler', () => {
  it('collects audible media clips, combines track/clip gain, and skips muted tracks or clips', () => {
    const project = createDefaultProject('Audio Mix');
    project.mediaAssets = {
      med_song: {
        id: 'med_song',
        name: 'song.wav',
        kind: 'audio',
        mimeType: 'audio/wav',
        sizeBytes: 1024,
        duration: 10,
        hasAudio: true,
        sourceRef: 'idb://media/med_song',
        createdAt: '2026-12-09T00:00:00.000Z',
      },
      med_photo: {
        id: 'med_photo',
        name: 'photo.png',
        kind: 'image',
        mimeType: 'image/png',
        sizeBytes: 512,
        duration: 5,
        hasAudio: false,
        sourceRef: 'idb://media/med_photo',
        createdAt: '2026-12-09T00:00:00.000Z',
      },
    };

    const audioTrack = project.tracks.find((t) => t.type === 'audio')!;
    audioTrack.volume = 0.8;
    audioTrack.clips = [
      createClip({
        id: 'clp_audible',
        trackId: audioTrack.id,
        type: 'audio',
        name: 'Song A',
        source: { kind: 'media', assetId: 'med_song' },
        timelineStart: 1.5,
        inPoint: 2,
        outPoint: 6,
        duration: 4,
        volume: { gain: 0.5, muted: false, fadeIn: 0.5, fadeOut: 1.0 },
      }),
      createClip({
        id: 'clp_muted',
        trackId: audioTrack.id,
        type: 'audio',
        name: 'Muted Song',
        source: { kind: 'media', assetId: 'med_song' },
        timelineStart: 6,
        duration: 3,
        volume: { gain: 1, muted: true, fadeIn: 0, fadeOut: 0 },
      }),
    ];

    const videoTrack = project.tracks.find((t) => t.type === 'video')!;
    videoTrack.clips = [
      createClip({
        id: 'clp_img',
        trackId: videoTrack.id,
        type: 'image',
        name: 'Still',
        source: { kind: 'media', assetId: 'med_photo' },
        timelineStart: 0,
        duration: 5,
      }),
    ];

    const scheduled = collectScheduledAudioClips(project);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({
      clipId: 'clp_audible',
      assetId: 'med_song',
      timelineStart: 1.5,
      inPoint: 2,
      duration: 4,
      fadeIn: 0.5,
      fadeOut: 1.0,
    });
    expect(scheduled[0].gain).toBeCloseTo(0.4, 5); // 0.8 * 0.5

    // Muting the whole track removes all scheduled audio clips
    audioTrack.muted = true;
    expect(collectScheduledAudioClips(project)).toHaveLength(0);
  });
});
