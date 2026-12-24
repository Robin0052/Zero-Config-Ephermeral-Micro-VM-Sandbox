import { useMemo, useState } from 'react';
import { GitCompare, History, Loader2, Play, RotateCcw, Shield, Terminal } from 'lucide-react';
import { SANDBOX_PRESETS } from '../lib/presets';
import { DEFAULT_BUDGETS, formatBytes, formatMs } from '../lib/stats';
import type {
  DiffSummary,
  SandboxBudget,
  SandboxExecResult,
  SandboxPolicyProfile,
  SandboxRuntime,
} from '../lib/types';

interface SandboxViewProps {
  runtime: SandboxRuntime;
  code: string;
  profile: SandboxPolicyProfile;
  budget: SandboxBudget;
  baselineText: string;
  compareMode: boolean;
  running: boolean;
  result: SandboxExecResult | null;
  history: SandboxExecResult[];
  error: string | null;
  onRuntimeChange: (r: SandboxRuntime) => void;
  onCodeChange: (c: string) => void;
  onProfileChange: (p: SandboxPolicyProfile) => void;
  onBudgetChange: (b: SandboxBudget) => void;
  onBaselineChange: (t: string) => void;
  onCompareModeChange: (v: boolean) => void;
  onSelectPreset: (presetId: string) => void;
  onRun: () => void;
  onSelectHistoryItem: (item: SandboxExecResult) => void;
}

type OutputTab = 'streams' | 'diff' | 'isolation' | 'history';

function DiffBlock({ title, diff }: { title: string; diff?: DiffSummary }) {
  if (!diff || diff.lines.length === 0) {
    return (
      <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        No lines to compare in {title}.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-md border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs">
        <span className="font-medium text-slate-700">{title}</span>
        <span className="font-mono tabular-nums text-slate-500">
          <span className="text-[#15803D]">+{diff.added}</span>
          {' · '}
          <span className="text-[#B91C1C]">-{diff.removed}</span>
          {' · '}
          <span>{diff.unchanged} unchanged</span>
        </span>
      </div>
      <div className="kestrel-scroll max-h-64 overflow-auto font-mono text-xs leading-5">
        {diff.lines.map((line, i) => {
          const bg =
            line.kind === 'added'
              ? 'bg-emerald-50/90 text-emerald-950'
              : line.kind === 'removed'
                ? 'bg-red-50/90 text-red-950'
                : 'text-slate-700';
          const marker = line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' ';
          const markerColor =
            line.kind === 'added'
              ? 'text-[#15803D]'
              : line.kind === 'removed'
                ? 'text-[#B91C1C]'
                : 'text-slate-300';
          return (
            <div key={i} className={`flex ${bg}`}>
              <span className="w-9 shrink-0 select-none border-r border-slate-100 px-1.5 text-right tabular-nums text-slate-400">
                {line.oldLineNo ?? ''}
              </span>
              <span className="w-9 shrink-0 select-none border-r border-slate-100 px-1.5 text-right tabular-nums text-slate-400">
                {line.newLineNo ?? ''}
              </span>
              <span className={`w-5 shrink-0 select-none text-center font-semibold ${markerColor}`}>
                {marker}
              </span>
              <pre className="flex-1 whitespace-pre-wrap break-all px-2 py-0.5">{line.text || ' '}</pre>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SandboxView({
  runtime,
  code,
  profile,
  budget,
  baselineText,
  compareMode,
  running,
  result,
  history,
  error,
  onRuntimeChange,
  onCodeChange,
  onProfileChange,
  onBudgetChange,
  onBaselineChange,
  onCompareModeChange,
  onSelectPreset,
  onRun,
  onSelectHistoryItem,
}: SandboxViewProps) {
  const [outputTab, setOutputTab] = useState<OutputTab>('streams');
  const lineCount = useMemo(() => Math.max(10, code.split('\n').length), [code]);
  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, i) => i + 1), [lineCount]);
  const filteredPresets = SANDBOX_PRESETS.filter((p) => p.runtime === runtime);

  const handleSetBaselineFromOutput = () => {
    if (!result) return;
    onBaselineChange(result.stdout);
    onCompareModeChange(true);
    setOutputTab('diff');
  };

  return (
    <div className="space-y-6">
      {/* Page lead row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Ephemeral Micro-Sandbox Console
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Run untrusted Python or Bash snippets inside fresh rootless namespaces with dropped capabilities, strict CPU/memory budgets, and line-by-line stdout/stderr diffs.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 sm:hidden">
          <button
            type="button"
            onClick={onRun}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            <span>{running ? 'Running…' : 'Execute in Sandbox'}</span>
          </button>
        </div>
      </div>

      {/* Editor & Budget Split */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left: Code Editor */}
        <section className="lg:col-span-8 flex flex-col rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5" role="group" aria-label="Sandbox runtime">
                <button
                  type="button"
                  onClick={() => onRuntimeChange('python')}
                  className={`rounded-[4px] px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    runtime === 'python'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Python 3.11
                </button>
                <button
                  type="button"
                  onClick={() => onRuntimeChange('bash')}
                  className={`rounded-[4px] px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    runtime === 'bash'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Bash
                </button>
              </div>
              <label htmlFor="preset-select" className="sr-only">
                Snippet preset
              </label>
              <select
                id="preset-select"
                onChange={(e) => {
                  if (e.target.value) onSelectPreset(e.target.value);
                }}
                defaultValue=""
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 cursor-pointer"
              >
                <option value="">Load preset…</option>
                {filteredPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer whitespace-nowrap shrink-0">
              <input
                type="checkbox"
                checked={compareMode}
                onChange={(e) => onCompareModeChange(e.target.checked)}
                className="rounded border-slate-300 text-[#1D4ED8]"
              />
              <span>Diff against baseline</span>
            </label>
          </div>

          <div className="relative flex flex-1 min-h-[220px] bg-white font-mono text-[13px] leading-6 overflow-hidden">
            <div
              aria-hidden="true"
              className="w-11 shrink-0 select-none border-r border-slate-100 bg-slate-50/60 py-3 pr-2 text-right tabular-nums text-xs text-slate-400 leading-6"
            >
              {lineNumbers.map((n) => (
                <div key={n}>{n}</div>
              ))}
            </div>
            <label htmlFor="sandbox-code-editor" className="sr-only">
              Untrusted code snippet
            </label>
            <textarea
              id="sandbox-code-editor"
              value={code}
              onChange={(e) => onCodeChange(e.target.value)}
              spellCheck={false}
              wrap="off"
              className="kestrel-scroll flex-1 resize-none overflow-x-auto whitespace-pre bg-transparent p-3 text-slate-900 focus:outline-none leading-6"
              placeholder={runtime === 'python' ? 'print("hello sandbox")' : 'echo "hello sandbox"'}
            />
          </div>

          {compareMode && (
            <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-3">
              <div className="mb-1.5 flex items-center justify-between">
                <label htmlFor="baseline-stdout" className="text-xs font-medium text-slate-700">
                  Baseline stdout for diff
                </label>
                {result && (
                  <button
                    type="button"
                    onClick={handleSetBaselineFromOutput}
                    className="text-xs font-medium text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Use latest output as baseline
                  </button>
                )}
              </div>
              <textarea
                id="baseline-stdout"
                value={baselineText}
                onChange={(e) => onBaselineChange(e.target.value)}
                rows={4}
                spellCheck={false}
                placeholder="Paste expected stdout here to inspect structured diffs after each run."
                className="kestrel-scroll w-full rounded-md border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-800 focus:outline-none"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
            <span className="tabular-nums">
              {code.split('\n').length} lines · {formatBytes(new Blob([code]).size)} payload
            </span>
            <span>Ephemeral dir wiped immediately on exit · Zero host env vars passed</span>
          </div>
        </section>

        {/* Right: Resource & Isolation Policy */}
        <aside className="lg:col-span-4 flex flex-col rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-slate-900">Resource & Isolation Budget</h2>
            <button
              type="button"
              onClick={() => onBudgetChange({ ...DEFAULT_BUDGETS[profile] })}
              className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          </div>

          <div className="flex flex-1 flex-col justify-between p-4 space-y-5">
            <div className="space-y-4">
              {/* Profile selector */}
              <div>
                <span className="mb-1.5 block text-xs font-medium text-slate-600">Policy profile</span>
                <div className="grid grid-cols-3 gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                  {(['strict', 'standard', 'compute'] as SandboxPolicyProfile[]).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onProfileChange(p)}
                      className={`rounded-[4px] py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                        profile === p
                          ? 'bg-white text-slate-900 border border-slate-200/80'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {/* Numeric budget sliders */}
              <div className="space-y-3 text-xs">
                <div>
                  <div className="mb-1 flex justify-between text-slate-700">
                    <label htmlFor="budget-mem">Memory limit (RLIMIT_AS)</label>
                    <span className="font-mono tabular-nums font-medium">{budget.memoryMb} MB</span>
                  </div>
                  <input
                    id="budget-mem"
                    type="range"
                    min={64}
                    max={512}
                    step={64}
                    value={budget.memoryMb}
                    onChange={(e) => onBudgetChange({ ...budget, memoryMb: Number(e.target.value) })}
                    className="w-full accent-[#1D4ED8]"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-slate-700">
                    <label htmlFor="budget-cpu">CPU time budget (RLIMIT_CPU)</label>
                    <span className="font-mono tabular-nums font-medium">{budget.cpuSeconds} s</span>
                  </div>
                  <input
                    id="budget-cpu"
                    type="range"
                    min={1}
                    max={8}
                    step={1}
                    value={budget.cpuSeconds}
                    onChange={(e) => onBudgetChange({ ...budget, cpuSeconds: Number(e.target.value) })}
                    className="w-full accent-[#1D4ED8]"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-slate-700">
                    <label htmlFor="budget-wall">Wall-clock timeout</label>
                    <span className="font-mono tabular-nums font-medium">{budget.wallTimeoutMs} ms</span>
                  </div>
                  <input
                    id="budget-wall"
                    type="range"
                    min={500}
                    max={8000}
                    step={500}
                    value={budget.wallTimeoutMs}
                    onChange={(e) =>
                      onBudgetChange({ ...budget, wallTimeoutMs: Number(e.target.value) })
                    }
                    className="w-full accent-[#1D4ED8]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label htmlFor="budget-fds" className="mb-1 block text-slate-600">
                      Max open FDs
                    </label>
                    <input
                      id="budget-fds"
                      type="number"
                      min={16}
                      max={512}
                      value={budget.maxOpenFiles}
                      onChange={(e) =>
                        onBudgetChange({ ...budget, maxOpenFiles: Number(e.target.value) || 64 })
                      }
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="budget-fsize" className="mb-1 block text-slate-600">
                      Max file write (KB)
                    </label>
                    <input
                      id="budget-fsize"
                      type="number"
                      min={64}
                      max={4096}
                      value={budget.maxFileSizeKb}
                      onChange={(e) =>
                        onBudgetChange({ ...budget, maxFileSizeKb: Number(e.target.value) || 512 })
                      }
                      className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                    />
                  </div>
                </div>
              </div>

              {/* Hardening toggles */}
              <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                <label className="flex items-center justify-between gap-2 text-slate-700 cursor-pointer">
                  <span>Air-gapped network namespace (--net)</span>
                  <input
                    type="checkbox"
                    checked={budget.networkIsolated}
                    onChange={(e) =>
                      onBudgetChange({ ...budget, networkIsolated: e.target.checked })
                    }
                    className="rounded border-slate-300 accent-[#1D4ED8]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-slate-700 cursor-pointer">
                  <span>Drop all bounding capabilities</span>
                  <input
                    type="checkbox"
                    checked={budget.dropCapabilities}
                    onChange={(e) =>
                      onBudgetChange({ ...budget, dropCapabilities: e.target.checked })
                    }
                    className="rounded border-slate-300 accent-[#1D4ED8]"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 text-slate-700 cursor-pointer">
                  <span>Lock PR_SET_NO_NEW_PRIVS</span>
                  <input
                    type="checkbox"
                    checked={budget.noNewPrivs}
                    onChange={(e) => onBudgetChange({ ...budget, noNewPrivs: e.target.checked })}
                    className="rounded border-slate-300 accent-[#1D4ED8]"
                  />
                </label>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 text-xs text-slate-500">
              PID, IPC, UTS, and user namespaces are always enforced on every run.
            </div>
          </div>
        </aside>
      </div>

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]"
        >
          {error}
        </div>
      )}

      {/* Results & Structured Diff Workspace */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {/* Timing Summary Strip */}
        <div className="grid grid-cols-2 gap-px border-b border-slate-200 bg-slate-200 sm:grid-cols-5">
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-slate-500">Exit status</div>
            <div
              className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                !result
                  ? 'text-slate-400'
                  : result.exitCode === 0 && !result.timedOut
                    ? 'text-[#15803D]'
                    : 'text-[#B91C1C]'
              }`}
            >
              {!result
                ? '—'
                : result.timedOut
                  ? 'Timed out'
                  : result.signal
                    ? `Signal ${result.signal}`
                    : `Exit ${result.exitCode}`}
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-slate-500">Cold start</div>
            <div
              className={`mt-0.5 font-mono text-sm font-semibold tabular-nums ${
                !result
                  ? 'text-slate-400'
                  : result.timing.coldStartMs <= 50
                    ? 'text-[#1D4ED8]'
                    : 'text-[#B45309]'
              }`}
            >
              {result ? formatMs(result.timing.coldStartMs) : '—'}
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-slate-500">Code exec</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {result ? formatMs(result.timing.execMs) : '—'}
            </div>
          </div>
          <div className="bg-white px-4 py-3">
            <div className="text-xs text-slate-500">Teardown</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {result ? formatMs(result.timing.teardownMs) : '—'}
            </div>
          </div>
          <div className="col-span-2 sm:col-span-1 bg-white px-4 py-3">
            <div className="text-xs text-slate-500">Total wall</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              {result ? formatMs(result.timing.totalMs) : '—'}
            </div>
          </div>
        </div>

        {/* Output tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-4">
          <div className="flex items-center gap-5 overflow-x-auto" role="tablist" aria-label="Execution result views">
            {[
              { id: 'streams' as OutputTab, label: 'Stdout / Stderr', icon: Terminal },
              {
                id: 'diff' as OutputTab,
                label: 'Structured Diff',
                icon: GitCompare,
              },
              { id: 'isolation' as OutputTab, label: 'Isolation Layers', icon: Shield },
              { id: 'history' as OutputTab, label: `Run History (${history.length})`, icon: History },
            ].map((t) => {
              const Icon = t.icon;
              const active = outputTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setOutputTab(t.id)}
                  className={`inline-flex items-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#1D4ED8] text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
          {result && (
            <span className="py-2 font-mono text-xs text-slate-500 tabular-nums">
              {result.runtime} · {result.profile} · id {result.id}
            </span>
          )}
        </div>

        {/* Output tab body */}
        <div className="p-4">
          {outputTab === 'streams' && (
            <>
              {!result ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No execution recorded yet. Click <span className="font-medium text-slate-700">Execute in Sandbox</span> to run your snippet in a fresh isolated namespace.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">stdout</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatBytes(new Blob([result.stdout]).size)}
                        {result.truncatedStdout ? ' · truncated' : ''}
                      </span>
                    </div>
                    <pre className="kestrel-scroll min-h-[120px] max-h-72 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-3 font-mono text-xs leading-5 text-slate-100 whitespace-pre-wrap break-words">
                      {result.stdout || '(empty)'}
                    </pre>
                  </div>
                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">stderr</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatBytes(new Blob([result.stderr]).size)}
                        {result.truncatedStderr ? ' · truncated' : ''}
                      </span>
                    </div>
                    <pre
                      className={`kestrel-scroll min-h-[120px] max-h-72 overflow-auto rounded-md border p-3 font-mono text-xs leading-5 whitespace-pre-wrap break-words ${
                        result.stderr
                          ? 'border-red-200 bg-red-50/70 text-[#991B1B]'
                          : 'border-slate-200 bg-slate-50 text-slate-400'
                      }`}
                    >
                      {result.stderr || '(empty)'}
                    </pre>
                  </div>
                </div>
              )}
            </>
          )}

          {outputTab === 'diff' && (
            <div className="space-y-4">
              {!result ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  Execute a snippet twice or enable <span className="font-medium text-slate-700">Diff against baseline</span> to inspect structured line-by-line stdout/stderr diffs.
                </div>
              ) : (
                <>
                  <DiffBlock title="stdout diff (baseline → current)" diff={result.stdoutDiff} />
                  {(result.stderrDiff && (result.stderrDiff.added > 0 || result.stderrDiff.removed > 0)) && (
                    <DiffBlock title="stderr diff (baseline → current)" diff={result.stderrDiff} />
                  )}
                </>
              )}
            </div>
          )}

          {outputTab === 'isolation' && (
            <>
              {!result ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  Run a snippet to inspect the exact kernel isolation layers applied to that invocation.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                  <div className="space-y-2">
                    <div className="font-medium text-slate-900">Applied containment primitives</div>
                    <div className="flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-slate-700">
                      {result.isolationLayers.map((layer) => (
                        <span key={layer} className="whitespace-nowrap">
                          · {layer}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5 font-mono tabular-nums text-slate-600">
                    <div className="font-sans font-medium text-slate-900">Enforced resource quotas</div>
                    <div>RAM ceiling: {result.budget.memoryMb} MB (RLIMIT_AS)</div>
                    <div>CPU budget: {result.budget.cpuSeconds} s (RLIMIT_CPU)</div>
                    <div>Wall timeout: {result.budget.wallTimeoutMs} ms (SIGKILL)</div>
                    <div>Max open FDs: {result.budget.maxOpenFiles} (RLIMIT_NOFILE)</div>
                    <div>Max file size: {result.budget.maxFileSizeKb} KB (RLIMIT_FSIZE)</div>
                  </div>
                </div>
              )}
            </>
          )}

          {outputTab === 'history' && (
            <>
              {history.length === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500">
                  No runs recorded in this session yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-medium">Run ID</th>
                        <th className="py-2 px-3 font-medium">Runtime</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                        <th className="py-2 px-3 font-medium text-right">Cold Start</th>
                        <th className="py-2 px-3 font-medium text-right">Exec</th>
                        <th className="py-2 px-3 font-medium text-right">Total</th>
                        <th className="py-2 pl-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {history.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-50/80">
                          <td className="py-2 pr-3 text-slate-900">{item.id}</td>
                          <td className="py-2 px-3 font-sans text-slate-600">{item.runtime}</td>
                          <td
                            className={`py-2 px-3 font-sans font-medium ${
                              item.exitCode === 0 && !item.timedOut
                                ? 'text-[#15803D]'
                                : 'text-[#B91C1C]'
                            }`}
                          >
                            {item.timedOut ? 'Timed out' : `Exit ${item.exitCode}`}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-900">
                            {formatMs(item.timing.coldStartMs)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600">
                            {formatMs(item.timing.execMs)}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-900">
                            {formatMs(item.timing.totalMs)}
                          </td>
                          <td className="py-2 pl-3 text-right font-sans">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectHistoryItem(item);
                                setOutputTab('streams');
                              }}
                              className="text-[#1D4ED8] hover:underline cursor-pointer"
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </section>
    </div>
  );
}
