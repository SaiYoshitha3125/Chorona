import { useEffect, useRef, useState } from 'react';
import {
  X,
  Type,
  Square,
  Circle,
  Star,
  Image as ImageIcon,
  Download,
  Trash2,
  Eye,
  EyeOff,
  ArrowUp,
  ArrowDown,
  UserCheck,
  FileText,
  Film,
} from 'lucide-react';
import type KonvaType from 'konva';
import {
  DESIGN_PRESETS,
  DESIGN_TEMPLATES,
  DesignLayer,
  DesignPreset,
  instantiateDesignTemplate,
} from '@/design';
import { computeFallbackForegroundMask } from '@/ai';
import { triggerBlobDownload } from '@/export';
import { createId } from '@/model';

interface DesignModeModalProps {
  open: boolean;
  onClose: () => void;
  onSendToMediaPool?: (file: File) => Promise<void>;
}

const PREVIEW_MAX_W = 640;
const PREVIEW_MAX_H = 440;

export function DesignModeModal({
  open,
  onClose,
  onSendToMediaPool,
}: DesignModeModalProps) {
  const initial = instantiateDesignTemplate(DESIGN_TEMPLATES[0]);
  const [preset, setPreset] = useState<DesignPreset>(initial.preset);
  const [bgColor, setBgColor] = useState<string>(initial.backgroundColor);
  const [layers, setLayers] = useState<DesignLayer[]>(initial.layers);
  const [selectedId, setSelectedId] = useState<string | null>(initial.layers[2]?.id ?? null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [konvaLoaded, setKonvaLoaded] = useState(false);

  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const konvaRef = useRef<typeof KonvaType | null>(null);
  const stageRef = useRef<KonvaType.Stage | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const scale = Math.min(PREVIEW_MAX_W / preset.width, PREVIEW_MAX_H / preset.height);
  const stageW = Math.round(preset.width * scale);
  const stageH = Math.round(preset.height * scale);

  // Lazy-load Konva only when Design Mode opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    void import('konva').then((mod) => {
      if (!active) return;
      konvaRef.current = (mod.default ?? mod) as typeof KonvaType;
      setKonvaLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [open]);

  // Rebuild Konva Stage scene whenever layers, bg, preset, or selection change
  useEffect(() => {
    if (!open || !konvaLoaded || !konvaRef.current || !stageContainerRef.current) return;

    const Konva = konvaRef.current;
    stageRef.current?.destroy();

    const stage = new Konva.Stage({
      container: stageContainerRef.current,
      width: stageW,
      height: stageH,
      scaleX: scale,
      scaleY: scale,
    });
    stageRef.current = stage;

    const layerNode = new Konva.Layer();
    stage.add(layerNode);

    // Canvas Background
    const bgRect = new Konva.Rect({
      x: 0,
      y: 0,
      width: preset.width,
      height: preset.height,
      fill: bgColor,
      listening: true,
    });
    bgRect.on('click tap', () => setSelectedId(null));
    layerNode.add(bgRect);

    const transformer = new Konva.Transformer({
      rotateEnabled: true,
      borderStroke: '#f59e0b',
      anchorStroke: '#f59e0b',
      anchorFill: '#090d16',
    });

    let selectedKonvaNode: KonvaType.Node | null = null;

    const attachCommon = (node: KonvaType.Node, item: DesignLayer) => {
      node.on('click tap', (ev) => {
        ev.cancelBubble = true;
        setSelectedId(item.id);
      });
      node.on('dragend', () => {
        setLayers((prev) =>
          prev.map((l) =>
            l.id === item.id
              ? { ...l, x: Math.round(node.x()), y: Math.round(node.y()) }
              : l,
          ),
        );
      });
      node.on('transformend', () => {
        const sx = node.scaleX();
        const sy = node.scaleY();
        node.scaleX(1);
        node.scaleY(1);
        setLayers((prev) =>
          prev.map((l) =>
            l.id === item.id
              ? {
                  ...l,
                  x: Math.round(node.x()),
                  y: Math.round(node.y()),
                  width: Math.max(20, Math.round(l.width * sx)),
                  height: Math.max(20, Math.round(l.height * sy)),
                  rotation: Math.round(node.rotation()),
                }
              : l,
          ),
        );
      });
      if (item.id === selectedId) {
        selectedKonvaNode = node;
      }
    };

    for (const item of layers) {
      if (!item.visible) continue;

      if (item.kind === 'rect') {
        const node = new Konva.Rect({
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: item.rotation,
          opacity: item.opacity,
          fill: item.fill,
          stroke: item.stroke,
          strokeWidth: item.strokeWidth ?? 0,
          cornerRadius: item.cornerRadius ?? 0,
          draggable: true,
        });
        attachCommon(node, item);
        layerNode.add(node);
      } else if (item.kind === 'circle') {
        const node = new Konva.Ellipse({
          x: item.x,
          y: item.y,
          radiusX: item.width * 0.5,
          radiusY: item.height * 0.5,
          rotation: item.rotation,
          opacity: item.opacity,
          fill: item.fill,
          draggable: true,
        });
        attachCommon(node, item);
        layerNode.add(node);
      } else if (item.kind === 'star') {
        const node = new Konva.Star({
          x: item.x,
          y: item.y,
          numPoints: 5,
          innerRadius: item.width * 0.25,
          outerRadius: item.width * 0.5,
          rotation: item.rotation,
          opacity: item.opacity,
          fill: item.fill,
          draggable: true,
        });
        attachCommon(node, item);
        layerNode.add(node);
      } else if (item.kind === 'text') {
        const node = new Konva.Text({
          x: item.x,
          y: item.y,
          width: item.width,
          rotation: item.rotation,
          opacity: item.opacity,
          text: item.text ?? 'Headline',
          fontSize: item.fontSize ?? 72,
          fontStyle: item.fontStyle ?? 'bold',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fill: item.fill,
          draggable: true,
        });
        attachCommon(node, item);
        layerNode.add(node);
      } else if (item.kind === 'image' && item.imageDataUrl) {
        const imgObj = new Image();
        const kImg = new Konva.Image({
          x: item.x,
          y: item.y,
          width: item.width,
          height: item.height,
          rotation: item.rotation,
          opacity: item.opacity,
          image: imgObj,
          draggable: true,
        });
        attachCommon(kImg, item);
        layerNode.add(kImg);
        imgObj.onload = () => {
          layerNode.batchDraw();
        };
        imgObj.src = item.imageDataUrl;
      }
    }

    if (selectedKonvaNode) {
      transformer.nodes([selectedKonvaNode]);
      layerNode.add(transformer);
    }

    layerNode.draw();

    return () => {
      stage.destroy();
      stageRef.current = null;
    };
  }, [open, konvaLoaded, layers, bgColor, preset, selectedId, scale, stageW, stageH]);

  if (!open) return null;

  const selectedLayer = layers.find((l) => l.id === selectedId) ?? null;

  const updateLayer = (id: string, patch: Partial<DesignLayer>) => {
    setLayers((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const addLayer = (kind: Exclude<DesignLayer['kind'], 'image'>) => {
    const id = createId('dly');
    const base: DesignLayer = {
      id,
      name: `${kind[0].toUpperCase()}${kind.slice(1)} ${layers.length + 1}`,
      kind,
      x: Math.round(preset.width * 0.25),
      y: Math.round(preset.height * 0.28),
      width: kind === 'text' ? 520 : 280,
      height: kind === 'text' ? 140 : 280,
      rotation: 0,
      opacity: 1,
      visible: true,
      fill: kind === 'text' ? '#ffffff' : '#22d3ee',
      cornerRadius: kind === 'rect' ? 24 : 0,
      text: kind === 'text' ? 'NEW HEADLINE' : undefined,
      fontSize: kind === 'text' ? 76 : undefined,
      fontStyle: 'bold',
    };
    setLayers((prev) => [...prev, base]);
    setSelectedId(id);
  };

  const handleUploadImageLayer = async (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const id = createId('dly');
      setLayers((prev) => [
        ...prev,
        {
          id,
          name: file.name,
          kind: 'image',
          x: Math.round(preset.width * 0.2),
          y: Math.round(preset.height * 0.15),
          width: Math.round(preset.width * 0.55),
          height: Math.round(preset.height * 0.55),
          rotation: 0,
          opacity: 1,
          visible: true,
          fill: '#ffffff',
          imageDataUrl: dataUrl,
        },
      ]);
      setSelectedId(id);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImageBg = async () => {
    if (!selectedLayer || selectedLayer.kind !== 'image' || !selectedLayer.imageDataUrl) return;
    const img = new Image();
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = selectedLayer.imageDataUrl!;
    });
    const w = Math.min(512, img.naturalWidth || 256);
    const h = Math.min(512, img.naturalHeight || 256);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const mask = computeFallbackForegroundMask(imgData.data, w, h, 0.4);
    for (let i = 0; i < mask.length; i++) {
      imgData.data[i * 4 + 3] = Math.round(imgData.data[i * 4 + 3] * mask[i]);
    }
    ctx.putImageData(imgData, 0, 0);
    updateLayer(selectedLayer.id, { imageDataUrl: canvas.toDataURL('image/png') });
    setStatusMsg('Removed background from selected image layer.');
  };

  const moveLayerOrder = (id: string, dir: -1 | 1) => {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      const nextIdx = idx + dir;
      if (idx === -1 || nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const renderCleanDataUrl = (mimeType: 'image/png' | 'image/jpeg'): string | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    // Temporarily clear selection transformer before exporting clean pixels
    const transformers = stage.find('Transformer');
    transformers.forEach((tr) => tr.visible(false));
    stage.draw();
    const dataUrl = stage.toDataURL({
      mimeType,
      quality: 0.92,
      pixelRatio: 1 / scale,
    });
    transformers.forEach((tr) => tr.visible(true));
    stage.draw();
    return dataUrl;
  };

  const handleExportRaster = async (format: 'png' | 'jpg') => {
    const mime = format === 'png' ? 'image/png' : 'image/jpeg';
    const dataUrl = renderCleanDataUrl(mime);
    if (!dataUrl) return;
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const msg = await triggerBlobDownload(blob, `chorona-${preset.id}.${format}`);
    setStatusMsg(msg);
  };

  const handleExportPdf = async () => {
    const dataUrl = renderCleanDataUrl('image/jpeg');
    if (!dataUrl) return;
    const { jsPDF } = await import('jspdf');
    const orientation = preset.width >= preset.height ? 'landscape' : 'portrait';
    const doc = new jsPDF({
      orientation,
      unit: 'px',
      format: [preset.width, preset.height],
    });
    doc.addImage(dataUrl, 'JPEG', 0, 0, preset.width, preset.height);
    const pdfBlob = doc.output('blob');
    const msg = await triggerBlobDownload(pdfBlob, `chorona-${preset.id}.pdf`);
    setStatusMsg(msg);
  };

  const handleSendToTimeline = async () => {
    if (!onSendToMediaPool) return;
    const dataUrl = renderCleanDataUrl('image/png');
    if (!dataUrl) return;
    const resp = await fetch(dataUrl);
    const blob = await resp.blob();
    const file = new File([blob], `design-${preset.id}.png`, { type: 'image/png' });
    await onSendToMediaPool(file);
    setStatusMsg('Sent design PNG directly to your Media Pool!');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Design Mode Studio"
      data-testid="design-mode-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col gap-3 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-amber-500 px-2 py-1 text-xs font-bold text-slate-950">
              Design Mode
            </span>
            <span className="text-sm font-bold">Thumbnails &amp; Posters (Konva + PDF)</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {DESIGN_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium ${
                  preset.id === p.id
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {p.name} ({p.width}×{p.height})
              </button>
            ))}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Design Mode"
              className="ml-2 rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main 3-Column Studio */}
        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto lg:grid-cols-12">
          {/* Left: Tools & Templates */}
          <div className="flex flex-col gap-3 lg:col-span-3">
            <div className="rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Add Layer
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="design-add-text"
                  onClick={() => addLayer('text')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Type className="h-3.5 w-3.5 text-amber-500" /> Text
                </button>
                <button
                  type="button"
                  onClick={() => addLayer('rect')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Square className="h-3.5 w-3.5 text-cyan-500" /> Rect
                </button>
                <button
                  type="button"
                  onClick={() => addLayer('circle')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Circle className="h-3.5 w-3.5 text-rose-500" /> Circle
                </button>
                <button
                  type="button"
                  onClick={() => addLayer('star')}
                  className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-100 py-1.5 font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Star className="h-3.5 w-3.5 text-yellow-500" /> Star
                </button>
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void handleUploadImageLayer(f);
                      e.target.value = '';
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500/15 py-1.5 font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                >
                  <ImageIcon className="h-3.5 w-3.5" /> Add Image Layer
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-2.5 text-xs dark:border-slate-800">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Design Templates
              </p>
              <div className="flex flex-col gap-1.5">
                {DESIGN_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      const next = instantiateDesignTemplate(tpl);
                      setPreset(next.preset);
                      setBgColor(next.backgroundColor);
                      setLayers(next.layers);
                      setSelectedId(next.layers[0]?.id ?? null);
                    }}
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-left font-medium hover:border-amber-500/60 dark:border-slate-700"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
              <span>Canvas Background</span>
              <input
                type="color"
                value={bgColor}
                onChange={(e) => setBgColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
              />
            </label>
          </div>

          {/* Center: Interactive Konva Stage */}
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl bg-slate-950 p-3 ring-1 ring-slate-800 lg:col-span-6">
            <div
              ref={stageContainerRef}
              data-testid="design-konva-stage"
              className="overflow-hidden rounded-lg shadow-2xl ring-1 ring-slate-700"
              style={{ width: stageW, height: stageH }}
            />
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                data-testid="design-export-png"
                onClick={() => void handleExportRaster('png')}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Download className="h-3.5 w-3.5" /> PNG
              </button>
              <button
                type="button"
                onClick={() => void handleExportRaster('jpg')}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5" /> JPG
              </button>
              <button
                type="button"
                data-testid="design-export-pdf"
                onClick={() => void handleExportPdf()}
                className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              {onSendToMediaPool && (
                <button
                  type="button"
                  data-testid="design-send-to-video"
                  onClick={() => void handleSendToTimeline()}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/50 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/15"
                >
                  <Film className="h-3.5 w-3.5" /> Send to Media Pool
                </button>
              )}
            </div>
            {statusMsg && (
              <p data-testid="design-status" className="text-xs text-emerald-400">
                {statusMsg}
              </p>
            )}
          </div>

          {/* Right: Layer Properties & Stack */}
          <div className="flex flex-col gap-3 text-xs lg:col-span-3">
            {selectedLayer && (
              <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
                  Selected: {selectedLayer.name}
                </p>
                {selectedLayer.kind === 'text' && (
                  <>
                    <textarea
                      rows={2}
                      value={selectedLayer.text ?? ''}
                      onChange={(e) => updateLayer(selectedLayer.id, { text: e.target.value })}
                      className="rounded-lg border border-slate-300 bg-white p-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                      <span>Font Size ({selectedLayer.fontSize ?? 72}px)</span>
                      <input
                        type="range"
                        min={20}
                        max={180}
                        value={selectedLayer.fontSize ?? 72}
                        onChange={(e) =>
                          updateLayer(selectedLayer.id, { fontSize: Number(e.target.value) })
                        }
                        className="accent-amber-500"
                      />
                    </label>
                  </>
                )}
                {selectedLayer.kind !== 'image' && (
                  <label className="flex items-center justify-between text-[11px]">
                    <span>Fill Color</span>
                    <input
                      type="color"
                      value={selectedLayer.fill}
                      onChange={(e) => updateLayer(selectedLayer.id, { fill: e.target.value })}
                      className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
                    />
                  </label>
                )}
                {selectedLayer.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveImageBg()}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-500/15 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Remove Background
                  </button>
                )}
                <label className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                  <span>Opacity ({Math.round(selectedLayer.opacity * 100)}%)</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={selectedLayer.opacity}
                    onChange={(e) =>
                      updateLayer(selectedLayer.id, { opacity: Number(e.target.value) })
                    }
                    className="accent-amber-500"
                  />
                </label>
              </div>
            )}

            {/* Layer Manager */}
            <div className="flex flex-1 flex-col gap-1.5 rounded-xl border border-slate-200 p-2.5 dark:border-slate-800">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Layers ({layers.length})
              </p>
              <div className="flex max-h-[240px] flex-col gap-1 overflow-y-auto">
                {[...layers].reverse().map((l) => (
                  <div
                    key={l.id}
                    className={`flex items-center justify-between gap-1 rounded-lg px-2 py-1.5 ${
                      l.id === selectedId
                        ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200'
                        : 'bg-slate-100 dark:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedId(l.id)}
                      className="flex-1 truncate text-left font-medium"
                    >
                      {l.name}
                    </button>
                    <button
                      type="button"
                      aria-label="Move layer up"
                      onClick={() => moveLayerOrder(l.id, 1)}
                      className="p-0.5 text-slate-500 hover:text-slate-200"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Move layer down"
                      onClick={() => moveLayerOrder(l.id, -1)}
                      className="p-0.5 text-slate-500 hover:text-slate-200"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Toggle layer visibility"
                      onClick={() => updateLayer(l.id, { visible: !l.visible })}
                      className="p-0.5 text-slate-500"
                    >
                      {l.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3 text-rose-500" />}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete layer"
                      onClick={() => {
                        setLayers((prev) => prev.filter((item) => item.id !== l.id));
                        if (selectedId === l.id) setSelectedId(null);
                      }}
                      className="p-0.5 text-rose-500"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
