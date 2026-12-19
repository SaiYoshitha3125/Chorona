import { Project } from '@/model';

/**
 * Collects all magnetic snap target times (in seconds) across the project:
 * 0s origin, playhead, timeline markers, and every clip's start/end except `excludeClipId`.
 */
export function collectSnapTargets(
  project: Project,
  currentTime: number,
  excludeClipId?: string,
): number[] {
  const targets = new Set<number>([0, currentTime]);
  for (const marker of project.markers) {
    targets.add(marker.time);
  }
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.id === excludeClipId) continue;
      targets.add(clip.timelineStart);
      targets.add(clip.timelineStart + clip.duration);
    }
  }
  return Array.from(targets).sort((a, b) => a - b);
}

/**
 * Snaps `candidateTime` to the nearest target within `thresholdSeconds`.
 */
export function snapTimeToTargets(
  candidateTime: number,
  targets: readonly number[],
  thresholdSeconds: number,
): { snapped: number; didSnap: boolean; target: number | null } {
  let bestTarget: number | null = null;
  let bestDist = thresholdSeconds;

  for (const t of targets) {
    const dist = Math.abs(candidateTime - t);
    if (dist <= bestDist) {
      bestDist = dist;
      bestTarget = t;
    }
  }

  if (bestTarget !== null) {
    return { snapped: Math.max(0, bestTarget), didSnap: true, target: bestTarget };
  }
  return { snapped: Math.max(0, candidateTime), didSnap: false, target: null };
}
