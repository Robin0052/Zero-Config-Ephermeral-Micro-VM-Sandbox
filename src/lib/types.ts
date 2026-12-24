export type SandboxRuntime = 'python' | 'bash';

export type SandboxPolicyProfile = 'strict' | 'standard' | 'compute';

export interface SandboxBudget {
  cpuSeconds: number;
  memoryMb: number;
  wallTimeoutMs: number;
  maxOpenFiles: number;
  maxFileSizeKb: number;
  maxOutputBytes: number;
  networkIsolated: boolean;
  dropCapabilities: boolean;
  noNewPrivs: boolean;
}

export interface DiffLine {
  kind: 'equal' | 'added' | 'removed';
  text: string;
  oldLineNo: number | null;
  newLineNo: number | null;
}

export interface DiffSummary {
  lines: DiffLine[];
  added: number;
  removed: number;
  unchanged: number;
}

export interface SandboxTiming {
  setupMs: number;
  coldStartMs: number;
  execMs: number;
  teardownMs: number;
  totalMs: number;
}

export interface SandboxExecResult {
  id: string;
  runtime: SandboxRuntime;
  profile: SandboxPolicyProfile;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  truncatedStdout: boolean;
  truncatedStderr: boolean;
  stdout: string;
  stderr: string;
  isolationLayers: string[];
  budget: SandboxBudget;
  timing: SandboxTiming;
  timestamp: string;
  stdoutDiff?: DiffSummary;
  stderrDiff?: DiffSummary;
}

export interface PercentileStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  p50: number;
  p90: number;
  p95: number;
  p99: number;
  under50msPct: number;
}

export interface HistogramBucket {
  startMs: number;
  endMs: number;
  label: string;
  count: number;
  aboveBudget: boolean;
}

export interface LatencySampleRecord {
  index: number;
  runtime: SandboxRuntime;
  coldStartMs: number;
  execMs: number;
  totalMs: number;
  exitCode: number | null;
}

export interface LatencyRunResponse {
  runtime: SandboxRuntime;
  samples: LatencySampleRecord[];
  stats: PercentileStats;
  totalStats: PercentileStats;
  histogram: HistogramBucket[];
  runAt: string;
  wallDurationMs: number;
}

export interface BenchmarkPoint {
  index: number;
  workerId: number;
  coldStartMs: number;
  totalMs: number;
  exitCode: number | null;
  ok: boolean;
  finishedOffsetMs: number;
}

export interface BenchmarkSnapshot {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  runtime: SandboxRuntime;
  totalEvals: number;
  concurrency: number;
  completedEvals: number;
  succeededEvals: number;
  failedEvals: number;
  elapsedMs: number;
  throughputPerSec: number;
  stats: PercentileStats;
  totalStats: PercentileStats;
  histogram: HistogramBucket[];
  points: BenchmarkPoint[];
  startedAt: string;
  finishedAt: string | null;
  errorMessage: string | null;
}

export type SecurityCategory =
  | 'Network'
  | 'Filesystem'
  | 'Process'
  | 'Privilege'
  | 'Resource';

export interface SecurityProbeDefinition {
  id: string;
  name: string;
  category: SecurityCategory;
  runtime: SandboxRuntime;
  threat: string;
  expectedDefense: string;
  code: string;
  budgetOverrides?: Partial<SandboxBudget>;
}

export interface SecurityProbeResult {
  id: string;
  name: string;
  category: SecurityCategory;
  runtime: SandboxRuntime;
  threat: string;
  expectedDefense: string;
  code: string;
  status: 'blocked' | 'failed';
  verdict: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  latencyMs: number;
  stdout: string;
  stderr: string;
}

export interface SecuritySuiteResponse {
  runAt: string;
  totalDurationMs: number;
  blockedCount: number;
  totalCount: number;
  results: SecurityProbeResult[];
}

export interface KernelCapabilityInfo {
  name: string;
  flag: string;
  available: boolean;
  detail: string;
}

export interface DaemonInfo {
  kernel: string;
  nodeVersion: string;
  pythonVersion: string;
  bashVersion: string;
  isolationEngine: string;
  cpuCount: number;
  totalMemoryMb: number;
  capabilities: KernelCapabilityInfo[];
}
