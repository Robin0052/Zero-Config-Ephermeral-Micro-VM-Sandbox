import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, ShieldCheck } from 'lucide-react';
import { formatMs } from '../lib/stats';
import type { SecurityCategory, SecuritySuiteResponse } from '../lib/types';

interface SecurityViewProps {
  running: boolean;
  suite: SecuritySuiteResponse | null;
  error: string | null;
  onRunSuite: () => void;
}

const CATEGORIES: Array<'All' | SecurityCategory> = [
  'All',
  'Network',
  'Process',
  'Privilege',
  'Filesystem',
  'Resource',
];

export function SecurityView({ running, suite, error, onRunSuite }: SecurityViewProps) {
  const [filter, setFilter] = useState<'All' | SecurityCategory>('All');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const visibleResults = suite
    ? filter === 'All'
      ? suite.results
      : suite.results.filter((r) => r.category === filter)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Security Escape Test Suite
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Executes 13 real containment probes inside fresh sandboxes—network egress, host loopback, raw sockets, PID discovery, env secrets, capability drops, mounts, memory bombs, CPU loops, FD exhaustion, and disk writes.
          </p>
        </div>

        <button
          type="button"
          onClick={onRunSuite}
          disabled={running}
          className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          <span>{running ? 'Running Probes…' : 'Run Escape Suite'}</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* Summary strip */}
      <section className="grid grid-cols-2 gap-px rounded-lg border border-slate-200 bg-slate-200 overflow-hidden sm:grid-cols-4">
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Blocked escapes</div>
          <div
            className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
              !suite
                ? 'text-slate-300'
                : suite.blockedCount === suite.totalCount
                  ? 'text-[#15803D]'
                  : 'text-[#B91C1C]'
            }`}
          >
            {suite ? `${suite.blockedCount} / ${suite.totalCount}` : '—'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Block rate</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {suite ? `${Math.round((suite.blockedCount / suite.totalCount) * 100)}%` : '—'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Suite wall time</div>
          <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900">
            {suite ? formatMs(suite.totalDurationMs) : '—'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Last verified</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-700">
            {suite ? new Date(suite.runAt).toLocaleTimeString() : 'Not run yet'}
          </div>
        </div>
      </section>

      {/* Filter bar + Table */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
          <div className="flex items-center gap-1 overflow-x-auto" role="group" aria-label="Filter security probes by category">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setFilter(cat)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === cat
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          {suite && (
            <span className="text-xs text-slate-500 tabular-nums">
              {visibleResults.length} probes shown
            </span>
          )}
        </div>

        {!suite ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            Click <span className="font-medium text-slate-700">Run Escape Suite</span> to execute all 13 live escape attempts inside hardened micro-sandboxes and inspect real kernel responses.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2.5 pl-4 pr-2 font-medium w-8" aria-label="Expand row" />
                  <th className="py-2.5 px-3 font-medium">Probe</th>
                  <th className="py-2.5 px-3 font-medium">Category</th>
                  <th className="py-2.5 px-3 font-medium">Kernel Verdict</th>
                  <th className="py-2.5 px-3 font-medium text-right">Duration</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium text-right">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleResults.map((row) => {
                  const isOpen = expandedId === row.id;
                  return (
                    <Fragment key={row.id}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-2.5 pl-4 pr-2">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : row.id)}
                            aria-expanded={isOpen}
                            aria-label={`Inspect evidence for ${row.name}`}
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-900">{row.name}</div>
                          <div className="text-slate-500 mt-0.5 max-w-md">{row.threat}</div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {row.category} · {row.runtime}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 max-w-sm">{row.verdict}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatMs(row.latencyMs)}
                        </td>
                        <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              row.status === 'blocked' ? 'text-[#15803D]' : 'text-[#B91C1C]'
                            }`}
                          >
                            {row.status === 'blocked' ? 'Blocked' : 'Failed'}
                          </span>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="px-6 py-4">
                            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                              <div>
                                <div className="mb-1 text-xs font-medium text-slate-700">
                                  Executed escape payload ({row.runtime})
                                </div>
                                <pre className="kestrel-scroll max-h-48 overflow-auto rounded-md border border-slate-200 bg-white p-3 font-mono text-xs text-slate-800 whitespace-pre-wrap">
                                  {row.code.trim()}
                                </pre>
                              </div>
                              <div className="space-y-3">
                                <div>
                                  <div className="mb-1 text-xs font-medium text-slate-700">
                                    Expected containment mechanism
                                  </div>
                                  <p className="text-xs text-slate-600">{row.expectedDefense}</p>
                                </div>
                                <div>
                                  <div className="mb-1 flex items-center justify-between text-xs">
                                    <span className="font-medium text-slate-700">Actual sandbox output</span>
                                    <span className="font-mono tabular-nums text-slate-500">
                                      exit={row.exitCode ?? 'null'}
                                      {row.signal ? ` · sig=${row.signal}` : ''}
                                      {row.timedOut ? ' · timedOut=true' : ''}
                                    </span>
                                  </div>
                                  <pre className="kestrel-scroll max-h-36 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-3 font-mono text-xs text-slate-100 whitespace-pre-wrap break-words">
                                    {[
                                      row.stdout ? `stdout: ${row.stdout}` : '',
                                      row.stderr ? `stderr: ${row.stderr}` : '',
                                    ]
                                      .filter(Boolean)
                                      .join('\n') || '(no output)'}
                                  </pre>
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
