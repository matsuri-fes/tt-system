// Separate processes: a stuck case cannot block other suites.
// Bounded worker-pool concurrency with buffered, deterministic-order output.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SUITE_TIMEOUT_MS = 180_000;
const KILL_ESCALATION_MS = 5_000;
const SIGNAL_ESCALATION_MS = 1_500;
const CLOSE_DRAIN_FALLBACK_MS = 1_000;

const dir = path.resolve(process.env.TT_ARTIFACT_DIR || 'test-results/browser');
await mkdir(dir, { recursive: true });

const suites = [
  'suite-ops.mjs',
  'suite-rv.mjs',
  'suite-density.mjs',
  'suite-interaction.mjs',
];

function resolveConcurrency(total) {
  const raw = process.env.TT_CONCURRENCY?.trim();
  if (raw) {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 1) {
      return Math.min(total, parsed);
    }
  }
  const cpuCount =
    typeof os.availableParallelism === 'function'
      ? os.availableParallelism()
      : os.cpus().length;
  return Math.min(total, Math.max(2, Math.min(4, cpuCount)));
}

const concurrency = resolveConcurrency(suites.length);
const results = new Array(suites.length);
const outputs = new Array(suites.length);
const completed = new Array(suites.length).fill(false);
const activeChildren = new Set();

let nextIndex = 0;
let nextFlush = 0;
let abortSignal = null;
let signalEscalationTimer = null;

function flushLogs(logs) {
  for (const entry of logs) {
    const target = entry.stream === 'stderr' ? process.stderr : process.stdout;
    target.write(entry.chunk);
  }
}

function flushCompletedInOrder() {
  while (nextFlush < suites.length && completed[nextFlush]) {
    const logs = outputs[nextFlush];
    if (logs) {
      flushLogs(logs);
      outputs[nextFlush] = null;
    }
    nextFlush++;
  }
}

function killAllActive(signal) {
  for (const entry of activeChildren) {
    entry.kill(signal);
  }
}

function onSignal(sig) {
  if (abortSignal) {
    killAllActive('SIGKILL');
    return;
  }
  abortSignal = sig;
  killAllActive('SIGTERM');
  signalEscalationTimer = setTimeout(() => {
    killAllActive('SIGKILL');
  }, SIGNAL_ESCALATION_MS);
  signalEscalationTimer.unref();
}

process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);
process.on('exit', () => {
  killAllActive('SIGKILL');
});

function runSuite(suite) {
  const logs = [
    { stream: 'stdout', chunk: Buffer.from(`SUITE START ${suite}\n`) },
  ];
  const child = spawn(process.execPath, [new URL(suite, import.meta.url).pathname], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TT_ARTIFACT_DIR: dir },
    detached: process.platform !== 'win32',
  });

  const kill = signal => {
    if (!child.pid) return;
    try {
      if (process.platform === 'win32') child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch {}
  };

  const activeEntry = { suite, kill, logs };
  activeChildren.add(activeEntry);

  let lastByte = 0x0a;
  const pushChunk = (stream, chunk) => {
    if (chunk.length > 0) {
      lastByte = chunk[chunk.length - 1];
      logs.push({ stream, chunk });
    }
  };

  child.stdout.on('data', chunk => pushChunk('stdout', chunk));
  child.stderr.on('data', chunk => pushChunk('stderr', chunk));

  return new Promise(resolve => {
    let timedOut = false;
    let settled = false;
    let exitInfo = null;
    let escalation = null;
    let closeFallback = null;

    const finalize = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(escalation);
      clearTimeout(closeFallback);
      activeChildren.delete(activeEntry);
      if (lastByte !== 0x0a) {
        logs.push({ stream: 'stdout', chunk: Buffer.from('\n') });
        lastByte = 0x0a;
      }
      logs.push({
        stream: 'stdout',
        chunk: Buffer.from(`SUITE END ${JSON.stringify(result)}\n`),
      });
      resolve({ result, logs });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      if (lastByte !== 0x0a) {
        logs.push({ stream: 'stderr', chunk: Buffer.from('\n') });
        lastByte = 0x0a;
      }
      logs.push({
        stream: 'stderr',
        chunk: Buffer.from(`SUITE TIMEOUT ${suite}\n`),
      });
      kill('SIGTERM');
      escalation = setTimeout(() => kill('SIGKILL'), KILL_ESCALATION_MS);
    }, SUITE_TIMEOUT_MS);

    child.once('error', e => {
      kill('SIGKILL');
      finalize({ suite, error: String(e), code: 1 });
    });

    child.once('exit', (code, signal) => {
      exitInfo = { code, signal };
      clearTimeout(timer);
      clearTimeout(escalation);
      kill('SIGKILL');
      closeFallback = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finalize({
          suite,
          code: timedOut ? 124 : (code ?? 1),
          signal,
          timedOut,
        });
      }, CLOSE_DRAIN_FALLBACK_MS);
    });

    child.once('close', (code, signal) => {
      kill('SIGKILL');
      const finalCode = exitInfo ? exitInfo.code : code;
      const finalSignal = exitInfo ? exitInfo.signal : signal;
      finalize({
        suite,
        code: timedOut ? 124 : (finalCode ?? 1),
        signal: finalSignal,
        timedOut,
      });
    });
  });
}

async function worker() {
  while (!abortSignal) {
    const index = nextIndex++;
    if (index >= suites.length) break;
    const { result, logs } = await runSuite(suites[index]);
    results[index] = result;
    outputs[index] = logs;
    completed[index] = true;
    flushCompletedInOrder();
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
clearTimeout(signalEscalationTimer);
killAllActive('SIGKILL');

for (let i = nextFlush; i < suites.length; i++) {
  if (outputs[i]) {
    flushLogs(outputs[i]);
    outputs[i] = null;
  }
}

process.off('SIGINT', onSignal);
process.off('SIGTERM', onSignal);

const finalResults = abortSignal ? results.filter(Boolean) : results;
await writeFile(
  path.join(dir, 'suite-results.json'),
  JSON.stringify(finalResults, null, 2),
);

if (abortSignal) {
  process.exitCode = 128 + (os.constants.signals[abortSignal] ?? 1);
} else {
  process.exitCode = results.some(r => r.code !== 0) ? 1 : 0;
}
