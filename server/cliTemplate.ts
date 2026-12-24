export const KESTREL_CLI_SOURCE = `#!/usr/bin/env node
/**
 * Kestrel — Single-file zero-config ephemeral micro-sandbox CLI
 * Usage:
 *   node kestrel-cli.mjs --runtime python --mem 128 --cpu 2 -c "print('isolated', 1+1)"
 *   node kestrel-cli.mjs --runtime bash --net-off -c "echo pid=$$; env | wc -l"
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArgs(argv) {
  const out = { runtime: 'python', memMb: 128, cpuSec: 2, nofile: 64, fsizeKb: 512, code: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--runtime' && argv[i + 1]) out.runtime = argv[++i];
    else if (a === '--mem' && argv[i + 1]) out.memMb = Number(argv[++i]);
    else if (a === '--cpu' && argv[i + 1]) out.cpuSec = Number(argv[++i]);
    else if (a === '--nofile' && argv[i + 1]) out.nofile = Number(argv[++i]);
    else if (a === '--fsize' && argv[i + 1]) out.fsizeKb = Number(argv[++i]);
    else if (a === '-c' && argv[i + 1]) out.code = argv[++i];
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
if (!opts.code) {
  console.error('Provide code with -c "<snippet>"');
  process.exit(2);
}

const tmpRoot = path.resolve(os.tmpdir());
const workdir = fs.mkdtempSync(path.join(tmpRoot, 'kestrel-' + crypto.randomBytes(4).toString('hex') + '-'));
const script = path.join(workdir, opts.runtime === 'bash' ? 'snippet.sh' : 'snippet.py');
fs.writeFileSync(script, opts.code, { mode: 0o600 });

const args = [
  '--user', '--map-root-user', '--net', '--ipc', '--uts', '--pid', '--fork', '--mount-proc',
  'setpriv', '--no-new-privs', '--bounding-set=-all',
  'prlimit',
  '--as=' + (opts.memMb * 1024 * 1024),
  '--cpu=' + opts.cpuSec,
  '--nofile=' + opts.nofile,
  '--fsize=' + (opts.fsizeKb * 1024),
  '--',
  ...(opts.runtime === 'bash' ? ['bash', '--noprofile', '--norc', script] : ['python3', '-I', '-S', script]),
];

const t0 = process.hrtime.bigint();
const child = spawn('unshare', args, {
  cwd: workdir,
  env: { PATH: '/usr/bin:/bin', HOME: workdir, TMPDIR: workdir, LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let stdout = '';
let stderr = '';
child.stdout.on('data', (c) => { stdout += c.toString('utf8'); });
child.stderr.on('data', (c) => { stderr += c.toString('utf8'); });
child.on('close', (code, signal) => {
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;
  fs.rmSync(workdir, { recursive: true, force: true });
  console.log(JSON.stringify({ exitCode: code, signal, totalMs: Math.round(totalMs * 100) / 100, stdout, stderr }, null, 2));
});
`;
