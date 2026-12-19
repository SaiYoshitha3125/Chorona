import {
  CanvasSettings,
  Clip,
  CompoundClipDefinition,
  KeyframeMap,
  MediaAsset,
  Project,
  TimelineMarker,
  Track,
  createClip,
  createId,
  mapClipTimeToSourceTime,
} from '@/model';
import { Command } from './types';

function clone<T>(value: T): T {
  return structuredClone(value);
}

function withUpdatedAt(project: Project, updatedAt = new Date().toISOString()): Project {
  return { ...project, updatedAt };
}

function findClipLocation(
  project: Project,
  clipId: string,
): { trackIndex: number; clipIndex: number; track: Track; clip: Clip } | null {
  for (let t = 0; t < project.tracks.length; t++) {
    const track = project.tracks[t];
    const clipIndex = track.clips.findIndex((c) => c.id === clipId);
    if (clipIndex !== -1) {
      return { trackIndex: t, clipIndex, track, clip: track.clips[clipIndex] };
    }
  }
  return null;
}

/**
 * Composes multiple commands into a single atomic undo/redo transaction.
 */
export class BatchCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'batch';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly commands: Command[];

  constructor(label: string, commands: Command[]) {
    this.label = label;
    this.commands = commands;
  }

  execute(project: Project): Project {
    return this.commands.reduce((acc, cmd) => cmd.execute(acc), project);
  }

  undo(project: Project): Project {
    let state = project;
    for (let i = this.commands.length - 1; i >= 0; i--) {
      state = this.commands[i].undo(state);
    }
    return state;
  }
}

export class RenameProjectCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'project.rename';
  readonly timestamp = Date.now();
  readonly label: string;
  private previousName: string | null = null;
  private readonly nextName: string;

  constructor(nextName: string) {
    this.nextName = nextName;
    this.label = `Rename project to "${nextName}"`;
  }

  execute(project: Project): Project {
    if (this.previousName === null) {
      this.previousName = project.name;
    }
    return withUpdatedAt({ ...project, name: this.nextName });
  }

  undo(project: Project): Project {
    if (this.previousName === null) return project;
    return withUpdatedAt({ ...project, name: this.previousName });
  }
}

export class UpdateCanvasCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'project.updateCanvas';
  readonly timestamp = Date.now();
  readonly label = 'Update canvas settings';
  private previousCanvas: CanvasSettings | null = null;
  private readonly patch: Partial<CanvasSettings>;

  constructor(patch: Partial<CanvasSettings>) {
    this.patch = clone(patch);
  }

  execute(project: Project): Project {
    if (this.previousCanvas === null) {
      this.previousCanvas = clone(project.canvas);
    }
    return withUpdatedAt({
      ...project,
      canvas: {
        ...project.canvas,
        ...clone(this.patch),
      },
    });
  }

  undo(project: Project): Project {
    if (this.previousCanvas === null) return project;
    return withUpdatedAt({
      ...project,
      canvas: clone(this.previousCanvas),
    });
  }
}

export class AddTrackCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'track.add';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly track: Track;
  private readonly insertIndex?: number;

  constructor(track: Track, insertIndex?: number) {
    this.track = clone(track);
    this.insertIndex = insertIndex;
    this.label = `Add track "${track.name}"`;
  }

  execute(project: Project): Project {
    const tracks = [...project.tracks];
    const index =
      this.insertIndex !== undefined
        ? Math.max(0, Math.min(tracks.length, this.insertIndex))
        : tracks.length;
    tracks.splice(index, 0, clone(this.track));
    const reindexed = tracks.map((t, idx) => ({ ...t, order: idx }));
    return withUpdatedAt({ ...project, tracks: reindexed });
  }

  undo(project: Project): Project {
    const tracks = project.tracks
      .filter((t) => t.id !== this.track.id)
      .map((t, idx) => ({ ...t, order: idx }));
    return withUpdatedAt({ ...project, tracks });
  }
}

export class RemoveTrackCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'track.remove';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly trackId: string;
  private removedTrack: Track | null = null;
  private removedIndex = -1;

  constructor(trackId: string, label?: string) {
    this.trackId = trackId;
    this.label = label ?? `Remove track`;
  }

  execute(project: Project): Project {
    const idx = project.tracks.findIndex((t) => t.id === this.trackId);
    if (idx === -1) return project;
    if (this.removedTrack === null) {
      this.removedTrack = clone(project.tracks[idx]);
      this.removedIndex = idx;
    }
    const tracks = project.tracks
      .filter((t) => t.id !== this.trackId)
      .map((t, i) => ({ ...t, order: i }));
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.removedTrack || this.removedIndex === -1) return project;
    const tracks = [...project.tracks];
    tracks.splice(this.removedIndex, 0, clone(this.removedTrack));
    return withUpdatedAt({
      ...project,
      tracks: tracks.map((t, i) => ({ ...t, order: i })),
    });
  }
}

export class UpdateTrackCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'track.update';
  readonly timestamp: number;
  readonly label: string;
  readonly mergeKey?: string;
  private readonly trackId: string;
  private readonly patch: Partial<Omit<Track, 'id' | 'clips'>>;
  private previousTrackMeta: Omit<Track, 'clips'> | null = null;

  constructor(
    trackId: string,
    patch: Partial<Omit<Track, 'id' | 'clips'>>,
    options?: { label?: string; mergeKey?: string; timestamp?: number },
  ) {
    this.trackId = trackId;
    this.patch = clone(patch);
    this.label = options?.label ?? 'Update track';
    this.mergeKey = options?.mergeKey;
    this.timestamp = options?.timestamp ?? Date.now();
  }

  execute(project: Project): Project {
    const idx = project.tracks.findIndex((t) => t.id === this.trackId);
    if (idx === -1) return project;

    const current = project.tracks[idx];
    if (this.previousTrackMeta === null) {
      const { clips: _ignored, ...meta } = current;
      this.previousTrackMeta = clone(meta);
    }

    const tracks = [...project.tracks];
    tracks[idx] = { ...current, ...clone(this.patch) };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.previousTrackMeta) return project;
    const idx = project.tracks.findIndex((t) => t.id === this.trackId);
    if (idx === -1) return project;

    const tracks = [...project.tracks];
    tracks[idx] = { ...tracks[idx], ...clone(this.previousTrackMeta) };
    return withUpdatedAt({ ...project, tracks });
  }

  canMergeWith(next: Command): boolean {
    return next instanceof UpdateTrackCommand && next.trackId === this.trackId;
  }

  mergeWith(next: Command): Command {
    const nextCmd = next as UpdateTrackCommand;
    const merged = new UpdateTrackCommand(
      this.trackId,
      { ...this.patch, ...nextCmd.patch },
      { label: nextCmd.label, mergeKey: this.mergeKey, timestamp: nextCmd.timestamp },
    );
    merged.previousTrackMeta = this.previousTrackMeta;
    return merged;
  }
}

export class ReorderTracksCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'track.reorder';
  readonly timestamp = Date.now();
  readonly label = 'Reorder tracks';
  private readonly orderedTrackIds: string[];
  private previousOrder: string[] | null = null;

  constructor(orderedTrackIds: string[]) {
    this.orderedTrackIds = [...orderedTrackIds];
  }

  execute(project: Project): Project {
    if (this.previousOrder === null) {
      this.previousOrder = project.tracks.map((t) => t.id);
    }
    return this.applyOrder(project, this.orderedTrackIds);
  }

  undo(project: Project): Project {
    if (!this.previousOrder) return project;
    return this.applyOrder(project, this.previousOrder);
  }

  private applyOrder(project: Project, ids: string[]): Project {
    const byId = new Map(project.tracks.map((t) => [t.id, t]));
    const reordered: Track[] = [];
    for (const id of ids) {
      const track = byId.get(id);
      if (track) {
        reordered.push({ ...track, order: reordered.length });
        byId.delete(id);
      }
    }
    // Preserve any tracks not explicitly listed
    for (const remaining of byId.values()) {
      reordered.push({ ...remaining, order: reordered.length });
    }
    return withUpdatedAt({ ...project, tracks: reordered });
  }
}

export class AddClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.add';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clip: Clip;

  constructor(clip: Clip) {
    this.clip = clone(clip);
    this.label = `Add clip "${clip.name}"`;
  }

  execute(project: Project): Project {
    const trackIdx = project.tracks.findIndex((t) => t.id === this.clip.trackId);
    if (trackIdx === -1) {
      throw new Error(`Cannot add clip: track "${this.clip.trackId}" not found.`);
    }
    const tracks = [...project.tracks];
    const track = tracks[trackIdx];
    const clips = [...track.clips, clone(this.clip)].sort(
      (a, b) => a.timelineStart - b.timelineStart,
    );
    tracks[trackIdx] = { ...track, clips };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    const tracks = project.tracks.map((track) =>
      track.id === this.clip.trackId
        ? { ...track, clips: track.clips.filter((c) => c.id !== this.clip.id) }
        : track,
    );
    return withUpdatedAt({ ...project, tracks });
  }
}

export class RemoveClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.remove';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clipId: string;
  private removedClip: Clip | null = null;

  constructor(clipId: string, label?: string) {
    this.clipId = clipId;
    this.label = label ?? 'Delete clip';
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;
    if (this.removedClip === null) {
      this.removedClip = clone(loc.clip);
    }
    const tracks = [...project.tracks];
    tracks[loc.trackIndex] = {
      ...loc.track,
      clips: loc.track.clips.filter((c) => c.id !== this.clipId),
    };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.removedClip) return project;
    const trackIdx = project.tracks.findIndex((t) => t.id === this.removedClip!.trackId);
    if (trackIdx === -1) return project;
    const tracks = [...project.tracks];
    const track = tracks[trackIdx];
    tracks[trackIdx] = {
      ...track,
      clips: [...track.clips, clone(this.removedClip)].sort(
        (a, b) => a.timelineStart - b.timelineStart,
      ),
    };
    return withUpdatedAt({ ...project, tracks });
  }
}

export class UpdateClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.update';
  readonly timestamp: number;
  readonly label: string;
  readonly mergeKey?: string;
  private readonly clipId: string;
  private readonly updater: (clip: Clip) => Clip;
  private beforeClip: Clip | null = null;
  private afterClip: Clip | null = null;

  constructor(
    clipId: string,
    updater: (clip: Clip) => Clip,
    options?: { label?: string; mergeKey?: string; timestamp?: number },
  ) {
    this.clipId = clipId;
    this.updater = updater;
    this.label = options?.label ?? 'Update clip';
    this.mergeKey = options?.mergeKey;
    this.timestamp = options?.timestamp ?? Date.now();
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    if (this.beforeClip === null) {
      this.beforeClip = clone(loc.clip);
    }
    const updated = this.afterClip ? clone(this.afterClip) : clone(this.updater(clone(loc.clip)));
    this.afterClip = clone(updated);

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = updated;
    clips.sort((a, b) => a.timelineStart - b.timelineStart);
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.beforeClip) return project;
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = clone(this.beforeClip);
    clips.sort((a, b) => a.timelineStart - b.timelineStart);
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }

  canMergeWith(next: Command): boolean {
    return next instanceof UpdateClipCommand && next.clipId === this.clipId;
  }

  mergeWith(next: Command): Command {
    const nextCmd = next as UpdateClipCommand;
    const merged = new UpdateClipCommand(this.clipId, nextCmd.updater, {
      label: nextCmd.label,
      mergeKey: this.mergeKey,
      timestamp: nextCmd.timestamp,
    });
    merged.beforeClip = this.beforeClip;
    merged.afterClip = nextCmd.afterClip;
    return merged;
  }
}

export class MoveClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.move';
  readonly timestamp: number;
  readonly label = 'Move clip';
  readonly mergeKey?: string;
  private readonly clipId: string;
  private readonly targetTrackId: string;
  private readonly targetStart: number;
  private originTrackId: string | null = null;
  private originStart: number | null = null;

  constructor(
    clipId: string,
    targetTrackId: string,
    targetStart: number,
    options?: { mergeKey?: string; timestamp?: number },
  ) {
    this.clipId = clipId;
    this.targetTrackId = targetTrackId;
    this.targetStart = Math.max(0, targetStart);
    this.mergeKey = options?.mergeKey;
    this.timestamp = options?.timestamp ?? Date.now();
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    if (this.originTrackId === null) {
      this.originTrackId = loc.track.id;
      this.originStart = loc.clip.timelineStart;
    }

    return this.relocate(project, this.targetTrackId, this.targetStart);
  }

  undo(project: Project): Project {
    if (this.originTrackId === null || this.originStart === null) return project;
    return this.relocate(project, this.originTrackId, this.originStart);
  }

  canMergeWith(next: Command): boolean {
    return next instanceof MoveClipCommand && next.clipId === this.clipId;
  }

  mergeWith(next: Command): Command {
    const nextCmd = next as MoveClipCommand;
    const merged = new MoveClipCommand(
      this.clipId,
      nextCmd.targetTrackId,
      nextCmd.targetStart,
      { mergeKey: this.mergeKey, timestamp: nextCmd.timestamp },
    );
    merged.originTrackId = this.originTrackId;
    merged.originStart = this.originStart;
    return merged;
  }

  private relocate(project: Project, destTrackId: string, destStart: number): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;
    const destTrackIdx = project.tracks.findIndex((t) => t.id === destTrackId);
    if (destTrackIdx === -1) return project;

    const movedClip: Clip = {
      ...clone(loc.clip),
      trackId: destTrackId,
      timelineStart: destStart,
    };

    const tracks = project.tracks.map((track) => {
      if (track.id === loc.track.id && track.id === destTrackId) {
        return {
          ...track,
          clips: track.clips
            .map((c) => (c.id === this.clipId ? movedClip : c))
            .sort((a, b) => a.timelineStart - b.timelineStart),
        };
      }
      if (track.id === loc.track.id) {
        return {
          ...track,
          clips: track.clips.filter((c) => c.id !== this.clipId),
        };
      }
      if (track.id === destTrackId) {
        return {
          ...track,
          clips: [...track.clips, movedClip].sort(
            (a, b) => a.timelineStart - b.timelineStart,
          ),
        };
      }
      return track;
    });

    return withUpdatedAt({ ...project, tracks });
  }
}

/**
 * Splits a clip cleanly at `splitTime` (in timeline seconds) into two adjacent clips.
 * Re-times keyframes for the right-hand clip and computes exact source media cut points.
 */
export class SplitClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.split';
  readonly timestamp = Date.now();
  readonly label = 'Split clip';
  private readonly clipId: string;
  private readonly splitTime: number;
  private readonly rightClipId: string;
  private originalClip: Clip | null = null;

  constructor(clipId: string, splitTime: number, rightClipId?: string) {
    this.clipId = clipId;
    this.splitTime = splitTime;
    this.rightClipId = rightClipId ?? createId('clp');
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    const clip = loc.clip;
    const localSplit = this.splitTime - clip.timelineStart;
    if (localSplit <= 1e-4 || localSplit >= clip.duration - 1e-4) {
      return project;
    }

    if (this.originalClip === null) {
      this.originalClip = clone(clip);
    }

    const sourceCut = mapClipTimeToSourceTime(clip, localSplit);
    const leftKeyframes: KeyframeMap = {};
    const rightKeyframes: KeyframeMap = {};

    for (const [prop, kfs] of Object.entries(clip.keyframes)) {
      const left = kfs.filter((k) => k.time <= localSplit).map((k) => clone(k));
      const right = kfs
        .filter((k) => k.time >= localSplit)
        .map((k) => ({ ...clone(k), id: createId('kf'), time: k.time - localSplit }));
      if (left.length > 0) leftKeyframes[prop] = left;
      if (right.length > 0) rightKeyframes[prop] = right;
    }

    const leftClip: Clip = {
      ...clone(clip),
      duration: localSplit,
      outPoint: clip.speed.reverse ? clip.outPoint : sourceCut,
      inPoint: clip.speed.reverse ? sourceCut : clip.inPoint,
      keyframes: leftKeyframes,
      transitionOut: null,
    };

    const numMatch = clip.name.match(/^(.*?)\s+\((\d+)\)$/);
    const nextSplitName = numMatch
      ? `${numMatch[1]} (${Number(numMatch[2]) + 1})`
      : `${clip.name} (2)`;

    const rightClip: Clip = {
      ...clone(clip),
      id: this.rightClipId,
      name: nextSplitName,
      timelineStart: this.splitTime,
      duration: clip.duration - localSplit,
      inPoint: clip.speed.reverse ? clip.inPoint : sourceCut,
      outPoint: clip.speed.reverse ? sourceCut : clip.outPoint,
      keyframes: rightKeyframes,
      transitionIn: null,
    };

    const tracks = [...project.tracks];
    const nextClips = loc.track.clips
      .filter((c) => c.id !== this.clipId)
      .concat([leftClip, rightClip])
      .sort((a, b) => a.timelineStart - b.timelineStart);
    tracks[loc.trackIndex] = { ...loc.track, clips: nextClips };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.originalClip) return project;
    const trackIdx = project.tracks.findIndex((t) => t.id === this.originalClip!.trackId);
    if (trackIdx === -1) return project;

    const tracks = [...project.tracks];
    const track = tracks[trackIdx];
    const restoredClips = track.clips
      .filter((c) => c.id !== this.clipId && c.id !== this.rightClipId)
      .concat([clone(this.originalClip)])
      .sort((a, b) => a.timelineStart - b.timelineStart);
    tracks[trackIdx] = { ...track, clips: restoredClips };
    return withUpdatedAt({ ...project, tracks });
  }
}

export class AddMarkerCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'marker.add';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly marker: TimelineMarker;

  constructor(marker: TimelineMarker) {
    this.marker = clone(marker);
    this.label = `Add marker "${marker.label}"`;
  }

  execute(project: Project): Project {
    const markers = [...project.markers, clone(this.marker)].sort((a, b) => a.time - b.time);
    return withUpdatedAt({ ...project, markers });
  }

  undo(project: Project): Project {
    return withUpdatedAt({
      ...project,
      markers: project.markers.filter((m) => m.id !== this.marker.id),
    });
  }
}

export class RemoveMarkerCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'marker.remove';
  readonly timestamp = Date.now();
  readonly label = 'Remove marker';
  private readonly markerId: string;
  private removed: TimelineMarker | null = null;

  constructor(markerId: string) {
    this.markerId = markerId;
  }

  execute(project: Project): Project {
    const found = project.markers.find((m) => m.id === this.markerId);
    if (!found) return project;
    if (!this.removed) this.removed = clone(found);
    return withUpdatedAt({
      ...project,
      markers: project.markers.filter((m) => m.id !== this.markerId),
    });
  }

  undo(project: Project): Project {
    if (!this.removed) return project;
    const markers = [...project.markers, clone(this.removed)].sort((a, b) => a.time - b.time);
    return withUpdatedAt({ ...project, markers });
  }
}

/**
 * Wraps a set of existing clips into a reusable CompoundClipDefinition and replaces
 * them on the target track with a single compound Clip instance.
 */
export class CreateCompoundClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'compound.create';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clipIds: string[];
  private readonly targetTrackId: string;
  private readonly compoundName: string;
  private readonly compoundId: string;
  private readonly instanceClipId: string;
  private beforeTracks: Track[] | null = null;

  constructor(
    clipIds: string[],
    targetTrackId: string,
    compoundName = 'Compound Clip',
    ids?: { compoundId?: string; instanceClipId?: string },
  ) {
    this.clipIds = [...clipIds];
    this.targetTrackId = targetTrackId;
    this.compoundName = compoundName;
    this.compoundId = ids?.compoundId ?? createId('cmp');
    this.instanceClipId = ids?.instanceClipId ?? createId('clp');
    this.label = `Create compound clip "${compoundName}"`;
  }

  execute(project: Project): Project {
    const idSet = new Set(this.clipIds);
    const matchedClips: { track: Track; clip: Clip }[] = [];

    for (const track of project.tracks) {
      for (const clip of track.clips) {
        if (idSet.has(clip.id)) {
          matchedClips.push({ track, clip });
        }
      }
    }

    if (matchedClips.length === 0) return project;
    if (this.beforeTracks === null) {
      this.beforeTracks = clone(project.tracks);
    }

    const minStart = Math.min(...matchedClips.map((m) => m.clip.timelineStart));
    const maxEnd = Math.max(
      ...matchedClips.map((m) => m.clip.timelineStart + m.clip.duration),
    );
    const duration = Math.max(0.01, maxEnd - minStart);

    // Group captured clips into inner sub-tracks preserving relative order
    const innerTracksMap = new Map<string, Track>();
    for (const { track, clip } of matchedClips) {
      let inner = innerTracksMap.get(track.id);
      if (!inner) {
        inner = {
          ...clone(track),
          id: createId('trk'),
          order: innerTracksMap.size,
          clips: [],
        };
        innerTracksMap.set(track.id, inner);
      }
      inner.clips.push({
        ...clone(clip),
        trackId: inner.id,
        timelineStart: clip.timelineStart - minStart,
      });
    }

    const compoundDef: CompoundClipDefinition = {
      id: this.compoundId,
      name: this.compoundName,
      duration,
      tracks: Array.from(innerTracksMap.values()),
    };

    const compoundInstance = createClip({
      id: this.instanceClipId,
      trackId: this.targetTrackId,
      type: 'compound',
      name: this.compoundName,
      source: { kind: 'compound', compoundId: this.compoundId },
      timelineStart: minStart,
      inPoint: 0,
      outPoint: duration,
      duration,
    });

    const tracks = project.tracks.map((track) => {
      const remaining = track.clips.filter((c) => !idSet.has(c.id));
      if (track.id === this.targetTrackId) {
        remaining.push(compoundInstance);
        remaining.sort((a, b) => a.timelineStart - b.timelineStart);
      }
      return { ...track, clips: remaining };
    });

    return withUpdatedAt({
      ...project,
      tracks,
      compoundClips: {
        ...project.compoundClips,
        [this.compoundId]: compoundDef,
      },
    });
  }

  undo(project: Project): Project {
    if (!this.beforeTracks) return project;
    const { [this.compoundId]: _removed, ...restCompounds } = project.compoundClips;
    return withUpdatedAt({
      ...project,
      tracks: clone(this.beforeTracks),
      compoundClips: restCompounds,
    });
  }
}

/**
 * Registers an imported MediaAsset into project.mediaAssets.
 */
export class AddMediaAssetCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'media.add';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly asset: MediaAsset;

  constructor(asset: MediaAsset) {
    this.asset = clone(asset);
    this.label = `Import media "${asset.name}"`;
  }

  execute(project: Project): Project {
    return withUpdatedAt({
      ...project,
      mediaAssets: {
        ...project.mediaAssets,
        [this.asset.id]: clone(this.asset),
      },
    });
  }

  undo(project: Project): Project {
    const { [this.asset.id]: _removed, ...rest } = project.mediaAssets;
    return withUpdatedAt({
      ...project,
      mediaAssets: rest,
    });
  }
}

/**
 * Removes a MediaAsset from project.mediaAssets and any clips referencing it.
 */
export class RemoveMediaAssetCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'media.remove';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly assetId: string;
  private removedAsset: MediaAsset | null = null;
  private beforeTracks: Track[] | null = null;

  constructor(assetId: string, label?: string) {
    this.assetId = assetId;
    this.label = label ?? 'Remove media asset';
  }

  execute(project: Project): Project {
    const existing = project.mediaAssets[this.assetId];
    if (!existing) return project;

    if (this.removedAsset === null) {
      this.removedAsset = clone(existing);
      this.beforeTracks = clone(project.tracks);
    }

    const { [this.assetId]: _removed, ...rest } = project.mediaAssets;
    const tracks = project.tracks.map((track) => ({
      ...track,
      clips: track.clips.filter(
        (c) => !(c.source.kind === 'media' && c.source.assetId === this.assetId),
      ),
    }));

    return withUpdatedAt({
      ...project,
      mediaAssets: rest,
      tracks,
    });
  }

  undo(project: Project): Project {
    if (!this.removedAsset || !this.beforeTracks) return project;
    return withUpdatedAt({
      ...project,
      mediaAssets: {
        ...project.mediaAssets,
        [this.removedAsset.id]: clone(this.removedAsset),
      },
      tracks: clone(this.beforeTracks),
    });
  }
}

export interface TrimClipParams {
  edge: 'left' | 'right';
  /** Desired delta in seconds (positive moves edge right, negative moves edge left). */
  deltaSeconds: number;
  /** When true, shifts downstream clips on the same track to close or open gaps. */
  ripple?: boolean;
  mergeKey?: string;
  timestamp?: number;
}

const MIN_CLIP_DURATION = 0.1;

/**
 * Trims the left or right handle of a clip, adjusting inPoint/outPoint/timelineStart/duration,
 * retiming keyframes on left-edge trims, and optionally ripple-shifting downstream clips.
 */
export class TrimClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.trim';
  readonly timestamp: number;
  readonly label: string;
  readonly mergeKey?: string;
  private readonly clipId: string;
  private readonly edge: 'left' | 'right';
  private readonly deltaSeconds: number;
  private readonly ripple: boolean;
  private beforeTrack: Track | null = null;
  private afterTrack: Track | null = null;
  private trackId: string | null = null;

  constructor(clipId: string, params: TrimClipParams) {
    this.clipId = clipId;
    this.edge = params.edge;
    this.deltaSeconds = params.deltaSeconds;
    this.ripple = params.ripple ?? false;
    this.mergeKey = params.mergeKey;
    this.timestamp = params.timestamp ?? Date.now();
    this.label = `Trim clip (${params.edge}${this.ripple ? ', ripple' : ''})`;
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    if (this.beforeTrack === null) {
      this.beforeTrack = clone(loc.track);
      this.trackId = loc.track.id;
    }

    if (this.afterTrack !== null) {
      const tracks = project.tracks.map((t) =>
        t.id === this.trackId ? clone(this.afterTrack!) : t,
      );
      return withUpdatedAt({ ...project, tracks });
    }

    const clip = clone(loc.clip);
    const rate = Math.max(0.1, Math.min(100, clip.speed.rate));
    const asset =
      clip.source.kind === 'media' ? project.mediaAssets[clip.source.assetId] : undefined;
    const isTimedMedia = asset !== undefined && asset.kind !== 'image' && asset.duration > 0;
    const maxSourceDuration = isTimedMedia ? asset.duration : Number.POSITIVE_INFINITY;

    const oldEnd = clip.timelineStart + clip.duration;
    let appliedDelta = this.deltaSeconds;

    if (this.edge === 'left') {
      // Clamp left trim so timelineStart >= 0, duration >= MIN_CLIP_DURATION, and inPoint >= 0
      const minDeltaByStart = -clip.timelineStart;
      const minDeltaByInPoint = isTimedMedia ? -(clip.inPoint / rate) : Number.NEGATIVE_INFINITY;
      const maxDeltaByDuration = clip.duration - MIN_CLIP_DURATION;
      appliedDelta = Math.max(minDeltaByStart, minDeltaByInPoint, Math.min(maxDeltaByDuration, appliedDelta));

      clip.timelineStart = Math.max(0, clip.timelineStart + appliedDelta);
      clip.duration = Math.max(MIN_CLIP_DURATION, clip.duration - appliedDelta);
      if (isTimedMedia) {
        clip.inPoint = Math.max(0, Math.min(clip.outPoint - 0.01, clip.inPoint + appliedDelta * rate));
      } else {
        clip.inPoint = Math.max(0, clip.inPoint + appliedDelta);
      }

      // Shift clip-local keyframes opposite to left-edge trim so world-time animation stays anchored
      const shiftedKeyframes: KeyframeMap = {};
      for (const [prop, kfs] of Object.entries(clip.keyframes)) {
        shiftedKeyframes[prop] = kfs.map((kf) => ({
          ...kf,
          time: kf.time - appliedDelta,
        }));
      }
      clip.keyframes = shiftedKeyframes;
    } else {
      // Clamp right trim so duration >= MIN_CLIP_DURATION and outPoint <= maxSourceDuration
      const minDeltaByDuration = -(clip.duration - MIN_CLIP_DURATION);
      const maxDeltaBySource = isTimedMedia
        ? (maxSourceDuration - clip.outPoint) / rate
        : Number.POSITIVE_INFINITY;
      appliedDelta = Math.max(minDeltaByDuration, Math.min(maxDeltaBySource, appliedDelta));

      clip.duration = Math.max(MIN_CLIP_DURATION, clip.duration + appliedDelta);
      if (isTimedMedia) {
        clip.outPoint = Math.max(
          clip.inPoint + 0.01,
          Math.min(maxSourceDuration, clip.outPoint + appliedDelta * rate),
        );
      } else {
        clip.outPoint = Math.max(clip.inPoint + MIN_CLIP_DURATION, clip.inPoint + clip.duration * rate);
      }
    }

    const updatedClips = loc.track.clips.map((c) => {
      if (c.id === clip.id) return clip;
      if (this.ripple && this.edge === 'right' && c.timelineStart >= oldEnd - 1e-4) {
        return {
          ...clone(c),
          timelineStart: Math.max(0, c.timelineStart + appliedDelta),
        };
      }
      return clone(c);
    });
    updatedClips.sort((a, b) => a.timelineStart - b.timelineStart);

    const nextTrack: Track = { ...loc.track, clips: updatedClips };
    this.afterTrack = clone(nextTrack);

    const tracks = [...project.tracks];
    tracks[loc.trackIndex] = nextTrack;
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.beforeTrack || !this.trackId) return project;
    const tracks = project.tracks.map((t) =>
      t.id === this.trackId ? clone(this.beforeTrack!) : t,
    );
    return withUpdatedAt({ ...project, tracks });
  }

  canMergeWith(next: Command): boolean {
    return (
      next instanceof TrimClipCommand &&
      next.clipId === this.clipId &&
      next.edge === this.edge &&
      next.ripple === this.ripple
    );
  }

  mergeWith(next: Command): Command {
    const nextCmd = next as TrimClipCommand;
    const merged = new TrimClipCommand(this.clipId, {
      edge: this.edge,
      deltaSeconds: this.deltaSeconds + nextCmd.deltaSeconds,
      ripple: this.ripple,
      mergeKey: this.mergeKey,
      timestamp: nextCmd.timestamp,
    });
    merged.beforeTrack = this.beforeTrack;
    merged.afterTrack = nextCmd.afterTrack;
    merged.trackId = this.trackId;
    return merged;
  }
}

/**
 * Duplicates a clip immediately after its end on the same track.
 */
export class DuplicateClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.duplicate';
  readonly timestamp = Date.now();
  readonly label = 'Duplicate clip';
  private readonly sourceClipId: string;
  readonly duplicatedClipId: string;

  constructor(sourceClipId: string, duplicatedClipId?: string) {
    this.sourceClipId = sourceClipId;
    this.duplicatedClipId = duplicatedClipId ?? createId('clp');
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.sourceClipId);
    if (!loc) return project;

    const duplicatedKeyframes: KeyframeMap = {};
    for (const [prop, kfs] of Object.entries(loc.clip.keyframes)) {
      duplicatedKeyframes[prop] = kfs.map((kf) => ({ ...clone(kf), id: createId('kf') }));
    }

    const copy: Clip = {
      ...clone(loc.clip),
      id: this.duplicatedClipId,
      name: `${loc.clip.name} (Copy)`,
      timelineStart: loc.clip.timelineStart + loc.clip.duration,
      keyframes: duplicatedKeyframes,
    };

    const tracks = [...project.tracks];
    tracks[loc.trackIndex] = {
      ...loc.track,
      clips: [...loc.track.clips, copy].sort((a, b) => a.timelineStart - b.timelineStart),
    };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    const tracks = project.tracks.map((t) => ({
      ...t,
      clips: t.clips.filter((c) => c.id !== this.duplicatedClipId),
    }));
    return withUpdatedAt({ ...project, tracks });
  }
}

/**
 * Deletes a clip and shifts all subsequent clips on the same track earlier by the clip's duration.
 */
export class RippleDeleteClipCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'clip.rippleDelete';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clipId: string;
  private beforeTrack: Track | null = null;
  private trackId: string | null = null;

  constructor(clipId: string, label?: string) {
    this.clipId = clipId;
    this.label = label ?? 'Ripple delete clip';
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    if (this.beforeTrack === null) {
      this.beforeTrack = clone(loc.track);
      this.trackId = loc.track.id;
    }

    const removedEnd = loc.clip.timelineStart + loc.clip.duration;
    const shift = loc.clip.duration;
    const remaining = loc.track.clips
      .filter((c) => c.id !== this.clipId)
      .map((c) =>
        c.timelineStart >= removedEnd - 1e-4
          ? { ...clone(c), timelineStart: Math.max(0, c.timelineStart - shift) }
          : clone(c),
      )
      .sort((a, b) => a.timelineStart - b.timelineStart);

    const tracks = [...project.tracks];
    tracks[loc.trackIndex] = { ...loc.track, clips: remaining };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.beforeTrack || !this.trackId) return project;
    const tracks = project.tracks.map((t) =>
      t.id === this.trackId ? clone(this.beforeTrack!) : t,
    );
    return withUpdatedAt({ ...project, tracks });
  }
}

/**
 * Inserts or updates a keyframe on any animatable clip property (transform.*, volume.*, mask.*, effect.*).
 */
export class UpsertKeyframeCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'keyframe.upsert';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clipId: string;
  private readonly property: string;
  private readonly keyframe: {
    id: string;
    time: number;
    value: number;
    easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold' | 'bezier';
    bezier?: [number, number, number, number];
  };
  private previousKeyframes: KeyframeMap | null = null;

  constructor(
    clipId: string,
    property: string,
    keyframe: {
      id?: string;
      time: number;
      value: number;
      easing?: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold' | 'bezier';
      bezier?: [number, number, number, number];
    },
  ) {
    this.clipId = clipId;
    this.property = property;
    this.keyframe = {
      id: keyframe.id ?? createId('kf'),
      time: Math.max(0, Number(keyframe.time.toFixed(4))),
      value: keyframe.value,
      easing: keyframe.easing ?? 'ease-in-out',
      bezier: keyframe.bezier ? [...keyframe.bezier] : undefined,
    };
    this.label = `Set keyframe ${property} @ ${this.keyframe.time.toFixed(2)}s`;
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    if (this.previousKeyframes === null) {
      this.previousKeyframes = clone(loc.clip.keyframes);
    }

    const existing = clone(loc.clip.keyframes[this.property] ?? []);
    const matchIdx = existing.findIndex(
      (k) => k.id === this.keyframe.id || Math.abs(k.time - this.keyframe.time) < 0.02,
    );
    if (matchIdx !== -1) {
      existing[matchIdx] = clone({ ...this.keyframe, id: existing[matchIdx].id });
    } else {
      existing.push(clone(this.keyframe));
    }
    existing.sort((a, b) => a.time - b.time);

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = {
      ...loc.clip,
      keyframes: {
        ...loc.clip.keyframes,
        [this.property]: existing,
      },
    };
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.previousKeyframes) return project;
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = {
      ...loc.clip,
      keyframes: clone(this.previousKeyframes),
    };
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }
}

/**
 * Deletes a keyframe by ID from an animatable clip property.
 */
export class RemoveKeyframeCommand implements Command {
  readonly id = createId('cmd');
  readonly type = 'keyframe.remove';
  readonly timestamp = Date.now();
  readonly label: string;
  private readonly clipId: string;
  private readonly property: string;
  private readonly keyframeId: string;
  private previousKeyframes: KeyframeMap | null = null;

  constructor(clipId: string, property: string, keyframeId: string) {
    this.clipId = clipId;
    this.property = property;
    this.keyframeId = keyframeId;
    this.label = `Remove keyframe (${property})`;
  }

  execute(project: Project): Project {
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;
    if (this.previousKeyframes === null) {
      this.previousKeyframes = clone(loc.clip.keyframes);
    }

    const remaining = (loc.clip.keyframes[this.property] ?? []).filter(
      (k) => k.id !== this.keyframeId,
    );
    const nextMap = { ...loc.clip.keyframes };
    if (remaining.length === 0) {
      delete nextMap[this.property];
    } else {
      nextMap[this.property] = remaining;
    }

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = { ...loc.clip, keyframes: nextMap };
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }

  undo(project: Project): Project {
    if (!this.previousKeyframes) return project;
    const loc = findClipLocation(project, this.clipId);
    if (!loc) return project;

    const tracks = [...project.tracks];
    const clips = [...loc.track.clips];
    clips[loc.clipIndex] = { ...loc.clip, keyframes: clone(this.previousKeyframes) };
    tracks[loc.trackIndex] = { ...loc.track, clips };
    return withUpdatedAt({ ...project, tracks });
  }
}
