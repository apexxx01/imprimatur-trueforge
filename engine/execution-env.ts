// execution-env: run a target repo's own load-test harness for real, at a fixed
// commit, inside a throwaway git worktree.
//
// Why not TrueForge's own isolation (checked against the live spec, v0.2.1):
// its sandbox provider is Daytona-only (cloud, needs a key) and its git skills
// accept only public GitHub/GitLab HTTPS URLs. Neither can run a local,
// unpushed repo at a chosen commit. Worktrees can, and they are cheap.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export interface LoadTestOptions {
  trials: number;
  requests: number;
  concurrency: number;
  slowRate: number;
  seed: number;
  settleMs: number;
}

/** The settings of the original break measurement; reuse them for every comparison. */
export const BASELINE_OPTIONS: LoadTestOptions = {
  trials: 20,
  requests: 200,
  concurrency: 50,
  slowRate: 0.1,
  seed: 1000,
  settleMs: 300,
};

export interface TrialResult {
  trial: number;
  requests: number;
  failedRequests: number;
  ordersCreated: number;
  distinctRequests: number;
  duplicateOrders: number;
  duplicateRate: number;
  chargesExecuted: number;
  elapsedMs: number;
}

export interface LoadTestSummary {
  mean: number;
  min: number;
  max: number;
  trialsWithDuplicates: number;
  totalRequests: number;
  totalDuplicateOrders: number;
}

export interface ExecutionResult {
  ref: string;
  commit: string;
  options: LoadTestOptions;
  summary: LoadTestSummary;
  trials: TrialResult[];
  /** SHA-256 of the harness file as executed, so two runs can prove they used the same one. */
  harnessSha256: string;
  wallMs: number;
}

const git = (repoPath: string, ...args: string[]) => run('git', ['-C', repoPath, ...args], { maxBuffer: 16 * 1024 * 1024 });

const HARNESS = 'scripts/loadtest.js';

function harnessArgs(o: LoadTestOptions): string[] {
  return [
    HARNESS,
    '--json',
    '--trials', String(o.trials),
    '--requests', String(o.requests),
    '--concurrency', String(o.concurrency),
    '--slow-rate', String(o.slowRate),
    '--seed', String(o.seed),
    '--settle-ms', String(o.settleMs),
  ];
}

/** Snapshot of the source repo's own state, to prove the run left it untouched. */
async function repoFingerprint(repoPath: string) {
  const [status, worktrees, head] = await Promise.all([
    git(repoPath, 'status', '--porcelain'),
    git(repoPath, 'worktree', 'list', '--porcelain'),
    git(repoPath, 'rev-parse', 'HEAD'),
  ]);
  return `${head.stdout.trim()}\n${status.stdout}\n${worktrees.stdout}`;
}

/**
 * Load tests are timing-sensitive, so two must never overlap: they would compete for CPU and skew
 * each other's numbers (an agent can issue parallel tool calls, and the evidence gate runs in a
 * different process from the MCP server). A lock directory is atomic to create, works across
 * processes, and a dead owner's lock is detected by pid and removed.
 */
const LOCK_DIR = join(tmpdir(), 'imprimatur-exec.lock');

async function withExecutionLock<T>(fn: () => Promise<T>, waitMs = 15 * 60_000): Promise<T> {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await mkdir(LOCK_DIR);
      await writeFile(join(LOCK_DIR, 'pid'), String(process.pid));
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const owner = Number(await readFile(join(LOCK_DIR, 'pid'), 'utf8').catch(() => '0'));
      let alive = true;
      if (owner > 0) {
        try {
          process.kill(owner, 0);
        } catch {
          alive = false;
        }
      }
      if (owner > 0 && !alive) await rm(LOCK_DIR, { recursive: true, force: true });
      else if (Date.now() > deadline) throw new Error('execution-env: timed out waiting for another load test to finish');
      else await new Promise((r) => setTimeout(r, 250));
    }
  }
  try {
    return await fn();
  } finally {
    await rm(LOCK_DIR, { recursive: true, force: true });
  }
}

export function runLoadTestAtRef(opts: {
  repoPath: string;
  ref: string;
  options?: LoadTestOptions;
  timeoutMs?: number;
}): Promise<ExecutionResult> {
  return withExecutionLock(() => runLoadTestUnlocked(opts));
}

async function runLoadTestUnlocked(opts: {
  repoPath: string;
  ref: string;
  options?: LoadTestOptions;
  timeoutMs?: number;
}): Promise<ExecutionResult> {
  const options = opts.options ?? BASELINE_OPTIONS;
  const commit = (await git(opts.repoPath, 'rev-parse', '--verify', `${opts.ref}^{commit}`)).stdout.trim();
  const before = await repoFingerprint(opts.repoPath);

  const dir = await mkdtemp(join(tmpdir(), 'imprimatur-wt-'));
  const started = performance.now();
  try {
    // --detach: no branch is created or moved in the source repo.
    await git(opts.repoPath, 'worktree', 'add', '--detach', dir, commit);
    const harnessSha256 = createHash('sha256').update(await readFile(join(dir, HARNESS))).digest('hex');

    const { stdout } = await run(process.execPath, harnessArgs(options), {
      cwd: dir,
      timeout: opts.timeoutMs ?? 300_000,
      maxBuffer: 64 * 1024 * 1024,
      // Nothing from the parent environment (keys, tokens) reaches the code under test.
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
    });
    const parsed = JSON.parse(stdout) as { summary: LoadTestSummary; trials: TrialResult[] };

    return {
      ref: opts.ref,
      commit,
      options,
      summary: parsed.summary,
      trials: parsed.trials,
      harnessSha256,
      wallMs: Math.round(performance.now() - started),
    };
  } finally {
    await git(opts.repoPath, 'worktree', 'remove', '--force', dir).catch(() => {});
    await rm(dir, { recursive: true, force: true });
    await git(opts.repoPath, 'worktree', 'prune').catch(() => {});
    const after = await repoFingerprint(opts.repoPath);
    if (after !== before) {
      throw new Error('execution-env: source repo state changed during the run (worktree not cleaned up?)');
    }
  }
}

// ---- running test files -------------------------------------------------------------

export interface TestRun {
  exitCode: number;
  passed: boolean;
  /** Failed on an assertion (the test says the behaviour is wrong), as opposed to crashing (the test is broken). */
  assertionFailure: boolean;
  tests: number;
  pass: number;
  fail: number;
  ms: number;
  /** Tail of the runner output, for diagnosis. */
  output: string;
}

export interface TestRunsResult {
  ref: string;
  commit: string;
  /** The repo's existing test files, run once without the new file. */
  existing: TestRun | null;
  existingFiles: string[];
  runs: TestRun[];
}

function parseTap(stdout: string, stderr: string, exitCode: number, ms: number): TestRun {
  const num = (k: string) => Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(stdout)?.[1] ?? 0);
  const all = `${stdout}\n${stderr}`;
  return {
    exitCode,
    passed: exitCode === 0,
    assertionFailure: exitCode !== 0 && /ERR_ASSERTION|AssertionError/.test(all),
    tests: num('tests'),
    pass: num('pass'),
    fail: num('fail'),
    ms: Math.round(ms),
    output: all.slice(-1800),
  };
}

async function runNodeTest(cwd: string, files: string[], timeoutMs: number): Promise<TestRun> {
  const t = performance.now();
  try {
    const { stdout, stderr } = await run(process.execPath, ['--test', '--test-reporter=tap', ...files], {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test' },
    });
    return parseTap(stdout, stderr, 0, performance.now() - t);
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean };
    return parseTap(err.stdout ?? '', err.stderr ?? String(e), typeof err.code === 'number' ? err.code : 1, performance.now() - t);
  }
}

/**
 * Write one new test file into a throwaway worktree at `ref` and run it `repeats` times (plus the
 * repo's existing tests once). The new file is confined to test/*.test.js and never touches the source repo.
 */
export function runTestFileAtRef(opts: {
  repoPath: string;
  ref: string;
  file: { path: string; content: string };
  repeats: number;
  timeoutMs?: number;
}): Promise<TestRunsResult> {
  if (!/^test\/[\w.-]+\.test\.js$/.test(opts.file.path)) throw new Error(`refusing to write outside test/: ${opts.file.path}`);
  return withExecutionLock(async () => {
    const commit = (await git(opts.repoPath, 'rev-parse', '--verify', `${opts.ref}^{commit}`)).stdout.trim();
    const before = await repoFingerprint(opts.repoPath);
    const dir = await mkdtemp(join(tmpdir(), 'imprimatur-wt-'));
    try {
      await git(opts.repoPath, 'worktree', 'add', '--detach', dir, commit);
      const existingFiles = (await run('git', ['-C', dir, 'ls-files', 'test'], { encoding: 'utf8' })).stdout.split('\n').filter((f) => f.endsWith('.test.js'));
      const timeoutMs = opts.timeoutMs ?? 60_000;
      const existing = existingFiles.length ? await runNodeTest(dir, existingFiles, timeoutMs) : null;
      if (existingFiles.includes(opts.file.path)) throw new Error(`test file already exists: ${opts.file.path}`);
      await writeFile(join(dir, opts.file.path), opts.file.content);
      const runs: TestRun[] = [];
      for (let i = 0; i < opts.repeats; i++) runs.push(await runNodeTest(dir, [opts.file.path], timeoutMs));
      return { ref: opts.ref, commit, existing, existingFiles, runs };
    } finally {
      await git(opts.repoPath, 'worktree', 'remove', '--force', dir).catch(() => {});
      await rm(dir, { recursive: true, force: true });
      await git(opts.repoPath, 'worktree', 'prune').catch(() => {});
      if ((await repoFingerprint(opts.repoPath)) !== before) throw new Error('execution-env: source repo state changed during the run');
    }
  });
}
