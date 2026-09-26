// usage: node scripts/run-execution.ts <repoPath> <beforeRef> <afterRef>
// Runs the target's load-test harness at both refs, sequentially (timing-sensitive,
// so never concurrently), with identical options and seeds.
import { mkdirSync, writeFileSync } from 'node:fs';
import { BASELINE_OPTIONS, runLoadTestAtRef, type ExecutionResult } from '../engine/execution-env.ts';

const [repoPath, beforeRef, afterRef] = process.argv.slice(2);
if (!repoPath || !beforeRef || !afterRef) throw new Error('usage: run-execution.ts <repoPath> <beforeRef> <afterRef>');

const pct = (x: number) => `${(x * 100).toFixed(2)}%`;
const line = (label: string, r: ExecutionResult) =>
  `${label.padEnd(7)} ${r.commit.slice(0, 7)}  mean ${pct(r.summary.mean).padStart(7)}  min ${pct(r.summary.min).padStart(7)}  max ${pct(r.summary.max).padStart(7)}  ` +
  `${String(r.summary.totalDuplicateOrders).padStart(3)} dup orders / ${r.summary.totalRequests} req  ` +
  `${r.summary.trialsWithDuplicates}/${r.options.trials} trials affected  (${(r.wallMs / 1000).toFixed(1)}s)`;

const before = await runLoadTestAtRef({ repoPath, ref: beforeRef });
const after = await runLoadTestAtRef({ repoPath, ref: afterRef });

console.log(`options: ${JSON.stringify(BASELINE_OPTIONS)}`);
console.log(line('before', before));
console.log(line('after', after));
console.log(`harness sha256 identical: ${before.harnessSha256 === after.harnessSha256}  (${before.harnessSha256.slice(0, 16)}…)`);

mkdirSync('.run', { recursive: true });
writeFileSync(`.run/execution-${before.commit.slice(0, 7)}-vs-${after.commit.slice(0, 7)}.json`, JSON.stringify({ before, after }, null, 2));
