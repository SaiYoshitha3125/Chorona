import { describe, expect, it } from 'vitest';
import {
  createClip,
  createDefaultProject,
  createDefaultTextPayload,
  createPhase0DemoProject,
  createTrack,
} from '@/model';
import {
  AddClipCommand,
  AddMediaAssetCommand,
  AddTrackCommand,
  BatchCommand,
  CommandHistory,
  CreateCompoundClipCommand,
  DuplicateClipCommand,
  MoveClipCommand,
  RemoveClipCommand,
  RemoveKeyframeCommand,
  RemoveMediaAssetCommand,
  RemoveTrackCommand,
  RenameProjectCommand,
  ReorderTracksCommand,
  RippleDeleteClipCommand,
  SplitClipCommand,
  TrimClipCommand,
  UpdateClipCommand,
  UpsertKeyframeCommand,
} from '@/commands';
import { useEditorStore } from '@/store/useEditorStore';

describe('CommandHistory & Project Commands', () => {
  it('supports unlimited undo/redo and clears redo stack on new edits', () => {
    const history = new CommandHistory();
    let project = createDefaultProject('Init');

    for (let i = 1; i <= 120; i++) {
      project = history.execute(project, new RenameProjectCommand(`Rev ${i}`));
    }
    expect(project.name).toBe('Rev 120');
    expect(history.undoCount).toBe(120);

    for (let i = 0; i < 60; i++) {
      project = history.undo(project).project;
    }
    expect(project.name).toBe('Rev 60');
    expect(history.redoCount).toBe(60);

    // Execute new command -> redo stack must clear
    project = history.execute(project, new RenameProjectCommand('Branched'));
    expect(project.name).toBe('Branched');
    expect(history.redoCount).toBe(0);
    expect(history.canRedo()).toBe(false);

    // Undo back to Rev 60, then redo to Branched
    project = history.undo(project).project;
    expect(project.name).toBe('Rev 60');
    project = history.redo(project).project;
    expect(project.name).toBe('Branched');
  });

  it('coalesces sequential mergeable commands within mergeWindowMs', () => {
    const history = new CommandHistory({ mergeWindowMs: 500 });
    let project = createPhase0DemoProject();
    const clipId = 'clp_title_main';

    const t0 = 1_000;
    project = history.execute(
      project,
      new UpdateClipCommand(
        clipId,
        (c) => ({ ...c, transform: { ...c.transform, x: 0.1 } }),
        { mergeKey: 'drag-x', timestamp: t0 },
      ),
    );
    project = history.execute(
      project,
      new UpdateClipCommand(
        clipId,
        (c) => ({ ...c, transform: { ...c.transform, x: 0.25 } }),
        { mergeKey: 'drag-x', timestamp: t0 + 120 },
      ),
    );

    // Merged into a single undo entry
    expect(history.undoCount).toBe(1);
    const titleTrack = project.tracks.find((t) => t.id === 'trk_titles')!;
    expect(titleTrack.clips.find((c) => c.id === clipId)!.transform.x).toBe(0.25);

    // Single undo restores the ORIGINAL x (0), not 0.1
    project = history.undo(project).project;
    const restoredTrack = project.tracks.find((t) => t.id === 'trk_titles')!;
    expect(restoredTrack.clips.find((c) => c.id === clipId)!.transform.x).toBe(0);
  });

  it('handles Add/Remove/Reorder tracks and Move/Remove clips with exact undo', () => {
    const history = new CommandHistory();
    let project = createDefaultProject('Tracks');
    const textTrack = createTrack('text', 2, { id: 'trk_text_custom', name: 'Titles' });

    project = history.execute(project, new AddTrackCommand(textTrack));
    expect(project.tracks.map((t) => t.id)).toEqual([
      'trk_video_1',
      'trk_audio_1',
      'trk_text_custom',
    ]);

    project = history.execute(
      project,
      new ReorderTracksCommand(['trk_text_custom', 'trk_video_1', 'trk_audio_1']),
    );
    expect(project.tracks[0].id).toBe('trk_text_custom');
    expect(project.tracks[0].order).toBe(0);

    const clip = createClip({
      id: 'clp_hello',
      trackId: 'trk_text_custom',
      type: 'text',
      name: 'Hello',
      source: { kind: 'text', text: createDefaultTextPayload({ text: 'Hello' }) },
      timelineStart: 1,
      duration: 3,
    });
    project = history.execute(project, new AddClipCommand(clip));
    project = history.execute(project, new MoveClipCommand('clp_hello', 'trk_video_1', 4.5));

    const videoTrack = project.tracks.find((t) => t.id === 'trk_video_1')!;
    expect(videoTrack.clips).toHaveLength(1);
    expect(videoTrack.clips[0].timelineStart).toBe(4.5);

    // Undo move -> returns to trk_text_custom @ 1s
    project = history.undo(project).project;
    expect(project.tracks.find((t) => t.id === 'trk_text_custom')!.clips[0].timelineStart).toBe(1);

    // Remove clip and remove track, then undo both
    project = history.execute(project, new RemoveClipCommand('clp_hello'));
    project = history.execute(project, new RemoveTrackCommand('trk_text_custom'));
    expect(project.tracks.find((t) => t.id === 'trk_text_custom')).toBeUndefined();

    project = history.undo(project).project;
    project = history.undo(project).project;
    expect(project.tracks.find((t) => t.id === 'trk_text_custom')!.clips[0].id).toBe('clp_hello');
  });

  it('splits a clip with keyframe retiming and restores identically on undo', () => {
    const history = new CommandHistory();
    let project = createPhase0DemoProject();
    const originalTitle = project.tracks
      .find((t) => t.id === 'trk_titles')!
      .clips.find((c) => c.id === 'clp_title_main')!;

    project = history.execute(project, new SplitClipCommand('clp_title_main', 2.0, 'clp_title_part2'));
    const clips = project.tracks.find((t) => t.id === 'trk_titles')!.clips;
    const left = clips.find((c) => c.id === 'clp_title_main')!;
    const right = clips.find((c) => c.id === 'clp_title_part2')!;

    expect(left.duration).toBeCloseTo(2.0, 5);
    expect(right.timelineStart).toBeCloseTo(2.0, 5);
    expect(right.duration).toBeCloseTo(6.0, 5);
    // Original opacity keyframe at t=7.25 becomes t=5.25 on right clip
    expect(right.keyframes['transform.opacity'].some((k) => Math.abs(k.time - 5.25) < 1e-4)).toBe(
      true,
    );

    // Undo restores the exact original clip and removes right part
    project = history.undo(project).project;
    const restoredClips = project.tracks.find((t) => t.id === 'trk_titles')!.clips;
    expect(restoredClips.find((c) => c.id === 'clp_title_part2')).toBeUndefined();
    expect(restoredClips.find((c) => c.id === 'clp_title_main')).toEqual(originalTitle);
  });

  it('creates and undoes compound clips and batch transactions atomically', () => {
    const history = new CommandHistory();
    let project = createPhase0DemoProject();

    project = history.execute(
      project,
      new CreateCompoundClipCommand(
        ['clp_card_left', 'clp_card_right'],
        'trk_bg_cards',
        'Card Duo',
        { compoundId: 'cmp_duo', instanceClipId: 'clp_duo' },
      ),
    );
    expect(project.compoundClips.cmp_duo).toBeDefined();
    expect(project.tracks.find((t) => t.id === 'trk_bg_cards')!.clips).toHaveLength(1);

    project = history.undo(project).project;
    expect(project.compoundClips.cmp_duo).toBeUndefined();
    expect(project.tracks.find((t) => t.id === 'trk_bg_cards')!.clips).toHaveLength(2);

    // Batch command
    const batch = new BatchCommand('Rename + Add Track', [
      new RenameProjectCommand('Batch Name'),
      new AddTrackCommand(createTrack('effect', 3, { id: 'trk_fx_batch' })),
    ]);
    project = history.execute(project, batch);
    expect(project.name).toBe('Batch Name');
    expect(project.tracks.some((t) => t.id === 'trk_fx_batch')).toBe(true);

    project = history.undo(project).project;
    expect(project.name).toBe('Phase 0 — Engine Verification');
    expect(project.tracks.some((t) => t.id === 'trk_fx_batch')).toBe(false);
  });

  it('integrates with Zustand useEditorStore', () => {
    useEditorStore.getState().resetToDemo();
    expect(useEditorStore.getState().canUndo()).toBe(false);

    useEditorStore.getState().dispatch(new RenameProjectCommand('Store Cut'));
    expect(useEditorStore.getState().project.name).toBe('Store Cut');
    expect(useEditorStore.getState().canUndo()).toBe(true);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().project.name).toBe('Phase 0 — Engine Verification');
    expect(useEditorStore.getState().canRedo()).toBe(true);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().project.name).toBe('Store Cut');
  });
});

describe('Phase 1 Commands (Trim, Ripple, Duplicate, MediaAssets)', () => {
  it('trims clip left/right with keyframe retiming, ripple shift, merge coalescing, and exact undo', () => {
    const history = new CommandHistory({ mergeWindowMs: 500 });
    let project = createDefaultProject('Trim Test');
    const track = project.tracks[0];

    const clipA = createClip({
      id: 'clp_a',
      trackId: track.id,
      type: 'text',
      name: 'Clip A',
      source: { kind: 'text', text: createDefaultTextPayload({ text: 'A' }) },
      timelineStart: 1,
      duration: 4,
      keyframes: {
        'transform.opacity': [{ id: 'kf1', time: 2.0, value: 0.5, easing: 'linear' }],
      },
    });
    const clipB = createClip({
      id: 'clp_b',
      trackId: track.id,
      type: 'text',
      name: 'Clip B',
      source: { kind: 'text', text: createDefaultTextPayload({ text: 'B' }) },
      timelineStart: 5,
      duration: 3,
    });

    project = history.execute(project, new AddClipCommand(clipA));
    project = history.execute(project, new AddClipCommand(clipB));

    // Left trim +1s shifts timelineStart -> 2, duration -> 3, keyframe time 2.0 -> 1.0
    project = history.execute(
      project,
      new TrimClipCommand('clp_a', { edge: 'left', deltaSeconds: 1.0 }),
    );
    let updatedA = project.tracks[0].clips.find((c) => c.id === 'clp_a')!;
    expect(updatedA.timelineStart).toBeCloseTo(2, 5);
    expect(updatedA.duration).toBeCloseTo(3, 5);
    expect(updatedA.keyframes['transform.opacity'][0].time).toBeCloseTo(1.0, 5);

    // Right ripple trim -1s shrinks Clip A to 2s and pulls Clip B from 5s -> 4s
    const t0 = 5000;
    project = history.execute(
      project,
      new TrimClipCommand('clp_a', {
        edge: 'right',
        deltaSeconds: -0.5,
        ripple: true,
        mergeKey: 'trim-r',
        timestamp: t0,
      }),
    );
    project = history.execute(
      project,
      new TrimClipCommand('clp_a', {
        edge: 'right',
        deltaSeconds: -0.5,
        ripple: true,
        mergeKey: 'trim-r',
        timestamp: t0 + 100,
      }),
    );

    updatedA = project.tracks[0].clips.find((c) => c.id === 'clp_a')!;
    const updatedB = project.tracks[0].clips.find((c) => c.id === 'clp_b')!;
    expect(updatedA.duration).toBeCloseTo(2, 5);
    expect(updatedB.timelineStart).toBeCloseTo(4, 5);

    // Single undo reverts BOTH coalesced right-trim steps and restores Clip B to 5s
    project = history.undo(project).project;
    expect(project.tracks[0].clips.find((c) => c.id === 'clp_a')!.duration).toBeCloseTo(3, 5);
    expect(project.tracks[0].clips.find((c) => c.id === 'clp_b')!.timelineStart).toBeCloseTo(5, 5);
  });

  it('duplicates clips and performs ripple delete with exact undo', () => {
    const history = new CommandHistory();
    let project = createDefaultProject('Dup & Ripple');
    const track = project.tracks[0];

    const clipA = createClip({
      id: 'clp_1',
      trackId: track.id,
      type: 'text',
      name: 'First',
      source: { kind: 'text', text: createDefaultTextPayload({ text: '1' }) },
      timelineStart: 0,
      duration: 3,
    });
    project = history.execute(project, new AddClipCommand(clipA));

    const dup = new DuplicateClipCommand('clp_1', 'clp_2');
    project = history.execute(project, dup);
    expect(project.tracks[0].clips).toHaveLength(2);
    expect(project.tracks[0].clips[1].timelineStart).toBe(3);

    // Ripple delete first clip -> second clip slides to 0s
    project = history.execute(project, new RippleDeleteClipCommand('clp_1'));
    expect(project.tracks[0].clips).toHaveLength(1);
    expect(project.tracks[0].clips[0].id).toBe('clp_2');
    expect(project.tracks[0].clips[0].timelineStart).toBe(0);

    // Undo restores both clips in original positions
    project = history.undo(project).project;
    expect(project.tracks[0].clips).toHaveLength(2);
    expect(project.tracks[0].clips[1].timelineStart).toBe(3);
  });

  it('adds and removes MediaAssets along with dependent clips atomically', () => {
    const history = new CommandHistory();
    let project = createDefaultProject('Assets');
    const asset = {
      id: 'med_1',
      name: 'photo.png',
      kind: 'image' as const,
      mimeType: 'image/png',
      sizeBytes: 256,
      duration: 5,
      width: 640,
      height: 360,
      hasAudio: false,
      sourceRef: 'idb://media/med_1',
      createdAt: '2026-12-09T00:00:00.000Z',
    };

    project = history.execute(project, new AddMediaAssetCommand(asset));
    expect(project.mediaAssets.med_1).toBeDefined();

    const clip = createClip({
      id: 'clp_img_1',
      trackId: project.tracks[0].id,
      type: 'image',
      name: 'photo.png',
      source: { kind: 'media', assetId: 'med_1' },
    });
    project = history.execute(project, new AddClipCommand(clip));

    project = history.execute(project, new RemoveMediaAssetCommand('med_1'));
    expect(project.mediaAssets.med_1).toBeUndefined();
    expect(project.tracks[0].clips).toHaveLength(0);

    project = history.undo(project).project;
    expect(project.mediaAssets.med_1).toEqual(asset);
    expect(project.tracks[0].clips).toHaveLength(1);
  });
});

describe('Phase 2 Keyframe Commands', () => {
  it('upserts, updates within epsilon, and removes keyframes with exact undo', () => {
    const history = new CommandHistory();
    let project = createPhase0DemoProject();

    project = history.execute(
      project,
      new UpsertKeyframeCommand('clp_subtitle', 'transform.rotation', {
        id: 'kf_r0',
        time: 1.0,
        value: 45,
        easing: 'bezier',
        bezier: [0.2, 0.8, 0.2, 1],
      }),
    );

    const getSub = () =>
      project.tracks
        .find((t) => t.id === 'trk_titles')!
        .clips.find((c) => c.id === 'clp_subtitle')!;

    expect(getSub().keyframes['transform.rotation']).toHaveLength(1);
    expect(getSub().keyframes['transform.rotation'][0].value).toBe(45);

    // Updating at nearly the same timestamp updates in place
    project = history.execute(
      project,
      new UpsertKeyframeCommand('clp_subtitle', 'transform.rotation', {
        time: 1.01,
        value: 90,
        easing: 'linear',
      }),
    );
    expect(getSub().keyframes['transform.rotation']).toHaveLength(1);
    expect(getSub().keyframes['transform.rotation'][0].value).toBe(90);

    // Remove and undo
    project = history.execute(
      project,
      new RemoveKeyframeCommand('clp_subtitle', 'transform.rotation', 'kf_r0'),
    );
    expect(getSub().keyframes['transform.rotation']).toBeUndefined();

    project = history.undo(project).project;
    expect(getSub().keyframes['transform.rotation']).toHaveLength(1);
    expect(getSub().keyframes['transform.rotation'][0].value).toBe(90);
  });
});
