// usage: node scripts/run-recon.ts <repoPath> <ref> [--model provider/model] [--runs N] [--concurrency N]
import { mkdirSync, writeFileSync } from 'node:fs';
import { recon } from '../engine/recon.ts';

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const [repoPath, ref] = args;
if (!repoPath || !ref) throw new Error('usage: run-recon.ts <repoPath> <ref> [--model m] [--runs N]');

const r = await recon({
  repoPath,
  ref,
  model: flag('model', 'google-gemini/gemini-3-6-flash'),
  runs: Number(flag('runs', '5')),
  concurrency: flag('concurrency', '') ? Number(flag('concurrency', '')) : undefined,
});

mkdirSync('.run', { recursive: true });
const out = `.run/recon-${r.commit.slice(0, 7)}.json`;
writeFileSync(out, JSON.stringify(r, null, 2));

console.log(`# ${r.model}  commit ${r.commit.slice(0, 7)}  ${r.runs} cold reads  tokens: reads=${r.tokens.reads} clustering=${r.tokens.clustering}`);
console.log(`  files: ${r.filesRead.join(', ')}`);
for (const c of r.clusters) {
  console.log(`\n${c.rank}. ${c.score.label}  (runs ${c.runsFound.join(',')}; ${c.members.length} hypotheses merged)`);
  console.log(`   ${c.title}`);
  for (const m of c.members) console.log(`     ${m.id}  ${m.location}  ${m.title}`);
}
console.log(`\n-> ${out}`);
