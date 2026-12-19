import {
  AspectRatioPreset,
  MediaAsset,
  PROJECT_SCHEMA_VERSION,
  Project,
  createClip,
  createDefaultCanvas,
  createId,
  createTrack,
} from '@/model';
import { computeAutoDuckingKeyframes } from '@/audio';
import { CaptionSegment, createCaptionClipsFromSegments } from '@/captions';
import { STARTER_AUDIO_LIBRARY, synthesizeStarterAudioFile } from '@/catalog';
import { computeFitScale, importMediaFile, mediaRegistry } from '@/media';
import { generateLocalTts } from './ttsEngine';

export interface ScriptScene {
  id: string;
  index: number;
  text: string;
  keywords: string[];
  estimatedDurationSec: number;
}

export interface OpenverseStockItem {
  id: string;
  title: string;
  url: string;
  creator: string;
  license: string;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our',
  'are', 'was', 'were', 'have', 'has', 'had', 'will', 'can', 'about', 'just',
  'very', 'more', 'most', 'then', 'than', 'when', 'what', 'where', 'how',
]);

/**
 * Splits a user script into structured scenes with extracted keywords and timing estimates.
 */
export function parseScriptToScenes(scriptText: string): ScriptScene[] {
  const rawParagraphs = scriptText
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const para of rawParagraphs) {
    // Split long paragraphs on sentence boundaries
    const sentences = para.split(/(?<=[.!?])\s+/).filter(Boolean);
    if (sentences.length <= 2) {
      chunks.push(para);
    } else {
      for (let i = 0; i < sentences.length; i += 2) {
        chunks.push(sentences.slice(i, i + 2).join(' '));
      }
    }
  }

  return chunks.map((text, index) => {
    const words = text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
    const keywords = Array.from(new Set(words)).slice(0, 5);
    const wordCount = Math.max(1, text.split(/\s+/).filter(Boolean).length);
    const estimatedDurationSec = Math.max(2.2, Number((wordCount * 0.42 + 0.5).toFixed(2)));
    return {
      id: createId('scn'),
      index,
      text,
      keywords,
      estimatedDurationSec,
    };
  });
}

/**
 * Queries Openverse public CC0 image search (100% free, zero API key required).
 * Returns [] cleanly when offline or blocked.
 */
export async function searchOpenverseCc0Images(
  query: string,
  limit = 3,
): Promise<OpenverseStockItem[]> {
  if (!query.trim() || typeof fetch === 'undefined') return [];
  try {
    const url = `https://api.openverse.org/v1/images/?license=cc0&page_size=${limit}&q=${encodeURIComponent(query)}`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {
      results?: { id: string; title?: string; url: string; creator?: string; license?: string }[];
    };
    return (data.results ?? []).map((item) => ({
      id: item.id,
      title: item.title ?? query,
      url: item.url,
      creator: item.creator ?? 'Openverse CC0',
      license: item.license ?? 'cc0',
    }));
  } catch {
    return [];
  }
}

const SCENE_PALETTES: [string, string][] = [
  ['#0f172a', '#f59e0b'],
  ['#1e1b4b', '#06b6d4'],
  ['#064e3b', '#34d399'],
  ['#4c0519', '#fb7185'],
  ['#1e293b', '#818cf8'],
];

export interface ScriptToVideoOptions {
  aspectRatio: Exclude<AspectRatioPreset, 'custom'>;
  includeMusic: boolean;
  includeTts: boolean;
  existingAssets?: Record<string, MediaAsset>;
  onProgress?: (message: string) => void;
}

/**
 * Generates a full editable multi-track Chorona Project directly from a text script:
 * splits into scenes, matches user media assets (or stylized scene cards), adds TTS
 * narration, word-highlight captions, transitions, and auto-ducked CC0 background music.
 */
export async function buildProjectFromScript(
  scriptText: string,
  options: ScriptToVideoOptions,
): Promise<Project> {
  const scenes = parseScriptToScenes(scriptText);
  if (scenes.length === 0) {
    throw new Error('Please enter at least one sentence in your script.');
  }

  const now = new Date().toISOString();
  const canvas = createDefaultCanvas(options.aspectRatio, {
    background: {
      type: 'gradient',
      angleDeg: 135,
      stops: [
        { offset: 0, color: '#090d16' },
        { offset: 1, color: '#1e1b4b' },
      ],
    },
  });

  const mediaAssets: Record<string, MediaAsset> = { ...(options.existingAssets ?? {}) };
  const visualAssets = Object.values(mediaAssets).filter((a) => a.kind !== 'audio');

  const videoTrack = createTrack('video', 0, { name: 'Script Visuals' });
  const textTrack = createTrack('text', 1, { name: 'Script Captions' });
  const voiceTrack = createTrack('audio', 2, { name: 'Narration TTS' });
  const musicTrack = createTrack('audio', 3, { name: 'Background Music', volume: 0.45 });

  let cursor = 0;
  const speechWindows: { start: number; end: number }[] = [];

  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    options.onProgress?.(`Building scene ${i + 1} / ${scenes.length}…`);

    let sceneDuration = scene.estimatedDurationSec;
    let captionSeg: CaptionSegment = {
      id: createId('cap'),
      start: cursor,
      end: cursor + sceneDuration,
      text: scene.text,
      words: [],
    };

    if (options.includeTts) {
      const tts = await generateLocalTts(
        { text: scene.text, mode: 'local-synth-wav' },
        cursor,
      );
      const imported = await importMediaFile(tts.audioFile);
      await mediaRegistry.registerBlob(imported.asset, imported.blob, {
        waveformPeaks: imported.waveformPeaks,
      });
      mediaAssets[imported.asset.id] = imported.asset;
      sceneDuration = Math.max(1.5, imported.asset.duration + 0.2);
      captionSeg = {
        ...tts.captionSegment,
        start: cursor,
        end: cursor + imported.asset.duration,
      };

      voiceTrack.clips.push(
        createClip({
          trackId: voiceTrack.id,
          type: 'audio',
          name: `Scene ${i + 1} Voice`,
          source: { kind: 'media', assetId: imported.asset.id },
          timelineStart: cursor,
          inPoint: 0,
          outPoint: imported.asset.duration,
          duration: imported.asset.duration,
        }),
      );
      speechWindows.push({ start: cursor, end: cursor + imported.asset.duration });
    }

    // Match an imported user media asset by keyword, else use a styled scene card
    const matchedAsset =
      visualAssets.find((a) =>
        scene.keywords.some((kw) => a.name.toLowerCase().includes(kw)),
      ) ?? visualAssets[i % Math.max(1, visualAssets.length)];

    if (matchedAsset) {
      const fitScale =
        matchedAsset.width && matchedAsset.height
          ? computeFitScale(matchedAsset.width, matchedAsset.height, canvas.width, canvas.height)
          : 1;
      videoTrack.clips.push(
        createClip({
          trackId: videoTrack.id,
          type: matchedAsset.kind === 'video' ? 'video' : 'image',
          name: `Scene ${i + 1}: ${matchedAsset.name}`,
          source: { kind: 'media', assetId: matchedAsset.id },
          timelineStart: cursor,
          inPoint: 0,
          outPoint: Math.min(sceneDuration, matchedAsset.duration || sceneDuration),
          duration: sceneDuration,
          transform: { scaleX: fitScale, scaleY: fitScale },
          transitionIn: {
            id: createId('trn'),
            type: i % 2 === 0 ? 'dissolve' : 'slide-left',
            duration: 0.45,
            easing: 'ease-out',
            params: {},
          },
        }),
      );
    } else {
      const pal = SCENE_PALETTES[i % SCENE_PALETTES.length];
      videoTrack.clips.push(
        createClip({
          trackId: videoTrack.id,
          type: 'sticker',
          name: `Scene ${i + 1} Backdrop`,
          source: {
            kind: 'sticker',
            sticker: {
              kind: 'shape',
              value: 'rounded-card',
              fillColor: pal[0],
              accentColor: pal[1],
              strokeColor: 'rgba(255,255,255,0.28)',
              strokeWidth: 4,
              cornerRadius: 32,
              width: Math.round(canvas.width * 0.78),
              height: Math.round(canvas.height * 0.64),
            },
          },
          timelineStart: cursor,
          duration: sceneDuration,
          transitionIn: {
            id: createId('trn'),
            type: i % 2 === 0 ? 'zoom-in' : 'wipe-left',
            duration: 0.45,
            easing: 'ease-out',
            params: {},
          },
        }),
      );
    }

    const capClips = createCaptionClipsFromSegments([captionSeg], textTrack.id, 'word-highlight');
    textTrack.clips.push(...capClips);

    cursor = Number((cursor + sceneDuration).toFixed(3));
  }

  // Add auto-ducked CC0 starter music bed
  if (options.includeMusic && cursor > 0) {
    options.onProgress?.('Synthesizing CC0 music bed with auto-ducking…');
    const musicPreset =
      STARTER_AUDIO_LIBRARY.find((a) => a.id === 'sfx-lofi-chords') ?? STARTER_AUDIO_LIBRARY[0];
    const wavFile = synthesizeStarterAudioFile(musicPreset);
    const importedMusic = await importMediaFile(wavFile);
    await mediaRegistry.registerBlob(importedMusic.asset, importedMusic.blob, {
      waveformPeaks: importedMusic.waveformPeaks,
    });
    mediaAssets[importedMusic.asset.id] = importedMusic.asset;

    const musicDur = Math.min(cursor, importedMusic.asset.duration);
    const duckKfs = computeAutoDuckingKeyframes(speechWindows, 0, musicDur, {
      baseGain: 0.85,
      duckGain: 0.25,
    });

    musicTrack.clips.push(
      createClip({
        trackId: musicTrack.id,
        type: 'audio',
        name: musicPreset.name,
        source: { kind: 'media', assetId: importedMusic.asset.id },
        timelineStart: 0,
        inPoint: 0,
        outPoint: musicDur,
        duration: musicDur,
        keyframes: duckKfs.length > 0 ? { 'volume.gain': duckKfs } : {},
      }),
    );
  }

  return {
    id: createId('prj'),
    schemaVersion: PROJECT_SCHEMA_VERSION,
    name: `Script Cut (${scenes.length} Scenes)`,
    createdAt: now,
    updatedAt: now,
    canvas,
    mediaAssets,
    tracks: [videoTrack, textTrack, voiceTrack, musicTrack],
    compoundClips: {},
    markers: [],
  };
}
