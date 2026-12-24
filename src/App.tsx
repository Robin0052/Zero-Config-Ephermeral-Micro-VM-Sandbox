import { useCallback, useEffect, useRef, useState } from 'react';
import { SANDBOX_PRESETS } from './lib/presets';
import { DEFAULT_BUDGETS } from './lib/stats';
import type {
  BenchmarkSnapshot,
  DaemonInfo,
  LatencyRunResponse,
  SandboxBudget,
  SandboxExecResult,
  SandboxPolicyProfile,
  SandboxRuntime,
  SecuritySuiteResponse,
} from './lib/types';
import { BenchmarkView } from './components/BenchmarkView';
import { CliPolicyView } from './components/CliPolicyView';
import { LatencyView } from './components/LatencyView';
import { SandboxView } from './components/SandboxView';
import { SecurityView } from './components/SecurityView';

type TabId = 'sandbox' | 'latency' | 'benchmark' | 'security' | 'cli';

const INITIAL_PRESET = SANDBOX_PRESETS[0];

const NAV_ITEMS: Array<{ id: TabId; label: string }> = [
  { id: 'sandbox', label: 'Sandbox' },
  { id: 'latency', label: 'Latency' },
  { id: 'benchmark', label: 'Benchmark' },
  { id: 'security', label: 'Security' },
  { id: 'cli', label: 'CLI & Policy' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('sandbox');
  const [daemonInfo, setDaemonInfo] = useState<DaemonInfo | null>(null);

  // Sandbox state
  const [runtime, setRuntime] = useState<SandboxRuntime>(INITIAL_PRESET.runtime);
  const [code, setCode] = useState<string>(INITIAL_PRESET.code);
  const [profile, setProfile] = useState<SandboxPolicyProfile>('strict');
  const [budget, setBudget] = useState<SandboxBudget>({ ...DEFAULT_BUDGETS.strict });
  const [compareMode, setCompareMode] = useState<boolean>(false);
  const [baselineText, setBaselineText] = useState<string>(INITIAL_PRESET.compareBaseline ?? '');
  const [execRunning, setExecRunning] = useState(false);
  const [execResult, setExecResult] = useState<SandboxExecResult | null>(null);
  const [execHistory, setExecHistory] = useState<SandboxExecResult[]>([]);
  const [execError, setExecError] = useState<string | null>(null);

  // Latency view state
  const [latencyRuntime, setLatencyRuntime] = useState<SandboxRuntime>('python');
  const [latencyCount, setLatencyCount] = useState<number>(40);
  const [latencyRunning, setLatencyRunning] = useState(false);
  const [latencyReport, setLatencyReport] = useState<LatencyRunResponse | null>(null);
  const [latencyError, setLatencyError] = useState<string | null>(null);

  // Benchmark view state
  const [benchRuntime, setBenchRuntime] = useState<SandboxRuntime>('python');
  const [benchTotal, setBenchTotal] = useState<number>(500);
  const [benchConcurrency, setBenchConcurrency] = useState<number>(4);
  const [benchSnapshot, setBenchSnapshot] = useState<BenchmarkSnapshot | null>(null);
  const [benchError, setBenchError] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  // Security view state
  const [secRunning, setSecRunning] = useState(false);
  const [secSuite, setSecSuite] = useState<SecuritySuiteResponse | null>(null);
  const [secError, setSecError] = useState<string | null>(null);

  // Initial load: fetch daemon info & run one initial sandbox eval so landing state is alive with real data
  useEffect(() => {
    let active = true;
    fetch('/api/info')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('Failed to load daemon info'))))
      .then((info: DaemonInfo) => {
        if (active) setDaemonInfo(info);
      })
      .catch(() => {
        // Non-fatal; CLI view shows fallback
      });

    fetch('/api/history')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: SandboxExecResult[] } | null) => {
        if (active && data?.items && data.items.length > 0) {
          setExecHistory(data.items);
          setExecResult(data.items[0]);
        }
      })
      .catch(() => {
        // ignore
      });

    return () => {
      active = false;
      if (pollRef.current !== null) {
        window.clearInterval(pollRef.current);
      }
    };
  }, []);

  const handleRuntimeChange = (nextRuntime: SandboxRuntime) => {
    setRuntime(nextRuntime);
    const matching = SANDBOX_PRESETS.find((p) => p.runtime === nextRuntime);
    if (matching) {
      setCode(matching.code);
      setBaselineText(matching.compareBaseline ?? '');
      setCompareMode(Boolean(matching.compareBaseline));
    }
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = SANDBOX_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setRuntime(preset.runtime);
    setCode(preset.code);
    if (preset.compareBaseline) {
      setBaselineText(preset.compareBaseline);
      setCompareMode(true);
    }
  };

  const handleProfileChange = (nextProfile: SandboxPolicyProfile) => {
    setProfile(nextProfile);
    setBudget({ ...DEFAULT_BUDGETS[nextProfile] });
  };

  const runSnippet = useCallback(async () => {
    if (!code.trim()) {
      setExecError('Enter a Python or Bash snippet before running.');
      return;
    }
    setActiveTab('sandbox');
    setExecRunning(true);
    setExecError(null);
    try {
      const res = await fetch('/api/exec', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runtime,
          code,
          profile,
          budget,
          compareStdout: compareMode ? baselineText : execResult?.stdout,
          compareStderr: execResult?.stderr,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Execution failed');
      }
      const typed = data as SandboxExecResult;
      setExecResult(typed);
      setExecHistory((prev) => [typed, ...prev.filter((item) => item.id !== typed.id)].slice(0, 40));
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Unable to execute snippet');
    } finally {
      setExecRunning(false);
    }
  }, [runtime, code, profile, budget, compareMode, baselineText, execResult]);

  const runLatencyProbes = useCallback(async () => {
    setLatencyRunning(true);
    setLatencyError(null);
    try {
      const res = await fetch('/api/latency/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ runtime: latencyRuntime, count: latencyCount }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Latency probe run failed');
      }
      setLatencyReport(data as LatencyRunResponse);
    } catch (err) {
      setLatencyError(err instanceof Error ? err.message : 'Unable to run latency probes');
    } finally {
      setLatencyRunning(false);
    }
  }, [latencyRuntime, latencyCount]);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startBenchmarkRun = useCallback(async () => {
    stopPolling();
    setBenchError(null);
    try {
      const res = await fetch('/api/benchmark', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runtime: benchRuntime,
          totalEvals: benchTotal,
          concurrency: benchConcurrency,
        }),
      });
      const initial = await res.json();
      if (!res.ok) {
        throw new Error(initial?.error || 'Failed to launch benchmark');
      }
      const initSnap = initial as BenchmarkSnapshot;
      setBenchSnapshot(initSnap);

      pollRef.current = window.setInterval(async () => {
        try {
          const pollRes = await fetch(`/api/benchmark/${initSnap.id}`);
          if (!pollRes.ok) return;
          const snap = (await pollRes.json()) as BenchmarkSnapshot;
          setBenchSnapshot(snap);
          if (snap.status !== 'running') {
            stopPolling();
          }
        } catch {
          // transient poll failure; retry next tick
        }
      }, 280);
    } catch (err) {
      setBenchError(err instanceof Error ? err.message : 'Unable to start benchmark');
    }
  }, [benchRuntime, benchTotal, benchConcurrency]);

  const cancelBenchmarkRun = useCallback(async () => {
    if (!benchSnapshot) return;
    stopPolling();
    try {
      await fetch(`/api/benchmark/${benchSnapshot.id}/cancel`, { method: 'POST' });
      const res = await fetch(`/api/benchmark/${benchSnapshot.id}`);
      if (res.ok) {
        setBenchSnapshot((await res.json()) as BenchmarkSnapshot);
      }
    } catch {
      // ignore
    }
  }, [benchSnapshot]);

  const runSecurityChecks = useCallback(async () => {
    setSecRunning(true);
    setSecError(null);
    try {
      const res = await fetch('/api/security/run', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Security suite failed');
      }
      setSecSuite(data as SecuritySuiteResponse);
    } catch (err) {
      setSecError(err instanceof Error ? err.message : 'Unable to run security suite');
    } finally {
      setSecRunning(false);
    }
  }, []);

  return (
    <div className="min-h-screen bg-[#F6F7F9] text-[#0F172A]">
      {/* Exact 3-zone top bar contract */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1380px] items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6">
          <a
            href="#sandbox"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('sandbox');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Kestrel
          </a>

          <nav
            className="flex items-center gap-3.5 overflow-x-auto sm:gap-7"
            aria-label="Primary workspace navigation"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`relative h-14 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.id === 'cli' ? (
                    <>
                      <span className="sm:hidden">CLI</span>
                      <span className="hidden sm:inline">{item.label}</span>
                    </>
                  ) : (
                    item.label
                  )}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1D4ED8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={runSnippet}
            disabled={execRunning}
            className={`hidden sm:inline-flex items-center rounded-md px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'sandbox'
                ? 'bg-[#1D4ED8] text-white hover:bg-[#1E40AF]'
                : 'border border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            {execRunning ? 'Running…' : 'Run Snippet'}
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-[1380px] px-4 py-6 sm:px-6 sm:py-8">
        {activeTab === 'sandbox' && (
          <SandboxView
            runtime={runtime}
            code={code}
            profile={profile}
            budget={budget}
            baselineText={baselineText}
            compareMode={compareMode}
            running={execRunning}
            result={execResult}
            history={execHistory}
            error={execError}
            onRuntimeChange={handleRuntimeChange}
            onCodeChange={setCode}
            onProfileChange={handleProfileChange}
            onBudgetChange={setBudget}
            onBaselineChange={setBaselineText}
            onCompareModeChange={setCompareMode}
            onSelectPreset={handleSelectPreset}
            onRun={runSnippet}
            onSelectHistoryItem={(item) => setExecResult(item)}
          />
        )}

        {activeTab === 'latency' && (
          <LatencyView
            runtime={latencyRuntime}
            sampleCount={latencyCount}
            running={latencyRunning}
            report={latencyReport}
            error={latencyError}
            onRuntimeChange={setLatencyRuntime}
            onSampleCountChange={setLatencyCount}
            onRunProbes={runLatencyProbes}
          />
        )}

        {activeTab === 'benchmark' && (
          <BenchmarkView
            runtime={benchRuntime}
            totalEvals={benchTotal}
            concurrency={benchConcurrency}
            snapshot={benchSnapshot}
            error={benchError}
            onRuntimeChange={setBenchRuntime}
            onTotalEvalsChange={setBenchTotal}
            onConcurrencyChange={setBenchConcurrency}
            onStart={startBenchmarkRun}
            onCancel={cancelBenchmarkRun}
          />
        )}

        {activeTab === 'security' && (
          <SecurityView
            running={secRunning}
            suite={secSuite}
            error={secError}
            onRunSuite={runSecurityChecks}
          />
        )}

        {activeTab === 'cli' && (
          <CliPolicyView daemonInfo={daemonInfo} runtime={runtime} budget={budget} />
        )}
      </main>
    </div>
  );
}
