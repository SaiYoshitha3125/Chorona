import { useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  Sparkles,
  Palette,
  Shuffle,
  Smile,
  LayoutTemplate,
  Search,
  Upload,
  Check,
  Music,
  Bot,
} from 'lucide-react';
import {
  EFFECTS_CATALOG,
  EFFECT_CATEGORIES,
  FILTERS_CATALOG,
  FILTER_CATEGORIES,
  ProjectTemplate,
  STICKERS_CATALOG,
  TEMPLATES_CATALOG,
  TEMPLATE_CATEGORIES,
  TRANSITIONS_CATALOG,
  TRANSITION_CATEGORIES,
  createEffectInstanceFromCatalog,
  createFilterEffectInstance,
  createTransitionConfig,
  instantiateTemplate,
} from '@/catalog';
import { Clip, createClip, createTrack } from '@/model';
import {
  AddClipCommand,
  AddTrackCommand,
  BatchCommand,
  UpdateClipCommand,
} from '@/commands';
import { AudioSuitePanel } from '@/components/AudioSuitePanel';
import { CaptionsAiPanel } from '@/components/CaptionsAiPanel';
import { MediaPool } from '@/components/MediaPool';
import { useEditorStore } from '@/store/useEditorStore';

export type LibraryTab =
  | 'media'
  | 'audio'
  | 'ai'
  | 'effects'
  | 'filters'
  | 'transitions'
  | 'stickers'
  | 'templates';

interface CreativeLibraryProps {
  initialTab?: LibraryTab;
}

export function CreativeLibrary({ initialTab = 'media' }: CreativeLibraryProps = {}) {
  const project = useEditorStore((s) => s.project);
  const currentTime = useEditorStore((s) => s.currentTime);
  const selectedClipId = useEditorStore((s) => s.selectedClipId);
  const dispatch = useEditorStore((s) => s.dispatch);
  const selectClip = useEditorStore((s) => s.selectClip);
  const loadProject = useEditorStore((s) => s.loadProject);

  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const [search, setSearch] = useState('');
  const [fxCategory, setFxCategory] = useState<string>('All');
  const [fltCategory, setFltCategory] = useState<string>('All');
  const [trnCategory, setTrnCategory] = useState<string>('All');
  const [trnTarget, setTrnTarget] = useState<'in' | 'out'>('in');
  const [tplCategory, setTplCategory] = useState<string>('All');

  // Template Remake dialog state
  const [remakeTemplate, setRemakeTemplate] = useState<ProjectTemplate | null>(null);
  const [remakeHeadline, setRemakeHeadline] = useState('');
  const [remakeSubline, setRemakeSubline] = useState('');
  const [remakeMediaId, setRemakeMediaId] = useState('');
  const lottieInputRef = useRef<HTMLInputElement | null>(null);

  const selectedClip = useMemo<Clip | null>(() => {
    for (const track of project.tracks) {
      const found = track.clips.find((c) => c.id === selectedClipId);
      if (found) return found;
    }
    return null;
  }, [project.tracks, selectedClipId]);

  const filteredEffects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return EFFECTS_CATALOG.filter((fx) => {
      if (fxCategory !== 'All' && fx.category !== fxCategory) return false;
      if (q && !fx.name.toLowerCase().includes(q) && !fx.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [search, fxCategory]);

  const filteredFilters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FILTERS_CATALOG.filter((f) => {
      if (fltCategory !== 'All' && f.category !== fltCategory) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [search, fltCategory]);

  const filteredTransitions = useMemo(() => {
    return TRANSITIONS_CATALOG.filter((t) => trnCategory === 'All' || t.category === trnCategory);
  }, [trnCategory]);

  const filteredTemplates = useMemo(() => {
    return TEMPLATES_CATALOG.filter((t) => tplCategory === 'All' || t.category === tplCategory);
  }, [tplCategory]);

  const applyGlslEffect = (fxItem: (typeof EFFECTS_CATALOG)[number]) => {
    const instance = createEffectInstanceFromCatalog(fxItem);
    if (selectedClip) {
      dispatch(
        new UpdateClipCommand(
          selectedClip.id,
          (clip) => ({
            ...clip,
            effects: [
              ...clip.effects.filter((e) => e.type !== 'glsl-fx'),
              instance,
            ],
          }),
          { label: `Apply effect "${fxItem.name}"` },
        ),
      );
      return;
    }

    // No clip selected -> place on an Effect track covering currentTime
    let fxTrack = project.tracks.find((t) => t.type === 'effect' && !t.locked);
    const cmds = [];
    if (!fxTrack) {
      fxTrack = createTrack('effect', project.tracks.length, { name: 'Effects' });
      cmds.push(new AddTrackCommand(fxTrack));
    }
    const clip = createClip({
      trackId: fxTrack.id,
      type: 'effect',
      name: fxItem.name,
      source: { kind: 'effect' },
      timelineStart: Math.max(0, currentTime),
      duration: 4,
      effects: [instance],
    });
    cmds.push(new AddClipCommand(clip));
    dispatch(cmds.length === 1 ? cmds[0] : new BatchCommand(`Add effect "${fxItem.name}"`, cmds));
    selectClip(clip.id);
  };

  const applyFilter = (fltItem: (typeof FILTERS_CATALOG)[number]) => {
    const instance = createFilterEffectInstance(fltItem, 1);
    if (selectedClip) {
      dispatch(
        new UpdateClipCommand(
          selectedClip.id,
          (clip) => ({
            ...clip,
            effects: [...clip.effects.filter((e) => e.type !== 'filter'), instance],
          }),
          { label: `Apply filter "${fltItem.name}"` },
        ),
      );
      return;
    }

    let adjTrack = project.tracks.find((t) => t.type === 'adjustment' && !t.locked);
    const cmds = [];
    if (!adjTrack) {
      adjTrack = createTrack('adjustment', project.tracks.length, { name: 'Adjustment' });
      cmds.push(new AddTrackCommand(adjTrack));
    }
    const clip = createClip({
      trackId: adjTrack.id,
      type: 'adjustment',
      name: fltItem.name,
      source: { kind: 'adjustment' },
      timelineStart: Math.max(0, currentTime),
      duration: 5,
      effects: [instance],
    });
    cmds.push(new AddClipCommand(clip));
    dispatch(cmds.length === 1 ? cmds[0] : new BatchCommand(`Add filter "${fltItem.name}"`, cmds));
    selectClip(clip.id);
  };

  const applyTransition = (trnItem: (typeof TRANSITIONS_CATALOG)[number]) => {
    if (!selectedClip) return;
    const cfg = createTransitionConfig(trnItem);
    dispatch(
      new UpdateClipCommand(
        selectedClip.id,
        (clip) =>
          trnTarget === 'in'
            ? { ...clip, transitionIn: cfg }
            : { ...clip, transitionOut: cfg },
        { label: `Set ${trnTarget === 'in' ? 'In' : 'Out'} transition "${trnItem.name}"` },
      ),
    );
  };

  const addStickerClip = (name: string, payload: (typeof STICKERS_CATALOG)[number]['payload']) => {
    let stkTrack = project.tracks.find((t) => t.type === 'sticker' && !t.locked);
    const cmds = [];
    if (!stkTrack) {
      stkTrack = createTrack('sticker', project.tracks.length, { name: 'Stickers' });
      cmds.push(new AddTrackCommand(stkTrack));
    }
    const clip = createClip({
      trackId: stkTrack.id,
      type: 'sticker',
      name,
      source: { kind: 'sticker', sticker: payload },
      timelineStart: Math.max(0, currentTime),
      duration: 4,
      transform: { x: 0, y: 0 },
    });
    cmds.push(new AddClipCommand(clip));
    dispatch(cmds.length === 1 ? cmds[0] : new BatchCommand(`Add sticker "${name}"`, cmds));
    selectClip(clip.id);
  };

  const handleImportLottieJson = async (file: File) => {
    const text = await file.text();
    try {
      const parsed = JSON.parse(text) as { w?: number; h?: number };
      addStickerClip(file.name.replace(/\.json$/i, ''), {
        kind: 'lottie',
        value: text,
        width: typeof parsed.w === 'number' ? Math.min(512, parsed.w) : 256,
        height: typeof parsed.h === 'number' ? Math.min(512, parsed.h) : 256,
      });
    } catch {
      // Ignore malformed JSON
    }
  };

  const openRemake = (tpl: ProjectTemplate) => {
    setRemakeTemplate(tpl);
    setRemakeHeadline(tpl.placeholders.find((p) => p.id === 'text_headline')?.defaultValue ?? '');
    setRemakeSubline(tpl.placeholders.find((p) => p.id === 'text_subline')?.defaultValue ?? '');
    setRemakeMediaId('');
  };

  const confirmRemake = () => {
    if (!remakeTemplate) return;
    const chosenAsset = remakeMediaId ? project.mediaAssets[remakeMediaId] : undefined;
    const built = instantiateTemplate(remakeTemplate, {
      textValues: {
        text_headline: remakeHeadline,
        text_subline: remakeSubline,
      },
      mediaAssets: chosenAsset ? { media_main: chosenAsset } : undefined,
    });
    // Preserve already-imported media assets in the new remade project
    built.mediaAssets = { ...project.mediaAssets, ...built.mediaAssets };
    loadProject(built);
    setRemakeTemplate(null);
  };

  const navItems: [LibraryTab, string, typeof FolderOpen][] = [
    ['media', 'Media', FolderOpen],
    ['audio', 'Audio', Music],
    ['ai', 'AI & Cap', Bot],
    ['effects', 'Effects', Sparkles],
    ['filters', 'Filters', Palette],
    ['transitions', 'Trans.', Shuffle],
    ['stickers', 'Stickers', Smile],
    ['templates', 'Templates', LayoutTemplate],
  ];

  return (
    <div className="flex h-full flex-col gap-2">
      {/* Compact Library Navigation Bar (4x2 grid) */}
      <nav
        aria-label="Creative Library"
        className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        {navItems.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            data-testid={`lib-tab-${id}`}
            onClick={() => {
              setTab(id);
              setSearch('');
            }}
            className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium transition ${
              tab === id
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {tab === 'media' && <MediaPool />}
      {tab === 'audio' && <AudioSuitePanel />}
      {tab === 'ai' && <CaptionsAiPanel />}

      {/* 105 GLSL Effects Browser */}
      {tab === 'effects' && (
        <section
          aria-label="GLSL Effects Library"
          className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-slate-700 dark:text-slate-200">
              GLSL Effects ({EFFECTS_CATALOG.length})
            </h2>
            <span className="text-[10px] text-slate-500">
              {selectedClip ? `Target: ${selectedClip.name}` : 'Adds Effect clip'}
            </span>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              placeholder="Search 105 effects…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-2 pl-8 text-xs dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {['All', ...EFFECT_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFxCategory(cat)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  fxCategory === cat
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="grid max-h-[290px] grid-cols-2 gap-1.5 overflow-y-auto pr-1">
            {filteredEffects.map((fx) => (
              <button
                key={fx.id}
                type="button"
                data-testid={`apply-fx-${fx.id}`}
                onClick={() => applyGlslEffect(fx)}
                className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left transition hover:border-amber-500/60 hover:bg-amber-500/10 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  {fx.name}
                </span>
                <span className="text-[9px] text-slate-500">{fx.category}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 44 Cinematic Filters Browser */}
      {tab === 'filters' && (
        <section
          aria-label="Cinematic Filters Library"
          className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-slate-700 dark:text-slate-200">
              Cinematic Filters ({FILTERS_CATALOG.length})
            </h2>
            <span className="text-[10px] text-slate-500">
              {selectedClip ? `Target: ${selectedClip.name}` : 'Adds Adjustment clip'}
            </span>
          </div>
          <div className="flex flex-wrap gap-1">
            {['All', ...FILTER_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFltCategory(cat)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  fltCategory === cat
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="grid max-h-[320px] grid-cols-2 gap-1.5 overflow-y-auto pr-1">
            {filteredFilters.map((flt) => (
              <button
                key={flt.id}
                type="button"
                data-testid={`apply-flt-${flt.id}`}
                onClick={() => applyFilter(flt)}
                className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-left transition hover:border-amber-500/60 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <span
                  className="h-7 w-7 shrink-0 rounded-md shadow-inner"
                  style={{
                    background: `linear-gradient(135deg, ${flt.swatch[0]}, ${flt.swatch[1]})`,
                  }}
                />
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                    {flt.name}
                  </div>
                  <div className="text-[9px] text-slate-500">{flt.category}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 32 GPU Transitions Browser */}
      {tab === 'transitions' && (
        <section
          aria-label="Transitions Library"
          className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-slate-700 dark:text-slate-200">
              Transitions ({TRANSITIONS_CATALOG.length})
            </h2>
            <div className="flex gap-1">
              {(['in', 'out'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setTrnTarget(dir)}
                  className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    trnTarget === dir
                      ? 'bg-cyan-500 text-slate-950'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800'
                  }`}
                >
                  {dir}
                </button>
              ))}
            </div>
          </div>

          {!selectedClip && (
            <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
              Select a clip on the timeline to apply a transition.
            </p>
          )}

          <div className="flex flex-wrap gap-1">
            {['All', ...TRANSITION_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTrnCategory(cat)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  trnCategory === cat
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid max-h-[300px] grid-cols-2 gap-1.5 overflow-y-auto pr-1">
            {filteredTransitions.map((trn) => (
              <button
                key={trn.type}
                type="button"
                disabled={!selectedClip}
                data-testid={`apply-trn-${trn.type}`}
                onClick={() => applyTransition(trn)}
                className="flex flex-col items-start rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-left transition hover:border-cyan-500/60 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-950/70"
              >
                <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  {trn.name}
                </span>
                <span className="font-mono text-[9px] text-slate-500">
                  {trn.defaultDuration}s • {trn.category}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Stickers, Emoji, SVG Badges & Lottie */}
      {tab === 'stickers' && (
        <section
          aria-label="Stickers and Lottie Library"
          className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-slate-700 dark:text-slate-200">
              Stickers &amp; Lottie
            </h2>
            <input
              ref={lottieInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void handleImportLottieJson(file);
                  e.target.value = '';
                }
              }}
            />
            <button
              type="button"
              onClick={() => lottieInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2 py-1 text-[10px] font-semibold text-cyan-700 hover:bg-cyan-500/25 dark:text-cyan-300"
            >
              <Upload className="h-3 w-3" aria-hidden="true" />
              Lottie .json
            </button>
          </div>

          <div className="grid max-h-[340px] grid-cols-3 gap-1.5 overflow-y-auto pr-1">
            {STICKERS_CATALOG.map((stk) => (
              <button
                key={stk.id}
                type="button"
                data-testid={`add-sticker-${stk.id}`}
                onClick={() => addStickerClip(stk.name, stk.payload)}
                className="flex flex-col items-center justify-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-2 text-center transition hover:border-amber-500/60 dark:border-slate-800 dark:bg-slate-950/70"
              >
                {stk.payload.kind === 'emoji' ? (
                  <span className="text-2xl leading-none">{stk.payload.value}</span>
                ) : (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300">
                    {stk.payload.kind}
                  </span>
                )}
                <span className="w-full truncate text-[10px] text-slate-600 dark:text-slate-300">
                  {stk.name}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 24 Original Templates + Remake Action */}
      {tab === 'templates' && (
        <section
          aria-label="Templates Gallery"
          className="flex flex-1 flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/80"
        >
          <div className="flex items-center justify-between text-xs">
            <h2 className="font-semibold text-slate-700 dark:text-slate-200">
              Templates ({TEMPLATES_CATALOG.length})
            </h2>
            <span className="text-[10px] text-emerald-600 dark:text-emerald-400">
              100% Free Originals
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {['All', ...TEMPLATE_CATEGORIES].map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTplCategory(cat)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  tplCategory === cat
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          {remakeTemplate ? (
            <div
              data-testid="template-remake-panel"
              className="flex flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-700 dark:text-amber-300">
                  Remake: {remakeTemplate.name}
                </span>
                <button
                  type="button"
                  onClick={() => setRemakeTemplate(null)}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  Back
                </button>
              </div>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-500">Headline Text</span>
                <input
                  type="text"
                  data-testid="remake-headline-input"
                  value={remakeHeadline}
                  onChange={(e) => setRemakeHeadline(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-500">Subtitle Text</span>
                <input
                  type="text"
                  value={remakeSubline}
                  onChange={(e) => setRemakeSubline(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[10px] text-slate-500">Replace Media Placeholder</span>
                <select
                  value={remakeMediaId}
                  onChange={(e) => setRemakeMediaId(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Use stylized placeholder card</option>
                  {Object.values(project.mediaAssets)
                    .filter((a) => a.kind !== 'audio')
                    .map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.name} ({asset.kind})
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                data-testid="confirm-remake-btn"
                onClick={confirmRemake}
                className="mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                Create Remake Project
              </button>
            </div>
          ) : (
            <div className="flex max-h-[320px] flex-col gap-2 overflow-y-auto pr-1">
              {filteredTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg font-mono text-[10px] font-bold text-white shadow"
                    style={{
                      background: `linear-gradient(135deg, ${tpl.accentGradient[0]}, ${tpl.accentGradient[1]})`,
                    }}
                  >
                    {tpl.aspectRatio}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {tpl.name}
                    </div>
                    <div className="truncate text-[10px] text-slate-500">{tpl.description}</div>
                  </div>
                  <button
                    type="button"
                    data-testid={`remake-tpl-${tpl.id}`}
                    onClick={() => openRemake(tpl)}
                    className="shrink-0 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                  >
                    Remake
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
