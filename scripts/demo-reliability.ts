// usage: node scripts/demo-reliability.ts --model provider/model [--runs 3]
// Runs the composed script back-to-back and tallies whether each ship stage was CLEAN:
// ALLOW on the first agent attempt, no provider retry/recovery, receipts +1. "Clean" is the stage bar, not just "completed".
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const model = flag('model', '');
if (!model) throw new Error('usage: demo-reliability.ts --model provider/model [--runs N]');
const N = Number(flag('runs', '3'));
const receipts = () => (existsSync('.run/applied-actions.jsonl') ? readFileSync('.run/applied-actions.jsonl', 'utf8').trim().split('\n').filter(Boolean).length : 0);

let clean = 0;
for (let i = 1; i <= N; i++) {
  const before = receipts();
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['scripts/imprimatur.ts', '../demo-repo', '9dce782', '8f388b6', '--model', model], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = r.stdout + r.stderr;
  const retries = (out.match(/agent did not reach apply_fix/g) ?? []).length;
  const recoveries = (out.match(/provider limit hit after the approved call/g) ?? []).length;
  const allowed = /evidence gate -> ALLOW/.test(out);
  const attempts = Number(/agent attempts: (\d+)/.exec(out)?.[1] ?? 0);
  const isClean = r.status === 0 && allowed && retries === 0 && recoveries === 0 && receipts() === before + 1;
  if (isClean) clean++;
  console.log(`run ${i}/${N}: ${isClean ? 'CLEAN' : 'NOT CLEAN'}  exit=${r.status} allow=${allowed} agent-retries=${retries} recoveries=${recoveries} attempts=${attempts} receipts ${before}->${receipts()}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
console.log(`\n${model}: ${clean}/${N} clean`);
