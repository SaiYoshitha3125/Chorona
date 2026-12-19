import { useMemo, useRef, useState } from 'react';
import {
  Sliders,
  History,
  FileJson,
  CheckCircle2,
  AlertTriangle,
  FlipHorizontal2,
  FlipVertical2,
  Volume2,
  VolumeX,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Italic,
  Settings2,
  Diamond,
  Gauge,
  SunMedium,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ASPECT_RATIO_DIMENSIONS,
  AspectRatioPreset,
  BlendMode,
  Clip,
  EffectInstance,
  MaskConfig,
  MaskShape,
  TextAlignment,
  TextPayload,
  createId,
  parseCubeLut,
  serializeProject,
  validateProject,
} from '@/model';
import {
  RemoveKeyframeCommand,
  UpdateCanvasCommand,
  UpdateClipCommand,
  UpsertKeyframeCommand,
} from '@/commands';
import {
  VOICE_PRESETS,
  computeLufsNormalizationGain,
  measureIntegratedLufs,
} from '@/audio';
import { mediaRegistry } from '@/media';
import { BezierCurveEditor } from '@/components/BezierCurveEditor';
import { SpeedCurveEditor } from '@/components/SpeedCurveEditor';
import { useEditorStore } from '@/store/useEditorStore';

const RATIO_PRESETS: Exclude<AspectRatioPreset, 'custom'>[] = [
  '16:9',
  '9:16',
  '1:1',
  '4:5',
  '21:9',
];

const BLEND_MODES: BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'add',
  'darken',
  'lighten',
  'difference',
];

const MASK_SHAPES: MaskShape[] = [
  'rectangle',
  'circle',
  'linear',
  'mirror',
  'heart',
  'star',
  'bezier',
];

const DEFAULT_BEZIER_MASK_POINTS = [
  { x: 0, y: -0.35, inX: -0.25, inY: -0.35, outX: 0.25, outY: -0.35 },
  { x: 0.38, y: 0, inX: 0.38, inY: -0.22, outX: 0.38, outY: 0.22 },
  { x: 0, y: 0.35, inX: 0.25, inY: 0.35, outX: -0.25, outY: 0.35 },
  { x: -0.38, y: 0, inX: -0.38, inY: 0.22, outX: -0.38, outY: -0.22 },
];

type ClipSubTab = 'basic' | 'keyframes' | 'speed' | 'color' | 'keymask';

function getNumericEffectParam(
  effects: readonly EffectInstance[],
  type: string,
  key: string,
  fallback: number,
): number {
  const fx = effects.find((e) => e.type === type);
  const val = fx?.params[key];
  return typeof val === 'number' ? val : fallback;
}

interface InspectorPanelProps {
  initialTab?: 'clip' | 'project' | 'history' | 'json';
  initialSubTab?: ClipSubTab;
}

export function InspectorPanel({
  initialTab = 'clip',
  initialSubTab = 'basic',
}: InspectorPanelProps = {}) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const historyRevision = useEditorStore((s) => s.historyRevision);
  const dispatch = useEditorStore((s) => s.dispatch);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const getUndoEntries = useEditorStore((s) => s.getUndoEntries);
  const getRedoEntries = useEditorStore((s) => s.getRedoEntries);

  const [activeTab, setActiveTab] = useState<'clip' | 'project' | 'history' | 'json'>(initialTab);
  const [clipSubTab, setClipSubTab] = useState<ClipSubTab>(initialSubTab);
  const [kfProperty, setKfProperty] = useState<string>('transform.x');
  const [selectedKfId, setSelectedKfId] = useState<string | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);
  const [lufsStatus, setLufsStatus] = useState<string | null>(null);
  const lutInputRef = useRef<HTMLInputElement | null>(null);

  const validation = useMemo(() => validateProject(project), [project]);
  const undoEntries = useMemo(() => getUndoEntries(), [getUndoEntries, historyRevision]);
  const redoEntries = useMemo(() => getRedoEntries(), [getRedoEntries, historyRevision]);

  const selectedClip = useMemo<Clip | null>(() => {
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project.tracks, selectedClipId]);

  const updateSelectedClip = (
    updater: (clip: Clip) => Clip,
    label: string,
    mergeKey?: string,
  ) => {
    if (!selectedClip) return;
    dispatch(
      new UpdateClipCommand(selectedClip.id, updater, {
        label,
        mergeKey: mergeKey ? `${mergeKey}:${selectedClip.id}` : undefined,
      }),
    );
  };

  const upsertClipEffect = (
    type: string,
    patch: Record<string, number | string | boolean>,
    label: string,
    mergeKey?: string,
  ) => {
    updateSelectedClip(
      (clip) => {
        const idx = clip.effects.findIndex((e) => e.type === type);
        if (idx !== -1) {
          const next = [...clip.effects];
          next[idx] = { ...next[idx], enabled: true, params: { ...next[idx].params, ...patch } };
          return { ...clip, effects: next };
        }
        return {
          ...clip,
          effects: [
            ...clip.effects,
            { id: createId('fx'), type, enabled: true, params: { ...patch } },
          ],
        };
      },
      label,
      mergeKey,
    );
  };

  const removeEffectById = (effectId: string) => {
    updateSelectedClip(
      (clip) => ({ ...clip, effects: clip.effects.filter((e) => e.id !== effectId) }),
      'Remove effect',
    );
  };

  const updateTextPayload = (
    patch: Partial<TextPayload>,
    label: string,
    mergeKey?: string,
  ) => {
    updateSelectedClip(
      (clip) =>
        clip.source.kind === 'text'
          ? { ...clip, source: { kind: 'text', text: { ...clip.source.text, ...patch } } }
          : clip,
      label,
      mergeKey,
    );
  };

  const addKeyframeNow = (property: string, value: number) => {
    if (!selectedClip) return;
    const localTime = Math.max(
      0,
      Math.min(selectedClip.duration, currentTime - selectedClip.timelineStart),
    );
    dispatch(
      new UpsertKeyframeCommand(selectedClip.id, property, {
        time: localTime,
        value,
        easing: 'ease-in-out',
      }),
    );
  };

  const handleImportCubeLut = async (file: File) => {
    setLutError(null);
    try {
      const text = await file.text();
      const parsed = parseCubeLut(text, file.name);
      upsertClipEffect(
        'cube-lut',
        {
          title: parsed.title,
          size: parsed.size,
          intensity: 1,
          cubeText: text,
        },
        `Import LUT "${parsed.title}"`,
      );
    } catch (err) {
      setLutError(err instanceof Error ? err.message : 'Failed to parse .cube LUT.');
    }
  };

  const handleNormalizeLufs = async (targetLufs: number) => {
    if (!selectedClip || selectedClip.source.kind !== 'media') return;
    setLufsStatus('Measuring EBU R128 LUFS…');
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) throw new Error('Web Audio API unavailable.');
      const ctx = new AudioCtx();
      try {
        const buf = await mediaRegistry.getAudioBuffer(selectedClip.source.assetId, ctx);
        if (!buf) throw new Error('Audio stream not decodable.');
        const chs: Float32Array[] = [];
        for (let i = 0; i < Math.min(2, buf.numberOfChannels); i++) {
          chs.push(buf.getChannelData(i));
        }
        const measured = measureIntegratedLufs(chs, buf.sampleRate);
        const gain = computeLufsNormalizationGain(measured, targetLufs);
        updateSelectedClip(
          (c) => ({ ...c, volume: { ...c.volume, gain } }),
          `Normalize to ${targetLufs} LUFS`,
        );
        setLufsStatus(
          `Measured ${measured.toFixed(1)} LUFS → set gain ${(gain * 100).toFixed(0)}% (${targetLufs} LUFS)`,
        );
      } finally {
        await ctx.close().catch(() => {});
      }
    } catch (err) {
      setLufsStatus(err instanceof Error ? err.message : 'LUFS measurement failed.');
    }
  };

  const handleAspectChange = (preset: Exclude<AspectRatioPreset, 'custom'>) => {
    const dims = ASPECT_RATIO_DIMENSIONS[preset];
    dispatch(
      new UpdateCanvasCommand({
        aspectRatio: preset,
        width: dims.width,
        height: dims.height,
      }),
    );
  };

  const isVisualClip = selectedClip && selectedClip.type !== 'audio';
  const hasAudioControls =
    selectedClip && (selectedClip.type === 'audio' || selectedClip.type === 'video');

  const kfList = selectedClip?.keyframes[kfProperty] ?? [];
  const activeKf =
    kfList.find((k) => k.id === selectedKfId) ?? kfList[0] ?? null;

  const currentPropertyValue = (prop: string): number => {
    if (!selectedClip) return 0;
    if (prop === 'transform.x') return selectedClip.transform.x;
    if (prop === 'transform.y') return selectedClip.transform.y;
    if (prop === 'transform.scaleX') return selectedClip.transform.scaleX;
    if (prop === 'transform.scaleY') return selectedClip.transform.scaleY;
    if (prop === 'transform.rotation') return selectedClip.transform.rotation;
    if (prop === 'transform.opacity') return selectedClip.transform.opacity;
    if (prop === 'volume.gain') return selectedClip.volume.gain;
    if (prop === 'mask.x') return selectedClip.mask?.x ?? 0;
    if (prop === 'mask.y') return selectedClip.mask?.y ?? 0;
    if (prop === 'mask.width') return selectedClip.mask?.width ?? 0.8;
    if (prop === 'mask.height') return selectedClip.mask?.height ?? 0.8;
    if (prop === 'mask.feather') return selectedClip.mask?.feather ?? 0.08;
    return 0;
  };

  const chromaEffect = selectedClip?.effects.find((e) => e.type === 'chroma-key');
  const lutEffect = selectedClip?.effects.find((e) => e.type === 'cube-lut');
  const textAnimEffect = selectedClip?.effects.find((e) => e.type === 'text-anim');

  return (
    <aside
      aria-label="Inspector Panel"
      className="flex h-full flex-col gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
    >
      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="Inspector tabs">
          {(
            [
              ['clip', 'Inspector', Sliders],
              ['project', 'Canvas', Settings2],
              ['history', `History (${undoEntries.length})`, History],
              ['json', 'JSON', FileJson],
            ] as const
          ).map(([tabId, label, Icon]) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={activeTab === tabId}
              onClick={() => setActiveTab(tabId)}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                activeTab === tabId
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        <span
          data-testid="schema-status"
          className={`inline-flex items-center gap-1 text-[10px] font-medium ${
            validation.valid
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {validation.valid ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Schema Valid
            </>
          ) : (
            <>
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              {validation.issues.length} issue(s)
            </>
          )}
        </span>
      </div>

      {/* Clip Inspector Tab */}
      {activeTab === 'clip' && (
        <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto pr-1 text-xs">
          {!selectedClip ? (
            <p className="py-8 text-center text-slate-500 dark:text-slate-400">
              Select a clip on the timeline to edit transform, keyframes, speed curves, color
              grading, chroma key, masks, or text.
            </p>
          ) : (
            <>
              {/* Clip Header + Sub-Tab Pills */}
              <div className="rounded-xl bg-slate-100 px-2.5 py-2 dark:bg-slate-950/70">
                <div className="truncate font-semibold text-slate-800 dark:text-slate-100">
                  {selectedClip.name}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  {selectedClip.type.toUpperCase()} • {selectedClip.timelineStart.toFixed(2)}s–
                  {(selectedClip.timelineStart + selectedClip.duration).toFixed(2)}s
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    ['basic', 'Basic', Sliders],
                    ['keyframes', 'Keys', Diamond],
                    ['speed', 'Speed', Gauge],
                    ['color', 'Color', SunMedium],
                    ['keymask', 'Mask', Scissors],
                  ] as [ClipSubTab, string, typeof Sliders][]
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`inspector-subtab-${id}`}
                    onClick={() => setClipSubTab(id)}
                    className={`flex flex-col items-center gap-0.5 rounded-lg py-1 text-[10px] font-medium transition ${
                      clipSubTab === id
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-3 w-3" aria-hidden="true" />
                    {label}
                  </button>
                ))}
              </div>

              {/* BASIC SUB-TAB */}
              {clipSubTab === 'basic' && (
                <>
                  {/* Text Editor */}
                  {selectedClip.source.kind === 'text' && (
                    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Typography &amp; Text Animation
                      </p>
                      <textarea
                        data-testid="text-clip-editor"
                        aria-label="Text content"
                        rows={2}
                        value={selectedClip.source.text.text}
                        onChange={(e) =>
                          updateTextPayload({ text: e.target.value }, 'Edit text', 'text-content')
                        }
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />

                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-slate-500">
                            Size ({selectedClip.source.text.fontSize}px)
                          </span>
                          <input
                            type="range"
                            min={16}
                            max={160}
                            value={selectedClip.source.text.fontSize}
                            onChange={(e) =>
                              updateTextPayload(
                                { fontSize: Number(e.target.value) },
                                'Change font size',
                                'text-size',
                              )
                            }
                            className="accent-amber-500"
                          />
                        </label>

                        <label className="flex flex-col gap-0.5">
                          <span className="text-[10px] text-slate-500">
                            Curve Arc ({selectedClip.source.text.curveRadius})
                          </span>
                          <input
                            type="range"
                            min={-300}
                            max={300}
                            step={10}
                            value={selectedClip.source.text.curveRadius}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              const radius = Math.abs(raw) < 40 ? 0 : raw;
                              updateTextPayload(
                                { curveRadius: radius },
                                'Adjust curved text',
                                'text-curve',
                              );
                            }}
                            className="accent-amber-500"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                        <label className="flex flex-col gap-0.5">
                          <span className="text-slate-500">In Anim</span>
                          <select
                            value={String(textAnimEffect?.params.inPreset ?? 'none')}
                            onChange={(e) =>
                              upsertClipEffect(
                                'text-anim',
                                { inPreset: e.target.value },
                                'Set text In animation',
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="none">None</option>
                            <option value="fade-up">Fade Up</option>
                            <option value="pop-bounce">Pop Bounce</option>
                            <option value="slide-left">Slide Left</option>
                            <option value="kinetic-zoom">Kinetic Zoom</option>
                            <option value="typewriter">Typewriter</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-slate-500">Out Anim</span>
                          <select
                            value={String(textAnimEffect?.params.outPreset ?? 'none')}
                            onChange={(e) =>
                              upsertClipEffect(
                                'text-anim',
                                { outPreset: e.target.value },
                                'Set text Out animation',
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="none">None</option>
                            <option value="fade-down">Fade Down</option>
                            <option value="zoom-out">Zoom Out</option>
                            <option value="slide-right">Slide Right</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-slate-500">Loop</span>
                          <select
                            value={String(textAnimEffect?.params.loopPreset ?? 'none')}
                            onChange={(e) =>
                              upsertClipEffect(
                                'text-anim',
                                { loopPreset: e.target.value },
                                'Set text Loop animation',
                              )
                            }
                            className="rounded border border-slate-300 bg-white px-1 py-1 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="none">None</option>
                            <option value="float">Float</option>
                            <option value="pulse">Pulse</option>
                            <option value="wiggle">Wiggle</option>
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1 text-[10px]">
                          Color
                          <input
                            type="color"
                            value={selectedClip.source.text.color}
                            onChange={(e) =>
                              updateTextPayload(
                                { color: e.target.value, gradient: undefined },
                                'Change text color',
                                'text-color',
                              )
                            }
                            className="h-5 w-6 cursor-pointer rounded border-0 bg-transparent"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[10px]">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedClip.source.text.backgroundColor)}
                            onChange={(e) =>
                              updateTextPayload(
                                {
                                  backgroundColor: e.target.checked
                                    ? 'rgba(15, 23, 42, 0.78)'
                                    : undefined,
                                },
                                'Toggle text background',
                              )
                            }
                            className="accent-amber-500"
                          />
                          Bg Box
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateTextPayload(
                              {
                                italic:
                                  selectedClip.source.kind === 'text'
                                    ? !selectedClip.source.text.italic
                                    : false,
                              },
                              'Toggle italic',
                            )
                          }
                          aria-label="Toggle italic"
                          className={`rounded p-1 ${
                            selectedClip.source.text.italic
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <Italic className="h-3 w-3" />
                        </button>
                        <div className="ml-auto flex gap-0.5">
                          {(
                            [
                              ['left', AlignLeft],
                              ['center', AlignCenter],
                              ['right', AlignRight],
                            ] as [TextAlignment, typeof AlignLeft][]
                          ).map(([align, Icon]) => (
                            <button
                              key={align}
                              type="button"
                              aria-label={`Align ${align}`}
                              onClick={() => updateTextPayload({ align }, `Align ${align}`)}
                              className={`rounded p-1 ${
                                selectedClip.source.kind === 'text' &&
                                selectedClip.source.text.align === align
                                  ? 'bg-amber-500 text-slate-950'
                                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              <Icon className="h-3 w-3" />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Transform + Blend Mode */}
                  {isVisualClip && (
                    <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                          Transform &amp; Blend
                        </p>
                        <select
                          aria-label="Blend mode"
                          data-testid="blend-mode-select"
                          value={selectedClip.blendMode}
                          onChange={(e) =>
                            updateSelectedClip(
                              (c) => ({ ...c, blendMode: e.target.value as BlendMode }),
                              `Set blend mode "${e.target.value}"`,
                            )
                          }
                          className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] capitalize dark:border-slate-700 dark:bg-slate-950"
                        >
                          {BLEND_MODES.map((m) => (
                            <option key={m} value={m}>
                              Blend: {m}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            ['Pos X', 'transform.x', selectedClip.transform.x, -0.6, 0.6, 0.01],
                            ['Pos Y', 'transform.y', selectedClip.transform.y, -0.6, 0.6, 0.01],
                            ['Scale', 'transform.scaleX', selectedClip.transform.scaleX, 0.1, 3, 0.02],
                            ['Rotate', 'transform.rotation', selectedClip.transform.rotation, -180, 180, 1],
                            ['Opacity', 'transform.opacity', selectedClip.transform.opacity, 0, 1, 0.01],
                          ] as const
                        ).map(([label, prop, val, min, max, step]) => (
                          <div key={prop} className="flex flex-col gap-0.5">
                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span>
                                {label} ({prop === 'transform.rotation' ? `${Math.round(val)}°` : val.toFixed(2)})
                              </span>
                              <button
                                type="button"
                                title={`Keyframe ${label} at playhead`}
                                onClick={() => addKeyframeNow(prop, val)}
                                className={`rounded p-0.5 transition ${
                                  selectedClip.keyframes[prop]?.length
                                    ? 'text-amber-500'
                                    : 'text-slate-400 hover:text-amber-500'
                                }`}
                              >
                                <Diamond className="h-3 w-3" />
                              </button>
                            </div>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={val}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                updateSelectedClip(
                                  (c) => {
                                    if (prop === 'transform.scaleX') {
                                      return { ...c, transform: { ...c.transform, scaleX: n, scaleY: n } };
                                    }
                                    const key = prop.split('.')[1] as keyof Clip['transform'];
                                    return { ...c, transform: { ...c.transform, [key]: n } };
                                  },
                                  `Adjust ${label}`,
                                  prop,
                                );
                              }}
                              className="accent-amber-500"
                            />
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedClip(
                              (c) => ({ ...c, transform: { ...c.transform, flipH: !c.transform.flipH } }),
                              'Flip Horizontal',
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium ${
                            selectedClip.transform.flipH
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <FlipHorizontal2 className="h-3 w-3" /> Flip H
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedClip(
                              (c) => ({ ...c, transform: { ...c.transform, flipV: !c.transform.flipV } }),
                              'Flip Vertical',
                            )
                          }
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-medium ${
                            selectedClip.transform.flipV
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          <FlipVertical2 className="h-3 w-3" /> Flip V
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Effects / Filters / Transitions Stack */}
                  {(selectedClip.effects.length > 0 ||
                    selectedClip.transitionIn ||
                    selectedClip.transitionOut) && (
                    <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-violet-500">
                        Active Stack
                      </p>
                      {selectedClip.transitionIn && (
                        <div className="flex items-center justify-between rounded bg-cyan-500/10 px-2 py-1 text-[10px]">
                          <span>In: {selectedClip.transitionIn.type} ({selectedClip.transitionIn.duration}s)</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedClip((c) => ({ ...c, transitionIn: null }), 'Remove In transition')
                            }
                            className="text-rose-500 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                      {selectedClip.transitionOut && (
                        <div className="flex items-center justify-between rounded bg-cyan-500/10 px-2 py-1 text-[10px]">
                          <span>Out: {selectedClip.transitionOut.type} ({selectedClip.transitionOut.duration}s)</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedClip((c) => ({ ...c, transitionOut: null }), 'Remove Out transition')
                            }
                            className="text-rose-500 hover:underline"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                      {selectedClip.effects.map((fx) => (
                        <div
                          key={fx.id}
                          className="flex flex-col gap-1 rounded bg-slate-100 px-2 py-1.5 text-[10px] dark:bg-slate-800/70"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">
                              {String(fx.params.name ?? fx.params.title ?? fx.type)}
                            </span>
                            <button
                              type="button"
                              aria-label="Remove effect"
                              onClick={() => removeEffectById(fx.id)}
                              className="text-rose-500 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                          {typeof fx.params.intensity === 'number' && (
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.02}
                              value={fx.params.intensity}
                              onChange={(e) =>
                                updateSelectedClip(
                                  (c) => ({
                                    ...c,
                                    effects: c.effects.map((item) =>
                                      item.id === fx.id
                                        ? {
                                            ...item,
                                            params: {
                                              ...item.params,
                                              intensity: Number(e.target.value),
                                            },
                                          }
                                        : item,
                                    ),
                                  }),
                                  'Adjust effect intensity',
                                  `fx-int-${fx.id}`,
                                )
                              }
                              className="accent-violet-500"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Audio Volume, EBU R128, 5-Band EQ, Denoise & Voice Changer */}
                  {hasAudioControls && (
                    <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                          Audio DSP Suite
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedClip(
                              (c) => ({ ...c, volume: { ...c.volume, muted: !c.volume.muted } }),
                              selectedClip.volume.muted ? 'Unmute clip' : 'Mute clip',
                            )
                          }
                          className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[10px] dark:bg-slate-800"
                        >
                          {selectedClip.volume.muted ? (
                            <><VolumeX className="h-3 w-3 text-rose-500" /> Muted</>
                          ) : (
                            <><Volume2 className="h-3 w-3 text-emerald-500" /> Active</>
                          )}
                        </button>
                      </div>

                      <label className="flex flex-col gap-0.5">
                        <div className="flex items-center justify-between text-[10px] text-slate-500">
                          <span>Volume ({Math.round(selectedClip.volume.gain * 100)}%)</span>
                          <button
                            type="button"
                            onClick={() => addKeyframeNow('volume.gain', selectedClip.volume.gain)}
                            className="text-amber-500"
                            title="Keyframe Volume"
                          >
                            <Diamond className="h-3 w-3" />
                          </button>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2.5}
                          step={0.05}
                          value={selectedClip.volume.gain}
                          onChange={(e) =>
                            updateSelectedClip(
                              (c) => ({ ...c, volume: { ...c.volume, gain: Number(e.target.value) } }),
                              'Adjust Volume',
                              'volume',
                            )
                          }
                          className="accent-emerald-500"
                        />
                      </label>

                      {/* EBU R128 Normalization */}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="normalize-lufs-14"
                          onClick={() => void handleNormalizeLufs(-14)}
                          className="flex-1 rounded bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                        >
                          EBU R128 (-14 LUFS)
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleNormalizeLufs(-23)}
                          className="flex-1 rounded bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
                        >
                          Broadcast (-23)
                        </button>
                      </div>
                      {lufsStatus && (
                        <p className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                          {lufsStatus}
                        </p>
                      )}

                      {/* Spectral-Gate Noise Reduction */}
                      <div className="flex flex-col gap-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                        <div className="flex items-center justify-between text-[10px]">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">
                            Noise Reduction (STFT Wiener)
                          </span>
                          <input
                            type="checkbox"
                            data-testid="audio-denoise-toggle"
                            checked={Boolean(
                              selectedClip.effects.find((e) => e.type === 'audio-denoise' && e.enabled),
                            )}
                            onChange={(e) => {
                              if (e.target.checked) {
                                upsertClipEffect(
                                  'audio-denoise',
                                  { name: 'Noise Reduction', strength: 0.65 },
                                  'Enable Noise Reduction',
                                );
                              } else {
                                const dn = selectedClip.effects.find((x) => x.type === 'audio-denoise');
                                if (dn) removeEffectById(dn.id);
                              }
                            }}
                            className="accent-emerald-500"
                          />
                        </div>
                        {selectedClip.effects.some((e) => e.type === 'audio-denoise' && e.enabled) && (
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={getNumericEffectParam(selectedClip.effects, 'audio-denoise', 'strength', 0.65)}
                            onChange={(e) =>
                              upsertClipEffect(
                                'audio-denoise',
                                { strength: Number(e.target.value) },
                                'Adjust Denoise Strength',
                                'denoise-str',
                              )
                            }
                            className="accent-emerald-500"
                          />
                        )}
                      </div>

                      {/* 5-Band Parametric Equalizer */}
                      <div className="flex flex-col gap-1 border-t border-slate-200 pt-2 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          5-Band Equalizer (dB)
                        </span>
                        <div className="grid grid-cols-5 gap-1 text-center font-mono text-[9px] text-slate-500">
                          {(
                            [
                              ['100', 'low'],
                              ['320', 'lowMid'],
                              ['1k', 'mid'],
                              ['3.2k', 'highMid'],
                              ['8k', 'high'],
                            ] as const
                          ).map(([label, key]) => {
                            const db = getNumericEffectParam(selectedClip.effects, 'audio-eq', key, 0);
                            return (
                              <label key={key} className="flex flex-col items-center gap-0.5">
                                <span>{db > 0 ? `+${db}` : db}</span>
                                <input
                                  type="range"
                                  min={-12}
                                  max={12}
                                  step={1}
                                  value={db}
                                  onChange={(e) =>
                                    upsertClipEffect(
                                      'audio-eq',
                                      { name: '5-Band EQ', [key]: Number(e.target.value) },
                                      `Adjust EQ ${label}Hz`,
                                      `eq-${key}`,
                                    )
                                  }
                                  className="w-full accent-emerald-500"
                                />
                                <span>{label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      {/* Voice Changer (AudioWorklet) */}
                      <div className="flex flex-col gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                        <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          Voice Changer (AudioWorklet)
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {VOICE_PRESETS.map((vp) => {
                            const activePreset =
                              selectedClip.effects.find((e) => e.type === 'voice-fx')?.params
                                .preset ?? 'natural';
                            return (
                              <button
                                key={vp.id}
                                type="button"
                                data-testid={`voice-preset-${vp.id}`}
                                onClick={() =>
                                  upsertClipEffect(
                                    'voice-fx',
                                    {
                                      name: `Voice: ${vp.label}`,
                                      preset: vp.id,
                                      pitchSemitones: vp.pitchSemitones,
                                    },
                                    `Set voice preset "${vp.label}"`,
                                  )
                                }
                                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  activePreset === vp.id
                                    ? 'bg-emerald-500 text-slate-950'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {vp.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* KEYFRAMES & BEZIER CURVE SUB-TAB */}
              {clipSubTab === 'keyframes' && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      aria-label="Keyframe property"
                      value={kfProperty}
                      onChange={(e) => {
                        setKfProperty(e.target.value);
                        setSelectedKfId(null);
                      }}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="transform.x">Position X</option>
                      <option value="transform.y">Position Y</option>
                      <option value="transform.scaleX">Scale X</option>
                      <option value="transform.scaleY">Scale Y</option>
                      <option value="transform.rotation">Rotation</option>
                      <option value="transform.opacity">Opacity</option>
                      <option value="volume.gain">Volume Gain</option>
                      <option value="mask.x">Mask X</option>
                      <option value="mask.y">Mask Y</option>
                      <option value="mask.width">Mask Width</option>
                      <option value="mask.height">Mask Height</option>
                      <option value="mask.feather">Mask Feather</option>
                    </select>
                    <button
                      type="button"
                      data-testid="add-keyframe-btn"
                      onClick={() => addKeyframeNow(kfProperty, currentPropertyValue(kfProperty))}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      <Diamond className="h-3 w-3" />+ Key
                    </button>
                  </div>

                  {kfList.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      No keyframes on <code>{kfProperty}</code> yet. Click <strong>+ Key</strong> to
                      pin a value at the current playhead.
                    </p>
                  ) : (
                    <>
                      <div className="flex max-h-28 flex-col gap-1 overflow-y-auto">
                        {kfList.map((kf) => (
                          <div
                            key={kf.id}
                            className={`flex items-center justify-between rounded-lg px-2 py-1 text-[11px] ${
                              activeKf?.id === kf.id
                                ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                                : 'bg-slate-100 dark:bg-slate-800/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedKfId(kf.id);
                                setCurrentTime(selectedClip.timelineStart + kf.time);
                              }}
                              className="flex flex-1 items-center justify-between text-left font-mono"
                            >
                              <span>@{kf.time.toFixed(2)}s</span>
                              <span>val: {kf.value.toFixed(2)}</span>
                              <span className="text-[9px] uppercase opacity-75">{kf.easing}</span>
                            </button>
                            <button
                              type="button"
                              aria-label="Delete keyframe"
                              onClick={() =>
                                dispatch(
                                  new RemoveKeyframeCommand(selectedClip.id, kfProperty, kf.id),
                                )
                              }
                              className="ml-2 text-rose-500 hover:text-rose-400"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {activeKf && (
                        <BezierCurveEditor
                          easing={activeKf.easing}
                          bezier={activeKf.bezier ?? [0.42, 0, 0.58, 1]}
                          onChangeEasing={(nextEasing, nextBezier) =>
                            dispatch(
                              new UpsertKeyframeCommand(selectedClip.id, kfProperty, {
                                id: activeKf.id,
                                time: activeKf.time,
                                value: activeKf.value,
                                easing: nextEasing,
                                bezier: nextBezier,
                              }),
                            )
                          }
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {/* SPEED CURVE SUB-TAB */}
              {clipSubTab === 'speed' && (
                <div className="rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <SpeedCurveEditor
                    speed={selectedClip.speed}
                    onChange={(nextSpeed, mergeKey) =>
                      updateSelectedClip(
                        (c) => ({ ...c, speed: nextSpeed }),
                        'Update clip speed',
                        mergeKey,
                      )
                    }
                  />
                </div>
              )}

              {/* COLOR GRADING + HSL + CURVES + .CUBE LUT SUB-TAB */}
              {clipSubTab === 'color' && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
                      Adjustments, HSL &amp; .cube LUT
                    </p>
                    <input
                      ref={lutInputRef}
                      type="file"
                      accept=".cube,text/plain"
                      data-testid="cube-lut-input"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          void handleImportCubeLut(f);
                          e.target.value = '';
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => lutInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
                    >
                      <Upload className="h-3 w-3" />
                      .cube LUT
                    </button>
                  </div>

                  {lutError && (
                    <p className="rounded bg-rose-500/10 px-2 py-1 text-[10px] text-rose-500">
                      {lutError}
                    </p>
                  )}

                  {lutEffect && (
                    <div className="flex items-center justify-between rounded-lg bg-cyan-500/10 px-2 py-1.5 text-[10px]">
                      <span className="truncate font-semibold">
                        LUT: {String(lutEffect.params.title ?? '3D LUT')} ({String(lutEffect.params.size)}³)
                      </span>
                      <button
                        type="button"
                        onClick={() => removeEffectById(lutEffect.id)}
                        className="text-rose-500"
                      >
                        Remove
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
                    {(
                      [
                        ['Exposure', 'exposure', 0, -2, 2, 0.05],
                        ['Brightness', 'brightness', 0, -0.5, 0.5, 0.02],
                        ['Contrast', 'contrast', 1, 0.2, 2.2, 0.02],
                        ['Saturation', 'saturation', 1, 0, 2.5, 0.02],
                        ['Highlights', 'highlights', 0, -1, 1, 0.02],
                        ['Shadows', 'shadows', 0, -1, 1, 0.02],
                        ['Temp', 'temperature', 0, -1, 1, 0.02],
                        ['Tint', 'tint', 0, -1, 1, 0.02],
                        ['Vignette', 'vignette', 0, 0, 1, 0.02],
                        ['Sharpen', 'sharpen', 0, 0, 1, 0.02],
                        ['Grain', 'grain', 0, 0, 1, 0.02],
                        ['HSL Hue', 'hslHue', 0, -0.5, 0.5, 0.01],
                        ['HSL Sat', 'hslSat', 0, -1, 1, 0.02],
                        ['HSL Lum', 'hslLum', 0, -1, 1, 0.02],
                        ['Curve Low', 'curveShadow', 0, -0.5, 0.5, 0.02],
                        ['Curve Mid', 'curveMid', 0, -0.5, 0.5, 0.02],
                      ] as const
                    ).map(([label, key, defVal, min, max, step]) => {
                      const val = getNumericEffectParam(
                        selectedClip.effects,
                        'color-adjust',
                        key,
                        defVal,
                      );
                      return (
                        <label key={key} className="flex flex-col gap-0.5">
                          <span className="flex justify-between text-[10px] text-slate-500">
                            <span>{label}</span>
                            <span className="font-mono">{val.toFixed(2)}</span>
                          </span>
                          <input
                            type="range"
                            min={min}
                            max={max}
                            step={step}
                            value={val}
                            onChange={(e) =>
                              upsertClipEffect(
                                'color-adjust',
                                { [key]: Number(e.target.value) },
                                `Adjust ${label}`,
                                `color-${key}`,
                              )
                            }
                            className="accent-amber-500"
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* CHROMA KEY & 7-SHAPE MASK SUB-TAB */}
              {clipSubTab === 'keymask' && (
                <div className="flex flex-col gap-2.5">
                  {/* Chroma Key */}
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-500">
                        Chroma Key
                      </p>
                      <label className="flex items-center gap-1.5 text-[10px]">
                        <input
                          type="checkbox"
                          data-testid="chroma-key-toggle"
                          checked={Boolean(chromaEffect?.enabled)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              upsertClipEffect(
                                'chroma-key',
                                {
                                  keyColor: '#00ff00',
                                  similarity: 0.25,
                                  smoothness: 0.12,
                                  spillSuppression: 0.5,
                                },
                                'Enable Chroma Key',
                              );
                            } else if (chromaEffect) {
                              removeEffectById(chromaEffect.id);
                            }
                          }}
                          className="accent-emerald-500"
                        />
                        Enable
                      </label>
                    </div>

                    {chromaEffect && (
                      <div className="flex flex-col gap-1.5">
                        <label className="flex items-center justify-between text-[10px]">
                          <span className="text-slate-500">Key Color</span>
                          <input
                            type="color"
                            value={String(chromaEffect.params.keyColor ?? '#00ff00')}
                            onChange={(e) =>
                              upsertClipEffect(
                                'chroma-key',
                                { keyColor: e.target.value },
                                'Pick Chroma Key Color',
                                'chroma-col',
                              )
                            }
                            className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
                          />
                        </label>
                        {(
                          [
                            ['Similarity', 'similarity', 0.25, 0.01, 0.7],
                            ['Smoothness', 'smoothness', 0.12, 0.01, 0.5],
                            ['Spill Suppress', 'spillSuppression', 0.5, 0, 1],
                          ] as const
                        ).map(([label, key, defVal, min, max]) => {
                          const v = getNumericEffectParam(
                            selectedClip.effects,
                            'chroma-key',
                            key,
                            defVal,
                          );
                          return (
                            <label key={key} className="flex flex-col gap-0.5">
                              <span className="flex justify-between text-[10px] text-slate-500">
                                <span>{label}</span>
                                <span className="font-mono">{v.toFixed(2)}</span>
                              </span>
                              <input
                                type="range"
                                min={min}
                                max={max}
                                step={0.01}
                                value={v}
                                onChange={(e) =>
                                  upsertClipEffect(
                                    'chroma-key',
                                    { [key]: Number(e.target.value) },
                                    `Adjust Chroma ${label}`,
                                    `chroma-${key}`,
                                  )
                                }
                                className="accent-emerald-500"
                              />
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Masks (All 7 Shapes) */}
                  <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-cyan-500">
                        Mask Shape
                      </p>
                      {selectedClip.mask && (
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedClip((c) => ({ ...c, mask: null }), 'Clear mask')
                          }
                          className="text-[10px] text-rose-500 hover:underline"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {MASK_SHAPES.map((shape) => (
                        <button
                          key={shape}
                          type="button"
                          data-testid={`mask-shape-${shape}`}
                          onClick={() => {
                            const nextMask: MaskConfig = {
                              shape,
                              x: selectedClip.mask?.x ?? 0,
                              y: selectedClip.mask?.y ?? 0,
                              width: selectedClip.mask?.width ?? 0.78,
                              height: selectedClip.mask?.height ?? 0.78,
                              rotation: selectedClip.mask?.rotation ?? 0,
                              feather: selectedClip.mask?.feather ?? 0.08,
                              invert: selectedClip.mask?.invert ?? false,
                              bezierPoints:
                                shape === 'bezier'
                                  ? (selectedClip.mask?.bezierPoints ?? DEFAULT_BEZIER_MASK_POINTS)
                                  : undefined,
                            };
                            updateSelectedClip(
                              (c) => ({ ...c, mask: nextMask }),
                              `Set ${shape} mask`,
                            );
                          }}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize ${
                            selectedClip.mask?.shape === shape
                              ? 'bg-cyan-500 text-slate-950'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {shape}
                        </button>
                      ))}
                    </div>

                    {selectedClip.mask && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {(
                          [
                            ['Width', 'width', selectedClip.mask.width, 0.1, 1.4, 0.02],
                            ['Height', 'height', selectedClip.mask.height, 0.1, 1.4, 0.02],
                            ['Feather', 'feather', selectedClip.mask.feather, 0, 1, 0.02],
                            ['Rotation', 'rotation', selectedClip.mask.rotation, -180, 180, 1],
                          ] as const
                        ).map(([label, key, val, min, max, step]) => (
                          <label key={key} className="flex flex-col gap-0.5">
                            <span className="text-[10px] text-slate-500">
                              {label} ({val.toFixed(key === 'rotation' ? 0 : 2)})
                            </span>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={val}
                              onChange={(e) =>
                                updateSelectedClip(
                                  (c) =>
                                    c.mask
                                      ? { ...c, mask: { ...c.mask, [key]: Number(e.target.value) } }
                                      : c,
                                  `Adjust Mask ${label}`,
                                  `mask-${key}`,
                                )
                              }
                              className="accent-cyan-500"
                            />
                          </label>
                        ))}
                        <label className="col-span-2 flex items-center gap-1.5 text-[10px]">
                          <input
                            type="checkbox"
                            checked={selectedClip.mask.invert}
                            onChange={(e) =>
                              updateSelectedClip(
                                (c) =>
                                  c.mask
                                    ? { ...c, mask: { ...c.mask, invert: e.target.checked } }
                                    : c,
                                'Toggle Mask Invert',
                              )
                            }
                            className="accent-cyan-500"
                          />
                          Invert Mask
                        </label>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Project Canvas Tab */}
      {activeTab === 'project' && (
        <div className="flex flex-col gap-3 text-xs">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Aspect Ratio
            </p>
            <div className="flex flex-wrap gap-1.5">
              {RATIO_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleAspectChange(preset)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    project.canvas.aspectRatio === preset
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Project Frame Rate
            </p>
            <div className="flex gap-1.5">
              {[24, 30, 60].map((fpsVal) => (
                <button
                  key={fpsVal}
                  type="button"
                  onClick={() => dispatch(new UpdateCanvasCommand({ fps: fpsVal }))}
                  className={`rounded-md px-3 py-1 text-xs font-medium ${
                    project.canvas.fps === fpsVal
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {fpsVal} fps
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* History Tab */}
      {activeTab === 'history' && (
        <div className="grid max-h-[340px] grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2">
          <div>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Undo Stack ({undoEntries.length})
            </h3>
            {undoEntries.length === 0 ? (
              <p className="text-xs text-slate-500">No commands executed yet.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {[...undoEntries].reverse().map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
                  >
                    <div className="font-medium">{entry.label}</div>
                    <div className="font-mono text-[10px] opacity-60">{entry.type}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Redo Stack ({redoEntries.length})
            </h3>
            {redoEntries.length === 0 ? (
              <p className="text-xs text-slate-500">Redo stack is empty.</p>
            ) : (
              <ul className="space-y-1 text-xs">
                {[...redoEntries].reverse().map((entry) => (
                  <li
                    key={entry.id}
                    className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-slate-500 dark:bg-slate-800/40 dark:text-slate-400"
                  >
                    <div className="font-medium">{entry.label}</div>
                    <div className="font-mono text-[10px] opacity-60">{entry.type}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* JSON Tab */}
      {activeTab === 'json' && (
        <pre
          data-testid="project-json-view"
          className="max-h-[340px] overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-cyan-200"
        >
          {serializeProject(project, true)}
        </pre>
      )}
    </aside>
  );
}
