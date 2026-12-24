import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cancelBenchmark,
  executeInSandbox,
  getBenchmark,
  getDaemonInfo,
  getExecHistory,
  runLatencyProbes,
  runSecuritySuite,
  startBenchmark,
} from './server/sandbox.ts';
import { KESTREL_CLI_SOURCE } from './server/cliTemplate.ts';
import type { SandboxPolicyProfile, SandboxRuntime } from './src/lib/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.get('/api/info', (_req, res) => {
  try {
    res.json(getDaemonInfo());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect kernel capabilities' });
  }
});

app.get('/api/history', (_req, res) => {
  res.json({ items: getExecHistory() });
});

app.post('/api/exec', async (req, res) => {
  try {
    const body = req.body ?? {};
    const runtime: SandboxRuntime = body.runtime === 'bash' ? 'bash' : 'python';
    const profile: SandboxPolicyProfile =
      body.profile === 'strict' || body.profile === 'compute' ? body.profile : 'standard';

    if (typeof body.code !== 'string' || body.code.trim().length === 0) {
      res.status(400).json({ error: 'Provide a non-empty Python or Bash snippet.' });
      return;
    }

    const result = await executeInSandbox({
      runtime,
      code: body.code,
      profile,
      budget: typeof body.budget === 'object' && body.budget !== null ? body.budget : undefined,
      compareStdout: typeof body.compareStdout === 'string' ? body.compareStdout : undefined,
      compareStderr: typeof body.compareStderr === 'string' ? body.compareStderr : undefined,
      recordInHistory: true,
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Sandbox execution failed' });
  }
});

app.post('/api/latency/sample', async (req, res) => {
  try {
    const body = req.body ?? {};
    const runtime: SandboxRuntime = body.runtime === 'bash' ? 'bash' : 'python';
    const count = typeof body.count === 'number' && Number.isFinite(body.count) ? body.count : 30;
    const report = await runLatencyProbes(runtime, count);
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Latency probe run failed' });
  }
});

app.post('/api/benchmark', (req, res) => {
  try {
    const body = req.body ?? {};
    const runtime: SandboxRuntime = body.runtime === 'bash' ? 'bash' : 'python';
    const totalEvals = typeof body.totalEvals === 'number' ? body.totalEvals : 500;
    const concurrency = typeof body.concurrency === 'number' ? body.concurrency : 16;
    const snapshot = startBenchmark(runtime, totalEvals, concurrency);
    res.status(202).json(snapshot);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to start benchmark' });
  }
});

app.get('/api/benchmark/:id', (req, res) => {
  const snap = getBenchmark(req.params.id);
  if (!snap) {
    res.status(404).json({ error: 'Benchmark run not found' });
    return;
  }
  res.json(snap);
});

app.post('/api/benchmark/:id/cancel', (req, res) => {
  const ok = cancelBenchmark(req.params.id);
  res.json({ cancelled: ok });
});

app.post('/api/security/run', async (_req, res) => {
  try {
    const suite = await runSecuritySuite();
    res.json(suite);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Security suite failed' });
  }
});

app.get('/api/cli/kestrel-cli.mjs', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="kestrel-cli.mjs"');
  res.send(KESTREL_CLI_SOURCE);
});

async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kestrel daemon listening on http://localhost:${PORT}`);
  });
}

void start();
