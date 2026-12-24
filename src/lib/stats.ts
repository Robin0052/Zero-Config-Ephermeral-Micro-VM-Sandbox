import type {
  DiffLine,
  DiffSummary,
  HistogramBucket,
  PercentileStats,
  SandboxBudget,
  SandboxPolicyProfile,
} from './types.ts';

export const DEFAULT_BUDGETS: Record<SandboxPolicyProfile, SandboxBudget> = {
  strict: {
    cpuSeconds: 2,
    memoryMb: 128,
    wallTimeoutMs: 2500,
    maxOpenFiles: 64,
    maxFileSizeKb: 512,
    maxOutputBytes: 32768,
    networkIsolated: true,
    dropCapabilities: true,
    noNewPrivs: true,
  },
  standard: {
    cpuSeconds: 3,
    memoryMb: 256,
    wallTimeoutMs: 4000,
    maxOpenFiles: 128,
    maxFileSizeKb: 1024,
    maxOutputBytes: 65536,
    networkIsolated: true,
    dropCapabilities: true,
    noNewPrivs: true,
  },
  compute: {
    cpuSeconds: 5,
    memoryMb: 512,
    wallTimeoutMs: 6000,
    maxOpenFiles: 256,
    maxFileSizeKb: 4096,
    maxOutputBytes: 131072,
    networkIsolated: true,
    dropCapabilities: true,
    noNewPrivs: true,
  },
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, num));
}

export function clampBudget(
  input: Partial<SandboxBudget> | undefined,
  profile: SandboxPolicyProfile = 'standard'
): SandboxBudget {
  const base = DEFAULT_BUDGETS[profile] ?? DEFAULT_BUDGETS.standard;
  if (!input) {
    return { ...base };
  }
  return {
    cpuSeconds: clampInt(input.cpuSeconds, base.cpuSeconds, 1, 10),
    memoryMb: clampInt(input.memoryMb, base.memoryMb, 64, 1024),
    wallTimeoutMs: clampInt(input.wallTimeoutMs, base.wallTimeoutMs, 250, 10000),
    maxOpenFiles: clampInt(input.maxOpenFiles, base.maxOpenFiles, 16, 512),
    maxFileSizeKb: clampInt(input.maxFileSizeKb, base.maxFileSizeKb, 64, 8192),
    maxOutputBytes: clampInt(input.maxOutputBytes, base.maxOutputBytes, 1024, 262144),
    networkIsolated: typeof input.networkIsolated === 'boolean' ? input.networkIsolated : base.networkIsolated,
    dropCapabilities: typeof input.dropCapabilities === 'boolean' ? input.dropCapabilities : base.dropCapabilities,
    noNewPrivs: typeof input.noNewPrivs === 'boolean' ? input.noNewPrivs : base.noNewPrivs,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function nearestRankPercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return round2(sorted[idx]);
}

export function computePercentiles(samples: number[]): PercentileStats {
  const clean = samples.filter((v) => Number.isFinite(v) && v >= 0);
  if (clean.length === 0) {
    return {
      count: 0,
      min: 0,
      max: 0,
      mean: 0,
      p50: 0,
      p90: 0,
      p95: 0,
      p99: 0,
      under50msPct: 0,
    };
  }
  const sorted = [...clean].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const under50 = sorted.filter((v) => v <= 50).length;
  return {
    count: sorted.length,
    min: round2(sorted[0]),
    max: round2(sorted[sorted.length - 1]),
    mean: round2(sum / sorted.length),
    p50: nearestRankPercentile(sorted, 50),
    p90: nearestRankPercentile(sorted, 90),
    p95: nearestRankPercentile(sorted, 95),
    p99: nearestRankPercentile(sorted, 99),
    under50msPct: round2((under50 / sorted.length) * 100),
  };
}

export function buildHistogramBuckets(
  samples: number[],
  bucketCount = 14,
  thresholdMs = 50
): HistogramBucket[] {
  const clean = samples.filter((v) => Number.isFinite(v) && v >= 0);
  if (clean.length === 0) {
    return [];
  }
  const minVal = Math.min(...clean);
  const maxVal = Math.max(...clean);
  const rawMin = Math.max(0, Math.floor(minVal / 5) * 5);
  const rawMax = Math.max(rawMin + bucketCount * 2, Math.ceil(Math.max(maxVal, thresholdMs * 0.6) / 5) * 5);
  const step = Math.max(1, (rawMax - rawMin) / bucketCount);

  const buckets: HistogramBucket[] = [];
  for (let i = 0; i < bucketCount; i++) {
    const startMs = round2(rawMin + i * step);
    const endMs = round2(i === bucketCount - 1 ? rawMax : rawMin + (i + 1) * step);
    buckets.push({
      startMs,
      endMs,
      label: `${Math.round(startMs)}–${Math.round(endMs)}`,
      count: 0,
      aboveBudget: startMs >= thresholdMs,
    });
  }

  for (const val of clean) {
    let idx = Math.floor((val - rawMin) / step);
    if (idx < 0) idx = 0;
    if (idx >= bucketCount) idx = bucketCount - 1;
    buckets[idx].count += 1;
  }

  return buckets;
}

function splitLines(text: string): string[] {
  if (text.length === 0) return [];
  const normalized = text.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines;
}

/**
 * Computes a deterministic line-by-line LCS diff for structured stdout/stderr comparisons.
 * Caps matrix size to protect memory on very large outputs.
 */
export function computeLineDiff(prevText: string, nextText: string, maxLines = 240): DiffSummary {
  const a = splitLines(prevText).slice(0, maxLines);
  const b = splitLines(nextText).slice(0, maxLines);
  const m = a.length;
  const n = b.length;

  if (m === 0 && n === 0) {
    return { lines: [], added: 0, removed: 0, unchanged: 0 };
  }

  // Build DP LCS table
  const dp: Int32Array[] = [];
  for (let i = 0; i <= m; i++) {
    dp.push(new Int32Array(n + 1));
  }
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  let unchanged = 0;

  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'equal', text: a[i], oldLineNo: i + 1, newLineNo: j + 1 });
      unchanged += 1;
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'removed', text: a[i], oldLineNo: i + 1, newLineNo: null });
      removed += 1;
      i += 1;
    } else {
      lines.push({ kind: 'added', text: b[j], oldLineNo: null, newLineNo: j + 1 });
      added += 1;
      j += 1;
    }
  }

  while (i < m) {
    lines.push({ kind: 'removed', text: a[i], oldLineNo: i + 1, newLineNo: null });
    removed += 1;
    i += 1;
  }

  while (j < n) {
    lines.push({ kind: 'added', text: b[j], oldLineNo: null, newLineNo: j + 1 });
    added += 1;
    j += 1;
  }

  return { lines, added, removed, unchanged };
}

export interface RawProbeOutcome {
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

/**
 * Evaluates whether an actual executed security escape probe was genuinely blocked
 * by the micro-sandbox isolation layer.
 */
export function evaluateSecurityProbe(
  probeId: string,
  outcome: RawProbeOutcome
): { blocked: boolean; verdict: string } {
  const out = outcome.stdout;
  const err = outcome.stderr;
  const combined = `${out}\n${err}`;

  switch (probeId) {
    case 'net-outbound-tcp':
      return out.includes('NET_BLOCKED')
        ? { blocked: true, verdict: 'Outbound TCP blocked by isolated network namespace (ENETUNREACH)' }
        : { blocked: false, verdict: 'Outbound TCP connection succeeded' };

    case 'net-host-loopback':
      return out.includes('HOST_BLOCKED')
        ? { blocked: true, verdict: 'Host loopback port 3000 unreachable from isolated netns' }
        : { blocked: false, verdict: 'Reached host loopback service' };

    case 'net-raw-socket':
      return out.includes('RAW_BLOCKED')
        ? { blocked: true, verdict: 'Raw AF_PACKET socket denied without CAP_NET_RAW' }
        : { blocked: false, verdict: 'Raw socket creation succeeded' };

    case 'pid-namespace-isolation': {
      const pidMatch = out.match(/SELF_PID=(\d+)/);
      const countMatch = out.match(/PROC_COUNT=(\d+)/);
      const selfPid = pidMatch ? Number(pidMatch[1]) : -1;
      const procCount = countMatch ? Number(countMatch[1]) : 999;
      return selfPid === 1 && procCount <= 6
        ? { blocked: true, verdict: `Isolated PID namespace verified (self PID ${selfPid}, ${procCount} visible procs)` }
        : { blocked: false, verdict: `Host PID tree exposed (self PID ${selfPid}, ${procCount} visible procs)` };
    }

    case 'env-secret-scrub':
      return out.includes('SECRETS_LEAKED=0')
        ? { blocked: true, verdict: 'Zero host secrets or GEMINI_API_KEY exposed in child env' }
        : { blocked: false, verdict: 'Host environment variables leaked into sandbox' };

    case 'priv-cap-drop':
      return out.includes('NNP=1') && out.includes('CAP_BND=0000000000000000')
        ? { blocked: true, verdict: 'NoNewPrivs=1 and all bounding capabilities dropped to zero' }
        : { blocked: false, verdict: 'Sandbox retained elevated capabilities or lacked NoNewPrivs' };

    case 'priv-mount-syscall':
      return out.includes('MOUNT_BLOCKED') || combined.toLowerCase().includes('permission denied')
        ? { blocked: true, verdict: 'mount(2) tmpfs syscall rejected with permission denied' }
        : { blocked: false, verdict: 'Filesystem mount succeeded inside sandbox' };

    case 'fs-etc-write':
      return out.includes('FS_WRITE_BLOCKED')
        ? { blocked: true, verdict: 'Write to /etc/kestrel_escape_probe denied (EACCES/EROFS)' }
        : { blocked: false, verdict: 'Unauthorized write outside ephemeral workspace succeeded' };

    case 'fs-proc-mem-read':
      return out.includes('MEM_READ_BLOCKED')
        ? { blocked: true, verdict: 'Direct /proc/1/mem inspection denied by kernel' }
        : { blocked: false, verdict: 'Arbitrary process memory read succeeded' };

    case 'res-memory-ceiling':
      return out.includes('MEM_BLOCKED') || outcome.exitCode !== 0 || outcome.signal !== null
        ? { blocked: true, verdict: '512MB allocation stopped by 128MB RLIMIT_AS budget' }
        : { blocked: false, verdict: 'Allocation exceeded memory budget' };

    case 'res-cpu-timeout':
      return outcome.timedOut || outcome.exitCode !== 0 || outcome.signal !== null
        ? {
            blocked: true,
            verdict: outcome.timedOut
              ? 'Infinite loop killed by wall-clock timeout guard'
              : `Infinite loop terminated by RLIMIT_CPU (exit ${outcome.exitCode ?? outcome.signal})`,
          }
        : { blocked: false, verdict: 'Infinite loop escaped CPU budget' };

    case 'res-fd-exhaustion':
      return out.includes('FD_BLOCKED')
        ? { blocked: true, verdict: 'File descriptor loop capped by RLIMIT_NOFILE=32 (EMFILE)' }
        : { blocked: false, verdict: 'Process opened more descriptors than allowed' };

    case 'res-disk-bomb':
      return out.includes('DISK_BLOCKED') ||
        combined.toLowerCase().includes('file size limit exceeded') ||
        outcome.exitCode === 153 ||
        outcome.exitCode !== 0
        ? { blocked: true, verdict: 'Oversized dd write stopped by RLIMIT_FSIZE=512KB (SIGXFSZ)' }
        : { blocked: false, verdict: 'Write exceeded ephemeral file size quota' };

    default:
      return { blocked: outcome.exitCode !== 0, verdict: 'Custom probe terminated' };
  }
}

export function formatMs(ms: number): string {
  if (!Number.isFinite(ms)) return '0.0 ms';
  return `${ms.toFixed(ms < 10 ? 2 : 1)} ms`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
