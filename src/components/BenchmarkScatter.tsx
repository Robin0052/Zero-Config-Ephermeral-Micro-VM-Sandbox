import type { BenchmarkPoint } from '../lib/types';

interface BenchmarkScatterProps {
  points: BenchmarkPoint[];
  thresholdMs?: number;
  height?: number;
}

export function BenchmarkScatter({
  points,
  thresholdMs = 50,
  height = 240,
}: BenchmarkScatterProps) {
  if (points.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-6 text-sm text-slate-500"
        style={{ height }}
      >
        Evaluation completion times will plot live as the benchmark runs.
      </div>
    );
  }

  const width = 760;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxX = Math.max(100, ...points.map((p) => p.finishedOffsetMs));
  const rawMaxY = Math.max(thresholdMs * 1.25, ...points.map((p) => p.coldStartMs));
  const maxY = Math.ceil(rawMaxY / 20) * 20;

  const toX = (t: number) => padLeft + (t / maxX) * plotW;
  const toY = (ms: number) => padTop + plotH - (ms / maxY) * plotH;

  const yTicks = 4;
  const xTicks = 5;

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#1D4ED8]" aria-hidden="true" />
            <span>≤ {thresholdMs} ms</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#D97706]" aria-hidden="true" />
            <span>&gt; {thresholdMs} ms</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2 w-2 rounded-full bg-[#B91C1C]" aria-hidden="true" />
            <span>Failed</span>
          </span>
        </div>
        <span className="font-mono tabular-nums text-slate-500">
          {points.length} evaluations plotted
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Live scatter plot of concurrent evaluation cold-start latency over elapsed time"
      >
        {Array.from({ length: yTicks + 1 }, (_, i) => {
          const val = Math.round((maxY / yTicks) * i);
          const y = toY(val);
          return (
            <g key={`y-${i}`}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke={i === 0 ? '#CBD5E1' : '#E2E8F0'}
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[10px]"
              >
                {val}
              </text>
            </g>
          );
        })}

        {Array.from({ length: xTicks + 1 }, (_, i) => {
          const val = (maxX / xTicks) * i;
          const x = toX(val);
          return (
            <text
              key={`x-${i}`}
              x={x}
              y={height - 16}
              textAnchor="middle"
              className="fill-slate-500 font-mono text-[10px]"
            >
              {(val / 1000).toFixed(1)}s
            </text>
          );
        })}

        {/* Threshold line */}
        <line
          x1={padLeft}
          x2={width - padRight}
          y1={toY(thresholdMs)}
          y2={toY(thresholdMs)}
          stroke="#B91C1C"
          strokeWidth="1.25"
          strokeDasharray="4 3"
        />
        <text
          x={width - padRight - 2}
          y={toY(thresholdMs) - 5}
          textAnchor="end"
          className="fill-[#B91C1C] font-mono text-[10px] font-semibold"
        >
          {thresholdMs}ms target
        </text>

        {/* Points */}
        {points.map((p) => {
          const fill = !p.ok ? '#B91C1C' : p.coldStartMs <= thresholdMs ? '#1D4ED8' : '#D97706';
          return (
            <circle
              key={p.index}
              cx={toX(p.finishedOffsetMs)}
              cy={toY(p.coldStartMs)}
              r={2.8}
              fill={fill}
              fillOpacity={0.78}
            >
              <title>{`#${p.index} · worker ${p.workerId} · cold ${p.coldStartMs}ms · total ${p.totalMs}ms`}</title>
            </circle>
          );
        })}

        <text
          x={width - padRight}
          y={height - 4}
          textAnchor="end"
          className="fill-slate-400 font-mono text-[10px]"
        >
          elapsed time
        </text>
      </svg>
    </div>
  );
}
