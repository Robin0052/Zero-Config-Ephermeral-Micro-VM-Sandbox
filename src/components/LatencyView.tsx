import { Loader2, Play } from 'lucide-react';
import { formatMs } from '../lib/stats';
import type { LatencyRunResponse, SandboxRuntime } from '../lib/types';
import { LatencyHistogram } from './LatencyHistogram';

interface LatencyViewProps {
  runtime: SandboxRuntime;
  sampleCount: number;
  running: boolean;
  report: LatencyRunResponse | null;
  error: string | null;
  onRuntimeChange: (r: SandboxRuntime) => void;
  onSampleCountChange: (n: number) => void;
  onRunProbes: () => void;
}

export function LatencyView({
  runtime,
  sampleCount,
  running,
  report,
  error,
  onRuntimeChange,
  onSampleCountChange,
  onRunProbes,
}: LatencyViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Cold-Start Latency Histograms
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Measures true spawn-to-boot latency across fresh user, net, PID, IPC, and UTS namespaces with dropped capabilities and resource caps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="Latency probe runtime">
            <button
              type="button"
              onClick={() => onRuntimeChange('python')}
              className={`rounded-[4px] px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                runtime === 'python' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Python 3.11
            </button>
            <button
              type="button"
              onClick={() => onRuntimeChange('bash')}
              className={`rounded-[4px] px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                runtime === 'bash' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bash
            </button>
          </div>

          <label htmlFor="latency-sample-count" className="sr-only">
            Number of probes
          </label>
          <select
            id="latency-sample-count"
            value={sampleCount}
            onChange={(e) => onSampleCountChange(Number(e.target.value))}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
          >
            <option value={20}>20 probes</option>
            <option value={40}>40 probes</option>
            <option value={80}>80 probes</option>
          </select>

          <button
            type="button"
            onClick={onRunProbes}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{running ? 'Sampling…' : `Run ${sampleCount} Probes`}</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Percentile summary strip */}
      <section className="grid grid-cols-2 gap-px rounded-lg border border-slate-200 bg-slate-200 overflow-hidden sm:grid-cols-5">
        {[
          { label: 'p50 cold start', value: report ? formatMs(report.stats.p50) : '—', accent: report && report.stats.p50 <= 50 ? 'text-[#1D4ED8]' : 'text-slate-900' },
          { label: 'p95 cold start', value: report ? formatMs(report.stats.p95) : '—', accent: report && report.stats.p95 <= 50 ? 'text-[#1D4ED8]' : 'text-[#B45309]' },
          { label: 'p99 cold start', value: report ? formatMs(report.stats.p99) : '—', accent: 'text-slate-900' },
          { label: 'Mean cold start', value: report ? formatMs(report.stats.mean) : '—', accent: 'text-slate-900' },
          {
            label: 'Under 50 ms SLA',
            value: report ? `${report.stats.under50msPct.toFixed(1)}%` : '—',
            accent: report && report.stats.under50msPct >= 95 ? 'text-[#15803D]' : 'text-slate-900',
          },
        ].map((m) => (
          <div key={m.label} className="bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">{m.label}</div>
            <div className={`mt-1 font-mono text-xl font-semibold tabular-nums ${report ? m.accent : 'text-slate-300'}`}>
              {m.value}
            </div>
          </div>
        ))}
      </section>

      {/* Histogram */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Cold-start distribution</h2>
          {report && (
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {report.runtime} · n={report.stats.count} · min {formatMs(report.stats.min)} · max {formatMs(report.stats.max)} · wall {formatMs(report.wallDurationMs)}
            </span>
          )}
        </div>
        <LatencyHistogram
          buckets={report?.histogram ?? []}
          thresholdMs={50}
          p50={report?.stats.p50}
          p95={report?.stats.p95}
          p99={report?.stats.p99}
          height={260}
        />
      </section>

      {/* Sample breakdown table */}
      {report && report.samples.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">Individual probe measurements</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              Showing latest {Math.min(20, report.samples.length)} of {report.samples.length} runs
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="py-2 px-4 font-medium">Probe #</th>
                  <th className="py-2 px-4 font-medium">Runtime</th>
                  <th className="py-2 px-4 font-medium text-right">Cold Start</th>
                  <th className="py-2 px-4 font-medium text-right">Code Exec</th>
                  <th className="py-2 px-4 font-medium text-right">Total Wall</th>
                  <th className="py-2 px-4 font-medium text-right">SLA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {report.samples.slice(0, 20).map((s) => (
                  <tr key={s.index} className="hover:bg-slate-50/70">
                    <td className="py-2 px-4 text-slate-600">{s.index}</td>
                    <td className="py-2 px-4 font-sans text-slate-700">{s.runtime}</td>
                    <td className="py-2 px-4 text-right font-medium text-slate-900">
                      {formatMs(s.coldStartMs)}
                    </td>
                    <td className="py-2 px-4 text-right text-slate-500">{formatMs(s.execMs)}</td>
                    <td className="py-2 px-4 text-right text-slate-700">{formatMs(s.totalMs)}</td>
                    <td
                      className={`py-2 px-4 text-right font-sans font-medium ${
                        s.coldStartMs <= 50 ? 'text-[#15803D]' : 'text-[#B45309]'
                      }`}
                    >
                      {s.coldStartMs <= 50 ? 'Pass' : 'Over 50 ms'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
