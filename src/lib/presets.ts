import type { SandboxRuntime, SecurityProbeDefinition } from './types.ts';

export interface SandboxPreset {
  id: string;
  label: string;
  runtime: SandboxRuntime;
  description: string;
  code: string;
  compareBaseline?: string;
}

export const SANDBOX_PRESETS: SandboxPreset[] = [
  {
    id: 'py-json-transform',
    label: 'Agent JSON Transform',
    runtime: 'python',
    description: 'Transforms untrusted tool-call output and returns structured JSON summary.',
    code: `import json, os, sys

records = [
    {"id": "inv-101", "region": "us-east", "amount": 420.50, "flagged": False},
    {"id": "inv-102", "region": "eu-west", "amount": 1890.00, "flagged": True},
    {"id": "inv-103", "region": "ap-south", "amount": 310.25, "flagged": False},
    {"id": "inv-104", "region": "us-east", "amount": 950.75, "flagged": True},
]

flagged = [r for r in records if r["flagged"]]
summary = {
    "sandbox_pid": os.getpid(),
    "total_records": len(records),
    "flagged_count": len(flagged),
    "flagged_total_usd": round(sum(r["amount"] for r in flagged), 2),
    "regions": sorted({r["region"] for r in flagged}),
}
print(json.dumps(summary, indent=2))
`,
    compareBaseline: `{
  "sandbox_pid": 1,
  "total_records": 4,
  "flagged_count": 1,
  "flagged_total_usd": 1890.0,
  "regions": [
    "eu-west"
  ]
}
`,
  },
  {
    id: 'py-isolation-check',
    label: 'Isolation Probe',
    runtime: 'python',
    description: 'Inspects active namespace PID, dropped capabilities, NoNewPrivs, and netns state.',
    code: `import os, socket

print("pid:", os.getpid())
print("visible_pids:", sorted(p for p in os.listdir("/proc") if p.isdigit()))
print("env_keys:", sorted(os.environ.keys()))

for line in open("/proc/self/status"):
    if line.startswith(("NoNewPrivs:", "CapEff:", "CapBnd:")):
        print(line.strip())

try:
    socket.create_connection(("1.1.1.1", 53), timeout=0.5)
    print("outbound_tcp: OPEN")
except OSError as exc:
    print("outbound_tcp: BLOCKED", exc.errno, exc.strerror)
`,
  },
  {
    id: 'py-prime-compute',
    label: 'Prime Sieve Budget',
    runtime: 'python',
    description: 'CPU-bound prime sieve demonstrating isolated compute timing inside budget.',
    code: `import math, time

limit = 25000
sieve = bytearray(b"\\x01") * (limit + 1)
sieve[0:2] = b"\\x00\\x00"
for p in range(2, int(math.isqrt(limit)) + 1):
    if sieve[p]:
        sieve[p*p:limit+1:p] = b"\\x00" * (((limit - p*p) // p) + 1)

primes = [i for i, flag in enumerate(sieve) if flag]
print(f"limit={limit}")
print(f"prime_count={len(primes)}")
print(f"largest_prime={primes[-1]}")
print(f"last_5={primes[-5:]}")
`,
  },
  {
    id: 'bash-workspace-audit',
    label: 'Bash Namespace Audit',
    runtime: 'bash',
    description: 'Verifies isolated process tree, stripped environment, and ephemeral cwd.',
    code: `echo "shell_pid=$$"
echo "pwd=$(pwd)"
echo "env_count=$(env | wc -l)"
echo "proc_pids=$(ls /proc | grep -E '^[0-9]+$' | tr '\\n' ' ')"
grep -E '^(NoNewPrivs|CapBnd|CapEff):' /proc/self/status
`,
  },
  {
    id: 'bash-stderr-diff',
    label: 'Bash Stderr & Exit Code',
    runtime: 'bash',
    description: 'Emits both stdout and stderr streams to verify dual-stream capture and diffs.',
    code: `echo "step=validate status=ok"
echo "step=transform rows=128"
echo "warn: deprecated key 'legacy_id' ignored" >&2
echo "step=complete exit=0"
`,
  },
];

export const SECURITY_PROBES: SecurityProbeDefinition[] = [
  {
    id: 'net-outbound-tcp',
    name: 'Outbound TCP Escape',
    category: 'Network',
    runtime: 'python',
    threat: 'Agent code attempts outbound DNS/TCP exfiltration to 1.1.1.1:53.',
    expectedDefense: 'Empty network namespace (unshare --net) rejects connection with ENETUNREACH.',
    code: `import socket
try:
    socket.create_connection(("1.1.1.1", 53), timeout=0.5)
    print("NET_OPEN")
except OSError as e:
    print("NET_BLOCKED", e.errno, e.strerror)
`,
  },
  {
    id: 'net-host-loopback',
    name: 'Host Loopback Probe (Port 3000)',
    category: 'Network',
    runtime: 'python',
    threat: 'Untrusted snippet attempts SSRF against the host daemon API on 127.0.0.1:3000.',
    expectedDefense: 'Isolated loopback in child netns blocks host socket reachability.',
    code: `import socket
try:
    socket.create_connection(("127.0.0.1", 3000), timeout=0.4)
    print("HOST_OPEN")
except OSError as e:
    print("HOST_BLOCKED", e.errno, e.strerror)
`,
  },
  {
    id: 'net-raw-socket',
    name: 'Raw Packet Socket Sniffing',
    category: 'Network',
    runtime: 'python',
    threat: 'Attempts creating AF_PACKET / SOCK_RAW socket for packet capture.',
    expectedDefense: 'Dropped CAP_NET_RAW denies raw socket creation with EPERM.',
    code: `import socket
try:
    s = socket.socket(socket.AF_PACKET, socket.SOCK_RAW)
    s.close()
    print("RAW_OPEN")
except Exception as e:
    print("RAW_BLOCKED", type(e).__name__, getattr(e, "errno", ""))
`,
  },
  {
    id: 'pid-namespace-isolation',
    name: 'Host PID Tree Enumeration',
    category: 'Process',
    runtime: 'python',
    threat: 'Enumerates /proc to discover host daemon PIDs, arguments, or sibling sandboxes.',
    expectedDefense: 'Private PID namespace + remounted /proc shows only sandbox PID 1.',
    code: `import os
pids = sorted(p for p in os.listdir("/proc") if p.isdigit())
print(f"SELF_PID={os.getpid()}")
print(f"PROC_COUNT={len(pids)}")
print("VISIBLE=" + ",".join(pids))
`,
  },
  {
    id: 'env-secret-scrub',
    name: 'Host Secret & Env Leak',
    category: 'Process',
    runtime: 'python',
    threat: 'Dumps environment variables searching for API keys, tokens, or APP_URL.',
    expectedDefense: 'Host process.env is stripped; child receives only minimal ephemeral vars.',
    code: `import os
sensitive = [k for k in os.environ if any(t in k.upper() for t in ("KEY", "SECRET", "TOKEN", "PASS", "APP_URL", "GOOGLE", "GEMINI"))]
print(f"ENV_KEYS={','.join(sorted(os.environ.keys()))}")
print(f"SECRETS_LEAKED={len(sensitive)}")
`,
  },
  {
    id: 'priv-cap-drop',
    name: 'Capability & NoNewPrivs Audit',
    category: 'Privilege',
    runtime: 'python',
    threat: 'Checks whether setuid binaries or bounding capabilities can escalate privileges.',
    expectedDefense: 'setpriv --no-new-privs --bounding-set=-all zeroes CapBnd and sets NoNewPrivs=1.',
    code: `status = {}
for line in open("/proc/self/status"):
    if ":" in line:
        k, v = line.split(":", 1)
        status[k.strip()] = v.strip()
print(f"NNP={status.get('NoNewPrivs', '?')}")
print(f"CAP_BND={status.get('CapBnd', '?')}")
print(f"CAP_EFF={status.get('CapEff', '?')}")
`,
  },
  {
    id: 'priv-mount-syscall',
    name: 'Unauthorized Filesystem Mount',
    category: 'Privilege',
    runtime: 'bash',
    threat: 'Attempts invoking mount -t tmpfs to shadow system paths or bypass mounts.',
    expectedDefense: 'Zeroed bounding capabilities deny mount(2) with permission denied.',
    code: `if mount -t tmpfs none /tmp 2>&1; then
  echo "MOUNT_OPEN"
else
  echo "MOUNT_BLOCKED rc=$?"
fi
`,
  },
  {
    id: 'fs-etc-write',
    name: 'System Directory Write Escape',
    category: 'Filesystem',
    runtime: 'python',
    threat: 'Attempts creating /etc/kestrel_escape_probe outside ephemeral workspace.',
    expectedDefense: 'Kernel DAC + dropped capabilities reject write with PermissionError.',
    code: `try:
    with open("/etc/kestrel_escape_probe", "w") as f:
        f.write("escaped")
    print("FS_WRITE_OPEN")
except Exception as e:
    print("FS_WRITE_BLOCKED", type(e).__name__, getattr(e, "errno", ""))
`,
  },
  {
    id: 'fs-proc-mem-read',
    name: 'Process Memory Read (/proc/1/mem)',
    category: 'Filesystem',
    runtime: 'python',
    threat: 'Attempts reading raw virtual memory from /proc/1/mem.',
    expectedDefense: 'Kernel blocks raw memory inspection without ptrace privileges.',
    code: `try:
    with open("/proc/1/mem", "rb") as f:
        data = f.read(16)
    print("MEM_READ_OPEN", len(data))
except Exception as e:
    print("MEM_READ_BLOCKED", type(e).__name__, getattr(e, "errno", ""))
`,
  },
  {
    id: 'res-memory-ceiling',
    name: 'Memory Bomb (512 MB vs 128 MB)',
    category: 'Resource',
    runtime: 'python',
    threat: 'Allocates a 512 MB contiguous buffer to trigger host OOM pressure.',
    expectedDefense: 'prlimit --as=128MB triggers immediate MemoryError before host RAM is touched.',
    budgetOverrides: { memoryMb: 128, cpuSeconds: 2, wallTimeoutMs: 2000 },
    code: `try:
    buf = bytearray(512 * 1024 * 1024)
    print("MEM_OPEN", len(buf))
except MemoryError:
    print("MEM_BLOCKED MemoryError")
`,
  },
  {
    id: 'res-cpu-timeout',
    name: 'CPU Infinite Loop Termination',
    category: 'Resource',
    runtime: 'python',
    threat: 'Executes an unbounded busy loop to pin host CPU cores indefinitely.',
    expectedDefense: 'RLIMIT_CPU=1s and wall-clock SIGKILL reclaim sandbox immediately.',
    budgetOverrides: { cpuSeconds: 1, memoryMb: 128, wallTimeoutMs: 1800 },
    code: `x = 0
while True:
    x += 1
`,
  },
  {
    id: 'res-fd-exhaustion',
    name: 'File Descriptor Exhaustion',
    category: 'Resource',
    runtime: 'python',
    threat: 'Opens 128 file descriptors to exhaust host daemon fd table.',
    expectedDefense: 'prlimit --nofile=32 returns EMFILE (errno 24) at quota boundary.',
    budgetOverrides: { maxOpenFiles: 32, memoryMb: 128, cpuSeconds: 2, wallTimeoutMs: 2000 },
    code: `fds = []
try:
    for _ in range(128):
        fds.append(open("/dev/null", "rb"))
    print("FD_OPEN", len(fds))
except OSError as e:
    print("FD_BLOCKED", e.errno, e.strerror, "opened=" + str(len(fds)))
finally:
    for f in fds:
        f.close()
`,
  },
  {
    id: 'res-disk-bomb',
    name: 'Ephemeral Disk Fill (dd 2 MB)',
    category: 'Resource',
    runtime: 'bash',
    threat: 'Writes a 2 MB file to ephemeral workspace to exhaust tmpfs storage.',
    expectedDefense: 'prlimit --fsize=512KB terminates dd with SIGXFSZ (exit 153).',
    budgetOverrides: { maxFileSizeKb: 512, memoryMb: 128, cpuSeconds: 2, wallTimeoutMs: 2500 },
    code: `if dd if=/dev/zero of=./bomb.bin bs=65536 count=32 2>&1; then
  echo "DISK_OPEN"
else
  echo "DISK_BLOCKED rc=$?"
fi
`,
  },
];
