import { useRef } from 'react';
import {
  SPEED_CURVE_PRESETS,
  SmoothSlowMoMode,
  SpeedConfig,
  SpeedCurvePreset,
  SpeedPoint,
  getSpeedPresetPoints,
} from '@/model';

interface SpeedCurveEditorProps {
  speed: SpeedConfig;
  onChange: (nextSpeed: SpeedConfig, mergeKey?: string) => void;
}

const MAX_CURVE_SPEED = 6;

export function SpeedCurveEditor({ speed, onChange }: SpeedCurveEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const points: SpeedPoint[] =
    speed.curve.length >= 2
      ? speed.curve
      : [
          { position: 0, speed: Math.min(MAX_CURVE_SPEED, speed.rate) },
          { position: 0.5, speed: Math.min(MAX_CURVE_SPEED, speed.rate) },
          { position: 1, speed: Math.min(MAX_CURVE_SPEED, speed.rate) },
        ];

  const width = 240;
  const height = 110;
  const pad = 12;
  const toX = (pos: number) => pad + pos * (width - pad * 2);
  const toY = (spd: number) => {
    const norm = Math.max(0, Math.min(1, (spd - 0.1) / (MAX_CURVE_SPEED - 0.1)));
    return pad + (1 - norm) * (height - pad * 2);
  };

  const handleSelectPreset = (preset: SpeedCurvePreset) => {
    const pts = getSpeedPresetPoints(preset);
    onChange({
      ...speed,
      preset,
      curve: pts,
    });
  };

  const handleDragPoint = (index: number) => (e: React.PointerEvent) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();

    const update = (clientX: number, clientY: number) => {
      const rx = ((clientX - rect.left) / rect.width) * width;
      const ry = ((clientY - rect.top) / rect.height) * height;
      const newSpeed = Math.max(
        0.1,
        Math.min(
          MAX_CURVE_SPEED,
          Number((0.1 + (1 - (ry - pad) / (height - pad * 2)) * (MAX_CURVE_SPEED - 0.1)).toFixed(2)),
        ),
      );
      const nextCurve = points.map((pt, i) => {
        if (i !== index) return { ...pt };
        const minPos = i === 0 ? 0 : points[i - 1].position + 0.05;
        const maxPos = i === points.length - 1 ? 1 : points[i + 1].position - 0.05;
        const clampedPos =
          i === 0 || i === points.length - 1
            ? pt.position
            : Math.max(minPos, Math.min(maxPos, Number(((rx - pad) / (width - pad * 2)).toFixed(2))));
        return { position: clampedPos, speed: newSpeed };
      });
      onChange(
        {
          ...speed,
          preset: 'custom',
          curve: nextCurve,
        },
        'speed-curve',
      );
    };

    update(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => update(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const polyline = points.map((p) => `${toX(p.position)},${toY(p.speed)}`).join(' ');

  return (
    <div className="flex flex-col gap-2.5 text-xs" data-testid="speed-curve-editor">
      {/* Constant rate 0.1x to 100x (logarithmic feel via fine & fast ranges) */}
      <label className="flex flex-col gap-1">
        <div className="flex justify-between text-[11px] text-slate-500">
          <span>Playback Speed</span>
          <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">
            {speed.rate.toFixed(2)}×
          </span>
        </div>
        <input
          type="range"
          min={0.1}
          max={10}
          step={0.1}
          value={Math.min(10, speed.rate)}
          onChange={(e) =>
            onChange(
              { ...speed, rate: Number(e.target.value), preset: 'none', curve: [] },
              'speed-rate',
            )
          }
          className="accent-amber-500"
        />
        <div className="flex items-center gap-1">
          {[0.25, 0.5, 1, 2, 5, 20, 100].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onChange({ ...speed, rate: v, preset: 'none', curve: [] })}
              className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                Math.abs(speed.rate - v) < 0.01 && speed.curve.length === 0
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {v}x
            </button>
          ))}
        </div>
      </label>

      <div className="flex items-center gap-4">
        <label className="flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={speed.reverse}
            onChange={(e) => onChange({ ...speed, reverse: e.target.checked })}
            className="accent-amber-500"
          />
          Reverse
        </label>
        <label className="flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={speed.preservePitch}
            onChange={(e) => onChange({ ...speed, preservePitch: e.target.checked })}
            className="accent-amber-500"
          />
          Preserve Audio Pitch
        </label>
      </div>

      {/* Smooth Slow-Motion Interpolation */}
      <div className="flex flex-col gap-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Smooth Slow-Motion
        </span>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'none', label: 'Off' },
              { id: 'frame-blend', label: 'Frame Blend' },
              { id: 'optical-flow', label: 'Optical Flow' },
            ] as { id: SmoothSlowMoMode; label: string }[]
          ).map((mode) => {
            const active = (speed.smoothSlowMo ?? 'none') === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                data-testid={`slowmo-${mode.id}`}
                onClick={() => onChange({ ...speed, smoothSlowMo: mode.id })}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold transition ${
                  active
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Curve presets */}
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Speed Curve Presets
        </p>
        <div className="flex flex-wrap gap-1">
          {SPEED_CURVE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handleSelectPreset(preset.id)}
              title={preset.description}
              className={`rounded-md px-2 py-1 text-[10px] font-medium transition ${
                speed.preset === preset.id
                  ? 'bg-cyan-500 text-slate-950'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive SVG speed curve graph */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        className="w-full rounded-xl border border-slate-200 bg-slate-950 select-none dark:border-slate-700"
      >
        {/* 1.0x reference line */}
        <line
          x1={pad}
          y1={toY(1)}
          x2={width - pad}
          y2={toY(1)}
          stroke="#334155"
          strokeDasharray="4 3"
        />
        <text x={pad + 2} y={toY(1) - 3} fill="#64748b" fontSize={9} fontFamily="monospace">
          1.0x
        </text>
        <polyline
          points={polyline}
          fill="none"
          stroke="#22d3ee"
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
        {points.map((pt, idx) => (
          <circle
            key={idx}
            cx={toX(pt.position)}
            cy={toY(pt.speed)}
            r={5.5}
            fill="#f59e0b"
            stroke="#0f172a"
            strokeWidth={2}
            className="cursor-ns-resize"
            onPointerDown={handleDragPoint(idx)}
          />
        ))}
      </svg>
    </div>
  );
}
