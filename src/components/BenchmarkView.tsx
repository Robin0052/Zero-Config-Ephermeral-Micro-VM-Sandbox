import { Loader2, Play, Square } from 'lucide-react';
import { formatMs } from '../lib/stats';
import type { BenchmarkSnapshot, SandboxRuntime } from '../lib/types';
import { BenchmarkScatter } from './BenchmarkScatter';
import { LatencyHistogram } from './LatencyHistogram';

interface BenchmarkViewProps {
  runtime: SandboxRuntime;
  totalEvals: number;
  concurrency: number;
  snapshot: BenchmarkSnapshot | null;
  error: string | null;
  onRuntimeChange: (r: SandboxRuntime) => void;
  onTotalEvalsChange: (n: number) => void;
  onConcurrencyChange: (n: number) => void;
  onStart: () => void;
  onCancel: () => void;
}

export function BenchmarkView({
  runtime,
  totalEvals,
  concurrency,
  snapshot,
  error,
  onRuntimeChange,
  onTotalEvalsChange,
  onConcurrencyChange,
  onStart,
  onCancel,
}: BenchmarkViewProps) {
  const isRunning = snapshot?.status === 'running';
  const progressRatio =
    snapshot && snapshot.totalEvals > 0
      ? Math.min(1, snapshot.completedEvals / snapshot.totalEvals)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Concurrent Evaluation Benchmark
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Spawns up to 500 fresh, isolated micro-sandboxes through a bounded worker pool and streams live throughput, error rate, and percentile latency.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="Benchmark runtime">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onRuntimeChange('python')}
              className={`rounded-[4px] px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                runtime === 'python' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Python 3.11
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => onRuntimeChange('bash')}
              className={`rounded-[4px] px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                runtime === 'bash' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Bash
            </button>
          </div>

          <label htmlFor="bench-total" className="sr-only">
            Total evaluations
          </label>
          <select
            id="bench-total"
            value={totalEvals}
            disabled={isRunning}
            onChange={(e) => onTotalEvalsChange(Number(e.target.value))}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-60"
          >
            <option value={100}>100 evals</option>
            <option value={250}>250 evals</option>
            <option value={500}>500 evals</option>
          </select>

          <label htmlFor="bench-concurrency" className="sr-only">
            Concurrency workers
          </label>
          <select
            id="bench-concurrency"
            value={concurrency}
            disabled={isRunning}
            onChange={(e) => onConcurrencyChange(Number(e.target.value))}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 cursor-pointer disabled:opacity-60"
          >
            <option value={2}>2 workers</option>
            <option value={4}>4 workers</option>
            <option value={8}>8 workers</option>
            <option value={16}>16 workers</option>
            <option value={32}>32 workers</option>
          </select>

          {isRunning ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-1.5 text-xs font-medium text-[#B91C1C] hover:bg-red-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStart}
              className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>Run {totalEvals} Evaluations</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Progress bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-medium text-slate-800">
            {isRunning && <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1D4ED8]" />}
            <span>
              {!snapshot
                ? 'Ready to launch concurrent micro-sandboxes'
                : snapshot.status === 'running'
                  ? `Running ${snapshot.completedEvals} of ${snapshot.totalEvals} isolated evaluations`
                  : snapshot.status === 'completed'
                    ? `Completed ${snapshot.completedEvals} of ${snapshot.totalEvals} isolated evaluations`
                    : snapshot.status === 'cancelled'
                      ? `Stopped at ${snapshot.completedEvals} of ${snapshot.totalEvals}`
                      : `Error: ${snapshot.errorMessage ?? 'Run failed'}`}
            </span>
          </div>
          <span className="font-mono tabular-nums text-slate-500">
            {snapshot
              ? `${(progressRatio * 100).toFixed(0)}% · ${(snapshot.elapsedMs / 1000).toFixed(2)}s elapsed · ${snapshot.concurrency} concurrent workers`
              : `${totalEvals} evals queued · ${concurrency} concurrent workers`}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full w-full origin-left bg-[#1D4ED8]"
            style={{
              transform: `scaleX(${progressRatio})`,
              transition: 'transform 160ms ease-out',
            }}
          />
        </div>
      </section>

      {/* Metrics row */}
      <section className="grid grid-cols-2 gap-px rounded-lg border border-slate-200 bg-slate-200 overflow-hidden sm:grid-cols-6">
        {[
          {
            label: 'Completed',
            value: snapshot ? `${snapshot.completedEvals} / ${snapshot.totalEvals}` : '—',
            tone: 'text-slate-900',
          },
          {
            label: 'Throughput',
            value: snapshot ? `${snapshot.throughputPerSec.toFixed(1)} /s` : '—',
            tone: 'text-[#1D4ED8]',
          },
          {
            label: 'Failed',
            value: snapshot ? `${snapshot.failedEvals}` : '—',
            tone: snapshot && snapshot.failedEvals > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]',
          },
          {
            label: 'Cold p50',
            value: snapshot && snapshot.stats.count > 0 ? formatMs(snapshot.stats.p50) : '—',
            tone: 'text-slate-900',
          },
          {
            label: 'Cold p95',
            value: snapshot && snapshot.stats.count > 0 ? formatMs(snapshot.stats.p95) : '—',
            tone: 'text-slate-900',
          },
          {
            label: 'Cold p99',
            value: snapshot && snapshot.stats.count > 0 ? formatMs(snapshot.stats.p99) : '—',
            tone: 'text-slate-900',
          },
        ].map((item) => (
          <div key={item.label} className="bg-white px-4 py-3.5">
            <div className="text-xs text-slate-500">{item.label}</div>
            <div className={`mt-1 font-mono text-lg font-semibold tabular-nums ${snapshot ? item.tone : 'text-slate-300'}`}>
              {item.value}
            </div>
          </div>
        ))}
      </section>

      {/* Live dual charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Latency timeline (all evaluations)</h2>
            <span className="font-mono text-xs text-slate-500">cold-start ms vs elapsed s</span>
          </div>
          <BenchmarkScatter points={snapshot?.points ?? []} thresholdMs={50} height={240} />
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Cold-start histogram</h2>
            {snapshot && snapshot.stats.count > 0 && (
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {snapshot.stats.under50msPct.toFixed(1)}% ≤ 50 ms
              </span>
            )}
          </div>
          <LatencyHistogram
            buckets={snapshot?.histogram ?? []}
            thresholdMs={50}
            p50={snapshot?.stats.p50}
            p95={snapshot?.stats.p95}
            p99={snapshot?.stats.p99}
            height={240}
          />
        </section>
      </div>

      <p className="text-xs text-slate-500">
        Note: Low concurrency (2–4 workers) measures near-isolated cold starts under 50 ms on this host. Higher worker counts (16–32) maximize aggregate evaluations/sec while queuing behind shared vCPUs.
      </p>
    </div>
  );
}
