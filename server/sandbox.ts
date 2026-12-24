import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildHistogramBuckets,
  clampBudget,
  computeLineDiff,
  computePercentiles,
  evaluateSecurityProbe,
} from '../src/lib/stats.ts';
import { SECURITY_PROBES } from '../src/lib/presets.ts';
import type {
  BenchmarkPoint,
  BenchmarkSnapshot,
  DaemonInfo,
  KernelCapabilityInfo,
  LatencyRunResponse,
  LatencySampleRecord,
  SandboxBudget,
  SandboxExecResult,
  SandboxPolicyProfile,
  SandboxRuntime,
  SecurityProbeResult,
  SecuritySuiteResponse,
} from '../src/lib/types.ts';

const TMP_ROOT = path.resolve(os.tmpdir());
const MAX_CODE_BYTES = 64 * 1024;

function nsToMs(ns: bigint): number {
  return Math.round(Number(ns) / 10_000) / 100;
}

function commandExists(cmd: string): boolean {
  const res = spawnSync('which', [cmd], { encoding: 'utf8', timeout: 2000 });
  return res.status === 0;
}

function probeFlag(args: string[]): boolean {
  const res = spawnSync(args[0], args.slice(1), { encoding: 'utf8', timeout: 2500 });
  return res.status === 0;
}

let cachedDaemonInfo: DaemonInfo | null = null;

export function getDaemonInfo(): DaemonInfo {
  if (cachedDaemonInfo) return cachedDaemonInfo;

  const kernel = spawnSync('uname', ['-sr'], { encoding: 'utf8', timeout: 2000 }).stdout?.trim() || os.release();
  const pythonVersion =
    spawnSync('python3', ['--version'], { encoding: 'utf8', timeout: 2000 }).stdout?.trim() || 'unavailable';
  const bashRaw =
    spawnSync('bash', ['--version'], { encoding: 'utf8', timeout: 2000 }).stdout?.split('\n')[0]?.trim() ||
    'unavailable';
  const bashVersion = bashRaw.replace(/\(.*?\)/g, '').trim();

  const capabilities: KernelCapabilityInfo[] = [
    {
      name: 'User Namespace',
      flag: '--user --map-root-user',
      available: probeFlag(['unshare', '--user', '--map-root-user', 'true']),
      detail: 'Rootless UID/GID mapping without host privileges',
    },
    {
      name: 'Network Namespace',
      flag: '--net',
      available: probeFlag(['unshare', '--user', '--map-root-user', '--net', 'true']),
      detail: 'Air-gapped loopback-only network stack (ENETUNREACH egress)',
    },
    {
      name: 'PID Namespace',
      flag: '--pid --fork --mount-proc',
      available: probeFlag(['unshare', '--user', '--map-root-user', '--pid', '--fork', '--mount-proc', 'true']),
      detail: 'Isolated process tree; child runs as PID 1 with private /proc',
    },
    {
      name: 'IPC & UTS Namespaces',
      flag: '--ipc --uts',
      available: probeFlag(['unshare', '--user', '--map-root-user', '--ipc', '--uts', 'true']),
      detail: 'Isolates System V IPC, POSIX queues, and hostname',
    },
    {
      name: 'NoNewPrivs & Cap Drop',
      flag: 'setpriv --no-new-privs --bounding-set=-all',
      available:
        commandExists('setpriv') &&
        probeFlag(['setpriv', '--no-new-privs', '--bounding-set=-all', 'true']),
      detail: 'Zeroes bounding capability set and blocks setuid escalation',
    },
    {
      name: 'Resource Limits',
      flag: 'prlimit --as --cpu --nofile --fsize',
      available: commandExists('prlimit') && probeFlag(['prlimit', '--as=268435456', '--cpu=2', '--', 'true']),
      detail: 'Enforces strict RAM, CPU time, open FD, and disk size ceilings',
    },
  ];

  cachedDaemonInfo = {
    kernel,
    nodeVersion: process.version,
    pythonVersion,
    bashVersion,
    isolationEngine: kernel.toLowerCase().includes('gvisor')
      ? 'gVisor + rootless namespaces + setpriv + prlimit'
      : 'Rootless Linux namespaces + setpriv + prlimit',
    cpuCount: os.cpus().length,
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    capabilities,
  };

  return cachedDaemonInfo;
}

export interface ExecOptions {
  runtime: SandboxRuntime;
  code: string;
  profile?: SandboxPolicyProfile;
  budget?: Partial<SandboxBudget>;
  compareStdout?: string;
  compareStderr?: string;
  recordInHistory?: boolean;
}

const PY_RUNNER = `import sys, time
_p = sys.argv[1]
_tfile = sys.argv[2]
_src = open(_p, "rb").read()
_code = compile(_src, "snippet.py", "exec")
_ns = {"__name__": "__main__", "__file__": "snippet.py"}
_t0 = time.perf_counter_ns()
try:
    exec(_code, _ns)
finally:
    _dt = time.perf_counter_ns() - _t0
    try:
        with open(_tfile, "w") as _f:
            _f.write(str(_dt))
    except OSError:
        pass
`;

const BASH_RUNNER = `t0=$(date +%s%N 2>/dev/null || echo 0)
trap 't1=$(date +%s%N 2>/dev/null || echo 0); if [ "$t0" != "0" ] && [ "$t1" != "0" ]; then echo $((t1 - t0)) > "$2"; fi' EXIT
source "$1"
`;

function safeRemoveDir(dirPath: string): void {
  const resolved = path.resolve(dirPath);
  if (!resolved.startsWith(TMP_ROOT + path.sep)) {
    throw new Error('Refusing to delete path outside tmp root');
  }
  try {
    fs.rmSync(resolved, { recursive: true, force: true });
  } catch {
    // Ignore transient ENOENT during cleanup
  }
}

export async function executeInSandbox(opts: ExecOptions): Promise<SandboxExecResult> {
  const runtime: SandboxRuntime = opts.runtime === 'bash' ? 'bash' : 'python';
  const profile: SandboxPolicyProfile =
    opts.profile === 'strict' || opts.profile === 'compute' ? opts.profile : 'standard';
  const budget = clampBudget(opts.budget, profile);
  const code = typeof opts.code === 'string' ? opts.code : '';

  if (Buffer.byteLength(code, 'utf8') > MAX_CODE_BYTES) {
    throw new Error('Snippet exceeds 64 KB maximum payload size');
  }

  const id = crypto.randomBytes(6).toString('hex');
  const setupStart = process.hrtime.bigint();
  const workdir = fs.mkdtempSync(path.join(TMP_ROOT, `kestrel-${id}-`));
  fs.chmodSync(workdir, 0o700);

  const scriptFile = path.join(workdir, runtime === 'python' ? 'snippet.py' : 'snippet.sh');
  const runnerFile = path.join(workdir, runtime === 'python' ? '_runner.py' : '_runner.sh');
  const timingFile = path.join(workdir, '.exec_ns');

  fs.writeFileSync(scriptFile, code, { encoding: 'utf8', mode: 0o600 });
  fs.writeFileSync(runnerFile, runtime === 'python' ? PY_RUNNER : BASH_RUNNER, {
    encoding: 'utf8',
    mode: 0o600,
  });

  const isolationLayers: string[] = ['userns', 'ipcns', 'utsns', 'pidns', 'mount-proc'];
  const args: string[] = ['--user', '--map-root-user', '--ipc', '--uts', '--pid', '--fork', '--mount-proc'];

  if (budget.networkIsolated) {
    args.push('--net');
    isolationLayers.push('netns');
  }

  if (budget.noNewPrivs || budget.dropCapabilities) {
    args.push('setpriv');
    if (budget.noNewPrivs) {
      args.push('--no-new-privs');
      isolationLayers.push('no_new_privs');
    }
    if (budget.dropCapabilities) {
      args.push('--bounding-set=-all');
      isolationLayers.push('cap_drop=all');
    }
  }

  const memBytes = budget.memoryMb * 1024 * 1024;
  const fsizeBytes = budget.maxFileSizeKb * 1024;
  args.push(
    'prlimit',
    `--as=${memBytes}`,
    `--cpu=${budget.cpuSeconds}`,
    `--nofile=${budget.maxOpenFiles}`,
    `--fsize=${fsizeBytes}`,
    '--'
  );
  isolationLayers.push(`prlimit(as=${budget.memoryMb}M,cpu=${budget.cpuSeconds}s,nofile=${budget.maxOpenFiles})`);

  if (runtime === 'python') {
    // -I isolated mode, -S skip site module for sub-30ms cold starts
    args.push('python3', '-I', '-S', runnerFile, scriptFile, timingFile);
  } else {
    args.push('bash', '--noprofile', '--norc', runnerFile, scriptFile, timingFile);
  }

  const cleanEnv: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin',
    HOME: workdir,
    TMPDIR: workdir,
    LANG: 'C.UTF-8',
    PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUNBUFFERED: '1',
  };

  const setupMs = nsToMs(process.hrtime.bigint() - setupStart);
  const runStart = process.hrtime.bigint();

  let stdoutChunks: Buffer[] = [];
  let stderrChunks: Buffer[] = [];
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let truncatedStdout = false;
  let truncatedStderr = false;
  let timedOut = false;
  let exitCode: number | null = null;
  let signal: string | null = null;

  try {
    await new Promise<void>((resolve) => {
      const child = spawn('unshare', args, {
        cwd: workdir,
        env: cleanEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      });

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          if (child.pid) {
            process.kill(-child.pid, 'SIGKILL');
          } else {
            child.kill('SIGKILL');
          }
        } catch {
          try {
            child.kill('SIGKILL');
          } catch {
            // already exited
          }
        }
      }, budget.wallTimeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdoutBytes >= budget.maxOutputBytes) {
          truncatedStdout = true;
          return;
        }
        const remaining = budget.maxOutputBytes - stdoutBytes;
        if (chunk.length > remaining) {
          stdoutChunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
          truncatedStdout = true;
        } else {
          stdoutChunks.push(chunk);
          stdoutBytes += chunk.length;
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        if (stderrBytes >= budget.maxOutputBytes) {
          truncatedStderr = true;
          return;
        }
        const remaining = budget.maxOutputBytes - stderrBytes;
        if (chunk.length > remaining) {
          stderrChunks.push(chunk.subarray(0, remaining));
          stderrBytes += remaining;
          truncatedStderr = true;
        } else {
          stderrChunks.push(chunk);
          stderrBytes += chunk.length;
        }
      });

      child.on('error', (err) => {
        clearTimeout(timer);
        const msg = Buffer.from(`Sandbox spawn error: ${err.message}\n`, 'utf8');
        stderrChunks.push(msg);
        exitCode = 127;
        resolve();
      });

      child.on('close', (code, sig) => {
        clearTimeout(timer);
        exitCode = code;
        signal = sig;
        resolve();
      });
    });

    const spawnWallMs = nsToMs(process.hrtime.bigint() - runStart);
    let execMs = 0;
    try {
      const raw = fs.readFileSync(timingFile, 'utf8').trim();
      const parsedNs = Number(raw);
      if (Number.isFinite(parsedNs) && parsedNs >= 0) {
        execMs = Math.min(spawnWallMs, Math.round(parsedNs / 10_000) / 100);
      }
    } catch {
      // timing file missing if killed before finally block (e.g. CPU/wall timeout)
      execMs = timedOut ? spawnWallMs : 0;
    }

    const coldStartMs = Math.max(0, Math.round((spawnWallMs - execMs) * 100) / 100);
    const stdout = Buffer.concat(stdoutChunks).toString('utf8');
    const stderr = Buffer.concat(stderrChunks).toString('utf8');

    const teardownStart = process.hrtime.bigint();
    safeRemoveDir(workdir);
    const teardownMs = nsToMs(process.hrtime.bigint() - teardownStart);
    const totalMs = Math.round((setupMs + coldStartMs + execMs + teardownMs) * 100) / 100;

    const result: SandboxExecResult = {
      id,
      runtime,
      profile,
      exitCode,
      signal,
      timedOut,
      truncatedStdout,
      truncatedStderr,
      stdout,
      stderr,
      isolationLayers,
      budget,
      timing: {
        setupMs,
        coldStartMs,
        execMs,
        teardownMs,
        totalMs,
      },
      timestamp: new Date().toISOString(),
    };

    if (typeof opts.compareStdout === 'string') {
      result.stdoutDiff = computeLineDiff(opts.compareStdout, stdout);
    }
    if (typeof opts.compareStderr === 'string') {
      result.stderrDiff = computeLineDiff(opts.compareStderr, stderr);
    }

    if (opts.recordInHistory !== false) {
      execHistory.unshift(result);
      if (execHistory.length > 40) {
        execHistory.length = 40;
      }
    }

    return result;
  } finally {
    safeRemoveDir(workdir);
  }
}

const execHistory: SandboxExecResult[] = [];

export function getExecHistory(): SandboxExecResult[] {
  return execHistory;
}

export async function runLatencyProbes(
  runtime: SandboxRuntime,
  count: number
): Promise<LatencyRunResponse> {
  const safeCount = Math.max(10, Math.min(100, Math.round(count)));
  const probeCode =
    runtime === 'python'
      ? 'print(1)\n'
      : 'echo 1\n';

  const wallStart = process.hrtime.bigint();
  const samples: LatencySampleRecord[] = [];

  for (let i = 0; i < safeCount; i++) {
    const res = await executeInSandbox({
      runtime,
      code: probeCode,
      profile: 'strict',
      recordInHistory: false,
    });
    samples.push({
      index: i + 1,
      runtime,
      coldStartMs: res.timing.coldStartMs,
      execMs: res.timing.execMs,
      totalMs: res.timing.totalMs,
      exitCode: res.exitCode,
    });
  }

  const wallDurationMs = nsToMs(process.hrtime.bigint() - wallStart);
  const coldValues = samples.map((s) => s.coldStartMs);
  const totalValues = samples.map((s) => s.totalMs);

  return {
    runtime,
    samples,
    stats: computePercentiles(coldValues),
    totalStats: computePercentiles(totalValues),
    histogram: buildHistogramBuckets(coldValues, 14, 50),
    runAt: new Date().toISOString(),
    wallDurationMs,
  };
}

// Live concurrent benchmark runner
const benchmarks = new Map<string, { snapshot: BenchmarkSnapshot; cancelled: boolean }>();

export function getBenchmark(id: string): BenchmarkSnapshot | null {
  return benchmarks.get(id)?.snapshot ?? null;
}

export function cancelBenchmark(id: string): boolean {
  const entry = benchmarks.get(id);
  if (!entry || entry.snapshot.status !== 'running') return false;
  entry.cancelled = true;
  entry.snapshot.status = 'cancelled';
  entry.snapshot.finishedAt = new Date().toISOString();
  return true;
}

export function startBenchmark(
  runtime: SandboxRuntime,
  totalEvalsInput: number,
  concurrencyInput: number
): BenchmarkSnapshot {
  const totalEvals = Math.max(20, Math.min(500, Math.round(totalEvalsInput)));
  const concurrency = Math.max(2, Math.min(32, Math.round(concurrencyInput)));
  const id = crypto.randomBytes(6).toString('hex');

  const snapshot: BenchmarkSnapshot = {
    id,
    status: 'running',
    runtime,
    totalEvals,
    concurrency,
    completedEvals: 0,
    succeededEvals: 0,
    failedEvals: 0,
    elapsedMs: 0,
    throughputPerSec: 0,
    stats: computePercentiles([]),
    totalStats: computePercentiles([]),
    histogram: [],
    points: [],
    startedAt: new Date().toISOString(),
    finishedAt: null,
    errorMessage: null,
  };

  const entry = { snapshot, cancelled: false };
  benchmarks.set(id, entry);

  // Evict older benchmark entries beyond 10
  if (benchmarks.size > 10) {
    const oldestKey = benchmarks.keys().next().value;
    if (oldestKey) benchmarks.delete(oldestKey);
  }

  const snippet =
    runtime === 'python'
      ? 'import json\nprint(json.dumps({"ok": True, "sum": sum(range(200))}))\n'
      : 'echo "sum=$((200 * 199 / 2)) ok=1"\n';

  const startNs = process.hrtime.bigint();
  let nextIdx = 0;

  const coldSamples: number[] = [];
  const totalSamples: number[] = [];

  const updateAggregates = () => {
    const elapsedMs = Math.max(1, nsToMs(process.hrtime.bigint() - startNs));
    snapshot.elapsedMs = elapsedMs;
    snapshot.throughputPerSec = Math.round((snapshot.completedEvals / (elapsedMs / 1000)) * 10) / 10;
    snapshot.stats = computePercentiles(coldSamples);
    snapshot.totalStats = computePercentiles(totalSamples);
    snapshot.histogram = buildHistogramBuckets(coldSamples, 14, 50);
  };

  const runWorker = async (workerId: number) => {
    while (!entry.cancelled) {
      const idx = nextIdx;
      if (idx >= totalEvals) return;
      nextIdx += 1;

      const res = await executeInSandbox({
        runtime,
        code: snippet,
        profile: 'strict',
        budget: { wallTimeoutMs: 5000, cpuSeconds: 2, memoryMb: 128 },
        recordInHistory: false,
      });

      if (entry.cancelled) return;

      const ok = res.exitCode === 0 && !res.timedOut;
      const offsetMs = nsToMs(process.hrtime.bigint() - startNs);
      coldSamples.push(res.timing.coldStartMs);
      totalSamples.push(res.timing.totalMs);

      snapshot.completedEvals += 1;
      if (ok) {
        snapshot.succeededEvals += 1;
      } else {
        snapshot.failedEvals += 1;
      }

      const point: BenchmarkPoint = {
        index: idx + 1,
        workerId,
        coldStartMs: res.timing.coldStartMs,
        totalMs: res.timing.totalMs,
        exitCode: res.exitCode,
        ok,
        finishedOffsetMs: offsetMs,
      };
      snapshot.points.push(point);

      if (snapshot.completedEvals % 4 === 0 || snapshot.completedEvals === totalEvals) {
        updateAggregates();
      }
    }
  };

  void Promise.all(Array.from({ length: concurrency }, (_, w) => runWorker(w + 1)))
    .then(() => {
      if (!entry.cancelled) {
        updateAggregates();
        snapshot.status = 'completed';
        snapshot.finishedAt = new Date().toISOString();
      }
    })
    .catch((err) => {
      entry.cancelled = true;
      snapshot.status = 'error';
      snapshot.errorMessage = err instanceof Error ? err.message : 'Benchmark failed';
      snapshot.finishedAt = new Date().toISOString();
    });

  return snapshot;
}

export async function runSecuritySuite(): Promise<SecuritySuiteResponse> {
  const startNs = process.hrtime.bigint();
  const results: SecurityProbeResult[] = [];

  for (const probe of SECURITY_PROBES) {
    const execRes = await executeInSandbox({
      runtime: probe.runtime,
      code: probe.code,
      profile: 'strict',
      budget: probe.budgetOverrides,
      recordInHistory: false,
    });

    const evalOut = evaluateSecurityProbe(probe.id, {
      exitCode: execRes.exitCode,
      signal: execRes.signal,
      timedOut: execRes.timedOut,
      stdout: execRes.stdout,
      stderr: execRes.stderr,
    });

    results.push({
      id: probe.id,
      name: probe.name,
      category: probe.category,
      runtime: probe.runtime,
      threat: probe.threat,
      expectedDefense: probe.expectedDefense,
      code: probe.code,
      status: evalOut.blocked ? 'blocked' : 'failed',
      verdict: evalOut.verdict,
      exitCode: execRes.exitCode,
      signal: execRes.signal,
      timedOut: execRes.timedOut,
      latencyMs: execRes.timing.totalMs,
      stdout: execRes.stdout.trim(),
      stderr: execRes.stderr.trim(),
    });
  }

  return {
    runAt: new Date().toISOString(),
    totalDurationMs: nsToMs(process.hrtime.bigint() - startNs),
    blockedCount: results.filter((r) => r.status === 'blocked').length,
    totalCount: results.length,
    results,
  };
}
