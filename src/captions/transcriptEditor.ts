import { CaptionSegment } from '@/captions';
import {
  BatchCommand,
  Command,
  RippleDeleteClipCommand,
  SplitClipCommand,
  UpdateClipCommand,
} from '@/commands';
import { Project, createId } from '@/model';

export const FILLER_WORDS = new Set([
  'um',
  'uh',
  'umm',
  'uhh',
  'er',
  'err',
  'hmm',
  'like',
  'basically',
  'actually',
  'literally',
]);

export interface CutRange {
  start: number;
  end: number;
  reason: string;
}

/**
 * Scans CaptionSegments for filler words and returns their exact timeline [start, end] cut ranges.
 */
export function detectFillerWordRanges(segments: readonly CaptionSegment[]): CutRange[] {
  const ranges: CutRange[] = [];
  for (const seg of segments) {
    for (const w of seg.words) {
      const normalized = w.word.toLowerCase().replace(/[^a-z]/g, '');
      if (FILLER_WORDS.has(normalized) && w.end > w.start) {
        ranges.push({
          start: w.start,
          end: w.end,
          reason: `Filler "${w.word}"`,
        });
      }
    }
  }
  return ranges;
}

/**
 * Detects contiguous silent intervals in PCM audio using windowed RMS energy in dBFS.
 */
export function detectSilentRanges(
  samples: Float32Array,
  sampleRate: number,
  options?: { thresholdDb?: number; minSilenceSec?: number; timelineOffsetSec?: number },
): CutRange[] {
  const thresholdDb = options?.thresholdDb ?? -38;
  const minSilenceSec = options?.minSilenceSec ?? 0.5;
  const offset = options?.timelineOffsetSec ?? 0;

  if (samples.length === 0 || sampleRate <= 0) return [];

  const thresholdLin = Math.pow(10, thresholdDb / 20);
  const winSamples = Math.max(1, Math.round(sampleRate * 0.05)); // 50ms windows
  const ranges: CutRange[] = [];

  let silenceStartWin: number | null = null;
  const totalWins = Math.floor(samples.length / winSamples);

  for (let w = 0; w < totalWins; w++) {
    const startIdx = w * winSamples;
    let sumSq = 0;
    for (let i = 0; i < winSamples; i++) {
      const s = samples[startIdx + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / winSamples);

    if (rms < thresholdLin) {
      if (silenceStartWin === null) silenceStartWin = w;
    } else if (silenceStartWin !== null) {
      const startSec = (silenceStartWin * winSamples) / sampleRate;
      const endSec = (w * winSamples) / sampleRate;
      if (endSec - startSec >= minSilenceSec) {
        ranges.push({
          start: Number((offset + startSec).toFixed(3)),
          end: Number((offset + endSec).toFixed(3)),
          reason: `Silence (${(endSec - startSec).toFixed(1)}s)`,
        });
      }
      silenceStartWin = null;
    }
  }

  if (silenceStartWin !== null) {
    const startSec = (silenceStartWin * winSamples) / sampleRate;
    const endSec = (totalWins * winSamples) / sampleRate;
    if (endSec - startSec >= minSilenceSec) {
      ranges.push({
        start: Number((offset + startSec).toFixed(3)),
        end: Number((offset + endSec).toFixed(3)),
        reason: `Silence (${(endSec - startSec).toFixed(1)}s)`,
      });
    }
  }

  return ranges;
}

/**
 * Removes a single word from a caption clip's text AND builds an atomic ripple-cut
 * BatchCommand excising that word's time range from underlying audio/video clips.
 */
export function buildDeleteTranscriptWordCommand(
  project: Project,
  captionClipId: string,
  wordIndex: number,
  wordStart: number,
  wordEnd: number,
): BatchCommand | null {
  const cmds: Command[] = [];

  // 1. Update caption text to remove the deleted word
  cmds.push(
    new UpdateClipCommand(
      captionClipId,
      (clip) => {
        if (clip.source.kind !== 'text') return clip;
        const words = clip.source.text.text.split(/\s+/).filter(Boolean);
        const remaining = words.filter((_, i) => i !== wordIndex);
        return {
          ...clip,
          source: {
            kind: 'text',
            text: { ...clip.source.text, text: remaining.join(' ') || ' ' },
          },
        };
      },
      { label: 'Remove transcript word' },
    ),
  );

  // 2. Excise [wordStart, wordEnd] from any unlocked video/audio clip spanning that range
  const cutDur = wordEnd - wordStart;
  if (cutDur >= 0.12) {
    for (const track of project.tracks) {
      if (track.locked || (track.type !== 'video' && track.type !== 'audio')) continue;
      for (const clip of track.clips) {
        const clipEnd = clip.timelineStart + clip.duration;
        if (wordStart > clip.timelineStart + 0.08 && wordEnd < clipEnd - 0.08) {
          const midId = createId('clp');
          const rightId = createId('clp');
          cmds.push(new SplitClipCommand(clip.id, wordStart, midId));
          cmds.push(new SplitClipCommand(midId, wordEnd, rightId));
          cmds.push(new RippleDeleteClipCommand(midId, 'Ripple cut word'));
        }
      }
    }
  }

  return new BatchCommand('Delete word from transcript & timeline', cmds);
}

/**
 * Builds a single atomic BatchCommand removing all specified time ranges (e.g. silences or fillers)
 * from unlocked video/audio tracks, executing from latest range to earliest so timestamps stay exact.
 */
export function buildExciseRangesCommand(
  project: Project,
  ranges: readonly CutRange[],
  label = 'Remove silences/fillers',
): BatchCommand | null {
  if (ranges.length === 0) return null;

  // Sort descending so cutting later ranges never shifts earlier timestamps
  const sortedDesc = [...ranges]
    .filter((r) => r.end - r.start >= 0.12)
    .sort((a, b) => b.start - a.start);

  const cmds: Command[] = [];
  for (const track of project.tracks) {
    if (track.locked || (track.type !== 'video' && track.type !== 'audio')) continue;
    for (const clip of track.clips) {
      const clipEnd = clip.timelineStart + clip.duration;
      const applicable = sortedDesc.filter(
        (r) => r.start > clip.timelineStart + 0.08 && r.end < clipEnd - 0.08,
      );
      for (const r of applicable) {
        const midId = createId('clp');
        const rightId = createId('clp');
        cmds.push(new SplitClipCommand(clip.id, r.start, midId));
        cmds.push(new SplitClipCommand(midId, r.end, rightId));
        cmds.push(new RippleDeleteClipCommand(midId, `Cut ${r.reason}`));
      }
    }
  }

  return cmds.length > 0 ? new BatchCommand(label, cmds) : null;
}
