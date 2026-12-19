import { PROJECT_SCHEMA_VERSION, Project, TrackType } from './project';
import { hasCompoundCycle } from './evaluation';

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

const VALID_TRACK_TYPES = new Set<TrackType>([
  'video',
  'overlay',
  'audio',
  'text',
  'sticker',
  'effect',
  'adjustment',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates that an unknown JSON value conforms to the Chorona Project schema,
 * including timing invariants and compound-clip cycle safety.
 */
export function validateProject(value: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!isRecord(value)) {
    return {
      valid: false,
      issues: [{ path: '$', message: 'Project must be a JSON object.' }],
    };
  }

  if (value.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    issues.push({
      path: '$.schemaVersion',
      message: `Expected schemaVersion ${PROJECT_SCHEMA_VERSION}, received ${String(value.schemaVersion)}.`,
    });
  }

  if (typeof value.id !== 'string' || value.id.trim().length === 0) {
    issues.push({ path: '$.id', message: 'Project id must be a non-empty string.' });
  }

  if (typeof value.name !== 'string') {
    issues.push({ path: '$.name', message: 'Project name must be a string.' });
  }

  // Canvas validation
  if (!isRecord(value.canvas)) {
    issues.push({ path: '$.canvas', message: 'Canvas settings must be an object.' });
  } else {
    const { width, height, fps } = value.canvas;
    if (typeof width !== 'number' || !Number.isFinite(width) || width < 16 || width > 7680) {
      issues.push({ path: '$.canvas.width', message: 'Canvas width must be between 16 and 7680.' });
    }
    if (typeof height !== 'number' || !Number.isFinite(height) || height < 16 || height > 4320) {
      issues.push({
        path: '$.canvas.height',
        message: 'Canvas height must be between 16 and 4320.',
      });
    }
    if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1 || fps > 240) {
      issues.push({ path: '$.canvas.fps', message: 'Canvas fps must be between 1 and 240.' });
    }
  }

  // Tracks and clips validation
  if (!Array.isArray(value.tracks)) {
    issues.push({ path: '$.tracks', message: 'Project tracks must be an array.' });
  } else {
    const seenTrackIds = new Set<string>();
    const seenClipIds = new Set<string>();

    value.tracks.forEach((track, tIdx) => {
      const tPath = `$.tracks[${tIdx}]`;
      if (!isRecord(track)) {
        issues.push({ path: tPath, message: 'Track must be an object.' });
        return;
      }
      if (typeof track.id !== 'string' || track.id.length === 0) {
        issues.push({ path: `${tPath}.id`, message: 'Track id must be a non-empty string.' });
      } else if (seenTrackIds.has(track.id)) {
        issues.push({ path: `${tPath}.id`, message: `Duplicate track id "${track.id}".` });
      } else {
        seenTrackIds.add(track.id);
      }

      if (typeof track.type !== 'string' || !VALID_TRACK_TYPES.has(track.type as TrackType)) {
        issues.push({ path: `${tPath}.type`, message: `Invalid track type "${String(track.type)}".` });
      }

      if (!Array.isArray(track.clips)) {
        issues.push({ path: `${tPath}.clips`, message: 'Track clips must be an array.' });
        return;
      }

      track.clips.forEach((clip, cIdx) => {
        const cPath = `${tPath}.clips[${cIdx}]`;
        if (!isRecord(clip)) {
          issues.push({ path: cPath, message: 'Clip must be an object.' });
          return;
        }
        if (typeof clip.id !== 'string' || clip.id.length === 0) {
          issues.push({ path: `${cPath}.id`, message: 'Clip id must be a non-empty string.' });
        } else if (seenClipIds.has(clip.id)) {
          issues.push({ path: `${cPath}.id`, message: `Duplicate clip id "${clip.id}".` });
        } else {
          seenClipIds.add(clip.id);
        }

        if (typeof clip.timelineStart !== 'number' || clip.timelineStart < 0) {
          issues.push({
            path: `${cPath}.timelineStart`,
            message: 'Clip timelineStart must be >= 0.',
          });
        }
        if (typeof clip.duration !== 'number' || clip.duration <= 0) {
          issues.push({ path: `${cPath}.duration`, message: 'Clip duration must be > 0.' });
        }
        if (
          typeof clip.inPoint !== 'number' ||
          typeof clip.outPoint !== 'number' ||
          clip.inPoint < 0 ||
          clip.outPoint < clip.inPoint
        ) {
          issues.push({
            path: `${cPath}.inPoint`,
            message: 'Clip must satisfy 0 <= inPoint <= outPoint.',
          });
        }
        if (isRecord(clip.speed)) {
          const rate = clip.speed.rate;
          if (typeof rate !== 'number' || rate < 0.1 || rate > 100) {
            issues.push({
              path: `${cPath}.speed.rate`,
              message: 'Clip speed.rate must be between 0.1 and 100.',
            });
          }
        }
      });
    });
  }

  // Compound clip reference and cycle checks
  if (!isRecord(value.compoundClips)) {
    issues.push({ path: '$.compoundClips', message: 'compoundClips must be an object map.' });
  } else if (issues.length === 0) {
    const project = value as unknown as Project;
    for (const compoundId of Object.keys(project.compoundClips)) {
      if (hasCompoundCycle(project, compoundId)) {
        issues.push({
          path: `$.compoundClips.${compoundId}`,
          message: `Compound clip "${compoundId}" contains a circular reference.`,
        });
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * Serializes a Project to canonical JSON.
 */
export function serializeProject(project: Project, pretty = false): string {
  return JSON.stringify(project, null, pretty ? 2 : undefined);
}

/**
 * Parses and validates a serialized Project JSON string.
 * Throws a descriptive Error if invalid.
 */
export function deserializeProject(json: string): Project {
  const parsed: unknown = JSON.parse(json);
  const result = validateProject(parsed);
  if (!result.valid) {
    const summary = result.issues.map((i) => `${i.path}: ${i.message}`).join('; ');
    throw new Error(`Invalid Chorona project JSON: ${summary}`);
  }
  return parsed as Project;
}

export const parseProjectJson = deserializeProject;
