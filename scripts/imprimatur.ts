// usage: node scripts/imprimatur.ts <repoPath> <baseRef> <fixRef> [--instruments a,b] [--model provider/model]
//                                   [--fresh-recon N] [--recon-concurrency N]
// Runs instruments over one bug. Default: every skill in skills/. Recon comes from .run/recon-<base>.json
// unless --fresh-recon is given. Finishes with a live `ship` stage (agent -> TrueForge approval -> evidence gate)
// unless --no-ship is given.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { formatReport, orchestrate } from '../engine/orchestrator.ts';
import { ship } from '../engine/ship.ts';

const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
const [repoPath, baseRef, fixRef] = args;
if (!repoPath || !baseRef || !fixRef) throw new Error('usage: imprimatur.ts <repoPath> <baseRef> <fixRef> [--instruments a,b] [--model m] [--fresh-recon N] [--no-ship]');

const t0 = Date.now();
const stamp = () => `[+${((Date.now() - t0) / 1000).toFixed(0).padStart(3)}s]`;
const log = (line: string) => console.log(`${stamp()} ${line}`);
const receipts = () => (existsSync('.run/applied-actions.jsonl') ? readFileSync('.run/applied-actions.jsonl', 'utf8').trim().split('\n').filter(Boolean).length : 0);
// openai/gpt-5-5 is the on-stage default: 3/3 clean composed runs, vs Groq's intermittent tool-call failures.
const model = flag('model') ?? process.env.IMPRIMATUR_MODEL ?? 'openai/gpt-5-5';

log(`IMPRIMATUR  ${repoPath}  ${baseRef} -> ${fixRef}`);
const { recon, reports } = await orchestrate({
  repoPath,
  baseRef,
  fixRef,
  model,
  instruments: flag('instruments')?.split(','),
  freshRecon: flag('fresh-recon') ? { runs: Number(flag('fresh-recon')), concurrency: Number(flag('recon-concurrency') ?? 1) } : undefined,
  log,
});

console.log(`\nrecon: ${recon ? `${recon.runs} cold reads by ${recon.model} at ${recon.commit.slice(0, 7)}` : 'none on file'}\n`);
for (const r of reports) console.log(formatReport(r) + '\n');

let shipped: 'completed' | 'refused' | 'aborted' | 'skipped' = 'skipped';
if (!args.includes('--no-ship')) {
  console.log('=== SHIP: an agent calls apply_fix; TrueForge pauses it; the evidence gate decides');
  const before = receipts();
  const result = await ship({ repoPath, baseRef, fixRef, model, log });
  shipped = result.outcome.status;
  console.log(`\n${result.outcome.message}\n`);
  log(`receipts: ${before} -> ${receipts()}  (agent attempts: ${result.attempts})`);
}

mkdirSync('.run', { recursive: true });
const out = `.run/report-${baseRef}-${fixRef}.json`;
writeFileSync(out, JSON.stringify({ recon: recon && { commit: recon.commit, model: recon.model, runs: recon.runs }, reports, ship: shipped }, null, 2));
console.log(`-> ${out}`);
process.exit(reports.every((r) => r.verdict === 'supported') && shipped !== 'refused' && shipped !== 'aborted' ? 0 : 1);
