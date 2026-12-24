import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { DaemonInfo, SandboxBudget, SandboxRuntime } from '../lib/types';

interface CliPolicyViewProps {
  daemonInfo: DaemonInfo | null;
  runtime: SandboxRuntime;
  budget: SandboxBudget;
}

export function CliPolicyView({ daemonInfo, runtime, budget }: CliPolicyViewProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);

  const sampleSnippet = runtime === 'python' ? "import os; print('pid', os.getpid())" : 'echo pid=$$';
  const cliCommand = `node kestrel-cli.mjs --runtime ${runtime} --mem ${budget.memoryMb} --cpu ${budget.cpuSeconds} --nofile ${budget.maxOpenFiles} --fsize ${budget.maxFileSizeKb} -c "${sampleSnippet}"`;

  const unshareCommand = [
    'unshare',
    '--user --map-root-user',
    budget.networkIsolated ? '--net' : '',
    '--ipc --uts --pid --fork --mount-proc',
    budget.noNewPrivs || budget.dropCapabilities ? 'setpriv' : '',
    budget.noNewPrivs ? '--no-new-privs' : '',
    budget.dropCapabilities ? '--bounding-set=-all' : '',
    'prlimit',
    `--as=${budget.memoryMb * 1024 * 1024}`,
    `--cpu=${budget.cpuSeconds}`,
    `--nofile=${budget.maxOpenFiles}`,
    `--fsize=${budget.maxFileSizeKb * 1024}`,
    '--',
    runtime === 'python' ? 'python3 -I -S snippet.py' : 'bash --noprofile --norc snippet.sh',
  ]
    .filter(Boolean)
    .join(' ');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            CLI Daemon & Host Isolation Profile
          </h1>
          <p className="mt-1 text-sm text-slate-600 max-w-2xl">
            Live capability probe of the underlying Linux/gVisor kernel, plus the exact standalone CLI invocation matching your current sandbox policy.
          </p>
        </div>

        <a
          href="/api/cli/kestrel-cli.mjs"
          download="kestrel-cli.mjs"
          className="inline-flex items-center gap-2 rounded-md bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] whitespace-nowrap shrink-0"
        >
          <Download className="h-4 w-4" />
          <span>Download kestrel-cli.mjs</span>
        </a>
      </div>

      {/* Host summary strip */}
      <section className="grid grid-cols-2 gap-px rounded-lg border border-slate-200 bg-slate-200 overflow-hidden sm:grid-cols-4">
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Kernel</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-900 truncate">
            {daemonInfo?.kernel ?? 'Detecting…'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Python runtime</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-900 truncate">
            {daemonInfo?.pythonVersion ?? '—'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Daemon runtime</div>
          <div className="mt-1 font-mono text-sm font-medium text-slate-900">
            Node {daemonInfo?.nodeVersion ?? '—'}
          </div>
        </div>
        <div className="bg-white px-4 py-3.5">
          <div className="text-xs text-slate-500">Host resources</div>
          <div className="mt-1 font-mono text-sm font-medium tabular-nums text-slate-900">
            {daemonInfo ? `${daemonInfo.cpuCount} vCPU · ${daemonInfo.totalMemoryMb} MB` : '—'}
          </div>
        </div>
      </section>

      {/* Capability matrix */}
      <section className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Verified kernel isolation primitives</h2>
          {daemonInfo && (
            <p className="mt-0.5 text-xs text-slate-500">Active stack: {daemonInfo.isolationEngine}</p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="py-2.5 px-4 font-medium">Primitive</th>
                <th className="py-2.5 px-4 font-medium">Enforcement Flag</th>
                <th className="py-2.5 px-4 font-medium">Purpose</th>
                <th className="py-2.5 px-4 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(daemonInfo?.capabilities ?? []).map((cap) => (
                <tr key={cap.name} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                    {cap.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700">{cap.flag}</td>
                  <td className="py-2.5 px-4 text-slate-600">{cap.detail}</td>
                  <td
                    className={`py-2.5 px-4 text-right font-semibold whitespace-nowrap ${
                      cap.available ? 'text-[#15803D]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {cap.available ? 'Available' : 'Unavailable'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* CLI Invocation & Raw Kernel Command */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Single-file CLI usage</h2>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {copiedCmd ? <Check className="h-3.5 w-3.5 text-[#15803D]" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedCmd ? 'Copied' : 'Copy command'}</span>
            </button>
          </div>
          <pre className="kestrel-scroll overflow-x-auto rounded-md border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs text-slate-100">
            {cliCommand}
          </pre>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold text-slate-700">
            Underlying zero-config kernel invocation
          </h3>
          <pre className="kestrel-scroll overflow-x-auto rounded-md border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs text-slate-800 whitespace-pre-wrap break-all">
            {unshareCommand}
          </pre>
        </div>
      </section>
    </div>
  );
}
