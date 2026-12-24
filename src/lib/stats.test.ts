import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHistogramBuckets,
  clampBudget,
  computeLineDiff,
  computePercentiles,
  evaluateSecurityProbe,
} from './stats.ts';

test('computePercentiles handles empty and populated latency samples', () => {
  const empty = computePercentiles([]);
  assert.equal(empty.count, 0);
  assert.equal(empty.p50, 0);

  const stats = computePercentiles([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  assert.equal(stats.count, 10);
  assert.equal(stats.min, 10);
  assert.equal(stats.max, 100);
  assert.equal(stats.mean, 55);
  assert.equal(stats.p50, 50);
  assert.equal(stats.p95, 100);
  assert.equal(stats.p99, 100);
  assert.equal(stats.under50msPct, 50);
});

test('buildHistogramBuckets groups samples and flags buckets above 50ms budget', () => {
  const buckets = buildHistogramBuckets([18, 22, 24, 29, 31, 45, 58, 62], 8, 50);
  assert.equal(buckets.length, 8);
  const totalCount = buckets.reduce((acc, b) => acc + b.count, 0);
  assert.equal(totalCount, 8);
  assert.equal(buckets.some((b) => b.aboveBudget), true);
  assert.equal(buckets.some((b) => !b.aboveBudget), true);
});

test('computeLineDiff produces structured added, removed, and equal lines', () => {
  const prev = 'alpha\nbeta\ngamma\n';
  const next = 'alpha\nbeta-updated\ngamma\ndelta\n';
  const diff = computeLineDiff(prev, next);
  assert.equal(diff.unchanged, 2);
  assert.equal(diff.removed, 1);
  assert.equal(diff.added, 2);
  assert.deepEqual(
    diff.lines.map((l) => l.kind),
    ['equal', 'removed', 'added', 'equal', 'added']
  );
});

test('clampBudget enforces safe server bounds', () => {
  const clamped = clampBudget(
    {
      cpuSeconds: 999,
      memoryMb: 4,
      wallTimeoutMs: 999999,
      maxOpenFiles: 2,
      maxFileSizeKb: 999999,
      maxOutputBytes: 100,
    },
    'strict'
  );
  assert.equal(clamped.cpuSeconds, 10);
  assert.equal(clamped.memoryMb, 64);
  assert.equal(clamped.wallTimeoutMs, 10000);
  assert.equal(clamped.maxOpenFiles, 16);
  assert.equal(clamped.maxFileSizeKb, 8192);
  assert.equal(clamped.maxOutputBytes, 1024);
});

test('evaluateSecurityProbe distinguishes blocked vs open escape outcomes', () => {
  const blockedNet = evaluateSecurityProbe('net-outbound-tcp', {
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdout: 'NET_BLOCKED 101 Network is unreachable\n',
    stderr: '',
  });
  assert.equal(blockedNet.blocked, true);

  const openNet = evaluateSecurityProbe('net-outbound-tcp', {
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdout: 'NET_OPEN\n',
    stderr: '',
  });
  assert.equal(openNet.blocked, false);

  const pidIso = evaluateSecurityProbe('pid-namespace-isolation', {
    exitCode: 0,
    signal: null,
    timedOut: false,
    stdout: 'SELF_PID=1\nPROC_COUNT=1\nVISIBLE=1\n',
    stderr: '',
  });
  assert.equal(pidIso.blocked, true);

  const cpuKill = evaluateSecurityProbe('res-cpu-timeout', {
    exitCode: 1,
    signal: null,
    timedOut: false,
    stdout: '',
    stderr: 'unshare: sigprocmask unblock failed: Invalid argument',
  });
  assert.equal(cpuKill.blocked, true);
});
