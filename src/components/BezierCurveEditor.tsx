import { useRef } from 'react';
import { EasingPreset } from '@/model';

interface BezierCurveEditorProps {
  easing: EasingPreset;
  bezier: [number, number, number, number];
  onChangeEasing: (easing: EasingPreset, bezier?: [number, number, number, number]) => void;
}

const PRESET_CURVES: Record<
  Exclude<EasingPreset, 'bezier' | 'hold'>,
  [number, number, number, number]
> = {
  linear: [0, 0, 1, 1],
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1],
};

const EASING_OPTIONS: EasingPreset[] = [
  'linear',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'hold',
  'bezier',
];

export function BezierCurveEditor({
  easing,
  bezier,
  onChangeEasing,
}: BezierCurveEditorProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const activeBezier: [number, number, number, number] =
    easing === 'bezier'
      ? bezier
      : easing === 'hold'
        ? [0, 0, 1, 0]
        : PRESET_CURVES[easing];

  const [x1, y1, x2, y2] = activeBezier;
  const pad = 16;
  const size = 140;
  const toSvgX = (x: number) => pad + x * size;
  const toSvgY = (y: number) => pad + (1 - y) * size;

  const startHandleDrag = (which: 1 | 2) => (e: React.PointerEvent) => {
    e.preventDefault();
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();

    const updatePoint = (clientX: number, clientY: number) => {
      const rx = ((clientX - rect.left) / rect.width) * (size + pad * 2);
      const ry = ((clientY - rect.top) / rect.height) * (size + pad * 2);
      const nx = Math.max(0, Math.min(1, Number(((rx - pad) / size).toFixed(2))));
      const ny = Math.max(-0.4, Math.min(1.4, Number((1 - (ry - pad) / size).toFixed(2))));
      const next: [number, number, number, number] =
        which === 1 ? [nx, ny, x2, y2] : [x1, y1, nx, ny];
      onChangeEasing('bezier', next);
    };

    updatePoint(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updatePoint(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const viewSize = size + pad * 2;
  const pathD =
    easing === 'hold'
      ? `M ${toSvgX(0)} ${toSvgY(0)} L ${toSvgX(1)} ${toSvgY(0)} L ${toSvgX(1)} ${toSvgY(1)}`
      : `M ${toSvgX(0)} ${toSvgY(0)} C ${toSvgX(x1)} ${toSvgY(y1)}, ${toSvgX(x2)} ${toSvgY(y2)}, ${toSvgX(1)} ${toSvgY(1)}`;

  return (
    <div className="flex flex-col gap-2" data-testid="bezier-curve-editor">
      <div className="flex flex-wrap gap-1">
        {EASING_OPTIONS.map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() =>
              onChangeEasing(
                preset,
                preset === 'bezier'
                  ? activeBezier
                  : preset === 'hold'
                    ? undefined
                    : PRESET_CURVES[preset],
              )
            }
            className={`rounded px-2 py-0.5 text-[10px] font-medium capitalize transition ${
              easing === preset
                ? 'bg-amber-500 text-slate-950'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {preset}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewSize} ${viewSize}`}
          className="h-36 w-36 shrink-0 rounded-xl border border-slate-200 bg-slate-950 select-none dark:border-slate-700"
        >
          {/* Grid */}
          <rect
            x={pad}
            y={pad}
            width={size}
            height={size}
            fill="none"
            stroke="#1e293b"
            strokeWidth={1}
          />
          <line
            x1={pad}
            y1={pad + size / 2}
            x2={pad + size}
            y2={pad + size / 2}
            stroke="#1e293b"
            strokeDasharray="3 3"
          />
          <line
            x1={pad + size / 2}
            y1={pad}
            x2={pad + size / 2}
            y2={pad + size}
            stroke="#1e293b"
            strokeDasharray="3 3"
          />
          {/* Linear guide */}
          <line
            x1={toSvgX(0)}
            y1={toSvgY(0)}
            x2={toSvgX(1)}
            y2={toSvgY(1)}
            stroke="#334155"
            strokeWidth={1}
          />

          {/* Handle stems */}
          {easing !== 'hold' && (
            <>
              <line
                x1={toSvgX(0)}
                y1={toSvgY(0)}
                x2={toSvgX(x1)}
                y2={toSvgY(y1)}
                stroke="#f59e0b"
                strokeWidth={1.2}
                strokeOpacity={0.7}
              />
              <line
                x1={toSvgX(1)}
                y1={toSvgY(1)}
                x2={toSvgX(x2)}
                y2={toSvgY(y2)}
                stroke="#22d3ee"
                strokeWidth={1.2}
                strokeOpacity={0.7}
              />
            </>
          )}

          {/* Curve */}
          <path d={pathD} fill="none" stroke="#f8fafc" strokeWidth={2.5} strokeLinecap="round" />

          {/* Draggable control points */}
          {easing !== 'hold' && (
            <>
              <circle
                cx={toSvgX(x1)}
                cy={toSvgY(y1)}
                r={6}
                fill="#f59e0b"
                stroke="#0f172a"
                strokeWidth={2}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={startHandleDrag(1)}
              />
              <circle
                cx={toSvgX(x2)}
                cy={toSvgY(y2)}
                r={6}
                fill="#22d3ee"
                stroke="#0f172a"
                strokeWidth={2}
                className="cursor-grab active:cursor-grabbing"
                onPointerDown={startHandleDrag(2)}
              />
            </>
          )}
        </svg>

        <div className="flex flex-col gap-1 font-mono text-[10px] text-slate-500 dark:text-slate-400">
          <div className="font-sans text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            Cubic Bezier
          </div>
          <div>P1: ({x1.toFixed(2)}, {y1.toFixed(2)})</div>
          <div>P2: ({x2.toFixed(2)}, {y2.toFixed(2)})</div>
          <div className="pt-1 font-sans text-[10px] opacity-80">
            Drag amber &amp; cyan handles to customize timing curve.
          </div>
        </div>
      </div>
    </div>
  );
}
