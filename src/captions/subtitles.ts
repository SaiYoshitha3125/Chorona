import { Clip, Project, createClip, createDefaultTextPayload, createId } from '@/model';

export type CaptionStylePreset = 'classic' | 'word-highlight' | 'karaoke' | 'pop';

export interface CaptionWord {
  word: string;
  /** Timestamp in seconds relative to timeline start. */
  start: number;
  end: number;
}

export interface CaptionSegment {
  id: string;
  /** Timeline start in seconds. */
  start: number;
  /** Timeline end in seconds. */
  end: number;
  text: string;
  words: CaptionWord[];
}

function pad(n: number, len = 2): string {
  return String(Math.floor(Math.max(0, n))).padStart(len, '0');
}

function formatTimestamp(seconds: number, decimalSep: ',' | '.'): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${pad(h)}:${pad(m)}:${pad(s)}${decimalSep}${pad(ms, 3)}`;
}

function parseTimestamp(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) {
      return h * 3600 + m * 60 + s;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) {
      return m * 60 + s;
    }
  }
  return null;
}

/**
 * Estimates proportional word-level timestamps across a segment [start, end]
 * weighted by character length when word-level timings aren't explicitly provided.
 */
export function buildEstimatedWordTimings(
  text: string,
  start: number,
  end: number,
): CaptionWord[] {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const totalChars = tokens.reduce((acc, w) => acc + Math.max(1, w.length), 0);
  const span = Math.max(0.1, end - start);
  let cursor = start;

  return tokens.map((word, idx) => {
    const frac = Math.max(1, word.length) / totalChars;
    const wordDur = idx === tokens.length - 1 ? Math.max(0.05, end - cursor) : span * frac;
    const wStart = Number(cursor.toFixed(3));
    const wEnd = Number(Math.min(end, cursor + wordDur).toFixed(3));
    cursor += wordDur;
    return { word, start: wStart, end: wEnd };
  });
}

function parseSubtitleBlocks(rawText: string): CaptionSegment[] {
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = normalized.split(/\n\s*\n/);
  const segments: CaptionSegment[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;

    const arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx === -1) continue;

    const timeLine = lines[arrowIdx];
    const [rawStart, rawEndRest] = timeLine.split('-->');
    if (!rawStart || !rawEndRest) continue;

    const rawEnd = rawEndRest.trim().split(/\s+/)[0];
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd);
    if (start === null || end === null || end <= start) continue;

    const text = lines
      .slice(arrowIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!text) continue;

    segments.push({
      id: createId('cap'),
      start,
      end,
      text,
      words: buildEstimatedWordTimings(text, start, end),
    });
  }

  return segments.sort((a, b) => a.start - b.start);
}

export function parseSrt(srtText: string): CaptionSegment[] {
  return parseSubtitleBlocks(srtText);
}

export function parseVtt(vttText: string): CaptionSegment[] {
  return parseSubtitleBlocks(vttText);
}

export function serializeSrt(segments: readonly CaptionSegment[]): string {
  return [...segments]
    .sort((a, b) => a.start - b.start)
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatTimestamp(seg.start, ',')} --> ${formatTimestamp(seg.end, ',')}\n${seg.text}`,
    )
    .join('\n\n')
    .concat(segments.length > 0 ? '\n' : '');
}

export function serializeVtt(segments: readonly CaptionSegment[]): string {
  const body = [...segments]
    .sort((a, b) => a.start - b.start)
    .map(
      (seg) =>
        `${formatTimestamp(seg.start, '.')} --> ${formatTimestamp(seg.end, '.')}\n${seg.text}`,
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}${segments.length > 0 ? '\n' : ''}`;
}

/**
 * Groups flat word-level timestamps (e.g. from Whisper) into readable caption cues.
 */
export function groupWordsIntoSegments(
  words: readonly CaptionWord[],
  maxWordsPerCue = 6,
  maxCueDurationSec = 3.2,
): CaptionSegment[] {
  const segments: CaptionSegment[] = [];
  let bucket: CaptionWord[] = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const start = bucket[0].start;
    const end = Math.max(start + 0.2, bucket[bucket.length - 1].end);
    segments.push({
      id: createId('cap'),
      start,
      end,
      text: bucket.map((w) => w.word).join(' '),
      words: bucket.map((w) => ({ ...w })),
    });
    bucket = [];
  };

  for (const w of words) {
    const nextStart = bucket.length > 0 ? bucket[0].start : w.start;
    const wouldExceedDur = w.end - nextStart > maxCueDurationSec;
    if (bucket.length >= maxWordsPerCue || (bucket.length > 0 && wouldExceedDur)) {
      flush();
    }
    bucket.push(w);
    if (/[.!?]$/.test(w.word)) {
      flush();
    }
  }
  flush();
  return segments;
}

/**
 * Converts CaptionSegments into styled, burn-in-ready text Clips on a timeline track.
 */
export function createCaptionClipsFromSegments(
  segments: readonly CaptionSegment[],
  trackId: string,
  style: CaptionStylePreset = 'word-highlight',
  highlightColor = '#f59e0b',
): Clip[] {
  return segments.map((seg, idx) => {
    const duration = Math.max(0.2, seg.end - seg.start);
    const localWords = (seg.words.length > 0 ? seg.words : buildEstimatedWordTimings(seg.text, seg.start, seg.end)).map(
      (w) => ({
        word: w.word,
        start: Number(Math.max(0, w.start - seg.start).toFixed(3)),
        end: Number(Math.max(0.05, w.end - seg.start).toFixed(3)),
      }),
    );

    return createClip({
      trackId,
      type: 'text',
      name: `Caption ${idx + 1}`,
      source: {
        kind: 'text',
        text: createDefaultTextPayload({
          text: seg.text,
          fontSize: 44,
          fontWeight: 800,
          color: '#ffffff',
          strokeColor: '#090d16',
          strokeWidth: 4,
          shadowColor: 'rgba(0,0,0,0.75)',
          shadowBlur: 12,
          shadowOffsetY: 4,
          backgroundColor:
            style === 'classic' ? 'rgba(9, 13, 22, 0.8)' : 'rgba(9, 13, 22, 0.55)',
          backgroundPadding: 14,
          backgroundRadius: 12,
        }),
      },
      timelineStart: seg.start,
      inPoint: 0,
      outPoint: duration,
      duration,
      transform: { x: 0, y: 0.34 },
      effects: [
        {
          id: createId('fx'),
          type: 'caption-style',
          enabled: true,
          params: {
            style,
            highlightColor,
            wordsJson: JSON.stringify(localWords),
          },
        },
      ],
    });
  });
}

/**
 * Extracts CaptionSegments from all caption-tagged (or text-track) clips for transcript
 * editing and soft-subtitle (.srt / .vtt) export.
 */
export function extractCaptionSegmentsFromProject(project: Project): CaptionSegment[] {
  const out: CaptionSegment[] = [];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.source.kind !== 'text') continue;
      const capFx = clip.effects.find((e) => e.type === 'caption-style');
      if (!capFx && track.type !== 'text') continue;
      let words: CaptionWord[] = [];
      if (capFx && typeof capFx.params.wordsJson === 'string') {
        try {
          const parsed = JSON.parse(capFx.params.wordsJson) as CaptionWord[];
          words = parsed.map((w) => ({
            word: w.word,
            start: Number((clip.timelineStart + w.start).toFixed(3)),
            end: Number((clip.timelineStart + w.end).toFixed(3)),
          }));
        } catch {
          words = [];
        }
      }
      if (words.length === 0) {
        words = buildEstimatedWordTimings(
          clip.source.text.text,
          clip.timelineStart,
          clip.timelineStart + clip.duration,
        );
      }
      out.push({
        id: clip.id,
        start: clip.timelineStart,
        end: clip.timelineStart + clip.duration,
        text: clip.source.text.text,
        words,
      });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
