import { useState } from 'react';
import type { HistogramBucket } from '../lib/types';

interface LatencyHistogramProps {
  buckets: HistogramBucket[];
  thresholdMs?: number;
  p50?: number;
  p95?: number;
  p99?: number;
  height?: number;
}

export function LatencyHistogram({
  buckets,
  thresholdMs = 50,
  p50,
  p95,
  p99,
  height = 240,
}: LatencyHistogramProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (buckets.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-md border border-dashed border-slate-200 bg-slate-50/70 px-6 text-sm text-slate-500"
        style={{ height }}
      >
        Run latency probes to generate a cold-start distribution histogram.
      </div>
    );
  }

  const width = 760;
  const padLeft = 44;
  const padRight = 24;
  const padTop = 34;
  const padBottom = 38;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  const minMs = buckets[0].startMs;
  const maxMs = buckets[buckets.length - 1].endMs;
  const spanMs = Math.max(1, maxMs - minMs);

  const msToX = (ms: number) => padLeft + ((ms - minMs) / spanMs) * plotW;
  const showThreshold = thresholdMs >= minMs && thresholdMs <= maxMs;
  const barGap = 4;
  const barW = Math.max(6, plotW / buckets.length - barGap);

  const yTicks = 4;
  const activeBucket = hoveredIdx !== null ? buckets[hoveredIdx] : null;

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#1D4ED8]" aria-hidden="true" />
            <span>At or under {thresholdMs} ms</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-[#B45309]" aria-hidden="true" />
            <span>Over {thresholdMs} ms</span>
          </span>
        </div>
        <div className="font-mono tabular-nums text-slate-500 min-h-[16px]">
          {activeBucket
            ? `${activeBucket.label} ms · ${activeBucket.count} runs`
            : 'Hover a bar to inspect bin count'}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label="Cold-start latency histogram in milliseconds"
      >
        {/* Horizontal gridlines */}
        {Array.from({ length: yTicks + 1 }, (_, i) => {
          const val = Math.round((maxCount / yTicks) * i);
          const y = padTop + plotH - (val / maxCount) * plotH;
          return (
            <g key={i}>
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

        {/* Bars */}
        {buckets.map((b, i) => {
          const barH = b.count === 0 ? 0 : Math.max(2, (b.count / maxCount) * plotH);
          const x = padLeft + i * (plotW / buckets.length) + barGap / 2;
          const y = padTop + plotH - barH;
          const isHovered = hoveredIdx === i;
          const fill = b.aboveBudget
            ? isHovered
              ? '#92400E'
              : '#D97706'
            : isHovered
              ? '#1E40AF'
              : '#1D4ED8';

          return (
            <g
              key={`${b.startMs}-${i}`}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <rect
                x={x}
                y={padTop}
                width={barW}
                height={plotH}
                fill={isHovered ? 'rgba(15, 23, 42, 0.04)' : 'transparent'}
              />
              {barH > 0 && (
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={barH}
                  rx="2"
                  fill={fill}
                  style={{ transition: 'opacity 140ms ease' }}
                />
              )}
              {(i === 0 || i === buckets.length - 1 || i % 2 === 0) && (
                <text
                  x={x + barW / 2}
                  y={height - 16}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px]"
                >
                  {Math.round(b.startMs)}
                </text>
              )}
            </g>
          );
        })}

        {/* X axis unit label */}
        <text
          x={width - padRight}
          y={height - 4}
          textAnchor="end"
          className="fill-slate-400 font-mono text-[10px]"
        >
          ms
        </text>

        {/* Percentile markers */}
        {typeof p50 === 'number' && p50 >= minMs && p50 <= maxMs && (
          <g>
            <line
              x1={msToX(p50)}
              x2={msToX(p50)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#0F172A"
              strokeWidth="1.25"
              strokeDasharray="3 3"
            />
            <text
              x={msToX(p50)}
              y={padTop - 8}
              textAnchor="middle"
              className="fill-slate-900 font-mono text-[10px] font-semibold"
            >
              p50 {p50.toFixed(1)}
            </text>
          </g>
        )}

        {typeof p95 === 'number' && p95 >= minMs && p95 <= maxMs && (
          <g>
            <line
              x1={msToX(p95)}
              x2={msToX(p95)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#475569"
              strokeWidth="1.25"
              strokeDasharray="2 2"
            />
            <text
              x={Math.min(width - padRight - 22, msToX(p95))}
              y={padTop - 8}
              textAnchor="middle"
              className="fill-slate-600 font-mono text-[10px]"
            >
              p95 {p95.toFixed(1)}
            </text>
          </g>
        )}

        {typeof p99 === 'number' && p99 >= minMs && p99 <= maxMs && Math.abs(p99 - (p95 ?? 0)) > spanMs * 0.09 && (
          <g>
            <line
              x1={msToX(p99)}
              x2={msToX(p99)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#64748B"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <text
              x={Math.min(width - padRight - 20, msToX(p99))}
              y={padTop - 19}
              textAnchor="middle"
              className="fill-slate-500 font-mono text-[9px]"
            >
              p99 {p99.toFixed(1)}
            </text>
          </g>
        )}

        {/* 50ms budget target line */}
        {showThreshold && (
          <g>
            <line
              x1={msToX(thresholdMs)}
              x2={msToX(thresholdMs)}
              y1={padTop}
              y2={padTop + plotH}
              stroke="#B91C1C"
              strokeWidth="1.5"
              strokeDasharray="4 3"
            />
            <text
              x={Math.min(width - padRight - 36, msToX(thresholdMs) + 4)}
              y={padTop + 12}
              className="fill-[#B91C1C] font-mono text-[10px] font-semibold"
            >
              {thresholdMs}ms target
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
